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
 assert.equal(new Set(m.nodes.map(n=>n.lane)).size,2);
 assert.deepEqual(m.edges.map(e=>e.sourceId),["edgeA","edgeB"]);
 assert.ok(m.edges.every(e=>!e.access));
 assert.deepEqual(r.sourceCoverage[0]!.boundaryProxyIds,["zoneA","zoneB"]);
 assert.ok(r.warnings.some(w=>w.message.includes("boundary metadata")));
 assert.ok(r.warnings.some(w=>w.cell==="annotation"&&w.severity==="loss"));
 const native=importC4Drawio(emitC4Drawio(m));
 assert.ok(native.complete,JSON.stringify(native.warnings));
 assert.deepEqual(native.document.pages[0]!.edges.map(e=>e.sourceId),["edgeA","edgeB"]);
 assert.equal(diffC4(m,native.document.pages[0]!).summary.edges.changed,0);
});
test("footer boundaries and explicit circular markers pass strict PNG/SVG audit",{skip:!chromiumAvailable()},async()=>{
 const m=importC4Drawio(source,true).document.pages[0]!;
 const result=await prepareC4Document({...m,detail:"compact",nodeSizing:"adaptive",contrastText:true,layoutEngine:"hybrid"},true,true);
 assert.equal(result.quality.renderedGeometryVerified,true);
 assert.equal(result.quality.svgAudits[0]!.missingNames.length,0);
 assert.match(result.xml,/verticalAlign=bottom;align=left/);
 assert.match(result.xml,/ellipse;perimeter=ellipsePerimeter/);
});
