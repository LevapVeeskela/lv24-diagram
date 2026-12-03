import assert from "node:assert/strict";
import {test} from "node:test";
import {negotiateJoint} from "../src/drawio/joint-negotiation.js";
import {routeWithLabels} from "../src/drawio/joint-routing.js";
import {segmentHitsRect,type Point} from "../src/drawio/orthogonal.js";
const entry=(path:Point[])=>({path,route:{points:path.slice(1,-1),exit:{x:1,y:.5},entry:{x:0,y:.5},labelX:0}});
const bounds={x:-100,y:-100,w:600,h:600};
test("joint rip-up decreases crossings atomically without changing the other route",()=>{
 const a=entry([{x:0,y:0},{x:200,y:0}]),b=entry([{x:100,y:-50},{x:100,y:50}]);
 const tasks=[{index:0},{index:1,size:{w:30,h:16}}];
 const state=routeWithLabels(tasks,[],bounds,i=>i===0?a:b)!;
 assert.ok(state);
 const result=negotiateJoint(state,tasks,[],bounds,(i,_,reserved)=>{
  if(i!==0)return undefined;
  assert.equal(reserved.length,1);
  return entry([{x:0,y:0},{x:0,y:100},{x:200,y:100},{x:200,y:0}]);
 });
 assert.equal(result.initial[1],1);assert.equal(result.final[1],0);
 assert.ok(result.accepted>0);assert.equal(state.routes.get(1),b);
 assert.ok(state.paths[0]!.slice(1).every((p,i)=>!segmentHitsRect(state.paths[0]![i]!,p,state.labels.get(1)!.box)));
});
test("joint rip-up rejects crossing a reserved label and keeps state on failure",()=>{
 const a=entry([{x:0,y:0},{x:200,y:0}]),b=entry([{x:100,y:-50},{x:100,y:50}]);
 const tasks=[{index:0},{index:1,size:{w:30,h:16}}];
 const state=routeWithLabels(tasks,[],bounds,i=>i===0?a:b)!;
 const old=state.labels.get(1);
 const result=negotiateJoint(state,tasks,[],bounds,(i,_,reserved)=>{
  if(i!==0)return undefined;
  const r=reserved[0]!,x=r.x+r.w/2;
  return entry([{x:0,y:0},{x,y:0},{x,y:r.y+r.h+10},{x:200,y:r.y+r.h+10},{x:200,y:0}]);
 },1);
 assert.equal(result.accepted,0);assert.equal(state.routes.get(0),a);assert.equal(state.labels.get(1),old);
 assert.deepEqual(result.initial,result.final);
});
