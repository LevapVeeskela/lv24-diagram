import assert from "node:assert/strict";
import { test } from "node:test";
import { splitC4 } from "../src/drawio/c4-split.js";
import { renderC4Document } from "../src/drawio/c4ppr.js";
import { importC4Drawio } from "../src/drawio/c4-import.js";
import { prepareC4Document } from "../src/drawio/c4-export.js";
import { chromiumAvailable } from "../src/drawio/render.js";
import type { C4Model } from "../src/drawio/c4ppr-types.js";

test("optimized dense partition improves page and duplication counts with exact coverage",()=>{
  const n=500;
  const model:C4Model={title:"Dense synthetic",kind:"C2",detail:"compact",
    nodes:Array.from({length:n},(_,i)=>({id:"n"+i,kind:"component",name:"Service "+i,lane:"Zone "+Math.floor(i/10)})),
    edges:Array.from({length:n},(_,i)=>[1,3,7,11,19].map((d,j)=>({from:"n"+i,to:"n"+((i+d)%n),ref:"E"+i+"-"+j}))).flat()};
  const r=splitC4(model,{maxNodes:18,maxEdges:24});
  assert.equal(r.coverage.edges,2500);
  assert.equal(r.coverage.nodes,500);
  assert.ok(r.coverage.pages<r.optimization.baseline.pages);
  assert.ok(r.coverage.nodeInstances<r.optimization.baseline.nodeInstances);
  const pages=r.documents.flatMap(d=>d.pages);
  assert.ok(pages.every(p=>p.nodes.length<=18&&p.edges.length<=24));
  assert.equal(new Set(pages.flatMap(p=>p.edges.map(e=>e.ref))).size,2500);
  assert.deepEqual(r,splitC4(model,{maxNodes:18,maxEdges:24}));
});

const fixture:C4Model={title:"Navigation fixture",kind:"ACL",detail:"compact",layoutBudget:1,
 nodes:[{id:"a",kind:"person",name:"Operator"},{id:"b",kind:"module",name:"Outbox"},{id:"c",kind:"component",name:"Service"}],
 edges:[{from:"a",to:"b",ref:"A1",name:"Write",access:{modes:["proposal"],evidence:"proposed"}},{from:"b",to:"c",ref:"A2",name:"Read"}]};
test("overview uses bounded internal page links; original coverage is unchanged",()=>{
  const r=splitC4(fixture,{maxNodes:2,maxEdges:1,includeOverview:true});
  const doc=r.indexedDocuments![0]!;
  assert.equal(doc.pages.length,3);
  assert.equal(doc.pages[0]!.edges.length,0);
  assert.deepEqual(doc.pages[0]!.nodes.map(n=>n.pageLink),[2,3]);
  assert.deepEqual(r.indexedNavigation,[{page:1,volume:1,localPage:2},{page:2,volume:1,localPage:3}]);
  assert.deepEqual(doc.pages.slice(1).flatMap(p=>p.edges),fixture.edges);
  const xml=renderC4Document(doc);
  assert.match(xml,/link="data:page\/id,c4-ppr-2"/);
  const imported=importC4Drawio(xml);
  assert.ok(imported.complete,JSON.stringify(imported.warnings));
  assert.equal(imported.document.pages[0]!.nodes[1]!.pageLink,3);
  assert.throws(()=>renderC4Document({...doc,pages:[doc.pages[0]!]}),/internal page link/);
  assert.throws(()=>splitC4(doc.pages[0]!),/remapping/);
});
test("indexed document passes actual strict PNG rendering",{skip:!chromiumAvailable()},async()=>{
  const doc=splitC4(fixture,{maxNodes:2,maxEdges:1,includeOverview:true}).indexedDocuments![0]!;
  const result=await prepareC4Document(doc,true);
  assert.equal(result.quality.renderedGeometryVerified,true);
  assert.equal(result.pages.length,3);
});

test("affinity context packing reuses existing capacity without inventing links",()=>{
 const m:C4Model={title:"Affinity",kind:"DD",nodes:[
 {id:"a",kind:"system",name:"A",lane:"VM"},{id:"b",kind:"system",name:"B",lane:"VM"},
 {id:"c",kind:"annotation",name:"Note",lane:"VM"},{id:"d",kind:"component",name:"D",lane:"Other"}],
 edges:[{from:"a",to:"b",ref:"E1",access:{modes:["R"],evidence:"observed"}}]};
 const before=splitC4(m,{maxNodes:3,maxEdges:1}),after=splitC4(m,{maxNodes:3,maxEdges:1,contextPacking:"affinity"});
 const p=after.documents.flatMap(d=>d.pages);
 assert.equal(after.optimization.packedIsolated,1);
 assert.equal(after.coverage.pages,before.coverage.pages);
 assert.equal(after.coverage.nodes,4);
 assert.deepEqual(p.flatMap(v=>v.edges),m.edges);
 assert.deepEqual(p[0]!.nodes.map(n=>n.id),["a","b","c"]);
 assert.deepEqual(p[1]!.nodes.map(n=>n.id),["d"]);
 assert.deepEqual(after,splitC4(m,{maxNodes:3,maxEdges:1,contextPacking:"affinity"}));
});
