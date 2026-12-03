import { performance } from "node:perf_hooks";
import { splitC4 } from "../dist/src/drawio/c4-split.js";
import { buildC4Candidates } from "../dist/src/drawio/c4ppr.js";

for (const n of [100,250,500]) {
  const model={title:"Synthetic dense",kind:"C2",detail:"compact",layoutBudget:1,
    nodes:Array.from({length:n},(_,i)=>({id:"n"+i,kind:"component",name:"Service "+i,lane:"Zone "+Math.floor(i/10)})),
    edges:Array.from({length:n},(_,i)=>[1,3,7,11,19].map((d,j)=>({from:"n"+i,to:"n"+((i+d)%n),ref:"E"+i+"-"+j}))).flat()};
  const start=performance.now(),r=splitC4(model,{maxNodes:18,maxEdges:24});
  const splitMs=Math.round(performance.now()-start);
  const pages=r.documents.flatMap(d=>d.pages);
  // Sample the first/middle/last pages; never claim the whole corpus rendered.
  const sampled=[...new Set([0,Math.floor(pages.length/2),pages.length-1])].map(i=>{
    const start=performance.now();
    try {const result=buildC4Candidates(pages[i]);return {page:i+1,ms:Math.round(performance.now()-start),status:"estimated-clear",metrics:result.candidates[0].metrics};}
    catch(e){return {page:i+1,ms:Math.round(performance.now()-start),status:"rejected",reason:e.message};}
  });
  console.log(JSON.stringify({nodes:n,edges:model.edges.length,pages:r.coverage.pages,volumes:r.coverage.volumes,
    duplicateNodes:r.coverage.duplicatedNodeInstances,splitMs,coverage:r.coverage.edgePages.length===model.edges.length,sampled}));
}
