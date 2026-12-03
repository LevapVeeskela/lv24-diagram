import {clearLabelChoices,overlapArea,placeEdgeLabel,type Point,type Rect,type LabelPlacement} from "./orthogonal.js";
export interface LabelTask {index:number;path:Point[];size:{w:number;h:number}}
/** Evaluate bounded allocation orders against the whole fixed route set.
 * Each order uses the same collision predicate as the original allocator. */
export function allocateLabels(tasks:LabelTask[],blocked:Rect[],paths:Point[][],bounds:Rect){
 const hard=(a:LabelTask,b:LabelTask)=>b.size.w*b.size.h-a.size.w*a.size.h||a.index-b.index;
 const length=(p:Point[])=>p.slice(1).reduce((n,v,i)=>n+Math.abs(v.x-p[i]!.x)+Math.abs(v.y-p[i]!.y),0);
 const orders=[tasks,[...tasks].sort(hard),[...tasks].sort((a,b)=>length(a.path)-length(b.path)||hard(a,b)),[...tasks].reverse()];
 let best=new Map<number,LabelPlacement>(),bestCrowded=Infinity,bestShift=Infinity;
 for(const order of orders){
  const occupied=[...blocked],chosen=new Map<number,LabelPlacement>();
  let crowded=0,shift=0;
  for(const t of order){
   const p=placeEdgeLabel(t.path,t.size,occupied,paths.filter(p=>p!==t.path),bounds);
   chosen.set(t.index,p);occupied.push(p.box);crowded+=Number(p.crowded);shift+=Math.abs(p.offset.x)+Math.abs(p.offset.y);
  }
  if(crowded<bestCrowded||crowded===bestCrowded&&shift<bestShift){best=chosen;bestCrowded=crowded;bestShift=shift;}
  if(crowded===0&&shift===0)break;
 }
 if(bestCrowded>0&&tasks.length<=80){
  const choices=new Map(tasks.map(t=>[t.index,clearLabelChoices(t.path,t.size,blocked,paths.filter(p=>p!==t.path),bounds)]));
  const solved=solveLabelChoices(choices,4000);
  if(solved)best=solved;
 }
 return best;
}

/** Bounded MRV backtracking. All candidates are individually clear; the
 * search only resolves pairwise label collisions. No solution means unknown
 * within this restricted candidate set/budget, not geometric impossibility. */
export function solveLabelChoices(choices:Map<number,LabelPlacement[]>,maxStates:number):Map<number,LabelPlacement>|undefined{
 if(!Number.isInteger(maxStates)||maxStates<1)throw new Error("invalid label search budget");
 let states=0;
 const chosen=new Map<number,LabelPlacement>();
 function search():boolean{
  if(states++>=maxStates)return false;
  if(chosen.size===choices.size)return true;
  let next:number|undefined,available:LabelPlacement[]=[];
  for(const [id,candidates] of choices){
   if(chosen.has(id))continue;
   const valid=candidates.filter(c=>!c.crowded&&[...chosen.values()].every(p=>overlapArea(p.box,c.box)<=1e-6));
   if(!valid.length)return false;
   if(next===undefined||valid.length<available.length){next=id;available=valid;}
  }
  for(const p of available){
   chosen.set(next!,p);
   if(search())return true;
   chosen.delete(next!);
   if(states>=maxStates)break;
  }
  return false;
 }
 return search()?chosen:undefined;
}
