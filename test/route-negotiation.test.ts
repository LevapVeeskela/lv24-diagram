import assert from "node:assert/strict";
import {test} from "node:test";
import {negotiateRoutes,type RouteEntry} from "../src/drawio/route-negotiation.js";
import {allocateLabels} from "../src/drawio/global-labels.js";
import {measureLayout} from "../src/drawio/layout-metrics.js";
import {overlapArea,segmentHitsRect,placeEdgeLabel,type Point} from "../src/drawio/orthogonal.js";

const entry=(path:Point[]):RouteEntry=>({path,route:{points:path.slice(1,-1),exit:{x:1,y:.5},entry:{x:0,y:.5},labelX:0}});
const bounds={x:-100,y:-100,w:400,h:400};
test("rip-up replaces shared routes only with a global lexicographic improvement",()=>{
 const a=entry([{x:0,y:0},{x:100,y:0}]),b=entry([{x:20,y:0},{x:80,y:0}]);
 const routes=new Map([[0,a],[1,b]]);
 const before=measureLayout([...routes.values()].map(r=>r.path),[],bounds);
 const result=negotiateRoutes(routes,(i,others)=>{
  assert.equal(others.length,1);
  if(i===0)return entry([{x:0,y:0},{x:0,y:40},{x:100,y:40},{x:100,y:0}]);
  return undefined;
 },2);
 const after=measureLayout([...routes.values()].map(r=>r.path),[],bounds);
 assert.equal(result.accepted,1);assert.ok(result.attempts<=2);
 assert.equal(before.sharedLength,60);assert.equal(after.sharedLength,0);
 assert.equal(routes.get(1),b);
});
test("rip-up does not accept worse congestion or mutate rejected paths",()=>{
 const a=entry([{x:0,y:0},{x:100,y:0}]),b=entry([{x:20,y:0},{x:80,y:0}]);
 const routes=new Map([[0,a],[1,b]]);
 const result=negotiateRoutes(routes,()=>entry([{x:0,y:0},{x:100,y:0}]),2);
 assert.equal(result.accepted,0);assert.equal(routes.get(0),a);assert.equal(routes.get(1),b);
});
test("global labels are deterministic and never increase greedy collision count",()=>{
 const paths=[[{x:0,y:0},{x:180,y:0}],[{x:0,y:45},{x:180,y:45}],[{x:40,y:100},{x:180,y:100}]];
 const tasks=paths.map((path,index)=>({index,path,size:{w:index===1?120:80,h:24}}));
 const obstacles=[{x:10,y:10,w:35,h:25}];
 const blocked=[...obstacles];
 const baseline=tasks.map(t=>{const p=placeEdgeLabel(t.path,t.size,blocked,paths.filter(p=>p!==t.path),bounds);blocked.push(p.box);return p;});
 const a=allocateLabels(tasks,obstacles,paths,bounds);
 assert.deepEqual(a,allocateLabels(tasks,obstacles,paths,bounds));
 assert.ok([...a.values()].filter(p=>p.crowded).length<=baseline.filter(p=>p.crowded).length);
 assert.equal(a.size,3);
 for(const [i,p] of a)if(!p.crowded){
  assert.ok(obstacles.every(r=>overlapArea(r,p.box)===0));
  assert.ok(paths.filter((_,j)=>j!==i).every(r=>r.slice(1).every((v,j)=>!segmentHitsRect(r[j]!,v,p.box))));
 }
});

test("port reservation uses distinct available ports and is deterministic",async()=>{
 const {reservePorts}=await import("../src/drawio/port-reservation.js");
 const {routeOrthogonal}=await import("../src/drawio/orthogonal.js");
 const source={x:0,y:0,w:100,h:100};
 const requests=Array.from({length:8},(_,index)=>({index,from:"hub",to:"n"+index,source,target:{x:300,y:index*70,w:100,h:50}}));
 const r=reservePorts(requests);
 assert.deepEqual(r,reservePorts(requests));
 assert.equal(new Set([...r.values()].map(v=>JSON.stringify(v.source))).size,8);
 const target={x:300,y:0,w:100,h:100},block={x:110,y:30,w:70,h:40};
 const path=routeOrthogonal(source,target,[source,target,block],[],100,false,{source:{x:1,y:.5},target:{x:0,y:.5}});
 assert.ok(path);
 const points=[{x:source.x+source.w*path.exit.x,y:source.y+source.h*path.exit.y},...path.points,{x:target.x+target.w*path.entry.x,y:target.y+target.h*path.entry.y}];
 assert.ok(points.slice(1).every((p,i)=>!segmentHitsRect(points[i]!,p,block)));
 assert.notDeepEqual(path.exit,{x:1,y:.5});
});

test("bounded label constraint search resolves a greedy trap and fails closed on exhaustion",async()=>{
 const {solveLabelChoices}=await import("../src/drawio/global-labels.js");
 const p=(x:number)=>({relativeX:0,offset:{x:0,y:0},box:{x,y:0,w:20,h:20},crowded:false});
 // Both tasks have two choices. A's first choice blocks both of B's.
 const choices=new Map([[1,[p(10),p(60)]],[2,[p(0),p(20)]]]);
 const solved=solveLabelChoices(choices,20);
 assert.ok(solved);assert.equal(solved.get(1)!.box.x,60);
 assert.equal(overlapArea(solved.get(1)!.box,solved.get(2)!.box),0);
 assert.equal(solveLabelChoices(choices,1),undefined);
 assert.equal(solveLabelChoices(new Map([[1,[p(0)]],[2,[p(5)]]]),20),undefined);
});
