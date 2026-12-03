import { overlapArea, segmentHitsRect, type Point, type Rect } from "./orthogonal.js";

export interface RenderedCell {
  id: string;
  kind: "node" | "heading" | "caption" | "edge";
  labelExpected?: boolean;
  box?: Rect;
  text?: Rect;
  source?: string;
  target?: string;
  points?: Point[];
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
  verified: boolean;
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
  const result:RenderedGeometryAudit={stage:"viewer-cell-states",nodes:nodes.length,edges:edges.length,edgeLabels:edges.filter(e=>e.text).length,
    missingGeometry:[],edgeNode:[],edgeText:[],labelNode:[],labelLabel:[],nodeTextOverflow:[],nodeNode:[],sharedSegments:[],verified:false};
  for(const n of nodes) {
    if(!n.box||!n.text) {result.missingGeometry.push(n.id);continue;}
    if(n.text.x<n.box.x-EPS || n.text.y<n.box.y-EPS || n.text.x+n.text.w>n.box.x+n.box.w+EPS || n.text.y+n.text.h>n.box.y+n.box.h+EPS) result.nodeTextOverflow.push(n.id);
  }
  for(const h of headings) if(!h.text) result.missingGeometry.push(h.id);
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
    const a=nodes[i]!,b=nodes[j]!;
    if(a.box&&b.box&&overlap(a.box,b.box))result.nodeNode.push(a.id+":"+b.id);
  }
  for(const e of edges) {
    if(!e.points||e.points.length<2) {result.missingGeometry.push(e.id);continue;}
    if(e.labelExpected&&!e.text) result.missingGeometry.push(e.id+":label");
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
  result.verified=nodes.length>0 && [result.missingGeometry,result.edgeNode,result.edgeText,result.labelNode,result.labelLabel,result.nodeTextOverflow,result.nodeNode,result.sharedSegments].every(a=>a.length===0);
  return result;
}
