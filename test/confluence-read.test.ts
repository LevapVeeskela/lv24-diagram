import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { ConfluenceReader } from "../src/confluence/read.js";
import { importC4Drawio } from "../src/drawio/c4-import.js";

async function mock(handler:(req:IncomingMessage,res:ServerResponse)=>void,run:(base:string)=>Promise<void>){
 const server=createServer(handler);
 await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 try{const a=server.address();assert.ok(a&&typeof a!=="string");await run("http://127.0.0.1:"+a.port+"/wiki");}
 finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
}
const xml='<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>';
function json(res:ServerResponse,value:unknown){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(value));}
const attachment=(download:string)=>({id:"42",title:"arch.drawio",_links:{download}});
test("Confluence read uses GET and explicit auth, supports context-relative exact attachment",async()=>{
 const requests:string[]=[];
 await mock((req,res)=>{
   requests.push(req.url!);assert.equal(req.method,"GET");assert.equal(req.headers.authorization,"Bearer test-secret");
   if(req.url!.startsWith("/wiki/rest/api/content/123/child/attachment"))json(res,{results:[attachment("/download/attachments/123/arch.drawio")]});
   else if(req.url!.startsWith("/wiki/rest/api/content/123?"))json(res,{id:"123",type:"page",title:"Architecture",body:{storage:{value:"<p>Body</p>"}},version:{number:2}});
   else if(req.url==="/wiki/download/attachments/123/arch.drawio"){res.writeHead(200,{"content-type":"application/xml"});res.end(xml);}
   else {res.writeHead(404);res.end();}
 },async(baseUrl)=>{
   const c=new ConfluenceReader({baseUrl,pageId:"123",token:"test-secret"});
   assert.equal((await c.page()).title,"Architecture");
   const r=await c.diagram("arch.drawio");
   assert.equal(r.bytes.toString(),xml);assert.match(r.sha256,/^[a-f0-9]{64}$/);
   assert.equal(importC4Drawio(r.bytes.toString()).document.pages.length,1);
 });
 assert.equal(requests.length,3);
});
test("Confluence reader rejects off-origin paths, duplicate matches, redirect and SSO HTML",async()=>{
 let mode="external",downloads=0;
 await mock((req,res)=>{
   if(req.url!.includes("/child/attachment")){
     const link=mode==="external"?"https://other.invalid/download/attachments/123/arch.drawio":
       mode==="other-page"?"/wiki/download/attachments/999/arch.drawio":"/wiki/download/attachments/123/arch.drawio";
     json(res,{results:mode==="duplicate"?[attachment(link),{...attachment(link),id:"43"}]:[attachment(link)]});return;
   }
   downloads++;
   if(mode==="redirect"){res.writeHead(302,{location:"https://other.invalid/secret"});res.end();}
   else {res.writeHead(200,{"content-type":"text/html"});res.end("<html>SSO</html>");}
 },async(baseUrl)=>{
   const c=new ConfluenceReader({baseUrl,pageId:"123",token:"test-secret"});
   await assert.rejects(c.diagram("arch.drawio"),/path rejected/);
   mode="other-page";await assert.rejects(c.diagram("arch.drawio"),/path rejected/);
   mode="duplicate";await assert.rejects(c.diagram("arch.drawio"),/ambiguous/);
   assert.equal(downloads,0);
   mode="redirect";await assert.rejects(c.diagram("arch.drawio"),/HTTP 302/);
   mode="html";await assert.rejects(c.diagram("arch.drawio"),/HTML response/);
   assert.equal(downloads,2);
 });
});
test("Confluence read caps response sizes and rejects non-TLS credentials",async()=>{
 assert.throws(()=>new ConfluenceReader({baseUrl:"http://example.com",pageId:"123",token:"secret"}),/HTTPS/);
 assert.throws(()=>new ConfluenceReader({baseUrl:"https://example.com",pageId:"../x",token:"secret"}),/numeric/);
 await mock((req,res)=>{res.writeHead(200,{"content-type":"application/json","content-length":9*1024*1024});res.end();},async(baseUrl)=>{
   const c=new ConfluenceReader({baseUrl,pageId:"123",token:"test-secret"});
   await assert.rejects(c.page(),/8 MiB/);
 });
});
