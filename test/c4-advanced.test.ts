import assert from "node:assert/strict";
import { test } from "node:test";
import { elkPlacement } from "../src/drawio/elk-placement.js";
import { emitExternalCandidate, emitC4Drawio, validateModel } from "../src/drawio/c4ppr.js";
import { prepareC4Document } from "../src/drawio/c4-export.js";
import { importC4Drawio } from "../src/drawio/c4-import.js";
import { diffC4 } from "../src/drawio/c4-diff.js";
import { splitC4 } from "../src/drawio/c4-split.js";
import { compareVisualPng } from "../src/drawio/visual-diff.js";
import { chromiumAvailable } from "../src/drawio/render.js";
import { encodeRgbaPng } from "../src/http/png.js";
import type { C4Model } from "../src/drawio/c4ppr-types.js";

const model:C4Model={title:"Synthetic flow",kind:"FLOW",detail:"compact",state:"TO-BE",layoutBudget:1,
 lanes:["Network","Client","Data"],laneParents:[{lane:"Client",parent:"Network"}],
 nodes:[
 {id:"a",kind:"component",name:"App",lane:"Client",summary:"Requests"},
 {id:"b",kind:"db",name:"Store",lane:"Data"},
 {id:"c",kind:"system",name:"Service",lane:"Network"}
 ],edges:[
 {from:"a",to:"c",name:"Call",ref:"E1",access:{modes:["R"],evidence:"proposed"}},
 {from:"c",to:"b",name:"Read",ref:"E2"},
 ]};

test("ELK placement preserves hierarchy and C4 semantics",async()=>{
 const p=await elkPlacement(model,"RIGHT");
 assert.deepEqual(Object.keys(p.nodes).sort(),["a","b","c"]);
 assert.deepEqual(Object.keys(p.lanes).sort(),["Client","Data","Network"]);
 const app=p.nodes.a!,lane=p.lanes.Client!;
 assert.ok(app.x>=lane.x&&app.y>=lane.y&&app.x+app.w<=lane.x+lane.w&&app.y+app.h<=lane.y+lane.h);
 const c=emitExternalCandidate(model,p,"elk-right");
 const imported=importC4Drawio(c.xml);
 assert.equal(imported.complete,true);
 const diff=diffC4(model,imported.document.pages[0]!);
 assert.equal(diff.summary.edges.changed,0);
 assert.equal(diff.summary.nodes.changed,0);
 assert.equal(diff.summary.boundaries.changed,0);
});
test("hybrid layout and native vector export are audited; repeat raster is stable",{skip:!chromiumAvailable()},async()=>{
 const m={...model,layoutEngine:"hybrid" as const};
 const a=await prepareC4Document(m,true,true);
 assert.equal(a.quality.renderedGeometryVerified,true);
 assert.equal(a.quality.layouts[0]!.external.length,2);
 assert.ok(a.quality.layouts[0]!.external.some(c=>c.status==="rendered-clear"));
 assert.match(a.pages[0]!.svg!,/<svg\b/);
 assert.match(a.pages[0]!.svg!,/Store/);
 assert.doesNotMatch(a.pages[0]!.svg!,/<script\b|<iframe\b/i);
 const b=await prepareC4Document(m,true,true);
 assert.equal(a.xml,b.xml);
 const compared=compareVisualPng(a.pages[0]!.png!,b.pages[0]!.png!);
 assert.equal(compared.passed,true,JSON.stringify({ratio:compared.changedRatio}));
});
test("split keeps every edge once, endpoint metadata and node coverage",()=>{
 const nodes=Array.from({length:100},(_,i)=>({id:"n"+i,kind:"component" as const,name:"Service "+i,lane:"Zone "+Math.floor(i/10)}));
 const edges=Array.from({length:90},(_,i)=>[1,3,7,11,19].map((d,j)=>({from:"n"+i,to:"n"+((i+d)%90),ref:`E${i}-${j}`,access:{modes:["R" as const],evidence:"unknown" as const}}))).flat();
 const m:C4Model={title:"Dense split",kind:"C2",nodes,edges};
 const r=splitC4(m,{maxNodes:18,maxEdges:24});
 const pages=r.documents.flatMap(d=>d.pages);
 assert.ok(r.documents.length>1);
 assert.ok(r.documents.every(d=>d.pages.length<=12));
 assert.ok(pages.every(p=>p.nodes.length<=18&&p.edges.length<=24));
 assert.equal(r.coverage.nodes,100);assert.equal(r.coverage.edges,450);
 assert.equal(new Set(pages.flatMap(p=>p.nodes.map(n=>n.id))).size,100);
 assert.deepEqual(pages.flatMap(p=>p.edges).sort((a,b)=>a.ref!.localeCompare(b.ref!)),[...edges].sort((a,b)=>a.ref.localeCompare(b.ref)));
 assert.deepEqual(r,splitC4(m,{maxNodes:18,maxEdges:24}));
 pages.forEach(validateModel);
});
test("split retains isolated nodes, parallel edges and empty-boundary inventory",()=>{
 const m:C4Model={title:"Mixed",kind:"ACL",lanes:["A","B","Empty"],nodes:[
 {id:"a",kind:"person",name:"A",lane:"A"},{id:"b",kind:"module",name:"B",lane:"B"},{id:"c",kind:"component",name:"C",lane:"B"}],
 edges:[{from:"a",to:"b",ref:"R1"},{from:"a",to:"b",ref:"R2",access:{modes:["deny"],evidence:"observed"}}]};
 const r=splitC4(m,{maxNodes:2,maxEdges:1});
 assert.equal(r.coverage.pages,3);
 assert.deepEqual(r.coverage.emptyOrUnusedBoundaries,["Empty"]);
 assert.equal(r.coverage.edgePages[0]!.page,1);assert.equal(r.coverage.edgePages[1]!.page,2);
 assert.equal(r.coverage.nodePages.find(n=>n.id==="c")?.primary,3);
});
test("visual diff detects pixel and canvas changes without resizing",()=>{
 const make=(w:number,h:number,data:Buffer)=>encodeRgbaPng({width:w,height:h,data});
 const a=Buffer.alloc(16,255),b=Buffer.from(a);
 b[0]=0;
 const x=make(2,2,a),y=make(2,2,b);
 const same=compareVisualPng(x,x);assert.equal(same.passed,true);assert.equal(same.changedPixels,0);
 const changed=compareVisualPng(x,y);assert.equal(changed.passed,false);assert.equal(changed.changedRatio,.25);
 assert.deepEqual("changedBounds" in changed?changed.changedBounds:null,{x:0,y:0,width:1,height:1});
 assert.equal(compareVisualPng(x,make(1,1,Buffer.alloc(4,255))).sameDimensions,false);
 assert.throws(()=>compareVisualPng(x,y,{maxChangedRatio:2}),/tolerance/);
});
