import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { emitC4Drawio, type C4PprModel } from "../src/drawio/c4ppr.js";
import { chromiumAvailable, renderDrawioPng } from "../src/drawio/render.js";

const PNG_SIGNATURE = "89504e470d0a1a0a";

const MODEL: C4PprModel = {
  title: "Payment processing",
  kind: "C2",
  nodes: [
    { id: "clerk", kind: "person", name: "Clerk" },
    { id: "core", kind: "system", name: "Core", description: "Processing core" },
  ],
  edges: [{ from: "clerk", to: "core", name: "submits payment", route: "HTTPS" }],
};

/** A drawio file whose image shape points outside; rendering must not fetch it. */
const EXTERNAL_IMAGE_XML = [
  '<mxfile host="lv24-diagram">',
  '  <diagram id="t" name="t">',
  '    <mxGraphModel dx="800" dy="600" grid="0" page="1" pageWidth="400" pageHeight="300" math="0" shadow="0">',
  "      <root>",
  '        <mxCell id="0" />',
  '        <mxCell id="1" parent="0" />',
  '        <mxCell id="img" value="ext" style="shape=image;html=1;image=https://example.com/nope.png;" vertex="1" parent="1">',
  '          <mxGeometry x="40" y="40" width="120" height="80" as="geometry" />',
  "        </mxCell>",
  "      </root>",
  "    </mxGraphModel>",
  "  </diagram>",
  "</mxfile>",
].join("\n");

async function withTempDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "lv24-diagram-drawio-render-"));
  try {
    return await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("renderDrawioPng writes a real PNG from a minimal C4 model", { skip: !chromiumAvailable() && "chromium is not installed" }, async () => {
  await withTempDir(async (dir) => {
    const outPath = join(dir, "payment.png");
    const size = await renderDrawioPng(emitC4Drawio(MODEL), outPath);

    const png = await readFile(outPath);
    assert.equal(png.subarray(0, 8).toString("hex"), PNG_SIGNATURE);
    assert.ok(png.length > 1024, `PNG is only ${png.length} bytes`);
    assert.equal(png.readUInt32BE(16), size.width);
    assert.equal(png.readUInt32BE(20), size.height);
    assert.ok(size.width >= 100 && size.height >= 100, `unexpectedly small render ${size.width}x${size.height}`);
  });
});

test("renderDrawioPng aborts external requests and still renders offline", { skip: !chromiumAvailable() && "chromium is not installed" }, async () => {
  await withTempDir(async (dir) => {
    const outPath = join(dir, "external.png");
    const size = await renderDrawioPng(EXTERNAL_IMAGE_XML, outPath);

    const png = await readFile(outPath);
    assert.equal(png.subarray(0, 8).toString("hex"), PNG_SIGNATURE, "render survived a blocked external image");
    assert.ok(png.length > 1024);
    assert.ok(size.width > 0 && size.height > 0);
  });
});

test("renderDrawioPng rejects non-XML input without writing a file", { skip: !chromiumAvailable() && "chromium is not installed" }, async () => {
  await withTempDir(async (dir) => {
    const outPath = join(dir, "never.png");
    await assert.rejects(renderDrawioPng("plain text", outPath), /must start with '<'/);
    await assert.rejects(
      renderDrawioPng("<this is not drawio>", outPath),
      /draw.io render failed/,
    );
  });
});

test("strict rendered geometry validates actual cells and rejects count mismatch", {skip:!chromiumAvailable() && "chromium is not installed"}, async()=>{
  await withTempDir(async dir=>{
    const xml=emitC4Drawio(MODEL);
    const valid=await renderDrawioPng(xml,join(dir,"valid.png"),{expectedGeometry:{nodes:2,edges:1,strict:true}});
    assert.equal(valid.geometry?.verified,true);
    assert.equal(valid.geometry?.edgeLabels,1);
    await assert.rejects(renderDrawioPng(xml,join(dir,"bad.png"),{expectedGeometry:{nodes:3,edges:1,strict:true}}),/rendered geometry rejected/);
  });
});

test("renderer rejects DTD declarations and excessive viewport before launching",async()=>{
 await withTempDir(async dir=>{
  const path=join(dir,"never.png");
  await assert.rejects(renderDrawioPng('<!DOCTYPE mxfile><mxfile/>',path),/DTD\/entity/);
  await assert.rejects(renderDrawioPng(emitC4Drawio(MODEL),path,{viewportWidth:9000}),/budget/);
 });
});
