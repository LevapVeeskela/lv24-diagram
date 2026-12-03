/**
 * C4-PPR model contracts shared between the draw.io generator (`src/drawio/c4ppr.ts`)
 * and its CLI/MCP entry points.
 *
 * Types only by design: the rendering implementation lives in `src/drawio/c4ppr.ts`
 * (spec: docs/plans/2026-12-03-c4-ppr-spec.md, §Контракты). Keep both sides in sync
 * through this file, not through duplicated shapes.
 */

/**
 * Element classes of the corporate C4-PPR notation; the class selects the fill
 * colour from the palette (#CCCCFF business, #083F75 person, #1061B0 system,
 * #23A2D9 component, #63BEF2 module/data/function, #50565E… external variants).
 */
export type C4PprKind =
  | "business"
  | "person"
  | "system"
  | "component"
  | "module"
  | "infoobject"
  | "ext-person"
  | "ext-system"
  | "ext-component"
  | "ext-module";

/** Lifecycle encoded as the line/border colour: existing #06315C, new #7CB342, changed #FFA000, removed #F44336. */
export type Lifecycle = "existing" | "new" | "changed" | "removed" | "unknown";

/** Evidence is independent of lifecycle and permission. */
export type Evidence = "observed" | "proposed" | "unknown";
export type AccessMode = "R" | "W" | "proposal" | "ask" | "deny" | "EXEC" | "unknown";
export interface C4Access {
  modes: AccessMode[];
  evidence: Evidence;
  restriction?: string;
}
export interface C4Node {
  lifecycle?: Lifecycle;
  evidence?: Evidence;
  /** Stable id; ends up as the mxCell/object id. */
  id: string;
  kind:
    | "person"
    | "ext-person"
    | "system"
    | "ext-system"
    | "component"
    | "ext-component"
    | "module"
    | "ext-module"
    | "db"
    | "broker"
    | "ext-broker"
    | "reference-marker"
    | "external-reference-marker"
    | "neutral-reference-marker"
    | "boundary-endpoint"
    | "annotation"
    | "annotation-warning"
    | "annotation-info"
    | "ext-terminal"
    | "ext-file-storage"
    | "ext-web-app"
    | "deployment-node"
    | "info";
  name: string;
  /** Optional short visible purpose; full description remains in metadata. */
  summary?: string;
  description?: string;
  /** c4Type attribute. */
  type?: string;
  /** c4Technology attribute (components). */
  technology?: string;
  /** DD only: c4Instances. */
  instances?: string;
  /** DD only: c4Specifications. */
  specifications?: string;
  /** Owning subsystem/boundary name (lane). */
  lane?: string;
  /** Optional element number badge (corporate notation: PRD.C.x.y style). */
  num?: string;
  /** Internal Draw.io page navigation, one-based within the same document. */
  pageLink?: number;
}

export interface C4Edge {
  lifecycle?: Lifecycle;
  access?: C4Access;
  /** Interaction semantics, independent of access and lifecycle. */
  interaction?: "sync" | "async" | "conditional";
  /** Stable human-readable relationship reference, shared between views. */
  ref?: string;
  /** Presentation-only reference, distinct from semantic identity. */
  displayRef?: string;
  /** Original relationship cell ID from a reference projection; not a displayed ref. */
  sourceId?: string;
  from: string;
  to: string;
  name?: string;
  technology?: string;
  format?: string;
  route?: string;
  numbers?: string;
}

/** Original boundary identity and deployment attributes, separate from lane key. */
export interface C4BoundaryMetadata {
  lane:string;
  sourceId?:string;
  name?:string;
  type?:string;
  instances?:string;
  specifications?:string;
  description?:string;
}
export interface C4Model {
  title: string;
  /** Optional persistent page identity across renamed/reordered volumes. */
  pageId?: string;
  /** C2 = container/context view, DD = deployment view. */
  kind: "C2" | "DD" | "ACL" | "FLOW";
  /** Compact presentation preserves full data in object attributes. */
  detail?: "compact" | "full";
  edgeLabels?: "reference";
  /** Expand catalog dimensions for long visible text without reducing font size. */
  nodeSizing?: "catalog" | "adaptive";
  /** Preserve notation fills; select dark/light text for better contrast. */
  contrastText?: boolean;
  /** Native Draw.io visibility layers for mutually exclusive relationship categories. */
  relationshipLayers?: boolean;
  /** Corporate reference layout: dashed rounded boundaries with footer labels. */
  boundaryStyle?: "header" | "footer";
  /** Render boundary-endpoint descriptors as connections to the actual lane cell. */
  directBoundaryEndpoints?: boolean;
  boundaryMetadata?: readonly C4BoundaryMetadata[];
  /** Native avoids shrinking raster output to the default viewport. */
  rasterScale?: "fit" | "native";
  /** Strict by default; review permits a visibly flagged estimated crowded label. */
  quality?: "strict" | "review";
  nodes: C4Node[];
  edges: C4Edge[];
  /**
   * Subsystem/boundary names, left-to-right. Nodes are grouped into a lane by
   * `C4Node.lane`; a node whose lane is absent from this list is dropped onto
   * the root canvas. Derived from node values when omitted.
   */
  lanes?: readonly string[];
  /** Optional hierarchy between named boundaries (max depth six). */
  laneParents?: readonly { lane: string; parent: string }[];
  /** Adaptive grouping by default; columns changes placement, never routing safety. */
  layout?: "columns" | "adaptive" | "optimized" | "corporate";
  /** Maximum candidate evaluations, default bounded by graph size. */
  layoutBudget?: number;
  /** Async CLI/MCP: optional ELK placement candidates, native routing/gates retained. */
  layoutEngine?: "native" | "hybrid";
  /** Explicit scope of the view (not inferred from its title). */
  state?: "AS-IS" | "TO-BE" | "unknown";
}

/** Independent views in a single editable draw.io document. */
export interface C4Document { title: string; pages: C4Model[] }
