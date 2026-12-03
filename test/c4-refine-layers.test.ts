import assert from "node:assert/strict";
import { test } from "node:test";
import { refineC4 } from "../src/drawio/c4-refine.js";
import { emitC4Drawio } from "../src/drawio/c4ppr.js";
import { importC4Drawio } from "../src/drawio/c4-import.js";
import { prepareC4Document } from "../src/drawio/c4-export.js";
import { chromiumAvailable } from "../src/drawio/render.js";
import type { C4Model } from "../src/drawio/c4ppr-types.js";
const model:C4Model={title:"Layer test",kind:"C2",detail:"compact",layoutBudget:1,relationshipLayers:true,
 nodes:[{id:"a",kind:"system",name:"A"},{id:"b",kind:"component",name:"B"},{id:"c",kind:"system",name:"C"}],
 edges:[{from:"a",to:"b",ref:"R1",access:{modes:["deny"],evidence:"observed"}},
 {from:"b",to:"c",ref:"R2",interaction:"sync",lifecycle:"new",access:{modes:["R"],evidence:"proposed"}},
 {from:"a",to:"c",ref:"R3"}]};
test("native layers are mutually exclusive and preserve ACL and source identities",()=>{
 const xml=emitC4Drawio(model);
 assert.match(xml,/id="relation_layer_1" value="ACL"/);
 assert.match(xml,/id="relation_layer_7" value="ACL \+ FLOW \+ Changes"/);
 const parsed=importC4Drawio(xml);assert.ok(parsed.complete,JSON.stringify(parsed.warnings));
 assert.equal(parsed.document.pages[0]!.relationshipLayers,true);
 assert.deepEqual(parsed.document.pages[0]!.edges.map(e=>e.access),model.edges.map(e=>e.access));
 assert.equal(importC4Drawio(xml.replace('id="relation_layer_1"','id="relation_layer_1" visible="0"')).complete,false);
 assert.throws(()=>emitC4Drawio({...model,nodes:[...model.nodes,{id:"relation_layer_1",kind:"system",name:"Collision"}]}),/reserved/);
});
test("viewer toggles relationship layers without hiding nodes or unrelated edges",{skip:!chromiumAvailable()},async()=>{
 const result=await prepareC4Document(model,true,true);
 assert.equal(result.quality.renderedGeometryVerified,true);
 assert.deepEqual(result.quality.layerAudits,[{title:model.title,layers:3,edges:3,togglesVerified:true}]);
});
test("render-driven refinement preserves coverage when budget runs out",{skip:!chromiumAvailable()},async()=>{
 const result=await refineC4(model,{maxEdges:1,maxChecks:1,maxCrossings:0});
 assert.equal(result.complete,false);
 assert.equal(result.checks,1);
 assert.equal(result.coverage.edges,3);
 assert.equal(result.coverage.nodes,3);
 assert.deepEqual(result.pages.flatMap(p=>p.edgeIndices).sort(),[0,1,2]);
 assert.ok(result.pages.some(p=>p.status==="unchecked"));
 assert.equal(result.verifiedVolumes.length,0);
});
test("accepted refined volume contains exact audited XML and full ACL metadata",{skip:!chromiumAvailable()},async()=>{
 const result=await refineC4(model,{maxEdges:1,maxChecks:3,maxCrossings:0,verifySvg:true,verifyRoundTrip:true});
 assert.equal(result.verifySvg,true);assert.equal(result.verifyRoundTrip,true);
 assert.equal(result.complete,true);
 assert.equal(result.verifiedVolumes.length,1);
 const parsed=importC4Drawio(result.verifiedVolumes[0]!.xml);
 assert.ok(parsed.complete,JSON.stringify(parsed.warnings));
 assert.equal(parsed.document.pages.flatMap(p=>p.edges).length,3);
 assert.deepEqual(parsed.document.pages.flatMap(p=>p.edges).map(e=>e.ref).sort(),["R1","R2","R3"]);
});
