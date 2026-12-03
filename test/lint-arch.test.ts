import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ARCHITECTURE_BUDGET,
  DEFAULT_BUDGET,
  lintMermaid,
  type LintFinding,
} from "../src/mermaid/lint.js";

function chain(count: number): string {
  const nodes = Array.from({ length: count }, (_, index) => `N${index}[node ${index}]`);
  const edges = Array.from({ length: count - 1 }, (_, index) => `N${index} -->|next| N${index + 1}`);
  return `flowchart LR\n${[...nodes, ...edges].join("\n")}`;
}

function hasRule(findings: LintFinding[], rule: string): boolean {
  return findings.some((finding) => finding.rule === rule);
}

test("architecture budgets: 30 nodes pass where the default budget is a hard error", () => {
  const source = chain(30);
  const fallback = lintMermaid(source);
  assert.ok(hasRule(fallback.findings, "node-budget"));
  assert.equal(fallback.ok, false);

  const architecture = lintMermaid(source, {}, "architecture");
  assert.ok(!hasRule(architecture.findings, "node-budget"));
  assert.equal(architecture.ok, true);
});

test("architecture budgets relax depth but keep the warning above the profile limit", () => {
  const depthFour = lintMermaid(chain(5));
  assert.ok(hasRule(depthFour.findings, "depth"));
  assert.ok(!hasRule(lintMermaid(chain(5), {}, "architecture").findings, "depth"));

  const deep = lintMermaid(chain(8), {}, "architecture");
  const depth = deep.findings.find((finding) => finding.rule === "depth");
  assert.ok(depth);
  assert.match(depth.message, /≤ 6/);
});

test("explicit budget still wins over the kind defaults", () => {
  const result = lintMermaid(chain(30), { maxNodes: 10 }, "architecture");
  const nodeBudget = result.findings.find((finding) => finding.rule === "node-budget");
  assert.ok(nodeBudget);
  assert.match(nodeBudget.message, /recommended 10/);
});

test("default kind keeps the legacy behaviour unchanged", () => {
  const source = chain(30);
  assert.deepEqual(lintMermaid(source), lintMermaid(source, {}, "default"));
  assert.equal(lintMermaid(source).stats.type, "flowchart");
});

test("requireLegend warns when the architecture diagram has no Легенда", () => {
  const result = lintMermaid(
    "flowchart LR\n A[API] -->|https| B[(db)]",
    { requireLegend: true },
    "architecture",
  );
  const legend = result.findings.find((finding) => finding.rule === "legend");
  assert.ok(legend, "legend finding is reported");
  assert.equal(legend.severity, "warning");
  assert.equal(result.ok, true, "a missing legend is a warning, not an error");
});

test("legend satisfies the requirement as a node or a subgraph", () => {
  const node = lintMermaid(
    "flowchart LR\n A[API] -->|https| B[(db)]\n L[Легенда]",
    { requireLegend: true },
    "architecture",
  );
  assert.ok(!hasRule(node.findings, "legend"));

  const subgraph = lintMermaid(
    "flowchart LR\n subgraph Легенда\n L1[x]\n end\n A[API] -->|https| B[(db)]",
    { requireLegend: true },
    "architecture",
  );
  assert.ok(!hasRule(subgraph.findings, "legend"));
});

test("legend check is architecture-only and off by default", () => {
  const source = "flowchart LR\n A[API] -->|https| B[(db)]";
  assert.ok(!hasRule(lintMermaid(source, { requireLegend: true }).findings, "legend"));
  assert.ok(!hasRule(lintMermaid(source, {}, "architecture").findings, "legend"));
});

test("budget constants: the general budget is unchanged, architecture widens nodes and depth", () => {
  assert.equal(DEFAULT_BUDGET.maxNodes, 15);
  assert.equal(DEFAULT_BUDGET.maxNodesHard, 25);
  assert.equal(DEFAULT_BUDGET.maxDepth, 3);
  assert.equal(ARCHITECTURE_BUDGET.maxNodes, 80);
  assert.equal(ARCHITECTURE_BUDGET.maxNodesHard, 160);
  assert.equal(ARCHITECTURE_BUDGET.maxDepth, 6);
  assert.equal(ARCHITECTURE_BUDGET.requireLegend, false);
});
