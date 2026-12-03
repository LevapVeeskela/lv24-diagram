import assert from "node:assert/strict";
import { test } from "node:test";
import { filterC4, overviewC4 } from "../src/drawio/c4-views.js";
import { auditReadability, auditRenderedGeometry, contrastRatio } from "../src/drawio/render-quality.js";
import { prepareC4Document } from "../src/drawio/c4-export.js";
import { chromiumAvailable } from "../src/drawio/render.js";
import type { C4Model } from "../src/drawio/c4ppr-types.js";

const fixture:C4Model={title:"Example",kind:"C2",state:"TO-BE",detail:"compact",layoutBudget:1,
 lanes:["App","Client","Data"],laneParents:[{lane:"Client",parent:"App"}],
 nodes:[{id:"a",name:"Agent",kind:"person",lane:"Client"},{id:"b",name:"API",kind:"component",lane:"App",evidence:"observed"},{id:"c",name:"DB",kind:"db",lane:"Data",lifecycle:"new"}],
 edges:[{from:"a",to:"b",ref:"a1",access:{modes:["R","deny"],evidence:"proposed"}},
 {from:"b",to:"c",ref:"a2",interaction:"sync",access:{modes:["W"],evidence:"observed"},lifecycle:"changed"},
 {from:"c",to:"b",ref:"a3"}]};
test("filtered views preserve source relationship metadata and omitted indexes",()=>{
 const acl=filterC4(fixture,"acl");
 assert.deepEqual(acl.view?.edges,fixture.edges.slice(0,2));
 assert.deepEqual(acl.coverage.omittedEdgeIndices,[2]);
 assert.deepEqual(acl.view?.laneParents,fixture.laneParents);
 assert.deepEqual(filterC4(fixture,"flow").view?.edges,[fixture.edges[1]]);
 assert.deepEqual(filterC4(fixture,"changes").coverage.edgeIndices,[1]);
 assert.deepEqual(filterC4(fixture,"unknown").coverage.edgeIndices,[2]);
 assert.equal(filterC4({...fixture,edges:[]},"acl").view,null);
});
test("overview groups only declared root boundaries and covers original edges once without asserting ACL",()=>{
 const r=overviewC4(fixture);
 assert.equal(r.coverage.groups,2);
 assert.equal(r.coverage.aggregateLinks,2);
 assert.deepEqual([...r.inventory.groups.flatMap(g=>g.internalEdgeIndices),...r.inventory.links.flatMap(l=>l.edgeIndices)].sort(),[0,1,2]);
 assert.ok(r.view?.edges.every(e=>!e.access));
 assert.deepEqual(r,overviewC4(fixture));
 assert.equal(overviewC4({title:"Large",kind:"C2",nodes:Array.from({length:81},(_,i)=>({id:"n"+i,kind:"system",name:"Node "+i})),edges:[]}).view,null);
});
test("readability reports low contrast and small labels separately from hard canvas clipping",()=>{
 assert.equal(contrastRatio("#fff","#000"),21);
 assert.ok(contrastRatio("#fff","#23A2D9")!<4.5);
 assert.equal(contrastRatio("none","#fff"),null);
 const cells=[{id:"a",kind:"node" as const,box:{x:0,y:0,w:100,h:100},text:{x:10,y:10,w:40,h:20},fontPx:10,foreground:"#fff",background:"#23A2D9"}];
 const audit=auditReadability(cells);
 assert.deepEqual(audit.smallText,["a"]);assert.deepEqual(audit.lowContrast,["a"]);
 assert.equal(auditRenderedGeometry(cells).verified,true);
 const clipped=auditRenderedGeometry([{...cells[0]!,clipped:true}]);
 assert.equal(clipped.verified,false);assert.deepEqual(clipped.canvasClipping,["a"]);
});
test("aggregate overview has a valid standalone SVG and actual readability report",{skip:!chromiumAvailable()},async()=>{
 const source=overviewC4({...fixture,edges:fixture.edges.slice(0,2)}).view!;
 const result=await prepareC4Document({...source,layoutBudget:1,layoutEngine:"native"},true,true);
 assert.equal(result.quality.renderedGeometryVerified,true);
 assert.equal(result.quality.svgAudits.length,1);
 assert.ok(result.quality.svgAudits[0]!.visibleLabels>0);
 assert.deepEqual(result.quality.svgAudits[0]!.outside,[]);
 assert.ok(result.quality.renderedAudits[0]!.readability.measuredLabels>0);
});

test("contrast profile retains palette fills and achieves 4.5:1 on every catalog color",async()=>{
 const {C4PPR_STYLES,textColor,emitC4Drawio}=await import("../src/drawio/c4ppr.js");
 for(const e of Object.values(C4PPR_STYLES.elements))assert.ok(contrastRatio(textColor(e,true),e.fill==="none"?"#ffffff":e.fill)!>=4.5);
 const xml=emitC4Drawio({...fixture,contrastText:true});
 assert.match(xml,/c4ContrastText="1"/);
 assert.match(xml,/fillColor=#23A2D9;strokeColor=[^;]+;fontColor=#000000/);
});

test("native raster scale keeps a wide graph at full scale and checks exported SVG text",{skip:!chromiumAvailable()},async()=>{
 const wide:C4Model={title:"Wide native output",kind:"C2",detail:"compact",contrastText:true,rasterScale:"native",layout:"columns",
 nodes:Array.from({length:5},(_,i)=>({id:"n"+i,kind:"component",name:"Wide service "+i,lane:"Zone "+i})),edges:[]};
 const result=await prepareC4Document(wide,true,true);
 assert.equal(result.quality.renderedGeometryVerified,true);
 assert.ok(result.pages[0]!.render!.viewerScale!>=.99);
 assert.equal(result.quality.svgAudits[0]!.missingNames.length,0);
 assert.deepEqual(result.quality.renderedAudits[0]!.readability.lowContrast,[]);
});

test("literal markup in C4 values renders as text and round-trips without metadata loss",{skip:!chromiumAvailable()},async()=>{
 const {importC4Drawio}=await import("../src/drawio/c4-import.js");
 const literal="A <b>literal</b> & B";
 const m:C4Model={title:"Literal text",kind:"C2",detail:"compact",nodeSizing:"adaptive",
 nodes:[{id:"a",kind:"system",name:literal,lane:"Network & <zone>",num:"A <1>"},{id:"b",kind:"component",name:"B",lane:"Data"}],edges:[{from:"a",to:"b",name:"A & B",ref:"X1"}]};
 const result=await prepareC4Document(m,true,true);
 assert.ok(result.quality.renderedGeometryVerified);
 assert.equal(result.quality.svgAudits[0]!.missingNames.length,0);
 assert.match(result.xml,/c4DisplayName=/);
 const imported=importC4Drawio(result.xml);
 assert.ok(imported.complete,JSON.stringify(imported.warnings));
 assert.equal(imported.document.pages[0]!.nodes[0]!.name,literal);
 assert.equal(imported.document.pages[0]!.nodes[0]!.lane,"Network & <zone>");
 assert.equal(imported.document.pages[0]!.nodes[0]!.num,"A <1>");
 assert.equal(imported.document.pages[0]!.edges[0]!.name,"A & B");
});
