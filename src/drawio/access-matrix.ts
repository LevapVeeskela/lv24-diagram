import { c4Pages } from "./c4ppr.js";
import type { C4Document, C4Model } from "./c4ppr-types.js";

/** Keep one row per relationship per view. No access metadata means unknown,
 * not denied or permitted. Cross-view references are not silently merged. */
export function buildRelationshipMatrix(model:C4Document|C4Model) {
  return c4Pages(model).flatMap((page,i)=>{
    const nodes=new Map(page.nodes.map(n=>[n.id,n.name]));
    return page.edges.map((e,j)=>({
      page:i+1,view:page.title,state:page.state??"unknown",ref:e.ref??`edge_${j+1}`,
      sourceId:e.from,source:nodes.get(e.from)??e.from,targetId:e.to,target:nodes.get(e.to)??e.to,
      purpose:e.name??e.numbers??"",protocol:e.technology??"",format:e.format??"",route:e.route??"",
      interaction:e.interaction??"",access:e.access?.modes.map(m=>m==="proposal"?"W: proposal":m).join(" / ")??"unknown",
      evidence:e.access?.evidence??"unknown",restriction:e.access?.restriction??""
    }));
  });
}
type MatrixRow=ReturnType<typeof buildRelationshipMatrix>[number];
const columns:readonly (keyof MatrixRow)[]=["page","view","state","ref","sourceId","source","targetId","target","purpose","protocol","format","route","interaction","access","evidence","restriction"];
function cell(value:string|number):string {
  let s=String(value);
  // Prevent spreadsheet formula execution while preserving unmodified JSON rows.
  if(/^[\s\uFEFF]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
}
export function relationshipMatrixCsv(model:C4Document|C4Model):string {
  return "\uFEFF"+[columns.map(cell).join(";"),...buildRelationshipMatrix(model).map(row=>columns.map(k=>cell(row[k])).join(";"))].join("\r\n")+"\r\n";
}
