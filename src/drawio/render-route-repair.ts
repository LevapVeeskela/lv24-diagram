import {auditRenderedGeometry,type RenderedCell,type RenderedGeometryAudit} from "./render-quality.js";
import {segmentHitsRect,type Point,type Rect} from "./orthogonal.js";

const hits=(a:Point,b:Point,r:Rect)=>segmentHitsRect(a,b,{x:r.x-4,y:r.y-4,w:r.w+8,h:r.h+8});
/** Replace only the native edge's waypoint array; terminals and label
 * attributes are untouched. Viewer points must be translated to model space. */
export function replaceWaypoints(xml:string,id:string,path:Point[],translation:Point):string|undefined{
 if(!/^edge_[1-9]\d*$/.test(id)||path.length<2||![...path,translation].every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))return;
 const pattern=new RegExp('(<object [^>]* id="'+id+'">[\\s\\S]*?<Array as="points">)[\\s\\S]*?(<\\/Array>)','g');
 const matches=[...xml.matchAll(pattern)];if(matches.length!==1)return;
 const m=matches[0]!;if(m[0].includes("</object>"))return;
 const num=(v:number)=>Math.round(v*1000)/1000;
 const points=path.slice(1,-1).map(p=>'<mxPoint x="'+num(p.x-translation.x)+'" y="'+num(p.y-translation.y)+'" />').join("");
 return xml.slice(0,m.index)+m[1]+points+m[2]+xml.slice(m.index!+m[0].length);
}
/** Bounded single-edge detour for measured fixed-text collisions. Keep the
 * first and last segments intact; do not move nodes or infer terminals.
 * The hypothetical audit is only a filter: strict rerender is mandatory. */
export function repairRenderedRoute(xml:string,cells:readonly RenderedCell[],audit:RenderedGeometryAudit,translation:Point){
 if(audit.verified||!audit.edgeText.length||[audit.missingGeometry,audit.edgeNode,audit.labelNode,audit.labelLabel,audit.nodeTextOverflow,audit.nodeNode,audit.sharedSegments,audit.boundaryContainment,audit.boundaryOverlap,audit.boundaryEndpointErrors,audit.canvasClipping].some(a=>a.length))return;
 const edges=cells.filter(c=>c.kind==="edge");
 const obstacles=cells.flatMap(c=>c.kind==="node"&&c.box?[c.box]:c.kind!=="edge"&&c.text?[c.text]:[]);
 const affected=edges.filter(e=>audit.edgeText.some(s=>s.startsWith(e.id+":")));
 if(!affected.length||affected.length>8||edges.length>80)return;
 let best:{xml:string;id:string;score:number}|undefined,checks=0;
 search: for(const e of affected){
  const path=e.points;if(!path||path.length<4)continue;
  const fixed=cells.filter(c=>c.kind!=="edge"&&c.text&&audit.edgeText.includes(e.id+":"+c.id));
  if(!fixed.length)continue;
  const blocked=[...obstacles,...edges.flatMap(o=>o!==e&&o.text?[o.text]:[])];
  for(let i=1;i<path.length-2;i++){
   const a=path[i]!,b=path[i+1]!,vertical=a.x===b.x;
   if(!vertical&&a.y!==b.y)continue;
   if(!fixed.some(c=>hits(a,b,c.text!)))continue;
   for(let delta=12;delta<=120;delta+=12)for(const sign of [-1,1]){
    const d=delta*sign,p=vertical?{x:a.x+d,y:a.y}:{x:a.x,y:a.y+d},q=vertical?{x:b.x+d,y:b.y}:{x:b.x,y:b.y+d};
    if([[a,p],[p,q],[q,b]].some(([u,v])=>blocked.some(r=>hits(u!,v!,r))))continue;
    const next=[...path.slice(0,i+1),p,q,...path.slice(i+1)];
    if(checks++>=64)break search;
    const changed=cells.map(c=>c===e?{...c,points:next}:c);
    const check=auditRenderedGeometry(changed);
    if(check.edgeText.length>=audit.edgeText.length||[check.edgeNode,check.sharedSegments,check.boundaryEndpointErrors].some(a=>a.length))continue;
    const candidate=replaceWaypoints(xml,e.id,next,translation);
    if(!candidate)continue;
    const score=check.edgeText.length*1e9+check.metrics.crossings*10000+check.metrics.length+60*check.metrics.bends;
    if(!best||score<best.score)best={xml:candidate,id:e.id,score};
   }
  }
 }
 return best;
}
