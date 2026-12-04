# lv24-diagram

Architecture-as-code MCP server for real projects: render and lint Mermaid diagrams, build ER
diagrams from a **live** PostgreSQL schema, scan a repository into an architecture view, drive a
shared draw.io editor, and keep [lv24-brain](https://github.com/LevapVeeskela/lv24-brain) in sync.

One server instead of three (mermaid + dbhub + drawio), with the workflow glue those tools lack.
**Docs:** [Architecture](docs/ARCHITECTURE.md) · [Docs map](docs/README.md) · [Agent entry](AGENTS.md).

```text
agent ──stdio──> lv24-diagram ──┬── Mermaid 12 + isolated Chromium   (SVG/PNG)
                                ├── pg (read-only catalog queries)  (tables/columns/FK → ER)
                                ├── docker-compose + nginx + package.json (arch scan)
                                ├── MCP client → 127.0.0.1:3214     (draw.io editor)
                                └── brain CLI                        (context in, digest out)
```

## Status

| Item | Value |
|---|---|
| Version | **0.2.1** (2026-11-25) — owned by `package.json`, `src/version.ts`, `server.json` |
| License / package | Apache-2.0 · public npm `lv24-diagram` · MCP Registry `io.github.LevapVeeskela/lv24-diagram` |
| Runtime | Node ≥ 22.5, ESM, strict TypeScript; Chromium for rendering |
| Ship state | 0.2.1 published; HTTP mode since 0.2.0; no functional change in 0.2.1 |
| Verification | `npm test` — 49 `node:test` cases (see [CHANGELOG](CHANGELOG.md)) |

## Why another MCP

- **Checks before pretty pictures.** `diagram_lint` enforces node, depth, cycle, and label budgets.
- **ER from the catalog, not memory.** `pg_class`, `information_schema`, and `pg_constraint`; no guesses.
- **Architecture from files.** Compose, nginx `proxy_pass`/`set`/`upstream`, packages; unknowns reported.
- **Brain in the loop.** Project context in; one idempotent digest out.

## Install

```bash
node -v                      # >= 22.5
npm i -g lv24-diagram
lv24-diagram version
```

Windows: install under the Node you actually use (`npm prefix -g` tells you where). Rendering needs
Chromium; if it is missing, run `npm i -g lv24-diagram --allow-scripts=lv24-diagram` or
`npx playwright install chromium` from the package directory.

## Configure

```bash
cd <repo> && lv24-diagram init      # writes diagram.config.json
```

```jsonc
{
  "docs": { "dir": "docs/architecture", "theme": "default" },
  "database": {
    "kind": "postgres", "host": "127.0.0.1", "port": 5432,
    "database": "app", "user": "readonly_user",
    "password": "${APP_DB_PASSWORD}",             // env substitution
    "passwordFile": "C:/Users/me/.config/lv24-diagram/db-password", // wins over password
    "schemas": ["public"], "excludeTables": ["spatial_ref_sys"],
    "includeViews": false, "statementTimeoutMs": 15000, "maxRows": 500
  },
  "drawio": { "url": "http://127.0.0.1:3214/mcp", "editorUrl": "http://127.0.0.1:3214/" },
  "arch": { "maxFiles": 4000 },
  "brain": { "enabled": true, "project": "my-project" }
}
```

Discovery order: `--config`, `$DIAGRAM_CONFIG`, `./diagram.config.json`,
`~/.config/lv24-diagram/config.json`. `${VAR}` is expanded at load time; a missing variable is a
hard error. The full key list is in [diagram.config.schema.json](diagram.config.schema.json).

Secrets: use `passwordFile` when the MCP host is already running and cannot receive a new environment
variable. A relative path resolves against the config directory; the file is trimmed at load and wins
over `password`. A missing or empty file is a hard error that names the path and never echoes the
contents. Keep it outside repositories with an owner-only ACL.

## OpenCode

```jsonc
{
  "mcp": { "servers": { "lv24-diagram": {
    "type": "local",
    "command": ["node", "<npm-prefix>/node_modules/lv24-diagram/dist/src/cli.js", "mcp"]
  } } }
}
```

Use the absolute script path; do not route the server through `npx`.

## Tools

| Tool | What it does |
|---|---|
| `diagram_render` | Mermaid → SVG + PNG (image content block) |
| `diagram_lint` | Readability budget: nodes, depth, cycles, edge labels, label length |
| `diagram_save` | Store `NN-slug.{mmd,svg,png}`, update `README.md` index, publish to brain |
| `schema_tables` | Tables/views with row estimates from PostgreSQL |
| `schema_columns` | Columns, types, nullability, PK/UK |
| `schema_query` | One read-only `SELECT`/`WITH`, row-limited |
| `schema_er` | Mermaid `erDiagram` from the live schema, optionally rendered and saved |
| `arch_scan` | Compose + nginx + packages → services, edges, unknowns |
| `arch_diagram` | `container` / `context` / `deploy` Mermaid view from the scan |
| `drawio_status` | Health of the shared draw.io server and connected documents |
| `drawio_import_mermaid` | Mermaid → native draw.io cells (replace/add/new-page) |
| `drawio_export` | Page → PNG / SVG / XML at an absolute path |
| `brain_context` | Goal, next action, active items from lv24-brain |
| `brain_publish` | Idempotent digest note for the saved diagram set |

CLI: `mcp`, `serve`, `doctor`, `render`, `scan`, `brain`, `init`, `version`.

## HTTP mode (diagram-api)

`lv24-diagram serve` runs an opt-in HTTP service that renders Mermaid to PNG and serves the image
by a public UUID URL (used by the city AI diagram desk). The stdio MCP command is unchanged.

```bash
export DIAGRAM_API_TOKEN="..."      # required, must not be empty
lv24-diagram serve --http-port 3793 --redis-url redis://127.0.0.1:6379
```

| Endpoint | Auth | Behaviour |
|---|---|---|
| `GET /health` | no | `{status, chromium, storage, queue}` |
| `POST /v1/render` | `x-lv24-diagram-token` | Mermaid → PNG, stored for one hour |
| `GET /v1/diagrams/{uuid}.png` | no | `image/png`, `Cache-Control: public, max-age=3600, immutable` |
| `GET /docs-json` · `GET /docs` | no | OpenAPI 3 JSON · Swagger UI |

```bash
curl -s http://127.0.0.1:3793/health
```

Request body: `mermaid` 10–4000 characters, `theme` `default|base|dark|forest|neutral`, optional
`title` 1–80. Rendering is capped at **40 nodes** and uses Mermaid `securityLevel: strict`; `click`
and `%%{init}%%` are rejected with 400 `DIAGRAM_INVALID` plus `findings[]`. Concurrency is **1**, the
waiting queue is **4**, the render timeout is **10 s**, and the PNG long side is capped at **2400 px**.
A full queue returns 429 `DIAGRAM_BUSY`; a render failure, timeout, or missing Chromium returns
503 `DIAGRAM_UNAVAILABLE`.

PNGs live in Redis under `diagram:v1:png:<uuid>` with TTL **3600 s**; there is no in-memory fallback.
When Redis is unavailable, render and fetch return 503 `STORAGE_UNAVAILABLE`, and `/health` reports
`storage: "down"`. A missing or empty token stops the process before it listens.

The default bind is `127.0.0.1`. In a container, bind the container interface and publish only on an
internal Docker network — never on the host's public interface. Logs go to stderr and contain neither
the token nor diagram text.

## draw.io

The editor is one shared HTTP server per machine (port **3214**, WebSocket **3337**), because two
instances fight over the extension port.

```bash
lv24-diagram drawio start        # headless editor on 127.0.0.1:3214
```

Open `http://127.0.0.1:3214/` once to connect a document; without it the tools return
`No connected Draw.io documents` (expected, not a fault). Keep the tab visible — Chrome moves
background tabs to bfcache and drops the WebSocket.

## Brain sync

`brain_context` runs `brain open . --json` and returns `goal`, `next_action`, `active`.
`diagram_save`, `schema_er`, and `arch_diagram` publish one digest unless `publish_to_brain: false`;
publishing is skipped when the manifest content hash was already published (note id and hash live in
`docs/architecture/.diagrams.json`). Notes contain names, counts, and paths only; `redactSecrets`
strips `user:pass@` and `password=`/`token=` patterns. If the brain CLI is missing or the project is
unregistered, the diagram is still saved and the sync failure is reported.

## Security

- Everything is local: stdio transport; draw.io bound to `127.0.0.1`.
- Database access is read-only by construction: read-only session, `db_datareader`/`SELECT`-only
  role, and a SQL guard that is explicitly a **guardrail, not a permission boundary**.
- No secrets in configs, notes, or diagrams (`${ENV}` or `passwordFile`; errors reveal paths only);
  `arch_scan` never reads `.env*` contents.

## Development

```bash
npm install
npm run build
npm test               # node:test, 49 tests
node dist/src/cli.js doctor
```

## Documentation

| Doc | What it covers |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System context, components, layer DAG, flows, storage, deployment, guardrails |
| [docs/README.md](docs/README.md) | Documentation map by audience |
| [docs/design.md](docs/design.md) | Rationale for the one-server design and its trade-offs |
| [docs/architecture/README.md](docs/architecture/README.md) | Generated index of numbered diagrams; `.mmd` is the source, `.svg`/`.png` are generated |
| [AGENTS.md](AGENTS.md) · [CHANGELOG.md](CHANGELOG.md) · [SECURITY.md](SECURITY.md) | Agent rules · released surface and limits · vulnerability reporting |

## License

Apache-2.0.


### Adaptive C4-PPR layout and access metadata

The default searches a bounded set of deterministic layout candidates; explicit `adaptive` or `columns` selects one strategy, not weaker routing safety. Set `state: "AS-IS" | "TO-BE" | "unknown"` explicitly. Nodes accept lifecycle and evidence; edges accept `access: { modes: ["R", "ask"], evidence: "proposed", restriction: "Human approval" }` and `interaction: "conditional"`. Access labels describe policy, not a permission boundary. Use separate credentials and filesystem/API ACLs to enforce restrictions. Keep private reference diagrams outside public repositories.

For multi-view documents supply `{ "title": "Architecture", "pages": [ ... ] }` (1–12 C2/DD/ACL/FLOW models). CLI and MCP save one editable .drawio; subsequent PNGs use a `.page-N` suffix. The manifest links the first PNG. The human-only Confluence CLI fails closed on authentication redirects, malformed REST responses and unconfirmed uploads.

Use `detail: "compact"` with optional node `summary` and edge `ref` to keep diagrams readable; full descriptions and restrictions remain in object metadata. `quality: "strict"` is default: estimated label conflicts reject generation, and PNG export checks actual viewer geometry (routes, text, labels, shared segments, cell counts). `quality: "review"` permits flagged drafts, not acceptance. With no PNG, only pre-render checks apply. See [quality acceptance and development plan](docs/c4-quality.md).

The optimizer ranks length, bends, crossings, shared segments, area and aspect ratio; PNG export compares up to three shortlisted rendered candidates including the baseline when available. Use `layoutBudget` (1–12), `laneParents` for nested boundaries, `--matrix relationships.csv` in CLI or `includeMatrix: true` in MCP. See [quality and benchmark details](docs/c4-quality.md).

### Import and compare C4 views

`c4-import --in existing.drawio --out report.json --model model.json` extracts supported C4 metadata from plain or compressed pages without rendering. Review inferred/loss warnings; partial model export requires `--allow-partial`. The report retains original cell inventory, not a pixel-identical regenerated layout. `c4-diff --before before.json --after after.json --out diff.json --model overlay.json` compares stable IDs and relationship refs, including ACL changes; use explicit page numbers for multi-page input. MCP equivalents: `diagram_c4_import`, `diagram_c4_diff`. See [quality and interchange contract](docs/c4-quality.md).

### Hybrid layout, vector export and large models

Use `layoutEngine: "hybrid"` to opt into bounded ELK placement candidates in CLI/MCP; native routing and strict quality checks remain mandatory. Export standalone vector SVG with `c4 --svg architecture.svg` or MCP `renderSvg: true`. `visual-diff` compares PNG baselines without resizing; `c4-split` / `diagram_c4_split` partition large models while reporting coverage and repeated context nodes. See [quality limits and examples](docs/c4-quality.md).

Partition search now minimizes page count and repeated endpoints relative to its baseline. Use `c4-split --overview` / MCP `includeOverview: true` for optional indexed volumes with internal page links. Set `nodeSizing: "adaptive"` for bounded expansion of long labels, retaining the actual geometry gate. See [production roadmap](docs/production-roadmap.md) for release criteria and known gaps.

### Visual acceptance and read-only reference import

Use `contrastText: true` and `rasterScale: "native"` for improved contrast and full-scale PNG subject to a bounded viewport. Quality reports include canvas clipping, font size, contrast and standalone SVG text checks. `c4-views` / `diagram_c4_views` provide aggregate topology and filtered views with source coverage. The explicit `confluence-read` CLI reads page storage or an exact attachment with `CONFLUENCE_TOKEN`; it never follows redirects or mutates Confluence. See [quality limits](docs/c4-quality.md) and [production roadmap](docs/production-roadmap.md).

### Quality-aware partitioning and reference profiles

`c4-refine` uses actual render results and a bounded crossing threshold to subdivide dense views. `relationshipLayers: true` enables native visibility layers. `boundaryStyle: "footer"` enables reference-inspired dashed boundaries. `c4-import --reference-profile --allow-partial` extracts a conservative structural projection with source-cell coverage, native annotation and stencil equivalents, boundary metadata and direct boundary connections; unsupported semantics remain in inventory, and no ACL is inferred. See [quality contract](docs/c4-quality.md).

For dense views, `c4-refine --pack-context --verify-svg --verify-round-trip` combines context-aware packing with actual render and semantic acceptance checks. Unresolved source connections are reported separately; the importer does not infer absent endpoints or access rights.

Experimental `layout: "corporate"` uses hierarchy-aware packing and source-edge affinity without shrinking catalog text or relaxing geometry checks. `c4-views --mode overview --depth N` controls the declared-boundary aggregation level. Dense monolithic views may still require refinement.

For bounded negotiated routing, soft port reservations and alternative label allocation in the experimental corporate profile, use `layout: "corporate", layoutBudget: 10`. Advanced variants are limited to views with at most 80 relationships. They do not bypass strict geometry or semantic validation.

The quality report includes advisory `labelAssociation` metrics. Corporate `layoutBudget: 12` includes experimental soft routing tracks and a separate label-association-aware placement candidate.

Experimental corporate `layoutBudget: 22` adds soft finite channel allocation and sampled rendered Pareto tradeoffs. Capacity variants can attempt up to 160 relationships within the node limit; successful rendering is not guaranteed.

Use `c4 --reference-labels --registry registry.json` for short display-only relationship identifiers, or `c4-refine --reference-labels --try-single --fallback-budget 3 --verify-svg --verify-round-trip` for a single-first audited paginated fallback. Original semantic metadata is retained.

Use `c4 --in target.json --previous baseline.drawio --out target.drawio` for audited single-page incremental native placement, unchanged-route geometry reuse and normal layout fallback. The baseline is read-only.

Incremental layout also matches unique native document pages by kind/title, attempts bounded boundary growth, and reports route/boundary and semantic evolution metrics. MCP accepts `previousXml`. Ambiguous and navigation-dependent pages use normal layout.

### Stable multi-volume updates and dense topology matrix (0.5.0)

Assign unique persistent `pageId` values to views. Use `c4 --previous-list baselines.json` (JSON array of relative baseline filenames) or MCP `previousXmls` to match renamed/reordered pages across volumes. The target controls navigation and semantics; compatible independent branches can remain fixed after hierarchy changes. For dense topologies use `c4-adjacency --in model.json --out matrix.drawio --registry matrix.json --png matrix.png --svg matrix.svg` or MCP `diagram_c4_adjacency`. This is a separate audited directed matrix, not a C4 node-link monolith or permission decision; retain the registry. See docs/c4-quality.md for scope and limits.

### Human review of unresolved source lines

Run `lv24-diagram c4-review --in source.drawio --out queue.json` to create a source-hash-bound review queue. Apply explicit owner decisions using `--decisions decisions.json` and a separate output file. The original import warnings remain; no permissions are inferred. Keep proprietary queues and reviewed models local.
