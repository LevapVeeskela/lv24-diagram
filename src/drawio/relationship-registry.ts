import {createHash} from "node:crypto";
import type {C4Model,C4Edge} from "./c4ppr-types.js";

/** Display-only IDs; never overwrite sourceId, ref, or ACL. Stable for unique
 * source identities, with deterministic occurrence suffixes for anonymous parallels. */
export function withReferenceLabels(model:C4Model):C4Model{
 const used=new Set(model.edges.flatMap(e=>e.displayRef?[e.displayRef]:[]));
 const seen=new Map<string,number>();
 const edges=model.edges.map(e=>{
  if(e.displayRef)return {...e};
  const identity=JSON.stringify(e.sourceId?["source",e.sourceId]:e.ref?["ref",e.ref]:["endpoints",e.from,e.to]);
  const occurrence=(seen.get(identity)??0)+1;seen.set(identity,occurrence);
  const hash=createHash("sha256").update(identity+"#"+occurrence).digest("hex").toUpperCase();
  let displayRef="R"+hash.slice(0,5),n=5;
  while(used.has(displayRef)&&n<hash.length)displayRef="R"+hash.slice(0,++n);
  if(used.has(displayRef))throw new Error("display reference collision");
  used.add(displayRef);return {...e,displayRef};
 });
 return {...model,edgeLabels:"reference",edges};
}
export function relationshipRegistry(model:C4Model){
 const nodes=new Map(model.nodes.map(n=>[n.id,n.name]));
 return {title:model.title,kind:model.kind,state:model.state??"unknown",relationships:model.edges.map((edge,index)=>({
  index,displayRef:edge.displayRef??null,sourceName:nodes.get(edge.from)??edge.from,targetName:nodes.get(edge.to)??edge.to,
  edge:structuredClone(edge),accessStatus:edge.access?edge.access.evidence:"unknown"
 }))};
}
