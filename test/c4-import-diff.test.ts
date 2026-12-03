import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { importC4Drawio } from "../src/drawio/c4-import.js";
import { diffC4 } from "../src/drawio/c4-diff.js";
import { emitC4Drawio, renderC4Document } from "../src/drawio/c4ppr.js";
import { orderBoundaries } from "../src/drawio/graph-order.js";
import type { C4Model } from "../src/drawio/c4ppr-types.js";

const original:C4Model={title:"Example & audit",kind:"ACL",state:"AS-IS",detail:"compact",
 lanes:["Network","App","External"],laneParents:[{lane:"App",parent:"Network"}],
 nodes:[{id:"a",kind:"person",name:"Operator",lane:"App",num:"EX.1",evidence:"observed",description:"Role & context"},
 {id:"b",kind:"db",name:"Data",lane:"App",summary:"Store",technology:"SQL",lifecycle:"changed"},
 {id:"c",kind:"ext-system",name:"Partner",lane:"External"}],
 edges:[{from:"a",to:"b",ref:"A01",name:"Read",numbers:"1",technology:"SQL",format:"JSON",route:"/data",
 access:{modes:["R","deny"],evidence:"observed",restriction:"No write"},interaction:"conditional"},
 {from:"b",to:"c",ref:"A02",name:"Send"}]};

test("native C4 import preserves known semantic metadata and hierarchy",()=>{
 const parsed=importC4Drawio(emitC4Drawio(original));
 assert.equal(parsed.complete,true,JSON.stringify(parsed.warnings));
 assert.equal(parsed.warnings.length,0);
 const m=parsed.document.pages[0]!;
 assert.equal(m.kind,"ACL");assert.equal(m.state,"AS-IS");
 assert.deepEqual(m.laneParents,original.laneParents);
 assert.equal(m.nodes.find(n=>n.id==="a")?.num,"EX.1");
 assert.equal(m.nodes.find(n=>n.id==="a")?.description,"Role & context");
 assert.equal(m.nodes.find(n=>n.id==="b")?.lifecycle,"changed");
 assert.deepEqual(m.edges[0]?.access,original.edges[0]?.access);
 assert.equal(m.edges[0]?.format,"JSON");
 assert.equal(m.edges[0]?.numbers,"1");
 assert.equal(m.edges[0]?.name,"Read");
 assert.equal(m.edges[0]?.interaction,"conditional");
 assert.equal(diffC4(original,m).summary.nodes.unchanged,3);
 assert.equal(diffC4(original,m).summary.edges.unchanged,2);
});

test("compressed Draw.io pages import without active content rendering",()=>{
 const xml=emitC4Drawio(original);
 const graph=xml.slice(xml.indexOf("<mxGraphModel"),xml.indexOf("</mxGraphModel>")+"</mxGraphModel>".length);
 const data=deflateRawSync(Buffer.from(encodeURIComponent(graph))).toString("base64");
 const compressed='<mxfile><diagram name="Compressed">'+data+'</diagram></mxfile>';
 const parsed=importC4Drawio(compressed);
 assert.ok(parsed.complete,JSON.stringify(parsed.warnings));
 assert.equal(parsed.document.pages[0]?.nodes.length,3);
 assert.equal(parsed.document.pages[0]?.edges[0]?.access?.evidence,"observed");
 const multi=importC4Drawio(renderC4Document({title:"Document",pages:[original,{...original,title:"Target",state:"TO-BE"}]}));
 assert.equal(multi.document.pages.length,2);
 assert.equal(multi.document.pages[1]?.state,"TO-BE");
});

test("legacy metadata is inferred from exact catalog and legend, never from title",()=>{
 const xml=emitC4Drawio(original).replace(/ c4(?:Kind|Lifecycle|Num|ViewKind|State|Detail|Boundary|Decoration)="[^"]*"/g,"");
 const parsed=importC4Drawio(xml);
 assert.equal(parsed.complete,true,JSON.stringify(parsed.warnings));
 assert.ok(parsed.warnings.some(w=>w.severity==="inferred"));
 assert.equal(parsed.document.pages[0]?.nodes.find(n=>n.id==="a")?.num,"EX.1");
 assert.equal(parsed.document.pages[0]?.kind,"ACL");
 assert.equal(parsed.document.pages[0]?.state,"AS-IS");
});

test("unknown shapes and non-C4 elements are explicitly partial, original cells retained",()=>{
 const xml='<mxfile><diagram name="Unrelated AS-IS"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="custom" value="Other" vertex="1" parent="1"/></root></mxGraphModel></diagram></mxfile>';
 const r=importC4Drawio(xml);
 assert.equal(r.complete,false);assert.equal(r.document.pages[0]?.state,"unknown");
 assert.ok(r.warnings.some(w=>w.cell==="custom"&&w.severity==="loss"));
 assert.ok(JSON.stringify(r.inventory).includes("custom"));
});

test("parser rejects entity declarations, malformed XML, duplicate IDs and decompression bombs",()=>{
 assert.throws(()=>importC4Drawio('<!DOCTYPE mxfile [<!ENTITY x SYSTEM "file:///secret">]><mxfile>&x;</mxfile>'),/DOCTYPE/);
 assert.throws(()=>importC4Drawio('<mxfile><diagram></mxfile>'));
 assert.throws(()=>importC4Drawio('<mxGraphModel><root><mxCell id="0"/><mxCell id="0"/></root></mxGraphModel>'),/duplicate/);
 const bomb=deflateRawSync(Buffer.alloc(9*1024*1024,65)).toString("base64");
 assert.throws(()=>importC4Drawio('<mxfile><diagram>'+bomb+'</diagram></mxfile>'));
});

test("semantic diff identifies ACL changes, added and removed entities by stable identity",()=>{
 const after:C4Model={...original,title:"Target",state:"TO-BE",
 nodes:[original.nodes[0]!,{...original.nodes[1]!,name:"New store"},{id:"d",kind:"system",name:"New service",lane:"External"}],
 edges:[{...original.edges[0]!,access:{modes:["R","ask"],evidence:"proposed",restriction:"Approval"}},
 {from:"b",to:"d",ref:"A03",name:"New link"}]};
 const r=diffC4(original,after);
 assert.deepEqual(r.summary.nodes,{added:1,removed:1,changed:1,unchanged:1});
 assert.deepEqual(r.summary.edges,{added:1,removed:1,changed:1,unchanged:0});
 assert.ok(r.edges.find(e=>e.key==="ref:A01")?.fields.includes("access"));
 assert.equal(r.overlay.nodes.find(n=>n.id==="c")?.lifecycle,"removed");
 assert.equal(r.overlay.edges.find(e=>e.ref==="A03")?.lifecycle,"new");
 assert.throws(()=>diffC4(original,{...after,edges:[...after.edges,after.edges[0]!]}),/ambiguous identity/);
 assert.throws(()=>diffC4(original,{...after,kind:"C2"}),/same view kind/);
 assert.match(emitC4Drawio(r.overlay),/c4Lifecycle="removed"/);
});

test("boundary ordering clusters connected groups deterministically without mutation",()=>{
 const m:C4Model={title:"Graph",kind:"C2",nodes:["A","B","C","D"].map(x=>({id:x,kind:"system",name:x,lane:x})),edges:[{from:"A",to:"D"},{from:"A",to:"D"}]};
 const order=["A","B","C","D"];
 const out=orderBoundaries(order,2,m);
 assert.notDeepEqual(out,order);assert.deepEqual([...out].sort(),order);
 assert.deepEqual(orderBoundaries(order,2,m),out);assert.deepEqual(order,["A","B","C","D"]);
 const a=out.indexOf("A"),d=out.indexOf("D");
 assert.equal(Math.abs(a%2-d%2)+Math.abs(Math.floor(a/2)-Math.floor(d/2)),1);
});
