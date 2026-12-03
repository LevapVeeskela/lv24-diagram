/**
 * Corporate C4-PPR notation → draw.io XML emitter.
 *
 * The built-in catalog (palette, shapes, attribute sets) is derived from the
 * corporate element library "C4 PPR (reduced)" + custom color schema (wiki
 * RUARCH, pages 93554297 / 93558063). Reference fixtures live in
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
import type { C4Edge, C4Model, C4Node, Lifecycle } from "./c4ppr-types.js";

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
  "deployment-node",
  "info",
];

const LIFECYCLES: readonly Lifecycle[] = ["existing", "new", "changed", "removed"];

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

export function emitC4Drawio(model: C4PprModel): string {
  const plan = planLayout(model);
  const lines: string[] = [];
  lines.push('<mxfile host="lv24-diagram">');
  lines.push(`  <diagram id="c4-ppr" name="${esc(model.title)}">`);
  lines.push(
    `    <mxGraphModel dx="1000" dy="600" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${plan.pageWidth}" pageHeight="${plan.pageHeight}" math="0" shadow="0">`,
  );
  lines.push("      <root>");
  lines.push('        <mxCell id="0" />');
  lines.push('        <mxCell id="1" parent="0" />');
  emitLanes(plan, lines);
  emitNodes(plan, lines);
  emitEdges(model, lines);
  emitLegend(model, plan, lines);
  lines.push("      </root>");
  lines.push("    </mxGraphModel>");
  lines.push("  </diagram>");
  lines.push("</mxfile>");
  return lines.join("\n");
}

/** Spec name (docs/plans §P1) used by the CLI/MCP entry points. */
export const renderC4Drawio = emitC4Drawio;

interface LaneCell {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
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

function planLayout(model: C4PprModel): Plan {
  validateModel(model);
  // Explicit lanes win; otherwise derive from node.lane in first-appearance order
  // so that a plain C4Model (no `lanes`) still renders bounded subsystem columns.
  const laneNames =
    model.lanes ??
    [...new Set(model.nodes.map((node) => node.lane).filter((lane): lane is string => Boolean(lane)))];
  const lanes: LaneCell[] = [];
  const nodes: NodeCell[] = [];
  let maxNodeBottom = TOP_PAD;

  laneNames.forEach((laneName, laneIndex) => {
    const inLane = model.nodes.filter((node) => node.lane === laneName);
    for (const [row, node] of inLane.entries()) {
      const element = C4PPR_STYLES.elements[node.kind];
      // Child coordinates are RELATIVE to the lane container: centre
      // horizontally inside the lane, stack from just below the lane title.
      nodes.push({
        node,
        parent: `lane_${laneIndex}`,
        x: (LANE_WIDTH - element.w) / 2,
        y: LANE_TITLE_H + row * ROW_STEP,
      });
      maxNodeBottom = Math.max(
        maxNodeBottom,
        TOP_PAD + LANE_TITLE_H + row * ROW_STEP + element.h,
      );
    }
    lanes.push({
      id: `lane_${laneIndex}`,
      name: laneName,
      x: laneIndex * (LANE_WIDTH + LANE_GAP),
      y: 0,
      w: LANE_WIDTH,
      h: Math.max(MIN_LANE_HEIGHT, LANE_TITLE_H + inLane.length * ROW_STEP + MARGIN),
    });
  });

  if (laneNames.length === 0) {
    for (const [row, node] of model.nodes.entries()) {
      const element = C4PPR_STYLES.elements[node.kind];
      nodes.push({ node, parent: "1", x: MARGIN + (LANE_WIDTH - element.w) / 2, y: TOP_PAD + row * ROW_STEP });
      maxNodeBottom = Math.max(maxNodeBottom, TOP_PAD + row * ROW_STEP + element.h);
    }
  }

  const legendX = (laneNames.length > 0 ? laneNames.length : 1) * (LANE_WIDTH + LANE_GAP) - LANE_GAP + MARGIN;
  const usedKinds = NODE_KINDS.filter((kind) => model.nodes.some((node) => node.kind === kind));
  const legendRows = usedKinds.length + LIFECYCLES.length;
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

function validateModel(model: C4PprModel): void {
  if (typeof model.title !== "string" || model.title.trim() === "") {
    throw new C4PprError("model.title must be a non-empty string");
  }
  if (model.kind !== "C2" && model.kind !== "DD") {
    throw new C4PprError(`model.kind must be "C2" or "DD", got ${JSON.stringify(model.kind)}`);
  }
  if (!Array.isArray(model.nodes) || !Array.isArray(model.edges)) {
    throw new C4PprError("model.nodes and model.edges must be arrays");
  }
  const ids = new Set<string>();
  for (const node of model.nodes) {
    if (typeof node.id !== "string" || node.id === "") {
      throw new C4PprError("every node needs a non-empty string id");
    }
    if (node.id === "0" || node.id === "1" || /^lane_\d+$/.test(node.id) || /^edge_\d+$/.test(node.id)) {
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
    if (ids.has(node.id)) {
      throw new C4PprError(`duplicate node id "${node.id}"`);
    }
    ids.add(node.id);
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
  for (const [index, edge] of model.edges.entries()) {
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

function emitLanes(plan: Plan, lines: string[]): void {
  for (const lane of plan.lanes) {
    lines.push(
      `        <mxCell id="${lane.id}" value="${esc(lane.name)}" style="html=1;whiteSpace=wrap;container=1;collapsible=0;fillColor=none;verticalAlign=top;fontSize=14;fontStyle=1;" vertex="1" parent="1">`,
    );
    lines.push(
      `          <mxGeometry x="${lane.x}" y="${lane.y}" width="${lane.w}" height="${lane.h}" as="geometry" />`,
    );
    lines.push("        </mxCell>");
  }
}

function emitNodes(plan: Plan, lines: string[]): void {
  for (const { node, parent, x, y } of plan.nodes) {
    const element = C4PPR_STYLES.elements[node.kind];
    const attrs = element.attrs.map((attr) => ` ${attr}="${esc(nodeAttrValue(node, attr))}"`).join("");
    lines.push(
      `        <object label="${esc(nodeLabel(node.kind))}" placeholders="1"${attrs} id="${esc(node.id)}">`,
    );
    lines.push(
      `          <mxCell style="${esc(elementStyle(node.kind, node.lifecycle))}" vertex="1" parent="${parent}">`,
    );
    lines.push(
      `            <mxGeometry x="${x}" y="${y}" width="${element.w}" height="${element.h}" as="geometry" />`,
    );
    lines.push("          </mxCell>");
    lines.push("        </object>");
    if (node.num !== undefined && node.num !== "") {
      lines.push(
        `        <mxCell value="${esc(node.num)}" style="text;html=1;fontSize=10;fontStyle=1;align=left;verticalAlign=bottom;fontColor=#222429;" vertex="1" parent="${parent}">`,
      );
      lines.push(
        `          <mxGeometry x="${x - 6}" y="${y - 18}" width="${element.w}" height="16" as="geometry" />`,
      );
      lines.push("        </mxCell>");
    }
  }
}

function emitEdges(model: C4PprModel, lines: string[]): void {
  for (const [index, edge] of model.edges.entries()) {
    const kind = edge.numbers !== undefined ? "flow" : "call";
    const stroke = C4PPR_STYLES.lifecycle[edge.lifecycle ?? "existing"];
    const style =
      kind === "flow"
        ? `endArrow=classicThin;strokeColor=${stroke};edgeStyle=orthogonalEdgeStyle;jumpStyle=arc;html=1;labelBackgroundColor=none;fontSize=11;`
        : `endArrow=classicThin;strokeWidth=2;strokeColor=${stroke};edgeStyle=orthogonalEdgeStyle;jumpStyle=arc;html=1;labelBackgroundColor=none;fontSize=11;`;
    const attrs = EDGE_ATTRS[kind].map((attr) => ` ${attr}="${esc(edgeAttrValue(edge, attr))}"`).join("");
    lines.push(
      `        <object label="${esc(edgeLabel(kind))}" placeholders="1"${attrs} id="edge_${index + 1}">`,
    );
    lines.push(
      `          <mxCell style="${esc(style)}" edge="1" parent="1" source="${esc(edge.from)}" target="${esc(edge.to)}">`,
    );
    // Label at 25% from the source so it sits in the lane gutter, not on nodes.
    lines.push(
      '            <mxGeometry x="-0.5" relative="1" as="geometry"><mxPoint as="offset" y="-10" /></mxGeometry>',
    );
    lines.push("          </mxCell>");
    lines.push("        </object>");
  }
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
    `        <mxCell value="${esc(`Легенда · C4-PPR ${model.kind}`)}" style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;" vertex="1" parent="1">`,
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
      `rounded=1;arcSize=6;html=1;whiteSpace=wrap;fillColor=${element.fill};strokeColor=${C4PPR_STYLES.lifecycle.existing};fontColor=${element.font};`,
    );
    y += 28;
  }
  for (const lifecycle of LIFECYCLES) {
    emitLegendEntry(
      plan,
      lines,
      y,
      lifecycle,
      `rounded=0;html=1;whiteSpace=wrap;fillColor=none;strokeColor=${C4PPR_STYLES.lifecycle[lifecycle]};fontColor=#000;`,
    );
    y += 28;
  }
}

function emitLegendEntry(plan: Plan, lines: string[], y: number, label: string, style: string): void {
  lines.push(`        <mxCell value="${esc(label)}" style="${esc(style)}" vertex="1" parent="1">`);
  lines.push(
    `          <mxGeometry x="${plan.legendX}" y="${y}" width="${LEGEND_WIDTH}" height="24" as="geometry" />`,
  );
  lines.push("        </mxCell>");
}

function elementStyle(kind: C4NodeKind, lifecycle: Lifecycle | undefined): string {
  const element = C4PPR_STYLES.elements[kind];
  const stroke = C4PPR_STYLES.lifecycle[lifecycle ?? "existing"];
  const parts: string[] = ["html=1", "whiteSpace=wrap", "metaEdit=1", "strokeWidth=3"];
  switch (element.shape) {
    case "mxgraph.c4.person2":
      // The label stays INSIDE the dark figure (white text); the default bottom
      // placement puts it on the white canvas where #fff is invisible.
      parts.push("shape=mxgraph.c4.person2", "verticalAlign=middle");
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
  parts.push(`fillColor=${element.fill}`, `strokeColor=${stroke}`, `fontColor=${element.font}`);
  return parts.join(";");
}

function nodeLabel(kind: C4NodeKind): string {
  if (kind === "deployment-node") {
    return "<b>%c4Name%</b><div>[instances: %c4Instances%]</div><div>%c4Specifications%</div>";
  }
  if (C4PPR_STYLES.elements[kind].attrs.length === 4) {
    return "<b>%c4Name%</b><div>[%c4Type%: %c4Technology%]</div><div>%c4Description%</div>";
  }
  return "<b>%c4Name%</b><div>%c4Description%</div>";
}

function edgeLabel(kind: "call" | "flow"): string {
  return kind === "flow"
    ? "<div>%c4Numbers%</div>"
    : "<b>%c4Name%</b><div>[%c4Technology%: %c4Format%]</div><div>%c4Route%</div>";
}

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
