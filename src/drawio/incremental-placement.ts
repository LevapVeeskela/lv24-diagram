import {importC4Drawio} from "./c4-import.js";
import {boundaryCaptionHeight,nodeDimensions,validateModel,visibleNodes} from "./c4ppr.js";
import type {ExternalPlacement} from "./elk-placement.js";
import type {C4Model} from "./c4ppr-types.js";
import type {Rect} from "./orthogonal.js";
import {hierarchyPlacement} from "./hierarchy-placement.js";

export const nativePageLinks=(xml:string)=>[...xml.matchAll(/ link="data:page\/id,c4-ppr-([1-9]|1[0-2])"/g)].map(m=>m[0]);
export const geometryPageXml=(xml:string)=>xml.replace(/ link="data:page\/id,c4-ppr-(?:[1-9]|1[0-2])"/g,' link="data:page/id,c4-ppr"');

type Xml={tag:string;attrs:Record<string,string>;children:Xml[]};
const overlaps=(a:Rect,b:Rect,gap=0)=>a.x<b.x+b.w+gap&&b.x<a.x+a.w+gap&&a.y<b.y+b.h+gap&&b.y<a.y+a.h+gap;
const names=(m:C4Model)=>[...new Set([...(m.lanes??[]),...m.nodes.flatMap(n=>n.lane?[n.lane]:[]),...(m.laneParents??[]).flatMap(p=>[p.lane,p.parent]),...(m.boundaryMetadata??[]).map(b=>b.lane)])].sort();
const parents=(m:C4Model)=>new Map((m.laneParents??[]).map(p=>[p.lane,p.parent]));
/** Only reuse complete native semantic geometry, never render the previous XML.
 * Resolve nested relative rectangles into absolute model coordinates. */
export function readNativePlacement(xml:string){
 const r=importC4Drawio(geometryPageXml(xml));
 if(!r.complete||r.document.pages.length!==1||!/^\s*<mxfile host="lv24-diagram"/.test(xml))throw new Error("incremental baseline must be a complete single native page");
 const model=r.document.pages[0]!,graph=r.inventory[0]!.graph;
 const root=graph.children.find(c=>c.tag==="root")!;
 const cells=new Map<string,{raw:Xml;cell:Xml}>();
 for(const raw of root.children){
  const cell=raw.tag==="mxCell"?raw:raw.children.find(c=>c.tag==="mxCell");
  const id=raw.attrs.id??cell?.attrs.id;
  if(cell&&id)cells.set(id,{raw,cell});
 }
 const memo=new Map<string,Rect>(),visiting=new Set<string>();
 function rect(id:string):Rect{
  const cached=memo.get(id);if(cached)return cached;
  if(visiting.has(id))throw new Error("cyclic baseline geometry");
  visiting.add(id);
  const c=cells.get(id)?.cell,g=c?.children.find(v=>v.tag==="mxGeometry")?.attrs;
  if(!c||!g||g.relative==="1")throw new Error("missing absolute baseline geometry");
  const p={x:Number(g.x??0),y:Number(g.y??0),w:Number(g.width),h:Number(g.height)};
  if(Object.values(p).some(v=>!Number.isFinite(v)||Math.abs(v)>100000)||p.w<=0||p.h<=0)throw new Error("invalid baseline rectangle");
  const parent=c.attrs.parent;
  if(parent&&parent!=="1"&&parent!=="0"){const q=rect(parent);p.x+=q.x;p.y+=q.y;}
  visiting.delete(id);memo.set(id,p);return p;
 }
 const placement:ExternalPlacement={nodes:Object.create(null),lanes:Object.create(null)};
 for(const n of visibleNodes(model))placement.nodes[n.id]=rect(n.id);
 for(const [id,c] of cells)if(c.raw.attrs.c4Boundary==="1"){
  const lane=c.raw.attrs.c4BoundaryName??c.raw.attrs.value;
  if(!lane)throw new Error("missing baseline boundary name");
  placement.lanes[lane]=rect(id);
 }
 return {model,placement};
}
export function incrementalPlacement(before:ReturnType<typeof readNativePlacement>,after:C4Model,allowGrowth=false):ExternalPlacement{
 validateModel(after);
 const old=before.model,prev=before.placement;
 if(old.kind!==after.kind||old.boundaryStyle!==after.boundaryStyle&&((old.boundaryStyle??"header")!==(after.boundaryStyle??"header")))throw new Error("incompatible baseline view or boundary style");
 const ns=names(after),oldNs=names(old),pa=parents(after),pb=parents(old);
 if(JSON.stringify(ns)!==JSON.stringify(oldNs)||ns.some(n=>pa.get(n)!==pb.get(n)))throw new Error("boundary structure changed; full layout required");
 const result:ExternalPlacement={nodes:Object.create(null),lanes:Object.create(null)};
 for(const n of ns){const p=prev.lanes[n];if(!p)throw new Error("missing baseline boundary");result.lanes[n]={...p};}
 const oldNodes=new Map(old.nodes.map(n=>[n.id,n]));
 const target=visibleNodes(after);
 const inside=(p:Rect,n:typeof target[number])=>{
  if(!n.lane)return ns.filter(l=>!pa.has(l)).every(l=>!overlaps(p,result.lanes[l]!,24));
  const b=result.lanes[n.lane]!,caption=boundaryCaptionHeight(after,n.lane,b.w);
  const top=after.boundaryStyle==="footer"?24:Math.max(24,caption+16),bottom=after.boundaryStyle==="footer"?Math.max(24,caption+16):24;
  return p.x>=b.x+24&&p.y>=b.y+top&&p.x+p.w<=b.x+b.w-24&&p.y+p.h<=b.y+b.h-bottom&&
   ns.filter(l=>pa.get(l)===n.lane).every(l=>!overlaps(p,result.lanes[l]!,16));
 };
 for(const n of target){
  const p=prev.nodes[n.id],o=oldNodes.get(n.id),size=nodeDimensions(after,n);
  if(p&&o?.kind===n.kind&&o.lane===n.lane&&p.w===size.w&&p.h===size.h&&inside(p,n)&&Object.values(result.nodes).every(q=>!overlaps(p,q)))result.nodes[n.id]={...p};
 }
 for(const n of target){
  if(result.nodes[n.id])continue;
  const size=nodeDimensions(after,n),lane=n.lane?result.lanes[n.lane]:undefined;
  const occupied=Object.values(result.nodes);
  const rootRight=Math.max(40,...occupied.map(p=>p.x+p.w),...Object.values(result.lanes).map(p=>p.x+p.w));
  const candidates:Rect[]=[];
  if(prev.nodes[n.id])candidates.push({...prev.nodes[n.id]!,...size});
  if(lane){
   const caption=boundaryCaptionHeight(after,n.lane!,lane.w);
   for(let y=lane.y+(after.boundaryStyle==="footer"?24:Math.max(24,caption+16));y+size.h<=lane.y+lane.h-24&&candidates.length<5000;y+=24)
    for(let x=lane.x+24;x+size.w<=lane.x+lane.w-24&&candidates.length<5000;x+=24)candidates.push({x,y,...size});
  }else{
   for(const p of occupied)for(const [x,y] of [[p.x,p.y+p.h+80],[p.x+p.w+80,p.y]])candidates.push({x:x!,y:y!,...size});
   candidates.push({x:rootRight+80,y:80,...size});
  }
  const valid=candidates.filter(p=>inside(p,n)&&occupied.every(q=>!overlaps(p,q,40)));
  const anchor=prev.nodes[n.id]??{x:40,y:80};
  valid.sort((a,b)=>Math.abs(a.x-anchor.x)+Math.abs(a.y-anchor.y)-Math.abs(b.x-anchor.x)-Math.abs(b.y-anchor.y));
  if(!valid.length&&allowGrowth&&lane&&n.lane){
   const base=Object.fromEntries(Object.entries(result.lanes).map(([k,v])=>[k,{...v}]));
   const restore=()=>{for(const [k,v] of Object.entries(base))result.lanes[k]={...v};};
   // Bottom/right growth only: never translate an existing boundary.
   for(const direction of ["bottom","right"] as const){
    restore();
    const b=result.lanes[n.lane]!,caption=boundaryCaptionHeight(after,n.lane,b.w);
    const p:Rect=direction==="bottom"?{x:b.x+32,y:b.y+b.h+48,...size}:{x:b.x+b.w+48,y:b.y+Math.max(80,caption+32),...size};
    let child=p,key:string|undefined=n.lane;
    while(key){
     const box=result.lanes[key]!,cap=boundaryCaptionHeight(after,key,box.w);
     box.w=Math.max(box.w,child.x+child.w+32-box.x);
     box.h=Math.max(box.h,child.y+child.h+Math.max(48,after.boundaryStyle==="footer"?cap+24:0)-box.y);
     child=box;key=pa.get(key);
    }
    const siblingClear=ns.every((l,i)=>ns.slice(i+1).every(k=>pa.get(l)!==pa.get(k)||!overlaps(result.lanes[l]!,result.lanes[k]!,16)));
    const rootClear=target.filter(v=>!v.lane&&result.nodes[v.id]).every(v=>inside(result.nodes[v.id]!,v));
    const childrenClear=ns.every(l=>{
     const parent=pa.get(l);if(!parent)return true;
     const b=result.lanes[parent]!,q=result.lanes[l]!,cap=boundaryCaptionHeight(after,parent,b.w);
     return q.x>=b.x+16&&q.y>=b.y+(after.boundaryStyle==="footer"?16:Math.max(16,cap+16))&&q.x+q.w<=b.x+b.w-16&&q.y+q.h<=b.y+b.h-(after.boundaryStyle==="footer"?Math.max(16,cap+16):16);
    });
    if(siblingClear&&rootClear&&childrenClear&&inside(p,n)&&occupied.every(q=>!overlaps(p,q,40))&&target.every(v=>!result.nodes[v.id]||inside(result.nodes[v.id]!,v))){
     valid.push(p);break;
    }
    restore();
   }
  }
  if(!valid.length)throw new Error("no free slot in existing boundary; full layout required");
  result.nodes[n.id]=valid[0]!;
 }
 return result;
}
export function placementStability(before:ExternalPlacement,after:ExternalPlacement){
 const ids=Object.keys(after.nodes).filter(id=>before.nodes[id]);
 const movement=ids.map(id=>Math.hypot(after.nodes[id]!.x-before.nodes[id]!.x,after.nodes[id]!.y-before.nodes[id]!.y));
 return {matched:ids.length,stationary:movement.filter(d=>d<.01).length,moved:movement.filter(d=>d>=.01).length,
  added:Object.keys(after.nodes).length-ids.length,removed:Object.keys(before.nodes).length-ids.length,
  totalDisplacement:Math.round(movement.reduce((n,d)=>n+d,0)*100)/100,maxDisplacement:Math.round(Math.max(0,...movement)*100)/100};
}

/** Reuse only numerical route geometry of exactly unchanged relationships.
 * The new XML remains authoritative for every semantic attribute and style.
 * Native edges are top-level; unsupported geometry is not reused. */
export function reuseUnchangedRoutes(before:ReturnType<typeof readNativePlacement>,previousXml:string,xml:string){
 const after=readNativePlacement(xml);
 const old=importC4Drawio(previousXml),next=importC4Drawio(xml);
 const same=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
 function canonical(v:unknown):unknown{
  if(Array.isArray(v))return v.map(canonical);
  if(v&&typeof v==="object")return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,val])=>[k,canonical(val)]));
  return v;
 }
 const m=before.model,n=after.model;
 if(m.detail!==n.detail||m.edgeLabels!==n.edgeLabels||m.directBoundaryEndpoints!==n.directBoundaryEndpoints)return {xml,reused:0};
 const identity=(e:C4Model["edges"][number])=>JSON.stringify(e.sourceId?["source",e.sourceId]:e.ref?["ref",e.ref]:["endpoints",e.from,e.to]);
 const indices=new Map<string,number[]>();
 for(const [i,e] of m.edges.entries()){const k=identity(e),list=indices.get(k)??[];list.push(i);indices.set(k,list);}
 const count=new Map<string,number>();for(const e of n.edges){const k=identity(e);count.set(k,(count.get(k)??0)+1);}
 const cells=(r:ReturnType<typeof importC4Drawio>)=>r.inventory[0]!.graph.children.find(c=>c.tag==="root")!.children.filter(c=>c.children.some(x=>x.tag==="mxCell"&&x.attrs.edge==="1"));
 const a=cells(old),b=cells(next);
 if(a.length!==m.edges.length||b.length!==n.edges.length)return {xml,reused:0};
 const unchangedEndpoint=(id:string)=>{
  const x=m.nodes.find(v=>v.id===id),y=n.nodes.find(v=>v.id===id);
  if(!x||!y||x.kind!==y.kind||x.lane!==y.lane)return false;
  const p=x.kind==="boundary-endpoint"&&m.directBoundaryEndpoints?before.placement.lanes[x.lane!]:before.placement.nodes[id];
  const q=y.kind==="boundary-endpoint"&&n.directBoundaryEndpoints?after.placement.lanes[y.lane!]:after.placement.nodes[id];
  return Boolean(p&&q&&same(p,q));
 };
 const num=(v:string|undefined)=>{
  if(v===undefined||!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(v)||!Number.isFinite(Number(v))||Math.abs(Number(v))>100000)throw new Error("invalid route coordinate");
  return String(Number(v));
 };
 let result=xml,reused=0;
 for(const [j,e] of n.edges.entries()){
  const key=identity(e),ids=indices.get(key);
  if(ids?.length!==1||count.get(key)!==1||!same(m.edges[ids[0]!],e)||!unchangedEndpoint(e.from)||!unchangedEndpoint(e.to))continue;
  const raw=a[ids[0]!]!,target=b[j]!;
  const c=raw.children.find(x=>x.tag==="mxCell")!,g=c.children.find(x=>x.tag==="mxGeometry");
  const t=target.children.find(x=>x.tag==="mxCell")!;
  if(!g||g.attrs.relative!=="1"||!/^edge_\d+$/.test(target.attrs.id??""))continue;
  const ports=["exitX","exitY","entryX","entryY"];
  const style=(s:string)=>new Map(s.split(";").filter(p=>p.includes("=")).map(p=>[p.slice(0,p.indexOf("=")),p.slice(p.indexOf("=")+1)]));
  const prior=style(c.attrs.style??""),current=style(t.attrs.style??"");
  if(prior.get("noEdgeStyle")!=="1"||current.get("noEdgeStyle")!=="1"||prior.get("exitPerimeter")!=="0"||prior.get("entryPerimeter")!=="0")continue;
  try{
   const replacements=new Map(ports.map(k=>[k,num(prior.get(k))]));
   if([...replacements.values()].some(v=>Number(v)<0||Number(v)>1))continue;
   const array=g.children.find(x=>x.tag==="Array"&&x.attrs.as==="points"),offset=g.children.find(x=>x.tag==="mxPoint"&&x.attrs.as==="offset");
   if(!array||!offset||array.children.length>1000||array.children.some(x=>x.tag!=="mxPoint"))continue;
   const geometry='<mxGeometry x="'+num(g.attrs.x)+'" relative="1" as="geometry"><Array as="points">'+array.children.map(p=>'<mxPoint x="'+num(p.attrs.x)+'" y="'+num(p.attrs.y)+'" />').join("")+'</Array><mxPoint as="offset" x="'+num(offset.attrs.x)+'" y="'+num(offset.attrs.y)+'" /></mxGeometry>';
   const id=target.attrs.id!,pattern=new RegExp('(<object [^>]* id="'+id+'">)([\\s\\S]*?)(</object>)','g'),matches=[...result.matchAll(pattern)];
   if(matches.length!==1)continue;
   const match=matches[0]!,body=match[2]!;
   const updated=body.replace(/<mxCell style="[^"]*"/,part=>part.replace(/(exitX|exitY|entryX|entryY)=[^;"]*;/g,(_,k:string)=>k+"="+replacements.get(k)+";")).replace(/<mxGeometry [\s\S]*?<\/mxGeometry>/,geometry);
   if(updated===body)continue;
   result=result.slice(0,match.index)+match[1]+updated+match[3]+result.slice(match.index!+match[0].length);reused++;
  }catch{/* unsupported numeric geometry stays newly routed */}
 }
 return {xml:result,reused};
}

/** Match only unambiguous native page identities. Navigation pages are not
 * compared using standalone geometry; their actual links stay document-relative. */
export function nativeBaselinePages(xml:string){
 const full=importC4Drawio(xml);
 if(!full.complete||!/^\s*<mxfile host="lv24-diagram"/.test(xml))throw new Error("incremental baseline must be complete native XML");
 const parts=[...xml.matchAll(/^  <diagram [^\r\n]*>[\s\S]*?^  <\/diagram>\r?$/gm)].map(m=>m[0]!);
 if(parts.length!==full.document.pages.length)throw new Error("unsupported native page serialization");
 return full.document.pages.map((model,i)=>{
  const standalone='<mxfile host="lv24-diagram">\n'+parts[i]!.replace(/id="c4-ppr-\d+"/,'id="c4-ppr"')+'\n</mxfile>';
  return {model,xml:standalone};
 });
}
export function matchBaselinePage(pages:ReturnType<typeof nativeBaselinePages>,target:C4Model,singleTarget:boolean){
 const matches=pages.filter(p=>p.model.kind===target.kind&&(target.pageId!==undefined?p.model.pageId===target.pageId:p.model.pageId===undefined&&(singleTarget&&pages.length===1||p.model.title===target.title)));
 if(matches.length!==1)return undefined;
 return matches[0];
}

/** Repack only affected top-level branches after hierarchy changes. Unaffected
 * branches retain their absolute rectangles; the target model owns all semantics. */
export function migrateHierarchy(before:ReturnType<typeof readNativePlacement>,after:C4Model):ExternalPlacement{
 validateModel(after);
 const old=before.model,prev=before.placement,pa=parents(after),pb=parents(old),ns=names(after),os=names(old);
 if(old.kind!==after.kind||(old.boundaryStyle??"header")!==(after.boundaryStyle??"header"))throw new Error("incompatible migration baseline");
 if(JSON.stringify(ns)===JSON.stringify(os)&&ns.every(n=>pa.get(n)===pb.get(n)))throw new Error("hierarchy unchanged");
 const fresh=hierarchyPlacement(after,{aspect:1.2,gap:100,order:"affinity"},n=>nodeDimensions(after,n),(l,w)=>boundaryCaptionHeight(after,l,w));
 const result:ExternalPlacement={nodes:Object.create(null),lanes:Object.create(null)};
 const root=(lane:string,parents:Map<string,string>)=>{while(parents.has(lane))lane=parents.get(lane)!;return lane;};
 const oldNodes=new Map(visibleNodes(old).map(n=>[n.id,n]));
 const target=visibleNodes(after),oldReal=visibleNodes(old);
 const compatible=(n:typeof target[number])=>{
  const o=oldNodes.get(n.id),p=prev.nodes[n.id],d=nodeDimensions(after,n);
  return Boolean(o&&p&&o.kind===n.kind&&o.lane===n.lane&&p.w===d.w&&p.h===d.h);
 };
 for(const l of ns.filter(l=>!pa.has(l))){
  const members=ns.filter(k=>root(k,pa)===l),prior=os.filter(k=>root(k,pb)===l);
  const nodes=target.filter(n=>n.lane&&root(n.lane,pa)===l);
  const oldGroup=oldReal.filter(n=>n.lane&&root(n.lane,pb)===l);
  if(JSON.stringify(members)!==JSON.stringify(prior)||members.some(k=>pa.get(k)!==pb.get(k)||!prev.lanes[k])||nodes.length!==oldGroup.length||!nodes.every(compatible))continue;
  // A changed caption can require a larger boundary; do not pin that branch.
  if(members.some(k=>boundaryCaptionHeight(old,k,prev.lanes[k]!.w)!==boundaryCaptionHeight(after,k,prev.lanes[k]!.w)))continue;
  for(const k of members)result.lanes[k]={...prev.lanes[k]!};
  for(const n of nodes)result.nodes[n.id]={...prev.nodes[n.id]!};
 }
 for(const n of target.filter(n=>!n.lane&&compatible(n)))result.nodes[n.id]={...prev.nodes[n.id]!};
 const pinned=[...Object.values(result.lanes),...Object.values(result.nodes)];
 if(!pinned.length)throw new Error("no independent branch to preserve");
 const remaining=[...ns.filter(l=>!result.lanes[l]).map(l=>fresh.lanes[l]!),...target.filter(n=>!result.nodes[n.id]).map(n=>fresh.nodes[n.id]!)];
 if(remaining.length){
  const dx=Math.max(...pinned.map(p=>p.x+p.w))+100-Math.min(...remaining.map(p=>p.x));
  const dy=Math.max(80,Math.min(...pinned.map(p=>p.y)))-Math.min(...remaining.map(p=>p.y));
  for(const l of ns)if(!result.lanes[l]){const p=fresh.lanes[l]!;result.lanes[l]={...p,x:p.x+dx,y:p.y+dy};}
  for(const n of target)if(!result.nodes[n.id]){const p=fresh.nodes[n.id]!;result.nodes[n.id]={...p,x:p.x+dx,y:p.y+dy};}
 }
 return result;
}
