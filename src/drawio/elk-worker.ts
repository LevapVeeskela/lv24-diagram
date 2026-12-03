import { parentPort, workerData } from "node:worker_threads";
import { createRequire } from "node:module";
import type { ELK, ElkNode } from "elkjs/lib/elk-api.js";

try {
  const ELKConstructor=createRequire(import.meta.url)("elkjs/lib/elk.bundled.js") as new()=>ELK;
  const elk=new ELKConstructor();
  const graph=await elk.layout(workerData as ElkNode);
  parentPort!.postMessage({graph});
}catch(error){
  parentPort!.postMessage({error:error instanceof Error?error.message:String(error)});
}
