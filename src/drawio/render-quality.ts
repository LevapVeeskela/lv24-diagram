import { overlapArea, segmentHitsRect, type Point, type Rect } from "./orthogonal.js";
import { labelAssociation } from "./label-association.js";
import { measureLayout, type LayoutMetrics } from "./layout-metrics.js";

export interface RenderedCell {
  id: string;
  kind: "node" | "heading" | "caption" | "edge";
  labelExpected?: boolean;
  box?: Rect;
  text?: Rect;
  parent?: string;
  source?: string;
  target?: string;
  points?: Point[];
  fontPx?: number;
  foreground?: string;
  background?: string;
  clipped?: boolean;
}
export interface RenderedGeometryAudit {
  stage: "viewer-cell-states";
  nodes: number;
  edges: number;
  edgeLabels: number;
  missingGeometry: string[];
  edgeNode: string[];
  edgeText: string[];
  labelNode: string[];
  labelLabel: string[];
  nodeTextOverflow: string[];
  nodeNode: string[];
  sharedSegments: string[];
  boundaryContainment: string[];
  boundaryOverlap: string[];
  boundaryEndpointErrors:string[];
  verified: boolean;
  metrics: LayoutMetrics;
  readability: ReadabilityAudit;
  labelAssociation:{measured:number;detached:string[];ambiguous:string[];maxOwnDistance:number|null};
  canvasClipping: string[];
}
export interface ReadabilityAudit {
  measuredLabels:number;
  minFontPx:number|null;
  smallText:string[];
  lowContrast:string[];
  unknownContrast:string[];
  minContrast:number|null;
}
function luminance(hex:string|undefined):number|undefined{
  if(!hex)return undefined;
  let h=hex.replace(/^#/,"");
  if(/^[0-9a-f]{3}$/i.test(h))h=[...h].map(c=>c+c).join("");
  if(!/^[0-9a-f]{6}$/i.test(h))return undefined;
  const rgb=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*rgb[0]!+.7152*rgb[1]!+.0722*rgb[2]!;
}
export function contrastRatio(foreground:string|undefined,background:string|undefined):number|null{
  const a=luminance(foreground),b=luminance(background);
  return a===undefined||b===undefined?null:(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}
export function auditReadability(cells:readonly RenderedCell[]):ReadabilityAudit{
  const labels=cells.filter(c=>c.text);
  const fonts=labels.flatMap(c=>typeof c.fontPx==="number"&&Number.isFinite(c.fontPx)&&c.fontPx>0?[c.fontPx]:[]);
  const lowContrast:string[]=[],unknownContrast:string[]=[],ratios:number[]=[];
  for(const c of labels){
    const ratio=contrastRatio(c.foreground,c.background);
    if(ratio===null)unknownContrast.push(c.id);
    else{ratios.push(ratio);if(ratio<4.5)lowContrast.push(c.id);}
  }
  return {measuredLabels:fonts.length,minFontPx:fonts.length?Math.min(...fonts):null,
    smallText:labels.filter(c=>c.fontPx!==undefined&&c.fontPx<12).map(c=>c.id),
    lowContrast,unknownContrast,minContrast:ratios.length?Math.round(Math.min(...ratios)*100)/100:null};
}
const EPS = 2;
const inset = (r: Rect): Rect => ({x:r.x+EPS,y:r.y+EPS,w:Math.max(0,r.w-2*EPS),h:Math.max(0,r.h-2*EPS)});
const overlap = (a: Rect,b: Rect) => overlapArea(inset(a),inset(b))>EPS;
const pathHits = (path: Point[],rect: Rect) => path.slice(1).some((p,i)=>segmentHitsRect(path[i]!,p,inset(rect)));
function sharedLength(a:Point,b:Point,c:Point,d:Point):number {
  if(a.x===b.x&&c.x===d.x&&Math.abs(a.x-c.x)<.01)return Math.max(0,Math.min(Math.max(a.y,b.y),Math.max(c.y,d.y))-Math.max(Math.min(a.y,b.y),Math.min(c.y,d.y)));
  if(a.y===b.y&&c.y===d.y&&Math.abs(a.y-c.y)<.01)return Math.max(0,Math.min(Math.max(a.x,b.x),Math.max(c.x,d.x))-Math.max(Math.min(a.x,b.x),Math.min(c.x,d.x)));
  return 0;
}
export function auditRenderedGeometry(cells: readonly RenderedCell[]): RenderedGeometryAudit {
  const nodes=cells.filter(c=>c.kind==="node"), edges=cells.filter(c=>c.kind==="edge");
  const headings=cells.filter(c=>c.kind==="heading"||c.kind==="caption");
  const boxes=nodes.flatMap(n=>n.box?[n.box]:[]);
  const paths=edges.flatMap(e=>e.points?[e.points]:[]);
  const extents=[...cells.flatMap(c=>[c.box,c.text].filter((b):b is Rect=>Boolean(b)).flatMap(b=>[{x:b.x,y:b.y},{x:b.x+b.w,y:b.y+b.h}])),...paths.flat()];
  const minX=Math.min(0,...extents.map(p=>p.x)),minY=Math.min(0,...extents.map(p=>p.y));
  const bounds={x:minX,y:minY,w:Math.max(1,...extents.map(p=>p.x))-minX,h:Math.max(1,...extents.map(p=>p.y))-minY};
  const associations=edges.flatMap(e=>e.text&&e.points&&e.points.length>=2?[{id:e.id,...labelAssociation(e.text,e.points,edges.flatMap(o=>o!==e&&o.points&&o.points.length>=2?[o.points]:[]))}]:[]);
  const result:RenderedGeometryAudit={labelAssociation:{measured:associations.length,detached:associations.filter(a=>a.detached).map(a=>a.id),ambiguous:associations.filter(a=>a.ambiguous).map(a=>a.id),maxOwnDistance:associations.length?Math.round(Math.max(...associations.map(a=>a.own))*100)/100:null},metrics:measureLayout(paths,boxes,bounds),readability:auditReadability(cells),canvasClipping:cells.filter(c=>c.clipped).map(c=>c.id),stage:"viewer-cell-states",nodes:nodes.length,edges:edges.length,edgeLabels:edges.filter(e=>e.text).length,
    missingGeometry:[],edgeNode:[],edgeText:[],labelNode:[],labelLabel:[],nodeTextOverflow:[],nodeNode:[],sharedSegments:[],boundaryContainment:[],boundaryOverlap:[],boundaryEndpointErrors:[],verified:false};
  for(const n of nodes) {
    if(!n.box||!n.text) {result.missingGeometry.push(n.id);continue;}
    if(n.text.x<n.box.x-EPS || n.text.y<n.box.y-EPS || n.text.x+n.text.w>n.box.x+n.box.w+EPS || n.text.y+n.text.h>n.box.y+n.box.h+EPS) result.nodeTextOverflow.push(n.id);
  }
  for(const h of headings) if(!h.text) result.missingGeometry.push(h.id);
  const boundaries=headings.filter(h=>h.kind==="heading");
  const byId=new Map(boundaries.map(b=>[b.id,b]));
  for(const cell of [...nodes,...boundaries]){
    if(!cell.parent||cell.parent==="1")continue;
    const parent=byId.get(cell.parent);
    const b=cell.box,p=parent?.box;
    if(!b||!p||b.x<p.x-EPS||b.y<p.y-EPS||b.x+b.w>p.x+p.w+EPS||b.y+b.h>p.y+p.h+EPS)result.boundaryContainment.push(cell.id);
  }
  const ancestor=(a:RenderedCell,b:RenderedCell)=>{
    let cur=b.parent;const seen=new Set<string>();
    while(cur&&!seen.has(cur)){if(cur===a.id)return true;seen.add(cur);cur=byId.get(cur)?.parent;}
    return false;
  };
  for(let i=0;i<boundaries.length;i++)for(let j=i+1;j<boundaries.length;j++){
    const a=boundaries[i]!,b=boundaries[j]!;
    if(a.box&&b.box&&!ancestor(a,b)&&!ancestor(b,a)&&overlap(a.box,b.box))result.boundaryOverlap.push(a.id+":"+b.id);
  }
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
    const a=nodes[i]!,b=nodes[j]!;
    if(a.box&&b.box&&overlap(a.box,b.box))result.nodeNode.push(a.id+":"+b.id);
  }
  for(const e of edges) {
    if(!e.points||e.points.length<2) {result.missingGeometry.push(e.id);continue;}
    if(e.labelExpected&&!e.text) result.missingGeometry.push(e.id+":label");
    // A direct boundary edge must terminate on its actual rendered perimeter.
    // A boundary is not a solid node obstacle, but its title remains protected.
    for(const [id,point] of [[e.source,e.points[0]],[e.target,e.points[e.points.length-1]]] as const){
      const b=id?byId.get(id)?.box:undefined;
      if(!b||!point)continue;
      const inRange=point.x>=b.x-3&&point.x<=b.x+b.w+3&&point.y>=b.y-3&&point.y<=b.y+b.h+3;
      const onSide=Math.min(Math.abs(point.x-b.x),Math.abs(point.x-b.x-b.w),Math.abs(point.y-b.y),Math.abs(point.y-b.y-b.h))<=3;
      if(!inRange||!onSide)result.boundaryEndpointErrors.push(e.id+":"+id);
    }
    for(const n of nodes) {
      if(n.box && pathHits(e.points,n.box))result.edgeNode.push(e.id+":"+n.id);
      // Even endpoint text must never be crossed by the rendered edge.
      if(n.text&&pathHits(e.points,n.text))result.edgeText.push(e.id+":"+n.id);
      if(e.text&&n.box&&overlap(e.text,n.box))result.labelNode.push(e.id+":"+n.id);
    }
    for(const h of headings) if(h.text) {
      if(pathHits(e.points,h.text))result.edgeText.push(e.id+":"+h.id);
      if(e.text&&overlap(e.text,h.text))result.labelNode.push(e.id+":"+h.id);
    }
    for(const other of edges) if(other!==e&&other.text&&pathHits(e.points,other.text))result.edgeText.push(e.id+":"+other.id);
  }
  for(let i=0;i<edges.length;i++)for(let j=i+1;j<edges.length;j++){
    const a=edges[i]!,b=edges[j]!;
    if(a.text&&b.text&&overlap(a.text,b.text))result.labelLabel.push(a.id+":"+b.id);
    if(a.points&&b.points&&a.points.slice(1).some((p,k)=>b.points!.slice(1).some((q,l)=>sharedLength(a.points![k]!,p,b.points![l]!,q)>8)))result.sharedSegments.push(a.id+":"+b.id);
  }
  result.verified=(nodes.length>0||boundaries.length>0) && [result.missingGeometry,result.edgeNode,result.edgeText,result.labelNode,result.labelLabel,result.nodeTextOverflow,result.nodeNode,result.sharedSegments,result.boundaryContainment,result.boundaryOverlap,result.boundaryEndpointErrors,result.canvasClipping].every(a=>a.length===0);
  return result;
}
