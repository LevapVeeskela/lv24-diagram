import assert from "node:assert/strict";
import {test} from "node:test";
import {hierarchyPlacement} from "../src/drawio/hierarchy-placement.js";
import {buildC4Candidates,nodeDimensions,boundaryCaptionHeight} from "../src/drawio/c4ppr.js";
import {prepareC4Document} from "../src/drawio/c4-export.js";
import {chromiumAvailable} from "../src/drawio/render.js";
import {importC4Drawio} from "../src/drawio/c4-import.js";
import {overviewC4} from "../src/drawio/c4-views.js";
import {overlapArea,type Rect} from "../src/drawio/orthogonal.js";
import type {C4Model} from "../src/drawio/c4ppr-types.js";

const fixture:C4Model={title:"Hierarchical layout",kind:"DD",detail:"compact",layout:"corporate",boundaryStyle:"footer",nodeSizing:"adaptive",contrastText:true,
 directBoundaryEndpoints:true,layoutBudget:3,nodes:[
 {id:"a",kind:"component",name:"Service A",lane:"Inner"},
 {id:"b",kind:"db",name:"Storage B",lane:"Outer"},
 {id:"c",kind:"system",name:"External C"},
 {id:"terminal",kind:"boundary-endpoint",name:"Inner",lane:"Inner",lifecycle:"unknown"}],
 laneParents:[{lane:"Inner",parent:"Outer"}],
 boundaryMetadata:[{lane:"Inner",sourceId:"terminal",name:"Inner",instances:"2"},{lane:"Outer",name:"Outer",type:"Region"}],
 edges:[{from:"c",to:"terminal",sourceId:"e1",access:{modes:["R"],evidence:"observed"}},
 {from:"a",to:"b",sourceId:"e2",access:{modes:["deny"],evidence:"proposed"}}]};
const contains=(p:Rect,c:Rect)=>p.x<=c.x&&p.y<=c.y&&p.x+p.w>=c.x+c.w&&p.y+p.h>=c.y+c.h;
test("corporate placement is deterministic and preserves dimensions and nested group identity",()=>{
 const place=()=>hierarchyPlacement(fixture,{aspect:1.2,gap:100,order:"affinity"},n=>nodeDimensions(fixture,n),(lane,w)=>boundaryCaptionHeight(fixture,lane,w));
 const r=place();assert.deepEqual(r,place());
 assert.deepEqual(Object.keys(r.nodes).sort(),["a","b","c"]);
 assert.ok(contains(r.lanes.Outer!,r.lanes.Inner!));
 assert.ok(contains(r.lanes.Inner!,r.nodes.a!));
 assert.ok(contains(r.lanes.Outer!,r.nodes.b!));
 assert.equal(overlapArea(r.nodes.b!,r.lanes.Inner!),0);
 assert.equal(overlapArea(r.nodes.c!,r.lanes.Outer!),0);
 assert.deepEqual({w:r.nodes.a!.w,h:r.nodes.a!.h},nodeDimensions(fixture,fixture.nodes[0]!));
 assert.ok(buildC4Candidates(fixture).candidates.every(c=>c.variant.startsWith("corporate-")));
});
test("corporate placement goes through strict viewer and semantic import",{skip:!chromiumAvailable()},async()=>{
 const p=await prepareC4Document(fixture,true,true);
 assert.equal(p.quality.renderedGeometryVerified,true);
 const imp=importC4Drawio(p.xml);
 assert.ok(imp.complete,JSON.stringify(imp.warnings));
 assert.equal(imp.document.pages[0]!.layout,"corporate");
 assert.deepEqual(imp.document.pages[0]!.edges,fixture.edges.map(e=>({...e,lifecycle:"existing"})));
});
test("overview depth changes grouping, never infers access, and accounts for all source edges",()=>{
 const root=overviewC4(fixture,1),nested=overviewC4(fixture,2);
 assert.equal(root.coverage.groups,2);assert.equal(nested.coverage.groups,3);
 for(const r of [root,nested]){
  assert.deepEqual([...r.inventory.groups.flatMap(g=>g.internalEdgeIndices),...r.inventory.links.flatMap(l=>l.edgeIndices)].sort(),[0,1]);
  assert.ok(r.view?.edges.every(e=>e.access===undefined));
  assert.deepEqual(r.view?.edges.map(e=>e.sourceId),r.inventory.links.map(l=>l.id));
  assert.ok(r.view?.edges.every(e=>!e.ref&&/^\d+ links$/.test(e.name??"")));
 }
 assert.throws(()=>overviewC4(fixture,0),/depth/);
});
