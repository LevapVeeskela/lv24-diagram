import assert from "node:assert/strict";
import {test} from "node:test";
import {readNativePlacement,incrementalPlacement,placementStability,nativeBaselinePages,matchBaselinePage} from "../src/drawio/incremental-placement.js";
import {emitC4Drawio,combineC4Pages,emitExternalCandidate} from "../src/drawio/c4ppr.js";
import {prepareC4Document} from "../src/drawio/c4-export.js";
import {chromiumAvailable} from "../src/drawio/render.js";
import {importC4Drawio} from "../src/drawio/c4-import.js";
import {diffC4} from "../src/drawio/c4-diff.js";
import type {C4Model} from "../src/drawio/c4ppr-types.js";
const a:C4Model={title:"Context A",kind:"C2",layoutBudget:1,detail:"compact",nodes:[{id:"a",kind:"system",name:"A",lane:"group"}],edges:[]};
const b:C4Model={title:"Deployment B",kind:"DD",layoutBudget:1,detail:"compact",nodes:[{id:"b",kind:"system",name:"B"}],edges:[]};
test("growth expands an occupied boundary without moving the existing node",()=>{
 const old=readNativePlacement(emitC4Drawio(a)),next:C4Model={...a,nodes:[...a.nodes,...["new1","new2","new3"].map(id=>({id,kind:"system" as const,name:id,lane:"group"}))]};
 assert.throws(()=>incrementalPlacement(old,next),/no free slot/);
 const p=incrementalPlacement(old,next,true);
 assert.equal(placementStability(old.placement,p).moved,0);
 assert.equal(p.lanes.group!.x,old.placement.lanes.group!.x);
 assert.equal(p.lanes.group!.y,old.placement.lanes.group!.y);
 assert.ok(p.lanes.group!.h>old.placement.lanes.group!.h||p.lanes.group!.w>old.placement.lanes.group!.w);
 assert.ok(importC4Drawio(emitExternalCandidate(next,p,"growth").xml).complete);
});
test("native baseline matching is by unique kind and title, not page order",()=>{
 const xml=combineC4Pages([emitC4Drawio(a),emitC4Drawio(b)],true,"Document");
 const pages=nativeBaselinePages(xml);
 assert.equal(matchBaselinePage(pages,b,false)?.model.title,b.title);
 assert.equal(matchBaselinePage(pages,{...a,title:"Other"},false),undefined);
 assert.equal(matchBaselinePage([...pages,pages[0]!],a,false),undefined);
 assert.equal(matchBaselinePage(pages,{...a,nodes:[{...a.nodes[0]!,pageLink:2}]},false)?.model.title,a.title);
});
test("multi-page strict incremental rendering matches reordered pages and preserves geometry",{skip:!chromiumAvailable()},async()=>{
 const old=await prepareC4Document({title:"Old",pages:[a,b]},true,true);
 const next:C4Model={...a,nodes:[...a.nodes,{id:"new",kind:"system",name:"New",lane:"group"}]};
 const r=await prepareC4Document({title:"New",pages:[b,next]},true,true,{previousXml:old.xml,maxCrossings:8});
 assert.ok(r.quality.renderedGeometryVerified);
 assert.deepEqual(r.quality.layouts.map(p=>p.stability?.moved),[0,0]);
 const imp=importC4Drawio(r.xml);assert.ok(imp.complete);
 assert.deepEqual(imp.document.pages.map(p=>p.title),[b.title,a.title]);
 assert.ok(Object.values(diffC4(next,imp.document.pages[1]!).summary).every(v=>!v.added&&!v.removed&&!v.changed));
});

test("evolution reports route coordinates independently from semantic ACL changes",async()=>{
 const {architectureEvolution}=await import("../src/drawio/architecture-evolution.js");
 const m:C4Model={...b,nodes:[...b.nodes,{id:"c",kind:"system",name:"C"}],edges:[{from:"b",to:"c",sourceId:"read",access:{modes:["R"],evidence:"observed"}}]};
 const xml=emitC4Drawio(m),same=architectureEvolution(xml,xml);
 assert.equal(same.routes.matched,1);assert.equal(same.routes.unchanged,1);assert.equal(same.routes.unchangedWithLabel,1);
 const changed:C4Model={...m,edges:[{...m.edges[0]!,access:{modes:["deny"],evidence:"observed"}}]};
 const r=architectureEvolution(xml,emitC4Drawio(changed));
 assert.ok("semantic" in r);assert.equal(r.semantic.edges.changed,1);
 assert.deepEqual(r.changes.edges[0]?.fields,["access"]);
});
test("diff overlay marks semantic changes without asserting new access",async()=>{
 const m:C4Model={...b,nodes:[...b.nodes,{id:"c",kind:"system",name:"C"},{id:"d",kind:"system",name:"D"}],edges:[
 {from:"b",to:"c",sourceId:"changed",access:{modes:["R"],evidence:"observed"}},
 {from:"c",to:"d",sourceId:"removed"}]};
 const target:C4Model={...m,state:"TO-BE",nodes:[...m.nodes,{id:"e",kind:"system",name:"E"}],edges:[{...m.edges[0]!,access:{modes:["W"],evidence:"proposed"}},{from:"b",to:"e",sourceId:"added"}]};
 const d=diffC4(m,target);
 assert.deepEqual(d.overlay.edges.map(e=>[e.sourceId,e.lifecycle]),[["changed","changed"],["removed","removed"],["added","new"]]);
 assert.equal(d.overlay.edges[0]!.access?.evidence,"proposed");
 assert.equal(d.overlay.edges[1]!.access,undefined);
});

test("geometry-only guard rejects a semantic ACL change",async()=>{
 const {assertGeometryOnly}=await import("../src/drawio/c4-export.js");
 const m:C4Model={...b,nodes:[...b.nodes,{id:"c",kind:"system",name:"C"}],edges:[{from:"b",to:"c",sourceId:"read",access:{modes:["R"],evidence:"observed"}}]};
 const xml=emitC4Drawio(m);
 assert.doesNotThrow(()=>assertGeometryOnly(xml,xml));
 const changed=emitC4Drawio({...m,edges:[{...m.edges[0]!,access:{modes:["deny"],evidence:"observed"}}]});
 assert.throws(()=>assertGeometryOnly(xml,changed),/semantic model/);
});
test("invalid native baseline rectangle falls back to strict ordinary layout",{skip:!chromiumAvailable()},async()=>{
 const xml=emitC4Drawio(b).replace(/(<mxGeometry[^>]* width=")[0-9.]+("[^>]*height=)/,'$1-1$2');
 assert.notEqual(xml,emitC4Drawio(b));
 const r=await prepareC4Document(b,true,true,{previousXml:xml,maxCrossings:8});
 assert.ok(r.quality.renderedGeometryVerified);
 assert.ok(r.quality.layouts[0]!.external.some(x=>x.variant==="incremental"&&x.status==="skipped"&&x.reason?.includes("rectangle")));
});

test("hierarchy migration preserves independent branches",async()=>{
 const {migrateHierarchy}=await import("../src/drawio/incremental-placement.js");
 const oldModel:C4Model={...a,layout:"corporate",boundaryStyle:"footer",nodes:[
 {id:"a",kind:"system",name:"A",lane:"first"},{id:"b",kind:"system",name:"B",lane:"second"},{id:"c",kind:"system",name:"C",lane:"child"}],laneParents:[{lane:"child",parent:"second"}]};
 const old=readNativePlacement(emitC4Drawio(oldModel));
 const target:C4Model={...oldModel,nodes:[...oldModel.nodes,{id:"new",kind:"system",name:"New",lane:"new-group"}],laneParents:[{lane:"child",parent:"new-group"}]};
 const migrated=migrateHierarchy(old,target);
 assert.deepEqual(migrated.nodes.a,old.placement.nodes.a);
 assert.deepEqual(migrated.lanes.first,old.placement.lanes.first);
 assert.ok(importC4Drawio(emitExternalCandidate(target,migrated,"migration").xml).complete);
});
test("stable page IDs match renamed pages in distinct volumes and preserve navigation",{skip:!chromiumAvailable()},async()=>{
 const pageA:C4Model={...a,pageId:"context-stable",nodes:[{...a.nodes[0]!,pageLink:2}]},pageB:C4Model={...b,pageId:"deployment-stable"};
 const old=await prepareC4Document({title:"Old",pages:[pageA,pageB]},true,true);
 const pageC:C4Model={...b,title:"Another",pageId:"another",nodes:[{id:"other",kind:"system",name:"Other"}]};
 const second=emitC4Drawio(pageC);
 const targetA:C4Model={...pageA,title:"Renamed context",nodes:[{...pageA.nodes[0]!,pageLink:1}]};
 const target={title:"Updated",pages:[pageB,targetA,pageC]};
 const r=await prepareC4Document(target,true,true,{previousXmls:[second,old.xml],maxCrossings:8});
 assert.ok(r.quality.renderedGeometryVerified);
 assert.deepEqual(r.quality.layouts.map(p=>p.stability?.moved),[0,0,0]);
 const imp=importC4Drawio(r.xml);assert.ok(imp.complete,JSON.stringify(imp.warnings));
 assert.deepEqual(imp.document.pages.map(p=>p.pageId),["deployment-stable","context-stable","another"]);
 assert.equal(imp.document.pages[1]!.nodes[0]!.pageLink,1);
 const evolution=r.quality.layouts[1]!.evolution;assert.ok(evolution&&"semanticUnavailable" in evolution);
 const {assertGeometryOnly}=await import("../src/drawio/c4-export.js");
 const xml=emitC4Drawio(targetA);
 assert.doesNotThrow(()=>assertGeometryOnly(xml,xml));
 assert.throws(()=>assertGeometryOnly(xml,xml.replace("data:page/id,c4-ppr-1","data:page/id,c4-ppr-2")),/navigation/);
 await assert.rejects(prepareC4Document({title:"Duplicate",pages:[pageB,pageB]},true,true),/duplicate pageId/);
});
