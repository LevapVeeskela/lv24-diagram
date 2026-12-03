import type { Rect } from "./orthogonal.js";

/** Exact open-interior blocking for adjacent orthogonal grid segments.
 * Coordinates must contain every padded rectangle side. Use a 2D difference
 * array to rasterize rectangle interiors in O(grid points + rectangles),
 * instead of testing every obstacle at every A* expansion. */
export function buildObstacleGrid(xs:readonly number[],ys:readonly number[],rects:readonly Rect[]){
  const w=xs.length,h=ys.length,stride=w+1;
  if(w*h>250000)throw new Error("routing grid exceeds point budget");
  const xi=new Map(xs.map((v,i)=>[v,i])),yi=new Map(ys.map((v,i)=>[v,i]));
  const horizontal=new Int32Array(stride*(h+1)),vertical=new Int32Array(stride*(h+1));
  const add=(a:Int32Array,x0:number,y0:number,x1:number,y1:number)=>{
    if(x0>=x1||y0>=y1)return;
    for(const [x,y,d] of [[x0,y0,1],[x1,y0,-1],[x0,y1,-1],[x1,y1,1]] as const){
      const k=y*stride+x;a[k]=a[k]!+d;
    }
  };
  for(const r of rects){
    const l=xi.get(r.x),rr=xi.get(r.x+r.w),t=yi.get(r.y),b=yi.get(r.y+r.h);
    if(l===undefined||rr===undefined||t===undefined||b===undefined)throw new Error("routing grid missing obstacle boundary");
    add(horizontal,l,t+1,rr,b);
    add(vertical,l+1,t,rr,b);
  }
  function materialize(a:Int32Array){
    const result=new Uint8Array(w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*stride+x;
      a[i]=a[i]!+(x?a[i-1]!:0)+(y?a[i-stride]!:0)-(x&&y?a[i-stride-1]!:0);
      result[y*w+x]=a[i]!>0?1:0;
    }
    return result;
  }
  return {horizontal:materialize(horizontal),vertical:materialize(vertical)};
}
