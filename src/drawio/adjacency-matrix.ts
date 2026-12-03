import {mkdtemp,readFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {validateModel} from "./c4ppr.js";
import {renderDrawioPng} from "./render.js";
import type {C4Model} from "./c4ppr-types.js";
const shortName=(v:string)=>{
 const text=v.replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim(),chars=Array.from(text);
 let units=0,end=0;for(const c of chars){units+=c.codePointAt(0)!>127?2:1;if(units>30)break;end++;}
 return chars.slice(0,end).join("")+(end<chars.length?"…":"");
};
const esc=(v:string)=>v.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("\r","&#13;").replaceAll("\n","&#10;").replaceAll("\t","&#9;");
/** Separate topology view, not a C4 node-link diagram or ACL inference. */
export function buildAdjacencyMatrix(model:C4Model){
 validateModel(model);
 if(!model.nodes.length||model.nodes.length>80||model.edges.length>2500)throw new Error("adjacency matrix supports 1-80 nodes and at most 2500 relationships");
 if(model.nodes.some(n=>n.pageLink!==undefined))throw new Error("matrix input must be an architectural view, not a navigation page");
 const nodes=model.nodes.map((n,i)=>({key:"N"+String(i+1).padStart(3,"0"),node:structuredClone(n)}));
 const byId=new Map(nodes.map((n,i)=>[n.node.id,i]));
 const pairs=new Map<string,{row:number;column:number;indices:number[]}>();
 model.edges.forEach((e,i)=>{
  const row=byId.get(e.from)!,column=byId.get(e.to)!,key=row+":"+column;
  const p=pairs.get(key)??{row,column,indices:[]};p.indices.push(i);pairs.set(key,p);
 });
 const cells=[...pairs.values()].sort((a,b)=>a.row-b.row||a.column-b.column).map((p,i)=>({...p,key:"M"+String(i+1).padStart(4,"0")}));
 const cw=60,ch=30,left=340,top=126,w=left+nodes.length*cw+40,h=top+nodes.length*ch+40;
 const lines=['<mxfile host="lv24-matrix">','  <diagram id="matrix" name="Directed adjacency matrix">','    <mxGraphModel grid="0" page="1" pageScale="1" pageWidth="'+w+'" pageHeight="'+h+'"><root>','<mxCell id="0"/><mxCell id="1" parent="0"/>'];
 const expected:{id:string;value:string}[]=[];
 const vertex=(id:string,value:string,x:number,y:number,width:number,height:number,style:string,check=false)=>{
  lines.push('<mxCell id="'+id+'" value="'+esc(value)+'" vertex="1" parent="1" style="html=0;rounded=0;align=center;verticalAlign=middle;fontSize=12;fontColor=#172B4D;'+style+'"><mxGeometry x="'+x+'" y="'+y+'" width="'+width+'" height="'+height+'" as="geometry"/></mxCell>');
  if(check)expected.push({id,value});
 };
 vertex("title","Directed topology matrix | rows = source, columns = target",left,12,Math.max(500,nodes.length*cw),30,"strokeColor=none;fillColor=none;align=left;fontStyle=1;",true);
 vertex("subtitle","Empty = no recorded relationship, not denied access. Cell codes resolve in registry.",left,70,Math.max(680,nodes.length*cw),25,"strokeColor=none;fillColor=none;align=left;",true);
 vertex("model_title",shortName(model.title),left,44,Math.max(680,nodes.length*cw),25,"strokeColor=none;fillColor=none;align=left;",true);
 // One background grid cell per pair position. Only occupied cells have text.
 for(let row=0;row<nodes.length;row++)for(let col=0;col<nodes.length;col++)vertex("grid_"+row+"_"+col,"",left+col*cw,top+row*ch,cw,ch,"strokeColor=#DFE5ED;fillColor=#FFFFFF;");
 nodes.forEach(({key,node},i)=>{
  vertex("row_"+i,key+"  "+shortName(node.name),20,top+i*ch,left-20,ch,"fillColor=#E8F1FA;strokeColor=#B7C9DC;fontStyle=1;align=left;spacingLeft=8;",true);
  vertex("col_"+i,key,left+i*cw,top-30,cw,30,"fillColor=#E8F1FA;strokeColor=#B7C9DC;fontStyle=1;",true);
 });
 cells.forEach(p=>vertex("pair_"+p.row+"_"+p.column,p.key,left+p.column*cw,top+p.row*ch,cw,ch,"fillColor=#C5DEF5;strokeColor=#759FC5;fontStyle=1;",true));
 lines.push("</root></mxGraphModel></diagram></mxfile>");
 const indices=cells.flatMap(p=>p.indices).sort((a,b)=>a-b);
 if(indices.length!==model.edges.length||indices.some((v,i)=>v!==i))throw new Error("matrix coverage mismatch");
 return {xml:lines.join("\n"),expected,canvas:{width:Math.max(w,left+720),height:h},registry:{format:"lv24-directed-adjacency-v1",title:model.title,kind:model.kind,nodes,cells,model:structuredClone(model),note:"Rows are sources; columns are targets. Empty is no recorded relation, not denied access. Each cell lists all original relationship indices."},coverage:{nodes:nodes.length,relationships:indices.length,occupiedCells:cells.length}};
}
export async function prepareAdjacencyMatrix(model:C4Model){
 const matrix=buildAdjacencyMatrix(model),dir=await mkdtemp(join(tmpdir(),"lv24-matrix-"));
 try{
  const png=join(dir,"matrix.png"),svg=join(dir,"matrix.svg");
  const audit=await renderDrawioPng(matrix.xml,png,{svgOut:svg,viewportWidth:Math.max(2200,matrix.canvas.width+60),viewportHeight:Math.max(1400,matrix.canvas.height+60),minScale:.99,expectedMatrix:matrix.expected});
  if(!audit.matrixAudit?.verified)throw new Error("matrix render audit missing");
  return {...matrix,audit,png:await readFile(png),svg:await readFile(svg,"utf8")};
 }finally{await rm(dir,{recursive:true,force:true});}
}
