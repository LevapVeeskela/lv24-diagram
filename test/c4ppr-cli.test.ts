import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import type { DiagramConfig } from "../src/config.js";
import type { C4Model } from "../src/drawio/c4ppr-types.js";
import { readManifest } from "../src/docs/repository.js";
import { buildServer, createRuntime } from "../src/mcp/server.js";

const MODEL: C4Model = {
  title: "Payment processing",
  kind: "C2",
  nodes: [
    { id: "clerk", kind: "person", name: "Clerk" },
    { id: "core", kind: "system", name: "Core", description: "Processing core" },
    { id: "db", kind: "db", name: "Payment DB" },
  ],
  edges: [{ from: "clerk", to: "core", name: "submits payment", route: "HTTPS" }],
};

interface CliRun {
  code: number;
  stdout: string;
  stderr: string;
}

function runCli(args: string[]): Promise<CliRun> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [join(process.cwd(), "dist", "src", "cli.js"), ...args]);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", rejectRun);
    child.on("close", (code) => resolveRun({ code: code ?? -1, stdout, stderr }));
  });
}

async function withTempDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "lv24-diagram-c4-"));
  try {
    return await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type ToolResult = { content?: Array<{ type: string; text?: string }>; isError?: boolean };

function firstText(result: ToolResult): string {
  const block = result.content?.[0];
  assert.equal(block?.type, "text");
  return block?.text ?? "";
}

function testRuntime(docsDir: string): ReturnType<typeof createRuntime> {
  const config: DiagramConfig = {
    docs: { dir: docsDir, theme: "default", backgroundColor: "#ffffff" },
    drawio: { url: "http://127.0.0.1:3214/mcp", editorUrl: "http://127.0.0.1:3214/" },
    arch: { maxFiles: 10 },
    brain: { enabled: false },
  };
  return createRuntime(config, docsDir);
}

test("cli c4 renders a minimal C4 model to a .drawio file", async () => {
  await withTempDir(async (dir) => {
    const modelPath = join(dir, "model.json");
    const outPath = join(dir, "payment.drawio");
    await writeFile(modelPath, JSON.stringify(MODEL), "utf8");

    const run = await runCli(["c4", "--in", modelPath, "--out", outPath]);

    assert.equal(run.code, 0, run.stderr);
    const xml = await readFile(outPath, "utf8");
    assert.match(xml, /<mxfile/);
    assert.match(xml, /%c4Name%/);
    const report = JSON.parse(run.stdout) as { path: string; nodes: number; edges: number };
    assert.equal(report.path, outPath);
    assert.equal(report.nodes, 3);
    assert.equal(report.edges, 1);
  });
});

test("cli c4 exits 2 with a clear message for missing, broken or invalid input", async () => {
  await withTempDir(async (dir) => {
    const outPath = join(dir, "out.drawio");

    const missing = await runCli(["c4", "--in", join(dir, "nope.json"), "--out", outPath]);
    assert.equal(missing.code, 2);
    assert.match(missing.stderr, /Model file not found/);

    const broken = join(dir, "broken.json");
    await writeFile(broken, "{not json", "utf8");
    const invalidJson = await runCli(["c4", "--in", broken, "--out", outPath]);
    assert.equal(invalidJson.code, 2);
    assert.match(invalidJson.stderr, /not valid JSON/);

    const invalid = join(dir, "invalid.json");
    await writeFile(invalid, JSON.stringify({ title: "x", kind: "C4", nodes: [], edges: [] }), "utf8");
    const invalidModel = await runCli(["c4", "--in", invalid, "--out", outPath]);
    assert.equal(invalidModel.code, 2);
    assert.match(invalidModel.stderr, /not a valid C4 model/);
    assert.match(invalidModel.stderr, /kind/);
    assert.equal(existsSync(outPath), false, "no file is written on failure");
  });
});

test("diagram_c4_drawio is registered and stores the .drawio under docs.dir", async () => {
  await withTempDir(async (dir) => {
    const server = buildServer(testRuntime(dir));
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(clientTransport), client.connect(serverTransport)]);
    try {
      const listed = await client.listTools();
      assert.ok(
        listed.tools.some((tool) => tool.name === "diagram_c4_drawio"),
        "diagram_c4_drawio is registered",
      );

      const call = await client.callTool({
        name: "diagram_c4_drawio",
        arguments: { model: MODEL },
      });
      assert.ok(!call.isError, JSON.stringify(call.content));
      const saved = JSON.parse(firstText(call as ToolResult)) as {
        path: string;
        index: string;
        slug: string;
        nodes: number;
        edges: number;
      };
      assert.match(saved.path, /01-payment-processing\.drawio$/);
      assert.equal(saved.index, "01");
      assert.equal(saved.slug, "payment-processing");
      assert.equal(saved.nodes, 3);
      assert.equal(saved.edges, 1);
      const xml = await readFile(saved.path, "utf8");
      assert.match(xml, /<mxfile/);
      assert.match(xml, /%c4Name%/);

      const manifest = await readManifest(dir);
      const entry = manifest.diagrams["payment-processing"];
      assert.ok(entry, "manifest records the .drawio entry");
      assert.equal(entry?.format, "drawio");
      assert.equal(entry?.index, "01");
      assert.equal(entry?.title, "Payment processing");
      assert.ok(entry?.hash, "manifest entry carries a content hash");
      const readme = await readFile(join(dir, "README.md"), "utf8");
      assert.match(readme, /\| 01 \| Payment processing \| \[\.drawio\]\(01-payment-processing\.drawio\) \|/);

      const repeat = await client.callTool({
        name: "diagram_c4_drawio",
        arguments: { model: MODEL },
      });
      const repeated = JSON.parse(firstText(repeat as ToolResult)) as { path: string };
      assert.equal(repeated.path, saved.path, "same title reuses the same NN-slug.drawio file");

      const manifestAfter = await readManifest(dir);
      assert.equal(
        Object.keys(manifestAfter.diagrams).length,
        1,
        "repeat save updates the manifest entry instead of duplicating",
      );
      assert.equal(manifestAfter.diagrams["payment-processing"]?.index, "01");
      const readmeAfter = await readFile(join(dir, "README.md"), "utf8");
      assert.equal((readmeAfter.match(/\| 01 \|/g) ?? []).length, 1, "README row is replaced, not duplicated");
    } finally {
      await Promise.all([server.close(), client.close()]);
    }
  });
});

test("diagram_c4_drawio rejects an invalid model without writing a file", async () => {
  await withTempDir(async (dir) => {
    const docsDir = join(dir, "docs");
    const server = buildServer(testRuntime(docsDir));
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(clientTransport), client.connect(serverTransport)]);
    try {
      const call = await client.callTool({
        name: "diagram_c4_drawio",
        arguments: { model: { title: "Broken", kind: "C2", nodes: [{ id: "a" }], edges: [] } },
      });
      assert.equal((call as ToolResult).isError, true);
      assert.deepEqual(await readdir(docsDir).catch(() => []), []);
    } finally {
      await Promise.all([server.close(), client.close()]);
    }
  });
});

test("CLI and MCP accept multi-view C2/DD/ACL documents", async () => {
  await withTempDir(async (dir) => {
    const model = {title:"Three views",pages:[
      MODEL,
      {...MODEL,title:"Deployment",kind:"DD" as const},
      {...MODEL,title:"Permissions",kind:"ACL" as const,state:"TO-BE" as const,
        edges:[{from:"clerk",to:"core",access:{modes:["R" as const,"deny" as const],evidence:"proposed" as const}}]}
    ]};
    const input=join(dir,"multi.json"), output=join(dir,"multi.drawio");
    await writeFile(input,JSON.stringify(model),"utf8");
    const run=await runCli(["c4","--in",input,"--out",output]);
    assert.equal(run.code,0,run.stderr);
    const xml=await readFile(output,"utf8");
    assert.equal([...xml.matchAll(/<diagram id="c4-ppr-\d+"/g)].length,3);
    assert.match(xml,/c4Access="R \/ deny"/);
    assert.equal(JSON.parse(run.stdout).pages,3);
    const server=buildServer(testRuntime(dir));
    const [ct,st]=InMemoryTransport.createLinkedPair();
    const client=new Client({name:"multi-test",version:"0.0.0"});
    await Promise.all([server.connect(ct),client.connect(st)]);
    try {
      const result=await client.callTool({name:"diagram_c4_drawio",arguments:{model}});
      assert.ok(!result.isError,JSON.stringify(result.content));
      const saved=JSON.parse(firstText(result as ToolResult)) as {path:string;pages:number};
      assert.equal(saved.pages,3);
      assert.equal((await readFile(saved.path,"utf8")).trim(),xml.trim());
    } finally { await Promise.all([server.close(),client.close()]); }
  });
});

test("CLI exports a matrix from the same model and rejects colliding output paths",async()=>{
 await withTempDir(async dir=>{
   const input=join(dir,"model.json"),output=join(dir,"architecture.drawio"),matrix=join(dir,"relationships.csv");
   await writeFile(input,JSON.stringify(MODEL),"utf8");
   const run=await runCli(["c4","--in",input,"--out",output,"--matrix",matrix]);
   assert.equal(run.code,0,run.stderr);
   assert.equal(JSON.parse(run.stdout).matrix,matrix);
   const csv=await readFile(matrix,"utf8");
   assert.match(csv,/submits payment/);
   const collision=await runCli(["c4","--in",input,"--out",output,"--matrix",output]);
   assert.equal(collision.code,2);
   assert.match(await readFile(output,"utf8"),/<mxfile/);
 });
});
test("MCP optionally returns a relationship matrix with unknown access preserved",async()=>{
 await withTempDir(async dir=>{
   const server=buildServer(testRuntime(dir));
   const [ct,st]=InMemoryTransport.createLinkedPair();
   const client=new Client({name:"matrix-test",version:"1.0.0"});
   await Promise.all([server.connect(st),client.connect(ct)]);
   try{
     const result=await client.callTool({name:"diagram_c4_drawio",arguments:{model:MODEL,includeMatrix:true}});
     assert.ok(!result.isError,JSON.stringify(result.content));
     const report=JSON.parse(firstText(result as ToolResult));
     assert.equal(report.relationships.length,1);
     assert.equal(report.relationships[0].access,"unknown");
   }finally{await Promise.all([server.close(),client.close()]);}
 });
});

test("CLI import and diff round trip, and partial import never silently writes a model",async()=>{
 await withTempDir(async dir=>{
   const input=join(dir,"source.json"),xml=join(dir,"source.drawio"),report=join(dir,"import.json"),model=join(dir,"imported.json");
   await writeFile(input,JSON.stringify(MODEL),"utf8");
   assert.equal((await runCli(["c4","--in",input,"--out",xml])).code,0);
   const original=await readFile(xml,"utf8");
   const run=await runCli(["c4-import","--in",xml,"--out",report,"--model",model]);
   assert.equal(run.code,0,run.stderr);
   assert.equal(JSON.parse(await readFile(report,"utf8")).complete,true);
   assert.equal(await readFile(xml,"utf8"),original);
   const diffPath=join(dir,"diff.json");
   const diff=await runCli(["c4-diff","--before",input,"--after",model,"--out",diffPath]);
   assert.equal(diff.code,0,diff.stderr);
   assert.equal(JSON.parse(await readFile(diffPath,"utf8")).summary.edges.changed,0);
   const partial=join(dir,"partial.drawio"),partialModel=join(dir,"partial.json");
   await writeFile(partial,'<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="x" vertex="1" parent="1" value="unknown"/></root></mxGraphModel>',"utf8");
   const rejected=await runCli(["c4-import","--in",partial,"--out",report,"--model",partialModel]);
   assert.equal(rejected.code,2);
   assert.equal(existsSync(partialModel),false);
   assert.equal(JSON.parse(await readFile(report,"utf8")).complete,false);
 });
});

test("MCP import and semantic diff expose evidence and perform no file writes",async()=>{
 await withTempDir(async dir=>{
   const server=buildServer(testRuntime(dir));
   const [ct,st]=InMemoryTransport.createLinkedPair();
   const client=new Client({name:"import-test",version:"1.0.0"});
   await Promise.all([server.connect(st),client.connect(ct)]);
   try{
     const {emitC4Drawio}=await import("../src/drawio/c4ppr.js");
     const xml=emitC4Drawio(MODEL);
     const imported=await client.callTool({name:"diagram_c4_import",arguments:{xml}});
     assert.ok(!imported.isError,JSON.stringify(imported.content));
     const r=JSON.parse(firstText(imported as ToolResult));
     assert.equal(r.complete,true);assert.equal(r.inventory,undefined);
     const compared=await client.callTool({name:"diagram_c4_diff",arguments:{before:MODEL,after:r.document.pages[0]}});
     assert.ok(!compared.isError,JSON.stringify(compared.content));
     assert.equal(JSON.parse(firstText(compared as ToolResult)).summary.nodes.changed,0);
     assert.deepEqual(await readdir(dir),[]);
   }finally{await Promise.all([server.close(),client.close()]);}
 });
});

test("CLI SVG export is standalone and split/visual-diff enforce their contracts",async()=>{
 await withTempDir(async dir=>{
   const input=join(dir,"input.json"),xml=join(dir,"out.drawio"),report=join(dir,"split.json"),splitModel=join(dir,"split-model.json");
   await writeFile(input,JSON.stringify(MODEL),"utf8");
   const split=await runCli(["c4-split","--in",input,"--out",report,"--model",splitModel,"--max-nodes","2","--max-edges","1"]);
   assert.equal(split.code,0,split.stderr);
   assert.equal(JSON.parse(await readFile(report,"utf8")).coverage.edges,1);
   assert.equal(JSON.parse(await readFile(splitModel,"utf8")).pages.length,2);
   const {chromiumAvailable}=await import("../src/drawio/render.js");
   if(chromiumAvailable()){
     const svg=join(dir,"out.svg");
     const r=await runCli(["c4","--in",input,"--out",xml,"--svg",svg]);
     assert.equal(r.code,0,r.stderr);
     assert.match(await readFile(svg,"utf8"),/<svg\b/);
     assert.equal(JSON.parse(r.stdout).quality.renderedGeometryVerified,true);
   }
   const {encodeRgbaPng}=await import("../src/http/png.js");
   const a=join(dir,"a.png"),b=join(dir,"b.png"),diff=join(dir,"diff.png");
   await writeFile(a,encodeRgbaPng({width:1,height:1,data:Buffer.from([255,255,255,255])}));
   await writeFile(b,encodeRgbaPng({width:1,height:1,data:Buffer.from([0,255,255,255])}));
   const comparison=await runCli(["visual-diff","--before",a,"--after",b,"--out",report,"--diff",diff]);
   assert.equal(comparison.code,1,comparison.stderr);
   assert.equal(JSON.parse(await readFile(report,"utf8")).changedPixels,1);
   assert.ok(existsSync(diff));
 });
});

test("CLI refuses hardlinked outputs that alias an input or another output",async()=>{
 await withTempDir(async dir=>{
  const {link}=await import("node:fs/promises");
  const input=join(dir,"input.json"),alias=join(dir,"alias.json"),other=join(dir,"other.json"),second=join(dir,"second.json");
  const original=JSON.stringify(MODEL);
  await writeFile(input,original);await link(input,alias);
  const r=await runCli(["c4","--in",input,"--out",alias]);
  assert.equal(r.code,2,r.stderr);assert.equal(await readFile(input,"utf8"),original);
  const s=await runCli(["c4-split","--in",input,"--out",alias]);
  assert.equal(s.code,2,s.stderr);assert.equal(await readFile(input,"utf8"),original);
  await writeFile(other,"sentinel");await link(other,second);
  const t=await runCli(["c4","--in",input,"--out",other,"--matrix",second]);
  assert.equal(t.code,2,t.stderr);assert.equal(await readFile(other,"utf8"),"sentinel");
 });
});

test("incremental CLI cannot overwrite the baseline through a hardlink",async()=>{
 await withTempDir(async dir=>{
  const {link}=await import("node:fs/promises");
  const input=join(dir,"target.json"),baseline=join(dir,"baseline.drawio"),alias=join(dir,"output.drawio");
  await writeFile(input,JSON.stringify(MODEL));await writeFile(baseline,"baseline sentinel");await link(baseline,alias);
  const result=await runCli(["c4","--in",input,"--previous",baseline,"--out",alias]);
  assert.equal(result.code,2,result.stderr);assert.equal(await readFile(baseline,"utf8"),"baseline sentinel");
 });
});

test("MCP incremental baseline forces a strict render without exporting PNG",async(t)=>{
 const {chromiumAvailable}=await import("../src/drawio/render.js");
 if(!chromiumAvailable()){t.skip("Chromium unavailable");return;}
 const {emitC4Drawio}=await import("../src/drawio/c4ppr.js");
 await withTempDir(async dir=>{
  const server=buildServer(testRuntime(dir)),client=new Client({name:"test",version:"0.0.0"});
  const [ct,st]=InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st),client.connect(ct)]);
  try{
   const model={...MODEL,layoutBudget:1},previousXml=emitC4Drawio(model);
   const r=await client.callTool({name:"diagram_c4_drawio",arguments:{model,previousXml}});
   assert.ok(!r.isError,JSON.stringify(r.content));
   const result=JSON.parse(firstText(r as ToolResult));
   assert.equal(result.quality.renderedGeometryVerified,true);
   assert.equal(result.quality.layouts[0].stability.moved,0);
   assert.equal(result.png,undefined);
   assert.ok(existsSync(result.path));
   const invalid=await client.callTool({name:"diagram_c4_drawio",arguments:{model:{...model,title:"Invalid baseline"},previousXml:"<!DOCTYPE mxfile><mxfile/>"}});
   assert.ok(invalid.isError);
   assert.equal(Object.keys((await readManifest(dir)).diagrams).length,1);
  }finally{await Promise.all([server.close(),client.close()]);}
 });
});

test("CLI baseline volume list protects all source files and matches stable page IDs",async t=>{
 const {chromiumAvailable}=await import("../src/drawio/render.js");
 if(!chromiumAvailable()){t.skip("Chromium unavailable");return;}
 const {emitC4Drawio}=await import("../src/drawio/c4ppr.js");
 await withTempDir(async dir=>{
  const m={...MODEL,pageId:"payment-stable",layoutBudget:1},xml=emitC4Drawio(m);
  const input=join(dir,"target.json"),baseline=join(dir,"base.drawio"),manifest=join(dir,"list.json"),output=join(dir,"output.drawio");
  await writeFile(input,JSON.stringify({...m,title:"Renamed"}));await writeFile(baseline,xml);await writeFile(manifest,JSON.stringify(["base.drawio"]));
  const blocked=await runCli(["c4","--in",input,"--previous-list",manifest,"--out",baseline]);assert.equal(blocked.code,2);assert.equal(await readFile(baseline,"utf8"),xml);
  const r=await runCli(["c4","--in",input,"--previous-list",manifest,"--out",output]);assert.equal(r.code,0,r.stderr);
  assert.equal(JSON.parse(r.stdout).quality.layouts[0].stability.moved,0);
 });
});
test("MCP adjacency tool returns audited matrix and exact source registry",async t=>{
 const {chromiumAvailable}=await import("../src/drawio/render.js");
 if(!chromiumAvailable()){t.skip("Chromium unavailable");return;}
 await withTempDir(async dir=>{
  const server=buildServer(testRuntime(dir)),client=new Client({name:"test",version:"0.0.0"});
  const [ct,st]=InMemoryTransport.createLinkedPair();await Promise.all([server.connect(st),client.connect(ct)]);
  try{
   const r=await client.callTool({name:"diagram_c4_adjacency",arguments:{model:MODEL}});
   assert.ok(!r.isError,JSON.stringify(r.content));const x=JSON.parse(firstText(r as ToolResult));
   assert.equal(x.audit.matrixAudit.verified,true);assert.deepEqual(x.registry.model.edges,MODEL.edges);
   assert.deepEqual(x.coverage,{nodes:3,relationships:1,occupiedCells:1});
   assert.equal((await readdir(dir)).length,0);
  }finally{await Promise.all([server.close(),client.close()]);}
 });
});

test("review CLI exports a hash-bound queue and rejects stale decisions without output",async()=>{
 await withTempDir(async dir=>{
  const xml='<mxGraphModel c4ViewKind="C2"><root><mxCell id="0"/><mxCell id="1" parent="0"/><object id="a" c4Kind="system" c4Name="A"><mxCell vertex="1" parent="1"/></object><object id="b" c4Kind="system" c4Name="B"><mxCell vertex="1" parent="1"/></object><mxCell id="free" edge="1" parent="1" source="a" style="endArrow=classicThin"/></root></mxGraphModel>';
  const input=join(dir,"source.drawio"),queue=join(dir,"queue.json"),decisions=join(dir,"decisions.json"),out=join(dir,"review.json");
  await writeFile(input,xml);
  const q=await runCli(["c4-review","--in",input,"--out",queue]);assert.equal(q.code,0,q.stderr);
  const r=JSON.parse(await readFile(queue,"utf8"));
  assert.equal(r.items.length,1);assert.equal(r.originalImportComplete,false);
  const manifest={...r.decisionTemplate,reviewer:"Test reviewer",decisions:[{page:1,sourceId:"free",disposition:"relationship",from:"a",to:"b",reason:"Confirmed by owner"}]};
  await writeFile(decisions,JSON.stringify({...manifest,sourceSha256:"0".repeat(64)}));
  const bad=await runCli(["c4-review","--in",input,"--out",out,"--decisions",decisions]);assert.equal(bad.code,2);assert.equal(existsSync(out),false);
  await writeFile(decisions,"\uFEFF"+JSON.stringify(manifest));
  const good=await runCli(["c4-review","--in",input,"--out",out,"--decisions",decisions]);assert.equal(good.code,0,good.stderr);
  const reviewed=JSON.parse(await readFile(out,"utf8"));assert.equal(reviewed.remaining.length,0);
  assert.equal(reviewed.originalImportComplete,false);assert.equal(reviewed.document.pages[0].edges[0].access,undefined);
  const blocked=await runCli(["c4-review","--in",input,"--out",input]);assert.equal(blocked.code,2);
  assert.equal(await readFile(input,"utf8"),xml);
 });
});
