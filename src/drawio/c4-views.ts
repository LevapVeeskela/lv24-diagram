import { createHash } from "node:crypto";
import { validateModel } from "./c4ppr.js";
import type { C4Model, C4Edge } from "./c4ppr-types.js";

export const viewFilters = ["acl","flow","changes","unknown"] as const;
export type ViewFilter = typeof viewFilters[number];
const matches = (e:C4Edge,filter:ViewFilter) => {
  switch(filter){
    case "acl": return e.access!==undefined;
    case "flow": return e.interaction!==undefined || Boolean(e.numbers);
    case "changes": return e.lifecycle!==undefined && e.lifecycle!=="existing" && e.lifecycle!=="unknown";
    case "unknown": return !e.access || e.access.evidence==="unknown" || e.access.modes.includes("unknown");
  }
};
/** A projection, never an authorization decision. Every selected edge is unchanged. */
export function filterC4(model:C4Model,filter:ViewFilter){
  validateModel(model);
  if(!viewFilters.includes(filter))throw new Error("unknown view filter");
  if(model.nodes.some(n=>n.pageLink!==undefined))throw new Error("filtering linked views requires explicit link remapping");
  const edgeIndices=model.edges.flatMap((e,i)=>matches(e,filter)?[i]:[]);
  const selected=new Set(edgeIndices);
  const ids=new Set(edgeIndices.flatMap(i=>[model.edges[i]!.from,model.edges[i]!.to]));
  for(const n of model.nodes)if((filter==="changes"&&n.lifecycle&&n.lifecycle!=="existing"&&n.lifecycle!=="unknown")||(filter==="unknown"&&(!n.evidence||n.evidence==="unknown")))ids.add(n.id);
  const nodes=model.nodes.filter(n=>ids.has(n.id));
  const edges=edgeIndices.map(i=>model.edges[i]!);
  const parent=new Map((model.laneParents??[]).map(p=>[p.lane,p.parent]));
  const needed=new Set<string>();
  for(const n of nodes)for(let lane=n.lane;lane&&!needed.has(lane);lane=parent.get(lane))needed.add(lane);
  const {lanes:_,laneParents:__,boundaryMetadata:___,pageId:____,...base}=model;
  const view:C4Model={...base,title:model.title+" [filtered: "+filter+"]",nodes,edges,
    ...(model.lanes?{lanes:model.lanes.filter(l=>needed.has(l))}:{}),
    ...(model.boundaryMetadata?{boundaryMetadata:model.boundaryMetadata.filter(m=>needed.has(m.lane))}:{}),
    ...(model.laneParents?{laneParents:model.laneParents.filter(p=>needed.has(p.lane)&&needed.has(p.parent))}:{})};
  return {view: nodes.length?view:null,filter,coverage:{nodeIds:[...ids],edgeIndices,
    omittedNodeIds:model.nodes.filter(n=>!ids.has(n.id)).map(n=>n.id),
    omittedEdgeIndices:model.edges.flatMap((_,i)=>selected.has(i)?[]:[i])},
    note:"Filtered view only. Omission does not imply denied or nonexistent access."};
}

function stableId(prefix:string,value:unknown){return prefix+createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0,24);}
/** Aggregate only explicitly declared topology. Internal relationships are in
 * inventory, not self-loops. Aggregate edges carry no inferred permissions. */
export function overviewC4(model:C4Model,depth=1){
  if(!Number.isInteger(depth)||depth<1||depth>6)throw new Error("overview depth must be 1–6");
  validateModel(model);
  const parent=new Map((model.laneParents??[]).map(p=>[p.lane,p.parent]));
  const groups=new Map<string,{id:string;name:string;members:string[];internalEdgeIndices:number[]}>();
  const owners=new Map<string,string>();
  for(const n of model.nodes){
    let lane=n.lane;
    if(model.lanes&&lane&&!model.lanes.includes(lane))lane=undefined;
    if(lane){
      const path=[lane];let p=parent.get(lane);
      while(p){path.unshift(p);p=parent.get(p);}
      lane=path[Math.min(depth,path.length)-1];
    }
    const key=JSON.stringify(lane?["lane",lane]:["node",n.id]);
    const id=stableId("overview_",key);
    const group=groups.get(id)??{id,name:lane??n.name,members:[],internalEdgeIndices:[]};
    group.members.push(n.id);groups.set(id,group);owners.set(n.id,id);
  }
  const links=new Map<string,{id:string;from:string;to:string;edgeIndices:number[]}>();
  model.edges.forEach((e,i)=>{
    const from=owners.get(e.from)!,to=owners.get(e.to)!;
    if(from===to){groups.get(from)!.internalEdgeIndices.push(i);return;}
    const id=stableId("aggregate_",[from,to]);
    const link=links.get(id)??{id,from,to,edgeIndices:[]};
    link.edgeIndices.push(i);links.set(id,link);
  });
  const inventory={groups:[...groups.values()],links:[...links.values()]};
  const nodeCount=groups.size,edgeCount=links.size;
  // No arbitrary merging of unrelated systems merely to fit a budget.
  const view:C4Model|null=nodeCount>0&&nodeCount<=80&&edgeCount<=160?{
    title:model.title+" [aggregate topology; not ACL]",kind:"C2",state:model.state??"unknown",detail:"compact",nodeSizing:"adaptive",layoutEngine:"hybrid",
    nodes:inventory.groups.map(g=>({id:g.id,kind:"system",name:g.name,summary:g.members.length+" source node(s); "+g.internalEdgeIndices.length+" internal link(s)"})),
    edges:inventory.links.map(l=>({from:l.from,to:l.to,sourceId:l.id,name:l.edgeIndices.length+" links"}))
  }:null;
  return {view,inventory,depth,coverage:{nodes:model.nodes.length,edges:model.edges.length,groups:nodeCount,aggregateLinks:edgeCount},
    note:view?"Aggregate topology only. Original access, evidence and protocols remain in source model and indexed relationships; no permission inferred.":"No bounded overview candidate; inspect inventory or partition the source."};
}
