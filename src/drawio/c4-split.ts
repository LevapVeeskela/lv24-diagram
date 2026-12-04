import { validateModel } from "./c4ppr.js";
import type { C4Document,C4Model } from "./c4ppr-types.js";

import { optimizePartitions, type Part } from "./partition-search.js";
export interface SplitOptions { maxNodes?:number; maxEdges?:number; includeOverview?:boolean; contextPacking?:"separate"|"affinity" }

/** Partition relationships exactly once, duplicating endpoint context only as
 * needed. Coverage indexes use original source positions, not guessed refs. */
export function splitC4(model:C4Model,options:SplitOptions={}){
  validateModel(model);
  const maxNodes=options.maxNodes??20,maxEdges=options.maxEdges??30;
  if(!Number.isInteger(maxNodes)||maxNodes<2||maxNodes>100||!Number.isInteger(maxEdges)||maxEdges<1||maxEdges>200)
    throw new Error("split budgets: maxNodes 2–100; maxEdges 1–200");
  if(model.nodes.some(n=>n.pageLink!==undefined))throw new Error("split of linked pages requires removing or remapping existing page links");
  if(!model.nodes.length)throw new Error("cannot split an empty architecture");
  if(model.nodes.length>5000||model.edges.length>20000)throw new Error("split input exceeds 5000 nodes / 20000 edges");
  if(options.contextPacking!==undefined&&!["separate","affinity"].includes(options.contextPacking))throw new Error("invalid context packing");
  const nodes=new Map(model.nodes.map(n=>[n.id,n]));
  const lanes=[...new Set([...(model.lanes??[]),...model.nodes.flatMap(n=>n.lane?[n.lane]:[]),...(model.laneParents??[]).flatMap(p=>[p.lane,p.parent]),...(model.boundaryMetadata??[]).map(m=>m.lane)])];
  const laneOrder=new Map(lanes.map((name,i)=>[name,i]));
  const parent=new Map((model.laneParents??[]).map(p=>[p.lane,p.parent]));
  const group=(id:string)=>nodes.get(id)?.lane;
  const order=(id:string)=>laneOrder.get(group(id)??"")??lanes.length;
  const indices=model.edges.map((_,i)=>i).sort((a,b)=>{
    const x=model.edges[a]!,y=model.edges[b]!;
    return order(x.from)-order(y.from)||Number(group(x.from)!==group(x.to))-Number(group(y.from)!==group(y.to))||order(x.to)-order(y.to)||a-b;
  });
  const search=optimizePartitions(model.edges,indices,maxNodes,maxEdges);
  const parts=search.parts;
  let current:Part={ids:new Set(),edgeIndices:[]};
  const flush=()=>{if(current.ids.size){parts.push(current);current={ids:new Set(),edgeIndices:[]};}};
  const covered=new Set(parts.flatMap(p=>[...p.ids]));
  // Reuse existing capacity for isolated nodes only if the page already
  // contains their exact boundary or an ancestor. This is context placement,
  // never a newly inferred relationship or deployment.
  const lineage=(lane:string|undefined)=>{
    const out:string[]=[];
    while(lane){out.push(lane);lane=parent.get(lane);}
    return out;
  };
  const pageContext=parts.map(p=>new Set([...p.ids].flatMap(id=>lineage(group(id)))));
  let packedIsolated=0;
  const isolated=model.nodes.filter(n=>!covered.has(n.id));
  if(options.contextPacking==="affinity")isolated.sort((a,b)=>order(a.id)-order(b.id));
  for(const n of isolated){
    if(options.contextPacking==="affinity"&&n.lane){
      const path=lineage(n.lane);
      let best=-1,bestScore=-Infinity;
      for(const [i,p] of parts.entries()){
        if(p.ids.size>=maxNodes)continue;
        const affinity=path.findIndex(l=>pageContext[i]!.has(l));
        if(affinity<0)continue;
        const score=(path.length-affinity)*1000-p.ids.size;
        if(score>bestScore){best=i;bestScore=score;}
      }
      if(best>=0){parts[best]!.ids.add(n.id);path.forEach(l=>pageContext[best]!.add(l));packedIsolated++;continue;}
    }
    if(current.ids.size>=maxNodes)flush();
    current.ids.add(n.id);
  }
  flush();
  const primary=new Map<string,number>();
  const edgePage=new Map<number,number>();
  const usedLanes=new Set<string>();
  const views=parts.map((part,i)=>{
    const page=i+1;
    const own=model.nodes.filter(n=>part.ids.has(n.id));
    own.forEach(n=>{if(!primary.has(n.id))primary.set(n.id,page);});
    const needed=new Set<string>();
    for(const n of own){
      let lane=n.lane;
      while(lane&&!needed.has(lane)){needed.add(lane);usedLanes.add(lane);lane=parent.get(lane);}
    }
    const pageLanes=lanes.filter(l=>needed.has(l));
    const laneParents=(model.laneParents??[]).filter(p=>needed.has(p.lane)&&needed.has(p.parent));
    const selected=[...part.edgeIndices].sort((a,b)=>a-b);
    selected.forEach(index=>{if(edgePage.has(index))throw new Error("split duplicated relationship");edgePage.set(index,page);});
    // Keep original metadata (including evidence and access) unchanged.
    const {lanes:_,laneParents:__,boundaryMetadata:___,pageId:____,...base}=model;
    const view:C4Model={...base,title:model.title+" — "+page+"/"+parts.length,detail:"compact",nodes:own,edges:selected.map(index=>model.edges[index]!),
      ...(own.every(n=>n.lane!==undefined)&&pageLanes.length?{lanes:pageLanes}:{}),...(laneParents.length?{laneParents}:{}),...(model.boundaryMetadata?{boundaryMetadata:model.boundaryMetadata.filter(m=>needed.has(m.lane))}:{})};
    return view;
  });
  if(primary.size!==model.nodes.length||edgePage.size!==model.edges.length)throw new Error("split coverage mismatch");
  const documents:C4Document[]=[];
  for(let i=0;i<views.length;i+=12)documents.push({title:model.title+" — volume "+(Math.floor(i/12)+1),pages:views.slice(i,i+12)});
  const navigation=views.map((view,i)=>({page:i+1,volume:Math.floor(i/12)+1,localPage:i%12+1,
    title:view.title,nodeIds:view.nodes.map(n=>n.id),edgeIndices:[...parts[i]!.edgeIndices].sort((a,b)=>a-b)}));
  // Overview pages are navigation artifacts, not deployed architecture nodes.
  // Keep the original partition/coverage intact; indexed documents are optional.
  const indexedDocuments:C4Document[]=[];
  const indexedNavigation:{page:number;volume:number;localPage:number}[]=[];
  if(options.includeOverview)for(let i=0;i<views.length;i+=11){
    const slice=views.slice(i,i+11),volume=Math.floor(i/11)+1;
    const overview:C4Model={title:"Navigation index — volume "+volume,kind:model.kind,detail:"compact",state:"unknown",
      nodes:slice.map((v,j)=>({id:"nav_"+(i+j+1),kind:"info",name:"Detail page "+(i+j+1),summary:v.nodes.length+" nodes / "+v.edges.length+" links",pageLink:j+2})),edges:[]};
    slice.forEach((_,j)=>indexedNavigation.push({page:i+j+1,volume,localPage:j+2}));
    indexedDocuments.push({title:model.title+" — indexed volume "+volume,pages:[overview,...slice]});
  }
  return {documents,...(options.includeOverview?{indexedDocuments,indexedNavigation}:{}),optimization:{strategy:search.strategy,baseline:search.baseline,candidates:search.candidates,contextPacking:options.contextPacking??"separate",packedIsolated},navigation,coverage:{nodes:model.nodes.length,edges:model.edges.length,pages:views.length,volumes:documents.length,
    nodeInstances:parts.reduce((n,p)=>n+p.ids.size,0),duplicatedNodeInstances:parts.reduce((n,p)=>n+p.ids.size,0)-model.nodes.length,
    originalBoundaries:lanes,originalHierarchy:model.laneParents??[],emptyOrUnusedBoundaries:lanes.filter(l=>!usedLanes.has(l)),
    nodePages:model.nodes.map(n=>({id:n.id,primary:primary.get(n.id),pages:parts.flatMap((p,i)=>p.ids.has(n.id)?[i+1]:[])})),
    edgePages:model.edges.map((e,i)=>({index:i,ref:e.ref??null,page:edgePage.get(i)}))},
    notes:["A repeated node is context, not a second deployed instance.","Relationships occur exactly once. Page numbers are global across volumes.","Unused/empty boundaries are retained in the coverage inventory, not rendered as empty diagrams.","Split budgets are structural limits, not proof of render quality."]};
}
