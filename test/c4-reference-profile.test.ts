import assert from "node:assert/strict";
import { test } from "node:test";
import { importC4Drawio } from "../src/drawio/c4-import.js";
import { diffC4 } from "../src/drawio/c4-diff.js";
import { prepareC4Document } from "../src/drawio/c4-export.js";
import { emitC4Drawio } from "../src/drawio/c4ppr.js";
import { chromiumAvailable } from "../src/drawio/render.js";

const source='<mxfile><diagram name="Synthetic DD"><mxGraphModel><root>'+
'<mxCell id="rootA"/><mxCell id="layerA" parent="rootA"/>'+
'<object id="zoneA" c4Name="VM" c4Instances="1"><mxCell vertex="1" parent="layerA" style="rounded=1;container=1;dashed=1;fillColor=none;strokeColor=#06315C"/></object>'+
'<object id="zoneB" c4Name="VM" c4Instances="2"><mxCell vertex="1" parent="layerA" style="rounded=1;container=1;dashed=1;fillColor=none;strokeColor=#06315C"/></object>'+
'<object id="marker" c4Name="Link"><mxCell vertex="1" parent="zoneB" style="ellipse;fillColor=#23A2D9;strokeColor=#0E7DAD"/></object>'+
'<object id="broker" c4Name="Broker"><mxCell vertex="1" parent="zoneA" style="shape=cylinder3;direction=south;fillColor=#ADB8C7;strokeColor=#06315C"/></object>'+
'<object id="edgeA" c4Name="Request" c4Technology="HTTP"><mxCell edge="1" parent="layerA" source="zoneA" target="marker" style="endArrow=classicThin;strokeColor=#06315C"/></object>'+
'<mxCell id="edgeB" edge="1" parent="layerA" source="zoneB" target="broker" style="endArrow=classicThin;strokeColor=#06315C"/>'+
'<object id="annotation" c4Name="Review"><mxCell vertex="1" parent="layerA" style="shape=image"/></object>'+
'</root></mxGraphModel></diagram></mxfile>';

test("reference profile recognizes anonymous root/layer IDs, repeated boundaries and source edges without inventing access",()=>{
 const r=importC4Drawio(source,true),m=r.document.pages[0]!;
 assert.equal(r.complete,false);
 assert.equal(m.kind,"DD");
 assert.equal(m.state,"unknown");
 assert.equal(m.boundaryStyle,"footer");
 assert.equal(m.nodes.find(n=>n.id==="marker")?.kind,"reference-marker");
 assert.equal(m.nodes.find(n=>n.id==="marker")?.lifecycle,"unknown");
 assert.equal(m.nodes.find(n=>n.id==="broker")?.kind,"ext-broker");
 assert.equal(m.nodes.filter(n=>n.kind==="boundary-endpoint").length,2);
 assert.equal(new Set(m.nodes.flatMap(n=>n.lane?[n.lane]:[])).size,2);
 assert.deepEqual(m.edges.map(e=>e.sourceId),["edgeA","edgeB"]);
 assert.ok(m.edges.every(e=>!e.access));
 assert.deepEqual(r.sourceCoverage[0]!.boundaryProxyIds,["zoneA","zoneB"]);
 assert.equal(m.directBoundaryEndpoints,true);
 assert.equal(m.boundaryMetadata?.find(b=>b.sourceId==="zoneB")?.instances,"2");
 assert.ok(!r.warnings.some(w=>w.message.includes("boundary metadata retained")));
 assert.match(emitC4Drawio(m),/c4EndpointDescriptor=/);
 assert.doesNotMatch(emitC4Drawio(m),/c4Kind="boundary-endpoint"/);
 assert.ok(r.warnings.some(w=>w.cell==="annotation"&&w.severity==="loss"));
 assert.equal(m.nodes.find(n=>n.id==="annotation")?.kind,"annotation");
 const native=importC4Drawio(emitC4Drawio(m));
 assert.ok(native.complete,JSON.stringify(native.warnings));
 assert.deepEqual(native.document.pages[0]!.edges.map(e=>e.sourceId),["edgeA","edgeB"]);
 assert.equal(diffC4(m,native.document.pages[0]!).summary.edges.changed,0);
 assert.equal(diffC4(m,native.document.pages[0]!).summary.boundaries.changed,0);
 const order=(items:typeof m.boundaryMetadata)=>[...(items??[])].sort((a,b)=>a.lane.localeCompare(b.lane));
 assert.deepEqual(order(native.document.pages[0]!.boundaryMetadata),order(m.boundaryMetadata));
});
test("footer boundaries and explicit circular markers pass strict PNG/SVG audit",{skip:!chromiumAvailable()},async()=>{
 const m=importC4Drawio(source,true).document.pages[0]!;
 const result=await prepareC4Document({...m,detail:"compact",nodeSizing:"adaptive",contrastText:true,layoutEngine:"hybrid"},true,true);
 assert.equal(result.quality.renderedGeometryVerified,true);
 assert.equal(result.quality.svgAudits[0]!.missingNames.length,0);
 assert.match(result.xml,/verticalAlign=bottom;align=left/);
 assert.match(result.xml,/ellipse;perimeter=ellipsePerimeter/);
 assert.equal(result.quality.renderedAudits[0]!.nodes,3);
 assert.deepEqual(result.quality.renderedAudits[0]!.boundaryEndpointErrors,[]);
 assert.match(result.xml,/source="lane_0"/);
 assert.match(result.xml,/source="lane_1"/);
});

test("direct nested boundary edges retain endpoint identity, metadata and permissions through split and render",{skip:!chromiumAvailable()},async()=>{
 const {splitC4}=await import("../src/drawio/c4-split.js");
 const {filterC4}=await import("../src/drawio/c4-views.js");
 const m:import("../src/drawio/c4ppr-types.js").C4Model={title:"Nested deployment",kind:"DD",detail:"full",boundaryStyle:"footer",directBoundaryEndpoints:true,relationshipLayers:true,nodeSizing:"adaptive",contrastText:true,layoutEngine:"hybrid",layoutBudget:4,
 nodes:[{id:"outer",kind:"boundary-endpoint",name:"Region",lane:"Region",lifecycle:"unknown"},
 {id:"inner",kind:"boundary-endpoint",name:"VM",lane:"VM",lifecycle:"unknown"},{id:"app",kind:"component",name:"Worker",lane:"VM"}],
 laneParents:[{lane:"VM",parent:"Region"}],boundaryMetadata:[{lane:"Region",name:"Region",sourceId:"outer",instances:"1"},{lane:"VM",name:"VM",sourceId:"inner",instances:"2",specifications:"CPU & RAM"}],
 edges:[{from:"outer",to:"inner",sourceId:"e1",access:{modes:["R"],evidence:"observed"}},{from:"inner",to:"app",sourceId:"e2",access:{modes:["deny"],evidence:"proposed"}}]};
 const p=await prepareC4Document(m,true,true);
 assert.equal(p.quality.renderedAudits[0]!.nodes,1);
 assert.deepEqual(p.quality.renderedAudits[0]!.boundaryEndpointErrors,[]);
 assert.equal(p.quality.layerAudits[0]!.togglesVerified,true);
 const round=importC4Drawio(p.xml);
 assert.ok(round.complete,JSON.stringify(round.warnings));
 assert.equal(diffC4(m,round.document.pages[0]!).summary.edges.changed,0);
 assert.equal(diffC4(m,round.document.pages[0]!).summary.boundaries.changed,0);
 const split=splitC4(m,{maxNodes:2,maxEdges:1});
 assert.equal(split.coverage.edges,2);
 for(const page of split.documents.flatMap(d=>d.pages))assert.equal(page.boundaryMetadata?.length,2);
 assert.equal(filterC4(m,"acl").view?.boundaryMetadata?.length,2);
});

test("literal multiline metadata is not normalized by XML attribute parsing",()=>{
 const m:import("../src/drawio/c4ppr-types.js").C4Model={title:"Multiline",kind:"C2",detail:"compact",
 nodes:[{id:"a",kind:"component",name:"Line one\nLine two",description:"A\r\nB\tC"},{id:"b",kind:"system",name:"Destination"}],
 edges:[{from:"a",to:"b",name:"Read\nmetadata",ref:"R1",access:{modes:["R"],evidence:"observed",restriction:"Only\napproved\tdata"}}]};
 const xml=emitC4Drawio(m),r=importC4Drawio(xml);
 assert.ok(r.complete,JSON.stringify(r.warnings));
 const d=diffC4(m,r.document.pages[0]!);
 assert.equal(d.summary.nodes.changed,0);
 assert.equal(d.summary.edges.changed,0);
 assert.match(xml,/&#10;/);
});

test("unresolved source lines retain explicit terminals and coordinates without creating ACL",()=>{
 const xml='<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>'+
 '<object id="a" c4Name="A" c4Kind="system"><mxCell vertex="1" parent="1"/></object>'+
 '<object id="b" c4Name="B" c4Kind="system"><mxCell vertex="1" parent="1"/></object>'+
 '<mxCell id="free" edge="1" parent="1" source="a" style="endArrow=classicThin"><mxGeometry relative="1"><mxPoint x="100" y="200" as="targetPoint"/></mxGeometry></mxCell>'+
 '<mxCell id="plain" edge="1" parent="1" source="a" target="b" style="edgeStyle=orthogonalEdgeStyle"/>'+
 '<mxCell id="direct" edge="1" parent="1" source="a" target="b" style="endArrow=classicThin"/>'+
 '<mxCell edge="1" parent="1" source="b" target="a" style="endArrow=classicThin"/>'+
 '</root></mxGraphModel>';
 const r=importC4Drawio(xml,true);
 assert.equal(r.complete,false);
 assert.equal(r.document.pages[0]!.edges.length,1);
 assert.equal(r.sourceCoverage[0]!.edges,4);
 assert.equal(r.unresolvedRelationships.length,3);
 const free=r.unresolvedRelationships.find(x=>x.sourceId==="free")!;
 assert.equal(free.reason,"missing-terminal");assert.deepEqual(free.targetPoint,{x:100,y:200});
 assert.equal(free.sourceCell,"a");assert.equal(free.targetCell,undefined);
 assert.equal(r.unresolvedRelationships.find(x=>x.sourceId==="plain")!.reason,"unclassified-connection");
 assert.equal(r.unresolvedRelationships.filter(x=>x.reason==="missing-id").length,1);
 assert.ok(r.document.pages[0]!.edges.every(e=>!e.access));
});
