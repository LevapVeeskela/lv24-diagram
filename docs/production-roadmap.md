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
