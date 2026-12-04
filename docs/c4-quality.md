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

## Hybrid ELK placement, SVG and visual regression

Set `layoutEngine: "hybrid"` on a C4 page to compare two additional ELK Layered placements (RIGHT and DOWN) in the asynchronous CLI/MCP export pipeline. Native remains the default and the synchronous emitter remains native-only. ELK is used for positions and boundary dimensions, not for routing: the same orthogonal router, label placement and strict viewer audit apply. Each ELK candidate runs in a separate worker (6-second timeout, 256 MiB old-generation heap setting); the candidate size cap is 80 nodes / 160 edges. Explicit `columns` or `adaptive` selects native placement. Up to three native shortlisted candidates and two ELK candidates are rendered; the report records ELK rejection or skip reasons. This is a bounded hybrid heuristic, not a global optimum or a hard total-process memory budget. Native candidate generation must currently produce a candidate before ELK is tried. Dependency: elkjs 0.12.2 (EPL-2.0 OR GPL-3.0-or-later; see upstream license). No upstream code is copied into the project.

```powershell
node dist/src/cli.js c4 --in model.json --out architecture.drawio --png architecture.png --svg architecture.svg --matrix relationships.csv
node dist/src/cli.js visual-diff --before baseline.png --after actual.png --out visual.json --diff changes.png
node dist/src/cli.js c4-split --in model.json --out split.json --max-nodes 18 --max-edges 24
node scripts/benchmark-c4-dense.mjs
```

SVG is exported by the bundled viewer from the selected graph state, not by embedding the PNG. SVG-only CLI export still runs the strict viewer geometry audit and creates a temporary raster. SVG pages are staged with their matching XML; external/active resources are rejected by the export guard. HTML labels may use SVG foreignObject; rendering in every standalone vector editor is not guaranteed. The audit checks viewer cell geometry, not independent SVG pixel equivalence. MCP `diagram_c4_drawio` accepts `renderSvg: true`.

Visual diff compares unscaled 8-bit RGB/RGBA PNGs composited on white. Defaults: 12 per-channel pixel tolerance, 0.001 maximum changed-pixel fraction. Different dimensions fail without resizing; a same-size diff image highlights changed pixels. Exit codes: 0 pass, 1 comparison failed, 2 invalid input/error. The PNG decoder caps decoded pixels at 16 MP and bounds inflate output. This is reproducibility/change detection, not proof of semantic correctness or universal cross-platform rendering. Pin browser, fonts, viewport and toolchain for meaningful baselines.

## Budgeted decomposition

`c4-split` (MCP `diagram_c4_split`) partitions each original relationship exactly once, preserving all endpoint IDs and ACL metadata; repeated nodes are context references, not extra deployed instances. Budgets include duplicated endpoints. Isolated nodes remain covered. The report includes a node/edge-to-global-page index and original boundary/hierarchy inventory; empty/unused boundaries are inventory-only. Documents contain at most 12 pages each; multiple volumes are returned in the report. With one volume, CLI `--model` writes it separately. Budgets are not a visual quality guarantee: the native strict export must still validate each rendered page. The initial deterministic greedy partition prefers lane-local relationships but may duplicate many nodes. The dense synthetic benchmark (5 outgoing links per node) measures decomposition and samples only first/middle/last estimated layouts; it does not prove all pages render. At 500 nodes / 2500 edges, the 18-node / 24-edge budgets produce 150 pages, 13 volumes and 2000 repeated node instances. Reducing cross-page duplication and improving dense routes remains a follow-up.

## Partition search, navigation and adaptive sizing

The split optimizer compares legacy sequential partitioning with endpoint-overlap best-fit and connected-frontier strategies. It reports the baseline, candidates and selected strategy. A candidate cannot worsen either baseline page count or endpoint-instance count. Structural budgets and exact edge coverage remain mandatory. This is not a global partition optimum.

Use `c4-split --overview` (MCP `includeOverview: true`) to generate indexed documents in addition to the original partition. Each indexed volume contains an index and up to eleven detail pages. The index nodes are navigation objects, not deployed components or permissions. `indexedNavigation` maps global detail page numbers to volume/local page. Internal `pageLink` targets must exist within the same document; unsupported imported links are reported. Original linked pages must be remapped before splitting. Cross-volume links are not emitted.

Set `nodeSizing: "adaptive"` to expand nodes for long visible text while preserving catalog minimums and typography. Both placement engines and the router use the same dimensions. Width is bounded at 640 units (or the catalog minimum), height at 600; excessive visible text requires a concise summary. Text width/height estimates are heuristic, including broad CJK character widths, and the strict renderer still decides actual fit. The default remains catalog sizing for reproducibility.

## Visual acceptance, topology projections and disjoint routing

`c4-views --mode overview|acl|flow|changes|unknown` / MCP `diagram_c4_views` generate derived views with coverage indices. Overview aggregates declared root boundaries and retains internal/aggregate relationship indices; aggregate edges do not assert access or protocols. Unassigned nodes remain separate. Oversized overview or empty filter results have no renderable model. ACL and other filtered views preserve selected source metadata and explicitly list omitted nodes/edges. They are separate views, not interactive Draw.io layer toggles or a security decision.

The viewer audit now also checks actual canvas clipping and reports font size, contrast and unmeasured colors. A contrast ratio below 4.5 and rendered fonts below 12 px are advisory readability flags, not calibrated corporate acceptance criteria. `contrastText: true` selects black/white text while retaining the original fill and lifecycle palette; explicit dark text is used on headings and relationship labels. `rasterScale: "native"` requests native-scale PNG (at least 0.99) with a bounded viewport (8192 px per axis, 16 MP); oversized candidates must be partitioned. Default fit mode is preserved. Small catalog labels remain possible.

Standalone SVG validation opens the selected export in a separate browser document with restrictive CSP, measures actual text ranges within foreignObject, and checks expected component names. This is not a complete semantic SVG equivalence proof or an independent rendering engine. Internal Draw.io page links are stripped from standalone SVG only. Generated display attributes escape literal HTML-sensitive characters separately from authoritative C4 metadata; imported stale display attributes are flagged. When editing those values in Draw.io, regenerate/update the corresponding display attribute too.

Dense native search includes disjoint route candidates with extra ports, offset grid coordinates, hard exclusion of occupied route segments and crossing-aware costs. Candidate search remains bounded; the native routing grid is capped at 250000 points. Dense small views use up to 12 candidates by default (explicit budget still applies). Hybrid export can try ELK even when all native candidates fail. Hard geometry rejection is unchanged. More crossings can be the cost of avoiding shared segments: a geometrically valid dense diagram is not necessarily visually acceptable.

The loopback viewer now uses a nonce-based CSP, disables stencil evaluation, caps XML bytes and viewport size, and rejects DTD/entity declarations. External requests remain blocked. Do not render unreviewed imported XML; these are defense-in-depth controls, not a formal sandbox proof.

## Read-only Confluence

```powershell
# Set CONFLUENCE_TOKEN in the invoking environment using your approved secret mechanism.
lv24-diagram confluence-read --page 123 --base-url https://your-wiki.example/wiki --out page.json
lv24-diagram confluence-read --page 123 --base-url https://your-wiki.example/wiki --attachment architecture.drawio --out architecture.drawio
lv24-diagram c4-import --in architecture.drawio --out import-report.json
```

The explicit human-run CLI only issues GET, supports bearer or basic auth with `--user`, rejects redirects and off-origin/wrong-page downloads, requires an exact unambiguous attachment name, limits responses to 8 MiB and attachment inventory to 1000, and does not overwrite existing output. Page storage HTML is saved as data, not executed. Downloaded Draw.io XML is inspected without rendering before saving. No credentials are passed in command flags or stored in output. Confluence SSO redirects/HTML are rejected; real server compatibility needs authorized testing. This reader is intentionally not exposed as an arbitrary credential-bearing MCP URL tool. Existing human-run upload command remains separate.

## Render-driven refinement and native layers

`c4-refine` is an explicit, potentially expensive local CLI operation. It partitions by structural budgets, then uses actual Chromium PNG geometry and a configurable crossing cap (default 8). It ranks shortlisted candidates against the cap and subdivides rejected pages. Each original relationship index survives exactly once; nodes may repeat. A finite check budget (default 40, maximum 200) limits page evaluations, not wall time. Chromium is required. Exit 0 means every final page met the strict gate and crossing cap; exit 1 means unresolved/unchecked pages remain; exit 2 indicates invalid input or operational error. The report includes the exact audited XML for fully accepted volumes in `verifiedVolumes`, candidate models, coverage, and rejection reasons. Regenerating models can choose different geometry. Refinement audits PNG, not SVG.

```powershell
lv24-diagram c4-refine --in model.json --out refinement.json --max-nodes 18 --max-edges 24 --max-crossings 8 --max-checks 40
node scripts/benchmark-c4-refine.mjs
node scripts/benchmark-c4-refine.mjs --all
```

`relationshipLayers: true` emits native Draw.io visibility layers for mutually exclusive relationship categories (ACL, FLOW, changes and their combinations). The original architecture and legend stay in the base layer. Every edge has exactly one owning layer, so a combination layer must be selected to show its edges. This is visualization, not enforcement of ACL. The viewer audit toggles each layer off and on, checking affected and unaffected edge states and that nodes remain visible. All layers start visible; PNG/SVG show all relationships. Hidden imported layer state is explicitly reported as a loss because regeneration resets visibility.

## Reference-informed corporate profile

Use `c4-import --reference-profile --allow-partial` (MCP `referenceProfile: true`) to opt into a conservative structural projection of non-native C4-PPR documents. It recognizes transparent dashed containers, circular reference markers by palette, external horizontal broker symbols, arbitrary root/layer IDs and unlabelled directed arrows with resolvable endpoints. Page-title suffix C2/DD is an inferred view hint, not verified AS-IS evidence. Duplicate boundary labels are disambiguated with source IDs. Source relationship cell identity is retained separately as `sourceId`; semantic diff prefers explicit ref, then sourceId, then unique directed endpoints. No ACL is inferred from colors, arrow direction, protocols or labels.

A connection to a boundary itself is represented in the model by a stable logical boundary endpoint descriptor. With `directBoundaryEndpoints: true` (enabled automatically by the reference importer), the actual Draw.io edge connects directly to the container perimeter, without a visible proxy node. The descriptor is NOT a deployed node, service, or independently observed network port. Boundary endpoint identity is retained through import, split, filtering and semantic comparison. The opt-in `boundaryMetadata` records original names, source identity, type, instance count, specification and description separately from the layout lane key; duplicate labels therefore do not erase instance identity.

Source inventory and `sourceCoverage` distinguish original vertices, boundaries, logical endpoint descriptors and resolved original edges. Reference annotations and known external terminal/storage/web-app stencils have safe native equivalents. Warning/information presentation is a bounded PNG color heuristic, not a verified operational status; unknown images use generic annotation presentation. Original image/stencil artwork and unsupported or dangling links remain in the raw inventory, and graphical substitutions are explicitly reported. Unrecoverable lifecycle is explicitly unknown (neutral grey stroke), never treated as a change. The corporate source remains authoritative.

The strict viewer audit verifies boundary attachment coordinates as well as route and text geometry. Multiline metadata is serialized using XML character references to prevent attribute whitespace normalization; escaped HTML display labels preserve line breaks without changing authoritative text. Standalone SVG validation uses rendered HTML text for foreignObject labels.

`boundaryStyle: "footer"` enables dashed rounded containers with bottom-left titles and protected routing space; the existing header style remains default. New marker types use cardinal ports, and horizontal broker connection constraints are inverse-rotated to match the viewer's actual orientation. This is reference-informed generation, not pixel-identical recreation. Test cases in the repository are synthetic; private diagrams and their metadata must not be committed.

## Additional hardening

C4 CLI checks canonical paths and existing filesystem identity to reject hardlink/junction/symlink aliasing of inputs and outputs. This preflight does not eliminate concurrent filesystem races. The temporary loopback renderer requires a random per-session request token and GET; Playwright adds it only for requests to the exact local origin. These measures supplement, not replace, host isolation. No live corporate credentials are needed for local reference files.

## Context packing and full-corpus acceptance

The opt-in `c4-split --pack-context` / MCP `contextPacking: "affinity"` reuses spare node capacity for isolated elements sharing a declared boundary or ancestor with a page. This is context placement, not inference of a relationship. The default separate packing remains available. Render-driven refinement can split a failed page even when it has only one relationship and excess isolated context. Edge-free optimized layouts consider additional nested grid arrangements; explicit columns/adaptive and single-candidate budgets remain respected.

The import report exposes `unresolvedRelationships` separately from semantic edges. It includes source cell ID, explicit source/target IDs when present, parent cell, explicit source/target points (in the source cell's coordinate space), recognized source metadata and reason. An arrow style is not proof of an architectural relationship. Lines with missing endpoints, missing IDs or unclassified styles are not guessed or included in ACL. Review the original inventory to resolve them.

For stricter local acceptance, use:

```powershell
lv24-diagram c4-refine --in model.json --out refinement.json --pack-context --max-crossings 8 --max-checks 40 --verify-svg --verify-round-trip
```

The two verification flags are opt-in. SVG is audited in its own document, and the semantic verification compares the generated XML with the candidate model, including explicitly provided lifecycle values, without guessing missing metadata. An ambiguous relationship identity cannot pass round-trip verification. Accepted volumes retain the exact audited geometry. These checks certify the projection, not the completeness or correctness of the original architecture. Crossing caps are readability proxies, not a guarantee of human visual acceptance. Where a larger page is still too dense, partitioning may increase page count.

## Experimental corporate hierarchy layout

Set `layout: "corporate"` to evaluate deterministic hierarchical shelf packing candidates (balanced, wide, tall, source order, compact and disjoint routing). The layout preserves the declared boundary tree, actual node dimensions and terminal identity; weighted sibling affinity uses only explicit source relationships. It does not invent groups, access or dependencies. The candidate budget limits how many alternatives are evaluated. Native placement remains the default; hybrid can also consider ELK. The profile is retained in native XML import.

This is an experimental placement option, not a guarantee that an oversized or dense diagram can fit on a single sheet. Strict label, obstacle, shared-segment, viewport and rendered geometry checks remain unchanged. In particular, minimizing area can increase routing congestion. Keep the render-driven partition/refinement path as the production fallback. The routing grid now precomputes exact obstacle-blocked adjacent segments via bounded 2D difference arrays and caches the unchanged A* heuristic. Its open-interior predicate is tested against the original segment test.

The aggregate overview supports `c4-views --mode overview --depth N` (1–6; default 1) and MCP `diagram_c4_views` with `depth`. It groups nodes by their declared ancestor at that depth and retains the source-edge inventory, including internal links. Aggregate links now store the stable inventory ID in `sourceId` rather than the visible `ref` and show a short relationship count. Consumers of earlier generated overview models should use `sourceId` for this correspondence. This is an aggregate topology, not a verified access matrix or inferred transaction flow.

## Bounded negotiated routing and label allocation

For the experimental corporate profile, set `layout: "corporate", layoutBudget: 10` to include the negotiated and soft-reserved-port alternatives. Budgets 7–8 include negotiated variants, 9–10 also include reserved-port variants. Existing default candidate search is retained. Advanced variants are omitted above 80 relationships to bound local search costs.

Negotiation ranks conflicting routes by shared-segment length and proper crossings. It removes one route at a time, tries a disjoint replacement (or a soft-congestion fallback), and commits only a lexicographic improvement against all other fixed routes: shared length, crossings, then length/bends. At most 16 replacement attempts and two passes are made; an attempt may invoke the router twice. This is bounded coordinate descent, not a proof of a global optimum. Geometry clearance is still mandatory.

Soft port reservation assigns distinct available terminal fractions before routing where capacity permits, favoring the direction of the opposite endpoint. It penalizes deviations, not prohibits them. The router is free to abandon a blocked reservation. For preferred-port searches, target terminal cost is included in the goal selection. No reservation implies a network port, permission, or deployment change.

Global label allocation first compares four deterministic greedy orders. If none is clear, it searches up to 24 individually clear, spatially diversified candidates per label, using minimum-remaining-values backtracking with a 4000-state cap. A failed search is not proof of infeasibility. The strict rendered checks and existing review-mode markings are unchanged. Label-to-own-route association and perceived readability still need further visual metrics; a geometrically clear label may be too far from its relationship.

## Experimental routing tracks and label association (V15)

Use corporate layout with budget 11–12 to add endpoint-gap track coordinates and a length-weighted cost for near-parallel occupied routes. The visibility grid still checks all obstacles and retains its point budget. These are soft routing alternatives, not exclusive reserved corridors or a proof of globally optimal channel assignment. The existing 80-edge advanced-search cap remains.

Rendered geometry reports now include `labelAssociation`: measured label count, detached labels (center more than 48 normalized diagram units from their own polyline), ambiguous labels (another polyline less than eight units farther than their own), and maximum own-route distance. These are advisory heuristics, not calibrated human-perception thresholds or new strict rejection gates. The expanded corporate search uses the association penalty for label placement and candidate selection after geometry and requested crossing-cap priorities. Earlier budgets retain their previous selection criteria. A candidate channel layout is also explicitly shortlisted when available; no hard collision check is relaxed.

## Joint route and label reservation (V16)

Corporate `layoutBudget: 13` enables the joint candidate; budget 14 also enables a wider alternative. The earlier default and budget 1–12 candidates remain available. The advanced search is still limited to at most 80 relationships. Each route is planned against previously committed routes and label rectangles. It first attempts disjoint routing, then may try a non-disjoint path subject to the existing strict audit. Its label is allocated immediately, checked against previous paths, nodes and reserved text rectangles, and committed as an obstacle for later routes. Failure rejects the entire candidate. This is sequential joint reservation rather than a simultaneous global optimum, exclusive channel-capacity allocation or pre-routing label placement for all relationships. Association diagnostics remain advisory.

Association-aware CSP also attempts a solution when labels are geometrically clear but detached or ambiguous. For that branch, only individually unambiguous and attached choices are eligible; exhaustion preserves the previous clear allocation.

The private benchmark distinguishes geometric/semantic acceptance from the crossing target. Two formerly rejected large overviews now render and round-trip but substantially exceed the crossing target; they are not accepted for production readability. No private inputs or rendered outputs are stored in this repository.

## Joint rip-up and reroute (V17)

Corporate budget 15 adds joint rip-up; budget 16 adds the wider variant. Starting from a complete joint allocation, the optimizer ranks conflicting routes and attempts at most 12 single-relationship replacements across two passes. Each attempt removes the relationship's own label from its reserved obstacles, tries a label-only alternative and a newly routed alternative, and evaluates all relationships and their label associations. The route and label are committed atomically only if the estimated lexicographic objective improves: shared segment length, proper crossings, detached/ambiguous label count, then route length plus bend cost. The other label rectangles remain obstacles and the actual strict renderer remains the acceptance authority. This is bounded coordinate descent, not a simultaneous or globally optimal channel assignment. Earlier variants remain available; the advanced search limit remains 80 edges.

## Render-feedback label repair (V18)

For the experimental corporate profile with layout budget 15–18, a strict rendered-geometry rejection carries measured cell states in a structured internal error. The bounded repair stage attempts label-only offset translations for edge-label collisions using measured rectangles and polylines; it rejects non-label geometry failures. It checks candidate offsets against other routes, text, nodes and existing extents, ranks label association, and changes only numeric offset attributes of native edge objects. A maximum of eight labels per repair, two repair passes per candidate and eight repair attempts per page applies. A fresh Chromium strict render (and standalone SVG audit when requested) is mandatory before a repaired candidate can be selected. No collision tolerances are relaxed. The quality report exposes `repairAttempts` and selected `repaired` pass count. Measured states are local to the current render; there is no persistent font-metric cache.

Additional joint rip-up candidates at budgets 17–18 protect the legend rectangle during routing, not merely during label allocation. This is separate from measured-label repair: routes that hit legend text cannot be fixed by translating edge labels. Earlier layout variants remain available.

## Crossing-aware placement and measured route detours (V19)

Corporate budget 19 includes a crossing-aware hierarchical placement candidate; budget 20 also includes the wider alternative. Earlier variants remain available. For each eligible sibling set (at most 80 items and 160 aggregated links), deterministic bounded shelf-order search evaluates up to 120 proposals. The objective combines canvas area, weighted Manhattan wire length, aspect-ratio penalty and weighted proper intersections of center-to-center straight segments. That crossing term is a placement surrogate, not a prediction of final orthogonal routes. Node dimensions, declared hierarchy, and source relationships remain unchanged. Strict rendered quality selects the final candidate. Wider sheets may trade compactness for fewer intersections.

At budgets 19–20, a measured fixed-text route conflict may also trigger a bounded single-edge detour if label-only repair is not applicable. The renderer supplies its normalized view translation. The detour changes only the internal waypoint array, preserves first/last segments and terminal attributes, and checks actual measured obstacles and hypothetical geometry. It considers at most 64 full hypothetical audits, eight affected edges and 80 relationships per view; the existing two-repair-pass / eight-attempt-per-page limits still apply. A strict fresh PNG/SVG audit is mandatory. Unresolved errors are not suppressed. This is local route repair, not global channel-capacity allocation or a persistent font metrics cache.

## Channel capacity and Pareto diagnostics (V20)

Corporate budgets 21–22 add compact capacity-aware joint candidates. For up to 80 nodes and 160 edges, these two alternatives can be attempted above the previous 80-edge advanced-search limit; the other advanced variants retain their former limits. The channel planner derives free projected bands from obstacle rectangles, assigns distinct 12-unit track slots until capacity is exhausted, and uses the assigned coordinate as a soft routing preference. It does not enforce exclusive track occupancy in the eventual route, guarantee that all relationships obtain a slot, or guarantee a renderable 160-edge sheet. The actual router and strict audit remain authoritative.

The expanded profile excludes candidates exceeding the native 8192-axis / 16-million-pixel viewport budget before rendering. The estimated Pareto shortlist includes compactness and crossing extremes where available. The quality report's `tradeoffs` lists nondominated **successfully rendered** alternatives, by crossings, area and detached/ambiguous label count. This is a bounded sampled frontier, not the global Pareto frontier; the report contains metrics rather than downloadable XML for each alternative. The existing selection policy remains unchanged. A compact selected candidate can have an extra crossing within the requested crossing target. Earlier budgets and the V12 verified partitioned baseline remain available.

## Reference labels and single-first refinement (V21)

The opt-in `c4 --reference-labels --registry registry.json` mode displays a short `displayRef` on every edge. The original `ref`, `sourceId`, purpose, protocol, format, route, interaction, numbers, lifecycle and ACL remain in XML metadata and the full JSON registry. Codes derive from source identity (or original ref, then endpoint pair) plus occurrence, using a hash prefix extended on collision. Stability across reordered unique source identities is tested; anonymous parallel relationships need persistent identities for stability across edits. The codes are scoped to a view, not a universal cross-document ID. Assign before partitioning and retain them on subsequent edits. Native import validates visible reference labels against metadata. Semantic diff excludes the presentation-only code; strict refinement separately verifies code preservation. Aggregate overview links do not inherit ACL; their source-edge inventory is required to recover original relationships.

MCP `diagram_c4_drawio` accepts `referenceLabels: true` and/or `includeRegistry: true`. The former automatically returns the registry. CLI example:

```powershell
lv24-diagram c4-refine --in model.json --out report.json --reference-labels --try-single --fallback-budget 3 --max-nodes 10 --max-edges 6 --max-crossings 8 --max-checks 60 --pack-context --verify-svg --verify-round-trip
```

The single-first option consumes one check from the budget, and uses the initial partition plan if the monolithic attempt fails either strict render or crossing policy. Optional fallback layout budget limits per-page candidate search. Only completely accepted volumes contain certified XML; rejected and unchecked pages remain explicitly reported. The registry in reference-mode refinement is the full pre-partition input view. The report does not by itself certify the source architecture or original proprietary notation. Use the original source registry and overview inventory to reconcile aggregated links.

## Incremental native layout (V22)

Use `c4 --in target.json --previous baseline.drawio --out target.drawio --png target.png --svg target.svg`. The baseline must be a complete single native page, with the same view kind. Incremental mode always requires actual rendering, even without an explicit PNG output. Review mode is not supported. The baseline is read-only and must be distinct from all output paths.

The engine resolves native nested coordinates to absolute rectangles. It preserves compatible same-ID nodes with unchanged kind, dimensions and owning boundary when geometrically possible, and searches bounded free slots for added or resized nodes. Boundary hierarchy changes or insufficient free slots reject the incremental placement candidate; ordinary layout candidates remain available. Existing boundaries are fixed, not automatically expanded.

A separate candidate can reuse numerical waypoint arrays, terminal fractions and label offsets for uniquely matched, semantically identical edges with unchanged endpoint geometry. Target metadata and other styles are authoritative; previous arbitrary markup is not copied. Reused route geometry still requires a fresh strict render. The quality report exposes matched/stationary/moved/added/removed visible nodes, total/max displacement and the number of geometry replacements in the selected candidate. Estimated metrics for reused geometry are explicitly flagged as pre-reuse; actual rendered metrics are authoritative. Ranking prioritizes strict validity and crossing-cap compliance, then node stability and route reuse. The default policy without a baseline is unchanged. This is bounded incremental candidate search, not guaranteed zero-displacement or globally optimal rerouting.

## Architecture evolution (V23)

The native `--previous` mode now also accepts multi-page documents in the generated native serialization. For documents, matching is by exact unique view kind and page title rather than ordinal position. Unmatched or ambiguous pages and pages with document-relative navigation links use normal layout. For a single-to-single comparison, a title change remains allowed when view kind matches. Existing strict render and output-path protections apply. MCP `diagram_c4_drawio` accepts optional `previousXml` (up to 8 MiB) and forces actual rendering when present.

A second incremental candidate permits bounded bottom/right expansion of a fixed boundary and its ancestors to place new or resized nodes. It does not translate the existing boundary. It rejects overlap with sibling boundaries or root nodes, inadequate caption clearance, and invalid existing-node containment. Changes to the declared hierarchy still use ordinary layout. Strict renderer verification remains mandatory; expansion is not guaranteed.

The selected incremental report includes `evolution`: exact normalized native route coordinate comparisons for uniquely matched relationships (endpoint rectangles, terminal fractions and waypoints), label-offset equality, counts of ambiguous/unsupported edges, matched/resized/moved boundaries, and semantic diff summary plus changed fields. Route identity prefers sourceId then ref then endpoints; existing semantic diff retains its own identity policy. Exact native geometry equality is not a claim of pixel-identical rendering. Existing `c4-diff` produces an overlay model with new/changed/removed lifecycles and before/after values; ACL evidence is preserved. Render that overlay using the normal audited export. It is a comparison, not a deployable target architecture. No change is made to the source document.

## Integration hardening (V24)

Geometry-only label/route repairs and unchanged-route reuse must preserve the complete native imported semantic document, including presentation references and access evidence. A geometrically unusable but semantically valid matched baseline page falls back to ordinary strict layout. Invalid baseline XML is still rejected. Auxiliary evolution-report failures are explicitly reported, not mistaken for successful diagnostics. Native viewport limits also apply to baseline shortlist inclusion; a baseline cannot displace a separately shortlisted corporate candidate.

Production gates remain distinct: strict rendered geometry, semantic round-trip, the requested crossing threshold, and human readability. The legacy accepted V12 detailed volumes and V21 paginated DD overview were re-imported against their source models in V24 (52 pages, exact supported metadata and relationship coverage). That is a semantic re-verification of already audited XML, not a fresh 52-page raster render. Dense monolithic overviews still need separate visual acceptance. npm audit reports low-severity transitive Mermaid/KaTeX findings; a suggested major dependency replacement was not applied without compatibility testing. Authorized Draw.io Desktop and live Confluence verification remain outstanding.

## Finalization (V25 / 0.5.0)

- Optional persistent `pageId` (1–128 ASCII identifier characters) is serialized in native XML and matched across renamed/reordered pages and baseline volumes. Duplicate IDs in one target document are rejected; ambiguous baseline matches are skipped. Derived partitions and filters do not inherit the original page identity. CLI `--previous-list baselines.json` accepts a JSON array of 1–12 filenames relative to that list; MCP `previousXmls` accepts the corresponding XML inputs. Both enforce an aggregate 32 MiB baseline budget and per-file 8 MiB limit. All baseline paths are read-only.
- The incremental migration candidate repacks affected top-level subtrees and preserves compatible independent branches, with full-layout fallback and strict render selection. It is not a general zero-motion migration guarantee. Navigation is preserved as declared by the target document; normalized standalone links are used only for geometry, and the geometry-only semantic guard additionally compares exact link attributes. Navigation semantic comparison still requires the whole document.
- Capacity candidates report actual viewer track use, deviations, missing geometry and tracks traversed by other relationships. This measures use of assigned projected coordinates, not exclusive capacity or an optimized global multicommodity flow.
- `c4-adjacency --in model.json --out matrix.drawio --registry matrix.json [--page N] [--png matrix.png] [--svg matrix.svg]` produces a separately typed editable directed matrix with a complete source registry. The matrix uses source rows, target columns, short node/cell codes, abbreviated row names and one occupied cell per ordered pair (including parallel and self relations). An empty cell means no recorded relation, not denied access. It is not a native C4 node-link document; import the registry model for semantics. At most 80 nodes / 2500 relationships; strict real-viewer label/overflow/overlap and standalone SVG audits are mandatory. MCP `diagram_c4_adjacency` returns the audited XML, coverage and registry without persistent file writes.
- Private DD depth-three overview: 57 groups, 108 occupied relationship cells, 225/225 verified visible labels, native-scale PNG 3757 × 1841, SVG 3782 × 1865. The aggregate inventory and source registry account for 158 supported source links exactly once, including group-internal links. This is a monolithic matrix alternative, not acceptance of the original node-link monolith.
- Official portable Draw.io Desktop 32.8.0 archive SHA-256 verified against its release metadata; all five prior volumes and the matrix exported via Desktop CLI with unchanged source hashes. All 52 document page-view IDs and all 108 matrix cell codes verified, plus the single matrix page. This does not certify human visual review or interactive navigation clicks.

## Human import review (V27)

`c4-review --in source.drawio --out queue.json` reads the source through the reference profile and exports unresolved relationships, recorded endpoint evidence, and an empty decision template. It does not modify the source or infer connections. The queue is local and can contain confidential model data.

Copy the decision template to a separate decisions file. Set a reviewer name and add an explicit decision for each reviewed line: `page`, `sourceId`, `disposition` (relationship or not-relationship), and a reason grounded in owner confirmation. A relationship also requires `from` and `to`, the exact existing projected node IDs. Use `c4-review --in source.drawio --out reviewed.json --decisions decisions.json`. The source SHA-256 must match. Duplicate/stale/unknown decisions, contradicted known terminals, nonprojected endpoints, missing stable IDs, and lines carrying unresolved C4 metadata are rejected. ACL and lifecycle are never inferred from geometry. Accepted topology-only edges carry unknown lifecycle and no access field. Input files are protected against path aliasing.

The output is a reviewed projection, not an automatically certified import. The original warnings and coverage are retained, even if no review items remain. The reviewer field records a supplied assertion, not authentication or a signature. Source corrections are required for unresolved semantic metadata and IDs. Do not distribute a review queue, source file or output model without authorization.
