import {relationshipRegistry} from "./relationship-registry.js";
import { splitC4, type SplitOptions } from "./c4-split.js";
import { chromiumAvailable } from "./render.js";
import { prepareC4Document } from "./c4-export.js";
import { importC4Drawio } from "./c4-import.js";
import { diffC4 } from "./c4-diff.js";
import { combineC4Pages } from "./c4ppr.js";
import type { C4Model,C4Document } from "./c4ppr-types.js";

export interface RefineOptions extends Omit<SplitOptions,"includeOverview"> {
  maxCrossings?:number;
  maxChecks?:number;
  verifySvg?:boolean;
  verifyRoundTrip?:boolean;
  trySingle?:boolean;
  fallbackLayoutBudget?:number;
}
interface Pending {model:C4Model;indices:number[];single?:boolean}
interface Checked extends Pending {
  status:"accepted"|"rejected"|"unchecked";
  crossings?:number;
  reason?:string;
  xml?:string;
}
/** Actual render-driven refinement. Each source relationship survives exactly
 * once. Exhausting the evaluation budget never implies acceptance. */
export async function refineC4(source:C4Model,options:RefineOptions={}){
  const maxCrossings=options.maxCrossings??8,maxChecks=options.maxChecks??40;
  const verifySvg=options.verifySvg??false,verifyRoundTrip=options.verifyRoundTrip??false;
  if(!Number.isInteger(maxCrossings)||maxCrossings<0||maxCrossings>200||!Number.isInteger(maxChecks)||maxChecks<1||maxChecks>200)
    throw new Error("refinement limits: maxCrossings 0-200; maxChecks 1-200");
  if(options.fallbackLayoutBudget!==undefined&&(!Number.isInteger(options.fallbackLayoutBudget)||options.fallbackLayoutBudget<1||options.fallbackLayoutBudget>22))throw new Error("invalid fallback layout budget");
  const initial=splitC4(source,options);
  if(!chromiumAvailable())throw new Error("Chromium is required for actual render-driven refinement");
  const partitions:Pending[]=initial.documents.flatMap(d=>d.pages).map((model,i)=>({model:{...model,quality:"strict" as const,...(options.fallbackLayoutBudget!==undefined?{layoutBudget:options.fallbackLayoutBudget}:{})},indices:initial.navigation[i]!.edgeIndices}));
  const pending:Pending[]=options.trySingle?[{model:{...source,quality:"strict"},indices:source.edges.map((_,i)=>i),single:true}]:[...partitions];
  const finished:Checked[]=[];
  let checks=0,subdivisions=0;
  let singleAccepted:boolean|undefined;
  const attempts:{edges:number;nodes:number;crossings?:number;reason?:string;accepted:boolean}[]=[];
  while(pending.length){
    const item=pending.shift()!;
    if(checks>=maxChecks){finished.push({...item,status:"unchecked",reason:"render evaluation budget exhausted"});continue;}
    checks++;
    let crossings:number|undefined,reason:string|undefined;
    try{
      const result=await prepareC4Document({...item.model,quality:"strict"},true,verifySvg,{maxCrossings});
      crossings=result.quality.layouts[0]?.actual?.crossings;
      if(result.quality.renderedGeometryVerified&&result.quality.status==="rendered-clear"&&crossings!==undefined&&crossings<=maxCrossings){
        if(verifyRoundTrip){
          const imported=importC4Drawio(result.xml),round=imported.document.pages[0]!;
          const diff=diffC4(item.model,round);
          const valid=imported.complete&&Object.values(diff.summary).every(v=>!v.added&&!v.removed&&!v.changed);
          // diffC4 intentionally ignores lifecycle for change overlays. Here it
          // is part of preservation, including explicit unknown values.
          const nodes=new Map(round.nodes.map(n=>[n.id,n]));
          const sameLife=item.model.nodes.every(n=>n.lifecycle===undefined||nodes.get(n.id)?.lifecycle===n.lifecycle)&&
            item.model.edges.every((e,i)=>e.lifecycle===undefined||round.edges[i]?.lifecycle===e.lifecycle);
          const sameRefs=item.model.edges.every((e,i)=>e.displayRef===round.edges[i]?.displayRef);
          if(!valid||!sameLife||!sameRefs)throw new Error("semantic round-trip verification failed");
        }
        attempts.push({edges:item.indices.length,nodes:item.model.nodes.length,crossings,accepted:true});
        if(item.single)singleAccepted=true;
        finished.push({...item,status:"accepted",crossings,xml:result.xml});continue;
      }
      reason="rendered quality or crossing limit not met";
    }catch(error){reason=error instanceof Error?error.message:String(error);}
    attempts.push({edges:item.indices.length,nodes:item.model.nodes.length,...(crossings!==undefined?{crossings}:{}),reason,accepted:false});
    if(item.single){singleAccepted=false;pending.unshift(...partitions);continue;}
    // Strictly decrease edge count, or node count for an edge-free page.
    if(item.model.edges.length>1||item.model.nodes.length>2){
      const split=splitC4(item.model,{maxNodes:item.model.edges.length>1?Math.max(2,item.model.nodes.length):Math.max(2,Math.ceil(item.model.nodes.length/2)),
        maxEdges:Math.max(1,Math.ceil(item.model.edges.length/2))});
      const children=split.documents.flatMap(d=>d.pages).map((model,i)=>({model,indices:split.navigation[i]!.edgeIndices.map(j=>item.indices[j]!)}));
      if(children.length>1){subdivisions++;pending.unshift(...children);continue;}
    }
    finished.push({...item,status:"rejected",...(crossings!==undefined?{crossings}:{}),reason});
  }
  const edgeIndices=finished.flatMap(p=>p.indices).sort((a,b)=>a-b);
  const nodes=new Set(finished.flatMap(p=>p.model.nodes.map(n=>n.id)));
  if(edgeIndices.length!==source.edges.length||edgeIndices.some((x,i)=>x!==i)||nodes.size!==source.nodes.length)throw new Error("refinement coverage mismatch");
  const pages=finished.map(p=>p.model);
  const documents:C4Document[]=[],verifiedVolumes:{volume:number;xml:string}[]=[];
  for(let i=0;i<pages.length;i+=12){
    const volume=Math.floor(i/12)+1,title=source.title+" - refined volume "+volume;
    documents.push({title,pages:pages.slice(i,i+12)});
    const group=finished.slice(i,i+12);
    if(group.every(p=>p.status==="accepted"&&p.xml))verifiedVolumes.push({volume,xml:combineC4Pages(group.map(p=>p.xml!),true,title)});
  }
  const complete=finished.every(p=>p.status==="accepted");
  return {documents,verifiedVolumes,...(source.edgeLabels==="reference"?{registry:relationshipRegistry(source)}:{}),complete,checks,subdivisions,...(options.trySingle?{singleAccepted:singleAccepted??false}:{}),maxCrossings,maxChecks,verifySvg,verifyRoundTrip,attempts,
    coverage:{nodes:nodes.size,edges:edgeIndices.length,pages:pages.length,initialPages:initial.coverage.pages,
      nodeInstances:pages.reduce((n,p)=>n+p.nodes.length,0),initialNodeInstances:initial.coverage.nodeInstances},
    pages:finished.map((p,i)=>({page:i+1,volume:Math.floor(i/12)+1,localPage:i%12+1,nodeIds:p.model.nodes.map(n=>n.id),edgeIndices:p.indices,status:p.status,
      ...(p.crossings!==undefined?{crossings:p.crossings}:{}),...(p.reason?{reason:p.reason}:{})})),
    note:"Accepted XML is the actual audited candidate. Unchecked/rejected pages are retained for coverage, not certified. Crossing threshold is a configurable readability proxy."};
}
