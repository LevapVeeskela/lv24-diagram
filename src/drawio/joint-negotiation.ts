import {labelAssociation} from "./label-association.js";
import {measureLayout,collinearOverlap,properCrossing} from "./layout-metrics.js";
import {placeEdgeLabel,segmentHitsRect,overlapArea,type Point,type Rect,type LabelPlacement} from "./orthogonal.js";
import type {RouteEntry} from "./route-negotiation.js";
import type {JointTask} from "./joint-routing.js";

export interface JointState {routes:Map<number,RouteEntry>;labels:Map<number,LabelPlacement>;paths:Point[][]}
type Objective=readonly [number,number,number,number];
function objective(routes:Map<number,RouteEntry>,labels:Map<number,LabelPlacement>,bounds:Rect):Objective{
 const paths=[...routes.values()].map(r=>r.path),m=measureLayout(paths,[],bounds);
 let warnings=0;
 for(const [i,label] of labels){
  const path=routes.get(i)!.path,a=labelAssociation(label.box,path,paths.filter(p=>p!==path));
  warnings+=Number(a.detached)+Number(a.ambiguous);
 }
 return [m.sharedLength,m.crossings,warnings,m.length+60*m.bends];
}
const improves=(a:Objective,b:Objective)=>a.some((v,i)=>v<b[i]!-1e-6&&a.slice(0,i).every((x,j)=>Math.abs(x-b[j]!)<1e-6));
const hits=(path:Point[],r:Rect)=>path.slice(1).some((p,i)=>segmentHitsRect(path[i]!,p,r));
/** Bounded atomic rip-up. A rejected proposal never changes a committed route
 * or label. The entire graph is scored, including other labels' association. */
export function negotiateJoint(state:JointState,tasks:JointTask[],blocked:Rect[],bounds:Rect,
 reroute:(index:number,paths:Point[][],reserved:Rect[],disjoint:boolean)=>RouteEntry|undefined,maxAttempts=12){
 if(!Number.isInteger(maxAttempts)||maxAttempts<0||maxAttempts>80)throw new Error("invalid joint attempt budget");
 let current=objective(state.routes,state.labels,bounds),attempts=0,accepted=0;
 const initial=current,byIndex=new Map(tasks.map(t=>[t.index,t]));
 function rank(i:number){
  const path=state.routes.get(i)!.path,others=[...state.routes].filter(([j])=>i!==j).map(([,r])=>r.path);
  let shared=0,cross=0;
  for(const p of others)for(let a=1;a<path.length;a++)for(let b=1;b<p.length;b++){
   const x=[path[a-1]!,path[a]!] as const,y=[p[b-1]!,p[b]!] as const;
   shared+=collinearOverlap(x,y);cross+=Number(properCrossing(x,y));
  }
  const label=state.labels.get(i),association=label?labelAssociation(label.box,path,others):undefined;
  return {i,shared,cross,warnings:association?Number(association.detached)+Number(association.ambiguous):0};
 }
 for(let pass=0;pass<2&&attempts<maxAttempts;pass++){
  const ranked=[...state.routes.keys()].map(rank).filter(x=>x.shared>1e-6||x.cross||x.warnings)
   .sort((a,b)=>b.shared-a.shared||b.cross-a.cross||b.warnings-a.warnings||a.i-b.i);
  let changed=false;
  for(const {i} of ranked){
   if(attempts>=maxAttempts)break;
   attempts++;
   const old=state.routes.get(i)!,paths=[...state.routes].filter(([j])=>i!==j).map(([,r])=>r.path);
   const reserved=[...state.labels].filter(([j])=>i!==j).map(([,l])=>l.box),size=byIndex.get(i)?.size;
   const tryEntry=(entry:RouteEntry|undefined)=>{
    if(!entry||reserved.some(r=>hits(entry.path,r)))return;
    const label=size?placeEdgeLabel(entry.path,size,[...blocked,...reserved],paths,bounds,true):undefined;
    if(label&&(label.crowded||reserved.some(r=>overlapArea(r,label.box)>1e-6)))return;
    const routes=new Map(state.routes),labels=new Map(state.labels);
    routes.set(i,entry);if(label)labels.set(i,label);else labels.delete(i);
    const score=objective(routes,labels,bounds);
    if(improves(score,current)){
     state.routes.set(i,entry);if(label)state.labels.set(i,label);else state.labels.delete(i);
     current=score;accepted++;changed=true;
    }
   };
   tryEntry(old); // label-only move is an eligible atomic proposal
   tryEntry(reroute(i,paths,reserved,true)??reroute(i,paths,reserved,false));
  }
  if(!changed)break;
 }
 state.paths.splice(0,state.paths.length,...[...state.routes.values()].map(r=>r.path));
 return {attempts,accepted,initial,final:current};
}
