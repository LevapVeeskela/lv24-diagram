import assert from "node:assert/strict";
import { test } from "node:test";
import { nodeDimensions, emitC4Drawio } from "../src/drawio/c4ppr.js";
import { prepareC4Document } from "../src/drawio/c4-export.js";
import { importC4Drawio } from "../src/drawio/c4-import.js";
import { chromiumAvailable } from "../src/drawio/render.js";
import type { C4Model } from "../src/drawio/c4ppr-types.js";

const fixture:C4Model={title:"Adaptive text",kind:"C2",detail:"full",nodeSizing:"adaptive",layoutBudget:1,
 nodes:[{id:"a",kind:"component",name:"Обработчик запросов и проверки полномочий",
 description:"Проверяет параметры входящего запроса, применяет правила доступа и сохраняет сведения о результатах проверки. 日本語の説明。",type:"Service",technology:"TypeScript",lane:"Application"},
 {id:"b",kind:"db",name:"Storage",description:"Persistent storage for result metadata",lane:"Data"}],
 edges:[{from:"a",to:"b",name:"Read metadata"}]};
test("adaptive dimensions expand catalog and preserve original metadata",()=>{
 const n=fixture.nodes[0]!,size=nodeDimensions(fixture,n);
 assert.ok(size.w>240);
 assert.ok(size.h>=120);
 assert.deepEqual(nodeDimensions({...fixture,nodeSizing:"catalog"},n),{w:240,h:120});
 const parsed=importC4Drawio(emitC4Drawio(fixture));
 assert.equal(parsed.complete,true,JSON.stringify(parsed.warnings));
 assert.equal(parsed.document.pages[0]!.nodeSizing,"adaptive");
 assert.equal(parsed.document.pages[0]!.nodes[0]!.description,n.description);
});
test("very long visible content fails instead of shrinking indefinitely",()=>{
 const node={...fixture.nodes[0]!,description:"Long text ".repeat(400)};
 assert.throws(()=>nodeDimensions(fixture,node),/adaptive size budget/);
});
test("long multilingual text passes actual geometry audit with adaptive sizing",{skip:!chromiumAvailable()},async()=>{
 const result=await prepareC4Document(fixture,true);
 assert.equal(result.quality.renderedGeometryVerified,true);
 assert.equal(result.pages[0]!.render?.geometry?.nodeTextOverflow.length,0);
});
