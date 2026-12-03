import { performance } from "node:perf_hooks";
import { splitC4 } from "../dist/src/drawio/c4-split.js";
import { refineC4 } from "../dist/src/drawio/c4-refine.js";
const n=100;
const model={title:"Synthetic dense",kind:"C2",detail:"compact",layoutEngine:"hybrid",layoutBudget:12,contrastText:true,rasterScale:"native",
 nodes:Array.from({length:n},(_,i)=>({id:"n"+i,kind:"component",name:"Service "+i,lane:"Zone "+Math.floor(i/10)})),
 edges:Array.from({length:n},(_,i)=>[1,3,7,11,19].map((d,j)=>({from:"n"+i,to:"n"+((i+d)%n),ref:"E"+i+"-"+j}))).flat()};
const pages=splitC4(model,{maxNodes:18,maxEdges:24}).documents.flatMap(d=>d.pages);
for(const i of process.argv.includes("--all")?pages.map((_,i)=>i):[0,Math.floor(pages.length/2),pages.length-1]){
 const start=performance.now(),r=await refineC4(pages[i],{maxNodes:18,maxEdges:24,maxCrossings:8,maxChecks:25});
 console.log(JSON.stringify({sourcePage:i+1,totalSourcePages:pages.length,complete:r.complete,checks:r.checks,subdivisions:r.subdivisions,
  coverage:r.coverage,maxAcceptedCrossings:Math.max(0,...r.pages.filter(p=>p.status==="accepted").map(p=>p.crossings)),statuses:r.pages.map(p=>p.status),ms:Math.round(performance.now()-start)}));
 if(!r.complete)process.exitCode=1;
}
