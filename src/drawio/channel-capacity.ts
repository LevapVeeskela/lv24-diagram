import type {Rect,Point} from "./orthogonal.js";
export interface ChannelSlot {axis:"x"|"y";lo:number;hi:number;track:number}
export interface ChannelDemand {index:number;source:Rect;target:Rect}
/** Global allocation across free projected bands. A slot is assigned at most
 * once. Unassigned demands and routing deviations remain explicit, not failures. */
export function allocateChannels(blocks:readonly Rect[],demands:readonly ChannelDemand[]){
 const bands:{axis:"x"|"y";lo:number;hi:number;tracks:number[]}[]=[];
 for(const axis of ["x","y"] as const){
  const intervals=blocks.map(r=>[r[axis]-18,r[axis]+(axis==="x"?r.w:r.h)+18] as const).sort((a,b)=>a[0]-b[0]);
  let end=intervals[0]?.[1]??0;
  for(const [lo,hi] of intervals){
   if(lo-end>=24){
    const tracks:number[]=[];
    for(let t=end+12;t<=lo-12;t+=12)tracks.push(t);
    bands.push({axis,lo:end,hi:lo,tracks});
   }
   end=Math.max(end,hi);
  }
 }
 const assigned=new Map<number,ChannelSlot>(),unassigned:number[]=[];
 for(const d of demands){
  const choices=bands.filter(b=>{
   const a=d.source[b.axis]+(b.axis==="x"?d.source.w:d.source.h)/2,z=d.target[b.axis]+(b.axis==="x"?d.target.w:d.target.h)/2;
   return b.tracks.length&&Math.min(a,z)<b.lo&&Math.max(a,z)>b.hi;
  }).sort((a,b)=>{
   const cost=(c:typeof a)=>{
    const axis=c.axis,mid=(d.source[axis]+d.target[axis]+(axis==="x"?d.source.w+d.target.w:d.source.h+d.target.h)/2)/2;
    return Math.abs((c.lo+c.hi)/2-mid)-c.tracks.length*6;
   };return cost(a)-cost(b);
  });
  const b=choices[0];
  if(!b){unassigned.push(d.index);continue;}
  const track=b.tracks.shift()!;
  assigned.set(d.index,{axis:b.axis,lo:b.lo,hi:b.hi,track});
 }
 return {assigned,unassigned};
}
export function channelDeviation(a:Point,b:Point,slot:ChannelSlot|undefined){
 if(!slot||a[slot.axis]!==b[slot.axis])return 0;
 const x=a[slot.axis];if(x<slot.lo||x>slot.hi||x===slot.track)return 0;
 return (Math.abs(a.x-b.x)+Math.abs(a.y-b.y))*2;
}
