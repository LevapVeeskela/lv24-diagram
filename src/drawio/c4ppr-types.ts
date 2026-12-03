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
export type Lifecycle = "existing" | "new" | "changed" | "removed";

export interface C4Node {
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
    | "deployment-node"
    | "info";
  name: string;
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
}

export interface C4Edge {
  from: string;
  to: string;
  name?: string;
  technology?: string;
  format?: string;
  route?: string;
  numbers?: string;
}

export interface C4Model {
  title: string;
  /** C2 = container/context view, DD = deployment view. */
  kind: "C2" | "DD";
  nodes: C4Node[];
  edges: C4Edge[];
  /**
   * Subsystem/boundary names, left-to-right. Nodes are grouped into a lane by
   * `C4Node.lane`; a node whose lane is absent from this list is dropped onto
   * the root canvas. Derived from node values when omitted.
   */
  lanes?: readonly string[];
}
