import { Worker } from "node:worker_threads";
import type { C4Model } from "./c4ppr-types.js";
import { boundaryCaptionHeight, boundaryDescriptors, visibleNodes, nodeDimensions, validateModel } from "./c4ppr.js";
import type { Rect } from "./orthogonal.js";
import type { ElkNode } from "elkjs/lib/elk-api.js";

export interface ExternalPlacement {
  nodes: Record<string,Rect>;
  lanes: Record<string,Rect>;
}
export type ElkDirection="RIGHT"|"DOWN";

/** Use ELK for placement, never for bypassing the existing router/quality gate. */
export async function elkPlacement(model:C4Model,direction:ElkDirection,timeoutMs=6000):Promise<ExternalPlacement>{
  validateModel(model);
  if(model.nodes.length>80||model.edges.length>160)throw new Error("ELK candidate limit: 80 nodes / 160 edges");
  const names=[...new Set([...(model.lanes??[]),...model.nodes.flatMap(n=>n.lane?[n.lane]:[]),...(model.laneParents??[]).flatMap(p=>[p.lane,p.parent]),...(model.boundaryMetadata??[]).map(m=>m.lane)])];
  const parents=new Map((model.laneParents??[]).map(p=>[p.lane,p.parent]));
  const opts={"elk.algorithm":"layered","elk.direction":direction,"elk.edgeRouting":"ORTHOGONAL",
    "elk.spacing.nodeNode":"140","elk.layered.spacing.nodeNodeBetweenLayers":"220",
    "elk.spacing.componentComponent":"160","elk.padding":"[top=80,left=70,bottom=70,right=70]",
    "elk.hierarchyHandling":"INCLUDE_CHILDREN","elk.randomSeed":"42"};
  const groups=new Map(names.map((n,i)=>{
    const caption=boundaryCaptionHeight(model,n,280);
    const top=model.boundaryStyle==="footer"?80:Math.max(80,caption+32);
    const bottom=model.boundaryStyle==="footer"?Math.max(70,caption+20):70;
    return [n,{id:"g"+i,children:[],layoutOptions:{...opts,"elk.padding":"[top="+top+",left=70,bottom="+bottom+",right=70]"}} as ElkNode];
  }));
  const root:ElkNode={id:"root",layoutOptions:opts,children:[],edges:[]};
  const realNodes=visibleNodes(model);
  const ids=new Map(realNodes.map((n,i)=>[n.id,"n"+i]));
  const terminals=new Map(ids);
  for(const n of boundaryDescriptors(model))terminals.set(n.id,groups.get(n.lane!)!.id);
  for(const name of names){
    const group=groups.get(name)!;
    const parent=parents.get(name);
    (parent?groups.get(parent)!:root).children!.push(group);
    if(!realNodes.some(n=>n.lane===name)&&!names.some(n=>parents.get(n)===name)){
      // Empty containers still need a visible boundary.
      group.width=280;group.height=200;
    }
  }
  for(const n of realNodes){
    const s=nodeDimensions(model,n);
    (n.lane?groups.get(n.lane)!:root).children!.push({id:ids.get(n.id)!,width:s.w,height:s.h});
  }
  root.edges=model.edges.map((e,i)=>({id:"e"+i,sources:[terminals.get(e.from)!],targets:[terminals.get(e.to)!]}));
  const out=await new Promise<ElkNode>((resolve,reject)=>{
    const worker=new Worker(new URL("./elk-worker.js",import.meta.url),{workerData:root,resourceLimits:{maxOldGenerationSizeMb:256}});
    const timer=setTimeout(()=>{void worker.terminate();reject(new Error("ELK layout timeout"));},timeoutMs);
    const finish=()=>{clearTimeout(timer);void worker.terminate();};
    worker.once("message",(msg:{graph?:ElkNode;error?:string})=>{finish();if(msg.graph)resolve(msg.graph);else reject(new Error(msg.error??"ELK failed"));});
    worker.once("error",e=>{finish();reject(e);});
    worker.once("exit",code=>{clearTimeout(timer);reject(new Error("ELK worker exited: "+code));});
  });
  const result:ExternalPlacement={nodes:Object.create(null),lanes:Object.create(null)};
  const nodeNames=new Map([...ids].map(([name,id])=>[id,name]));
  const groupNames=new Map([...groups].map(([name,g])=>[g.id,name]));
  function visit(g:ElkNode,px:number,py:number){
    const x=px+(g.x??0),y=py+(g.y??0);
    if(g.id!=="root"){
      const w=g.width,h=g.height;
      if(w===undefined||h===undefined||![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)throw new Error("invalid ELK geometry");
      const rect={x,y,w,h};
      const name=nodeNames.get(g.id),lane=groupNames.get(g.id);
      if(name!==undefined)result.nodes[name]=rect;
      else if(lane!==undefined)result.lanes[lane]=rect;
      else throw new Error("unexpected ELK node");
    }
    for(const child of g.children??[])visit(child,x,y);
  }
  visit(out,40,40);
  if(Object.keys(result.nodes).length!==realNodes.length||Object.keys(result.lanes).length!==names.length)throw new Error("ELK dropped cells");
  return result;
}
