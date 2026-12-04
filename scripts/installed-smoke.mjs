import { mkdtempSync, readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const npm=process.env.npm_execpath;
if(!npm)throw new Error("Run via npm run smoke:installed");
const root=process.cwd(),tmp=mkdtempSync(join(tmpdir(),"lv24-install-"));
const run=(args,cwd,timeout=180000)=>execFileSync(process.execPath,args,{cwd,encoding:"utf8",timeout,maxBuffer:8*1024*1024});
try{
 const packed=JSON.parse(run([npm,"pack","--json","--pack-destination",tmp],root));
 const archive=join(tmp,"package.tgz");
 renameSync(join(tmp,packed[0].filename),archive);
 const install=join(tmp,"install");mkdirSync(install);
 writeFileSync(join(install,"package.json"),JSON.stringify({name:"lv24-smoke",private:true,version:"1.0.0"}));
 run([npm,"install","--ignore-scripts","--no-audit","--no-fund","--prefer-offline",archive],install);
 const cli=join(install,"node_modules","lv24-diagram","dist","src","cli.js");
 const model={title:"Installed package smoke",kind:"C2",detail:"compact",layoutEngine:"hybrid",layoutBudget:1,contrastText:true,
 nodes:[{id:"a",kind:"component",name:"Service A"},{id:"b",kind:"system",name:"Service B"}],
 edges:[{from:"a",to:"b",name:"Read",ref:"R01",access:{modes:["R"],evidence:"observed"}}]};
 writeFileSync(join(install,"model.json"),JSON.stringify(model));
 const report=JSON.parse(run([cli,"c4","--in","model.json","--out","out.drawio","--png","out.png","--svg","out.svg","--matrix","out.csv"],install));
 assert.equal(report.quality.renderedGeometryVerified,true);
 assert.equal(report.quality.svgAudits.length,1);
 assert.ok(report.quality.layouts[0].external.some(c=>c.status==="rendered-clear"));
 assert.match(readFileSync(join(install,"out.svg"),"utf8"),/Service A/);
 assert.match(readFileSync(join(install,"out.csv"),"utf8"),/observed/);
 const diff=JSON.parse(run([cli,"c4-import","--in","out.drawio","--out","import.json","--model","import-model.json"],install));
 assert.equal(diff.complete,true);
 writeFileSync(join(install,"smoke.mmd"),'flowchart LR\n A["Alpha"] --> B["$$x^2$$"]');
 const mermaid=JSON.parse(run([cli,"render","smoke.mmd"],install));
 assert.ok(mermaid.width>0&&mermaid.height>0);
 assert.match(readFileSync(join(install,"smoke.svg"),"utf8"),/Alpha/);
 assert.match(readFileSync(join(install,"smoke.svg"),"utf8"),/katex/);
 assert.equal(readFileSync(join(install,"smoke.png")).subarray(0,8).toString("hex"),"89504e470d0a1a0a");
 const audit=JSON.parse(run([npm,"audit","--omit=dev","--audit-level=high","--json"],install));
 assert.equal(audit.metadata.vulnerabilities.total,0);
 console.log("Installed package smoke passed: Mermaid/math, hybrid worker, Draw.io assets, PNG, SVG, CSV, semantic import and dependency audit");
}finally{rmSync(tmp,{recursive:true,force:true});}
