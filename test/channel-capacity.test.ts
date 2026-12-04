import assert from "node:assert/strict";
import {test} from "node:test";
import {allocateChannels,channelDeviation} from "../src/drawio/channel-capacity.js";
import {buildC4Candidates} from "../src/drawio/c4ppr.js";
import {importC4Drawio} from "../src/drawio/c4-import.js";
test("global projected channel slots are finite, unique and deterministic",()=>{
 const source={x:0,y:0,w:100,h:100},target={x:200,y:0,w:100,h:100};
 const demands=Array.from({length:10},(_,index)=>({index,source,target}));
 const r=allocateChannels([source,target],demands);
 assert.deepEqual(r,allocateChannels([source,target],demands));
 assert.equal(r.assigned.size,4);assert.equal(r.unassigned.length,6);
 assert.equal(new Set([...r.assigned.values()].map(s=>s.track)).size,4);
 for(const s of r.assigned.values()){
  assert.equal(s.axis,"x");assert.ok(s.track>s.lo&&s.track<s.hi);
  assert.equal(channelDeviation({x:s.track,y:0},{x:s.track,y:40},s),0);
  assert.equal(channelDeviation({x:s.track+1,y:0},{x:s.track+1,y:40},s),80);
 }
});
test("capacity candidates preserve source edges and ACL",()=>{
 const m:import("../src/drawio/c4ppr-types.js").C4Model={title:"Capacity",kind:"C2",layout:"corporate",layoutBudget:22,detail:"compact",
 nodes:["a","b","c","d"].map(id=>({id,kind:"system",name:id})),
 edges:[{from:"a",to:"b",sourceId:"e1",access:{modes:["R"],evidence:"observed"}},{from:"c",to:"d",sourceId:"e2",access:{modes:["deny"],evidence:"proposed"}}]};
 const r=buildC4Candidates(m).candidates.filter(c=>c.variant.startsWith("corporate-joint-capacity"));
 assert.ok(r.length);
 for(const c of r){
  const imported=importC4Drawio(c.xml);assert.ok(imported.complete);
  assert.deepEqual(imported.document.pages[0]!.edges.map(e=>({id:e.sourceId,access:e.access})),m.edges.map(e=>({id:e.sourceId,access:e.access})));
 }
});

test("viewer channel diagnostics distinguish used, deviated, missing and foreign tracks",async()=>{
 const {auditChannelAssignments}=await import("../src/drawio/channel-capacity.js");
 const assignments=[{index:0,slot:{axis:"x" as const,lo:100,hi:200,track:112}},{index:1,slot:{axis:"x" as const,lo:100,hi:200,track:124}},{index:2,slot:{axis:"x" as const,lo:100,hi:200,track:136}}];
 const r=auditChannelAssignments(assignments,[{id:"edge_1",points:[{x:122,y:0},{x:122,y:100}]},{id:"edge_2",points:[{x:122,y:120},{x:122,y:200}]},{id:"edge_4",points:[{x:134,y:0},{x:134,y:100}]}],{x:10,y:0},4);
 assert.deepEqual(r,{stage:"viewer-cell-states",total:4,assigned:3,unassigned:1,used:1,deviated:1,missing:1,tracksUsedByOtherEdges:2});
});
