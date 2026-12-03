import assert from "node:assert/strict";
import {test} from "node:test";
import {withReferenceLabels,relationshipRegistry} from "../src/drawio/relationship-registry.js";
import {emitC4Drawio,validateModel} from "../src/drawio/c4ppr.js";
import {importC4Drawio} from "../src/drawio/c4-import.js";
import {splitC4} from "../src/drawio/c4-split.js";
import {diffC4} from "../src/drawio/c4-diff.js";
import type {C4Model} from "../src/drawio/c4ppr-types.js";
const m:C4Model={title:"Registry",kind:"C2",nodes:[{id:"a",name:"A",kind:"system"},{id:"b",name:"B",kind:"system"},{id:"c",name:"C",kind:"system"}],
edges:[{from:"a",to:"b",sourceId:"one",ref:"Original ref",name:"Long semantic purpose",technology:"REST",format:"JSON",route:"/api",interaction:"sync",lifecycle:"existing",access:{modes:["R"],evidence:"observed",restriction:"tenant"}},
{from:"b",to:"c",sourceId:"two",lifecycle:"existing"}]};
test("reference labels are stable for unique source identities and preserve full metadata",()=>{
 const v=withReferenceLabels(m),reverse=withReferenceLabels({...m,edges:[...m.edges].reverse()});
 assert.deepEqual(v.edges.map(e=>e.displayRef),reverse.edges.map(e=>e.displayRef).reverse());
 assert.deepEqual(withReferenceLabels(v),v);
 const r=relationshipRegistry(v);assert.deepEqual(r.relationships.map(e=>e.edge),v.edges);
 assert.equal(r.relationships[1]!.accessStatus,"unknown");
 const xml=emitC4Drawio(v),i=importC4Drawio(xml);assert.ok(i.complete,JSON.stringify(i.warnings));
 const p=i.document.pages[0]!;assert.equal(p.edgeLabels,"reference");
 assert.deepEqual(p.edges,v.edges);
 assert.ok(Object.values(diffC4(m,p).summary).every(x=>!x.added&&!x.removed&&!x.changed));
 assert.ok(!importC4Drawio(xml.replace("<b>"+v.edges[0]!.displayRef+"</b>","bad").replace("&lt;b&gt;"+v.edges[0]!.displayRef+"&lt;/b&gt;","bad")).complete);
});
test("reference labels survive partitioning and duplicate references are rejected",()=>{
 const v=withReferenceLabels(m),s=splitC4(v,{maxNodes:2,maxEdges:1});
 assert.deepEqual(s.documents.flatMap(d=>d.pages.flatMap(p=>p.edges.map(e=>e.displayRef))).sort(),v.edges.map(e=>e.displayRef).sort());
 assert.throws(()=>validateModel({...v,edges:[v.edges[0]!,{...v.edges[1]!,displayRef:v.edges[0]!.displayRef!}]}),/displayRef/);
});

test("single-first refinement retains reference identities on accepted and fallback pages",async(t)=>{
 const {refineC4}=await import("../src/drawio/c4-refine.js");
 const {chromiumAvailable}=await import("../src/drawio/render.js");
 if(!chromiumAvailable()){t.skip("Chromium unavailable");return;}
 const v=withReferenceLabels({...m,layoutBudget:1});
 const result=await refineC4(v,{trySingle:true,fallbackLayoutBudget:1,maxEdges:1,maxNodes:2,maxChecks:5,maxCrossings:8,verifySvg:true,verifyRoundTrip:true});
 assert.ok(result.complete,JSON.stringify(result.attempts));
 assert.deepEqual(result.registry?.relationships.map(r=>r.edge),v.edges);
 const actual=result.verifiedVolumes.flatMap(v=>importC4Drawio(v.xml).document.pages.flatMap(p=>p.edges.map(e=>e.displayRef))).sort();
 assert.deepEqual(actual,v.edges.map(e=>e.displayRef).sort());
 assert.ok(result.checks>=1);
});
