import {labelAssociation} from "./label-association.js";
import {placeEdgeLabel,segmentHitsRect,type Point,type Rect,type LabelPlacement} from "./orthogonal.js";
import type {RouteEntry} from "./route-negotiation.js";
export interface JointTask {index:number;size?:{w:number;h:number}}
/** Commit a route and its label together. Subsequent routes must avoid every
 * reserved label rectangle; failure rejects the whole candidate. */
export function routeWithLabels(tasks:JointTask[],blocked:Rect[],bounds:Rect,
 route:(index:number,paths:Point[][],reserved:Rect[])=>RouteEntry|undefined){
 const routes=new Map<number,RouteEntry>(),labels=new Map<number,LabelPlacement>(),reserved:Rect[]=[],paths:Point[][]=[];
 for(const task of tasks){
  const entry=route(task.index,paths,reserved);
  if(!entry||reserved.some(r=>entry.path.slice(1).some((p,i)=>segmentHitsRect(entry.path[i]!,p,r))))return undefined;
  if(task.size){
   const label=placeEdgeLabel(entry.path,task.size,[...blocked,...reserved],paths,bounds,true);
   if(label.crowded)return undefined;
   labels.set(task.index,label);reserved.push(label.box);
  }
  routes.set(task.index,entry);paths.push(entry.path);
 }
 const associations=[...labels].map(([i,p])=>labelAssociation(p.box,routes.get(i)!.path,paths.filter(v=>v!==routes.get(i)!.path)));
 return {routes,labels,paths,associationWarnings:associations.reduce((n,a)=>n+Number(a.detached)+Number(a.ambiguous),0)};
}
