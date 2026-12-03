import { decodePng, encodeRgbaPng } from "../http/png.js";

export interface VisualDiffOptions { pixelTolerance?:number; maxChangedRatio?:number }
/** Compare unscaled rasters. Size changes are explicit failures, not hidden
 * by resampling. Transparent pixels are composited over white. */
export function compareVisualPng(before:Buffer,after:Buffer,options:VisualDiffOptions={}){
  const tolerance=options.pixelTolerance??12,limit=options.maxChangedRatio??0.001;
  if(!Number.isInteger(tolerance)||tolerance<0||tolerance>255||!Number.isFinite(limit)||limit<0||limit>1)throw new Error("invalid visual tolerance");
  const a=decodePng(before),b=decodePng(after);
  if(a.width!==b.width||a.height!==b.height)return {sameDimensions:false,passed:false,changedPixels:null,changedRatio:null,before:{width:a.width,height:a.height},after:{width:b.width,height:b.height},pixelTolerance:tolerance,maxChangedRatio:limit};
  let changed=0,minX=a.width,minY=a.height,maxX=-1,maxY=-1;
  const diff=Buffer.alloc(a.data.length);
  const rgb=(data:Buffer,i:number,k:number)=>Math.round(255+(data[i+k]!-255)*data[i+3]!/255);
  for(let i=0;i<a.data.length;i+=4){
    const delta=Math.max(...[0,1,2].map(k=>Math.abs(rgb(a.data,i,k)-rgb(b.data,i,k))));
    const x=(i/4)%a.width,y=Math.floor(i/4/a.width);
    if(delta>tolerance){changed++;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);diff[i]=220;diff[i+1]=25;diff[i+2]=65;}
    else {const gray=Math.round((rgb(b.data,i,0)+rgb(b.data,i,1)+rgb(b.data,i,2))/3);const pale=Math.round(180+gray*75/255);diff[i]=pale;diff[i+1]=pale;diff[i+2]=pale;}
    diff[i+3]=255;
  }
  const ratio=changed/(a.width*a.height);
  return {sameDimensions:true,passed:ratio<=limit,changedPixels:changed,changedRatio:ratio,pixelTolerance:tolerance,maxChangedRatio:limit,
    before:{width:a.width,height:a.height},after:{width:b.width,height:b.height},
    changedBounds:changed?{x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1}:null,
    diffPng:encodeRgbaPng({width:a.width,height:a.height,data:diff})};
}
