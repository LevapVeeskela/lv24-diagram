/**
 * Headless .drawio → PNG renderer (docs/plans/2026-12-03-c4-ppr-spec.md §B2).
 *
 * The vendored draw.io viewer (assets/drawio/viewer.min.js) renders
 * `<div class="mxgraph">` elements; the diagram XML travels in the
 * `data-mxgraph` attribute, escaped exactly like the .html export of draw.io.
 * The page is served from a throwaway loopback HTTP server so the viewer's
 * relative resource paths resolve, and every request is intercepted:
 *
 * - `/viewer.min.js`          → assets/drawio/viewer.min.js
 * - `/stencils/bpmn.xml`      → assets/drawio/stencils-bpmn.xml
 * - `/shapes/<file>`          → assets/drawio/shapes/<file> (when vendored)
 * - anything else             → 404, and non-local requests are aborted outright
 *
 * The viewer resolves shape families lazily at render time:
 * `mxgraph.c4.*` is the JS file `SHAPES_PATH + "/mxC4.js"` and
 * `mxgraph.bpmn.*` needs `SHAPES_PATH + "/mxBasic.js"` + `STENCIL_PATH +
 * "/bpmn.xml"` + `SHAPES_PATH + "/bpmn/mxBpmnShape2.js"`. Vendored shape
 * files render faithfully; a missing file degrades that family to
 * palette-coloured rectangles while the rest of the diagram still renders.
 * Everything stays offline and deterministic: no request ever leaves 127.0.0.1.
 */

import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium, type Browser, type Page, type Route } from "playwright";
import { auditRenderedGeometry, type RenderedGeometryAudit, type RenderedCell } from "./render-quality.js";

export class DrawioRenderError extends Error {
  constructor(message: string, cause?: unknown) {
    super(cause === undefined ? message : `${message}: ${reasonText(cause)}`);
    this.name = "DrawioRenderError";
  }
}

export class RenderedGeometryRejected extends DrawioRenderError {
  constructor(readonly audit:RenderedGeometryAudit,readonly cells:RenderedCell[],readonly translation?:{x:number;y:number}){
    super("rendered geometry rejected: "+JSON.stringify(audit));
    this.name="RenderedGeometryRejected";
  }
}
function reasonText(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  return String(reason);
}

import {auditChannelAssignments,type ChannelAssignment} from "./channel-capacity.js";

export interface DrawioRenderOptions {
  /** Viewport width in CSS pixels (default 1280). */
  viewportWidth?: number;
  /** Viewport height in CSS pixels (default 900). */
  viewportHeight?: number;
  /** Inspect actual viewer cell states after layout. */
  verifyGeometry?: boolean;
  channelAssignments?:readonly ChannelAssignment[];
  expectedMatrix?:readonly {id:string;value:string}[];
  minScale?: number;
  verifyLayers?: boolean;
  /** Optional standalone SVG from the same viewer state. */
  svgOut?: string;
  /** Strict C4 exports reject missing or colliding rendered geometry before screenshot. */
  expectedGeometry?: { nodes: number; edges: number; strict: boolean; nodeNames?:readonly string[] };
}

export interface DrawioRenderedPng {
  width: number;
  height: number;
  geometry?: RenderedGeometryAudit;
  channelUtilization?:ReturnType<typeof auditChannelAssignments>;
  matrixAudit?:{verified:boolean;expected:number;measured:number;issues:string[]};
  viewerScale?: number;
  layerAudit?: {layers:number;edges:number;togglesVerified:boolean};
  svgValidation?: {width:number;height:number;visibleLabels:number;outside:string[];missingNames:string[]};
}

const VIEWER_ROUTE = "/viewer.min.js";
const STENCILS_ROUTE = "/stencils/";
const SHAPES_ROUTE = "/shapes/";
/** Stencil sets vendored under assets/drawio/ (route → file name). */
const STENCIL_FILES: Readonly<Record<string, string>> = {
  "bpmn.xml": "stencils-bpmn.xml",
};

const DEFAULT_VIEWPORT = { width: 2200, height: 1400 } as const;
const MAX_VIEWPORT_PIXELS=16_000_000;
/** Local resources resolve in milliseconds; this only caps a wedged viewer. */
const RENDER_TIMEOUT_MS = 20_000;
/** Grace period after the diagram SVG appears, so late stencil redraws land. */
const STENCIL_SETTLE_MS = 400;

const PNG_SIGNATURE = "89504e470d0a1a0a";

/** Reads the pixel size from the PNG IHDR chunk (bytes 16..23). */
function pngSize(buffer: Buffer): { width: number; height: number } | undefined {
  if (buffer.length < 24) return undefined;
  if (buffer.subarray(0, 8).toString("hex") !== PNG_SIGNATURE) return undefined;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** Checks that Playwright has a Chromium binary without launching it. */
export function chromiumAvailable(): boolean {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

/**
 * Resolves assets/drawio/ from the compiled layout (dist/src/drawio/render.js
 * → project root) or, when run from source, the src tree.
 */
function resolveAssetsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const relative of ["../../../assets/drawio", "../../assets/drawio"]) {
    const candidate = resolve(here, relative);
    if (existsSync(join(candidate, "viewer.min.js"))) return candidate;
  }
  throw new DrawioRenderError("assets/drawio/ with viewer.min.js was not found next to the installation");
}

/**
 * Serves the generated embed page plus the vendored viewer assets on a random
 * loopback port. Unknown routes answer 404 so the viewer degrades gracefully
 * instead of hanging on blocked requests.
 */
interface AssetServer {
  baseUrl: string;
  token:string;
  close(): Promise<void>;
}

async function startAssetServer(html: string): Promise<AssetServer> {
  const dir = resolveAssetsDir();
  const viewer = await readFile(join(dir, "viewer.min.js")).catch(() => undefined);
  if (!viewer) throw new DrawioRenderError("assets/drawio/viewer.min.js is missing");
  const stencils = new Map<string, Buffer>();
  for (const [route, file] of Object.entries(STENCIL_FILES)) {
    const body = await readFile(join(dir, file)).catch(() => undefined);
    if (body) stencils.set(route, body);
  }
  const shapesRoot = join(dir, "shapes");

  const token=randomBytes(32).toString("hex");
  const server = createServer((request, response) => {
    if(request.method!=="GET"||request.headers["x-lv24-render-token"]!==token){
      response.writeHead(403,{"cache-control":"no-store"});response.end();return;
    }
    response.setHeader("cache-control","no-store");
    process.env.GOSHRAW && console.error(`[render] GET ${request.url}`);
    void serveAsset(request, response, { html, viewer, stencils, shapesRoot }).catch(() => {
      if (!response.headersSent) response.writeHead(404);
      response.end();
    });
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", () => resolveListen());
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new DrawioRenderError("asset server did not report a port");
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,token,
    close: () =>
      new Promise((resolveClose, rejectClose) => {
        server.closeAllConnections();
        server.close((error) => (error ? rejectClose(error) : resolveClose()));
      }),
  };
}

interface AssetTable {
  html: string;
  viewer: Buffer;
  stencils: Map<string, Buffer>;
  shapesRoot: string;
}

async function serveAsset(request: IncomingMessage, response: ServerResponse, table: AssetTable): Promise<void> {
  response.on("error", () => {}); // page teardown can abort mid-response
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  let body: Buffer | undefined;
  let type = "text/plain; charset=utf-8";
  if (url.pathname === "/" || url.pathname === "/index.html") {
    body = Buffer.from(table.html, "utf8");
    type = "text/html; charset=utf-8";
  } else if (url.pathname === VIEWER_ROUTE) {
    body = table.viewer;
    type = "application/javascript; charset=utf-8";
  } else if (url.pathname.startsWith(STENCILS_ROUTE)) {
    body = table.stencils.get(decodeURIComponent(url.pathname.slice(STENCILS_ROUTE.length)));
    if (body) type = "text/xml; charset=utf-8";
  } else if (url.pathname.startsWith(SHAPES_ROUTE)) {
    // Shape JS files (mxC4.js, mxBasic.js, bpmn/mxBpmnShape2.js, …) are
    // vendored under assets/drawio/shapes/ when present; a 404 makes the
    // viewer degrade that shape family to plain rectangles.
    body = await readShapeFile(table.shapesRoot, url.pathname.slice(SHAPES_ROUTE.length));
    if (body) type = "application/javascript; charset=utf-8";
  }
  if (body) {
    response.writeHead(200, { "content-type": type, "content-length": body.length });
    response.end(body);
  } else {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("not found");
  }
}

/** Reads a shape file from assets/drawio/shapes/, refusing path escapes. */
async function readShapeFile(shapesRoot: string, relative: string): Promise<Buffer | undefined> {
  const clean = relative.replace(/^\/+/, "");
  if (clean.includes("\0") || clean.includes("..")) return undefined;
  const file = resolve(shapesRoot, decodeURIComponent(clean));
  if (file !== shapesRoot && !file.startsWith(shapesRoot + sep)) return undefined;
  return readFile(file).catch(() => undefined);
}

/**
 * Builds the embed page: globals the viewer reads at startup
 * (PROXY_URL/STYLE_PATH/STENCIL_PATH/SHAPES_PATH) are pinned to the local
 * server before the bundle loads, the diagram XML sits in `data-mxgraph`
 * HTML-escaped like in the .html export of draw.io, and
 * `GraphViewer.processElements()` renders it (the bundle processes on load,
 * which happens before the div exists when the script sits in `<head>`).
 */
function embedHtml(xml: string): string {
  const nonce=randomBytes(18).toString("base64");
  const config = { highlight: "#0000ff", nav: false, resize: true, page: 0, xml };
  const attribute = escapeHtmlAttribute(JSON.stringify(config));
  return [
    "<!doctype html>",
    '<html><head><meta charset="utf-8"><title>drawio render</title>',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'">`,
    "<style>html,body{margin:0;padding:0;background:#ffffff;}</style>",
    `<script nonce="${nonce}">window.STENCIL_PATH=${JSON.stringify(STENCILS_ROUTE)};window.SHAPES_PATH=${JSON.stringify(SHAPES_ROUTE)};</script>`,
    `<script nonce="${nonce}">window.STYLE_PATH="/styles";</script>`,
    `<script nonce="${nonce}">window.PROXY_URL="/proxy";</script>`,
    `<script src="${VIEWER_ROUTE}"></script>`,
    "</head><body>",
    `<div class="mxgraph" style="background:#ffffff;" data-mxgraph="${attribute}"></div>`,
    `<script nonce="${nonce}">`,
    'if (typeof GraphViewer === "undefined") { document.body.setAttribute("data-render-error", "viewer.min.js did not load"); }',
    "else {",
    '  if (typeof mxStencilRegistry !== "undefined") { mxStencilRegistry.allowEval = false; }',
    '  if (typeof mxStencil !== "undefined") { mxStencil.allowEval = false; }',
    '  window.__lv24Viewers = [];',
    '  var init = GraphViewer.prototype.init;',
    '  GraphViewer.prototype.init = function(){ window.__lv24Viewers.push(this); return init.apply(this, arguments); };',
    "  GraphViewer.processElements();",
    "}",
    "</script>",
    "</body></html>",
  ].join("");
}

/** HTML attribute escaping, as in the .html export of draw.io. */
function escapeHtmlAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/** Aborts every request that is not aimed at the local asset server. */
function guardRoute(baseUrl: string,token:string): (route: Route) => void {
  return (route) => {
    try {
      const url = new URL(route.request().url());
      if (url.origin === baseUrl && route.request().method()==="GET") {
        void route.continue({headers:{...route.request().headers(),"x-lv24-render-token":token}});
        return;
      }
    } catch {
      // Malformed URL: fall through to the abort below.
    }
    void route.abort();
  };
}

/**
 * Launches headless Chromium. Some hardened or sandboxed environments deny
 * Chromium's Mach-port bootstrap, which only single-process mode survives,
 * so that is used as a fallback before giving up.
 */
async function launchChromium(): Promise<Browser> {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    try {
      return await chromium.launch({ headless: true, args: ["--single-process"] });
    } catch {
      throw new DrawioRenderError(
        "cannot launch headless Chromium (run `lv24-diagram doctor` to check the install)",
        error,
      );
    }
  }
}

/**
 * Renders draw.io XML to a PNG file with the vendored viewer and Playwright.
 * The .drawio source must already be written by the caller — this only
 * produces the raster. Throws {@link DrawioRenderError} when the viewer or
 * Chromium is unavailable or the render does not produce a valid PNG.
 */
export async function renderDrawioPng(
  xml: string,
  out: string,
  options: DrawioRenderOptions = {},
): Promise<DrawioRenderedPng> {
  if(Buffer.byteLength(xml)>8*1024*1024)throw new DrawioRenderError("render XML exceeds 8 MiB");
  if(/<!DOCTYPE\b|<!ENTITY\b/i.test(xml))throw new DrawioRenderError("DTD/entity declarations are forbidden in renderer");
  const trimmed = xml.trim();
  if (!trimmed.startsWith("<")) {
    throw new DrawioRenderError("draw.io XML must start with '<' (an <mxfile> or <mxGraphModel> element)");
  }
  const width = options.viewportWidth ?? DEFAULT_VIEWPORT.width;
  const height = options.viewportHeight ?? DEFAULT_VIEWPORT.height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new DrawioRenderError("viewport dimensions must be positive integers");
  }
  if(width>8192||height>8192||width*height>MAX_VIEWPORT_PIXELS)throw new DrawioRenderError("viewport exceeds 8192 / 16 MP budget; partition the model");

  const server = await startAssetServer(embedHtml(trimmed));
  let browser: Browser | undefined;
  let geometry: RenderedGeometryAudit | undefined;
  let channelUtilization:DrawioRenderedPng["channelUtilization"];
  let matrixAudit:DrawioRenderedPng["matrixAudit"];
  let svgValidation:DrawioRenderedPng["svgValidation"];
  let viewerScale:number|undefined;
  let layerAudit:DrawioRenderedPng["layerAudit"];
  try {
    browser = await launchChromium();
    const context = await browser.newContext({
      viewport: { width, height },
      serviceWorkers: "block",
    });
    await context.route("**/*", guardRoute(server.baseUrl,server.token));
    const page = await context.newPage();
    page.setDefaultTimeout(RENDER_TIMEOUT_MS);

    try {
      await page.goto(`${server.baseUrl}/`, { waitUntil: "load" });
      await page.waitForFunction(RENDERED_PREDICATE);
      const state = await page.evaluate<{ error: string | null; rendered: boolean }>(RENDER_STATE);
      if (state.error !== null) {
        throw new DrawioRenderError(`viewer reported: ${state.error}`);
      }
      if (!state.rendered) {
        throw new DrawioRenderError(await describeFailure(page));
      }
      // The first SVG paints before lazily-fetched stencil sets are applied;
      // give those late redraws a beat, then screenshot the finished element.
      await page.waitForTimeout(STENCIL_SETTLE_MS);
      viewerScale=await page.evaluate<number|undefined>("(() => (window.__lv24Viewers||[]).find(v=>v.graph)?.graph.getView().scale)()");
      if(options.minScale!==undefined&&(!viewerScale||viewerScale<options.minScale))throw new DrawioRenderError("viewer scale below requested native raster minimum: "+viewerScale);
      if(options.verifyLayers){
        layerAudit=await page.evaluate<NonNullable<DrawioRenderedPng["layerAudit"]>>(LAYER_AUDIT);
        if(!layerAudit.togglesVerified||layerAudit.edges!==options.expectedGeometry?.edges)throw new DrawioRenderError("relationship layer toggle audit failed");
      }
      if (options.verifyGeometry || options.expectedGeometry) {
        const cells = await page.evaluate<RenderedCell[]>(RENDERED_CELLS);
        geometry = auditRenderedGeometry(cells);
        if(options.channelAssignments){
          const translation=await page.evaluate<{x:number;y:number}|undefined>("(() => {const t=(window.__lv24Viewers||[]).find(v=>v.graph)?.graph.getView().translate;return t?{x:t.x,y:t.y}:undefined;})()");
          if(translation)channelUtilization=auditChannelAssignments(options.channelAssignments,cells.filter(c=>c.kind==="edge"),translation,geometry.edges);
        }
        const expected=options.expectedGeometry;
        if(expected && (geometry.nodes!==expected.nodes || geometry.edges!==expected.edges)) {
          geometry.missingGeometry.push("cell-count-mismatch");
          geometry.verified=false;
        }
        if(expected?.strict && !geometry.verified) {
          const translation=await page.evaluate<{x:number;y:number}|undefined>("(() => {const t=(window.__lv24Viewers||[]).find(v=>v.graph)?.graph.getView().translate;return t?{x:t.x,y:t.y}:undefined;})()");
          throw new RenderedGeometryRejected(geometry,cells,translation);
        }
      }
      if(options.expectedMatrix){
        const expected=options.expectedMatrix;
        if(expected.length>2663||new Set(expected.map(e=>e.id)).size!==expected.length)throw new DrawioRenderError("invalid matrix audit expectations");
        matrixAudit=await page.evaluate<NonNullable<DrawioRenderedPng["matrixAudit"]>>(MATRIX_AUDIT+"("+JSON.stringify(expected)+")");
        if(!matrixAudit.verified)throw new DrawioRenderError("matrix audit rejected: "+JSON.stringify(matrixAudit));
      }
      const container = page.locator("div.mxgraph").first();
      if(options.svgOut){
        const svg=await page.evaluate<string>(EXPORT_SVG);
        // Re-open the exported SVG in an independent document, without the
        // draw.io viewer or external requests. Verify actual DOM bounds.
        const standalone=await context.newPage();
        try{
          await standalone.setContent(`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>body{margin:0}</style>`+svg);
          const {visibleText,...validation}=await standalone.evaluate<NonNullable<DrawioRenderedPng["svgValidation"]>&{visibleText:string}>(SVG_LABELS);
          svgValidation=validation;
          const normalized=(v:string)=>v.replace(/\s+/g," ").trim();
          svgValidation.missingNames=(options.expectedGeometry?.nodeNames??options.expectedMatrix?.map(e=>e.value)??[]).filter(name=>!normalized(visibleText).includes(normalized(name)));
          if(!svgValidation.visibleLabels||svgValidation.outside.length||svgValidation.missingNames.length)throw new DrawioRenderError("standalone SVG bounds/labels rejected: "+JSON.stringify(svgValidation));
        }finally{await standalone.close();}
        await writeFile(options.svgOut,svg,"utf8");
      }
      await container.screenshot({ path: out, animations: "disabled" });
    } catch (error) {
      if(error instanceof RenderedGeometryRejected)throw error;
      throw new DrawioRenderError(`draw.io render failed: ${await describeFailure(page)}`, error);
    }

    const png = await readFile(out).catch(() => undefined);
    const size = png ? pngSize(png) : undefined;
    if (!size) {
      throw new DrawioRenderError(`render did not produce a valid PNG at ${out}`);
    }
    return {...size,...(layerAudit?{layerAudit}:{}),...(viewerScale!==undefined?{viewerScale}:{}),...(geometry?{geometry}:{}),...(channelUtilization?{channelUtilization}:{}),...(matrixAudit?{matrixAudit}:{}),...(svgValidation?{svgValidation}:{})};
  } finally {
    await browser?.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

/**
 * Evaluated in the page. RENDERED_PREDICATE is polled until the diagram SVG
 * has real dimensions or the inline bootstrap reported a viewer failure; both
 * expressions are IIFEs, because a bare `() => …` string evaluates to a
 * function object (always truthy) instead of being invoked.
 */
const RENDERED_PREDICATE = String.raw`(() => {
  if (document.body.hasAttribute("data-render-error")) return true;
  const svg = document.querySelector(".mxgraph svg");
  if (svg !== null && svg.getBoundingClientRect().width > 0) return true;
  const container = document.querySelector(".mxgraph");
  return container !== null && (container.textContent ?? "").trim().length > 0;
})()`;

const RENDER_STATE = String.raw`(() => {
  const container = document.querySelector(".mxgraph");
  const svg = document.querySelector(".mxgraph svg");
  return {
    error: document.body.hasAttribute("data-render-error")
      ? String(document.body.getAttribute("data-render-error"))
      : (container?.textContent ?? "").trim().length > 0 && (svg === null || svg.getBoundingClientRect().width === 0)
        ? String((container?.textContent ?? "").trim())
        : null,
    rendered: svg !== null && svg.getBoundingClientRect().width > 0,
  };
})()`;

const FAILURE_TEXT = String.raw`(() => {
  if (document.body.hasAttribute("data-render-error")) {
    return String(document.body.getAttribute("data-render-error"));
  }
  const text = document.querySelector(".mxgraph")?.textContent;
  return text !== null && text !== undefined && text.trim().length > 0 ? text.trim() : null;
})()`;

/** Pulls the viewer's own error text, if any, into the failure message. */
async function describeFailure(page: Page): Promise<string> {
  try {
    const text = await page.evaluate<string | null>(FAILURE_TEXT);
    return text ? text.slice(0, 200) : "no diagram was rendered";
  } catch {
    return "no diagram was rendered";
  }
}


// Cell states provide the actual mxGraph route and rendered text bounds in the
// same coordinate space. Never infer geometry from the original XML here.
const MATRIX_AUDIT=String.raw`((expected)=>{
  const graph=(window.__lv24Viewers||[]).find(v=>v.graph)?.graph;
  if(!graph)throw new Error("matrix viewer graph unavailable");
  const model=graph.getModel(),view=graph.getView(),scale=view.scale||1,issues=[],boxes=[];
  for(const e of expected){
    const c=model.getCell(e.id),s=c&&view.getState(c),b=s?.text?.boundingBox;
    if(!s||!b||String(c.value)!==e.value||![s.x,s.y,s.width,s.height,b.x,b.y,b.width,b.height].every(Number.isFinite)||b.width<=0||b.height<=0){issues.push(e.id+":missing");continue;}
    const eps=2*scale;
    if(b.x<s.x-eps||b.y<s.y-eps||b.x+b.width>s.x+s.width+eps||b.y+b.height>s.y+s.height+eps)issues.push(e.id+":text-overflow");
    boxes.push({id:e.id,x:b.x,y:b.y,w:b.width,h:b.height});
  }
  for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
    const a=boxes[i],b=boxes[j];
    if(Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>2*scale&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>2*scale)issues.push(a.id+":"+b.id+":overlap");
  }
  return {verified:issues.length===0,expected:expected.length,measured:boxes.length,issues:issues.slice(0,100)};
})`;
const RENDERED_CELLS = String.raw`(() => {
  const viewer = (window.__lv24Viewers || []).find(v=>v.graph);
  if (!viewer) throw new Error("draw.io viewer graph not available");
  const graph=viewer.graph, model=graph.getModel(), view=graph.getView();
  const scale=view.scale||1;
  const root=graph.container.querySelector("svg");
  const canvas=root?.getBoundingClientRect();
  const outside=node=>{
    if(!canvas||!canvas.width||!canvas.height||!node||!node.getBoundingClientRect)return false;
    const b=node.getBoundingClientRect();
    if(!b.width||!b.height)return false;
    return b.left<canvas.left-3||b.top<canvas.top-3||b.right>canvas.right+3||b.bottom>canvas.bottom+3;
  };
  const rect = r => r && [r.x,r.y,r.width,r.height].every(Number.isFinite)
    ? {x:r.x/scale,y:r.y/scale,w:r.width/scale,h:r.height/scale} : undefined;
  return Object.values(model.cells).flatMap(cell=>{
    const state=view.getState(cell);
    if(!state) return [];
    const id=String(cell.id), val=cell.value, object=val && val.nodeType===1;
    const edge=model.isEdge(cell), node=model.isVertex(cell) && object && val.hasAttribute("c4Name");
    const heading=model.isVertex(cell) && /^lane_\d+$/.test(id);
    const caption=model.isVertex(cell)&&!node&&!heading&&Boolean(state.text);
    if(!edge&&!node&&!heading&&!caption)return [];
    return [{id,kind:edge?"edge":node?"node":heading?"heading":"caption",
      ...(node||heading?{box:rect(state),parent:cell.parent?.id}:{}),
      ...(state.text && state.text.boundingBox?{text:rect(state.text.boundingBox),
        fontPx:Number(state.text.size)*scale,
        foreground:/^#[0-9a-f]{3,6}$/i.test(state.text.color||"")?state.text.color:state.style.fontColor,
        background:(node||caption)&&state.style.fillColor&&state.style.fillColor!=="none"?state.style.fillColor:state.style.labelBackgroundColor&&state.style.labelBackgroundColor!=="none"?state.style.labelBackgroundColor:"#ffffff"}:{}),
      clipped:outside(state.shape?.node)||Boolean(canvas&&state.text?.boundingBox&&(
        state.text.boundingBox.x < -3 || state.text.boundingBox.y < -3 ||
        state.text.boundingBox.x+state.text.boundingBox.width>canvas.width+3 ||
        state.text.boundingBox.y+state.text.boundingBox.height>canvas.height+3)),
      ...(edge?{labelExpected:object?Boolean(val.getAttribute("label")):Boolean(val),source:cell.source?.id,target:cell.target?.id,
        points:(state.absolutePoints||[]).filter(Boolean).map(p=>({x:p.x/scale,y:p.y/scale}))}:{})}];
  });
})()`;


// Use Draw.io's export implementation rather than wrapping a screenshot in SVG.
// Generated C4 output must not introduce active or external resources.
const EXPORT_SVG = String.raw`(() => {
  const viewer=(window.__lv24Viewers||[]).find(v=>v.graph);
  if(!viewer||typeof viewer.graph.getSvg!=="function")throw new Error("viewer SVG export unavailable");
  const svg=viewer.graph.getSvg("#ffffff",1,20);
  if(!svg||svg.localName!=="svg")throw new Error("invalid SVG export");
  const w=Number.parseFloat(svg.getAttribute("width")),h=Number.parseFloat(svg.getAttribute("height"));
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)throw new Error("invalid SVG dimensions");
  svg.setAttribute("xmlns","http://www.w3.org/2000/svg");
  if(!svg.hasAttribute("viewBox"))svg.setAttribute("viewBox", "0 0 "+w+" "+h);
  for(const node of [svg,...svg.querySelectorAll("*")]){
    if(["script","iframe","object","embed","audio","video","animate","animateMotion","animateTransform","set","link","base","meta"].includes(node.localName))throw new Error("active SVG element rejected: "+node.localName);
    for(const a of [...node.attributes]){
      const name=a.localName.toLowerCase(),v=a.value.trim();
      if(name.startsWith("on"))throw new Error("active SVG attribute rejected");
      if(name==="href"&&/^data:page\/id,c4-ppr-\d+$/.test(v)){node.removeAttributeNode(a);continue;}
      if(["href","src","srcset","action","formaction","poster"].includes(name)&&v&&!v.startsWith("#")&&!/^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(v))throw new Error("nonlocal SVG reference rejected");
      if(/(?:javascript\s*:|@import)/i.test(v)||/url\s*\(\s*['"]?(?!#)[^'")]+/i.test(v))throw new Error("unsafe SVG attribute");
    }
    if(node.localName==="style"&&(/@import|url\s*\(\s*['"]?(?!#)/i.test(node.textContent||"")))throw new Error("unsafe SVG stylesheet");
  }
  return new XMLSerializer().serializeToString(svg);
})()`;

// foreignObject is a full-canvas wrapper in draw.io exports. Measure the
// painted text ranges inside it, not the transparent wrapper itself.
const SVG_LABELS = String.raw`(() => {
  const svg=document.querySelector("svg");
  if(!svg)throw new Error("standalone SVG absent");
  const bounds=svg.getBoundingClientRect();
  if(!bounds.width||!bounds.height)throw new Error("standalone SVG has no dimensions");
  const labels=[];
  for(const n of svg.querySelectorAll("text,foreignObject")){
    const value=(n.localName==="foreignObject"?(n.firstElementChild?.innerText??n.textContent):n.textContent)?.trim();if(!value)continue;
    let rects=[];
    if(n.localName==="foreignObject"){
      const walker=document.createTreeWalker(n,NodeFilter.SHOW_TEXT);
      for(let t=walker.nextNode();t;t=walker.nextNode()){
        if(!t.textContent?.trim())continue;
        const range=document.createRange();range.selectNodeContents(t);
        rects.push(...range.getClientRects());
      }
    }else rects=[...n.getClientRects()];
    rects=rects.filter(b=>b.width>0&&b.height>0);
    if(rects.length)labels.push({value,rects});
  }
  const outside=[];
  for(const [i,label] of labels.entries()){
    if(label.rects.some(b=>b.left<bounds.left-3||b.top<bounds.top-3||b.right>bounds.right+3||b.bottom>bounds.bottom+3))outside.push("label:"+i);
  }
  return {width:bounds.width,height:bounds.height,visibleLabels:labels.length,outside,missingNames:[],visibleText:labels.map(l=>l.value).join(" ")};
})()`;

const LAYER_AUDIT = String.raw`(() => {
  const graph=(window.__lv24Viewers||[]).find(v=>v.graph)?.graph;
  if(!graph)throw new Error("viewer graph unavailable");
  const model=graph.getModel(),view=graph.getView(),cells=Object.values(model.cells);
  const layers=cells.filter(c=>/^relation_layer_[0-7]$/.test(c.id));
  const edges=cells.filter(c=>model.isEdge(c));
  const nodes=cells.filter(c=>model.isVertex(c)&&c.value?.nodeType===1&&c.value.hasAttribute("c4Name"));
  const shown=c=>Boolean(view.getState(c));
  let ok=edges.every(e=>layers.includes(e.parent)&&shown(e))&&nodes.every(shown);
  for(const layer of layers){
    try{
      model.setVisible(layer,false);graph.refresh();
      ok=ok&&edges.every(e=>shown(e)===(e.parent!==layer))&&nodes.every(shown);
    }finally{
      model.setVisible(layer,true);graph.refresh();
    }
    ok=ok&&edges.every(shown)&&nodes.every(shown);
  }
  return {layers:layers.length,edges:edges.length,togglesVerified:ok};
})()`;
