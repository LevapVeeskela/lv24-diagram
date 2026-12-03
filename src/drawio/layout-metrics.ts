import type { Point, Rect } from "./orthogonal.js";

export interface LayoutMetrics {
  length: number;
  bends: number;
  crossings: number;
  sharedLength: number;
  area: number;
  aspectRatio: number;
  density: number;
  score: number;
}

type Segment = readonly [Point, Point];
const EPS = 1e-6;
const close = (a: number, b: number) => Math.abs(a-b) < EPS;
const cross = (a: Point,b: Point,c: Point) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function segments(path: readonly Point[]): Segment[] {
  return path.slice(1).map((p,i)=>[path[i]!,p] as const).filter(([a,b])=>!close(a.x,b.x)||!close(a.y,b.y));
}
/** Proper crossings only: touching at an endpoint is not a crossing. */
export function properCrossing([a,b]:Segment,[c,d]:Segment):boolean {
  return cross(a,b,c)*cross(a,b,d)<-EPS && cross(c,d,a)*cross(c,d,b)<-EPS;
}
export function collinearOverlap([a,b]:Segment,[c,d]:Segment):number {
  const len=Math.hypot(b.x-a.x,b.y-a.y);
  if(len<EPS || Math.abs(cross(a,b,c))/len>EPS || Math.abs(cross(a,b,d))/len>EPS)return 0;
  const project=(p:Point)=>((p.x-a.x)*(b.x-a.x)+(p.y-a.y)*(b.y-a.y))/len;
  return Math.max(0,Math.min(len,Math.max(project(c),project(d)))-Math.max(0,Math.min(project(c),project(d))));
}
export function measureLayout(paths:readonly (readonly Point[])[], boxes:readonly Rect[], bounds:Rect):LayoutMetrics {
  const routes=paths.map(segments);
  let length=0,bends=0,crossings=0,sharedLength=0;
  for(const route of routes)for(const [i,[a,b]] of route.entries()){
    length+=Math.hypot(b.x-a.x,b.y-a.y);
    if(i>0){
      const prev=route[i-1]!;
      if(Math.abs(cross(prev[0],a,b))>EPS || (a.x-prev[0].x)*(b.x-a.x)+(a.y-prev[0].y)*(b.y-a.y)<-EPS)bends++;
    }
  }
  for(let i=0;i<routes.length;i++)for(let j=i+1;j<routes.length;j++){
    for(const a of routes[i]!)for(const b of routes[j]!){
      if(properCrossing(a,b))crossings++;
      sharedLength+=collinearOverlap(a,b);
    }
  }
  const area=Math.max(1,bounds.w*bounds.h);
  const aspectRatio=Math.max(bounds.w/Math.max(1,bounds.h),bounds.h/Math.max(1,bounds.w));
  const density=boxes.reduce((n,b)=>n+b.w*b.h,0)/area;
  // Soft objective in approximately pixel units. Hard geometry gates are separate.
  // Crossings and shared paths dominate compactness; avoid excessive strip layouts.
  const score=length+60*bends+350*crossings+20*sharedLength+area/1500+1800*Math.max(0,aspectRatio-2.2)**2;
  const round=(n:number)=>Math.round(n*1000)/1000;
  return {length:round(length),bends,crossings,sharedLength:round(sharedLength),area:round(area),
    aspectRatio:round(aspectRatio),density:round(density),score:round(score)};
}
