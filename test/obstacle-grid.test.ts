import assert from "node:assert/strict";
import { test } from "node:test";
import { buildObstacleGrid } from "../src/drawio/obstacle-grid.js";
import { segmentHitsRect,type Rect } from "../src/drawio/orthogonal.js";

test("indexed obstacle blocking agrees with exact segment tests on overlapping fractional rectangles",()=>{
 let seed=17;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let trial=0;trial<40;trial++){
  const rects:Rect[]=Array.from({length:8},()=>({x:Math.floor(rnd()*30)/2,y:Math.floor(rnd()*30)/2,w:1+Math.floor(rnd()*20)/2,h:1+Math.floor(rnd()*20)/2}));
  const xs=[...new Set([-2,40,...rects.flatMap(r=>[r.x,r.x+r.w]),...Array.from({length:8},()=>rnd()*25)])].sort((a,b)=>a-b);
  const ys=[...new Set([-2,40,...rects.flatMap(r=>[r.y,r.y+r.h]),...Array.from({length:8},()=>rnd()*25)])].sort((a,b)=>a-b);
  const grid=buildObstacleGrid(xs,ys,rects);
  for(const [j,y] of ys.entries())for(const [i,x] of xs.entries()){
   const p={x,y},k=j*xs.length+i;
   if(i+1<xs.length)assert.equal(Boolean(grid.horizontal[k]),rects.some(r=>segmentHitsRect(p,{x:xs[i+1]!,y},r)));
   if(j+1<ys.length)assert.equal(Boolean(grid.vertical[k]),rects.some(r=>segmentHitsRect(p,{x,y:ys[j+1]!},r)));
  }
 }
});
