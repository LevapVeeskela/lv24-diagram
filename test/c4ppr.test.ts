import assert from "node:assert/strict";
import { test } from "node:test";

import {
  C4PprError,
  C4PPR_STYLES,
  emitC4Drawio,
  type C4Edge,
  type C4Node,
  type C4PprModel,
  type C4PprNode,
} from "../src/drawio/c4ppr.js";

function c4Node(overrides: Partial<C4PprNode> & Pick<C4Node, "id" | "kind" | "name">): C4PprNode {
  return { ...overrides };
}

function c2Model(): C4PprModel {
  return {
    title: "Example payment service AS-IS",
    kind: "C2",
    lanes: ["Clients", "Core", "Data"],
    nodes: [
      c4Node({ id: "operator", kind: "person", name: "Operator", description: "Back-office role", lane: "Clients" }),
      c4Node({ id: "partner", kind: "ext-person", name: "External auditor", lane: "Clients" }),
      c4Node({ id: "core", kind: "system", name: "Authorization", description: "Core system", lane: "Core" }),
      c4Node({
        id: "rules",
        kind: "component",
        name: "Rules engine",
        type: "Component",
        technology: "Java 21",
        description: "Decision rules",
        lane: "Core",
        lifecycle: "new",
      }),
      c4Node({ id: "ledger", kind: "db", name: "Ledger", type: "Database", technology: "PostgreSQL 16", lane: "Data" }),
      c4Node({ id: "bus", kind: "broker", name: "Event bus", technology: "Kafka", lane: "Data" }),
      c4Node({ id: "limits", kind: "info", name: "Limit info", type: "Info", technology: "DA", lane: "Data" }),
    ],
    edges: [
      { from: "operator", to: "core", name: "authorizes", technology: "HTTPS" },
      { from: "bus", to: "ledger", numbers: "1..n/s", format: "JSON" },
    ],
  };
}

/** Stack-based well-formedness check for the simple XML our emitter produces. */
function assertWellFormed(xml: string): void {
  const tags = xml.match(/<[^>]+>/g) ?? [];
  const stack: string[] = [];
  for (const tag of tags) {
    if (tag.startsWith("<?") || tag.startsWith("<!")) continue;
    if (tag.startsWith("</")) {
      assert.equal(stack.pop(), /^<\/([\w.-]+)/.exec(tag)?.[1]);
    } else if (tag.endsWith("/>")) {
      continue;
    } else {
      const name = /^<([a-zA-Z][\w.-]*)/.exec(tag)?.[1];
      assert.ok(name, `unparsable tag: ${tag}`);
      stack.push(name);
    }
  }
  assert.deepEqual(stack, []);
}

test("emits a valid mxfile with root cells and diagram title", () => {
  const xml = emitC4Drawio(c2Model());
  assert.match(xml, /^<mxfile host="lv24-diagram">/);
  assert.match(xml, /<diagram id="c4-ppr" name="Example payment service AS-IS">/);
  assert.match(xml, /<mxGraphModel [^>]*pageWidth="\d+" pageHeight="\d+"/);
  assert.match(xml, /<mxCell id="0" \/>/);
  assert.match(xml, /<mxCell id="1" parent="0" \/>/);
  assertWellFormed(xml);
});

test("nodes become object cells with placeholders and c4 attributes", () => {
  const xml = emitC4Drawio(c2Model());
  assert.match(xml, /<object label="&lt;b&gt;%c4Name%[^"]*" placeholders="1" c4Name="Rules engine"/);
  const component = xml.match(/<object[^>]*id="rules"[^>]*>/)?.[0] ?? "";
  assert.match(component, /placeholders="1"/);
  assert.match(component, /c4Name="Rules engine"/);
  assert.match(component, /c4Type="Component"/);
  assert.match(component, /c4Technology="Java 21"/);
  assert.match(component, /c4Description="Decision rules"/);
  // Person keeps only its class attributes; unset ones are emitted empty.
  const person = xml.match(/<object[^>]*id="operator"[^>]*>/)?.[0] ?? "";
  assert.match(person, /c4Name="Operator"/);
  assert.match(person, /c4Description="Back-office role"/);
  assert.doesNotMatch(person, /c4Type=/);
});

test("palette matches the corporate catalog", () => {
  assert.deepEqual(C4PPR_STYLES.lifecycle, {
    existing: "#06315C",
    new: "#7CB342",
    changed: "#FFA000",
    removed: "#F44336",
    unknown: "#9CA3AF",
  });
  assert.equal(C4PPR_STYLES.elements.person.fill, "#083F75");
  assert.equal(C4PPR_STYLES.elements["ext-person"].fill, "#50565E");
  assert.equal(C4PPR_STYLES.elements.system.fill, "#1061B0");
  assert.equal(C4PPR_STYLES.elements["ext-system"].fill, "#7E8691");
  assert.equal(C4PPR_STYLES.elements.component.fill, "#23A2D9");
  assert.equal(C4PPR_STYLES.elements["ext-component"].fill, "#ADB8C7");
  assert.equal(C4PPR_STYLES.elements.module.fill, "#63BEF2");
  assert.equal(C4PPR_STYLES.elements["ext-module"].fill, "#D7DAE0");
  assert.equal(C4PPR_STYLES.elements.business.fill, "#CCCCFF");
  assert.equal(C4PPR_STYLES.elements.module.font, "#000");
  assert.equal(C4PPR_STYLES.elements["ext-component"].font, "#000");
  assert.equal(C4PPR_STYLES.elements["ext-module"].font, "#000");
  assert.equal(C4PPR_STYLES.elements.person.font, "#fff");
});

test("node styles follow shapes and lifecycle strokes", () => {
  const model = c2Model();
  model.nodes.push(c4Node({ id: "deploy", kind: "deployment-node", name: "Prod", instances: "3", specifications: "k8s", lane: "Data" }));
  const xml = emitC4Drawio(model);
  const person = xml.match(/<mxCell style="([^"]*)" vertex="1" parent="lane_0">/)?.[1] ?? "";
  assert.match(person, /shape=mxgraph\.c4\.person2/);
  assert.match(person, /fillColor=#083F75/);
  assert.match(person, /strokeColor=#06315C/); // existing by default
  assert.match(person, /metaEdit=1/);
  assert.match(person, /strokeWidth=3/);
  assert.match(xml, /shape=cylinder3/);
  assert.match(xml, /direction=south/); // broker
  assert.match(xml, /shape=mxgraph\.bpmn\.data/);
  assert.match(xml, /dashPattern=8 4/); // deployment-node dashed container
  assert.match(xml, /container=1/);
  // lifecycle=new on the rules component repaints the stroke
  const newStroke = xml.match(/<mxCell style="[^"]*fillColor=#23A2D9;strokeColor=#7CB342[^"]*"/);
  assert.ok(newStroke);
});

test("edges reference existing ids and carry placeholder labels", () => {
  const xml = emitC4Drawio(c2Model());
  const ids = new Set([...xml.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]));
  for (const match of xml.matchAll(/source="([^"]+)" target="([^"]+)"/g)) {
    assert.ok(ids.has(match[1]), `unknown source ${match[1]}`);
    assert.ok(ids.has(match[2]), `unknown target ${match[2]}`);
  }
  const call = xml.match(/<object[^>]*id="edge_1"[^>]*>/)?.[0] ?? "";
  assert.match(call, /placeholders="1"/);
  assert.match(call, /c4Name="authorizes"/);
  assert.match(call, /c4Technology="HTTPS"/);
  const flow = xml.match(/<object[^>]*id="edge_2"[^>]*>/)?.[0] ?? "";
  assert.match(flow, /c4Numbers="1\.\.n\/s"/);
  assert.match(xml, /%c4Name%/);
  assert.match(xml, /%c4Numbers%/);
});

test("lanes become container columns and hold their nodes", () => {
  const xml = emitC4Drawio(c2Model());
  assert.match(xml, /<mxCell id="lane_0" value="Clients"/);
  assert.match(xml, /<mxCell id="lane_1" value="Core"/);
  assert.match(xml, /<mxCell id="lane_2" value="Data"/);
  const operator = xml.match(/<object[^>]*id="operator"[^>]*>\s*<mxCell[^>]*parent="(lane_\d+)"/);
  assert.equal(operator?.[1], "lane_0");
  const core = xml.match(/<object[^>]*id="core"[^>]*>\s*<mxCell[^>]*parent="(lane_\d+)"/);
  assert.equal(core?.[1], "lane_1");
});

test("legend lists used classes and all lifecycle colors", () => {
  const xml = emitC4Drawio(c2Model());
  assert.match(xml, /Легенда · C4-PPR C2/);
  assert.match(xml, /value="PPR Role"/);
  assert.match(xml, /value="Broker"/);
  for (const color of ["#06315C", "#7CB342", "#FFA000", "#F44336"]) {
    assert.ok(xml.includes(`strokeColor=${color}`), `legend misses ${color}`);
  }
});

test("output is deterministic across calls", () => {
  const first = emitC4Drawio(c2Model());
  const second = emitC4Drawio(c2Model());
  assert.equal(first, second);
  assert.equal(emitC4Drawio(c2Model()), first);
});

test("invalid kind raises a typed error", () => {
  const model = c2Model();
  const broken = model as unknown as { nodes: Array<{ id: string; kind: string; name: string }> };
  broken.nodes = [{ id: "x", kind: "wizard", name: "X" }];
  assert.throws(() => emitC4Drawio(broken as unknown as C4PprModel), (error: unknown) => {
    assert.ok(error instanceof C4PprError);
    assert.match(error.message, /unknown C4-PPR kind "wizard"/);
    return true;
  });
});

test("edges referencing missing nodes raise a typed error", () => {
  const model = c2Model();
  model.edges.push({ from: "core", to: "ghost" });
  assert.throws(() => emitC4Drawio(model), (error: unknown) => {
    assert.ok(error instanceof C4PprError);
    assert.match(error.message, /unknown target id "ghost"/);
    return true;
  });
});

test("duplicate and reserved node ids raise typed errors", () => {
  const duplicated = c2Model();
  duplicated.nodes.push(c4Node({ id: "core", kind: "module", name: "Dup" }));
  assert.throws(() => emitC4Drawio(duplicated), C4PprError);

  const reserved = c2Model();
  reserved.nodes.push(c4Node({ id: "edge_1", kind: "module", name: "Collision" }));
  assert.throws(() => emitC4Drawio(reserved), (error: unknown) => {
    assert.ok(error instanceof C4PprError);
    assert.match(error.message, /reserved draw\.io cell id/);
    return true;
  });
});

test("node outside declared lanes raises a typed error", () => {
  const model = c2Model();
  model.nodes.push(c4Node({ id: "loose", kind: "module", name: "No lane" }));
  assert.throws(() => emitC4Drawio(model), (error: unknown) => {
    assert.ok(error instanceof C4PprError);
    assert.match(error.message, /has no lane while the model declares lanes/);
    return true;
  });
});

test("DD view renders deployment nodes with c4Instances placeholders", () => {
  const model = c2Model();
  model.kind = "DD";
  model.lanes = ["Prod"];
  model.nodes = [c4Node({ id: "prod", kind: "deployment-node", name: "Prod cluster", instances: "3", specifications: "k8s, 3 replicas", lane: "Prod" })];
  model.edges = [];
  const xml = emitC4Drawio(model);
  const prodCell = xml.match(/<object[^>]*id="prod"[^>]*>/)?.[0] ?? "";
  assert.match(prodCell, /c4Instances="3"/);
  assert.match(prodCell, /c4Specifications="k8s, 3 replicas"/);
  assert.match(xml, /\[instances: %c4Instances%\]/);
  assert.match(xml, /Легенда · C4-PPR DD/);
  assertWellFormed(xml);
});
