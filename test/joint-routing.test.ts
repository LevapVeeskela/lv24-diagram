import assert from "node:assert/strict";
import {test} from "node:test";
import {routeWithLabels} from "../src/drawio/joint-routing.js";
import {segmentHitsRect,type Point} from "../src/drawio/orthogonal.js";
const entry=(path:Point[])=>({path,route:{points:path.slice(1,-1),exit:{x:1,y:.5},entry:{x:0,y:.5},labelX:0}});
const bounds={x:-100,y:-100,w:600,h:600};
test("joint allocation makes label clearance a constraint on later routes",()=>{
 const tasks=[{index:0,size:{w:50,h:20}},{index:1,size:{w:50,h:20}}];
 const result=routeWithLabels(tasks,[],bounds,(i,paths,reserved)=>{
  if(!i)return entry([{x:0,y:0},{x:200,y:0}]);
  assert.equal(paths.length,1);assert.equal(reserved.length,1);
  return entry([{x:0,y:100},{x:200,y:100}]);
 });
 assert.ok(result);assert.equal(result.labels.size,2);
 assert.equal(result.associationWarnings,0);
 assert.ok(result.paths[1]!.slice(1).every((p,i)=>!segmentHitsRect(result.paths[1]![i]!,p,result.labels.get(0)!.box)));
});
test("joint allocation rejects a route violating a committed label and does not emit a partial candidate",()=>{
 const result=routeWithLabels([{index:0,size:{w:50,h:20}},{index:1}],[],bounds,(i,_,reserved)=>{
  if(!i)return entry([{x:0,y:0},{x:200,y:0}]);
  const b=reserved[0]!;return entry([{x:b.x+b.w/2,y:b.y-50},{x:b.x+b.w/2,y:b.y+b.h+50}]);
 });
 assert.equal(result,undefined);
});

test("corporate joint candidates retain source identity and ACL through native import",async()=>{
 const {buildC4Candidates}=await import("../src/drawio/c4ppr.js");
 const {importC4Drawio}=await import("../src/drawio/c4-import.js");
 const m:import("../src/drawio/c4ppr-types.js").C4Model={title:"Joint route test",kind:"C2",layout:"corporate",layoutBudget:14,detail:"compact",
 nodes:[{id:"a",kind:"system",name:"A"},{id:"b",kind:"system",name:"B"},{id:"c",kind:"system",name:"C"}],
 edges:[{from:"a",to:"b",name:"Read",sourceId:"r1",access:{modes:["R"],evidence:"observed"}},{from:"b",to:"c",name:"Write proposal",sourceId:"r2",access:{modes:["proposal"],evidence:"proposed"}}]};
 const candidates=buildC4Candidates(m).candidates.filter(c=>c.variant.startsWith("corporate-joint"));
 assert.ok(candidates.length>0);
 for(const c of candidates){
  const r=importC4Drawio(c.xml);assert.ok(r.complete,JSON.stringify(r.warnings));
  assert.deepEqual(r.document.pages[0]!.edges.map(e=>({id:e.sourceId,access:e.access})),m.edges.map(e=>({id:e.sourceId,access:e.access})));
 }
});
