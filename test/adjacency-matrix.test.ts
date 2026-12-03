import assert from "node:assert/strict";
import {test} from "node:test";
import {buildAdjacencyMatrix,prepareAdjacencyMatrix} from "../src/drawio/adjacency-matrix.js";
import {chromiumAvailable} from "../src/drawio/render.js";
import type {C4Model} from "../src/drawio/c4ppr-types.js";
const m:C4Model={title:"Matrix",kind:"C2",nodes:[{id:"a",kind:"system",name:"A"},{id:"b",kind:"system",name:"B"}],edges:[
 {from:"a",to:"b",sourceId:"read",access:{modes:["R"],evidence:"observed"}},
 {from:"a",to:"b",sourceId:"write",access:{modes:["proposal"],evidence:"proposed"}},
 {from:"b",to:"a",sourceId:"reverse"},{from:"a",to:"a",sourceId:"loop"}]};
test("matrix accounts for parallel, reciprocal and self edges exactly once",()=>{
 const r=buildAdjacencyMatrix(m);
 assert.deepEqual(r.registry.model,m);
 assert.deepEqual(r.coverage,{nodes:2,relationships:4,occupiedCells:3});
 assert.deepEqual(r.registry.cells.map(p=>[p.row,p.column,p.indices]),[[0,0,[3]],[0,1,[0,1]],[1,0,[2]]]);
 assert.match(r.xml,/host="lv24-matrix"/);
 assert.throws(()=>buildAdjacencyMatrix({...m,nodes:[{...m.nodes[0]!,pageLink:1},m.nodes[1]!]}),/navigation/);
});
test("editable adjacency matrix passes real viewer and standalone SVG checks",{skip:!chromiumAvailable()},async()=>{
 const r=await prepareAdjacencyMatrix(m);
 assert.equal(r.audit.matrixAudit?.verified,true);
 assert.equal(r.audit.matrixAudit?.measured,r.expected.length);
 assert.equal(r.audit.svgValidation?.missingNames.length,0);
 assert.equal(r.audit.viewerScale,1);
});
