import type {Point} from "./orthogonal.js";
export interface PlacementItem {w:number;h:number}
export interface PlacementLink {a:number;b:number;weight:number}
export interface ShelfResult {order:number[];positions:Point[];w:number;h:number;crossings:number;wire:number;score:number}
function crosses(a:Point,b:Point,c:Point,d:Point){
 const orient=(p:Point,q:Point,r:Point)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
 return orient(a,b,c)*orient(a,b,d)<0&&orient(c,d,a)*orient(c,d,b)<0;
}
/** Straight-line crossing count is a placement surrogate, not a routing audit.
 * Search preserves each item's exact size and hierarchy. */
export function optimizeShelf(items:PlacementItem[],links:PlacementLink[],aspect:number,gap:number,budget=120):ShelfResult{
 if(!Number.isInteger(budget)||budget<4||budget>120)throw new Error("invalid placement budget");
 if(!Number.isFinite(aspect)||aspect<=0||!Number.isFinite(gap)||gap<0||items.some(i=>!Number.isFinite(i.w)||!Number.isFinite(i.h)||i.w<=0||i.h<=0)||links.some(l=>!Number.isInteger(l.a)||!Number.isInteger(l.b)||l.a<0||l.b<0||l.a>=items.length||l.b>=items.length||!Number.isFinite(l.weight)||l.weight<=0))throw new Error("invalid placement input");
 const n=items.length,initial=items.map((_,i)=>i);
 const area=items.reduce((s,c)=>s+(c.w+gap)*(c.h+gap),0),maxW=Math.max(1,...items.map(c=>c.w));
 const target=Math.max(maxW,Math.sqrt(area*aspect));
 const evaluate=(order:number[],factor:number):ShelfResult=>{
  const width=Math.max(maxW,target*factor),positions:Point[]=Array(n);
  let x=0,y=0,rowH=0,w=0;
  for(const i of order){
   const c=items[i]!;
   if(x&&x+c.w>width){x=0;y+=rowH+gap;rowH=0;}
   positions[i]={x,y};x+=c.w+gap;rowH=Math.max(rowH,c.h);w=Math.max(w,x-gap);
  }
  const h=y+rowH,centers=positions.map((p,i)=>({x:p.x+items[i]!.w/2,y:p.y+items[i]!.h/2}));
  let wire=0,crossings=0;
  for(const [i,e] of links.entries()){
   const a=centers[e.a]!,b=centers[e.b]!;
   wire+=e.weight*(Math.abs(a.x-b.x)+Math.abs(a.y-b.y));
   for(let j=0;j<i;j++){
    const f=links[j]!;
    if(e.a===f.a||e.a===f.b||e.b===f.a||e.b===f.b)continue;
    if(crosses(a,b,centers[f.a]!,centers[f.b]!))crossings+=e.weight*f.weight;
   }
  }
  const ratio=Math.max(1,w)/Math.max(1,h);
  return {order:[...order],positions,w,h,crossings,wire,score:w*h+wire*80+Math.max(1,w*h)*.12*Math.abs(Math.log(ratio/aspect))+crossings*90000};
 };
 let best=evaluate(initial,1),factor=1,used=1;
 for(const f of [.8,1.25,1.6]){
  const c=evaluate(initial,f);used++;
  if(c.score<best.score){best=c;factor=f;}
 }
 if(n<2||n>80||links.length>160)return best;
 // Deterministic bounded coordinate descent: evaluate a mix of nearby
 // swaps and distant swaps, retain only strict surrogate improvements.
 let seed=0x12345678;
 const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
 for(let k=0;used<budget;k++,used++){
  const i=k<n-1?k:rnd()%n,j=k<n-1?i+1:rnd()%n;
  if(i===j)continue;
  const order=[...best.order];[order[i],order[j]]=[order[j]!,order[i]!];
  const f=k%11===0?[.8,1,1.25,1.6][rnd()%4]!:factor;
  const c=evaluate(order,f);
  if(c.score<best.score){best=c;factor=f;}
 }
 return best;
}
