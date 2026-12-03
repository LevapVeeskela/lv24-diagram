import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { buildC4Candidates } from "../dist/src/drawio/c4ppr.js";

function runCase(n) {
  const model={title:"Synthetic "+n,kind:"C2",detail:"compact",layoutBudget:1,
    nodes:Array.from({length:n},(_,i)=>({id:"n"+i,kind:"component",name:"Service "+i,lane:"Zone "+Math.floor(i/10)})),
    edges:Array.from({length:n-1},(_,i)=>({from:"n"+i,to:"n"+(i+1),name:"Call"}))};
  const start=performance.now();
  try {
    const result=buildC4Candidates(model), selected=result.candidates[0];
    return {nodes:n,edges:n-1,ms:Math.round(performance.now()-start),status:"estimated-clear",metrics:selected.metrics};
  } catch(error) {
    return {nodes:n,edges:n-1,ms:Math.round(performance.now()-start),status:"rejected",reason:String(error.message??error)};
  }
}
if(process.argv[2]==="--case") {
  console.log(JSON.stringify(runCase(Number(process.argv[3]))));
} else {
  const sizes=process.argv.slice(2).map(Number);
  for(const n of sizes.length?sizes:[100,250,500]) {
    if(!Number.isInteger(n)||n<2||n>500)throw new Error("size must be 2–500");
    const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),"--case",String(n)],{encoding:"utf8",timeout:15000,windowsHide:true});
    if(child.error||child.status!==0)console.log(JSON.stringify({nodes:n,status:child.error?.code==="ETIMEDOUT"?"timeout":"error",reason:child.error?.message??child.stderr}));
    else console.log(child.stdout.trim());
  }
}
