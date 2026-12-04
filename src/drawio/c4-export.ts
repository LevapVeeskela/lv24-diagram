import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { visibleNodes, validateDocumentLinks, emitExternalCandidate, buildC4Candidates, c4Pages, combineC4Pages, summarizeC4Quality, type C4LayoutCandidate } from "./c4ppr.js";
import { elkPlacement } from "./elk-placement.js";
import type { C4Document, C4Model } from "./c4ppr-types.js";
import { renderDrawioPng, RenderedGeometryRejected, type DrawioRenderOptions, type DrawioRenderedPng } from "./render.js";

import {readNativePlacement,incrementalPlacement,placementStability,reuseUnchangedRoutes,nativeBaselinePages,matchBaselinePage,migrateHierarchy,geometryPageXml,nativePageLinks} from "./incremental-placement.js";
import {importC4Drawio} from "./c4-import.js";
import {architectureEvolution} from "./architecture-evolution.js";
import {paretoFront} from "./pareto.js";
import {repairRenderedRoute} from "./render-route-repair.js";
import {repairRenderedLabels} from "./render-repair.js";

interface PreparedPage {
  title: string;
  candidate: C4LayoutCandidate;
  png?: Buffer;
  svg?: string;
  render?: DrawioRenderedPng;
  attempted: number;
  rejected: number;
  rendered: number;
  renderRejected: number;
  repaired?:number;
  repairAttempts?:number;
  tradeoffs?:{variant:string;crossings:number;area:number;associationWarnings:number}[];
  baselineScore?: number;
  baselineActualScore?: number;
  external: {variant:string;status:string;reason?:string}[];
  stability?:ReturnType<typeof placementStability>;
  reusedRouteGeometry?:number;
  evolution?:ReturnType<typeof architectureEvolution>;
  evolutionUnavailable?:string;
}

/** Geometry-only edits must not change the complete imported semantic model. */
export function assertGeometryOnly(before:string,after:string):void{
  if(JSON.stringify(nativePageLinks(before))!==JSON.stringify(nativePageLinks(after)))throw new Error("geometry edit changed navigation links");
  const a=importC4Drawio(geometryPageXml(before)),b=importC4Drawio(geometryPageXml(after));
  if(!a.complete||!b.complete||JSON.stringify(a.document)!==JSON.stringify(b.document))
    throw new Error("geometry edit did not preserve the complete semantic model");
}

/** Stage all pages before the caller writes final files. The same chosen XML is
 * exported and rendered; a failed candidate cannot overwrite existing artifacts. */
export async function prepareC4Document(model:C4Model|C4Document, withPng:boolean,withSvg=false,policy:{maxCrossings?:number;previousXml?:string;previousXmls?:string[]}={}) {
  validateDocumentLinks(model);
  const withRender=withPng||withSvg;
  if(policy.previousXml!==undefined&&policy.previousXmls!==undefined)throw new Error("choose one baseline input");
  const inputs=policy.previousXmls??(policy.previousXml!==undefined?[policy.previousXml]:undefined);
  if(inputs&&(!inputs.length||inputs.length>12||inputs.reduce((n,x)=>n+Buffer.byteLength(x),0)>32*1024*1024))throw new Error("baseline volume budget exceeded");
  if(inputs&&(!withRender||c4Pages(model).some(p=>p.quality==="review")))throw new Error("incremental layout requires strict render verification");
  const baselines=inputs?.flatMap(nativeBaselinePages);
  if(baselines?.length===1&&c4Pages(model).length===1&&baselines[0]!.model.kind!==c4Pages(model)[0]!.kind)throw new Error("incremental layout requires matching view kind");
  const pages:PreparedPage[]=[];
  const dir=withRender?await mkdtemp(join(tmpdir(),"lv24-c4-")):undefined;
  try {
    for(const [i,page] of c4Pages(model).entries()){
      const match=baselines?matchBaselinePage(baselines,page,c4Pages(model).length===1):undefined;
      const uniqueTarget=c4Pages(model).filter(p=>p.kind===page.kind&&(page.pageId?p.pageId===page.pageId:p.title===page.title)).length===1;
      let previous:ReturnType<typeof readNativePlacement>|undefined,baselineError:string|undefined;
      if(match&&uniqueTarget)try{previous=readNativePlacement(match.xml);}
      catch(e){baselineError=e instanceof Error?e.message:String(e);}
      const hybrid=page.layoutEngine==="hybrid"&&page.layout!=="columns"&&page.layout!=="adaptive";
      const search=buildC4Candidates(page,hybrid||Boolean(previous));
      const base=search.candidates.find(c=>c.variant==="baseline");
      const external:PreparedPage["external"]=[];
      const extra:C4LayoutCandidate[]=[];
      const reusedByVariant=new Map<string,number>();
      if(baselines&&!previous)external.push({variant:"incremental",status:"skipped",reason:baselineError??"unmatched or ambiguous page"});
      if(previous)for(const mode of ["incremental","incremental-growth","incremental-migration"] as const){
        const variant=mode;
        try{
          const candidate=emitExternalCandidate(page,mode==="incremental-migration"?migrateHierarchy(previous,page):incrementalPlacement(previous,page,mode==="incremental-growth"),variant);
          if(extra.some(c=>c.xml===candidate.xml))continue;
          extra.push(candidate);
          const reuse=reuseUnchangedRoutes(previous,match!.xml,candidate.xml);
          if(reuse.reused){
            assertGeometryOnly(candidate.xml,reuse.xml);
            const name=variant+"-reused-routes";
            extra.push({...candidate,xml:reuse.xml,variant:name});
            reusedByVariant.set(name,reuse.reused);
            external.push({variant:name,status:"estimated-candidate"});
          }
          external.push({variant,status:"estimated-candidate"});
        }catch(e){external.push({variant,status:"rejected",reason:e instanceof Error?e.message:String(e)});}
      }
      if(page.layoutEngine==="hybrid"){
        if(page.layout==="columns"||page.layout==="adaptive")external.push({variant:"elk",status:"skipped",reason:"explicit native layout"});
        else if(page.nodes.length>80||page.edges.length>160||!page.nodes.length)external.push({variant:"elk",status:"skipped",reason:"ELK candidate size limit"});
        else for(const direction of ["RIGHT","DOWN"] as const){
          const variant="elk-"+direction.toLowerCase();
          try{
            extra.push(emitExternalCandidate(page,await elkPlacement(page,direction),variant));
            external.push({variant,status:"estimated-candidate"});
          }catch(e){external.push({variant,status:"rejected",reason:e instanceof Error?e.message:String(e)});}
        }
      }
      if(!search.candidates.length&&!extra.length)throw new Error("all estimated candidates rejected: "+[...search.failures,...external.map(e=>e.reason)].filter(Boolean).join("; "));
      const common={title:page.title,external,attempted:search.attempted+external.filter(e=>e.status!=="skipped").length,rejected:search.rejected+external.filter(e=>e.status==="rejected").length,...(base?{baselineScore:base.metrics.score}:{})};
      if(!dir){
        const best=[...search.candidates,...extra].sort((a,b)=>a.reviewLabels-b.reviewLabels||Number(a.metrics.sharedLength>8)-Number(b.metrics.sharedLength>8)||a.metrics.score-b.metrics.score)[0]!;
        pages.push({...common,candidate:best,rendered:0,renderRejected:0});
        continue;
      }
      // Render at most three shortlisted candidates. Prefer audited candidates,
      // then rank using their actual normalized viewer geometry.
      const nativeFits=(c:C4LayoutCandidate)=>{
        const w=Math.max(2200,c.canvas.width+60),h=Math.max(1400,c.canvas.height+60);
        return w<=8192&&h<=8192&&w*h<=16_000_000;
      };
      const capacityMode=page.layout==="corporate"&&(page.layoutBudget??0)>=21;
      const unique=search.candidates.filter((c,i,a)=>a.findIndex(p=>p.xml===c.xml)===i)
        .filter(c=>!capacityMode||page.rasterScale!=="native"||nativeFits(c));
      const cap=policy.maxCrossings;
      if(cap!==undefined)unique.sort((a,b)=>a.reviewLabels-b.reviewLabels||Number(a.metrics.sharedLength>8)-Number(b.metrics.sharedLength>8)||
        Number(a.metrics.crossings>cap)-Number(b.metrics.crossings>cap)||Math.max(0,a.metrics.crossings-cap)-Math.max(0,b.metrics.crossings-cap)||a.metrics.score-b.metrics.score);
      const shortlist=unique.slice(0,3);
      const channelMode=page.layout==="corporate"&&(page.layoutBudget??0)>=11;
      if(channelMode){
        const channel=unique.find(c=>c.variant.startsWith("corporate-channels"));
        if(channel&&!shortlist.includes(channel))shortlist.push(channel);
        const associated=unique.find(c=>c.variant==="corporate-associated");
        if(associated&&!shortlist.includes(associated))shortlist.push(associated);
        for(const c of unique.filter(c=>c.variant.startsWith("corporate-joint")))if(!shortlist.includes(c))shortlist.push(c);
      }
      if(base&&(!capacityMode||page.rasterScale!=="native"||nativeFits(base))&&!shortlist.some(c=>c.xml===base.xml)){
        if(!shortlist.length||channelMode)shortlist.push(base);
        else shortlist[shortlist.length-1]=base;
      }
      for(const candidate of extra)if((!capacityMode||page.rasterScale!=="native"||nativeFits(candidate))&&!shortlist.some(c=>c.xml===candidate.xml))shortlist.push(candidate);
      if(!shortlist.length)throw new Error("no candidate fits the native viewport budget; partition the model");
      // Ensure compact and low-crossing extremes are considered, without
      // discarding the previous shortlist or rendering every dominated option.
      if(capacityMode){
        const front=paretoFront(unique,c=>[c.reviewLabels,c.metrics.sharedLength,c.metrics.crossings,c.metrics.area]);
        for(const key of ["area","crossings"] as const){
          const best=[...front].sort((a,b)=>a.metrics[key]-b.metrics[key])[0];
          if(best&&!shortlist.includes(best))shortlist.push(best);
        }
      }
      const evaluated:NonNullable<PreparedPage["tradeoffs"]>=[];
      let winner:PreparedPage|undefined;
      let rejected=0;
      let lastError:unknown;
      let baselineActualScore:number|undefined;
      let repairAttempts=0;
      for(const [j,original] of shortlist.entries()){
        let candidate=original,repaired=0;
        const path=join(dir,`${i}-${j}.png`);
        try{
          const svgPath=path+".svg";
          const renderOptions:DrawioRenderOptions={
            ...(candidate.channelAssignments?{channelAssignments:candidate.channelAssignments}:{}),
            ...(withSvg?{svgOut:svgPath}:{}),
            ...(page.relationshipLayers?{verifyLayers:true}:{}),
            ...(page.rasterScale==="native"?{viewportWidth:Math.max(2200,candidate.canvas.width+60),viewportHeight:Math.max(1400,candidate.canvas.height+60),minScale:0.99}:{}),
            expectedGeometry:{nodes:visibleNodes(page).length,edges:page.edges.length,strict:page.quality!=="review",nodeNames:[...visibleNodes(page).map(n=>n.name),...(page.boundaryMetadata??[]).map(m=>m.name??m.lane)]}
          };
          let rendered:DrawioRenderedPng;
          for(;;){
            try{rendered=await renderDrawioPng(candidate.xml,path,renderOptions);break;}
            catch(error){
              if(!(error instanceof RenderedGeometryRejected)||page.layout!=="corporate"||(page.layoutBudget??0)<15||repaired>=2||repairAttempts>=8)throw error;
              repairAttempts++;
              const repair=repairRenderedLabels(candidate.xml,error.cells,error.audit)??
                ((page.layoutBudget??0)>=19&&error.translation?repairRenderedRoute(candidate.xml,error.cells,error.audit,error.translation):undefined);
              if(!repair)throw error;
              assertGeometryOnly(candidate.xml,repair.xml);
              candidate={...candidate,xml:repair.xml,variant:original.variant+"+render-repair"};
              repaired++;
            }
          }
          const png=await readFile(path);
          const svg=withSvg?await readFile(svgPath,"utf8"):undefined;
          const ext=external.find(e=>e.variant===original.variant);if(ext)ext.status=rendered.geometry?.verified?"rendered-clear":"review-required";
          if(candidate.xml===base?.xml)baselineActualScore=rendered.geometry?.metrics.score;
          const stability=previous?placementStability(previous.placement,readNativePlacement(candidate.xml).placement):undefined;
          const next:PreparedPage={...common,candidate,repaired,png,reusedRouteGeometry:repaired?0:reusedByVariant.get(original.variant)??0,...(stability?{stability}:{}),...(svg?{svg}:{}),render:rendered,rendered:0,renderRejected:0};
          if(capacityMode&&rendered.geometry?.verified){
            const m=rendered.geometry.metrics,a=rendered.geometry.labelAssociation;
            evaluated.push({variant:candidate.variant,crossings:m.crossings,area:m.area,associationWarnings:a.detached.length+a.ambiguous.length});
          }
          const rank=(p:PreparedPage)=>{
            const metrics=p.render?.geometry?.metrics??p.candidate.metrics;
            return [p.render?.geometry?.verified?0:1,p.candidate.reviewLabels,
              ...(cap!==undefined?[Number(metrics.crossings>cap),Math.max(0,metrics.crossings-cap)]:[]),
              ...(previous?[p.stability?.moved??Infinity,p.stability?.totalDisplacement??Infinity,-(p.reusedRouteGeometry??0)]:[]),
              ...(channelMode?[ (p.render?.geometry?.labelAssociation.detached.length??0)+(p.render?.geometry?.labelAssociation.ambiguous.length??0) ]:[]),metrics.score];
          };
          if(!winner || rank(next).some((v,k)=>v<rank(winner!)[k]! && rank(next).slice(0,k).every((a,l)=>a===rank(winner!)[l])))winner=next;
        }catch(error){rejected++;lastError=error;const ext=external.find(e=>e.variant===original.variant);if(ext){ext.status="render-rejected";ext.reason=error instanceof Error?error.message:String(error);}}
      }
      if(!winner)throw new Error(`page ${i+1}: all ${shortlist.length} rendered candidates rejected: ${lastError instanceof Error?lastError.message:String(lastError)}`,{cause:lastError});
      let evolution:PreparedPage["evolution"],evolutionUnavailable:string|undefined;
      if(previous)try{evolution=architectureEvolution(match!.xml,winner.candidate.xml);}
      catch(e){evolutionUnavailable=e instanceof Error?e.message:String(e);}
      pages.push({...winner,...(evolution?{evolution}:{}),...(evolutionUnavailable?{evolutionUnavailable}:{}),...(capacityMode?{tradeoffs:paretoFront(evaluated,c=>[c.crossings,c.area,c.associationWarnings])}:{}),repairAttempts,rendered:shortlist.length,renderRejected:rejected,...(baselineActualScore!==undefined?{baselineActualScore}:{})});
    }
    const xml=combineC4Pages(pages.map(p=>p.candidate.xml),"pages" in model,model.title);
    const estimated=summarizeC4Quality(xml);
    const verified=withRender&&pages.every(p=>p.render?.geometry?.verified===true);
    const quality={...estimated,status:withRender?(verified&&estimated.reviewLabels===0?"rendered-clear":"review-required"):estimated.status,
      renderedGeometryVerified:verified,
      layouts:pages.map(p=>({title:p.title,variant:p.candidate.variant,attempted:p.attempted,rejected:p.rejected,
        rendered:p.rendered,renderRejected:p.renderRejected,repaired:p.repaired??0,repairAttempts:p.repairAttempts??0,external:p.external,...(p.evolution?{evolution:p.evolution}:{}),...(p.evolutionUnavailable?{evolutionUnavailable:p.evolutionUnavailable}:{}),...(p.stability?{stability:p.stability,reusedRouteGeometry:p.reusedRouteGeometry??0,estimatedBeforeRouteReuse:Boolean(p.reusedRouteGeometry)}:{}),...(p.tradeoffs?{tradeoffs:p.tradeoffs}:{}),baselineScore:p.baselineScore,baselineActualScore:p.baselineActualScore,estimated:p.candidate.metrics,actual:p.render?.geometry?.metrics,viewerScale:p.render?.viewerScale,...(p.render?.channelUtilization?{channelUtilization:p.render.channelUtilization}:{})})),
      layerAudits:pages.flatMap(p=>p.render?.layerAudit?[{title:p.title,...p.render.layerAudit}]:[]),
      svgAudits:pages.flatMap(p=>p.render?.svgValidation?[{title:p.title,...p.render.svgValidation}]:[]),
      renderedAudits:pages.flatMap(p=>p.render?.geometry?[{title:p.title,...p.render.geometry}]:[])};
    return {xml,pages,quality};
  }finally{if(dir)await rm(dir,{recursive:true,force:true});}
}
