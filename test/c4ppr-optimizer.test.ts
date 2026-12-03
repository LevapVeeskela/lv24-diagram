import assert from "node:assert/strict";
import { test } from "node:test";
import { buildC4Candidates, emitC4Drawio } from "../src/drawio/c4ppr.js";
import { prepareC4Document } from "../src/drawio/c4-export.js";
import { chromiumAvailable } from "../src/drawio/render.js";
import { measureLayout, properCrossing } from "../src/drawio/layout-metrics.js";
import { segmentHitsRect } from "../src/drawio/orthogonal.js";
import { c4ModelSchema } from "../src/mcp/server.js";
import type { C4Model } from "../src/drawio/c4ppr-types.js";

const fixture:C4Model={title:"Synthetic architecture",kind:"C2",detail:"compact",
 nodes:Array.from({length:12},(_,i)=>({id:"n"+i,kind:"component" as const,name:"Component "+i,lane:"Zone "+Math.floor(i/3)})),
 edges:[{from:"n0",to:"n6",name:"Call",ref:"R01"},{from:"n6",to:"n3",name:"Read",ref:"R02"},
 {from:"n3",to:"n9",name:"Write",ref:"R03"},{from:"n1",to:"n4",name:"Link",ref:"R04"},{from:"n9",to:"n10",name:"Call",ref:"R05"}]};

test("candidate search is bounded, deterministic and includes original placement",()=>{
 const r=buildC4Candidates(fixture);
 assert.equal(r.attempted,8);
 assert.equal(r.attempted,r.candidates.length+r.rejected);
 const base=r.candidates.find(c=>c.variant==="baseline");assert.ok(base);
 assert.ok(r.candidates[0]!.metrics.score<=base.metrics.score || r.candidates[0]!.metrics.sharedLength<base.metrics.sharedLength);
 assert.equal(emitC4Drawio(fixture),r.candidates[0]!.xml);
 assert.equal(emitC4Drawio(fixture),emitC4Drawio(fixture));
 assert.equal(buildC4Candidates({...fixture,layoutBudget:1}).attempted,1);
 assert.equal(buildC4Candidates({...fixture,layout:"columns"}).attempted,1);
 for(const c of r.candidates){
  assert.equal([...c.xml.matchAll(/ edge="1"/g)].length,fixture.edges.length);
  assert.match(c.xml,/c4Ref="R01"/);
 }
});

test("layout metrics distinguish actual crossings from endpoint contacts",()=>{
 const a=[{x:0,y:10},{x:30,y:10}] as const,b=[{x:15,y:0},{x:15,y:20}] as const;
 assert.equal(properCrossing(a,b),true);
 assert.equal(properCrossing(a,[{x:30,y:10},{x:30,y:20}]),false);
 const m=measureLayout([a,b],[],{x:0,y:0,w:30,h:20});
 assert.equal(m.crossings,1);assert.equal(m.length,50);
 assert.equal(measureLayout([a,[{x:10,y:10},{x:20,y:10}]],[],{x:0,y:0,w:30,h:20}).sharedLength,10);
 assert.equal(segmentHitsRect({x:0,y:0},{x:10,y:10},{x:3,y:3,w:2,h:2}),true);
 assert.equal(segmentHitsRect({x:0,y:0},{x:10,y:10},{x:3,y:8,w:2,h:1}),false);
});

const nested:C4Model={title:"Nested synthetic deployment",kind:"DD",detail:"compact",
 lanes:["Network","Application","Database","External"],
 laneParents:[{lane:"Application",parent:"Network"},{lane:"Database",parent:"Application"}],
 nodes:[{id:"web",kind:"component",name:"Web",lane:"Application"},{id:"db",kind:"db",name:"DB",lane:"Database"},
 {id:"api",kind:"ext-system",name:"External API",lane:"External"}],
 edges:[{from:"web",to:"db",name:"Query"},{from:"web",to:"api",name:"Request"}]};

test("nested boundaries remain editable parent/child cells and cycles fail",()=>{
 const parsed=c4ModelSchema.parse(nested);assert.deepEqual(parsed,nested);
 const xml=emitC4Drawio(parsed);
 assert.match(xml,/<mxCell id="lane_1" value="Application"[^>]*parent="lane_0"/);
 assert.match(xml,/<mxCell id="lane_2" value="Database"[^>]*parent="lane_1"/);
 assert.throws(()=>emitC4Drawio({...nested,laneParents:[{lane:"Application",parent:"Network"},{lane:"Network",parent:"Application"}]}),/cycle/);
 assert.throws(()=>emitC4Drawio({...nested,laneParents:[{lane:"Application",parent:"Network"},{lane:"Application",parent:"Database"}]}),/multiple parents/);
 assert.throws(()=>emitC4Drawio({...nested,laneParents:[{lane:"Application",parent:"Unknown"}]}),/undeclared lane/);
});

test("actual viewer audit accepts nested boundaries and matching staged PNG",{skip:!chromiumAvailable()},async()=>{
 const prepared=await prepareC4Document(nested,true);
 assert.equal(prepared.quality.renderedGeometryVerified,true);
 assert.equal(prepared.pages.length,1);
 assert.equal(prepared.pages[0]!.render?.geometry?.boundaryContainment.length,0);
 assert.equal(prepared.pages[0]!.render?.geometry?.boundaryOverlap.length,0);
 assert.equal(prepared.pages[0]!.candidate.xml,prepared.xml);
 assert.equal(prepared.pages[0]!.png?.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
 const layout=prepared.quality.layouts[0]!;
 assert.ok(layout.actual);
 if(layout.baselineActualScore!==undefined)assert.ok(layout.actual!.score<=layout.baselineActualScore);
});
