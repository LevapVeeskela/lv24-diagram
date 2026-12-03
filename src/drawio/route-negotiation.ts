import { collinearOverlap, properCrossing } from "./layout-metrics.js";
import type { Point,RoutedEdge } from "./orthogonal.js";
export interface RouteEntry {route:RoutedEdge;path:Point[]}
type Cost=readonly [number,number,number];
const pair=(a:Point[],b:Point[]):Cost=>{
 let shared=0,cross=0;
 for(let i=1;i<a.length;i++)for(let j=1;j<b.length;j++){
  const s=[a[i-1]!,a[i]!] as const,t=[b[j-1]!,b[j]!] as const;
  shared+=collinearOverlap(s,t);cross+=Number(properCrossing(s,t));
 }
 return [shared,cross,0];
};
function cost(path:Point[],others:Point[][]):Cost{
 let shared=0,cross=0,len=0;
 for(const p of others){const c=pair(path,p);shared+=c[0];cross+=c[1];}
 for(let i=1;i<path.length;i++)len+=Math.abs(path[i]!.x-path[i-1]!.x)+Math.abs(path[i]!.y-path[i-1]!.y);
 return [shared,cross,len+60*Math.max(0,path.length-2)];
}
const better=(a:Cost,b:Cost)=>a.some((v,i)=>v<b[i]!-1e-6&&a.slice(0,i).every((x,j)=>Math.abs(x-b[j]!)<1e-6));
/** Bounded coordinate descent. Accept only lexicographic improvements in
 * global shared length, proper crossings, then route length/bends. */
export function negotiateRoutes(routes:Map<number,RouteEntry>,
 reroute:(index:number,others:Point[][],avoidShared:boolean)=>RouteEntry|undefined,maxAttempts=16){
 let attempts=0,accepted=0;
 for(let pass=0;pass<2&&attempts<maxAttempts;pass++){
  const ranked=[...routes].map(([i,r])=>({i,c:cost(r.path,[...routes].filter(([j])=>j!==i).map(([,v])=>v.path))}))
   .filter(r=>r.c[0]>1e-6||r.c[1]>0).sort((a,b)=>b.c[0]-a.c[0]||b.c[1]-a.c[1]||a.i-b.i);
  let changed=false;
  for(const {i} of ranked){
   if(attempts>=maxAttempts)break;
   const old=routes.get(i)!,others=[...routes].filter(([j])=>j!==i).map(([,r])=>r.path),before=cost(old.path,others);
   if(before[0]<1e-6&&before[1]===0)continue;
   attempts++;
   const next=reroute(i,others,true)??reroute(i,others,false);
   if(next&&better(cost(next.path,others),before)){routes.set(i,next);accepted++;changed=true;}
  }
  if(!changed)break;
 }
 return {attempts,accepted};
}
