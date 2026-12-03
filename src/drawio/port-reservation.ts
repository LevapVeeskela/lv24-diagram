import {portFractions,type Point,type Rect} from "./orthogonal.js";
export interface PortRequest {index:number;from:string;to:string;source:Rect;target:Rect}
export interface ReservedPorts {source:Point;target:Point}
const key=(p:Point)=>p.x+","+p.y;
/** Soft reservations only. Assign distinct fractions at each endpoint until
 * capacity is exhausted, favoring ports directed toward the opposite end.
 * The router may ignore a reservation if it conflicts with obstacle clearance. */
export function reservePorts(requests:PortRequest[]):Map<number,ReservedPorts>{
 const occupancy=new Map<string,Map<string,number>>();
 const result=new Map<number,ReservedPorts>();
 function pick(id:string,r:Rect,other:Rect):Point{
  const counts=occupancy.get(id)??new Map<string,number>();
  occupancy.set(id,counts);
  const target={x:other.x+other.w/2,y:other.y+other.h/2};
  const candidates=portFractions(r,true);
  let best=candidates[0]!,cost=Infinity;
  for(const p of candidates){
   const x=r.x+r.w*p.x,y=r.y+r.h*p.y;
   // Reuse is allowed only as a last resort in the reservation phase.
   const score=(counts.get(key(p))??0)*1e12+Math.abs(x-target.x)+Math.abs(y-target.y);
   if(score<cost){best=p;cost=score;}
  }
  counts.set(key(best),(counts.get(key(best))??0)+1);
  return best;
 }
 for(const r of requests)result.set(r.index,{source:pick(r.from,r.source,r.target),target:pick(r.to,r.target,r.source)});
 return result;
}
