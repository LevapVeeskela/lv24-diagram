# Production completion roadmap

Baseline: f79c6ea / feat/c4-ppr. Scope is frozen around quality, navigation, interoperability and release hardening. No private architecture fixtures in the public repository.

| ID | Work | Acceptance |
|---|---|---|
| W7.1 | Capacity-constrained partition search | Exact node/edge coverage; compare page and duplicate counts against legacy; no budget violations |
| W7.2 | Overview and hierarchical navigation | Explicit aggregate semantics, stable IDs, page/volume index, no invented permissions |
| W7.3 | Dense graph tests | Deterministic synthetic corpus; report full render separately from estimated layout |
| W8.1 | Adaptive sizing and typography | Long/multilingual labels fit; actual viewer audit; no silent clipping |
| W8.2 | Readability and canvas audit | Report text size, contrast, bounds and density; calibrate thresholds |
| W8.3 | Semantic layers/filtering | Preserve identities and coverage; explicit filtered-view semantics |
| W8.4 | Independent SVG validation | Test standalone SVG, including labels and resource restrictions |
| W9.1 | Read-only Confluence import | Explicit credentials, GET only, bounded downloads, fail closed on SSO/redirects |
| W9.2 | Security hardening | Review parser, output paths, resource limits, dependencies; negative tests |
| W9.3 | CI and distribution | Windows/Linux clean install, build, full tests with browser, pack smoke |
| W9.4 | Release | Review complete PR, verified CI, merge, documented release; private benchmark requires authorized reference |

Do not label estimated geometry as actual rendering. Do not publish private material, rewrite existing history, or silently weaken strict gates. Corporate reference parity remains unverified until reference sources are available. Release version and publication require explicit release decision.

## Progress checkpoint (Wave 7 / beginning of Wave 8)

- W7.1: implemented bounded deterministic partition search: legacy, endpoint best-fit, source-order best-fit, connected frontier, reversed frontier. Select only a candidate with page count and node instances no worse than legacy; retain all edge indices. Dense synthetic benchmark (18 nodes / 24 edges per page):
  - 100 nodes / 500 edges: 22 pages, 243 duplicate node instances (previously 30 pages).
  - 250 nodes / 1250 edges: 53 pages, 694 duplicate instances (previously 75 pages).
  - 500 nodes / 2500 edges: 105 pages, 1142 duplicate instances (previously 150 pages / 2000 duplicate instances).
  These are decomposition results, not a proof that every page renders. Sampled estimated layouts still show crossings and shared route segments.
- W7.2: optional navigation index pages with same-document Draw.io page links, 11 detail pages plus index per volume. Original coverage remains separate. Cross-volume navigation uses the explicit volume/local-page index. Links are encoded and round-trip tested; interactive clicks in the desktop editor have not been separately tested. Aggregate topology overview remains open.
- W7.3: dense synthetic regression verifies exact coverage and deterministic improvement; full dense rendering and route-quality optimization remain open.
- W8.1: optional adaptive sizing for long visible content, shared by native and ELK placement; bounded expansion, no font shrinking; actual multilingual render regression. Catalog sizing is still default. Broader fonts/shape calibration remains open.
- W9.2: production dependency audit found critical cross-spawn advisory; compatible lockfile update from 7.0.6 to 7.1.2 resolves it. Remaining low Mermaid/KaTeX findings are recorded, not fixed by forced dependency downgrade. Full security review is still open.
- W9.3: Windows/Linux CI workflow and package inventory smoke added; local 130 tests passed, no skipped tests. Remote CI and clean installed-package execution need confirmation.

Remaining: W7.2 aggregate topology, W7.3 dense rendering/route optimization, W8.2–W8.4, W9.1, full W9.2/W9.3, W9.4 and authorized reference benchmark. Do not declare production acceptance until the open release gates are closed.

## Progress checkpoint (Wave 8 / Wave 9)

- W7.2: aggregate root-boundary overview and ACL/flow/change/unknown projections with source relationship indices implemented. Existing navigation index remains available; aggregate view does not assert source ACL or protocols. Actual desktop click behavior and native interactive visibility toggles remain unverified/unimplemented, respectively.
- W7.3: sampled actual PNG/SVG rendering of the first, middle and last pages (1, 12, 22) of a synthetic 100-node / 500-edge model. Before disjoint routing, 1/3 passed; after, 3/3 pass with zero shared route lengths. Final crossings: 58, 28, 0. This is not full dense-corpus validation, and the first two pages are not yet human-readability acceptance examples.
- W8.2: canvas clipping is a strict gate; font sizes and contrast are advisory metrics. Optional black/white contrast and bounded native raster scaling. V8 private control document: three pages, all scale 1, zero clipping, low/unknown contrast findings or missing/out-of-bounds SVG labels; minimum font 10 px, so the 12 px advisory still flags smaller labels. No corporate visual parity claim.
- W8.3: filtered separate views implemented; true interactive Draw.io layer toggles remain open.
- W8.4: standalone SVG reopened in isolated browser document; actual text ranges and expected node names checked. This uses the same Chromium engine, not an independent rendering engine or complete equivalence proof.
- W9.1: human-run GET-only Confluence CLI reader implemented; mock tests for auth, context path, exact attachment, wrong origin/page, ambiguous name, redirect, HTML and size limit. No live authorized corporate test: token absent from invoking environment.
- W9.2: offline viewer CSP, disabled stencil evaluation, XML/viewport/grid bounds, DTD/entity rejection and safe literal-label handling. This is defense in depth, not a comprehensive sandbox/security proof. Production audit: 0 high/critical, 3 low Mermaid/KaTeX findings; no forced breaking dependency changes.
- W9.3: previous commit 439332a passed Windows/Ubuntu CI. Local full suite 141/141 with browser, package inventory 142 entries, installed-package hybrid render/import smoke implemented and exercised. Updated CI adds installed-package execution.
- Private V8 round-trip: 28 nodes, 28 relationships, 11 boundaries unchanged, zero import warnings. Original ACL evidence is preserved; these are handoff-based views, not an independently verified AS-IS audit.

Open release gates: review high-crossing dense pages and broader render corpus, true layer toggles (or explicitly approve separate projections instead), desktop navigation and corporate visual benchmark with authorized originals, final security review and updated CI. No merge or package publication in this checkpoint.

## Progress checkpoint (Wave 9, reference-informed profile)

- Render-driven refinement uses actual strict geometry and configurable crossing caps. Synthetic dense sample: source pages with 58, 28, 0 crossings became 3, 2, 1 accepted pages respectively with at most 8 crossings each; all 54 sampled relationships retained. This is a sample, not a full dense-corpus render.
- Native relationship layers are emitted, with actual viewer hide/show checks and semantic round-trip. Visibility is not authorization. Interactive desktop UI click behavior remains separately unverified.
- Security: canonical path and filesystem identity checks reject input/output aliases, loopback server requires a random per-session GET header, and the rotated horizontal broker connection constraints are corrected. Local full suite: 148 passed, zero skipped, installed package smoke passed, production audit 0 high/critical and 3 low. Prior commit 6a5d717 CI succeeded on Windows and Linux.
- New local corporate reference sources are available and inspected. Opt-in structural projection supports nested boundaries, duplicate boundary names, arbitrary layer IDs, circular reference markers, external brokers, source edge identity and explicit boundary endpoint proxies. Unknown lifecycle is preserved and permissions are never inferred. Raw inventory retains unsupported details. Two small source-derived subgraphs passed strict PNG/SVG audit; the whole original documents have not been regenerated or certified. The private fixture and its contents remain outside Git.
- Optional footer-style boundaries are tested in actual rendering and round-trip. The three-view local control document passed strict rendering and preserved 28 nodes, 28 relationships and 11 boundaries with zero import warnings. Footer styling is not unconditionally better for crossings; keep it opt-in.

Remaining: exact direct boundary-endpoint representation without proxies, faithful deployment boundary metadata and annotations, unsupported stencil mapping, full reference-informed rendering and human visual acceptance, broader dense corpus, desktop navigation validation, live Confluence compatibility when authorized, updated CI and final merge/release. The original source is authoritative; a partial projection is not a verified AS-IS or pixel-identical reproduction.

## Progress checkpoint (V12)

- Prior commit bdb0379 CI passed Windows and Linux.
- Add explicit unresolved relationship inventory: preserve free-line coordinates and explicit terminals without guessing missing endpoints or relationship semantics.
- Add opt-in affinity context packing, additional edge-free grid candidates, cached port occupancy penalties, and optional SVG/semantic round-trip checks in render-driven refinement. Correct refinement of failed one-edge pages with excess isolated context.
- Full private projected corpus: first pass 26/27 pages clear, one native viewport rejection; nine pages exceeded the configured crossing target. Expanded candidate search resolved the viewport failure and reduced several crossing counts. Five remaining dense pages were subdivided into ten accepted pages. Final assembly of exact previously audited XML: 32 pages, maximum seven crossings, all projected source nodes/relationships/boundary metadata reconciled, no duplicated source relationship. This is a complete render audit of the partitioned semantic projection, not pixel parity or recovery of unspecified source lines. Private inputs and outputs remain local.
- Local full suite 153 passed, zero skipped. Remaining: monolithic C2/DD layout and human visual acceptance; direct desktop navigation verification; live authorized Confluence compatibility; unresolved-line human review; final CI and merge/release.

## Progress checkpoint (V13)

- Previous d04b111 CI passed Ubuntu and Windows.
- Indexed obstacle-grid routing and heuristic caching preserve the existing predicate/objective. Single private full-DD baseline comparison: approximately 27.4 s versus 2.0 s, with identical estimated layout metrics. Not a statistically controlled performance claim.
- Experimental corporate hierarchical placement with source-edge affinity and six candidate variants. The first full DD candidate reduced estimated canvas area by approximately 72.5%, but shared segments increased substantially and the viewport remains oversized. Full C2 also fails estimated label clearance. Neither monolith is accepted.
- Six private source-derived sample pages passed actual strict PNG/SVG and semantic round-trip checks using the new native profile; maximum two crossings. This is not a full rerender of V12.
- Added multi-depth declared-boundary overviews and short aggregate labels with stable source IDs. One of six private overview levels passed geometry and round-trip after the label change, with nine crossings (target eight not reached); five rejected. All original relationships remain accounted for by the overview inventories, not necessarily rendered. V12 verified partitioned volumes remain the acceptance baseline.
- Remaining: scalable congestion-aware routing and label allocation, high-density monolithic layout, stable incremental placement, visual human acceptance, live authorized Confluence and desktop navigation checks; final CI and merge/release.

## Progress checkpoint (V14)

- Prior commit 83d4fdc CI passed Windows and Ubuntu.
- Added bounded route negotiation, global multi-order label allocation, soft terminal reservations and MRV constraint-search fallback. Opt-in corporate candidates, budget 7–10; advanced search capped at 80 relationships. Existing default search retained.
- Local full suite 162 passed, zero skipped; installed package smoke passed.
- Final private benchmark: 7/12 strict PNG/SVG and semantic round-trip passes, all seven within eight crossings. All six sampled detailed pages have zero crossings (previous maximum two). Root DD aggregate view improved from nine to two crossings, at the same estimated 1240 × 680 canvas. Five deeper/denser aggregate views remain rejected. Soft reservations and label constraint search produced no additional accepted overview in this corpus; runtime increased. No monolithic acceptance claim. Previous 32-page V12 artifacts remain intact.
- Visual inspection of the accepted root DD overview found some labels displaced far from their own paths; geometry clearance alone is not enough. Next: own-route label association metrics, congestion-aware routing channels and bounded spatial decomposition, true global placement/routing co-optimization, incremental placement. Human acceptance and live authorized Confluence/desktop checks remain open. Final CI and release pending.

## Progress checkpoint (V15)

- Prior commit 85894c5 CI passed Windows and Ubuntu. Local final suite: 165 passed, zero skipped.
- Add normalized rendered label-to-own-route association diagnostics and opt-in association-aware allocation/ranking. Add soft endpoint-gap routing tracks and indexed length-weighted near-parallel congestion penalties. Corporate budgets 11–12 enable additional candidates, with advanced search still capped at 80 relationships.
- Final private benchmark: 7/12 strict PNG/SVG and round-trip passes, all within crossing cap eight; six sampled detail pages have zero crossings. The root DD overview retains two crossings. Re-rendered V14 baseline exposes one detached and ambiguous label (60 diagram units); final candidate remains the same negotiated variant. New experimental alternatives did not improve acceptance on the large private corpus. Do not claim full spatial channel reservation, monolithic rendering or human readability acceptance.
- Keep V12 accepted partitioned volumes and default candidate selection intact. Next: explicit channel capacity allocation, route-local label space before routing, reference/leader-label alternatives with identity preservation, then incremental layout. Avoid increasing search budget without evidence of a better objective. Live authorized Confluence, desktop navigation, final CI and release remain open.

## Progress checkpoint (V16)

- Previous cf9ea68 CI passed Windows and Ubuntu.
- Add joint route/label reservation candidates with budgets 13–14, preserving older candidates. Extend association-aware CSP to clear but ambiguous labels.
- Private comparison: 9/12 geometry + semantic round-trip passes vs 7/12 previously, but still only 7/12 within crossing cap eight. New C2 root overview (40 groups/50 links) has 157 crossings; new DD depth-two overview (37 groups/72 links) has 329 crossings. Root DD remains two crossings and one ambiguous/detached label at 60 diagram units. Neither newly rendered dense overview meets readability acceptance. Keep V12 as the complete verified partitioned baseline.
- Remaining: global channel-capacity allocation, prior label-space planning across all relationships, stable reference/leader-label representation, joint rip-up of routes and their labels, incremental placement, accepted dense monoliths, human visual acceptance and live authorized desktop/wiki checks.

## Progress checkpoint (V17)

- Previous c26473d CI passed Windows and Ubuntu; local V17 suite: 170 passed, zero skipped.
- Add bounded joint rip-up and label-only proposals, with atomic acceptance against the full estimated shared-length, crossing, association and length/bend objective. Corporate budgets 15–16; at most 12 replacement attempts per candidate, advanced search limit 80 edges.
- Private benchmark: 9/12 strict geometry and semantic round-trip passes, 7/12 within crossing cap eight; all six detailed samples retain zero crossings. Root DD selected joint rip-up: detached and ambiguous labels both zero (previously one each), max own-route distance 60 to 36; crossings 2 to 3, still within target. Estimated C2 root crossings fell 157 to 109, DD depth two 329 to 241 for new variants, but neither improved variant was accepted in the final rendered selection. C2 diagnostic identifies two rendered edge-text conflicts. Do not claim those estimated gains as accepted results. V12 remains the complete verified partitioned baseline.
- Remaining: reconcile estimated vs rendered label bounds, explicit channel capacity, cross-group ordering and placement optimization, incremental placement and human visual acceptance. Monoliths and full wiki/desktop acceptance remain open.

## Progress checkpoint (V18)

- Previous 7571af6 CI passed Windows and Ubuntu; final local suite 173 passed, zero skipped. Installed-package smoke passed before final candidate separation.
- Add measured label-offset repair using structured Chromium rejection, bounded search, and strict rerender. A synthetic real-Chromium regression proves a previously rejected edge-label collision can be repaired and accepted in PNG/SVG. No selected private benchmark page required a successful repair; the corporate improvement instead comes from explicitly treating the legend as a routing obstacle.
- Preserve V17 joint-ripup candidates at budgets 15–16 and add legend-protected alternatives at 17–18. Intermediate replacement of old variants regressed DD association; separate alternatives restore it. Final private benchmark: 9/12 strict geometry and semantic round-trip, 7/12 within crossing target, six detail samples with zero crossings. C2 root now selects 109 crossings vs 157 (30.6% reduction), still above target. DD root retains three crossings, zero ambiguous/detached labels, max distance 36. DD depth two retains 329 crossings; the lower estimated V17 candidate is not accepted. Final run 113.78 s. No claims of complete monolithic acceptance.
- Remaining: measured route correction for non-edge text conflicts, context-keyed font metrics cache (not implemented), channel-capacity allocation and placement/routing co-optimization, incremental layout, human visual acceptance, final CI/release. V12 remains complete verified partitioned baseline.

## Progress checkpoint (V19)

- Prior 1a0582e CI passed Windows and Ubuntu. Final local suite 177 passed, zero skipped; installed package smoke passed.
- Add bounded crossing-aware sibling placement at corporate budgets 19–20, preserving hierarchy and element sizes. Add measured single-edge waypoint detours after strict renderer rejection; synthetic Chromium regression verifies caption conflict repair, with terminal attributes unchanged. This does not implement global channel capacity.
- Final private benchmark: 11/12 strict geometry and semantic round-trip passes versus 9/12 in V18; 7/12 within crossing cap eight. C2 depth one improves 109 to 57 crossings; depth two and three now render at 59 each. DD depth two improves 329 to 134; depth one retains three crossings and unambiguous labels. DD depth three remains rejected. Six detail samples retain zero crossings. Larger C2 canvas and association trade-offs remain; no dense monolith acceptance claim. Prior accepted V12 volumes remain unchanged.
- Remaining: global corridor-capacity assignment, label ambiguity, compactness, scalable optimization beyond 80 edges, incremental placement, persistent font-metric cache, human visual acceptance, live authorized desktop/wiki checks, final CI and release.

## Progress checkpoint (V20)

- Previous f6ec8f8 CI passed Ubuntu and Windows. Final local suite 180 passed, zero skipped; installed npm package smoke passed.
- Add finite global projected-track allocation with soft route preferences, two compact joint candidates at budgets 21–22 (attempted up to 160 relationships and 80 nodes), native viewport prefiltering and sampled rendered Pareto metrics. These do not guarantee exclusive corridor occupancy or a globally optimal assignment.
- Final private benchmark: 11/12 strict geometry and semantic round-trip passes, 7/12 within crossing target, unchanged from V19. C2 root 57 crossings, depth two/three 59, DD root 3, depth two 134. Five of six detailed samples retain zero crossings; C2 sample 10 trades one crossing for 15.7% smaller measured area without association warnings. V19 remains available for zero-crossing preference. DD depth three still fails: eight native candidates rejected at estimate (five label failures, one route failure, two joint allocation failures); ELK candidates exceed native viewport budget. No change to geometry or raster limits.
- Next: stable reference-number label representation with full semantic inventory, verified paginated overview fallback, explicit capacity utilization audit and actual global routing improvements, incremental placement and final human/desktop/wiki acceptance. No monolithic acceptance claim. Private artifacts remain local.

## Progress checkpoint (V21)

- Previous 0cd59d4 CI passed Windows and Ubuntu. Final local suite 183 passed, zero skipped. Installed smoke passed before the final MCP flag addition.
- Add presentation-only stable reference labels, full JSON relationship registry, native import validation, MCP opt-in and single-first render-driven refinement fallback. Preserve exact reference codes through split and strict round-trip; semantic diff ignores presentation-only codes.
- Private DD depth-three overview (57 groups / 108 aggregate links): reference-label monolith at corporate budget 22 still rejected by native viewport constraint. Separate staged refinement with budget 3, max 10 nodes / 6 edges, actual SVG and semantic round-trip enabled: 20/20 accepted detail pages, two volumes, 21 checks, maximum one crossing. Final assembled XML imports completely; 57 groups and 108 unique aggregate relationships match input, with zero duplicates. All 158 original DD source relationship indices are accounted for by the separate aggregate inventory and full source registry. No inferred ACL and no original-line recovery claim. This is a verified paginated alternative, not a successful monolithic DD. Full 12-item monolithic benchmark was not rerun in this wave; V19/V20 artifacts remain unchanged.
- Remaining: scalable true monolith, channel utilization audit, incremental placement, human visual review, authorized desktop/wiki compatibility, final CI and release. The five unresolved original lines remain outside the semantic projection.

## Progress checkpoint (V22)

- Previous 8519930 CI passed Windows and Ubuntu. Final local suite 187 passed, zero skipped.
- Add single-native-page incremental placement, fixed compatible boundary rectangles, bounded free-slot search, optional numeric route geometry reuse and strict rendered candidate selection by crossing policy and node stability. CLI --previous protects baseline from output overwrite. Changed relationship metadata remains authoritative; changed ACL is excluded from route reuse.
- Private controlled synthetic insertion into the six-group DD root overview, equal corporate budget 22: full generation moves five groups (total displacement 306.01 model units), incremental moves zero, with 14 numerical route geometry replacements; crossings 2 vs 3, neither detached nor ambiguous labels, both pass strict PNG/SVG and semantic round-trip. Synthetic addition is not a real architecture change. Prior diagrams remain unchanged. No full corpus regression render or monolith acceptance claim.
- Remaining: hierarchy changes and boundary growth, multi-page baseline matching, explicit stability of unchanged routes beyond replacement counts, AS-IS/TO-BE comparison, human visual acceptance, authorized desktop/wiki compatibility, final CI/release. The previous verified partitioned outputs remain the production fallback.

## Progress checkpoint (V23)

- Previous ceef129 CI passed Windows and Ubuntu. Final local suite 192 passed, zero skipped; installed package smoke passed.
- Add bounded bottom/right boundary and ancestor growth, native document page matching by unique kind/title, route/boundary evolution diagnostics and MCP previousXml support. Ambiguous, unmatched or navigation-dependent pages use normal layout; changed hierarchy is not incrementally migrated.
- Private controlled DD synthetic insertion (same baseline as V22): selected incremental-reused-routes, six stationary groups, 14 geometry replacements, independently verified 15/15 matching normalized native route signatures and label offsets unchanged, three crossings, strict PNG/SVG and semantic round-trip. A synthetic AS-IS/TO-BE/diff-overlay document using the existing semantic diff API passed three rendered pages (crossings 0/0/1). The overlay is not the actual target model. No private input/output committed.
- Remaining: incremental migration of hierarchy changes and navigation pages, multi-volume identity matching, complete regression corpus, human visual/desktop acceptance, authorized live wiki compatibility, final merge/release. No claim of accepted dense monolithic DD. Prior verified partitioned volumes remain available.

## Integration checkpoint (V24)

- V23 eff5b47 CI passed Windows and Ubuntu. Added semantic guards for geometry edits, fallback for invalid baseline rectangles, safer shortlist handling, and explicit reporting of unavailable evolution diagnostics.
- Local regression suite: 195 passed before final MCP contract test; targeted CLI/MCP suite including that test: 13 passed. Installed package smoke and pack inventory smoke passed. Dependency audit: no moderate/high/critical findings; three low entries in the Mermaid/KaTeX chain. No forced incompatible dependency change.
- Re-imported exact previously audited V12 and V21 volumes: 52 pages (11 C2, 21 DD, 20 DD overview), 253 supported source relationships plus 108 aggregated overview relationships, source inventory coverage preserved, no duplicates or supported semantic loss. Five unresolved original lines remain explicitly unresolved. This is not a new 52-page raster audit.
- Merge prepared as code integration, not unconditional production sign-off: monolithic DD depth three, human visual acceptance, Draw.io Desktop and authorized live wiki validation remain open. Corporate source and output files remain outside the repository. No package publication or version bump is implied.

## Finalization checkpoint (V25 / 0.5.0)

- V24 main merge 77011ae CI passed both Ubuntu and Windows. Local final suite: 203/203, zero skipped; pack inventory smoke passed. V24 verified 52/52 fresh PNG/SVG pages and exact semantic coverage, and V25 tested the same five volumes plus the matrix using official Draw.io Desktop CLI: 53/53 pages exported; input hashes unchanged.
- Complete bounded migration of affected hierarchy branches, stable page identity across renamed/reordered baseline volumes, target navigation preservation, actual channel-use diagnostics, audited editable directed adjacency matrix (CLI/MCP).
- Private DD matrix: 57 groups, 108 aggregate links, 225 rendered labels, native scale, exact source registry/inventory coverage of 158 original supported DD relationships. All 108 cell codes present in Desktop SVG. Classic node-link DD level three remains unaccepted; use the 20-page verified alternative or the distinct matrix view.
- Prepare npm package version 0.5.0 without publishing it. Production gates still outstanding: authorized live Confluence integration, human readability/interactive Desktop navigation, five unresolved source connections without sufficient terminal/direction evidence, and truly globally optimized dense node-link layouts. Mermaid Isomorphic 3.1.0 depends on KaTeX ^0.16; three low-severity audit findings remain (no moderate/high/critical). Root npm overrides do not propagate to consumers; avoid unsupported dependency changes and document the upstream limitation. No private input/output committed.

## V26 security checkpoint (0.5.1)

- Confirmed V25 merge aa79696 CI success on both platforms. Replaced mermaid-isomorphic 3.1.0 with pinned Mermaid 12.4.1 and KaTeX 0.18.2, using local dependency assets and fresh Playwright contexts. No network connection is used for diagram assets; the external resource regression checks actual local-server request count. Render deadline and canvas/source budgets are explicit. Sanitization removes active elements and external resource references, preserving fragment markers. This is defense in depth, not a formal security proof. Production dependency audit reported zero findings at the time of validation.
- Remaining production gates: authorized live Confluence, human Desktop GUI/navigation acceptance, unresolved source lines, and dense classic node-link optimization. The 0.5.0 verified pagination and matrix fallback are unchanged.

- Final validation: 207/207 tests, zero skips; installed package smoke including actual Mermaid/math rendering and fresh dependency audit passed. Dense DD diagnostic with 57 nodes / 108 links and native corporate budget 22 plus reference labels: 8 estimated candidates, all rejected (7 label placement, 1 routing), before viewport evaluation. No quality gates relaxed; retain audited pagination and matrix.

## Acceptance review checkpoint (V27)

- V26 merge eb2b514 CI passed. Added explicit source-hash-bound topology review queue and decision application, strict schema and immutable source protections. The original import is never certified by a review decision, and unresolved metadata must be corrected at source. Private source review: five unresolved lines (four missing terminal, one unclassified; two explicit-arrow, three unspecified); no owner decisions supplied or invented. The queue and acceptance handoff remain local.
- No CONFLUENCE_TOKEN available in the current environment. Live wiki and human Desktop GUI/navigation acceptance still require authorized human participation. No publication to npm was requested. Prior 52-page strict render and 53-page Desktop CLI export results remain unchanged.
`n- Local 212 tests passed with no skips, including CLI stale-hash, source-overwrite and BOM decisions regressions; installed package smoke and production audit passed. Four source lines are topology-reviewable, one requires source metadata correction.
