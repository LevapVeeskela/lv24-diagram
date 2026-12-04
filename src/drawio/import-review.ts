import {z} from "zod";
import {importC4Drawio} from "./c4-import.js";
import {validateModel} from "./c4ppr.js";
import type {C4Edge} from "./c4ppr-types.js";

const decision=z.discriminatedUnion("disposition",[
 z.object({page:z.number().int().min(1).max(12),sourceId:z.string().min(1).max(1024),disposition:z.literal("relationship"),from:z.string().min(1).max(1024),to:z.string().min(1).max(1024),reason:z.string().trim().min(1).max(4000)}).strict(),
 z.object({page:z.number().int().min(1).max(12),sourceId:z.string().min(1).max(1024),disposition:z.literal("not-relationship"),reason:z.string().trim().min(1).max(4000)}).strict()
]);
export const importReviewSchema=z.object({format:z.literal("lv24-import-review-v1"),sourceSha256:z.string().regex(/^[a-f0-9]{64}$/),reviewer:z.string().trim().min(1).max(256),decisions:z.array(decision).max(1000)}).strict();
type Imported=ReturnType<typeof importC4Drawio>;
const key=(p:number,id:string)=>JSON.stringify([p,id]);
export function createImportReviewQueue(imported:Imported){
 return {format:"lv24-import-review-queue-v1",sourceSha256:imported.sourceSha256,originalImportComplete:imported.complete,
  items:imported.unresolvedRelationships.map(u=>{
   const page=imported.document.pages[u.page-1]!;
   const nodes=new Map(page.nodes.map(n=>[n.id,n]));
   return {...u,sourceKnown:!!u.sourceCell&&nodes.has(u.sourceCell),targetKnown:!!u.targetCell&&nodes.has(u.targetCell),reviewable:u.reason!=="missing-id"&&!page.edgeLabels&&!Object.keys(u.metadata).length};
  }),
  decisionTemplate:{format:"lv24-import-review-v1",sourceSha256:imported.sourceSha256,reviewer:"",decisions:[]},
  note:"Human review only. Geometry, missing arrows and empty metadata do not imply endpoints, direction or permissions. Use exact source IDs and provide evidence for each decision."};
}
/** Explicit human decisions extend a projected model, never certify or modify
 * the original import. No ACL, lifecycle or protocol is inferred. */
export function applyImportReview(imported:Imported,input:unknown){
 const manifest=importReviewSchema.parse(input);
 if(manifest.sourceSha256!==imported.sourceSha256)throw new Error("review source hash mismatch");
 const document=structuredClone(imported.document);
 const available=new Map(imported.unresolvedRelationships.map(u=>[key(u.page,u.sourceId),u]));
 if(available.size!==imported.unresolvedRelationships.length)throw new Error("ambiguous unresolved source identifiers");
 const seen=new Set<string>(),accepted:typeof manifest.decisions=[];
 for(const d of manifest.decisions){
  const k=key(d.page,d.sourceId),u=available.get(k);
  if(!u||seen.has(k))throw new Error("unknown or duplicate review decision");
  const p=document.pages[d.page-1]!;
  if(u.reason==="missing-id"||p.edgeLabels)throw new Error("review requires a stable source ID and ordinary edge labels");
  seen.add(k);
  if(d.disposition==="relationship"){
   const ids=new Set(p.nodes.map(n=>n.id));
   if(!ids.has(d.from)||!ids.has(d.to))throw new Error("review endpoints must be existing projected nodes");
   if(u.sourceCell&&ids.has(u.sourceCell)&&u.sourceCell!==d.from||u.targetCell&&ids.has(u.targetCell)&&u.targetCell!==d.to)throw new Error("review contradicts an explicit projected terminal");
   if(p.edges.some(e=>e.sourceId===d.sourceId))throw new Error("review relationship ID already projected");
   if(Object.keys(u.metadata).length)throw new Error("unresolved semantic metadata requires source correction, not a topology-only review");
   const edge:C4Edge={from:d.from,to:d.to,sourceId:d.sourceId,lifecycle:"unknown"};
   p.edges.push(edge);
  }else if(Object.keys(u.metadata).length)throw new Error("cannot dismiss unresolved semantic metadata");
  accepted.push(d);
 }
 for(const p of document.pages)validateModel(p);
 return {document,sourceSha256:imported.sourceSha256,originalImportComplete:imported.complete,reviewer:manifest.reviewer,
  accepted,remaining:imported.unresolvedRelationships.filter(u=>!seen.has(key(u.page,u.sourceId))),
  originalWarnings:imported.warnings,coverage:imported.sourceCoverage,
  note:"Reviewed projection only; original warnings remain authoritative. Review decisions are user-supplied statements, not verified source observations. No access permissions are assigned by this workflow."};
}
