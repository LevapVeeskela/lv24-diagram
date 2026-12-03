import {importC4Drawio} from "./c4-import.js";
import {readNativePlacement,nativePageLinks} from "./incremental-placement.js";
import {diffC4} from "./c4-diff.js";
import type {C4Edge} from "./c4ppr-types.js";
const identity=(e:C4Edge)=>e.sourceId?"source:"+e.sourceId:e.ref?"ref:"+e.ref:"endpoints:"+JSON.stringify([e.from,e.to]);
function signatures(xml:string){
 const {model,placement}=readNativePlacement(xml),imp=importC4Drawio(xml);
 const objects=imp.inventory[0]!.graph.children.find(c=>c.tag==="root")!.children.filter(c=>c.children.some(x=>x.tag==="mxCell"&&x.attrs.edge==="1"));
 if(objects.length!==model.edges.length)throw new Error("unsupported native edge serialization");
 const counts=new Map<string,number>();for(const e of model.edges){const k=identity(e);counts.set(k,(counts.get(k)??0)+1);}
 const signatures=new Map<string,{route:string;label:string}>();
 let ambiguous=0,unsupported=0;
 for(const [i,e] of model.edges.entries()){
  const key=identity(e);if(counts.get(key)!==1){ambiguous++;continue;}
  const c=objects[i]!.children.find(x=>x.tag==="mxCell")!,g=c.children.find(x=>x.tag==="mxGeometry");
  const style=new Map((c.attrs.style??"").split(";").filter(p=>p.includes("=")).map(p=>[p.slice(0,p.indexOf("=")),p.slice(p.indexOf("=")+1)]));
  const point=(x:string|undefined)=>x===undefined?NaN:Number(x);
  const ports=["exitX","exitY","entryX","entryY"].map(k=>point(style.get(k)));
  const arr=g?.children.find(x=>x.tag==="Array"&&x.attrs.as==="points"),off=g?.children.find(x=>x.tag==="mxPoint"&&x.attrs.as==="offset");
  const waypoints=arr?.children.map(p=>[point(p.attrs.x),point(p.attrs.y)]),label=[point(g?.attrs.x),point(off?.attrs.x),point(off?.attrs.y)];
  const endpoint=(id:string)=>{
   const n=model.nodes.find(n=>n.id===id);
   return n?.kind==="boundary-endpoint"&&model.directBoundaryEndpoints?placement.lanes[n.lane!]:placement.nodes[id];
  };
  const a=endpoint(e.from),b=endpoint(e.to);
  if(!a||!b||!g||g.attrs.relative!=="1"||!arr||!off||style.get("noEdgeStyle")!=="1"||!waypoints||![...ports,...waypoints.flat(),...label].every(Number.isFinite)){unsupported++;continue;}
  const rect=(r:typeof a)=>[r.x,r.y,r.w,r.h];
  signatures.set(key,{route:JSON.stringify([e.from,e.to,rect(a),rect(b),ports,waypoints]),label:JSON.stringify(label)});
 }
 return {model,placement,signatures,ambiguous,unsupported};
}
/** Exact comparison of normalized native numeric geometry, not perceived
 * equivalence of actual rendered polylines. */
export function architectureEvolution(beforeXml:string,afterXml:string){
 const a=signatures(beforeXml),b=signatures(afterXml);
 const keys=[...b.signatures.keys()].filter(k=>a.signatures.has(k));
 const unchanged=keys.filter(k=>a.signatures.get(k)!.route===b.signatures.get(k)!.route);
 const labels=unchanged.filter(k=>a.signatures.get(k)!.label===b.signatures.get(k)!.label);
 const boundaries=Object.keys(b.placement.lanes).filter(k=>a.placement.lanes[k]);
 let resized=0,moved=0;
 for(const k of boundaries){
  const x=a.placement.lanes[k]!,y=b.placement.lanes[k]!;
  if(x.w!==y.w||x.h!==y.h)resized++;
  if(x.x!==y.x||x.y!==y.y)moved++;
 }
 const geometry={routes:{matched:keys.length,unchanged:unchanged.length,changed:keys.length-unchanged.length,unchangedWithLabel:labels.length,ambiguousBefore:a.ambiguous,ambiguousAfter:b.ambiguous,unsupportedBefore:a.unsupported,unsupportedAfter:b.unsupported},
 boundaries:{matched:boundaries.length,resized,moved}};
 try{
  if(nativePageLinks(beforeXml).length||nativePageLinks(afterXml).length)return {...geometry,semanticUnavailable:"navigation semantics require full-document comparison"};
  const d=diffC4(a.model,b.model);
  return {...geometry,semantic:d.summary,changes:{nodes:d.nodes.filter(x=>x.status!=="unchanged").map(({key,status,fields})=>({key,status,fields})),edges:d.edges.filter(x=>x.status!=="unchanged").map(({key,status,fields})=>({key,status,fields})),boundaries:d.boundaries.filter(x=>x.status!=="unchanged").map(({key,status,fields})=>({key,status,fields}))}};
 }catch(e){return {...geometry,semanticUnavailable:e instanceof Error?e.message:String(e)};}
}
