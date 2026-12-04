/**
 * Corporate C4-PPR notation → draw.io XML emitter.
 *
 * The built-in catalog (palette, shapes, attribute sets) is derived from the
 * element library and custom color schema. Reference fixtures live in
 * `test/fixtures/c4-ppr/` and are never loaded at runtime, never committed
 * (corporate content — see docs/plans/2026-12-03-c4-ppr-spec.md).
 *
 * Notation rules enforced here:
 * - fill color = element class; stroke color = lifecycle
 *   (existing/new/changed/removed);
 * - nodes and edges are `object` cells with `placeholders="1"`, `metaEdit=1`
 *   and `c4*` attributes; the label is HTML with `%c4Name%`-style placeholders
 *   and is never filled with literal values (values live in the attributes);
 * - output is fully deterministic (stable order, no Date/random).
 */

// Model contracts live in c4ppr-types.ts (shared with the CLI/MCP entry
// points); re-exported here so emitter consumers keep a single import surface.
import { placeEdgeLabel, routeOrthogonal, segmentHitsRect, type Point, type Rect } from "./orthogonal.js";
import { contrastRatio } from "./render-quality.js";
import type { ExternalPlacement } from "./elk-placement.js";
import { hierarchyPlacement, type HierarchyOptions } from "./hierarchy-placement.js";
import { negotiateRoutes, type RouteEntry } from "./route-negotiation.js";
import { allocateChannels,type ChannelAssignment } from "./channel-capacity.js";
import { negotiateJoint } from "./joint-negotiation.js";
import { routeWithLabels } from "./joint-routing.js";
import { reservePorts } from "./port-reservation.js";
import { allocateLabels } from "./global-labels.js";
import { orderBoundaries } from "./graph-order.js";
import { measureLayout, type LayoutMetrics } from "./layout-metrics.js";
import type { C4Document, C4Edge, C4Model, C4Node, Lifecycle } from "./c4ppr-types.js";

export type { C4Edge, C4Model, C4Node, Lifecycle };

export type C4NodeKind = C4Node["kind"];

/** Node with the emitter's optional lifecycle (frame color) selector. */
export interface C4PprNode extends C4Node {
  /** Frame color selector; defaults to "existing". */
  lifecycle?: Lifecycle;
}

/** Edge with the emitter's optional lifecycle (line color) selector. */
export interface C4PprEdge extends C4Edge {
  /** Line color selector; defaults to "existing". */
  lifecycle?: Lifecycle;
}

/** Model accepted by the emitter: the shared contract plus lanes/lifecycle. */
export interface C4PprModel extends C4Model {
  nodes: C4PprNode[];
  edges: C4PprEdge[];
  /** Lane (column) names, left to right. */
  lanes?: readonly string[];
}

export class C4PprError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "C4PprError";
  }
}

/** Palette entry: fill = element class, stroke = lifecycle, font readable. */
export interface C4PprElementStyle {
  title: string;
  /** Catalog shape key: mxgraph.c4.person2 | rounded-box | cylinder3 | mxgraph.bpmn.data | dashed-container. */
  shape: string;
  fill: string;
  font: string;
  w: number;
  h: number;
  attrs: readonly string[];
  container?: boolean;
  direction?: "south";
}

export type C4PprClass = C4NodeKind | "business";

/** Element catalog derived from the corporate library (test/fixtures/c4-ppr/). */
export const C4PPR_STYLES: Readonly<{
  lifecycle: Readonly<Record<Lifecycle, string>>;
  elements: Readonly<Record<C4PprClass, C4PprElementStyle>>;
}> = {
  lifecycle: {
    existing: "#06315C",
    new: "#7CB342",
    changed: "#FFA000",
    removed: "#F44336",
    unknown: "#9CA3AF",
  },
  elements: {
    person: {
      title: "PPR Role",
      shape: "mxgraph.c4.person2",
      fill: "#083F75",
      font: "#fff",
      w: 140,
      h: 110,
      attrs: ["c4Name", "c4Description"],
    },
    "ext-person": {
      title: "Ext. Role",
      shape: "mxgraph.c4.person2",
      fill: "#50565E",
      font: "#fff",
      w: 140,
      h: 110,
      attrs: ["c4Name", "c4Description"],
    },
    system: {
      title: "Application",
      shape: "rounded-box",
      fill: "#1061B0",
      font: "#fff",
      w: 240,
      h: 120,
      attrs: ["c4Name", "c4Description"],
      container: true,
    },
    "ext-system": {
      title: "External system",
      shape: "rounded-box",
      fill: "#7E8691",
      font: "#fff",
      w: 240,
      h: 120,
      attrs: ["c4Name", "c4Description"],
    },
    component: {
      title: "Component",
      shape: "rounded-box",
      fill: "#23A2D9",
      font: "#fff",
      w: 240,
      h: 120,
      attrs: ["c4Name", "c4Type", "c4Technology", "c4Description"],
    },
    "ext-component": {
      title: "External Component",
      shape: "rounded-box",
      fill: "#ADB8C7",
      font: "#000",
      w: 240,
      h: 120,
      attrs: ["c4Name", "c4Type", "c4Technology", "c4Description"],
    },
    db: {
      title: "Component: Database",
      shape: "cylinder3",
      fill: "#23A2D9",
      font: "#fff",
      w: 240,
      h: 120,
      attrs: ["c4Name", "c4Type", "c4Technology", "c4Description"],
    },
    broker: {
      title: "Broker",
      shape: "cylinder3",
      fill: "#23A2D9",
      font: "#fff",
      w: 240,
      h: 120,
      attrs: ["c4Name", "c4Type", "c4Technology", "c4Description"],
      direction: "south",
    },
    module: {
      title: "Module",
      shape: "rounded-box",
      fill: "#63BEF2",
      font: "#000",
      w: 240,
      h: 120,
      attrs: ["c4Name", "c4Type", "c4Technology", "c4Description"],
    },
    "ext-module": {
      title: "Ext. Module",
      shape: "rounded-box",
      fill: "#D7DAE0",
      font: "#000",
      w: 240,
      h: 120,
      attrs: ["c4Name", "c4Type", "c4Technology", "c4Description"],
    },
    "ext-broker": {
      title: "External broker",shape:"cylinder3",fill:"#ADB8C7",font:"#000",w:240,h:120,
      attrs:["c4Name","c4Type","c4Technology","c4Description"],direction:"south"
    },
    "reference-marker": {title:"Reference marker",shape:"ellipse",fill:"#23A2D9",font:"#fff",w:84,h:84,attrs:["c4Name"]},
    "external-reference-marker": {title:"External reference marker",shape:"ellipse",fill:"#ADB8C7",font:"#000",w:84,h:84,attrs:["c4Name"]},
    "neutral-reference-marker": {title:"Neutral reference marker",shape:"ellipse",fill:"#7E8691",font:"#fff",w:84,h:84,attrs:["c4Name"]},
    "boundary-endpoint": {title:"Boundary endpoint proxy (not a deployed node)",shape:"rounded-box",fill:"#FFFFFF",font:"#000",w:240,h:100,attrs:["c4Name","c4Description"]},
    annotation:{title:"Annotation",shape:"rounded-box",fill:"#F3F4F6",font:"#000",w:180,h:100,attrs:["c4Name","c4Description"]},
    "annotation-warning":{title:"Warning annotation",shape:"rounded-box",fill:"#FDECEC",font:"#8B1111",w:180,h:100,attrs:["c4Name","c4Description"]},
    "annotation-info":{title:"Information annotation",shape:"rounded-box",fill:"#E7F6FE",font:"#06315C",w:180,h:100,attrs:["c4Name","c4Description"]},
    "ext-terminal":{title:"External terminal",shape:"rounded-box",fill:"#ADB8C7",font:"#000",w:240,h:120,attrs:["c4Name","c4Type","c4Technology","c4Description"]},
    "ext-file-storage":{title:"External file storage",shape:"folder",fill:"#ADB8C7",font:"#000",w:240,h:120,attrs:["c4Name","c4Type","c4Technology","c4Description"]},
    "ext-web-app":{title:"External web application",shape:"rounded-box",fill:"#ADB8C7",font:"#000",w:240,h:120,attrs:["c4Name","c4Type","c4Technology","c4Description"]},
    "deployment-node": {
      title: "Deployment Node",
      shape: "dashed-container",
      fill: "none",
      font: "#000",
      w: 300,
      h: 220,
      attrs: ["c4Name", "c4Instances", "c4Specifications"],
      container: true,
    },
    info: {
      title: "Info Object",
      shape: "mxgraph.bpmn.data",
      fill: "#63BEF2",
      font: "#000",
      w: 160,
      h: 78.75,
      attrs: ["c4Name", "c4Type", "c4Technology", "c4Description"],
    },
    // Palette-only class (#CCCCFF in the corporate schema); not a node kind.
    business: {
      title: "Business",
      shape: "rounded-box",
      fill: "#CCCCFF",
      font: "#fff",
      w: 240,
      h: 120,
      attrs: ["c4Name", "c4Description"],
    },
  },
};

const NODE_KINDS: readonly C4NodeKind[] = [
  "person",
  "ext-person",
  "system",
  "ext-system",
  "component",
  "ext-component",
  "module",
  "ext-module",
  "db",
  "broker",
  "ext-broker",
  "reference-marker",
  "external-reference-marker",
  "neutral-reference-marker",
  "boundary-endpoint",
  "annotation",
  "annotation-warning",
  "annotation-info",
  "ext-terminal",
  "ext-file-storage",
  "ext-web-app",
  "deployment-node",
  "info",
];

const LIFECYCLES: readonly Lifecycle[] = ["existing", "new", "changed", "removed", "unknown"];
const visibleLifecycles=(model:C4Model)=>LIFECYCLES.filter(l=>l!=="unknown"||model.nodes.some(n=>n.lifecycle==="unknown")||model.edges.some(e=>e.lifecycle==="unknown"));

const EDGE_ATTRS: Readonly<Record<"call" | "flow", readonly string[]>> = {
  call: ["c4Name", "c4Technology", "c4Format", "c4Route"],
  flow: ["c4Numbers"],
};

const NODE_ATTR_FIELD: Readonly<
  Record<string, "name" | "description" | "type" | "technology" | "instances" | "specifications">
> = {
  c4Name: "name",
  c4Description: "description",
  c4Type: "type",
  c4Technology: "technology",
  c4Instances: "instances",
  c4Specifications: "specifications",
};

const EDGE_ATTR_FIELD: Readonly<Record<string, "name" | "technology" | "format" | "route" | "numbers">> = {
  c4Name: "name",
  c4Technology: "technology",
  c4Format: "format",
  c4Route: "route",
  c4Numbers: "numbers",
};

// Simple layered layout: lanes are 320 px columns, nodes stack every 160 px.
const LANE_WIDTH = 460;
const LANE_GAP = 180;
const ROW_STEP = 220;
const TOP_PAD = 40;
/** Space reserved at the top of a lane for its title text. */
const LANE_TITLE_H = 30;
const MARGIN = 40;
const MIN_LANE_HEIGHT = 320;
const LEGEND_WIDTH = 200;
const LEGEND_ROW = 28;

interface LayoutVariant {
  name: string;
  groupColumns?: number;
  nodeColumns?: number;
  childColumns?: number;
  order?: "degree" | "flow";
  gap?: number;
  crossingPenalty?: number;
  avoidShared?: boolean;
  graphOrder?: boolean;
  routeOrder?: "reverse" | "longest";
  placement?: ExternalPlacement;
  hierarchy?:HierarchyOptions;
  negotiate?:boolean;
  reservePorts?:boolean;
  channels?:boolean;
  association?:boolean;
  joint?:boolean;
  jointRipup?:boolean;
  protectLegend?:boolean;
  capacity?:boolean;
}
export interface C4LayoutCandidate {
  xml: string;
  variant: string;
  metrics: LayoutMetrics;
  canvas: {width:number;height:number};
  reviewLabels: number;
  channelAssignments?:ChannelAssignment[];
}
const BASE_VARIANT: LayoutVariant = {name:"baseline"};

export function emitExternalCandidate(model:C4PprModel,placement:ExternalPlacement,name:string):C4LayoutCandidate {
  return emitCandidate(model,{name,placement,routeOrder:"longest"});
}
function emitCandidate(model: C4PprModel, variant: LayoutVariant): C4LayoutCandidate {
  if(variant.hierarchy){
    const placement=hierarchyPlacement(model,variant.hierarchy,n=>nodeDimensions(model,n),(lane,width)=>boundaryCaptionHeight(model,lane,width));
    variant={...variant,placement};
  }
  const plan = planLayout(model,variant);
  const lines: string[] = [];
  lines.push('<mxfile host="lv24-diagram">');
  lines.push(`  <diagram id="c4-ppr" name="${esc(model.title)}">`);
  lines.push(
    `    <mxGraphModel dx="1000" dy="600" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${plan.pageWidth}" pageHeight="${plan.pageHeight}" math="0" shadow="0" c4ViewKind="${model.kind}"${model.pageId?' c4PageId="'+esc(model.pageId)+'"':""}${model.layout==="corporate"?' c4Layout="corporate"':""} c4State="${model.state??"unknown"}" c4Detail="${model.detail??"full"}"${model.edgeLabels==="reference"?' c4EdgeLabels="reference"':""} c4NodeSizing="${model.nodeSizing??"catalog"}" c4ContrastText="${model.contrastText?"1":"0"}" c4RasterScale="${model.rasterScale??"fit"}" c4RelationshipLayers="${model.relationshipLayers?"1":"0"}" c4BoundaryStyle="${model.boundaryStyle??"header"}" c4DirectBoundaryEndpoints="${model.directBoundaryEndpoints?"1":"0"}">`,
  );
  lines.push("      <root>");
  lines.push('        <mxCell id="0" />');
  lines.push(model.relationshipLayers?'        <mxCell id="1" value="Architecture and legend" parent="0" />':'        <mxCell id="1" parent="0" />');
  if(model.relationshipLayers){
    const keys=[...new Set(model.edges.map(relationshipLayerKey))].sort((a,b)=>a-b);
    for(const key of keys)lines.push(`        <mxCell id="relation_layer_${key}" value="${relationshipLayerName(key)}" c4RelationLayer="${key}" parent="0" />`);
  }
  emitLanes(model,plan, lines);
  emitNodes(model, plan, lines);
  const {metrics,channelAssignments} = emitEdges(model, plan, lines,variant.crossingPenalty??0,variant.routeOrder,variant.avoidShared??false,variant.negotiate??false,variant.reservePorts??false,variant.channels??false,variant.association??false,variant.joint??false,variant.jointRipup??false,variant.protectLegend??false,variant.capacity??false);
  emitLegend(model, plan, lines);
  lines.push("      </root>");
  lines.push("    </mxGraphModel>");
  lines.push("  </diagram>");
  lines.push("</mxfile>");
  const xml=lines.join("\n");
  const reviewLabels=(xml.match(/ c4LabelPlacement="review"/g)??[]).length;
  return {xml,variant:variant.name,metrics,canvas:{width:plan.pageWidth,height:plan.pageHeight},reviewLabels,...(channelAssignments?{channelAssignments}:{})};
}

/** Deterministic candidate search; baseline is always considered. Explicit adaptive/columns
 * retain a single layout. A budget bounds CPU cost, not quality claims. */
export function buildC4Candidates(model:C4PprModel, allowEmpty=false): { candidates:C4LayoutCandidate[]; attempted:number; rejected:number; failures:string[] } {
  validateModel(model);
  const groups=new Set(model.nodes.map(n=>n.lane).filter(Boolean)).size;
  const corporate=model.layout==="corporate";
  const variants:LayoutVariant[]=corporate?[
    {name:"corporate-balanced",hierarchy:{aspect:1.2,gap:100,order:"affinity"},routeOrder:"longest",crossingPenalty:120},
    {name:"corporate-wide",hierarchy:{aspect:1.8,gap:100,order:"affinity"},routeOrder:"longest",crossingPenalty:150},
    {name:"corporate-tall",hierarchy:{aspect:.75,gap:100,order:"affinity"},routeOrder:"longest",crossingPenalty:150},
    {name:"corporate-source",hierarchy:{aspect:1.2,gap:100,order:"source"},routeOrder:"longest",crossingPenalty:100},
    {name:"corporate-compact",hierarchy:{aspect:1.2,gap:68,order:"affinity"},routeOrder:"longest",crossingPenalty:100},
    {name:"corporate-disjoint",hierarchy:{aspect:1.2,gap:120,order:"affinity"},routeOrder:"longest",crossingPenalty:350,avoidShared:true},
    {name:"corporate-negotiated",hierarchy:{aspect:1.2,gap:120,order:"affinity"},routeOrder:"longest",crossingPenalty:350,negotiate:true},
    {name:"corporate-negotiated-wide",hierarchy:{aspect:1.8,gap:160,order:"affinity"},routeOrder:"longest",crossingPenalty:350,negotiate:true},
    {name:"corporate-reserved",hierarchy:{aspect:1.2,gap:120,order:"affinity"},routeOrder:"longest",crossingPenalty:350,negotiate:true,reservePorts:true},
    {name:"corporate-reserved-wide",hierarchy:{aspect:1.8,gap:160,order:"affinity"},routeOrder:"longest",crossingPenalty:350,negotiate:true,reservePorts:true},
    {name:"corporate-channels",hierarchy:{aspect:1.2,gap:160,order:"affinity"},routeOrder:"longest",crossingPenalty:350,negotiate:true,channels:true},
    {name:"corporate-associated",hierarchy:{aspect:1.2,gap:120,order:"affinity"},routeOrder:"longest",crossingPenalty:350,negotiate:true,association:true},
    {name:"corporate-joint",hierarchy:{aspect:1.2,gap:160,order:"affinity"},routeOrder:"longest",crossingPenalty:350,channels:true,joint:true},
    {name:"corporate-joint-wide",hierarchy:{aspect:1.8,gap:220,order:"affinity"},routeOrder:"longest",crossingPenalty:350,channels:true,joint:true},
    {name:"corporate-joint-ripup",hierarchy:{aspect:1.2,gap:160,order:"affinity"},routeOrder:"longest",crossingPenalty:350,channels:true,joint:true,jointRipup:true},
    {name:"corporate-joint-ripup-wide",hierarchy:{aspect:1.8,gap:220,order:"affinity"},routeOrder:"longest",crossingPenalty:350,channels:true,joint:true,jointRipup:true},
    {name:"corporate-joint-ripup-legend",hierarchy:{aspect:1.2,gap:160,order:"affinity"},routeOrder:"longest",crossingPenalty:350,channels:true,joint:true,jointRipup:true,protectLegend:true},
    {name:"corporate-joint-ripup-legend-wide",hierarchy:{aspect:1.8,gap:220,order:"affinity"},routeOrder:"longest",crossingPenalty:350,channels:true,joint:true,jointRipup:true,protectLegend:true},
    {name:"corporate-joint-crossing",hierarchy:{aspect:1.2,gap:160,order:"crossing"},routeOrder:"longest",crossingPenalty:350,channels:true,joint:true,jointRipup:true,protectLegend:true},
    {name:"corporate-joint-crossing-wide",hierarchy:{aspect:1.8,gap:220,order:"crossing"},routeOrder:"longest",crossingPenalty:350,channels:true,joint:true,jointRipup:true,protectLegend:true},
    {name:"corporate-joint-capacity",hierarchy:{aspect:1.2,gap:100,order:"crossing"},routeOrder:"longest",crossingPenalty:350,channels:true,joint:true,protectLegend:true,capacity:true},
    {name:"corporate-joint-capacity-wide",hierarchy:{aspect:1.6,gap:140,order:"crossing"},routeOrder:"longest",crossingPenalty:350,channels:true,joint:true,protectLegend:true,capacity:true}
  ]:[BASE_VARIANT];
  if(!corporate&&model.layout!=="columns"&&model.layout!=="adaptive"&&model.edges.length>0){
    variants.push({name:"degree",order:"degree"},{name:"flow",order:"flow"},
      {name:"crossing-aware",crossingPenalty:100},
      {name:"degree-crossing-aware",order:"degree",crossingPenalty:100},
      {name:"flow-crossing-aware",order:"flow",crossingPenalty:100},
      {name:"graph-order",graphOrder:true,order:"degree",crossingPenalty:100},
      {name:"graph-order-longest",graphOrder:true,order:"flow",routeOrder:"longest"},
      {name:"graph-order-reverse",graphOrder:true,routeOrder:"reverse"},
      model.edges.length>=18?{name:"disjoint-crossing-aware",graphOrder:true,order:"degree",routeOrder:"longest",crossingPenalty:450,avoidShared:true}:{name:"graph-wide",graphOrder:true,nodeColumns:2,groupColumns:Math.min(3,Math.max(1,groups))},
      {name:"disjoint",graphOrder:true,order:"flow",routeOrder:"longest",crossingPenalty:100,avoidShared:true},
      {name:"disjoint-wide",gap:260,graphOrder:true,routeOrder:"longest",crossingPenalty:100,avoidShared:true});
  }
  if(!corporate&&model.layout!=="columns"&&model.layout!=="adaptive"&&!model.edges.length&&model.nodes.length>8){
    variants.push({name:"compact-context-2",nodeColumns:2,groupColumns:2,childColumns:2,gap:100},
      {name:"compact-context-3",nodeColumns:3,groupColumns:3,childColumns:3,gap:100},
      {name:"compact-context-4",nodeColumns:4,groupColumns:4,childColumns:4,gap:100});
  }
  if(corporate&&model.edges.length>80){
    const dense=(model.layoutBudget??0)>=21&&model.edges.length<=160&&model.nodes.length<=80;
    const advanced=dense?variants.slice(20,Math.min(model.layoutBudget!,22)):[];
    variants.splice(6,variants.length-6,...advanced);
  }
  const automatic=corporate?Math.min(variants.length,model.nodes.length>80?3:6):model.nodes.length<=30&&model.edges.length<=60?(model.edges.length>=18?12:8):model.nodes.length<=80&&model.edges.length<=120?3:1;
  const budget=Math.min(variants.length,model.layoutBudget??automatic);
  const candidates:C4LayoutCandidate[]=[];
  const failures:unknown[]=[];
  for(const v of variants.slice(0,budget)){
    try { candidates.push(emitCandidate(model,v)); } catch(error) {
      if(!(error instanceof C4PprError))throw error;
      failures.push(error);
    }
  }
  if(!candidates.length&&!allowEmpty)throw failures[0]??new C4PprError("no layout candidates");
  candidates.sort((a,b)=>a.reviewLabels-b.reviewLabels || Number(a.metrics.sharedLength>8)-Number(b.metrics.sharedLength>8) || a.metrics.score-b.metrics.score);
  return {candidates,attempted:budget,rejected:failures.length,failures:failures.map(e=>e instanceof Error?e.message:String(e))};
}

export function emitC4Drawio(model: C4PprModel): string {
  return buildC4Candidates(model).candidates[0]!.xml;
}

/** Spec name (docs/plans §P1) used by the CLI/MCP entry points. */
export const renderC4Drawio = emitC4Drawio;

/** A pre-render geometry result, not proof of pixel-level or visual acceptance. */
export function summarizeC4Quality(xml: string) {
  const reviewLabels = (xml.match(/ c4LabelPlacement="review"/g) ?? []).length;
  return { stage:"estimated-geometry" as const, status:reviewLabels ? "review-required" : "estimated-clear",
    reviewLabels, renderedGeometryVerified:false };
}

export function c4Pages(model: C4Model | C4Document): C4Model[] {
  return "pages" in model ? model.pages : [model];
}

/** All views remain separately editable; each page has its own root cells. */
export function validateDocumentLinks(model:C4Model|C4Document):void {
  const pages=c4Pages(model);
  const ids=pages.flatMap(p=>p.pageId?[p.pageId]:[]);
  if(new Set(ids).size!==ids.length)throw new C4PprError("duplicate pageId in document");
  for(const page of pages)for(const node of page.nodes)if(node.pageLink!==undefined&&(!("pages" in model)||node.pageLink>pages.length))
    throw new C4PprError("internal page link requires an existing page in the same document");
}
export function renderC4Document(model: C4Model | C4Document): string {
  validateDocumentLinks(model);
  if (!("pages" in model)) return emitC4Drawio(model);
  if (!model.pages.length || model.pages.length > 12) throw new C4PprError("document requires 1–12 pages");
  return combineC4Pages(model.pages.map(emitC4Drawio),true,model.title);
}

export function combineC4Pages(xmlPages:readonly string[],multi:boolean,title?:string):string {
  if(!xmlPages.length||xmlPages.length>12)throw new C4PprError("document requires 1–12 pages");
  if(!multi)return xmlPages[0]!;
  const pages=xmlPages.map((xml,index)=>{
    return xml.slice(xml.indexOf("\n")+1,xml.lastIndexOf("\n")).replace('id="c4-ppr"', `id="c4-ppr-${index+1}"`);
  });
  return '<mxfile host="lv24-diagram"'+(title?' c4DocumentTitle="'+esc(title)+'"':"")+'>\n' + pages.join("\n") + '\n</mxfile>';
}

/** Boundary descriptors remain stable logical endpoints; never draw them as nodes in direct mode. */
export const visibleNodes=(model:C4Model)=>model.nodes.filter(n=>!model.directBoundaryEndpoints||n.kind!=="boundary-endpoint");
export const boundaryDescriptors=(model:C4Model)=>model.directBoundaryEndpoints?model.nodes.filter(n=>n.kind==="boundary-endpoint"):[];
function boundaryLines(model:C4Model,lane:string):string[]{
  const meta=model.boundaryMetadata?.find(m=>m.lane===lane);
  return [meta?.name??lane,...(meta?.instances?["Instances: "+meta.instances]:[]),
    ...(meta?.type?["["+meta.type+"]"]:[]),...(model.detail!=="compact"&&meta?.specifications?[meta.specifications]:[]),
    ...(model.detail!=="compact"&&meta?.description?[meta.description]:[])].flatMap(s=>s.split(/\r?\n/));
}
export function boundaryCaptionHeight(model:C4Model,lane:string,width:number):number{
  if(!model.boundaryMetadata?.some(m=>m.lane===lane))return model.boundaryStyle==="footer"?32:30;
  const perLine=Math.max(10,Math.floor((width-24)/7));
  const lines=boundaryLines(model,lane).reduce((sum,s)=>sum+Math.max(1,Math.ceil(s.length/perLine)),0);
  const height=16+lines*16;
  if(height>600)throw new C4PprError("boundary caption exceeds visible size budget; use compact detail");
  return Math.max(32,height);
}
export function boundaryLabel(model:C4Model,lane:string):string{
  const lines=boundaryLines(model,lane).map(escapeLabelText);
  return lines.length===1?lines[0]!:lines.map((line,i)=>i===0?"<b>"+line+"</b>":"<div>"+line+"</div>").join("");
}
interface LaneCell {
  parent?: string;
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Estimate visible lines conservatively; the viewer audit still decides fit.
 * Keep catalog size as a minimum and bound the canvas contribution of a node. */
export function nodeDimensions(model:C4Model,node:C4Node):{w:number;h:number}{
  const base=C4PPR_STYLES.elements[node.kind];
  if(model.nodeSizing!=="adaptive")return {w:base.w,h:base.h};
  const fields=[node.name];
  if(node.kind.startsWith("annotation"))fields.push("Annotation");
  if(model.detail==="compact"){if(node.summary)fields.push(node.summary);}
  else if(node.kind==="deployment-node")fields.push("[instances: "+(node.instances??"")+"]",node.specifications??"");
  else {
    if(base.attrs.length===4)fields.push("["+(node.type??"")+": "+(node.technology??"")+"]");
    if(node.description)fields.push(node.description);
  }
  if(node.evidence)fields.push("["+node.evidence+"]");
  if(fields.reduce((n,v)=>n+v.length,0)>20000)throw new C4PprError("visible node text exceeds adaptive size budget: "+node.id);
  const lines=fields.flatMap(v=>v.split(/\r?\n/));
  const units=(v:string)=>Array.from(v).reduce((n,c)=>n+(/[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af]/u.test(c)||c.codePointAt(0)!>0xffff?2:1),0);
  const longest=Math.max(1,...lines.map(units));
  const w=Math.max(base.w,Math.min(640,Math.ceil((longest*7.5+40)/20)*20));
  const available=Math.max(10,Math.floor((w-40)/7.5));
  const wrapped=lines.reduce((n,line)=>n+Math.max(1,Math.ceil(units(line)/available)),0);
  const actor=node.kind==="person"||node.kind==="ext-person";
  const inset=actor?70:node.kind==="db"||node.kind==="broker"?55:node.kind==="deployment-node"?50:36;
  const h=Math.max(base.h,Math.ceil((inset+wrapped*19)/10)*10);
  if(h>600)throw new C4PprError("visible node text exceeds adaptive size budget: "+node.id+"; use compact summary");
  if(base.shape==="ellipse"){const side=Math.max(w,h);if(side>240)throw new C4PprError("reference marker text exceeds compact size budget");return {w:side,h:side};}
  return {w,h};
}

interface NodeCell {
  node: C4PprNode;
  parent: string;
  x: number;
  y: number;
}

interface Plan {
  lanes: LaneCell[];
  nodes: NodeCell[];
  legendX: number;
  legendBottom: number;
  pageWidth: number;
  pageHeight: number;
}

function planLayout(model: C4PprModel, variant:LayoutVariant): Plan {
  validateModel(model);
  // Explicit lanes win; otherwise derive from node.lane in first-appearance order
  // so that a plain C4Model (no `lanes`) still renders bounded subsystem columns.
  const laneNames =
    model.lanes ??
    [...new Set([...model.nodes.map((node) => node.lane).filter((lane): lane is string => Boolean(lane)),...(model.laneParents??[]).flatMap(p=>[p.lane,p.parent]),...(model.boundaryMetadata??[]).map(m=>m.lane)])];
  const adaptive = model.layout !== "columns";
  const realNodes=visibleNodes(model);
  const titleHeight = 80;
  const gap=variant.gap??LANE_GAP;
  const dimensions=realNodes.map(n=>nodeDimensions(model,n));
  const maxW=Math.max(0,...dimensions.map(n=>n.w)),maxH=Math.max(0,...dimensions.map(n=>n.h));
  const adaptiveSizes=model.nodeSizing==="adaptive";
  const laneWidth=adaptiveSizes?Math.max(LANE_WIDTH,maxW+120):LANE_WIDTH,columnStep=adaptiveSizes?Math.max(360,maxW+100):360,rowStep=adaptiveSizes?Math.max(ROW_STEP,maxH+100):ROW_STEP;
  // Degree and flow rankings are stable under ties; never reorder relationship IDs.
  const degree=new Map(model.nodes.map(n=>[n.id,0]));
  const outgoing=new Map(model.nodes.map(n=>[n.id,0]));
  const incoming=new Map(model.nodes.map(n=>[n.id,0]));
  for(const e of model.edges){
    degree.set(e.from,(degree.get(e.from)??0)+1);degree.set(e.to,(degree.get(e.to)??0)+1);
    outgoing.set(e.from,(outgoing.get(e.from)??0)+1);incoming.set(e.to,(incoming.get(e.to)??0)+1);
  }
  const orderNodes=(input:C4PprNode[])=>variant.order?[...input].sort((a,b)=>variant.order==="degree"?
    degree.get(b.id)!-degree.get(a.id)!:(outgoing.get(b.id)!-incoming.get(b.id)!)-(outgoing.get(a.id)!-incoming.get(a.id)!)):input;
  const layoutGroups = laneNames.length ? laneNames : [];
  let nextX = MARGIN;
  const lanes: LaneCell[] = [];
  const nodes: NodeCell[] = [];
  let maxNodeBottom = TOP_PAD;

  layoutGroups.forEach((laneName, laneIndex) => {
    const inLane = orderNodes(realNodes.filter((node) => node.lane === laneName));
    const columns = adaptive ? Math.min(Math.max(1,inLane.length),variant.nodeColumns??Math.min(3, Math.max(1, Math.ceil(Math.sqrt(inLane.length / 2))))) : 1;
    const width = laneWidth + (columns - 1) * columnStep;
    const rows = Math.ceil(inLane.length / columns);
    const caption=boundaryCaptionHeight(model,laneName,width);
    const top=model.boundaryStyle==="footer"?titleHeight:Math.max(titleHeight,caption+32);
    for (const [row, node] of inLane.entries()) {
      const element = nodeDimensions(model,node);
      // Child coordinates are RELATIVE to the lane container: centre
      // horizontally inside the lane, stack from just below the lane title.
      nodes.push({
        node,
        parent: `lane_${laneIndex}`,
        x: (laneWidth - element.w) / 2 + (row % columns) * columnStep,
        y: top + Math.floor(row / columns) * rowStep,
      });
      maxNodeBottom = Math.max(
        maxNodeBottom,
        TOP_PAD + top + Math.floor(row / columns) * rowStep + element.h,
      );
    }
    lanes.push({
      id: `lane_${laneIndex}`,
      name: laneName,
      x: adaptive ? nextX : laneIndex * (laneWidth + gap),
      y: 0,
      w: width,
      h: Math.max(MIN_LANE_HEIGHT, top + rows * rowStep + MARGIN+(model.boundaryStyle==="footer"?Math.max(0,caption-32):0)),
    });
    nextX += width + gap;
  });

  const rootNodes = orderNodes(realNodes.filter(node => node.lane === undefined || laneNames.length === 0));
  const rootColumns = adaptive ? Math.min(Math.max(1,rootNodes.length),variant.nodeColumns??Math.max(1, Math.ceil(Math.sqrt(rootNodes.length)))) : 1;
  const rootX = laneNames.length ? nextX : MARGIN;
  for (const [row, node] of rootNodes.entries()) {
    const element = nodeDimensions(model,node);
    const y = TOP_PAD + Math.floor(row / rootColumns) * rowStep;
    nodes.push({ node, parent: "1", x: rootX + (laneWidth - element.w) / 2 + (row % rootColumns) * columnStep, y });
    maxNodeBottom = Math.max(maxNodeBottom, y + element.h);
  }

  if(model.laneParents?.length){
    const parentMap=new Map(model.laneParents.map(p=>[p.lane,p.parent]));
    const byName=new Map(lanes.map(l=>[l.name,l]));
    for(const lane of lanes){
      const parent=parentMap.get(lane.name);
      if(parent)lane.parent=byName.get(parent)!.id;
    }
    const roots=lanes.filter(l=>!l.parent);
    const arrange=(cells:LaneCell[],columns:number)=>variant.graphOrder?orderBoundaries(cells.map(c=>c.name),columns,model).map(n=>byName.get(n)!):cells;
    // Descendant coordinates are absolute for routing, converted to parent-relative
    // coordinates only at serialization. Parent shapes are not routing obstacles.
    const direct=new Map(lanes.map(l=>[l.id,nodes.filter(n=>n.parent===l.id)]));
    const children=(l:LaneCell)=>lanes.filter(c=>c.parent===l.id);
    const size=(lane:LaneCell)=>{
      const rawKids=children(lane);
      const kids=arrange(rawKids,adaptive?Math.min(variant.childColumns??2,Math.max(1,rawKids.length)):1);
      for(const child of kids)size(child);
      if(!kids.length)return;
      const childColumns=adaptive?Math.min(kids.length,variant.childColumns??2):1;
      const directBottom=Math.max(model.boundaryStyle==="footer"?titleHeight:Math.max(titleHeight,boundaryCaptionHeight(model,lane.name,lane.w)+32),...(direct.get(lane.id)??[]).map(n=>n.y+nodeDimensions(model,n.node).h+MARGIN));
      const widths=Array.from({length:childColumns},(_,col)=>Math.max(...kids.filter((_,i)=>i%childColumns===col).map(l=>l.w)));
      const heights=Array.from({length:Math.ceil(kids.length/childColumns)},(_,row)=>Math.max(...kids.slice(row*childColumns,(row+1)*childColumns).map(l=>l.h)));
      kids.forEach((k,i)=>{
        k.x=MARGIN+widths.slice(0,i%childColumns).reduce((a,b)=>a+b+gap,0);
        k.y=directBottom+gap+heights.slice(0,Math.floor(i/childColumns)).reduce((a,b)=>a+b+gap,0);
      });
      lane.w=Math.max(lane.w,Math.max(...kids.map(k=>k.x+k.w))+MARGIN);
      lane.h=Math.max(lane.h,Math.max(...kids.map(k=>k.y+k.h))+MARGIN+(model.boundaryStyle==="footer"?Math.max(0,boundaryCaptionHeight(model,lane.name,lane.w)-32):0));
    };
    roots.forEach(size);
    const columns=adaptive?Math.min(roots.length,variant.groupColumns??Math.ceil(Math.sqrt(roots.length))):roots.length;
    const orderedRoots=arrange(roots,columns);
    const widths=Array.from({length:columns},(_,col)=>Math.max(...orderedRoots.filter((_,i)=>i%columns===col).map(l=>l.w)));
    const heights=Array.from({length:Math.ceil(roots.length/columns)},(_,row)=>Math.max(...orderedRoots.slice(row*columns,(row+1)*columns).map(l=>l.h)));
    const place=(lane:LaneCell,x:number,y:number)=>{
      lane.x=x;lane.y=y;
      children(lane).forEach(k=>place(k,x+k.x,y+k.y));
    };
    orderedRoots.forEach((lane,i)=>place(lane,MARGIN+widths.slice(0,i%columns).reduce((a,b)=>a+b+gap,0),
      MARGIN+heights.slice(0,Math.floor(i/columns)).reduce((a,b)=>a+b+gap,0)));
    const shift=Math.max(...roots.map(l=>l.x+l.w))+gap-rootX;
    for(const cell of nodes)if(cell.parent==="1")cell.x+=shift;
  } else if (adaptive && (lanes.length > 2 || (lanes.length>1&&variant.groupColumns!==undefined))) {
    const groupColumns = Math.min(lanes.length,variant.groupColumns??Math.ceil(Math.sqrt(lanes.length)));
    const ordered=variant.graphOrder?orderBoundaries(lanes.map(l=>l.name),groupColumns,model).map(n=>lanes.find(l=>l.name===n)!):lanes;
    const colWidths = Array.from({length: groupColumns}, (_, col) => Math.max(...ordered.filter((_,i)=>i%groupColumns===col).map(l=>l.w)));
    const rowHeights = Array.from({length: Math.ceil(lanes.length/groupColumns)}, (_, row) => Math.max(...ordered.slice(row*groupColumns,(row+1)*groupColumns).map(l=>l.h)));
    ordered.forEach((lane,i)=>{
      lane.x=MARGIN+colWidths.slice(0,i%groupColumns).reduce((a,b)=>a+b+gap,0);
      lane.y=MARGIN+rowHeights.slice(0,Math.floor(i/groupColumns)).reduce((a,b)=>a+b+gap,0);
    });
    nextX = MARGIN + colWidths.reduce((a,b)=>a+b+gap,0);
    const shift = nextX-rootX;
    if(rootNodes.length) for(const cell of nodes) if(cell.parent==="1") cell.x+=shift;
  }
  if(variant.placement){
    const placement=variant.placement;
    for(const lane of lanes){
      const p=placement.lanes[lane.name];if(!p)throw new C4PprError("external placement missing boundary");
      Object.assign(lane,p);
    }
    for(const cell of nodes){
      const p=placement.nodes[cell.node.id],parent=lanes.find(l=>l.id===cell.parent);
      if(!p)throw new C4PprError("external placement missing node");
      const shape=nodeDimensions(model,cell.node);
      if(Math.abs(shape.w-p.w)>0.01||Math.abs(shape.h-p.h)>0.01)throw new C4PprError("external placement changed node dimensions");
      cell.x=p.x-(parent?.x??0);cell.y=p.y-(parent?.y??0);
    }
    maxNodeBottom=Math.max(TOP_PAD,...nodes.map(n=>n.y+(lanes.find(l=>l.id===n.parent)?.y??0)+nodeDimensions(model,n.node).h));
    // Recheck node separation even before rendering external placement.
    const boxes=Object.values(placement.nodes);
    for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
      const a=boxes[i]!,b=boxes[j]!;
      if(a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h)throw new C4PprError("external placement overlaps nodes");
    }
  }
  const laneRight = lanes.reduce((max, lane) => Math.max(max, lane.x + lane.w), 0);
  const rootRight = rootNodes.length ? Math.max(...nodes.filter(n=>n.parent==="1").map(n=>n.x+nodeDimensions(model,n.node).w)) : 0;
  const legendX = Math.max(laneRight, rootRight) + MARGIN;
  const usedKinds = NODE_KINDS.filter((kind) => realNodes.some((node) => node.kind === kind));
  const legendRows = usedKinds.length + visibleLifecycles(model).length + (model.edges.some(edge => edge.access) ? 8 : 0) + (model.state ? 1 : 0);
  const legendBottom = TOP_PAD + 28 + legendRows * 28;
  const laneBottom = lanes.reduce((max, lane) => Math.max(max, lane.y + lane.h), 0);
  const contentWidth = legendX + LEGEND_WIDTH;
  const contentHeight = Math.max(laneBottom, maxNodeBottom, legendBottom) + MARGIN;
  return {
    lanes,
    nodes,
    legendX,
    legendBottom,
    pageWidth: Math.ceil(contentWidth + MARGIN),
    pageHeight: Math.ceil(contentHeight),
  };
}

export function validateModel(model: C4PprModel): void {
  if(model.pageId!==undefined&&!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(model.pageId))throw new C4PprError("invalid pageId");
  if (typeof model.title !== "string" || model.title.trim() === "") {
    throw new C4PprError("model.title must be a non-empty string");
  }
  if (model.kind !== "C2" && model.kind !== "DD" && model.kind !== "ACL" && model.kind !== "FLOW") {
    throw new C4PprError(`model.kind must be "C2", "DD", "ACL" or "FLOW", got ${JSON.stringify(model.kind)}`);
  }
  if (!Array.isArray(model.nodes) || !Array.isArray(model.edges)) {
    throw new C4PprError("model.nodes and model.edges must be arrays");
  }
  if(model.layout!==undefined&&!["columns","adaptive","optimized","corporate"].includes(model.layout))throw new C4PprError("unknown layout profile");
  if(model.layoutBudget!==undefined&&(!Number.isInteger(model.layoutBudget)||model.layoutBudget<1||model.layoutBudget>22))throw new C4PprError("layoutBudget must be 1–22");
  const ids = new Set<string>();
  const displayRefs=new Set<string>();
  for (const node of model.nodes) {
    if (typeof node.id !== "string" || node.id === "") {
      throw new C4PprError("every node needs a non-empty string id");
    }
    if (node.id === "0" || node.id === "1" || /^lane_\d+$/.test(node.id) || /^edge_\d+$/.test(node.id) || /^relation_layer_[0-7]$/.test(node.id)) {
      throw new C4PprError(`node id "${node.id}" collides with a reserved draw.io cell id`);
    }
    if (!isNodeKind(node.kind)) {
      throw new C4PprError(`unknown C4-PPR kind ${JSON.stringify(node.kind)} (node "${node.id}")`);
    }
    if (typeof node.name !== "string" || node.name === "") {
      throw new C4PprError(`node "${node.id}" needs a non-empty name`);
    }
    if (node.lifecycle !== undefined && !isLifecycle(node.lifecycle)) {
      throw new C4PprError(`node "${node.id}" has unknown lifecycle ${JSON.stringify(node.lifecycle)}`);
    }
    if(node.kind==="boundary-endpoint"&&!node.lane)throw new C4PprError("boundary endpoint requires an owning boundary");
    if(node.pageLink!==undefined&&(!Number.isInteger(node.pageLink)||node.pageLink<1||node.pageLink>12))throw new C4PprError("pageLink must be an integer 1–12");
    if (ids.has(node.id)) {
      throw new C4PprError(`duplicate node id "${node.id}"`);
    }
    ids.add(node.id);
  }
  if(model.directBoundaryEndpoints){
    const seen=new Set<string>();
    for(const n of boundaryDescriptors(model)){
      if(!n.lane||seen.has(n.lane)||n.pageLink!==undefined||n.num!==undefined||Object.values(n).some(v=>typeof v!=="string"))throw new C4PprError("direct endpoint requires one unnumbered descriptor per boundary");
      seen.add(n.lane);
    }
  }
  if(model.boundaryMetadata!==undefined){
    const allowed=new Set([...(model.lanes??[]),...model.nodes.flatMap(n=>n.lane?[n.lane]:[]),...(model.laneParents??[]).flatMap(p=>[p.lane,p.parent])]);
    const seen=new Set<string>();
    if(!Array.isArray(model.boundaryMetadata))throw new C4PprError("boundaryMetadata must be an array");
    for(const meta of model.boundaryMetadata){
      if(!allowed.has(meta.lane)||seen.has(meta.lane)||Object.values(meta).some(v=>typeof v!=="string"))throw new C4PprError("invalid or duplicate boundary metadata");
      seen.add(meta.lane);
    }
  }
  if (model.lanes !== undefined) {
    if (!Array.isArray(model.lanes)) {
      throw new C4PprError("model.lanes must be an array of lane names");
    }
    const laneSet = new Set(model.lanes);
    if (laneSet.size !== model.lanes.length) {
      throw new C4PprError("model.lanes contains duplicate lane names");
    }
    for (const node of model.nodes) {
      if (node.lane === undefined) {
        throw new C4PprError(`node "${node.id}" has no lane while the model declares lanes`);
      }
      if (!laneSet.has(node.lane)) {
        throw new C4PprError(`node "${node.id}" references undeclared lane "${String(node.lane)}"`);
      }
    }
  }
  if(model.laneParents!==undefined){
    if(!Array.isArray(model.laneParents))throw new C4PprError("laneParents must be an array");
    const allowed=model.lanes?new Set(model.lanes):undefined;
    const parents=new Map<string,string>();
    for(const p of model.laneParents){
      if(!p||typeof p.lane!=="string"||!p.lane.trim()||typeof p.parent!=="string"||!p.parent.trim())throw new C4PprError("invalid boundary hierarchy");
      if(allowed&&(!allowed.has(p.lane)||!allowed.has(p.parent)))throw new C4PprError("hierarchy references undeclared lane");
      if(parents.has(p.lane))throw new C4PprError("boundary has multiple parents");
      parents.set(p.lane,p.parent);
    }
    for(const lane of parents.keys()){
      const seen=new Set<string>();let cur:string|undefined=lane;
      while(cur){
        if(seen.has(cur))throw new C4PprError("boundary hierarchy cycle");
        seen.add(cur);if(seen.size>6)throw new C4PprError("boundary depth exceeds six");
        cur=parents.get(cur);
      }
    }
  }
  for (const [index, edge] of model.edges.entries()) {
    if(model.edgeLabels==="reference"&&!edge.displayRef)throw new C4PprError("reference label mode requires displayRef on every edge");
    if(edge.displayRef!==undefined){
      if(!/^R[0-9A-F]{5,64}$/.test(edge.displayRef)||displayRefs.has(edge.displayRef))throw new C4PprError("invalid or duplicate displayRef");
      displayRefs.add(edge.displayRef);
    }
    if (edge.access && (!Array.isArray(edge.access.modes) || !edge.access.modes.length ||
      edge.access.modes.some(mode => !["R", "W", "proposal", "ask", "deny", "EXEC", "unknown"].includes(mode)) ||
      !["observed", "proposed", "unknown"].includes(edge.access.evidence))) {
      throw new C4PprError(`edge #${index} has invalid access metadata`);
    }
    if (edge.lifecycle !== undefined && !isLifecycle(edge.lifecycle)) {
      throw new C4PprError(`edge #${index} has unknown lifecycle ${JSON.stringify(edge.lifecycle)}`);
    }
    if (typeof edge.from !== "string" || !ids.has(edge.from)) {
      throw new C4PprError(`edge #${index} references unknown source id "${String(edge.from)}"`);
    }
    if (typeof edge.to !== "string" || !ids.has(edge.to)) {
      throw new C4PprError(`edge #${index} references unknown target id "${String(edge.to)}"`);
    }
  }
}

function isNodeKind(value: unknown): value is C4NodeKind {
  return typeof value === "string" && (NODE_KINDS as readonly string[]).includes(value);
}

function isLifecycle(value: unknown): value is Lifecycle {
  return typeof value === "string" && (LIFECYCLES as readonly string[]).includes(value);
}

function emitLanes(model:C4Model,plan: Plan, lines: string[]): void {
  const byId=new Map(plan.lanes.map(l=>[l.id,l]));
  const depth=(l:LaneCell):number=>l.parent?1+depth(byId.get(l.parent)!):0;
  for (const lane of [...plan.lanes].sort((a,b)=>depth(a)-depth(b))) {
    const parent=lane.parent?byId.get(lane.parent):undefined;
    const meta=model.boundaryMetadata?.find(m=>m.lane===lane.name);
    const endpoint=boundaryDescriptors(model).find(n=>n.lane===lane.name);
    const label=boundaryLabel(model,lane.name);
    lines.push(
      `        <mxCell id="${lane.id}" value="${esc(label)}" c4Boundary="1"${label!==lane.name?` c4BoundaryName="${esc(lane.name)}"`:""}${meta?` c4BoundaryMetadata="${esc(JSON.stringify(meta))}"`:""}${endpoint?` c4EndpointDescriptor="${esc(JSON.stringify(endpoint))}"`:""} style="html=1;whiteSpace=wrap;container=1;collapsible=0;fillColor=none;fontStyle=1;fontColor=#000000;${model.boundaryStyle==="footer"?"rounded=1;arcSize=4;dashed=1;dashPattern=8 4;strokeColor=#06315C;strokeWidth=1.5;verticalAlign=bottom;align=left;spacingLeft=8;spacingBottom=8;fontSize=11;":"verticalAlign=top;fontSize=14;"}" vertex="1" parent="${lane.parent??"1"}">`,
    );
    lines.push(
      `          <mxGeometry x="${lane.x-(parent?.x??0)}" y="${lane.y-(parent?.y??0)}" width="${lane.w}" height="${lane.h}" as="geometry" />`,
    );
    lines.push("        </mxCell>");
  }
}

/** Metadata is literal text, whereas placeholder substitution is HTML.
 * Keep the authoritative fields unchanged; derive escaped display fields only
 * when needed. Draw.io editing tools must update both on such fields. */
export function escapeLabelText(value:string):string {
  return value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replace(/\r\n|\r|\n/g,"<br/>").replaceAll("\t"," ");
}
function safeLabel(label:string,values:Record<string,string|undefined>){
  let extra="";
  const html=label.replace(/%(c4[A-Za-z]+)%/g,(match,key:string)=>{
    const value=values[key];if(value===undefined||escapeLabelText(value)===value)return match;
    const attr="c4Display"+key.slice(2);
    if(!extra.includes(" "+attr+"="))extra+=' '+attr+'="'+esc(escapeLabelText(value))+'"';
    return "%"+attr+"%";
  });
  return {html,extra};
}

function emitNodes(model: C4PprModel, plan: Plan, lines: string[]): void {
  for (const { node, parent, x, y } of plan.nodes) {
    const element = C4PPR_STYLES.elements[node.kind];
    const size=nodeDimensions(model,node);
    const attrs = [...new Set([...element.attrs,...Object.keys(NODE_ATTR_FIELD).filter(attr=>nodeAttrValue(node,attr)!=="")])].map((attr) => ` ${attr}="${esc(nodeAttrValue(node, attr))}"`).join("") +
      (node.evidence ? ` c4Evidence="${esc(node.evidence)}"` : "") +
      (node.summary ? ` c4Summary="${esc(node.summary)}"` : "") +
      ` c4Kind="${node.kind}" c4Lifecycle="${node.lifecycle??"existing"}"`+
      (node.num!==undefined?` c4Num="${esc(node.num)}"`:"")+
      (node.pageLink!==undefined?` link="data:page/id,c4-ppr-${node.pageLink}"`:"");
    const compact = model.detail === "compact";
    const label = (node.kind.startsWith("annotation")?annotationLabel(node.kind)+(node.description&&model.detail!=="compact"?"<div>%c4Description%</div>":""):node.kind==="boundary-endpoint"?"<b>%c4Name%</b><div>[Boundary endpoint proxy]</div>":compact ? "<b>%c4Name%</b>" + (node.summary ? "<div>%c4Summary%</div>" : "") : nodeLabel(node.kind)) +
      (node.evidence ? "<div>[%c4Evidence%]</div>" : "");
    const display=safeLabel(label,{...Object.fromEntries(Object.keys(NODE_ATTR_FIELD).map(k=>[k,nodeAttrValue(node,k)])),c4Summary:node.summary,c4Evidence:node.evidence});
    lines.push(
      `        <object label="${esc(display.html)}" placeholders="1"${attrs}${display.extra} id="${esc(node.id)}">`,
    );
    lines.push(
      `          <mxCell style="${esc(elementStyle(node.kind, node.lifecycle,model.contrastText))}" vertex="1" parent="${parent}">`,
    );
    lines.push(
      `            <mxGeometry x="${x}" y="${y}" width="${size.w}" height="${size.h}" as="geometry" />`,
    );
    lines.push("          </mxCell>");
    lines.push("        </object>");
    if (node.num !== undefined && node.num !== "") {
      lines.push(
        `        <mxCell value="${esc(escapeLabelText(node.num))}" c4Decoration="number" style="text;html=1;fontSize=10;fontStyle=1;align=left;verticalAlign=bottom;fontColor=#222429;" vertex="1" parent="${parent}">`,
      );
      lines.push(
        `          <mxGeometry x="${x - 6}" y="${y - 18}" width="${size.w}" height="16" as="geometry" />`,
      );
      lines.push("        </mxCell>");
    }
  }
}

/** Each edge belongs to exactly one layer, including combinations. */
export function relationshipLayerKey(edge:C4Edge):number{
  return Number(Boolean(edge.access))+2*Number(Boolean(edge.interaction||edge.numbers))+4*Number(Boolean(edge.lifecycle&&edge.lifecycle!=="existing"&&edge.lifecycle!=="unknown"));
}
function relationshipLayerName(key:number):string{
  return [key&1?"ACL":"",key&2?"FLOW":"",key&4?"Changes":""].filter(Boolean).join(" + ")||"Other relationships";
}
function emitEdges(model: C4PprModel, plan: Plan, lines: string[],crossingPenalty:number,routeOrder?:LayoutVariant["routeOrder"],avoidShared=false,negotiate=false,reserve=false,channels=false,association=false,joint=false,jointRipup=false,protectLegend=false,capacity=false): {metrics:LayoutMetrics;channelAssignments?:ChannelAssignment[]} {
  const rectangles = new Map<string, Rect>();
  for (const cell of plan.nodes) {
    const lane=plan.lanes.find(l=>l.id===cell.parent), style=nodeDimensions(model,cell.node);
    const rect:Rect={x:cell.x+(lane?.x??0),y:cell.y+(lane?.y??0),w:style.w,h:style.h};
    if(C4PPR_STYLES.elements[cell.node.kind].shape==="ellipse")rect.ports=[{x:0,y:.5},{x:1,y:.5},{x:.5,y:0},{x:.5,y:1}];
    // Actor heads are narrow: side ports must terminate on the body, not air.
    if(cell.node.kind==="person"||cell.node.kind==="ext-person") rect.ports=[
      {x:0,y:.6},{x:1,y:.6},{x:0,y:.8},{x:1,y:.8},{x:.5,y:0},{x:.5,y:1}
    ];
    rectangles.set(cell.node.id,rect);
  }
  const used: Point[][]=[];
  const obstacles=[...rectangles.values()];
  const descriptors=new Map(boundaryDescriptors(model).map(n=>[n.id,n]));
  for(const n of descriptors.values()){
    const lane=plan.lanes.find(l=>l.name===n.lane)!;
    rectangles.set(n.id,{x:lane.x,y:lane.y,w:lane.w,h:lane.h,
      ports:[.15,.3,.5,.7,.85].flatMap(f=>[{x:0,y:f},{x:1,y:f},{x:f,y:0},...(model.boundaryStyle==="footer"?[]:[{x:f,y:1}])])});
  }
  const parents=new Map((model.laneParents??[]).map(p=>[p.lane,p.parent]));
  const inside=(endpoint:string,lane:string)=>{
    let owner=model.nodes.find(n=>n.id===endpoint)?.lane;
    if(descriptors.get(endpoint)?.lane===lane)return false;
    while(owner){if(owner===lane)return true;owner=parents.get(owner);}
    return false;
  };
  const terminal=(id:string,other:string)=>{
    const r=rectangles.get(id)!,d=descriptors.get(id);
    return d?{...r,inward:inside(other,d.lane!)}:r;
  };
  const cellId=(id:string)=>descriptors.has(id)?plan.lanes.find(l=>l.name===descriptors.get(id)!.lane)!.id:id;
  // Boundary title labels are obstacles too: route outside their text area.
  for (const lane of plan.lanes) {
    const w=Math.min(lane.w-40,Math.max(80,lane.name.length*9+20));
    const caption=boundaryCaptionHeight(model,lane.name,lane.w);
    const hasMeta=model.boundaryMetadata?.some(m=>m.lane===lane.name);
    obstacles.push(model.boundaryStyle==="footer"?{x:lane.x+4,y:lane.y+lane.h-caption,w:lane.w-8,h:caption-2}:hasMeta?{x:lane.x+4,y:lane.y+4,w:lane.w-8,h:caption}:{x:lane.x+(lane.w-w)/2,y:lane.y+4,w,h:24});
  }
  // Protect the actual numbered caption area as well as the body.
  for (const cell of plan.nodes) if (cell.node.num) {
    const rect=rectangles.get(cell.node.id)!;
    obstacles.push({x:rect.x-6,y:rect.y-18,w:Math.max(45,cell.node.num.length*7+8),h:16});
  }
  const indices=model.edges.map((_,i)=>i);
  const distance=(i:number)=>{
    const edge=model.edges[i]!,a=rectangles.get(edge.from)!,b=rectangles.get(edge.to)!;
    return Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
  };
  if(routeOrder==="reverse")indices.reverse();
  else if(routeOrder==="longest")indices.sort((a,b)=>distance(b)-distance(a));
  const reservations=reserve&&model.edges.length<=80?reservePorts(indices.map(index=>{
    const e=model.edges[index]!;
    return {index,from:e.from,to:e.to,source:terminal(e.from,e.to),target:terminal(e.to,e.from)};
  })):undefined;
  const legend={x:plan.legendX,y:TOP_PAD,w:LEGEND_WIDTH,h:plan.legendBottom-TOP_PAD};
  // The legend is a real visual obstacle, not merely a label-placement zone.
  // Keep earlier default layouts stable; enforce it in the new joint search.
  if(protectLegend)obstacles.push(legend);
  const labelObstacles = protectLegend?[...obstacles]:[...obstacles,legend];
  const pageBounds = {x:0,y:0,w:plan.pageWidth,h:plan.pageHeight};
  const labelSize=(edge:C4Edge)=>{
    if(model.edgeLabels==="reference")return {w:Math.max(32,edge.displayRef!.length*6.8+16),h:22};
    const access=edge.access,compact=model.detail==="compact",heading=edge.numbers!==undefined?edge.numbers:edge.name;
    const parts = [edge.name, [edge.technology,edge.format].filter(Boolean).join(": "), edge.route, edge.numbers,
      access ? access.modes.map(m=>m==="proposal"?"W: proposal":m).join(" / ")+" · "+access.evidence : undefined, access?.restriction].filter((v):v is string=>Boolean(v));
    const textLines=(compact ? [heading, access ? access.modes.map(m=>m==="proposal"?"W: proposal":m).join(" / ")+" · "+access.evidence : undefined].filter((v):v is string=>Boolean(v)) : parts).flatMap(v=>v.split("\n"));
    if(edge.ref) {
      if(textLines.length) textLines[0]=edge.ref+" "+textLines[0];
      else textLines.push(edge.ref);
    }
    return textLines.length?{w:Math.max(32,...textLines.map(line=>line.length*6.8+16)),h:Math.max(22,textLines.length*15+10)}:undefined;
  };
  const slots=capacity?allocateChannels(obstacles,indices.map(index=>{
    const e=model.edges[index]!;return {index,source:terminal(e.from,e.to),target:terminal(e.to,e.from)};
  })).assigned:undefined;
  const routes=new Map<number,RouteEntry>();
  const routeOne=(index:number,others:Point[][],disjoint:boolean,reserved:Rect[]=[]):RouteEntry|undefined=>{

    const edge=model.edges[index]!;
    const source=terminal(edge.from,edge.to), target=edge.from===edge.to?source:terminal(edge.to,edge.from);
    const blocked=reserved.length?[...obstacles,...reserved]:obstacles;
    const route=routeOrthogonal(source,target,blocked,others,crossingPenalty,disjoint,reservations?.get(index),channels,slots?.get(index));
    if(!route)return undefined;
    const path=[{x:source.x+source.w*route.exit.x,y:source.y+source.h*route.exit.y},...route.points,
      {x:target.x+target.w*route.entry.x,y:target.y+target.h*route.entry.y}];
    for (let i=1;i<path.length;i++) {
      if (blocked.some(rect => segmentHitsRect(path[i-1]!,path[i]!,rect))) {
        return undefined;
      }
    }
    return {route,path};
  };
  const jointResult=joint?routeWithLabels(indices.map(index=>{const size=labelSize(model.edges[index]!);return {index,...(size?{size}:{})};}),labelObstacles,pageBounds,
    (index,paths,reserved)=>routeOne(index,paths,true,reserved)??routeOne(index,paths,false,reserved)):undefined;
  if(joint&&!jointResult)throw new C4PprError("joint route/label reservation failed");
  if(jointResult){
    if(jointRipup)negotiateJoint(jointResult,indices.map(index=>{const size=labelSize(model.edges[index]!);return {index,...(size?{size}:{})};}),labelObstacles,pageBounds,
      (index,paths,reserved,disjoint)=>routeOne(index,paths,disjoint,reserved));
    for(const [i,r] of jointResult.routes)routes.set(i,r);
    used.push(...jointResult.paths);
  }else for(const index of indices){
    const entry=routeOne(index,used,avoidShared);
    if(!entry)throw new C4PprError("cannot route edge #"+index+" without crossing a node");
    used.push(entry.path);routes.set(index,entry);
  }
  // Bound the optional expensive search; large graphs retain the existing
  // deterministic route order. Never relax obstacle clearance.
  const global=negotiate&&model.edges.length<=80;
  if(global){
    negotiateRoutes(routes,routeOne);
    used.splice(0,used.length,...[...routes.values()].map(r=>r.path));
  }
  const globalLabels=jointResult?.labels??(global?allocateLabels(model.edges.flatMap((e,index)=>{
    const size=labelSize(e);
    return size? [{index,size,path:routes.get(index)!.path}]:[];
  }),labelObstacles,used,pageBounds,channels||association):undefined);
  for (const [index, edge] of model.edges.entries()) {
    const kind = edge.numbers !== undefined ? "flow" : "call";
    const stroke = C4PPR_STYLES.lifecycle[edge.lifecycle ?? "existing"];
    let style =
      (kind === "flow"
        ? `endArrow=classicThin;strokeColor=${stroke};edgeStyle=orthogonalEdgeStyle;jumpStyle=arc;html=1;labelBackgroundColor=none;fontSize=11;`
        : `endArrow=classicThin;strokeWidth=2;strokeColor=${stroke};edgeStyle=orthogonalEdgeStyle;jumpStyle=arc;html=1;labelBackgroundColor=none;fontSize=11;`) +
      (edge.interaction === "async" || edge.interaction === "conditional" || edge.access?.modes.includes("deny") || edge.access?.modes.includes("ask") ? "dashed=1;" : "") +
      (edge.access ? "labelBackgroundColor=#ffffff;" : "");
    if(model.contrastText)style+="fontColor=#222429;";
    const routed = routes.get(index)!.route;
    // mxGraph rotates the normalized connection constraint with direction=south.
    // Route in world coordinates, serialize the inverse transform for the viewer.
    const localPort=(id:string,p:Point):Point=>{
      const node=model.nodes.find(n=>n.id===id)!;
      return C4PPR_STYLES.elements[node.kind].direction==="south"?{x:p.y,y:1-p.x}:p;
    };
    const exit=localPort(edge.from,routed.exit),entry=localPort(edge.to,routed.entry);
    style=style.replaceAll("edgeStyle=orthogonalEdgeStyle","edgeStyle=segmentEdgeStyle")+
      `exitX=${exit.x};exitY=${exit.y};entryX=${entry.x};entryY=${entry.y};exitPerimeter=0;entryPerimeter=0;noEdgeStyle=1;labelBackgroundColor=#ffffff;`;
    const access = edge.access;
    const attrs = [...new Set([...EDGE_ATTRS[kind],...Object.keys(EDGE_ATTR_FIELD).filter(attr=>edgeAttrValue(edge,attr)!=="")])].map((attr) => ` ${attr}="${esc(edgeAttrValue(edge, attr))}"`).join("") +
      (edge.displayRef ? ` c4DisplayRefId="${esc(edge.displayRef)}"` : "") + (edge.ref ? ` c4Ref="${esc(edge.ref)}"` : "") + (edge.sourceId ? ` c4SourceId="${esc(edge.sourceId)}"` : "") +
      (access ? ` c4Access="${esc(access.modes.map(mode => mode === "proposal" ? "W: proposal" : mode).join(" / "))}" c4Evidence="${esc(access.evidence)}" c4Restriction="${esc(access.restriction ?? "")}"` : "") +
      (edge.interaction ? ` c4Interaction="${esc(edge.interaction)}"` : "") + ` c4Lifecycle="${edge.lifecycle??"existing"}"`;
    const compact = model.detail === "compact";
    const heading = kind === "flow" ? edge.numbers : edge.name;
    const label = model.edgeLabels==="reference"?"<b>"+edge.displayRef+"</b>":(edge.ref ? "<b>%c4Ref%</b> " : "") + (compact ? (heading ? (kind === "flow" ? "<b>%c4Numbers%</b>" : "<b>%c4Name%</b>") : "") : edgeLabel(kind, edge)) +
      (access ? "<div><b>%c4Access%</b> · %c4Evidence%</div>" + (compact ? "" : "<div>%c4Restriction%</div>") : "");
    const size=labelSize(edge);
    const path=routes.get(index)?.path;
    const placement=globalLabels?.get(index)??(path&&size?placeEdgeLabel(path,size,labelObstacles,used.filter(p=>p!==path),pageBounds):undefined);
    if (placement?.crowded && model.quality !== "review") throw new C4PprError(`edge #${index+1} label has no clear estimated placement; split the view or shorten the label`);
    if(placement) labelObstacles.push(placement.box);
    const display=safeLabel(label,{...Object.fromEntries(Object.keys(EDGE_ATTR_FIELD).map(k=>[k,edgeAttrValue(edge,k)])),c4Ref:edge.ref,c4Access:access?.modes.map(m=>m==="proposal"?"W: proposal":m).join(" / "),c4Evidence:access?.evidence,c4Restriction:access?.restriction});
    lines.push(
      `        <object label="${esc(display.html)}" placeholders="1"${attrs}${display.extra}${placement?.crowded ? ' c4LabelPlacement="review"' : ""} id="edge_${index + 1}">`,
    );
    lines.push(
      `          <mxCell style="${esc(style)}" edge="1" parent="${model.relationshipLayers?"relation_layer_"+relationshipLayerKey(edge):"1"}" source="${esc(cellId(edge.from))}" target="${esc(cellId(edge.to))}">`,
    );
    // Never let the viewer choose a new route silently.
    lines.push(`            <mxGeometry x="${placement?.relativeX??routed.labelX}" relative="1" as="geometry"><Array as="points">${routed.points.map(p=>`<mxPoint x="${p.x}" y="${p.y}" />`).join("")}</Array><mxPoint as="offset" x="${placement?.offset.x??0}" y="${placement?.offset.y??-12}" /></mxGeometry>`);
    lines.push("          </mxCell>");
    lines.push("        </object>");
  }
  return {metrics:measureLayout(used,[...rectangles].filter(([id])=>!descriptors.has(id)).map(([,r])=>r),pageBounds),...(slots?{channelAssignments:[...slots].map(([index,slot])=>({index,slot}))}:{})};
}

function nodeAttrValue(node: C4PprNode, attr: string): string {
  const field = NODE_ATTR_FIELD[attr];
  if (field === undefined) return "";
  return node[field] ?? "";
}

function edgeAttrValue(edge: C4PprEdge, attr: string): string {
  const field = EDGE_ATTR_FIELD[attr];
  if (field === undefined) return "";
  return edge[field] ?? "";
}

function emitLegend(model: C4PprModel, plan: Plan, lines: string[]): void {
  lines.push(
    `        <mxCell value="${esc(`Легенда · C4-PPR ${model.kind}`)}" c4Decoration="legend" style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;fontColor=#000000;" vertex="1" parent="1">`,
  );
  lines.push(
    `          <mxGeometry x="${plan.legendX}" y="${TOP_PAD}" width="${LEGEND_WIDTH}" height="24" as="geometry" />`,
  );
  lines.push("        </mxCell>");
  let y = TOP_PAD + 28;
  for (const kind of NODE_KINDS) {
    if (!plan.nodes.some((cell) => cell.node.kind === kind)) continue;
    const element = C4PPR_STYLES.elements[kind];
    emitLegendEntry(
      plan,
      lines,
      y,
      element.title,
      `rounded=1;arcSize=6;html=1;whiteSpace=wrap;fillColor=${element.fill};strokeColor=${C4PPR_STYLES.lifecycle.existing};fontColor=${textColor(element,model.contrastText)};`,
    );
    y += 28;
  }
  for (const lifecycle of visibleLifecycles(model)) {
    emitLegendEntry(
      plan,
      lines,
      y,
      lifecycle,
      `rounded=0;html=1;whiteSpace=wrap;fillColor=none;strokeColor=${C4PPR_STYLES.lifecycle[lifecycle]};fontColor=#000;`,
    );
    y += 28;
  }
  if (model.state) {
    emitLegendEntry(plan, lines, y, "View: " + model.state, "text;html=1;fontStyle=1;fontColor=#000000;"); y += 28;
  }
  if (model.edges.some(edge => edge.access)) {
    for (const label of ["R — read", "W — write", "W: proposal — outbox", "ask — approval required", "deny — forbidden", "EXEC — execution", "unknown — not verified", "observed / proposed / unknown"]) {
      emitLegendEntry(plan, lines, y, label, "text;html=1;whiteSpace=wrap;fontColor=#222429;"); y += 28;
    }
  }
}

function emitLegendEntry(plan: Plan, lines: string[], y: number, label: string, style: string): void {
  lines.push(`        <mxCell value="${esc(label)}" c4Decoration="legend" style="${esc(style)}" vertex="1" parent="1">`);
  lines.push(
    `          <mxGeometry x="${plan.legendX}" y="${y}" width="${LEGEND_WIDTH}" height="24" as="geometry" />`,
  );
  lines.push("        </mxCell>");
}

export function textColor(element:C4PprElementStyle,enhance=false):string {
  if(!enhance)return element.font;
  const background=element.fill==="none"?"#ffffff":element.fill;
  const dark="#000000",light="#ffffff";
  return (contrastRatio(dark,background)??0)>=(contrastRatio(light,background)??0)?dark:light;
}
function elementStyle(kind: C4NodeKind, lifecycle: Lifecycle | undefined,enhance=false): string {
  const element = C4PPR_STYLES.elements[kind];
  const stroke = C4PPR_STYLES.lifecycle[lifecycle ?? "existing"];
  const parts: string[] = ["html=1", "whiteSpace=wrap", "metaEdit=1", "strokeWidth=3"];
  switch (element.shape) {
    case "mxgraph.c4.person2":
      // The label stays INSIDE the dark figure (white text); the default bottom
      // placement puts it on the white canvas where #fff is invisible.
      parts.push("shape=mxgraph.c4.person2", "verticalAlign=middle");
      break;
    case "ellipse":
      parts.push("ellipse","perimeter=ellipsePerimeter","verticalAlign=middle","fontSize=10");
      break;
    case "folder":
      parts.push("shape=folder","tabWidth=48","tabHeight=14");
      break;
    case "cylinder3":
      parts.push("shape=cylinder3", "boundedLbl=1", "backgroundOutline=1", "size=15");
      if (element.direction !== undefined) parts.push(`direction=${element.direction}`);
      break;
    case "mxgraph.bpmn.data":
      parts.push("shape=mxgraph.bpmn.data");
      break;
    case "dashed-container":
      parts.push(
        "rounded=1",
        "arcSize=6",
        "dashed=1",
        "dashPattern=8 4",
        "container=1",
        "collapsible=0",
        "verticalAlign=top",
      );
      break;
    default:
      parts.push("rounded=1", "arcSize=6");
      break;
  }
  parts.push(`fillColor=${element.fill}`, `strokeColor=${stroke}`, `fontColor=${textColor(element,enhance)}`);
  return parts.join(";");
}

function annotationLabel(kind:C4NodeKind):string{
  const title=kind==="annotation-warning"?"&#9888; Warning":kind==="annotation-info"?"&#9432; Information":"Annotation";
  return "<b>"+title+"</b><div>%c4Name%</div>";
}
function nodeLabel(kind: C4NodeKind): string {
  if (kind==="boundary-endpoint")return "<b>%c4Name%</b><div>[Boundary endpoint proxy]</div>";
  if (C4PPR_STYLES.elements[kind].shape==="ellipse")return "<b>%c4Name%</b>";
  if (kind === "deployment-node") {
    return "<b>%c4Name%</b><div>[instances: %c4Instances%]</div><div>%c4Specifications%</div>";
  }
  if (C4PPR_STYLES.elements[kind].attrs.length === 4) {
    return "<b>%c4Name%</b><div>[%c4Type%: %c4Technology%]</div><div>%c4Description%</div>";
  }
  return "<b>%c4Name%</b><div>%c4Description%</div>";
}

function edgeLabel(kind: "call" | "flow", edge: C4Edge): string {
  if(kind==="flow") return "<div>%c4Numbers%</div>";
  const protocol = [edge.technology ? "%c4Technology%" : "", edge.format ? "%c4Format%" : ""].filter(Boolean).join(": ");
  return (edge.name ? "<b>%c4Name%</b>" : "") + (protocol ? "<div>[" + protocol + "]</div>" : "") +
    (edge.route ? "<div>%c4Route%</div>" : "");
}

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
    .replaceAll("\t", "&#9;")
    .replaceAll("\n", "&#10;")
    .replaceAll("\r", "&#13;");
}
