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
