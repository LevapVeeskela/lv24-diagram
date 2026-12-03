import assert from "node:assert/strict";
import {test} from "node:test";
import {readNativePlacement,incrementalPlacement,placementStability,reuseUnchangedRoutes} from "../src/drawio/incremental-placement.js";
import {emitC4Drawio,emitExternalCandidate} from "../src/drawio/c4ppr.js";
import {prepareC4Document} from "../src/drawio/c4-export.js";
import {chromiumAvailable} from "../src/drawio/render.js";
import {importC4Drawio} from "../src/drawio/c4-import.js";
import {diffC4} from "../src/drawio/c4-diff.js";
import type {C4Model} from "../src/drawio/c4ppr-types.js";
const model:C4Model={title:"Incremental",kind:"C2",layoutBudget:1,detail:"compact",
 nodes:[{id:"a",kind:"system",name:"A"},{id:"b",kind:"system",name:"B"},{id:"c",kind:"system",name:"C"}],
 edges:[{from:"a",to:"b",sourceId:"one",access:{modes:["R"],evidence:"observed"}}]};
test("incremental root insertion preserves existing positions and dimensions",()=>{
 const old=readNativePlacement(emitC4Drawio(model)),next:C4Model={...model,nodes:[...model.nodes,{id:"d",kind:"system",name:"D"}]};
 const p=incrementalPlacement(old,next);
 assert.deepEqual(placementStability(old.placement,p),{matched:3,stationary:3,moved:0,added:1,removed:0,totalDisplacement:0,maxDisplacement:0});
 assert.deepEqual(p,incrementalPlacement(old,next));
 const xml=emitExternalCandidate(next,p,"incremental").xml,imp=importC4Drawio(xml);
 assert.ok(imp.complete);assert.deepEqual(imp.document.pages[0]!.edges.map(e=>e.access),next.edges.map(e=>e.access));
});
test("nested relative coordinates resolve to absolute positions; changed hierarchy falls back",()=>{
 const m:C4Model={...model,layout:"corporate",boundaryStyle:"footer",nodes:model.nodes.map((n,i)=>({...n,lane:i===0?"child":"parent"})),laneParents:[{lane:"child",parent:"parent"}]};
 const old=readNativePlacement(emitC4Drawio(m)),p=incrementalPlacement(old,m);
 assert.ok(p.nodes.a!.x>=p.lanes.child!.x&&p.nodes.a!.y>=p.lanes.child!.y);
 assert.equal(placementStability(old.placement,p).moved,0);
 assert.throws(()=>incrementalPlacement(old,{...m,laneParents:[]}),/structure changed/);
});
test("actual strict incremental export preserves unchanged positions and target semantics",{skip:!chromiumAvailable()},async()=>{
 const old=await prepareC4Document(model,true,true),next:C4Model={...model,nodes:[...model.nodes,{id:"d",kind:"system",name:"D"}]};
 const result=await prepareC4Document(next,true,true,{previousXml:old.xml,maxCrossings:8});
 assert.equal(result.quality.renderedGeometryVerified,true);
 assert.equal(result.quality.layouts[0]!.stability?.moved,0);
 const imp=importC4Drawio(result.xml);
 assert.ok(imp.complete);
 assert.ok(Object.values(diffC4(next,imp.document.pages[0]!).summary).every(v=>!v.added&&!v.removed&&!v.changed));
});

test("route reuse keeps semantic target authoritative and refuses changed ACL",()=>{
 const oldXml=emitC4Drawio(model),old=readNativePlacement(oldXml);
 const next:C4Model={...model,nodes:[...model.nodes,{id:"d",kind:"system",name:"D"}]};
 const candidate=emitExternalCandidate(next,incrementalPlacement(old,next),"incremental");
 const changed:C4Model={...next,edges:[{...next.edges[0]!,access:{modes:["deny"],evidence:"observed"}}]};
 const modified=emitExternalCandidate(changed,incrementalPlacement(old,changed),"incremental");
 // Exact route reuse may be a no-op when a newly routed geometry is identical.
 // Changed ACL must never be overwritten or counted as eligible.
 assert.equal(reuseUnchangedRoutes(old,oldXml,modified.xml).reused,0);
 const r=reuseUnchangedRoutes(old,oldXml,candidate.xml),imp=importC4Drawio(r.xml);
 assert.ok(imp.complete);
 assert.deepEqual(imp.document.pages[0]!.edges.map(e=>e.access),next.edges.map(e=>e.access));
});
