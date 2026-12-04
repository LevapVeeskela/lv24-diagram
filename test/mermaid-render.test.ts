import assert from "node:assert/strict";
import {test} from "node:test";
import {createServer} from "node:http";
import {renderMermaid,pngSize} from "../src/mermaid/render.js";
import {renderDiagramPng} from "../src/http/render.js";
import {chromiumAvailable} from "../src/drawio/render.js";
const opts={skip:!chromiumAvailable()};
test("direct Mermaid renders flowchart, sequence, ER and math in isolated contexts",opts,async()=>{
 const diagrams=[
  "flowchart LR\n A[Alpha] --> B[Beta]",
  "sequenceDiagram\n participant A\n participant B\n A->>B: Request",
  "erDiagram\n CUSTOMER ||--o{ ORDER : places",
  "flowchart TD\n A[\"$$x^2 + y^2$$\"] --> B[Result]"
 ];
 const renders=await Promise.all(diagrams.map(source=>renderMermaid(source,{theme:"default",png:true,fullWidth:true})));
 for(const r of renders){
  assert.match(r.svg,/<svg\b/);assert.ok(r.layoutWidth>0&&r.layoutHeight>0);
  assert.deepEqual(pngSize(r.png!),{width:r.width,height:r.height});
 }
 assert.match(renders[0]!.svg,/Alpha/);assert.match(renders[1]!.svg,/Request/);assert.match(renders[2]!.svg,/CUSTOMER/);
 assert.match(renders[3]!.svg,/katex/);
});
test("SVG-only export and wide HTTP PNG preserve dimensions",opts,async()=>{
 const s=await renderMermaid("flowchart TD\n A[Alpha] --> B[Beta]",{png:false,theme:"dark"});
 assert.equal(s.png,undefined);assert.equal(s.width,s.layoutWidth);
 const wide="flowchart LR\n "+Array.from({length:30},(_,i)=>"N"+i+"[Long component "+i+"]").join(" --> ");
 const r=await renderDiagramPng({mermaid:wide,theme:"default"});
 assert.ok(r.width<=2400&&r.height<=2400);
 assert.equal(Math.max(r.width,r.height),2400);
});
test("renderer blocks outbound diagram resources and removes active SVG references",opts,async()=>{
 let requests=0;const server=createServer((_,res)=>{requests++;res.end("unexpected");});
 await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
 try{
  const port=(server.address() as {port:number}).port,url="http://127.0.0.1:"+port+"/probe";
  const r=await renderMermaid("flowchart LR\n A[\"<img src='"+url+"'>Alpha\"] --> B[Beta]\n click B \""+url+"\"",{png:false});
  assert.equal(requests,0);assert.ok(!r.svg.includes(url));assert.ok(!/<script\b/i.test(r.svg));assert.ok(!/\son\w+=/i.test(r.svg));
 }finally{await new Promise<void>((r,reject)=>server.close(e=>e?reject(e):r()));}
});
test("render failure is recoverable and invalid input rejects",opts,async()=>{
 await assert.rejects(renderMermaid("not a diagram"),/Mermaid render failed/);
 await assert.rejects(renderMermaid(" "),/empty/);
 const r=await renderMermaid("flowchart LR\n A-->B",{png:false});assert.ok(r.svg.includes("<svg"));
});
