# Changelog

All notable changes to this project are documented here. Format: Keep a Changelog, SemVer.

## [Unreleased]

- Reference-profile imports preserve boundary identity and deployment metadata, with direct native container connections.
- Map known annotation and external-device artwork to safe native elements; retain source inventory and report graphical substitutions.
- Audit rendered boundary terminals; preserve multiline XML metadata and verify multiline standalone SVG labels.

## [0.5.2]

- Add a source-hash-bound human review queue for unresolved import lines, explicit topology-only decisions, and preserved original warnings; never infer ACL from review geometry.

## [0.5.1]

- Replace Mermaid Isomorphic with direct Mermaid 12.4.1 and KaTeX 0.18.2, removing the observed three low-severity dependency audit findings.
- Isolate Mermaid browser contexts, block external asset requests, sanitize SVG resource references and bound source/render/canvas size; add real-render and installed-package regressions.

## [0.5.0]

### Added
- Stable page identities and multi-volume baselines, target navigation preservation, and bounded hierarchy migration.
- Actual viewer channel-assignment utilization diagnostics.
- Audited editable directed adjacency matrix with complete source registry, CLI and MCP support.
- Regression coverage for multi-volume updates, link preservation, matrix coverage/rendering and CLI/MCP contracts.

### Validation
- Official Draw.io Desktop CLI exported 52 previously accepted pages and a dense single-page matrix; no private artifacts included.
- Dense node-link layout and human/authorized live acceptance remain separate from automated matrix/pagination acceptance.

## [0.4.0] — 2026-12-03

### Added

- **Headless `.drawio` → PNG render** (`src/drawio/render.ts`): Playwright +
  the vendored draw.io viewer (`assets/drawio/viewer.min.js`,
  `stencils-bpmn.xml`, `shapes/mxC4.js`/`mxBasic.js`/`bpmn/mxBpmnShape2.js`,
  Apache-2.0 from diagrams.net). All external requests are intercepted and
  served/blocked locally, so rendering is offline and deterministic. Falls back
  to `--single-process` Chromium launch when the default fails.
- **CLI `c4 --png <file.png>`** — exports the PNG right after the `.drawio`
  (Chromium missing → clear error, exit 3, the `.drawio` is kept).
- **MCP `diagram_c4_drawio` `render: boolean`** — additionally writes
  `NN-slug.drawio.png` next to the source and flips the manifest/README flag.
- **`.drawio` in the diagram repository pipeline** —
  `saveDrawioDiagram()` records the file in `.diagrams.json` (`format:
  "drawio"`) and the README index through the same NN/slug pipeline as
  Mermaid; the brain digest counts drawio entries.
- **CLI `confluence-upload`** — pushes a file as a Confluence page attachment
  (`CONFLUENCE_TOKEN` env; bearer or basic via `--user`); an existing
  attachment (same filename) is updated via `POST .../attachment/{id}/data`.
  External write: a human-run utility, deliberately not exposed via MCP.

### Fixed

- The architecture-diagrams digest no longer claims "the .mmd files are the
  source of truth" — `.drawio` (C4-PPR) sources are recorded too.
- README index links `NN-slug.drawio.png` for drawio entries with a rendered
  PNG.

## [0.3.0] — 2026-12-03

### Added

- **C4-PPR draw.io generator** (`src/drawio/c4ppr.ts`): emits a valid `.drawio`
  (`mxfile`/`mxGraphModel`) from a structured model — corporate C4-PPR notation
  palette (fill = element class, stroke = lifecycle existing/new/changed/removed),
  placeholder labels driven by `c4Name`/`c4Description`/`c4Type`/`c4Technology`
  attributes (the `label` field stays derived, per the source convention),
  lane columns as subsystem boundaries, optional legend. Deterministic output.
- **CLI `c4`** — `lv24-diagram c4 --in <model.json> --out <file.drawio>
  [--title <title>]`; invalid input → message + exit 2.
- **MCP tool `diagram_c4_drawio`** — saves the generated `.drawio` into the
  docs directory under the common `NN-slug` naming.
- **Architecture lint profile** — `diagram_lint` accepts `kind: "architecture"`
  (nodes ≤ 80 by default vs 15, depth ≤ 6, optional `require_legend` warning);
  configurable via the new `lint.architecture` config section (defaults live in
  `ARCHITECTURE_LINT_DEFAULTS`, mirrored in `diagram.config.schema.json`).
  The default budget and existing behaviour are unchanged.

### Changed

- Node `lifecycle` (existing/new/changed/removed) is encoded as the border/line
  colour per the PPR notation; nodes default to `existing`.
- Types for the C4 model live in `src/drawio/c4ppr-types.ts` (shared by the
  generator, CLI and MCP tool).

### Notes

- Corporate notation fixtures in `test/fixtures/c4-ppr/` are local-only
  (git-ignored) — the repository is public, the notation belongs to the
  internal architecture space.
- Headless `.drawio` → PNG rendering and a Confluence bridge are deliberately
  out of scope (see the spec, §1 non-goals).

## [0.2.1] — 2026-11-25

### Added

- **`mcpName` in `package.json`** (`io.github.LevapVeeskela/lv24-diagram`). The MCP Registry rejects a
  package that does not declare which `server.json` name it belongs to, so `mcp-publisher publish`
  failed with `NPM package 'lv24-diagram' is missing required 'mcpName' field`. No functional change:
  tools, HTTP mode, render limits and config are identical to 0.2.0.

## [0.2.0] — 2026-11-25

### Added

- **HTTP mode (`lv24-diagram serve`)** for `diagram-api`: renders Mermaid to PNG and serves it by a
  public UUID URL. Flags: `--http-port` (default **3793**), `--host` (default **127.0.0.1**),
  `--redis-url`, `--token-env` (default `DIAGRAM_API_TOKEN`). A missing or empty token stops the
  process before it listens.
- `POST /v1/render` (token header `x-lv24-diagram-token`) returns `{id, width, height, bytes,
  mermaid}`; `GET /v1/diagrams/{uuid}.png` is public with `Cache-Control: public, max-age=3600,
  immutable`; `GET /health` reports Chromium, Redis and queue state; `GET /docs-json` and `GET /docs`
  expose OpenAPI 3 and Swagger UI.
- Render limits: 10–4000 input characters, 40 linted nodes, themes `default|base|dark|forest|neutral`,
  Mermaid `securityLevel: strict` with `click` and `%%{init}%%` rejected, concurrency **1**, queue
  **4**, timeout **10 s**, PNG long side **2400 px** (box-filter downscale). Queue overflow → 429
  `DIAGRAM_BUSY`; render/timeout/Chromium failure → 503 `DIAGRAM_UNAVAILABLE`.
- Redis-only PNG storage under `diagram:v1:png:<uuid>` with TTL **3600 s**. No in-memory fallback:
  an unavailable Redis yields 503 `STORAGE_UNAVAILABLE` on render and fetch.
- `swagger-ui-dist` and `redis` as pinned runtime dependencies; 21 new `node:test` cases (49 total)
  for auth, validation and findings, queue/429, storage 200/404/503, health, OpenAPI and PNG
  filters/downscale.

### Changed

- `renderMermaid` accepts `fullWidth` for HTTP renders; wide diagrams are rendered at intrinsic size
  instead of 100% of the page and then capped at 2400 px. Mermaid is always initialized with
  `securityLevel: "strict"` (the previous default, now explicit).

## [0.1.2] — 2026-11-24

### Added

- **`database.passwordFile`.** The password can now come from a file instead of an environment
  variable, which is the only option when the MCP host is already running and cannot be given a new
  `env` value. A relative path resolves against the config file's directory, the file is read and
  trimmed at load time, and it takes priority over `password`. A missing or empty file fails with
  the resolved path in the message and never echoes the contents. Keep the file outside
  repositories with an ACL limited to your user.
- Five config tests: parsing, relative-path resolution, file-over-inline priority, missing file and
  empty file.

## [0.1.1] — 2026-11-24

### Fixed

- **PNG dimensions were wrong.** `diagram_render`, saved diagrams and the CLI reported
  mermaid-isomorphic layout units as if they were pixels (2838×2911 vs the real 1264×1297 screenshot).
  `width`/`height` now return the true PNG pixel size parsed from the IHDR chunk (layout size when no
  PNG is produced), and the layout units are exposed separately as `layoutWidth`/`layoutHeight`, with
  `pngWidth`/`pngHeight` when a screenshot exists. No fields were removed.
- **PostGIS metadata polluted listings and ER.** Views are no longer listed by default (`includeViews`,
  `schema_tables.include_views`), and `spatial_ref_sys` is excluded via `database.excludeTables`.
  On the city database this removes 2 metadata views and the spatial reference table.
- **Dropped relations were silent.** `schema_er` now returns `skippedRelations` (count) and the first
  50 entries in `droppedRelations` when the entity budget cuts an FK, instead of quietly losing edges.
- **Nullable columns carried a misleading `"null"` comment** in the ER diagram; nullability belongs to
  `schema_columns`, not to Mermaid keys.
- README on the npm page was one commit behind (absolute paths in the OpenCode example); this release
  publishes the generic example.

## [0.1.0] — 2026-11-24

First public release. One MCP server replacing mermaid + dbhub + drawio for architecture work.

### Added

- `diagram_render` — Mermaid to SVG and PNG via mermaid-isomorphic + Chromium, PNG returned as an
  MCP image block.
- `diagram_lint` — readability budget: node count (soft/hard), graph depth, cycles, unlabeled-edge
  ratio, longest label, sequence participant and ER entity limits.
- `diagram_save` — canonical storage as `NN-slug.mmd/.svg/.png` with an idempotent `README.md` index
  and a manifest (`.diagrams.json`).
- `schema_tables`, `schema_columns`, `schema_query`, `schema_er` — PostgreSQL introspection through
  `pg_class` / `information_schema` / `pg_constraint`, read-only session, row-limited SELECT guard,
  Mermaid ER generation with PK/FK/UK markers and cardinality from uniqueness.
- `arch_scan`, `arch_diagram` — docker-compose services (including `!override`/`!reset` overlays),
  nginx `proxy_pass` with `set $var` and `upstream` expansion, package workspaces; container,
  context and deploy Mermaid views with explicit unknowns.
- `drawio_status`, `drawio_import_mermaid`, `drawio_export` — MCP client for the shared draw.io
  server at `127.0.0.1:3214` with reconnect-once semantics.
- `brain_context`, `brain_publish` — lv24-brain integration over the CLI: curated project state in,
  idempotent content-hash digest out, secret redaction, best-effort failure handling.
- CLI: `mcp`, `doctor`, `render`, `scan`, `brain`, `drawio start|status`, `init`, `version`.
- 21 unit tests covering parsing, lint rules, ER generation, compose/nginx scan, repository writes
  and secret redaction.

### Notes

- draw.io remains a separate process: it owns the editor and the extension WebSocket (3337).
- `schema_query` is guarded, not sandboxed; use a read-only database role.

### Unreleased — C4 quality and access semantics

- Add opt-in adaptive grouped layout and deterministic obstacle-aware orthogonal routing.
- Preserve lifecycle, view state, access modes and evidence across CLI/MCP and draw.io.
- Fix omission of ungrouped nodes in implicitly grouped models.
- Include offline draw.io viewer assets in the npm package.
- Add synthetic regression cases, including a 60-node view.
- Accept multi-page C2/DD/ACL documents in CLI and MCP, with per-view PNG exports.
- Fail closed on Confluence authentication redirects and unconfirmed uploads; redact credentials from REST errors.
- Default to adaptive placement and strict obstacle-aware routing, including explicit column layouts.
- Add compact views, stable relationship refs, FLOW pages and pre-render/actual viewer geometry audits.
- Audit rendered node/text/label intersections, missing cells and overlapping route segments before strict PNG export.

- Add bounded layout candidate search and actual-render selection, including baseline comparison and route metrics.
- Add nested boundary hierarchy, containment audit and unrelated boundary overlap checks.
- Stage XML and PNG before publication; report estimated and actual geometry separately.
- Generate relationship/ACL matrices from the source model via CLI and MCP, retaining unknowns.
- Add reproducible 100/250/500-node sparse-chain generation benchmark.

- Add graph-aware boundary order and alternative edge routing candidates with stable relationship identities.
- Preserve explicit semantic metadata in native Draw.io output; add bounded read-only import for plain/compressed XML, inventory and explicit loss warnings.
- Add C4 semantic diff by stable IDs/refs and lifecycle overlay, including field-level ACL changes.
- Expose import/diff in CLI and MCP; add round-trip, malformed XML, decompression limit and integration regression tests.

- Add opt-in hybrid ELK Layered placement with bounded workers and unchanged strict native routing/audit.
- Export standalone SVG from the selected Draw.io viewer state via CLI/MCP.
- Add budgeted graph decomposition with exact edge coverage and explicit context duplication inventory.
- Add PNG visual-diff CLI, repeat-render regression tests, bounded PNG decoding, and dense split benchmark.

- Optimize capacity-constrained partitioning against the legacy baseline; add optional indexed volumes with internal page links.
- Add opt-in adaptive node dimensions shared by native and ELK placement; test multilingual labels in the actual renderer.
- Add Windows/Linux CI, package inventory smoke, and production audit threshold; refresh cross-spawn lockfile to resolve the critical advisory.

- Add source-indexed aggregate topology and filtered views; do not infer permissions on aggregate edges.
- Add actual canvas clipping, advisory font/contrast metrics, optional contrast profile and bounded native-scale raster rendering.
- Validate standalone SVG text ranges and expected component names; escape literal display fields without changing semantic metadata.
- Add disjoint routing candidates, crossing accounting, hybrid fallback and sampled dense render benchmark.
- Harden offline viewer CSP, XML and viewport limits; add explicit GET-only Confluence reader with bounded downloads and no redirects.
- Add installed-package smoke test to CI.

- Add actual-render-driven partition refinement with a crossing cap and exact original relationship coverage.
- Add native relationship visibility layers, audited toggles and stable source-cell identities.
- Add opt-in reference projection, footer boundaries, reference markers and explicit boundary endpoint proxies; preserve unknown lifecycle.
- Correct horizontal broker connection coordinates; reject aliased output paths and require loopback render session authentication.

- Add explicit unresolved source relationship inventory, optional context-affinity packing, compact edge-free layout candidates and cached routing port occupancy.
- Add opt-in SVG and semantic round-trip gates to actual render-driven refinement; subdivide rejected one-edge pages containing excess context.

- Index obstacle-grid segments and cache routing heuristics; add experimental hierarchy-aware corporate placement.
- Add overview depth and retain aggregate relationship identities in sourceId with shorter visible count labels.

- Add bounded conflict-negotiated orthogonal routes, soft terminal reservations and multi-order label allocation with capped constraint-search fallback in the experimental corporate profile.

- Add rendered own-route label association metrics and experimental soft spatial routing tracks with length-weighted near-parallel congestion cost.

- Add optional joint route/label reservation candidates (corporate budgets 13–14) and association-aware CSP fallback for geometrically clear but ambiguous labels.

- Add bounded atomic joint route/label rip-up candidates for corporate layout budgets 15–16.

- Add structured rendered-geometry rejection and bounded measured-label offset repair with mandatory strict rerender for experimental corporate budgets 15–18; add optional legend-protected routing candidates at budgets 17–18.

- Add bounded crossing-aware hierarchical shelf placement and measured fixed-text route detours (experimental corporate budgets 19–20).

- Add experimental finite projected-channel slot allocation, bounded large-view capacity candidates, native viewport prefiltering and sampled rendered Pareto diagnostics (corporate budgets 21–22).

- Add opt-in short relationship display references, full registry export, stable import and partition semantics, and single-first audited refinement fallback.

- Add native single-page incremental placement and audited unchanged-route reuse with displacement metrics and normal layout fallback.

- Extend incremental native layout to uniquely matched document pages and bounded boundary growth; expose route/boundary stability and semantic evolution metrics; accept baseline XML in MCP generation.

- Harden geometry-only semantic preservation, baseline fallback and candidate selection; add baseline hardlink and incremental MCP regressions.
