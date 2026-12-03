import assert from "node:assert/strict";
import {test} from "node:test";
import {translateEdgeLabel,repairRenderedLabels} from "../src/drawio/render-repair.js";
import {auditRenderedGeometry,type RenderedCell} from "../src/drawio/render-quality.js";
import {importC4Drawio} from "../src/drawio/c4-import.js";
import {emitC4Drawio} from "../src/drawio/c4ppr.js";
import {diffC4} from "../src/drawio/c4-diff.js";

const model:import("../src/drawio/c4ppr-types.js").C4Model={title:"Repair",kind:"C2",detail:"compact",
 nodes:[{id:"a",kind:"system",name:"A"},{id:"b",kind:"system",name:"B"}],
 edges:[{from:"a",to:"b",name:"Read",sourceId:"source-edge",access:{modes:["R"],evidence:"observed"}}]};
test("offset repair modifies only generated edge geometry and preserves semantic identity",()=>{
 const xml=emitC4Drawio(model),moved=translateEdgeLabel(xml,"edge_1",8,-16);
 assert.ok(moved);assert.notEqual(moved,xml);
 const a=importC4Drawio(xml),b=importC4Drawio(moved);
 assert.ok(a.complete&&b.complete);
 assert.deepEqual(diffC4(a.document.pages[0]!,b.document.pages[0]!).summary.edges,{added:0,removed:0,changed:0,unchanged:1});
 assert.equal(translateEdgeLabel(xml,"a",1,2),undefined);
 assert.equal(translateEdgeLabel(xml,"edge_1",NaN,0),undefined);
 assert.equal(translateEdgeLabel(xml+xml,"edge_1",1,2),undefined);
});
test("repair finds a measured clear label translation without modifying other routes",()=>{
 const cells:RenderedCell[]=[
 {id:"a",kind:"node",box:{x:0,y:0,w:20,h:20},text:{x:2,y:2,w:10,h:10}},
 {id:"b",kind:"node",box:{x:280,y:180,w:20,h:20},text:{x:282,y:182,w:10,h:10}},
 {id:"edge_1",kind:"edge",points:[{x:40,y:100},{x:260,y:100}],text:{x:130,y:90,w:40,h:20}},
 {id:"edge_2",kind:"edge",points:[{x:150,y:40},{x:150,y:160}]}];
 const audit=auditRenderedGeometry(cells);assert.deepEqual(audit.edgeText,["edge_2:edge_1"]);
 const repaired=repairRenderedLabels(emitC4Drawio(model),cells,audit);
 assert.ok(repaired);assert.equal(repaired.moves.length,1);
 const {dx,dy}=repaired.moves[0]!,box=cells[2]!.text!;
 const next=cells.map(c=>c.id==="edge_1"?{...c,text:{...box,x:box.x+dx,y:box.y+dy}}:c);
 assert.equal(auditRenderedGeometry(next).verified,true);
 assert.equal(repairRenderedLabels(emitC4Drawio(model),cells,{...audit,edgeNode:["edge_2:a"]}),undefined);
});

test("measured offset repair clears a real Chromium edge-label collision",async(t)=>{
 const {renderDrawioPng,RenderedGeometryRejected,chromiumAvailable}=await import("../src/drawio/render.js");
 if(!chromiumAvailable()){t.skip("Chromium unavailable");return;}
 const {mkdtemp,rm}=await import("node:fs/promises"),{tmpdir}=await import("node:os"),{join}=await import("node:path");
 const dir=await mkdtemp(join(tmpdir(),"lv24-repair-test-"));
 const nodes=[["a",40,180],["b",560,180],["c",300,30],["d",300,400]].map(([id,x,y])=>
  '<object label="'+id+'" c4Name="'+id+'" id="'+id+'"><mxCell vertex="1" parent="1" style="rounded=0;html=1;whiteSpace=wrap;fillColor=#eeeeee;strokeColor=#000000;fontColor=#000000;"><mxGeometry x="'+x+'" y="'+y+'" width="100" height="60" as="geometry"/></mxCell></object>').join("");
 const edge=(id:string,from:string,to:string,label:string,ports:string)=>'<object label="'+label+'" id="'+id+'"><mxCell edge="1" parent="1" source="'+from+'" target="'+to+'" style="html=1;endArrow=classicThin;strokeColor=#06315C;noEdgeStyle=1;exitPerimeter=0;entryPerimeter=0;fontSize=11;labelBackgroundColor=#ffffff;'+ports+'"><mxGeometry x="0" relative="1" as="geometry"><Array as="points"></Array><mxPoint as="offset" x="0" y="0" /></mxGeometry></mxCell></object>';
 const xml='<mxfile host="lv24-diagram"><diagram id="c4-ppr" name="Synthetic"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>'+nodes+
 edge("edge_1","a","b","Read","exitX=1;exitY=0.5;entryX=0;entryY=0.5;")+
 edge("edge_2","c","d","","exitX=0.5;exitY=1;entryX=0.5;entryY=0;")+'</root></mxGraphModel></diagram></mxfile>';
 const options={expectedGeometry:{nodes:4,edges:2,strict:true},viewportWidth:1000,viewportHeight:800};
 try{
  let rejected:InstanceType<typeof RenderedGeometryRejected>|undefined;
  try{await renderDrawioPng(xml,join(dir,"bad.png"),options);}catch(e){if(e instanceof RenderedGeometryRejected)rejected=e;else throw e;}
  assert.ok(rejected);assert.ok(rejected.audit.edgeText.includes("edge_2:edge_1"));
  const repaired=repairRenderedLabels(xml,rejected.cells,rejected.audit);
  assert.ok(repaired);assert.equal(repaired.moves.length,1);
  const r=await renderDrawioPng(repaired.xml,join(dir,"fixed.png"),{...options,svgOut:join(dir,"fixed.svg")});
  assert.equal(r.geometry?.verified,true);assert.equal(r.geometry?.metrics.crossings,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
