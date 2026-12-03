import assert from "node:assert/strict";
import {test} from "node:test";
import {repairRenderedRoute,replaceWaypoints} from "../src/drawio/render-route-repair.js";
import {auditRenderedGeometry,type RenderedCell} from "../src/drawio/render-quality.js";
import {chromiumAvailable,renderDrawioPng,RenderedGeometryRejected} from "../src/drawio/render.js";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";

const nodes=[["a",40,100],["b",500,300]].map(([id,x,y])=>
 '<object label="'+id+'" c4Name="'+id+'" id="'+id+'"><mxCell vertex="1" parent="1" style="rounded=0;html=1;whiteSpace=wrap;fillColor=#eeeeee;strokeColor=#000000;fontColor=#000000;"><mxGeometry x="'+x+'" y="'+y+'" width="100" height="60" as="geometry"/></mxCell></object>').join("");
const xml='<mxfile host="lv24-diagram"><diagram id="c4-ppr" name="Synthetic"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>'+nodes+
 '<mxCell id="note" value="Legend text" vertex="1" parent="1" style="text;html=1;fontSize=12;"><mxGeometry x="260" y="210" width="80" height="30" as="geometry"/></mxCell>'+
 '<object label="" c4SourceId="source-1" id="edge_1"><mxCell edge="1" parent="1" source="a" target="b" style="html=1;endArrow=classicThin;strokeColor=#06315C;edgeStyle=segmentEdgeStyle;noEdgeStyle=1;exitPerimeter=0;entryPerimeter=0;exitX=1;exitY=0.5;entryX=0;entryY=0.5;"><mxGeometry x="0" relative="1" as="geometry"><Array as="points"><mxPoint x="300" y="130" /><mxPoint x="300" y="330" /></Array><mxPoint as="offset" x="0" y="0" /></mxGeometry></mxCell></object></root></mxGraphModel></diagram></mxfile>';
test("measured detour changes only waypoints and accounts for view translation",()=>{
 const cells:RenderedCell[]=[
 {id:"a",kind:"node",box:{x:40,y:100,w:100,h:60},text:{x:80,y:120,w:20,h:20}},
 {id:"b",kind:"node",box:{x:500,y:300,w:100,h:60},text:{x:540,y:320,w:20,h:20}},
 {id:"note",kind:"caption",text:{x:260,y:210,w:80,h:30}},
 {id:"edge_1",kind:"edge",points:[{x:140,y:130},{x:300,y:130},{x:300,y:330},{x:500,y:330}]}];
 const audit=auditRenderedGeometry(cells);assert.deepEqual(audit.edgeText,["edge_1:note"]);
 const r=repairRenderedRoute(xml,cells,audit,{x:0,y:0});assert.ok(r);
 assert.equal(r.xml.replace(/<Array as="points">.*?<\/Array>/,""),xml.replace(/<Array as="points">.*?<\/Array>/,""));
 const translated=replaceWaypoints(xml,"edge_1",[{x:1,y:2},{x:31,y:42},{x:90,y:80}],{x:1,y:2});
 assert.ok(translated?.includes('<mxPoint x="30" y="40" />'));
 assert.equal(repairRenderedRoute(xml,cells,{...audit,edgeNode:["bad"]},{x:0,y:0}),undefined);
});
test("measured route detour clears an actual caption conflict in Chromium",{skip:!chromiumAvailable()},async()=>{
 const dir=await mkdtemp(join(tmpdir(),"lv24-route-repair-"));
 const options={viewportWidth:1000,viewportHeight:800,expectedGeometry:{nodes:2,edges:1,strict:true}};
 try{
  let error:RenderedGeometryRejected|undefined;
  try{await renderDrawioPng(xml,join(dir,"before.png"),options);}catch(e){if(e instanceof RenderedGeometryRejected)error=e;else throw e;}
  assert.ok(error?.translation);assert.ok(error.audit.edgeText.includes("edge_1:note"));
  const repair=repairRenderedRoute(xml,error.cells,error.audit,error.translation);assert.ok(repair);
  const r=await renderDrawioPng(repair.xml,join(dir,"after.png"),{...options,svgOut:join(dir,"after.svg")});
  assert.equal(r.geometry?.verified,true);
 }finally{await rm(dir,{recursive:true,force:true});}
});
