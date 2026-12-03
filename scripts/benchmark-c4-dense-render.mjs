import { performance } from "node:perf_hooks";
import { splitC4 } from "../dist/src/drawio/c4-split.js";
import { prepareC4Document } from "../dist/src/drawio/c4-export.js";
const n=100;
const model={title:"Synthetic dense",kind:"C2",detail:"compact",layoutEngine:"hybrid",layoutBudget:12,contrastText:true,rasterScale:"native",
 nodes:Array.from({length:n},(_,i)=>({id:"n"+i,kind:"component",name:"Service "+i,lane:"Zone "+Math.floor(i/10)})),
 edges:Array.from({length:n},(_,i)=>[1,3,7,11,19].map((d,j)=>({from:"n"+i,to:"n"+((i+d)%n),ref:"E"+i+"-"+j}))).flat()};
const pages=splitC4(model,{maxNodes:18,maxEdges:24}).documents.flatMap(d=>d.pages);
const sample=[...new Set([0,Math.floor(pages.length/2),pages.length-1])];
for(const i of sample){
 const page=pages[i],start=performance.now();
 try{
   const result=await prepareC4Document(page,true,true);
   console.log(JSON.stringify({page:i+1,totalPages:pages.length,nodes:page.nodes.length,edges:page.edges.length,ms:Math.round(performance.now()-start),status:result.quality.status,
      metrics:result.quality.layouts[0].actual,variant:result.quality.layouts[0].variant,scale:result.quality.layouts[0].viewerScale}));
 }catch(e){console.log(JSON.stringify({page:i+1,totalPages:pages.length,nodes:page.nodes.length,edges:page.edges.length,ms:Math.round(performance.now()-start),status:"rejected",reason:String(e.message).slice(0,2000)}));}
}
