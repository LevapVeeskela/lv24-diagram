#!/usr/bin/env node
import { filterC4, overviewC4, viewFilters, type ViewFilter } from "./drawio/c4-views.js";
import { execFile, spawn } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, dirname, resolve, extname } from "node:path";
import { promisify } from "node:util";

import { buildArchDiagram, summarizeScan, type ArchView } from "./arch/diagram.js";
import { scanArchitecture } from "./arch/scan.js";
import { CONFIG_TEMPLATE, loadConfig, resolveDocsDir, type DiagramConfig } from "./config.js";
import { ConfluenceReader } from "./confluence/read.js";
import { ConfluenceUploadError, uploadConfluenceAttachment } from "./confluence/upload.js";
import { DrawioClient } from "./drawio/client.js";
import { c4Pages } from "./drawio/c4ppr.js";
import {prepareAdjacencyMatrix} from "./drawio/adjacency-matrix.js";
import { prepareC4Document } from "./drawio/c4-export.js";
import {createImportReviewQueue,applyImportReview} from "./drawio/import-review.js";
import { importC4Drawio } from "./drawio/c4-import.js";
import { diffC4 } from "./drawio/c4-diff.js";
import { withReferenceLabels,relationshipRegistry } from "./drawio/relationship-registry.js";
import { refineC4 } from "./drawio/c4-refine.js";
import { splitC4 } from "./drawio/c4-split.js";
import { compareVisualPng } from "./drawio/visual-diff.js";
import { relationshipMatrixCsv } from "./drawio/access-matrix.js";
import type { C4Document, C4Model } from "./drawio/c4ppr-types.js";
import { chromiumAvailable } from "./drawio/render.js";
import { saveDiagram } from "./docs/repository.js";
import { BrainClient } from "./brain/client.js";
import { errorMessage, log } from "./log.js";
import { c4DocumentSchema, c4ModelSchema, startStdioServer } from "./mcp/server.js";
import { startHttpServer } from "./http/server.js";
import { renderMermaid } from "./mermaid/render.js";
import { lintMermaid } from "./mermaid/lint.js";
import { PostgresIntrospector } from "./schema/postgres.js";
import { VERSION } from "./version.js";

interface CliArgs {
  command: string;
  positionals: string[];
  flags: Map<string, string | boolean>;
}

function parseArgs(argv: string[]): CliArgs {
  const flags = new Map<string, string | boolean>();
  const positionals: string[] = [];
  let command = "mcp";
  let index = 0;
  if (argv[0] && !argv[0].startsWith("-")) {
    command = argv[0];
    index = 1;
  }
  for (; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token) continue;
    if (token.startsWith("--")) {
      const body = token.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        flags.set(body.slice(0, eq), body.slice(eq + 1));
        continue;
      }
      const next = argv[index + 1];
      if (next && !next.startsWith("--")) {
        flags.set(body, next);
        index += 1;
      } else {
        flags.set(body, true);
      }
      continue;
    }
    positionals.push(token);
  }
  return { command, positionals, flags };
}

function flagString(args: CliArgs, name: string): string | undefined {
  const value = args.flags.get(name);
  return typeof value === "string" ? value : undefined;
}

function flagBoolean(args: CliArgs, name: string): boolean {
  const value = args.flags.get(name);
  return value === true || value === "true";
}

function line(label: string, value: string, status?: "ok" | "warn" | "fail"): string {
  const marker = status === "ok" ? "✓" : status === "warn" ? "!" : status === "fail" ? "✗" : "·";
  return `${marker} ${label.padEnd(22)} ${value}`;
}

async function commandDoctor(args: CliArgs): Promise<number> {
  const config = await loadConfig({ cwd: process.cwd() });
  const docsDir = resolveDocsDir(config);
  const strict = flagBoolean(args, "strict");
  const rows: string[] = [];
  let failures = 0;

  const nodeMajor = Number(process.versions.node.split(".")[0] ?? "0");
  rows.push(line("node", `v${process.versions.node}`, nodeMajor >= 22 ? "ok" : "fail"));
  if (nodeMajor < 22) failures += 1;

  rows.push(line("config", config.sourcePath ?? "defaults (no diagram.config.json)"));

  let chromiumOk = false;
  try {
    const { chromium } = await import("playwright");
    const executable = chromium.executablePath();
    chromiumOk = existsSync(executable);
    rows.push(line("chromium", chromiumOk ? executable : `missing: ${executable}`, chromiumOk ? "ok" : "fail"));
    if (!chromiumOk) failures += 1;
  } catch (error) {
    rows.push(line("chromium", `playwright unavailable: ${errorMessage(error)}`, "fail"));
    failures += 1;
  }

  const drawio = new DrawioClient(config.drawio.url);
  const health = await drawio.health();
  rows.push(
    line(
      "draw.io",
      health.ok ? `${config.drawio.url} (${health.tools.length} tools)` : `${config.drawio.url} unreachable`,
      health.ok ? "ok" : "warn",
    ),
  );
  await drawio.close();

  if (config.database) {
    const introspector = new PostgresIntrospector(config.database);
    try {
      const tables = await introspector.tables();
      rows.push(
        line(
          "database",
          `${config.database.host}:${config.database.port}/${config.database.database} (${tables.length} relations)`,
          "ok",
        ),
      );
    } catch (error) {
      rows.push(line("database", errorMessage(error), "fail"));
      failures += 1;
    } finally {
      await introspector.close();
    }
  } else {
    rows.push(line("database", "not configured (schema tools disabled)", "warn"));
  }

  const brain = new BrainClient({
    ...(config.brain.project ? { project: config.brain.project } : {}),
    ...(config.brain.binary ? { binary: config.brain.binary } : {}),
  });
  const brainAvailable = config.brain.enabled ? await brain.available() : false;
  rows.push(
    line(
      "brain",
      !config.brain.enabled ? "disabled in config" : brainAvailable ? "available" : "not available",
      !config.brain.enabled ? "warn" : brainAvailable ? "ok" : "warn",
    ),
  );

  rows.push(line("docs dir", docsDir));
  console.log(rows.join("\n"));
  if (strict && failures > 0) {
    console.error(`\n${failures} required check(s) failed`);
    return 1;
  }
  return 0;
}

async function commandRender(args: CliArgs): Promise<number> {
  const file = args.positionals[0];
  if (!file) {
    console.error("usage: lv24-diagram render <file.mmd> [--saved <title>]");
    return 2;
  }
  const config = await loadConfig({ cwd: process.cwd() });
  const source = await readFile(resolve(file), "utf8");
  const lint = lintMermaid(source);
  for (const finding of lint.findings) {
    console.error(`[${finding.severity}] ${finding.rule}: ${finding.message}`);
  }
  const rendered = await renderMermaid(source, {
    png: true,
    ...(config.docs.backgroundColor ? { backgroundColor: config.docs.backgroundColor } : {}),
  });
  const savedTitle = flagString(args, "saved");
  if (savedTitle) {
    const saved = await saveDiagram({
      dir: resolveDocsDir(config),
      title: savedTitle,
      mermaid: source,
      svg: rendered.svg,
      ...(rendered.png ? { png: rendered.png } : {}),
    });
    console.log(JSON.stringify({ ...saved, width: rendered.width, height: rendered.height, layoutWidth: rendered.layoutWidth, layoutHeight: rendered.layoutHeight }, null, 2));
    return 0;
  }
  const out = resolve(flagString(args, "out") ?? ".");
  await mkdir(out, { recursive: true });
  const base = file.replace(/\.mmd$/i, "");
  const svgPath = join(out, `${base}.svg`);
  await writeFile(svgPath, rendered.svg, "utf8");
  const result: Record<string, unknown> = { svg: svgPath, width: rendered.width, height: rendered.height, layoutWidth: rendered.layoutWidth, layoutHeight: rendered.layoutHeight };
  if (rendered.png) {
    const pngPath = join(out, `${base}.png`);
    await writeFile(pngPath, rendered.png);
    result.png = pngPath;
  }
  console.log(JSON.stringify(result, null, 2));
  return 0;
}

async function commandC4(args: CliArgs): Promise<number> {
  const input = flagString(args, "in") ?? args.positionals[0];
  const out = flagString(args, "out");
  if (!input || !out) {
    console.error("usage: lv24-diagram c4 --in <model.json> --out <file.drawio> [--png <file.png>] [--svg <file.svg>] [--matrix <file.csv>] [--reference-labels] [--registry <file.json>] [--previous <native.drawio> | --previous-list <files.json>] [--title <title>]");
    return 2;
  }
  const inPath = resolve(input);
  let raw: string;
  try {
    raw = await readFile(inPath, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    console.error(code === "ENOENT" ? `Model file not found: ${inPath}` : `Cannot read ${inPath}: ${errorMessage(error)}`);
    return 2;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (error) {
    console.error(`${inPath} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  const parsedModel = typeof parsed === "object" && parsed !== null && "pages" in parsed
    ? c4DocumentSchema.safeParse(parsed) : c4ModelSchema.safeParse(parsed);
  if (!parsedModel.success) {
    const problems = parsedModel.error.issues
      .map((issue) => `  - ${issue.path.map(String).join(".") || "model"}: ${issue.message}`)
      .join("\n");
    console.error(`${inPath} is not a valid C4 model:\n${problems}`);
    return 2;
  }
  const title = flagString(args, "title");
  let model: C4Model | C4Document = title ? { ...parsedModel.data, title } : parsedModel.data;
  if(flagBoolean(args,"reference-labels"))model="pages" in model?{...model,pages:model.pages.map(withReferenceLabels)}:withReferenceLabels(model);
  const registryFlag=flagString(args,"registry");
  const previousFlag=flagString(args,"previous"),previousList=flagString(args,"previous-list");
  let baselinePaths:string[]=[];
  if(previousFlag&&previousList){console.error("choose --previous or --previous-list");return 2;}
  if(previousList)try{
    if(statSync(previousList).size>65536)throw new Error("baseline list exceeds 64 KiB");
    const paths:unknown=JSON.parse(await readFile(previousList,"utf8"));
    if(!Array.isArray(paths)||!paths.length||paths.length>12||paths.some(p=>typeof p!=="string"||!p))throw new Error("expected 1-12 baseline filenames");
    baselinePaths=paths.map(p=>resolve(dirname(resolve(previousList)),p));
  }catch(e){console.error("invalid baseline list: "+errorMessage(e));return 2;}
  const pages = c4Pages(model);
  const outPath = resolve(out);
  const pngFlag = flagString(args, "png");
  const matrixFlag=flagString(args,"matrix");
  const svgFlag=flagString(args,"svg");
  const outputPaths=[outPath,...(matrixFlag?[resolve(matrixFlag)]:[]),...(registryFlag?[resolve(registryFlag)]:[])];
  for(const flag of [pngFlag,svgFlag])if(flag){
    const path=resolve(flag),ext=extname(path);
    for(let i=0;i<pages.length;i++)outputPaths.push(i===0?path:path.slice(0,path.length-ext.length)+`.page-${i+1}`+ext);
  }
  try{distinctPaths([inPath,...(previousFlag?[previousFlag]:[]),...(previousList?[previousList,...baselinePaths]:[])],outputPaths);}catch(error){
    console.error("C4 output paths must be distinct and must not overwrite the input model: "+errorMessage(error));return 2;
  }
  if((pngFlag||svgFlag||previousFlag||previousList)&&!chromiumAvailable()){
    console.error("Chromium is not installed for Playwright; no output written");
    return 3;
  }
  const report:Record<string,unknown>={path:outPath,title:model.title,nodes:pages.reduce((n,p)=>n+p.nodes.length,0),edges:pages.reduce((n,p)=>n+p.edges.length,0),pages:pages.length};
  try {
    if(previousFlag&&statSync(previousFlag).size>8*1024*1024)throw new Error("baseline exceeds 8 MiB");
    if(baselinePaths.some(p=>statSync(p).size>8*1024*1024))throw new Error("baseline exceeds 8 MiB");
    const previousXml=previousFlag?await readFile(previousFlag,"utf8"):undefined;
    if(baselinePaths.reduce((n,p)=>n+statSync(p).size,0)>32*1024*1024)throw new Error("baseline volume budget exceeded");
    const previousXmls=previousList?await Promise.all(baselinePaths.map(p=>readFile(p,"utf8"))):undefined;
    const prepared=await prepareC4Document(model,Boolean(pngFlag||previousFlag||previousList),Boolean(svgFlag),previousXml!==undefined?{previousXml,maxCrossings:8}:previousXmls?{previousXmls,maxCrossings:8}:{});
    await mkdir(dirname(outPath),{recursive:true});
    await writeFile(outPath,prepared.xml,"utf8");
    report.quality=prepared.quality;
    if(pngFlag){
      const pngPath=resolve(pngFlag),ext=extname(pngPath);
      await mkdir(dirname(pngPath),{recursive:true});
      const exports=[];
      for(const [i,page] of prepared.pages.entries()){
        const path=i===0?pngPath:pngPath.slice(0,pngPath.length-ext.length)+`.page-${i+1}`+ext;
        await writeFile(path,page.png!);
        exports.push({path,title:page.title,...page.render});
      }
      report.png=pngPath;
      report.width=exports[0]?.width;
      report.height=exports[0]?.height;
      report.pngPages=exports;
    }
    if(svgFlag){
      const svgPath=resolve(svgFlag),ext=extname(svgPath);
      await mkdir(dirname(svgPath),{recursive:true});
      const exports=[];
      for(const [i,page] of prepared.pages.entries()){
        const path=i===0?svgPath:svgPath.slice(0,svgPath.length-ext.length)+`.page-${i+1}`+ext;
        await writeFile(path,page.svg!,"utf8");exports.push({path,title:page.title});
      }
      report.svg=svgPath;report.svgPages=exports;
    }
    if(registryFlag){await writeJson(registryFlag,{pages:c4Pages(model).map(relationshipRegistry)});report.registry=resolve(registryFlag);}
    if(matrixFlag){
      const matrixPath=resolve(matrixFlag);
      await mkdir(dirname(matrixPath),{recursive:true});
      await writeFile(matrixPath,relationshipMatrixCsv(model),"utf8");
      report.matrix=matrixPath;
    }
  }catch(error){
    console.error(`C4 export failed: ${errorMessage(error)}`);
    return pngFlag||svgFlag?3:2;
  }
  console.log(JSON.stringify(report, null, 2));
  return 0;
}

/** Import/diff are local, read-only with respect to source files. */
function distinctPaths(inputs:string[],outputs:string[]){
  const normalize=(p:string)=>process.platform==="win32"?p.toLowerCase():p;
  // Canonicalize existing ancestors as well as existing files (junctions and
  // symbolic links). Compare file identities to catch existing hardlinks.
  const canonical=(p:string):string=>{
    const path=resolve(p);
    try{return realpathSync.native(path);}
    catch(error){
      if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;
      const parent=dirname(path);
      if(parent===path)throw error;
      return join(canonical(parent),path.slice(parent.length).replace(/^[\\/]+/,""));
    }
  };
  const identify=(p:string)=>{
    let identity:string|undefined;
    try{const st=statSync(p,{bigint:true});if(st.ino!==0n)identity=st.dev+":"+st.ino;}
    catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}
    return {path:normalize(canonical(p)),identity};
  };
  const sources=inputs.map(identify),targets=outputs.map(identify);
  for(const [i,t] of targets.entries())for(const other of [...sources,...targets.slice(0,i)]){
    if(t.path===other.path||(t.identity&&t.identity===other.identity))throw new Error("output paths must be distinct from inputs and each other");
  }
}
async function writeJson(path:string,value:unknown){
  const target=resolve(path);await mkdir(dirname(target),{recursive:true});
  await writeFile(target,JSON.stringify(value,null,2)+"\n","utf8");
}
async function commandC4Import(args:CliArgs):Promise<number>{
  const input=flagString(args,"in"),out=flagString(args,"out"),modelPath=flagString(args,"model");
  if(!input||!out){console.error("usage: c4-import --in <file.drawio> --out <report.json> [--model <model.json>] [--allow-partial] [--reference-profile]");return 2;}
  try{
    distinctPaths([input],[out,...(modelPath?[modelPath]:[])]);
    const imported=importC4Drawio(await readFile(resolve(input),"utf8"),flagBoolean(args,"reference-profile"));
    await writeJson(out,imported);
    if(modelPath){
      if(!imported.complete&&!flagBoolean(args,"allow-partial")){
        console.error("incomplete import; inspect report before using --allow-partial");return 2;
      }
      const candidate=c4DocumentSchema.parse(imported.document);
      await writeJson(modelPath,candidate);
    }
    console.log(JSON.stringify({report:resolve(out),complete:imported.complete,pages:imported.document.pages.length,warnings:imported.warnings.length,...(modelPath?{model:resolve(modelPath)}:{})}));
    return imported.complete||flagBoolean(args,"allow-partial")?0:2;
  }catch(error){console.error("C4 import failed: "+errorMessage(error));return 2;}
}
async function commandC4Review(args:CliArgs):Promise<number>{
  const input=flagString(args,"in"),out=flagString(args,"out"),review=flagString(args,"decisions");
  if(!input||!out){console.error("usage: c4-review --in source.drawio --out review.json [--decisions decisions.json]");return 2;}
  try{
    distinctPaths([input,...(review?[review]:[])],[out]);
    if(statSync(input).size>8*1024*1024||review&&statSync(review).size>1024*1024)throw new Error("review input exceeds size limit");
    const imported=importC4Drawio(await readFile(input,"utf8"),true);
    const result=review?applyImportReview(imported,JSON.parse((await readFile(review,"utf8")).replace(/^\uFEFF/,""))):createImportReviewQueue(imported);
    await writeJson(out,result);
    console.log(JSON.stringify({report:resolve(out),originalImportComplete:imported.complete,unresolved:imported.unresolvedRelationships.length,...("remaining" in result?{accepted:result.accepted.length,remaining:result.remaining.length}:{})}));
    return 0;
  }catch(e){console.error("C4 review failed: "+errorMessage(e));return 2;}
}
async function selectC4Page(path:string,pageFlag:string|undefined):Promise<C4Model>{
  const raw=JSON.parse((await readFile(resolve(path),"utf8")).replace(/^\uFEFF/,""));
  const model=c4DocumentSchema.parse(raw),pages=c4Pages(model);
  if(pages.length!==1&&!pageFlag)throw new Error("multi-page input requires an explicit page number");
  const index=pageFlag===undefined?1:Number(pageFlag);
  if(!Number.isInteger(index)||index<1||index>pages.length)throw new Error("invalid page number");
  return pages[index-1]!;
}
async function commandC4Diff(args:CliArgs):Promise<number>{
  const before=flagString(args,"before"),after=flagString(args,"after"),out=flagString(args,"out"),model=flagString(args,"model");
  if(!before||!after||!out){console.error("usage: c4-diff --before <model.json> --after <model.json> --out <report.json> [--before-page N] [--after-page N] [--model <overlay.json>]");return 2;}
  try{
    distinctPaths([before,after],[out,...(model?[model]:[])]);
    const result=diffC4(await selectC4Page(before,flagString(args,"before-page")),await selectC4Page(after,flagString(args,"after-page")));
    await writeJson(out,result);
    if(model)await writeJson(model,result.overlay);
    console.log(JSON.stringify({report:resolve(out),summary:result.summary,...(model?{model:resolve(model)}:{})}));return 0;
  }catch(error){console.error("C4 diff failed: "+errorMessage(error));return 2;}
}

async function commandC4Split(args:CliArgs):Promise<number>{
  const input=flagString(args,"in"),out=flagString(args,"out"),model=flagString(args,"model");
  if(!input||!out){console.error("usage: c4-split --in <model.json> --out <report.json> [--page N] [--max-nodes N] [--max-edges N] [--pack-context] [--overview] [--model <volume.json>]");return 2;}
  try{
    distinctPaths([input],[out,...(model?[model]:[])]);
    const result=splitC4(await selectC4Page(input,flagString(args,"page")),{maxNodes:Number(flagString(args,"max-nodes")??20),maxEdges:Number(flagString(args,"max-edges")??30),includeOverview:flagBoolean(args,"overview"),contextPacking:flagBoolean(args,"pack-context")?"affinity":"separate"});
    await writeJson(out,result);
    if(model){
      const docs=result.indexedDocuments??result.documents;
      if(docs.length!==1){console.error("multiple volumes; select documents from the report");return 2;}
      await writeJson(model,docs[0]);
    }
    console.log(JSON.stringify({report:resolve(out),pages:result.coverage.pages,volumes:result.coverage.volumes,nodes:result.coverage.nodes,edges:result.coverage.edges}));return 0;
  }catch(error){console.error("C4 split failed: "+errorMessage(error));return 2;}
}
async function commandC4Refine(args:CliArgs):Promise<number>{
  const input=flagString(args,"in"),out=flagString(args,"out");
  if(!input||!out){console.error("usage: c4-refine --in model.json --out report.json [--page N] [--max-nodes N] [--max-edges N] [--max-crossings N] [--max-checks N] [--pack-context] [--reference-labels] [--try-single] [--fallback-budget N] [--verify-svg] [--verify-round-trip]");return 2;}
  try{
    distinctPaths([input],[out]);
    const source=await selectC4Page(input,flagString(args,"page"));
    const result=await refineC4(flagBoolean(args,"reference-labels")?withReferenceLabels(source):source,{
      maxNodes:Number(flagString(args,"max-nodes")??18),maxEdges:Number(flagString(args,"max-edges")??24),contextPacking:flagBoolean(args,"pack-context")?"affinity":"separate",
      maxCrossings:Number(flagString(args,"max-crossings")??8),maxChecks:Number(flagString(args,"max-checks")??40),trySingle:flagBoolean(args,"try-single"),...(flagString(args,"fallback-budget")?{fallbackLayoutBudget:Number(flagString(args,"fallback-budget"))}:{}),verifySvg:flagBoolean(args,"verify-svg"),verifyRoundTrip:flagBoolean(args,"verify-round-trip")});
    await writeJson(out,result);
    console.log(JSON.stringify({report:resolve(out),complete:result.complete,checks:result.checks,subdivisions:result.subdivisions,coverage:result.coverage}));
    return result.complete?0:1;
  }catch(error){console.error("C4 refinement failed: "+errorMessage(error));return 2;}
}
async function commandC4Adjacency(args:CliArgs):Promise<number>{
  const input=flagString(args,"in"),out=flagString(args,"out"),registry=flagString(args,"registry"),png=flagString(args,"png"),svg=flagString(args,"svg");
  if(!input||!out||!registry){console.error("usage: c4-adjacency --in model.json --out matrix.drawio --registry matrix.json [--page N] [--png matrix.png] [--svg matrix.svg]");return 2;}
  try{
    distinctPaths([input],[out,registry,...(png?[png]:[]),...(svg?[svg]:[])]);
    const r=await prepareAdjacencyMatrix(await selectC4Page(input,flagString(args,"page")));
    for(const [path,data] of [[out,r.xml],[registry,JSON.stringify(r.registry,null,2)+"\n"],...(png?[[png,r.png]]:[]),...(svg?[[svg,r.svg]]:[])] as [string,string|Buffer][]){
      const target=resolve(path);await mkdir(dirname(target),{recursive:true});await writeFile(target,data);
    }
    console.log(JSON.stringify({path:resolve(out),registry:resolve(registry),coverage:r.coverage,audit:r.audit}));return 0;
  }catch(e){console.error("C4 adjacency failed: "+errorMessage(e));return 2;}
}
async function commandC4Views(args:CliArgs):Promise<number>{
  const input=flagString(args,"in"),out=flagString(args,"out"),mode=flagString(args,"mode"),model=flagString(args,"model");
  if(!input||!out||!mode||!(mode==="overview"||viewFilters.includes(mode as ViewFilter))){
    console.error("usage: c4-views --in model.json --out report.json --mode overview|acl|flow|changes|unknown [--depth N] [--page N] [--model view.json]");return 2;
  }
  try{
    distinctPaths([input],[out,...(model?[model]:[])]);
    const source=await selectC4Page(input,flagString(args,"page"));
    const result=mode==="overview"?overviewC4(source,Number(flagString(args,"depth")??1)):filterC4(source,mode as ViewFilter);
    await writeJson(out,result);
    if(model){
      if(!result.view){console.error("no renderable view; inspect report");return 2;}
      await writeJson(model,result.view);
    }
    console.log(JSON.stringify({report:resolve(out),renderable:Boolean(result.view),coverage:result.coverage}));return 0;
  }catch(error){console.error("C4 view failed: "+errorMessage(error));return 2;}
}
async function commandVisualDiff(args:CliArgs):Promise<number>{
  const before=flagString(args,"before"),after=flagString(args,"after"),out=flagString(args,"out"),diff=flagString(args,"diff");
  if(!before||!after||!out){console.error("usage: visual-diff --before <a.png> --after <b.png> --out <report.json> [--diff <diff.png>] [--pixel-tolerance N] [--max-changed-ratio R]");return 2;}
  try{
    distinctPaths([before,after],[out,...(diff?[diff]:[])]);
    const compared=compareVisualPng(await readFile(resolve(before)),await readFile(resolve(after)),{
      pixelTolerance:Number(flagString(args,"pixel-tolerance")??12),maxChangedRatio:Number(flagString(args,"max-changed-ratio")??0.001)});
    const {diffPng,...report}="diffPng" in compared?compared:{...compared,diffPng:undefined};
    await writeJson(out,report);
    if(diff&&diffPng){await mkdir(dirname(resolve(diff)),{recursive:true});await writeFile(resolve(diff),diffPng);}
    console.log(JSON.stringify(report));return report.passed?0:1;
  }catch(error){console.error("Visual comparison failed: "+errorMessage(error));return 2;}
}

// Human-run helper for external writes: agents never publish to Confluence
// (spec docs/plans/2026-12-03-c4-ppr-spec.md §B3).
async function commandConfluenceRead(args:CliArgs):Promise<number>{
  const page=flagString(args,"page"),baseUrl=flagString(args,"base-url"),out=flagString(args,"out"),name=flagString(args,"attachment"),user=flagString(args,"user");
  const token=process.env.CONFLUENCE_TOKEN;
  if(!page||!baseUrl||!out||!token){
    console.error("usage: confluence-read --page ID --base-url HTTPS_URL --out FILE [--attachment EXACT_NAME] [--user LOGIN]; set CONFLUENCE_TOKEN");return 2;
  }
  try{
    const client=new ConfluenceReader({baseUrl,pageId:page,token,...(user?{username:user}:{})});
    const target=resolve(out);
    if(existsSync(target))throw new Error("output already exists; choose a new file");
    await mkdir(dirname(target),{recursive:true});
    if(name){
      const item=await client.diagram(name);
      // Parse without rendering before writing an untrusted attachment.
      const inspected=importC4Drawio(item.bytes.toString("utf8").replace(/^\uFEFF/,""));
      await writeFile(target,item.bytes,{flag:"wx"});
      console.log(JSON.stringify({path:target,sha256:item.sha256,pages:inspected.document.pages.length,complete:inspected.complete,warnings:inspected.warnings.length}));
    }else{
      const data={page:await client.page(),attachments:await client.attachments()};
      await writeFile(target,JSON.stringify(data,null,2)+"\n",{encoding:"utf8",flag:"wx"});
      console.log(JSON.stringify({path:target,attachments:data.attachments.length}));
    }
    return 0;
  }catch(error){console.error("Confluence read failed: "+errorMessage(error).replaceAll(token,"[redacted]"));return 2;}
}

async function commandConfluenceUpload(args: CliArgs): Promise<number> {
  const page = flagString(args, "page");
  const baseUrl = flagString(args, "base-url");
  const file = flagString(args, "file") ?? args.positionals[0];
  const user = flagString(args, "user");
  const username = user && user.length > 0 ? user : undefined;
  if (!page || !baseUrl || !file) {
    console.error("usage: lv24-diagram confluence-upload --page <id> --base-url <url> --file <path> [--user <login>]");
    return 2;
  }
  const token = process.env.CONFLUENCE_TOKEN;
  if (!token || token.trim().length === 0) {
    console.error("CONFLUENCE_TOKEN is empty or unset; export a Confluence API token first");
    return 2;
  }
  try {
    const result = await uploadConfluenceAttachment({
      baseUrl,
      pageId: page,
      token,
      authType: username ? "basic" : "bearer",
      ...(username ? { username } : {}),
      filePath: resolve(file),
    });
    console.log(JSON.stringify({ id: result.id, name: result.name }, null, 2));
    return 0;
  } catch (error) {
    if (error instanceof ConfluenceUploadError) {
      console.error(`confluence-upload failed: HTTP ${error.status} for ${error.endpoint}`);
      if (error.body.length > 0) console.error(error.body);
    } else {
      console.error(`confluence-upload failed: ${errorMessage(error)}`);
    }
    return 2;
  }
}

async function commandScan(args: CliArgs): Promise<number> {
  const config = await loadConfig({ cwd: process.cwd() });
  const root = resolve(args.positionals[0] ?? ".");
  const scan = await scanArchitecture(root, { maxFiles: config.arch.maxFiles });
  const view = (flagString(args, "view") ?? "container") as ArchView;
  const diagram = buildArchDiagram(scan, view);
  const saved = flagBoolean(args, "save");
  if (!saved) {
    if (flagBoolean(args, "json")) {
      console.log(JSON.stringify({ summary: summarizeScan(scan), diagram, scan }, null, 2));
      return 0;
    }
    console.log(summarizeScan(scan));
    if (scan.unknowns.length > 0) {
      console.log(`\nUnknowns:\n${scan.unknowns.map((item) => `  - ${item}`).join("\n")}`);
    }
    console.log(`\n${diagram.mermaid}`);
    return 0;
  }
  const rendered = await renderMermaid(diagram.mermaid, { png: true });
  const result = await saveDiagram({
    dir: resolveDocsDir(config),
    title: `Architecture ${view}`,
    mermaid: diagram.mermaid,
    svg: rendered.svg,
    ...(rendered.png ? { png: rendered.png } : {}),
  });
  console.log(JSON.stringify({ summary: summarizeScan(scan), saved: result, notes: diagram.notes }, null, 2));
  return 0;
}

async function commandBrain(args: CliArgs): Promise<number> {
  const config = await loadConfig({ cwd: process.cwd() });
  const client = new BrainClient({
    ...(config.brain.project ? { project: config.brain.project } : {}),
    ...(config.brain.binary ? { binary: config.brain.binary } : {}),
  });
  if (!(await client.available())) {
    console.error("brain CLI is not available");
    return 1;
  }
  console.log(JSON.stringify(await client.open(), null, 2));
  return 0;
}

async function commandDrawio(args: CliArgs): Promise<number> {
  const config = await loadConfig({ cwd: process.cwd() });
  const action = args.positionals[0] ?? "status";
  const drawio = new DrawioClient(config.drawio.url);
  try {
    if (action === "status") {
      const health = await drawio.health();
      console.log(
        JSON.stringify(
          {
            url: config.drawio.url,
            editorUrl: config.drawio.editorUrl,
            ok: health.ok,
            tools: health.tools.length,
            ...(health.error ? { error: health.error } : {}),
          },
          null,
          2,
        ),
      );
      return health.ok ? 0 : 1;
    }
    if (action !== "start") {
      console.error("usage: lv24-diagram drawio [status|start]");
      return 2;
    }
    const health = await drawio.health();
    if (health.ok) {
      console.log(`draw.io is already running at ${config.drawio.url}`);
      return 0;
    }
    const { stdout } = await promisify(execFile)("npm", ["root", "-g"], { windowsHide: true });
    const entry = join(stdout.trim(), "drawio-mcp-server", "build", "index.js");
    if (!existsSync(entry)) {
      console.error("drawio-mcp-server is not installed globally: npm i -g drawio-mcp-server@2.4.0");
      return 1;
    }
    const url = new URL(config.drawio.url);
    const port = url.port || "3214";
    const child = spawn(
      process.execPath,
      [entry, "--editor", "--transport", "http", "--http-port", port, "--extension-port", "3337", "--host", "127.0.0.1"],
      { detached: true, stdio: "ignore", windowsHide: true },
    );
    child.unref();
    console.log(`started draw.io on 127.0.0.1:${port}; open ${config.drawio.editorUrl} once`);
    return 0;
  } finally {
    await drawio.close();
  }
}

async function commandServe(args: CliArgs): Promise<number> {
  const portText = flagString(args, "http-port") ?? "3793";
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`--http-port must be an integer between 1 and 65535, got "${portText}"`);
    return 2;
  }
  const host = flagString(args, "host") ?? "127.0.0.1";
  const redisUrl = flagString(args, "redis-url") ?? "redis://127.0.0.1:6379";
  const tokenEnv = flagString(args, "token-env") ?? "DIAGRAM_API_TOKEN";
  const token = process.env[tokenEnv];
  if (!token || token.trim().length === 0) {
    console.error(`${tokenEnv} is empty or unset; refusing to start without an HTTP token`);
    return 1;
  }

  const server = await startHttpServer({ host, port, token, redisUrl });
  try {
    await new Promise<void>((resolve) => {
      const stop = (): void => resolve();
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    });
  } finally {
    await server.close();
  }
  return 0;
}

async function commandInit(args: CliArgs): Promise<number> {
  const target = resolve(flagString(args, "path") ?? "diagram.config.json");
  if (existsSync(target) && !flagBoolean(args, "force")) {
    console.error(`${target} already exists (use --force to overwrite)`);
    return 1;
  }
  await writeFile(target, `${JSON.stringify(CONFIG_TEMPLATE, null, 2)}\n`, "utf8");
  console.log(`wrote ${target}`);
  return 0;
}

function usage(): string {
  return [
    "lv24-diagram — architecture and diagrams MCP",
    "",
    "usage:",
    "  lv24-diagram mcp                     start the MCP server on stdio (default)",
    "  lv24-diagram serve [--http-port 3793] [--host 127.0.0.1] [--redis-url URL] [--token-env NAME]",
    "                                       HTTP render service for diagram-api",
    "  lv24-diagram doctor [--strict]       check node, chromium, draw.io, database, brain",
    "  lv24-diagram render <file.mmd>       lint and render to SVG/PNG",
    "  lv24-diagram scan [path] [--view]    scan a repository and print an architecture diagram",
    "  lv24-diagram c4 --in <model.json> --out <file.drawio> [--png <file.png>] [--svg <file.svg>] [--matrix <file.csv>] [--reference-labels] [--registry <file.json>] [--previous <native.drawio> | --previous-list <files.json>] [--title <title>]",
    "                                       render a JSON C4 model to a C4-PPR .drawio file",
    "  lv24-diagram c4-review --in source.drawio --out review.json [--decisions decisions.json]",
    "  lv24-diagram c4-import --in <file.drawio> --out <report.json> [--model <model.json>] [--allow-partial] [--reference-profile]",
    "  lv24-diagram c4-diff --before <model.json> --after <model.json> --out <report.json> [--model <overlay.json>]",
    "  lv24-diagram c4-split --in <model.json> --out <report.json> [--page N] [--max-nodes N] [--max-edges N]",
    "  lv24-diagram c4-refine --in model.json --out report.json [--max-crossings N] [--max-checks N] [--pack-context] [--reference-labels] [--try-single] [--fallback-budget N] [--verify-svg] [--verify-round-trip]",
    "  lv24-diagram c4-adjacency --in model.json --out matrix.drawio --registry matrix.json [--png matrix.png] [--svg matrix.svg]",
    "  lv24-diagram c4-views --in model.json --out report.json --mode overview|acl|flow|changes|unknown [--depth N] [--model view.json]",
    "  lv24-diagram visual-diff --before <a.png> --after <b.png> --out <report.json> [--diff <diff.png>]",
    "  lv24-diagram confluence-read --page ID --base-url HTTPS_URL --out FILE [--attachment EXACT_NAME] [--user LOGIN]",
    "  lv24-diagram confluence-upload --page <id> --base-url <url> --file <path> [--user <login>]",
    "                                       attach a file to a Confluence page (external write; human-run)",
    "  lv24-diagram brain                   print the curated project context",
    "  lv24-diagram drawio [status|start]   check or start the shared draw.io HTTP server",
    "  lv24-diagram init [--force]          write diagram.config.json",
    "  lv24-diagram version",
  ].join("\n");
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  switch (args.command) {
    case "mcp": {
      const config = await loadConfig({ cwd: process.cwd() });
      await startStdioServer(config);
      return 0;
    }
    case "doctor":
      return commandDoctor(args);
    case "render":
      return commandRender(args);
    case "scan":
      return commandScan(args);
    case "c4":
      return commandC4(args);
    case "c4-review":
      return commandC4Review(args);
    case "c4-import":
      return commandC4Import(args);
    case "c4-diff":
      return commandC4Diff(args);
    case "c4-split":
      return commandC4Split(args);
    case "c4-refine":
      return commandC4Refine(args);
    case "c4-views":
      return commandC4Views(args);
    case "c4-adjacency":
      return commandC4Adjacency(args);
    case "visual-diff":
      return commandVisualDiff(args);
    case "confluence-read":
      return commandConfluenceRead(args);
    case "confluence-upload":
      return commandConfluenceUpload(args);
    case "brain":
      return commandBrain(args);
    case "drawio":
      return commandDrawio(args);
    case "serve":
      return commandServe(args);
    case "init":
      return commandInit(args);
    case "version":
    case "--version":
      console.log(VERSION);
      return 0;
    case "help":
    case "--help":
      console.log(usage());
      return 0;
    default:
      console.error(`unknown command: ${args.command}\n\n${usage()}`);
      return 2;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    log.error(errorMessage(error));
    process.exitCode = 1;
  });
