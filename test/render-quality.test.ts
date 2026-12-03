import assert from "node:assert/strict";
import { test } from "node:test";
import { auditRenderedGeometry, type RenderedCell } from "../src/drawio/render-quality.js";

const node=(id:string,x:number,y:number):RenderedCell=>({id,kind:"node",box:{x,y,w:100,h:80},text:{x:x+20,y:y+25,w:60,h:30}});
const edge=(id:string,points:{x:number;y:number}[],text?:{x:number;y:number;w:number;h:number}):RenderedCell=>({id,kind:"edge",points,...(text?{text,labelExpected:true}:{})});

test("audit catches crossings through boxes and text, and label overlap",()=>{
  const r=auditRenderedGeometry([node("middle",100,100),edge("e1",[{x:0,y:140},{x:300,y:140}],{x:120,y:120,w:60,h:30}),edge("e2",[{x:0,y:150},{x:300,y:150}],{x:130,y:125,w:60,h:30})]);
  assert.equal(r.verified,false);
  assert.ok(r.edgeNode.length>0);assert.ok(r.edgeText.length>0);
  assert.ok(r.labelNode.length>0);assert.ok(r.labelLabel.length>0);
});
test("audit catches shared route segments and missing expected label",()=>{
  const r=auditRenderedGeometry([node("a",500,500),edge("e1",[{x:0,y:0},{x:300,y:0}]),{...edge("e2",[{x:100,y:0},{x:200,y:0}]),labelExpected:true}]);
  assert.deepEqual(r.sharedSegments,["e1:e2"]);assert.ok(r.missingGeometry.includes("e2:label"));assert.equal(r.verified,false);
});
test("audit accepts distinct routes outside node and text boxes",()=>{
  const r=auditRenderedGeometry([node("a",0,0),node("b",300,0),edge("e",[{x:100,y:40},{x:300,y:40}],{x:150,y:20,w:100,h:15})]);
  assert.equal(r.verified,true);
});
