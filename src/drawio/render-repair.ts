import type {RenderedCell,RenderedGeometryAudit} from "./render-quality.js";
import {labelAssociation} from "./label-association.js";
import {overlapArea,segmentHitsRect,type Rect,type Point} from "./orthogonal.js";

const hits=(path:Point[],r:Rect)=>path.slice(1).some((p,i)=>segmentHitsRect(path[i]!,p,r));
const inflate=(r:Rect,pad:number):Rect=>({x:r.x-pad,y:r.y-pad,w:r.w+2*pad,h:r.h+2*pad});

/** Only edit numeric offset attributes of native generated edge objects.
 * Do not change routes, terminals, semantic attributes, or label contents. */
export function translateEdgeLabel(xml:string,id:string,dx:number,dy:number):string|undefined{
 if(!/^edge_[1-9]\d*$/.test(id)||![dx,dy].every(Number.isFinite))return;
 const pattern=new RegExp('(<object [^>]* id="'+id+'">[\\s\\S]*?<mxPoint as="offset" x=")([-+\\d.eE]+)(" y=")([-+\\d.eE]+)(" \\/>)','g');
 // Anchor each match at its own object: no crossing an object terminator.
 const matches=[...xml.matchAll(pattern)];
 if(matches.length!==1)return;
 const m=matches[0]!;
 if(m[0].includes("</object>")||!Number.isFinite(Number(m[2]))||!Number.isFinite(Number(m[4])))return;
 const round=(n:number)=>Math.round(n*1000)/1000;
 return xml.slice(0,m.index)+m[1]+round(Number(m[2])+dx)+m[3]+round(Number(m[4])+dy)+m[5]+xml.slice(m.index!+m[0].length);
}

/** One conservative repair pass based on measured viewer text boxes.
 * The caller MUST independently render and strictly verify the result. */
export function repairRenderedLabels(xml:string,cells:readonly RenderedCell[],audit:RenderedGeometryAudit){
 if(audit.verified||[audit.missingGeometry,audit.edgeNode,audit.nodeTextOverflow,audit.nodeNode,audit.sharedSegments,audit.boundaryContainment,audit.boundaryOverlap,audit.boundaryEndpointErrors,audit.canvasClipping].some(a=>a.length))return;
 const edges=cells.filter(c=>c.kind==="edge"),byId=new Map(edges.map(e=>[e.id,e]));
 const ids=new Set<string>();
 for(const pair of audit.edgeText){
  const target=edges.find(e=>pair.endsWith(":"+e.id));
  if(!target?.text)return;ids.add(target.id);
 }
 for(const pair of audit.labelNode){
  const source=edges.find(e=>pair.startsWith(e.id+":"));
  if(!source?.text)return;ids.add(source.id);
 }
 for(const pair of audit.labelLabel){
  const [a,b]=pair.split(":");
  if(!a||!b||!byId.has(a)||!byId.has(b))return;
  ids.add(a);ids.add(b);
 }
 if(!ids.size||ids.size>8)return;
 const fixed=cells.flatMap(c=>c.kind==="node"?(c.box?[c.box]:[]):c.kind!=="edge"&&c.text?[c.text]:[]);
 const extents=[...fixed,...edges.flatMap(e=>e.text?[e.text]:[])];
 const points=edges.flatMap(e=>e.points??[]);
 const left=Math.min(...extents.map(r=>r.x),...points.map(p=>p.x));
 const top=Math.min(...extents.map(r=>r.y),...points.map(p=>p.y));
 const right=Math.max(...extents.map(r=>r.x+r.w),...points.map(p=>p.x));
 const bottom=Math.max(...extents.map(r=>r.y+r.h),...points.map(p=>p.y));
 const boxes=new Map(edges.flatMap(e=>e.text?[[e.id,e.text] as const]:[]));
 let result=xml;const moves:{id:string;dx:number;dy:number}[]=[];
 for(const id of ids){
  const edge=byId.get(id)!,box=boxes.get(id);
  if(!box||!edge.points||edge.points.length<2)return;
  const obstacles=[...fixed,...[...boxes].filter(([k])=>k!==id).map(([,r])=>r)].map(r=>inflate(r,4));
  const paths=edges.filter(e=>e.id!==id).flatMap(e=>e.points?[e.points]:[]);
  let best:{box:Rect;dx:number;dy:number;score:number}|undefined;
  for(let dx=-96;dx<=96;dx+=8)for(let dy=-96;dy<=96;dy+=8){
   if(!dx&&!dy)continue;
   const candidate={...box,x:box.x+dx,y:box.y+dy},padded=inflate(candidate,4);
   if(candidate.x<left||candidate.y<top||candidate.x+candidate.w>right||candidate.y+candidate.h>bottom)continue;
   if(obstacles.some(r=>overlapArea(r,candidate)>1e-6)||paths.some(p=>hits(p,padded)))continue;
   const a=labelAssociation(candidate,edge.points,paths);
   const score=(Number(a.detached)+Number(a.ambiguous))*10000+Math.hypot(dx,dy)+a.own;
   if(!best||score<best.score)best={box:candidate,dx,dy,score};
  }
  if(!best)return;
  const next=translateEdgeLabel(result,id,best.dx,best.dy);
  if(!next)return;
  result=next;boxes.set(id,best.box);moves.push({id,dx:best.dx,dy:best.dy});
 }
 return {xml:result,moves};
}
