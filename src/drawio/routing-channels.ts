import type {Rect} from "./orthogonal.js";
export interface RoutingChannels {xs:number[];ys:number[]}
/** Candidate tracks in projected gaps between disjoint endpoint rectangles.
 * Extra coordinates are optional; actual occupancy is always checked by A*. */
export function routingChannels(source:Rect,target:Rect):RoutingChannels{
 function tracks(a:number,aw:number,b:number,bw:number){
  const lo=Math.min(a+aw,b+bw),hi=Math.max(a,b);
  if(hi-lo<64)return [];
  const mid=(lo+hi)/2;
  return [mid-24,mid-12,mid,mid+12,mid+24].filter(v=>v>=lo+18&&v<=hi-18);
 }
 return {xs:tracks(source.x,source.w,target.x,target.w),ys:tracks(source.y,source.h,target.y,target.h)};
}
