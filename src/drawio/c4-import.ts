import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { inferAnnotationTone } from "./annotation-icon.js";
import { SaxesParser } from "saxes";
import { C4PPR_STYLES, validateModel, escapeLabelText, relationshipLayerKey, boundaryLabel } from "./c4ppr.js";
import type { C4Model, C4Document, C4Node, C4Edge, Lifecycle, Evidence, AccessMode, C4BoundaryMetadata } from "./c4ppr-types.js";

const MAX_BYTES=8*1024*1024;
interface Xml { tag:string; attrs:Record<string,string>; children:Xml[]; text:string }
function parseXml(xml:string):Xml {
  if(Buffer.byteLength(xml)>MAX_BYTES)throw new Error("XML exceeds 8 MiB");
  const parser=new SaxesParser({xmlns:false});
  const stack:Xml[]=[];let root:Xml|undefined,count=0;
  parser.on("doctype",()=>{throw new Error("DOCTYPE is forbidden");});
  parser.on("processinginstruction",()=>{throw new Error("processing instructions are forbidden");});
  parser.on("error",e=>{throw e;});
  parser.on("opentag",tag=>{
    if(++count>50000||stack.length>64)throw new Error("XML structure limit exceeded");
    const node:Xml={tag:tag.name,attrs:{...tag.attributes},children:[],text:""};
    if(stack.length)stack[stack.length-1]!.children.push(node);else root=node;
    stack.push(node);
  });
  parser.on("closetag",()=>{stack.pop();});
  const addText=(t:string)=>{if(stack.length)stack[stack.length-1]!.text+=t;};
  parser.on("text",addText);parser.on("cdata",addText);
  parser.write(xml).close();
  if(!root)throw new Error("empty XML");return root;
}
function graphOf(page:Xml):Xml {
  const graph=page.children.find(c=>c.tag==="mxGraphModel");
  if(graph)return graph;
  const encoded=page.text.replace(/\s/g,"");
  if(!encoded||! /^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||encoded.length%4!==0)throw new Error("invalid compressed draw.io page");
  const inflated=inflateRawSync(Buffer.from(encoded,"base64"),{maxOutputLength:MAX_BYTES}).toString("utf8");
  return parseXml(decodeURIComponent(inflated));
}
const referenceStyle=(value:string)=>{
  const map=styleMap(value),tokens=value.split(";");
  if(tokens.includes("ellipse"))map.set("shape","ellipse");
  if(tokens.includes("rounded"))map.set("rounded","1");
  return map;
};
const kinds=Object.keys(C4PPR_STYLES.elements).filter(k=>k!=="business") as C4Node["kind"][];
const lifecycles=Object.keys(C4PPR_STYLES.lifecycle) as Lifecycle[];
const modes:AccessMode[]=["R","W","proposal","ask","deny","EXEC","unknown"];
const evidence:Evidence[]=["observed","proposed","unknown"];
const styleMap=(s:string)=>new Map(s.split(";").filter(p=>p.includes("=")).map(p=>[p.slice(0,p.indexOf("=")),p.slice(p.indexOf("=")+1)]));
function inferKind(style:Map<string,string>):C4Node["kind"]|undefined {
  const fill=style.get("fillColor")?.toLowerCase(),shape=style.get("shape");
  const candidates=kinds.filter(k=>!k.startsWith("annotation")&&!["ext-terminal","ext-file-storage","ext-web-app"].includes(k)).filter(k=>{
    const e=C4PPR_STYLES.elements[k];
    return e.fill.toLowerCase()===fill && (e.shape==="rounded-box"?style.get("rounded")==="1"&&!shape:
      e.shape==="dashed-container"?style.get("container")==="1"&&style.get("dashed")==="1":
      e.shape===shape && ((k==="broker"||k==="ext-broker")?style.get("direction")==="south":k==="db"?style.get("direction")!=="south":true));
  });
  return candidates.length===1?candidates[0]:undefined;
}
interface Warning {page:number;cell?:string;severity:"inferred"|"loss";message:string}
interface UnresolvedRelationship {
  page:number; sourceId:string; reason:"missing-terminal"|"unsupported-terminal"|"unclassified-connection"|"missing-id";
  sourceCell?:string; targetCell?:string; parentCell?:string;
  sourcePoint?:{x:number;y:number}; targetPoint?:{x:number;y:number};
  direction:"explicit-arrow"|"unspecified"; metadata:Record<string,string>;
}
interface Cell {id:string; attrs:Record<string,string>; cell:Xml; raw:Xml}
const textFields={c4Description:"description",c4Summary:"summary",c4Type:"type",c4Technology:"technology",c4Instances:"instances",c4Specifications:"specifications",c4Num:"num"} as const;
const edgeFields={c4DisplayRefId:"displayRef",c4Ref:"ref",c4SourceId:"sourceId",c4Name:"name",c4Technology:"technology",c4Format:"format",c4Route:"route",c4Numbers:"numbers"} as const;

/** Read-only semantic extraction. Original layout and unsupported cell metadata
 * stay in the inventory; this is not a pixel-identical Draw.io editor/importer. */
export function importC4Drawio(xml:string,referenceProfile=false){
  const root=parseXml(xml);
  referenceProfile=referenceProfile&&root.attrs.host!=="lv24-diagram";
  const pages=root.tag==="mxGraphModel"?[root]:root.tag==="mxfile"?root.children.filter(c=>c.tag==="diagram"):[];
  if(!pages.length||pages.length>12)throw new Error("expected 1–12 draw.io pages");
  const warnings:Warning[]=[];let decodedSize=0;
  const sourceCoverage:{page:number;vertices:number;edges:number;boundaryIds:string[];nodeIds:string[];edgeIds:string[];boundaryProxyIds:string[]}[]=[];
  const unresolvedRelationships:UnresolvedRelationship[]=[];
  const inventories: {page:number;graph:Xml}[]=[];
  const models=pages.map((page,i):C4Model=>{
    const pageNo=i+1,graph=page.tag==="mxGraphModel"?page:graphOf(page);
    decodedSize+=Buffer.byteLength(JSON.stringify(graph));
    if(decodedSize>32*1024*1024)throw new Error("decoded document inventory exceeds 32 MiB");
    const warn=(severity:Warning["severity"],message:string,cell?:string)=>warnings.push({page:pageNo,severity,message,...(cell?{cell}:{})});
    const graphRoot=graph.children.find(c=>c.tag==="root");
    if(graph.tag!=="mxGraphModel"||!graphRoot)throw new Error("missing mxGraphModel/root");
    inventories.push({page:pageNo,graph});
    const isLegacy=root.attrs.host==="lv24-diagram";
    const anonymous=new Set<string>();
    const cells:Cell[]=graphRoot.children.flatMap((raw,index)=>{
      const cell=raw.tag==="mxCell"?raw:raw.children.find(c=>c.tag==="mxCell");
      if(!cell){warn("loss","unsupported root child "+raw.tag);return [];}
      const attrs=raw.attrs;
      let id=attrs.id??cell.attrs.id;
      if(!id){
        // Older native exports omitted IDs on legend and number captions.
        // Anonymous IDs are inventory-only and never become semantic IDs.
        if(!isLegacy && !attrs.c4Decoration){warn("loss","cell has no stable id");if(cell.attrs.edge!=="1")return [];}
        id="@anonymous:"+index;anonymous.add(id);
      }
      return [{id,attrs,cell,raw}];
    });
    const byId=new Map<string,Cell>();
    for(const c of cells){if(byId.has(c.id))throw new Error("duplicate draw.io cell id "+c.id);byId.set(c.id,c);}
    const legend=cells.find(c=>/^Легенда · C4-PPR (C2|DD|ACL|FLOW)$/.test(c.attrs.value??""));
    const titleHint=referenceProfile?/(?:^|\s)(C2|DD|ACL|FLOW)$/.exec(page.attrs.name??"")?.[1]:undefined;
    const declaredKind=graph.attrs.c4ViewKind??legend?.attrs.value?.split(" ").at(-1)??titleHint;
    if(!declaredKind||!["C2","DD","ACL","FLOW"].includes(declaredKind))warn("loss","view kind absent or unsupported; C2 used as candidate only");
    if(!graph.attrs.c4ViewKind&&declaredKind)warn("inferred",legend?"view kind recovered from legend":"view kind from page title; verify independently");
    const kind=(["C2","DD","ACL","FLOW"].includes(declaredKind??"")?declaredKind:"C2") as C4Model["kind"];
    const stateValue=graph.attrs.c4State??cells.find(c=>/^View: (AS-IS|TO-BE|unknown)$/.test(c.attrs.value??""))?.attrs.value?.slice(6);
    if(!graph.attrs.c4State&&stateValue)warn("inferred","view state recovered from legend");
    const state=(["AS-IS","TO-BE","unknown"].includes(stateValue??"")?stateValue:"unknown") as NonNullable<C4Model["state"]>;
    const detail=graph.attrs.c4Detail==="compact"?"compact":graph.attrs.c4Detail==="full"?"full":isLegacy&&cells.some(c=>c.attrs.label?.includes("%c4Summary%"))?"compact":undefined;
    const bounds=new Map<string,string>(),names=new Set<string>();
    const roots=new Set(cells.filter(c=>c.cell.tag==="mxCell"&&c.raw===c.cell&&!c.cell.attrs.parent&&c.cell.attrs.vertex!=="1"&&c.cell.attrs.edge!=="1").map(c=>c.id));
    const baseLayers=new Set(cells.filter(c=>c.raw===c.cell&&roots.has(c.cell.attrs.parent??"")&&c.cell.attrs.vertex!=="1"&&c.cell.attrs.edge!=="1").map(c=>c.id));
    const isRoot=(id:string|undefined)=>!id||id==="0"||id==="1"||(referenceProfile&&(roots.has(id)||baseLayers.has(id)));
    const projectedEdges:string[]=[];
    const referenceBoundaries=new Set<string>();
    const boundaryMetadata:C4BoundaryMetadata[]=[];
    const direct=graph.attrs.c4DirectBoundaryEndpoints==="1"||referenceProfile;
    const endpointCells=new Map<string,C4Node>();
    const parseRecord=(v:string,allowed:readonly string[])=>{
      const raw:unknown=JSON.parse(v);
      if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.entries(raw).some(([k,val])=>!allowed.includes(k)||typeof val!=="string"))throw new Error("invalid metadata record");
      return raw as Record<string,string>;
    };
    for(const c of cells){
      const style=referenceStyle(c.cell.attrs.style??"");
      const referenceBoundary=referenceProfile&&c.cell.attrs.vertex==="1"&&Boolean(c.attrs.c4Name)&&style.get("container")==="1"&&style.get("dashed")==="1"&&style.get("fillColor")==="none";
      if(c.attrs.c4Boundary!=="1"&&!(isLegacy&&/^lane_\d+$/.test(c.id)&&c.cell.attrs.vertex==="1")&&!referenceBoundary)continue;
      let name=c.attrs.c4BoundaryName??c.attrs.value??c.attrs.c4Name;
      if(referenceBoundary){
        name=c.attrs.c4Name;
        referenceBoundaries.add(c.id);
        warn("inferred","transparent dashed container projected as boundary",c.id);

        if(name&&names.has(name)){name=name+" ["+c.id+"]";warn("inferred","duplicate boundary name disambiguated by source cell ID",c.id);}
      }
      if(c.attrs.c4BoundaryName&&!c.attrs.c4BoundaryMetadata&&c.attrs.value!==escapeLabelText(c.attrs.c4BoundaryName))warn("loss","boundary display text disagrees with metadata",c.id);
      if(!name||names.has(name)){warn("loss","unnamed or duplicate boundary",c.id);continue;}
      names.add(name);bounds.set(c.id,name);
      if(referenceBoundary){
        const meta:C4BoundaryMetadata={lane:name,sourceId:c.id,name:c.attrs.c4Name!};
        for(const [attr,key] of Object.entries({c4Type:"type",c4Instances:"instances",c4Specifications:"specifications",c4Description:"description"} as const))
          if(c.attrs[attr]!==undefined)Object.assign(meta,{[key]:c.attrs[attr]});
        boundaryMetadata.push(meta);
      }
      if(c.attrs.c4BoundaryMetadata){
        try{
          const meta=parseRecord(c.attrs.c4BoundaryMetadata,["lane","sourceId","name","type","instances","specifications","description"]) as unknown as C4BoundaryMetadata;
          if(meta.lane!==name||referenceBoundary)throw new Error("boundary metadata identity mismatch");
          boundaryMetadata.push(meta);
        }catch{warn("loss","invalid boundary metadata",c.id);}
      }
      if(c.attrs.c4EndpointDescriptor){
        try{
          const n=parseRecord(c.attrs.c4EndpointDescriptor,["id","kind","name","lane","lifecycle","evidence","summary","description","type","technology","instances","specifications"]) as unknown as C4Node;
          if(!direct||n.kind!=="boundary-endpoint"||n.lane!==name||!n.id||!n.name)throw new Error("invalid endpoint descriptor");
          endpointCells.set(c.id,n);
        }catch{warn("loss","invalid direct boundary endpoint descriptor",c.id);}
      }
    }
    const laneParents:{lane:string;parent:string}[]=[];
    for(const [id,lane] of bounds){
      const parent=byId.get(id)!.cell.attrs.parent;
      if(parent&&!isRoot(parent)){
        const p=bounds.get(parent);if(p)laneParents.push({lane,parent:p});else warn("loss","unsupported boundary parent",id);
      }
    }
    const nodes:C4Node[]=[],edges:C4Edge[]=[];
    const layers=new Map<string,number>();
    for(const c of cells)if(c.attrs.c4RelationLayer!==undefined){
      const key=Number(c.attrs.c4RelationLayer);
      if(!Number.isInteger(key)||key<0||key>7||c.id!=="relation_layer_"+key||c.cell.attrs.parent!=="0"||c.cell.attrs.vertex==="1"||c.cell.attrs.edge==="1")warn("loss","invalid relationship layer",c.id);
      else {layers.set(c.id,key);if(c.cell.attrs.visible==="0")warn("loss","hidden relationship layer visibility is not preserved on regeneration",c.id);}
    }
    if(layers.size&&graph.attrs.c4RelationshipLayers!=="1")warn("loss","relationship layers present without declared layer profile");
    const checkMetadata=(c:Cell,known:readonly string[])=>{
      const recognized=[...known,"id","label","placeholders","c4Lifecycle","c4Evidence"];
      const extra=Object.keys(c.attrs).filter(k=>{
        if(recognized.includes(k))return false;
        if(k.startsWith("c4Display")){
          const raw="c4"+k.slice(9);
          if(recognized.includes(raw)&&c.attrs[raw]!==undefined&&escapeLabelText(c.attrs[raw]!)===c.attrs[k])return false;
        }
        return true;
      });
      if(extra.length)warn("loss","unsupported metadata retained in inventory: "+extra.join(", "),c.id);
    };
    const knownDecorations=new Set(["PPR Role","Ext. Role","Application","External system","Component","External Component","Component: Database","Broker","Module","Ext. Module","Deployment Node","Info Object","existing","new","changed","removed","R — read","W — write","W: proposal — outbox","ask — approval required","deny — forbidden","EXEC — execution","unknown — not verified","observed / proposed / unknown"]);
    const lifecycle=(c:Cell)=>{
      const explicit=c.attrs.c4Lifecycle;
      if(explicit&&lifecycles.includes(explicit as Lifecycle))return explicit as Lifecycle;
      if(explicit){warn("loss","unknown lifecycle",c.id);return undefined;}
      const stroke=styleMap(c.cell.attrs.style??"").get("strokeColor")?.toLowerCase();
      const found=lifecycles.find(l=>C4PPR_STYLES.lifecycle[l].toLowerCase()===stroke);
      if(found){warn("inferred","lifecycle from stroke color",c.id);return found;}
      warn("loss","lifecycle not recoverable; inventory retains style",c.id);return referenceProfile?"unknown" as const:undefined;
    };
    const decoration=(c:Cell)=>Boolean(c.attrs.c4Decoration)||Boolean(isLegacy&&legend&&(
      c===legend||knownDecorations.has(c.attrs.value??"")||/^View: (AS-IS|TO-BE|unknown)$/.test(c.attrs.value??"")));
    const captionIds=new Set<string>();
    for(const c of cells){
      if(c.cell.attrs.vertex!=="1"||bounds.has(c.id)||decoration(c)||!c.attrs.c4Name)continue;
      if(anonymous.has(c.id)){warn("loss","semantic node missing stable id",c.id);continue;}
      const explicit=c.attrs.c4Kind;
      const style=referenceProfile?referenceStyle(c.cell.attrs.style??""):styleMap(c.cell.attrs.style??"");
      let nk=explicit?(kinds.includes(explicit as C4Node["kind"])?explicit as C4Node["kind"]:undefined):inferKind(style);
      if(!nk&&!explicit&&referenceProfile){
        if(style.get("shape")==="image"&&!c.attrs.c4Type&&!c.attrs.c4Technology&&!c.attrs.c4Description){
          const tone=inferAnnotationTone(c.cell.attrs.style??"");
          nk=tone==="warning"?"annotation-warning":tone==="info"?"annotation-info":"annotation";
          if(tone)warn("inferred","annotation presentation inferred from dominant icon color",c.id);
          warn("loss","original annotation artwork retained in inventory; native annotation substituted",c.id);
        }else if(style.get("shape")?.startsWith("stencil(")&&style.get("fillColor")?.toLowerCase()==="#adb8c7"){
          const type=c.attrs.c4Type?.trim().toLowerCase();
          nk=type==="terminal"?"ext-terminal":type==="file storage"?"ext-file-storage":type==="web app"?"ext-web-app":undefined;
          if(nk)warn("loss","custom stencil artwork retained in inventory; native equivalent substituted",c.id);
        }
      }
      if(!nk){warn("loss","unrecognized node kind; kept in inventory only",c.id);continue;}
      if(!explicit)warn("inferred","node kind from catalog shape/color or explicit reference type",c.id);
      if(c.id==="0"||c.id==="1"||/^lane_\d+$|^edge_\d+$/.test(c.id)){warn("loss","reserved C4 node ID",c.id);continue;}
      const n:C4Node={id:c.id,kind:nk,name:c.attrs.c4Name};
      for(const [attr,key] of Object.entries(textFields))if(c.attrs[attr])Object.assign(n,{[key]:c.attrs[attr]});
      const l=lifecycle(c);if(l)n.lifecycle=l;
      if(c.attrs.c4Evidence){if(evidence.includes(c.attrs.c4Evidence as Evidence))n.evidence=c.attrs.c4Evidence as Evidence;else warn("loss","unknown node evidence",c.id);}
      const parent=c.cell.attrs.parent;
      if(parent&&!isRoot(parent)){
        const lane=bounds.get(parent);if(lane)n.lane=lane;else warn("loss","node parent not representable as boundary",c.id);
      }
      if(!n.num&&isLegacy){
        const g=c.cell.children.find(x=>x.tag==="mxGeometry")?.attrs;
        const matches=g?cells.filter(x=>{
          if(x.cell.attrs.parent!==parent||x.cell.attrs.vertex!=="1"||x.attrs.c4Name||bounds.has(x.id)||decoration(x))return false;
          const p=x.cell.children.find(t=>t.tag==="mxGeometry")?.attrs;
          return p&&x.attrs.value&&p.x!==undefined&&p.y!==undefined&&Number(p.x)===Number(g.x)-6&&Number(p.y)===Number(g.y)-18&&p.height==="16";
        }):[];
        if(matches.length===1){n.num=matches[0]!.attrs.value;captionIds.add(matches[0]!.id);warn("inferred","legacy number badge from exact geometry",c.id);}
      }
      if(c.attrs.link){
        const prefix="data:page/id,";
        const target=c.attrs.link.startsWith(prefix)?pages.findIndex(p=>p.attrs.id===c.attrs.link!.slice(prefix.length)):-1;
        if(target>=0)n.pageLink=target+1;else warn("loss","unsupported or unresolved page link; retained in inventory",c.id);
      }
      checkMetadata(c,["c4Name","c4Kind","link",...Object.keys(textFields)]);
      nodes.push(n);
    }
    const originalNodeIds=new Set(nodes.map(n=>n.id));
    for(const [cell,n] of endpointCells){
      if(nodes.some(x=>x.id===n.id)){warn("loss","duplicate direct boundary endpoint identity",cell);endpointCells.delete(cell);}
      else nodes.push(n);
    }
    const boundaryProxyIds=new Set<string>();
    // A named boundary may itself be a relationship endpoint. The editable
    // model needs a proxy vertex, explicitly labelled as such. Never route to
    // an arbitrary child or imply a host/service/network port.
    if(referenceProfile){
      const available=(id:string|undefined)=>id!==undefined&&(originalNodeIds.has(id)||bounds.has(id));
      for(const c of cells)if(c.cell.attrs.edge==="1"&&available(c.cell.attrs.source)&&available(c.cell.attrs.target)){
        for(const id of [c.cell.attrs.source!,c.cell.attrs.target!]){
          if(!bounds.has(id)||boundaryProxyIds.has(id))continue;
          if(id==="0"||id==="1"||/^lane_\d+$|^edge_\d+$|^relation_layer_[0-7]$/.test(id)){
            warn("loss","boundary endpoint ID reserved; no proxy created",id);continue;
          }
          const source=byId.get(id)!;
          const name=source.attrs.c4Name??source.attrs.c4BoundaryName??source.attrs.value??bounds.get(id)!;
          nodes.push({id,kind:"boundary-endpoint",name,lane:bounds.get(id)!,lifecycle:"unknown",
            summary:"Boundary endpoint proxy",description:"Projection of a connection to the boundary itself; not an additional deployed node."});
          boundaryProxyIds.add(id);
          warn("inferred","boundary endpoint represented by a logical descriptor",id);
        }
      }
    }
    const nodeIds=new Set(nodes.map(n=>n.id));
    const recordUnresolved=(c:Cell,reason:UnresolvedRelationship["reason"])=>{
      const a=c.cell.attrs,style=referenceStyle(a.style??"");
      const geometry=c.cell.children.find(x=>x.tag==="mxGeometry");
      const point=(key:string)=>{
        const p=geometry?.children.find(x=>x.tag==="mxPoint"&&x.attrs.as===key)?.attrs;
        if(!p||p.x===undefined||p.y===undefined)return undefined;
        const x=Number(p.x),y=Number(p.y);
        return Number.isFinite(x)&&Number.isFinite(y)?{x,y}:undefined;
      };
      const sourcePoint=point("sourcePoint"),targetPoint=point("targetPoint");
      unresolvedRelationships.push({page:pageNo,sourceId:c.id,reason,
        ...(a.source?{sourceCell:a.source}:{}),...(a.target?{targetCell:a.target}:{}),...(a.parent?{parentCell:a.parent}:{}),
        ...(sourcePoint?{sourcePoint}:{}),...(targetPoint?{targetPoint}:{}),
        direction:style.get("endArrow")==="classicThin"?"explicit-arrow":"unspecified",
        metadata:Object.fromEntries(Object.entries(c.attrs).filter(([key])=>Object.hasOwn(edgeFields,key)||["c4Access","c4Evidence","c4Restriction","c4Interaction"].includes(key)))});
    };
    for(const c of cells){
      if(c.cell.attrs.edge!=="1")continue;
      if(anonymous.has(c.id)){warn("loss","semantic edge missing stable id",c.id);recordUnresolved(c,"missing-id");continue;}
      const rawSource=c.cell.attrs.source,rawTarget=c.cell.attrs.target;
      const source=rawSource?endpointCells.get(rawSource)?.id??rawSource:undefined;
      const target=rawTarget?endpointCells.get(rawTarget)?.id??rawTarget:undefined;
      if(!source||!target||!nodeIds.has(source)||!nodeIds.has(target)){warn("loss","edge endpoint missing or unsupported",c.id);recordUnresolved(c,!source||!target?"missing-terminal":"unsupported-terminal");continue;}
      const c4=Object.keys(c.attrs).some(k=>k.startsWith("c4"));
      const plainReferenceEdge=referenceProfile&&!c4&&!c.attrs.value&&referenceStyle(c.cell.attrs.style??"").get("endArrow")==="classicThin";
      if(!c4&&!plainReferenceEdge){warn("loss","non-C4 edge; retained in inventory only",c.id);recordUnresolved(c,"unclassified-connection");continue;}
      if(plainReferenceEdge)warn("inferred","unlabelled directed connection; no ACL inferred",c.id);
      const e:C4Edge={from:source,to:target,...(referenceProfile?{sourceId:c.id}:{})};
      for(const [attr,key] of Object.entries(edgeFields))if(c.attrs[attr])Object.assign(e,{[key]:c.attrs[attr]});
      if(graph.attrs.c4EdgeLabels==="reference"&&c.attrs.label!=="<b>"+e.displayRef+"</b>")warn("loss","reference label disagrees with metadata",c.id);
      const l=lifecycle(c);if(l)e.lifecycle=l;
      if(c.attrs.c4Interaction){
        if(["sync","async","conditional"].includes(c.attrs.c4Interaction))e.interaction=c.attrs.c4Interaction as NonNullable<C4Edge["interaction"]>;
        else warn("loss","unknown interaction",c.id);
      }
      if(c.attrs.c4Access){
        const a=c.attrs.c4Access.split(" / ").map(x=>x==="W: proposal"?"proposal":x) as AccessMode[];
        if(a.every(m=>modes.includes(m))&&evidence.includes(c.attrs.c4Evidence as Evidence))e.access={modes:a,evidence:c.attrs.c4Evidence as Evidence,...(c.attrs.c4Restriction?{restriction:c.attrs.c4Restriction}:{})};
        else warn("loss","invalid access or evidence; no permission inferred",c.id);
      }
      if(c4)checkMetadata(c,[...Object.keys(edgeFields),"c4Interaction","c4Access","c4Restriction","c4LabelPlacement"]);
      if(graph.attrs.c4RelationshipLayers==="1"&&layers.get(c.cell.attrs.parent??"")!==relationshipLayerKey(e))
        warn("loss","relationship layer disagrees with semantic categories",c.id);
      edges.push(e);projectedEdges.push(c.id);
    }
    for(const c of cells){
      if(isRoot(c.id)||nodeIds.has(c.id)||bounds.has(c.id)||c.cell.attrs.edge==="1"||decoration(c)||captionIds.has(c.id)||layers.has(c.id))continue;
      warn("loss","unmapped cell retained in inventory",c.id);
    }
    if(!nodes.length)warn("loss","no recognized C4 nodes");
    sourceCoverage.push({page:pageNo,vertices:cells.filter(c=>c.cell.attrs.vertex==="1").length,edges:cells.filter(c=>c.cell.attrs.edge==="1").length,boundaryIds:[...bounds.keys()],nodeIds:[...originalNodeIds],edgeIds:projectedEdges,boundaryProxyIds:[...boundaryProxyIds]});
    const allGrouped=nodes.every(n=>n.lane!==undefined);
    const result:C4Model={title:page.attrs.name??"Imported page "+pageNo,kind,state,...(graph.attrs.c4PageId!==undefined?{pageId:graph.attrs.c4PageId}:{}),...(graph.attrs.c4Layout==="corporate"?{layout:"corporate" as const}:{}),...(graph.attrs.c4NodeSizing==="adaptive"?{nodeSizing:"adaptive" as const}:{}),...(graph.attrs.c4ContrastText==="1"?{contrastText:true}:{}),...(graph.attrs.c4RasterScale==="native"?{rasterScale:"native" as const}:{}),...(graph.attrs.c4RelationshipLayers==="1"?{relationshipLayers:true}:{}),...(graph.attrs.c4BoundaryStyle==="footer"||referenceProfile&&referenceBoundaries.size?{boundaryStyle:"footer" as const}:{}),...(direct?{directBoundaryEndpoints:true}:{}),...(boundaryMetadata.length?{boundaryMetadata}:{}),...(detail?{detail}:{}),...(graph.attrs.c4EdgeLabels==="reference"?{edgeLabels:"reference" as const}:{}),nodes,edges,
      ...(allGrouped&&bounds.size?{lanes:[...bounds.values()]}:{}),...(laneParents.length?{laneParents}:{})};
    // Empty boundaries in mixed root/group models may not be representable in
    // the existing lane contract. Report that fact instead of claiming fidelity.
    const represented=new Set([...nodes.flatMap(n=>n.lane?[n.lane]:[]),...laneParents.flatMap(p=>[p.lane,p.parent])]);
    if(!allGrouped&&[...bounds.values()].some(n=>!represented.has(n)))warn("loss","empty boundary in mixed grouped/root model");
    for(const [id,lane] of bounds){
      const c=byId.get(id)!;
      if(c.attrs.c4BoundaryMetadata&&c.attrs.value!==boundaryLabel(result,lane))warn("loss","boundary caption disagrees with metadata",id);
    }
    try{validateModel(result);}catch(e){warn("loss","model validation: "+(e instanceof Error?e.message:String(e)));}
    return result;
  });
  const ids=models.flatMap(p=>p.pageId?[p.pageId]:[]);
  if(new Set(ids).size!==ids.length)warnings.push({page:0,severity:"loss",message:"duplicate pageId in document"});
  const document:C4Document={title:root.attrs.c4DocumentTitle??root.attrs.name??models[0]!.title,pages:models};
  return {document,warnings,complete:!warnings.some(w=>w.severity==="loss"),sourceSha256:createHash("sha256").update(xml).digest("hex"),inventory:inventories,sourceCoverage,unresolvedRelationships};
}
