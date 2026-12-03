import type {Point,Rect} from "./orthogonal.js";
export function distanceToPath(p:Point,path:readonly Point[]):number{
 let best=Infinity;
 for(let i=1;i<path.length;i++){
  const a=path[i-1]!,b=path[i]!,dx=b.x-a.x,dy=b.y-a.y,d=dx*dx+dy*dy;
  const t=d?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/d)):0;
  best=Math.min(best,Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy));
 }
 return best;
}
/** Advisory proxy: label center proximity to its route vs all other routes.
 * Distances are in normalized diagram coordinates, not a perceptual proof. */
export function labelAssociation(box:Rect,path:readonly Point[],others:readonly Point[][]){
 const center={x:box.x+box.w/2,y:box.y+box.h/2};
 const own=distanceToPath(center,path);
 let other=Infinity;
 for(const p of others)other=Math.min(other,distanceToPath(center,p));
 return {own,other:Number.isFinite(other)?other:null,detached:own>48,ambiguous:other<Infinity&&other-own<8};
}
