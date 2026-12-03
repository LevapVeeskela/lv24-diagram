import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRelationshipMatrix, relationshipMatrixCsv } from "../src/drawio/access-matrix.js";
import type { C4Model } from "../src/drawio/c4ppr-types.js";

const model:C4Model={title:"Example",kind:"ACL",state:"TO-BE",
 nodes:[{id:"a",kind:"person",name:"Agent"},{id:"b",kind:"system",name:"=Unsafe spreadsheet name"}],
 edges:[{from:"a",to:"b",ref:"A01",name:"Read; \"review\"",technology:"HTTP",
 access:{modes:["R","deny"],evidence:"proposed",restriction:"No write"}},
 {from:"b",to:"a",name:"Response"}]};

test("matrix preserves explicit ACL and distinguishes absent access from permission",()=>{
 const rows=buildRelationshipMatrix({title:"Two pages",pages:[model,model]});
 assert.equal(rows.length,4);
 assert.equal(rows[0]!.access,"R / deny");
 assert.equal(rows[0]!.evidence,"proposed");
 assert.equal(rows[1]!.access,"unknown");
 assert.equal(rows[1]!.evidence,"unknown");
 assert.equal(rows[2]!.page,2);
 assert.equal(rows[2]!.ref,"A01");
 const csv=relationshipMatrixCsv(model);
 assert.ok(csv.startsWith("\uFEFF"));
 assert.ok(csv.includes('"\'=Unsafe spreadsheet name"'));
 assert.ok(csv.includes('"Read; ""review"""'));
});
