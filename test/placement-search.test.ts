import assert from "node:assert/strict";
import {test} from "node:test";
import {optimizeShelf} from "../src/drawio/placement-search.js";
import {overlapArea} from "../src/drawio/orthogonal.js";
import {buildC4Candidates} from "../src/drawio/c4ppr.js";
import {importC4Drawio} from "../src/drawio/c4-import.js";
test("bounded placement search is deterministic and does not worsen its surrogate",()=>{
 const items=Array.from({length:12},(_,i)=>({w:100+i*5,h:80+i*3}));
 const links=[{a:0,b:11,weight:3},{a:1,b:10,weight:2},{a:2,b:9,weight:1},{a:3,b:8,weight:1},{a:4,b:7,weight:2},{a:5,b:6,weight:3}];
 const base=optimizeShelf(items,links,1.2,100,4),r=optimizeShelf(items,links,1.2,100);
 assert.ok(r.score<=base.score);assert.deepEqual(r,optimizeShelf(items,links,1.2,100));
 assert.equal(new Set(r.order).size,items.length);
 const boxes=r.positions.map((p,i)=>({...p,...items[i]!}));
 for(const [i,a] of boxes.entries())for(const b of boxes.slice(i+1))assert.equal(overlapArea(a,b),0);
});
test("crossing-aware candidates preserve nodes, source relationships and ACL",()=>{
 const m:import("../src/drawio/c4ppr-types.js").C4Model={title:"Placement",kind:"C2",layout:"corporate",layoutBudget:20,detail:"compact",
 nodes:["a","b","c","d"].map(id=>({id,kind:"system",name:id})),
 edges:[{from:"a",to:"d",sourceId:"e1",access:{modes:["R"],evidence:"observed"}},{from:"b",to:"c",sourceId:"e2",access:{modes:["deny"],evidence:"proposed"}}]};
 const candidates=buildC4Candidates(m).candidates.filter(c=>c.variant.startsWith("corporate-joint-crossing"));
 assert.ok(candidates.length);
 for(const c of candidates){
  const r=importC4Drawio(c.xml);assert.ok(r.complete);
  assert.deepEqual(r.document.pages[0]!.edges.map(e=>({id:e.sourceId,access:e.access})),m.edges.map(e=>({id:e.sourceId,access:e.access})));
 }
});
