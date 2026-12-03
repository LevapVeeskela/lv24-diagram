import { validateModel } from "./c4ppr.js";
import type { C4Model, C4Node, C4Edge, Lifecycle } from "./c4ppr-types.js";

type Change<T>={key:string;status:"added"|"removed"|"changed"|"unchanged";before?:T;after?:T;fields:string[]};
function canonical(v:unknown):unknown {
  if(Array.isArray(v))return v.map(canonical);
  if(v!==null&&typeof v==="object")return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)]));
  return v;
}
const equal=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function keyed<T>(items:readonly T[],key:(v:T)=>string):Map<string,T>{
  const map=new Map<string,T>();
  for(const item of items){const k=key(item);if(map.has(k))throw new Error("ambiguous identity: "+k+"; assign unique stable IDs/refs");map.set(k,item);}
  return map;
}
function compare<T extends object>(a:Map<string,T>,b:Map<string,T>):Change<T>[]{
  return [...new Set([...a.keys(),...b.keys()])].map(key=>{
    const before=a.get(key),after=b.get(key);
    const fields=before&&after?[...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>k!=="lifecycle"&&!equal((before as Record<string,unknown>)[k],(after as Record<string,unknown>)[k])):[];
    return {key,status:!before?"added":!after?"removed":fields.length?"changed":"unchanged",...(before?{before}:{}),...(after?{after}:{}),fields};
  });
}
function edgeIdentity(e:C4Edge){
  // Parallel relationships without distinct refs are intentionally ambiguous.
  return e.ref?"ref:"+e.ref:e.sourceId?"source:"+e.sourceId:"endpoints:"+JSON.stringify([e.from,e.to]);
}
const life=(status:Change<object>["status"]):Lifecycle=>status==="added"?"new":status==="removed"?"removed":status==="changed"?"changed":"existing";
function normalizeEdge(e:C4Edge):C4Edge{
  const {displayRef:_,...semantic}=e;
  return {...semantic,...(e.access?{access:{...e.access,modes:[...new Set(e.access.modes)].sort()}}:{})};
}
function lanes(m:C4Model){
  return [...new Set([...(m.lanes??[]),...m.nodes.flatMap(n=>n.lane?[n.lane]:[]),...(m.laneParents??[]).flatMap(p=>[p.lane,p.parent]),...(m.boundaryMetadata??[]).map(m=>m.lane)])];
}
function hierarchy(m:C4Model){
  const p=new Map((m.laneParents??[]).map(x=>[x.lane,x.parent]));
  return keyed(lanes(m).map(name=>({name,parent:p.get(name)??null,...(m.boundaryMetadata?.find(x=>x.lane===name)?{metadata:m.boundaryMetadata.find(x=>x.lane===name)!}:{})})),v=>v.name);
}
/** Stable ID / relationship-ref comparison. No matching by labels, positions or similarity.
 * Changed entries retain both values in the report; overlay draws the target value. */
export function diffC4(before:C4Model,after:C4Model){
  validateModel(before);validateModel(after);
  if(before.kind!==after.kind)throw new Error("compare the same view kind");
  const nodes=compare(keyed(before.nodes,n=>n.id),keyed(after.nodes,n=>n.id));
  const edges=compare(keyed(before.edges.map(normalizeEdge),edgeIdentity),keyed(after.edges.map(normalizeEdge),edgeIdentity));
  const boundaries=compare(hierarchy(before),hierarchy(after));
  const overlayNodes:C4Node[]=nodes.map(n=>({...n.after??n.before!,lifecycle:life(n.status)}));
  const overlayEdges:C4Edge[]=edges.map(e=>({...e.after??e.before!,lifecycle:life(e.status)}));
  const targetLanes=lanes(after);
  const allLanes=[...new Set([...targetLanes,...lanes(before)])];
  // Target hierarchy wins for existing boundaries. Removed boundaries are
  // kept as roots to avoid introducing a cycle in the merged visual overlay.
  const parents=after.laneParents??[];
  const overlay:C4Model={title:before.title+" → "+after.title+" (diff)",kind:after.kind,state:after.state??"unknown",
    detail:"compact",nodes:overlayNodes,edges:overlayEdges,
    ...(after.directBoundaryEndpoints?{directBoundaryEndpoints:true}:{}),
    ...(after.boundaryStyle?{boundaryStyle:after.boundaryStyle}:{}),
    ...(before.boundaryMetadata||after.boundaryMetadata?{boundaryMetadata:allLanes.flatMap(l=>{const m=after.boundaryMetadata?.find(x=>x.lane===l)??before.boundaryMetadata?.find(x=>x.lane===l);return m?[m]:[];})}:{}),
    ...(overlayNodes.every(n=>n.lane!==undefined)&&allLanes.length?{lanes:allLanes}:{}),
    ...(parents.length?{laneParents:parents}:{} )};
  const count=(items:Change<object>[])=>Object.fromEntries(["added","removed","changed","unchanged"].map(s=>[s,items.filter(i=>i.status===s).length]));
  return {before:{title:before.title,state:before.state??"unknown"},after:{title:after.title,state:after.state??"unknown"},
    summary:{nodes:count(nodes),edges:count(edges),boundaries:count(boundaries)},nodes,edges,boundaries,overlay};
}
