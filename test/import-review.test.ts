import assert from "node:assert/strict";
import {test} from "node:test";
import {importC4Drawio} from "../src/drawio/c4-import.js";
import {applyImportReview,createImportReviewQueue} from "../src/drawio/import-review.js";
const xml='<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>'+
 '<object id="a" c4Name="A" c4Kind="system"><mxCell vertex="1" parent="1"/></object>'+
 '<object id="b" c4Name="B" c4Kind="system"><mxCell vertex="1" parent="1"/></object>'+
 '<mxCell id="free" edge="1" parent="1" source="a" style="endArrow=classicThin"><mxGeometry relative="1"><mxPoint x="100" y="200" as="targetPoint"/></mxGeometry></mxCell>'+
 '<mxCell id="plain" edge="1" parent="1" source="a" target="b"/>'+
 '<mxCell id="direct" edge="1" parent="1" source="a" target="b" style="endArrow=classicThin"/>'+
 '</root></mxGraphModel>';
const imported=importC4Drawio(xml,true);
const d={page:1,sourceId:"free",disposition:"relationship",from:"a",to:"b",reason:"Confirmed by architecture owner"} as const;
const manifest={format:"lv24-import-review-v1",sourceSha256:imported.sourceSha256,reviewer:"Test reviewer",decisions:[d]};
test("explicit review preserves original report and assigns no permission",()=>{
 const before=structuredClone(imported),queue=createImportReviewQueue(imported);
 assert.equal(queue.items.length,2);assert.equal(queue.decisionTemplate.decisions.length,0);
 const r=applyImportReview(imported,manifest);
 assert.equal(r.originalImportComplete,false);
 assert.equal(r.remaining.length,1);
 assert.deepEqual(r.document.pages[0]!.edges[1],{from:"a",to:"b",sourceId:"free",lifecycle:"unknown"});
 assert.deepEqual(imported,before);
});
test("review rejects stale hashes, duplicate decisions, guessed endpoints and ACL injection",()=>{
 assert.throws(()=>applyImportReview(imported,{...manifest,sourceSha256:"0".repeat(64)}),/hash mismatch/);
 assert.throws(()=>applyImportReview(imported,{...manifest,decisions:[d,d]}),/duplicate/);
 assert.throws(()=>applyImportReview(imported,{...manifest,decisions:[{...d,from:"b"}]}),/contradicts/);
 assert.throws(()=>applyImportReview(imported,{...manifest,decisions:[{...d,to:"absent"}]}),/existing projected/);
 assert.throws(()=>applyImportReview(imported,{...manifest,decisions:[{...d,access:{modes:["R"],evidence:"observed"}}]}));
});
test("explicit non-relationship disposition retains original loss warnings",()=>{
 const r=applyImportReview(imported,{...manifest,decisions:[d,{page:1,sourceId:"plain",disposition:"not-relationship",reason:"Confirmed annotation"}]});
 assert.equal(r.remaining.length,0);assert.equal(r.originalImportComplete,false);
 assert.equal(r.originalWarnings.length,imported.warnings.length);
 assert.equal(r.document.pages[0]!.edges.length,2);
});
test("metadata cannot be dismissed or overwritten by topology-only review",()=>{
 const source=importC4Drawio(xml.replace('id="free" edge="1"','id="free" c4Access="R" c4Evidence="observed" edge="1"'),true);
 assert.throws(()=>applyImportReview(source,{...manifest,sourceSha256:source.sourceSha256}),/semantic metadata/);
});
