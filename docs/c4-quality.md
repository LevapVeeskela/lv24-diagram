# C4-PPR diagram quality: acceptance and implementation

## Goal and acceptance contract

A diagram is accepted for a particular model and rendered artifact, not merely because it can be generated. Source-only checks are not evidence of rendered correctness. Preserve architecture semantics and access restrictions independently of layout.

| Check | Strict acceptance |
|---|---|
| Model identity | All node IDs and relationship endpoints resolve; stable relationship references survive compact presentation. |
| Views | Separate C2 topology, ACL policy and FLOW execution when one canvas becomes overloaded; DD remains available. |
| Routing | Adaptive placement by default; explicit columns still use obstacle-aware orthogonal routing. |
| Node and label geometry | No node overlaps, edge/node penetration, edge/text intersections, label/node or label/label overlap, text overflow, or missing expected cells. |
| Shared segments | No detected overlapping unrelated route segments (the geometry audit uses its configured tolerance). |
| Evidence | Unknown or proposed access must not be presented as observed; restrictions remain in the model and object metadata. |
| Export | Strict PNG succeeds only after the offline viewer's actual cell states pass the geometry audit. Source-only output reports estimated checks separately. |
| Reproducibility | Same input and settings give deterministic source; render checks exercise the bundled draw.io viewer when Chromium is available. |

The explicit review mode permits draft output flagged by the report; it is not an acceptance override. Geometry checks use bounded tolerances and are not a substitute for architectural or human visual review. Authorization annotations do not enforce permissions.

## Three-view pattern

1. **C2 — topology:** components, boundaries and actual dependencies; use short labels and references rather than repeating protocols or policy prose.
2. **ACL — access:** actors, resources, approval conditions and read/write/deny/unknown policy. Keep actual observations distinct from proposals.
3. **FLOW — execution:** triggers, decisions, approval and artifact paths; retain stable relationship references and do not imply access or execution that is not supported by evidence.

Use one document containing multiple pages. Compact presentation keeps full descriptions and restrictions in draw.io object metadata. Prefer explicit short node summaries; avoid truncating architecture facts silently.

## Implementation and ownership

| Stage | Location | Status |
|---|---|---|
| Schema / view contract | `src/drawio/c4ppr-types.ts`, `src/mcp/server.ts` | Implemented: FLOW, compact detail, strict/review, refs |
| Placement and orthogonal routing | `src/drawio/c4ppr.ts`, `src/drawio/orthogonal.ts` | Implemented: adaptive default, obstacle avoidance, explicit columns remain safe |
| Pre-render gate | `src/drawio/c4ppr.ts` | Implemented: estimated placement and review flags |
| Actual viewer audit | `src/drawio/render.ts`, `src/drawio/render-quality.ts` | Implemented: rendered geometry and strict rejection |
| CLI and MCP | `src/cli.ts`, `src/mcp/server.ts` | Implemented: propagate quality and per-page export |
| Regression | `test/c4ppr-adaptive.test.ts`, `test/drawio-render.test.ts`, `test/render-quality.test.ts` | Implemented: routing, overloaded labels, metadata, actual render and negative fixtures |
| Further validation | Representative models with cycles, long multilingual labels, dense multi-lane graphs, scale/viewport variations | Extend benchmark corpus and human review; no universal readability guarantee |

## Repeatable verification

```powershell
npm test
node dist/src/cli.js c4 --in model.json --out architecture.drawio --png architecture.png
```

Inspect the returned quality report for every rendered page. A strict render failure must remain a failure, not be relabeled as success. Review the resulting PNGs at intended display size. Confirm the architecture model and policy with the owner, and retain source and exports outside public repositories when they contain private details.

## Layout search, nested boundaries and relationship export

The default layout search compares a bounded set of deterministic candidates: original placement, degree/flow ordering, crossing-aware routes, and different column/gutter arrangements. Use `layout: "adaptive"` or `"columns"` to retain a single strategy, or `layoutBudget: 1..12` to bound the search. Automatic budgets are 8 candidates for small models, 3 for medium models, and 1 for larger models. Source-only generation ranks estimated geometry; it does not assert visual acceptance.

PNG generation evaluates at most three distinct shortlisted layouts per page, retaining the baseline when feasible. It stages the selected XML and matching raster before writing outputs. Strict mode rejects candidates with rendered geometry violations; review mode explicitly reports unresolved issues. The score combines length, bends, proper crossings, shared segments, area and aspect-ratio penalty. It is a heuristic, not a proof of optimal readability. The report identifies the selected variant, attempts, rejected candidates, baseline scores, actual scores and audit findings.

Use `laneParents: [{ "lane": "Application", "parent": "Network" }]` for nested editable containers. Each child has one parent; cycles, unknown explicitly declared lanes and depth beyond six are rejected. The renderer audits actual containment and unrelated boundary overlaps.

```powershell
node dist/src/cli.js c4 --in model.json --out architecture.drawio --png architecture.png --matrix relationships.csv
node scripts/benchmark-c4.mjs
```

The matrix includes one row per relationship per page, preserving references, protocols, access modes, restrictions, and evidence. Missing access and evidence are `unknown`. The CSV has a UTF-8 BOM and semicolon separators, with formula-like cells escaped. MCP `diagram_c4_drawio` also supports `includeMatrix: true` for JSON rows.

The synthetic benchmark uses sparse chains, 100/250/500 nodes, one layout candidate and a 15-second per-case timeout. It tests source generation, not rendering or human readability. Dense graphs and large raster exports require separate validation. Private reference diagrams and benchmark models must remain outside the public repository.

## Graph-aware layout and semantic interchange

The candidate search also compares graph-aware sibling boundary ordering (weighted grid-distance local swaps) and alternative routing orders (longest-first/reverse). Original IDs and relationship refs remain stable. Group ordering is bounded to 30 siblings and 12 improvement passes; these are heuristics, not a global crossing minimizer. The default candidate budget is unchanged. In the private three-view regression, 8 and 12 candidates selected the same prior geometry; no layout-score improvement is claimed for that case.

Native exports include explicit C4 kind, lifecycle, node number, page state/detail, boundary/decorations and document-title metadata. Fields not visible in the chosen label are retained when present.

```powershell
node dist/src/cli.js c4-import --in existing.drawio --out import-report.json --model imported.json
node dist/src/cli.js c4-diff --before as-is.json --after to-be.json --out changes.json --model overlay.json
node dist/src/cli.js c4 --in overlay.json --out changes.drawio --png changes.png --matrix changes.csv
```

Import accepts uncompressed XML and draw.io deflate/base64/URI-encoded pages; it does not render or execute XML. Input is limited to 8 MiB, 12 pages, 50,000 XML elements per parse, depth 64 and 32 MiB of decoded inventory. DTDs, processing instructions, malformed XML and duplicate cell IDs fail closed. The report contains the SHA-256 of source UTF-8 text, parsed graph inventory including unsupported metadata and explicit inferred/loss warnings. Original files are unchanged. `complete` means no detected semantic projection loss, not pixel-identical layout preservation or independent verification of the architecture. Legacy catalog shapes/colors and legends may be inferred with warnings. Unsupported shapes, unknown metadata, and non-C4 elements remain in inventory and require review. An incomplete import writes the inspection report but will not write a model without `--allow-partial`. Keep the original Draw.io source as the authoritative visual artifact. The importer has not been validated on the unavailable corporate reference diagrams.

Diff compares same-kind pages by node ID and explicit edge ref (single unreferenced edge per directed endpoint pair is the fallback); ambiguous parallel edges or duplicate refs are rejected. For multi-page CLI sources select `--before-page N` and `--after-page N`. Access-mode ordering is normalized, lifecycle is derived from the diff, and changed values are recorded before/after. The overlay uses target values for changed entities, retains removed nodes/edges, and uses target hierarchy for retained boundaries; removed hierarchy and old endpoint values remain in the report. It does not assert that TO-BE has been implemented.

MCP tools `diagram_c4_import` (XML input, optional `includeInventory`) and `diagram_c4_diff` (two model pages) return JSON and do not write files or make external requests.
