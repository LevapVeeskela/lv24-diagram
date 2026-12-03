import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildC4Candidates, c4Pages, combineC4Pages, summarizeC4Quality, type C4LayoutCandidate } from "./c4ppr.js";
import type { C4Document, C4Model } from "./c4ppr-types.js";
import { renderDrawioPng, type DrawioRenderedPng } from "./render.js";

interface PreparedPage {
  title: string;
  candidate: C4LayoutCandidate;
  png?: Buffer;
  render?: DrawioRenderedPng;
  attempted: number;
  rejected: number;
  rendered: number;
  renderRejected: number;
  baselineScore?: number;
  baselineActualScore?: number;
}

/** Stage all pages before the caller writes final files. The same chosen XML is
 * exported and rendered; a failed candidate cannot overwrite existing artifacts. */
export async function prepareC4Document(model:C4Model|C4Document, withPng:boolean) {
  const pages:PreparedPage[]=[];
  const dir=withPng?await mkdtemp(join(tmpdir(),"lv24-c4-")):undefined;
  try {
    for(const [i,page] of c4Pages(model).entries()){
      const search=buildC4Candidates(page);
      const base=search.candidates.find(c=>c.variant==="baseline");
      const common={title:page.title,attempted:search.attempted,rejected:search.rejected,...(base?{baselineScore:base.metrics.score}:{})};
      if(!dir){
        pages.push({...common,candidate:search.candidates[0]!,rendered:0,renderRejected:0});
        continue;
      }
      // Render at most three shortlisted candidates. Prefer audited candidates,
      // then rank using their actual normalized viewer geometry.
      const unique=search.candidates.filter((c,i,a)=>a.findIndex(p=>p.xml===c.xml)===i);
      const shortlist=unique.slice(0,3);
      if(base&&!shortlist.some(c=>c.xml===base.xml))shortlist[shortlist.length-1]=base;
      let winner:PreparedPage|undefined;
      let rejected=0;
      let lastError:unknown;
      let baselineActualScore:number|undefined;
      for(const [j,candidate] of shortlist.entries()){
        const path=join(dir,`${i}-${j}.png`);
        try{
          const rendered=await renderDrawioPng(candidate.xml,path,{
            expectedGeometry:{nodes:page.nodes.length,edges:page.edges.length,strict:page.quality!=="review"}
          });
          const png=await readFile(path);
          if(candidate.xml===base?.xml)baselineActualScore=rendered.geometry?.metrics.score;
          const next:PreparedPage={...common,candidate,png,render:rendered,rendered:0,renderRejected:0};
          const rank=(p:PreparedPage)=>[p.render?.geometry?.verified?0:1,p.candidate.reviewLabels,p.render?.geometry?.metrics.score??p.candidate.metrics.score];
          if(!winner || rank(next).some((v,k)=>v<rank(winner!)[k]! && rank(next).slice(0,k).every((a,l)=>a===rank(winner!)[l])))winner=next;
        }catch(error){rejected++;lastError=error;}
      }
      if(!winner)throw new Error(`page ${i+1}: all ${shortlist.length} rendered candidates rejected: ${lastError instanceof Error?lastError.message:String(lastError)}`,{cause:lastError});
      pages.push({...winner,rendered:shortlist.length,renderRejected:rejected,...(baselineActualScore!==undefined?{baselineActualScore}:{})});
    }
    const xml=combineC4Pages(pages.map(p=>p.candidate.xml),"pages" in model,model.title);
    const estimated=summarizeC4Quality(xml);
    const verified=withPng&&pages.every(p=>p.render?.geometry?.verified===true);
    const quality={...estimated,status:withPng?(verified&&estimated.reviewLabels===0?"rendered-clear":"review-required"):estimated.status,
      renderedGeometryVerified:verified,
      layouts:pages.map(p=>({title:p.title,variant:p.candidate.variant,attempted:p.attempted,rejected:p.rejected,
        rendered:p.rendered,renderRejected:p.renderRejected,baselineScore:p.baselineScore,baselineActualScore:p.baselineActualScore,estimated:p.candidate.metrics,actual:p.render?.geometry?.metrics})),
      renderedAudits:pages.flatMap(p=>p.render?.geometry?[{title:p.title,...p.render.geometry}]:[])};
    return {xml,pages,quality};
  }finally{if(dir)await rm(dir,{recursive:true,force:true});}
}
