import assert from "node:assert/strict";
import { test } from "node:test";
import { emitC4Drawio, summarizeC4Quality, type C4PprModel } from "../src/drawio/c4ppr.js";
import { placeEdgeLabel, routeOrthogonal, type Rect } from "../src/drawio/orthogonal.js";
import { c4ModelSchema } from "../src/mcp/server.js";

test("wire preserves permissions, evidence and lifecycle", () => {
  const m: C4PprModel = {
    title: "Example policy", kind: "C2", state: "TO-BE", layout: "adaptive",
    nodes: [{id:"a",kind:"person",name:"Agent",evidence:"proposed"},{id:"b",kind:"module",name:"Outbox",lifecycle:"new"}],
    edges: [{from:"a",to:"b",interaction:"conditional",access:{modes:["proposal","ask"],evidence:"proposed",restriction:"Human approval & review"}}],
  };
  const parsed=c4ModelSchema.parse(m);
  assert.deepEqual(parsed,m);
  const xml=emitC4Drawio(parsed);
  assert.match(xml,/c4Access="W: proposal \/ ask"/);
  assert.match(xml,/c4Restriction="Human approval &amp; review"/);
  assert.match(xml,/c4Evidence="proposed"/);
  assert.match(xml,/%c4Access%/);
  assert.match(xml,/View: TO-BE/);
  assert.match(xml,/dashed=1/);
  assert.match(xml,/strokeColor=#7CB342/);
  assert.match(xml,/segmentEdgeStyle/);
  assert.equal(xml,emitC4Drawio(parsed));
  assert.equal(c4ModelSchema.safeParse({...m,edges:[{from:"a",to:"b",access:{modes:[],evidence:"observed"}}]}).success,false);
});

test("implicit mixed lanes never silently drop ungrouped nodes", () => {
  const xml=emitC4Drawio({title:"Mixed",kind:"C2",nodes:[
    {id:"a",kind:"component",name:"Grouped",lane:"G"},
    {id:"b",kind:"component",name:"Ungrouped"}
  ],edges:[{from:"a",to:"b"}]});
  assert.match(xml,/id="b"/);
  assert.match(xml,/source="a" target="b"/);
});

test("orthogonal path avoids an intervening component", () => {
  const s:Rect={x:0,y:100,w:100,h:100}, t:Rect={x:500,y:100,w:100,h:100}, block:Rect={x:220,y:40,w:100,h:230};
  const route=routeOrthogonal(s,t,[s,t,block]);
  assert.ok(route);
  const p=[{x:s.x+s.w*route.exit.x,y:s.y+s.h*route.exit.y},...route.points,{x:t.x+t.w*route.entry.x,y:t.y+t.h*route.entry.y}];
  for(let i=1;i<p.length;i++){
    const a=p[i-1]!,b=p[i]!;
    assert.ok(a.x===b.x||a.y===b.y);
    const hit=a.x===b.x?a.x>block.x&&a.x<block.x+block.w&&Math.max(a.y,b.y)>block.y&&Math.min(a.y,b.y)<block.y+block.h:
      a.y>block.y&&a.y<block.y+block.h&&Math.max(a.x,b.x)>block.x&&Math.min(a.x,b.x)<block.x+block.w;
    assert.equal(hit,false);
  }
});
test("adaptive 60-node model is deterministic and preserves all endpoints", () => {
  const nodes=Array.from({length:60},(_,i)=>({id:"n"+i,kind:"component" as const,name:"Service "+i,lane:"Zone "+Math.floor(i/10)}));
  const edges=nodes.slice(1).map((n,i)=>({from:nodes[i]!.id,to:n.id,name:"Call"}));
  const m:C4PprModel={title:"Synthetic dense architecture",kind:"C2",layout:"adaptive",nodes,edges};
  const xml=emitC4Drawio(m);
  assert.equal([...xml.matchAll(/<object[^>]* id="n\d+"/g)].length,60);
  assert.equal([...xml.matchAll(/ edge="1"/g)].length,59);
  assert.equal(xml,emitC4Drawio(m));
});

test("label placement finds a clear anchor away from a blocking shape", () => {
  const shape={x:120,y:60,w:160,h:80};
  const label=placeEdgeLabel([{x:0,y:100},{x:400,y:100}],{w:100,h:40},[shape]);
  assert.equal(label.crowded,false);
  const b=label.box;
  assert.ok(b.x+b.w<=shape.x||b.x>=shape.x+shape.w||b.y+b.h<=shape.y||b.y>=shape.y+shape.h);
});

test("routing safety applies to models without a layout option and to columns", () => {
  const model:C4PprModel={title:"Defaults",kind:"C2",nodes:[
    {id:"a",kind:"component",name:"A",lane:"L"},
    {id:"b",kind:"component",name:"B",lane:"L"},
    {id:"c",kind:"component",name:"C",lane:"L"}
  ],edges:[{from:"a",to:"c",name:"Call"}]};
  for(const m of [model,{...model,layout:"columns" as const}]) {
    const xml=emitC4Drawio(m);
    assert.match(xml,/noEdgeStyle=1/);
    assert.match(xml,/<Array as="points">/);
    assert.equal(summarizeC4Quality(xml).reviewLabels,0);
  }
});

test("strict is default; review mode flags oversized edge label", () => {
  const model:C4PprModel={title:"Overfull",kind:"ACL",nodes:[
    {id:"a",kind:"person",name:"Agent"},{id:"b",kind:"module",name:"Outbox"}
  ],edges:[{from:"a",to:"b",name:"X".repeat(300),access:{modes:["proposal"],evidence:"proposed"}}]};
  assert.throws(()=>emitC4Drawio(model),/no clear estimated placement/);
  const quality=summarizeC4Quality(emitC4Drawio({...model,quality:"review"}));
  assert.equal(quality.status,"review-required");
  assert.equal(quality.reviewLabels,1);
  assert.equal(quality.renderedGeometryVerified,false);
});

test("compact FLOW view preserves full metadata and stable relationship references",()=>{
  const model:C4PprModel={title:"Flow",kind:"FLOW",detail:"compact",nodes:[
    {id:"a",kind:"component",name:"A",summary:"Short",description:"Long description"},
    {id:"b",kind:"component",name:"B"}
  ],edges:[{from:"a",to:"b",ref:"F01",name:"Call",technology:"HTTP",access:{modes:["R"],evidence:"unknown",restriction:"Full restriction"}}]};
  const parsed=c4ModelSchema.parse(model);
  assert.deepEqual(parsed,model);
  const xml=emitC4Drawio(parsed);
  assert.match(xml,/c4Summary="Short"/);
  assert.match(xml,/c4Description="Long description"/);
  assert.match(xml,/c4Ref="F01"/);
  assert.match(xml,/c4Restriction="Full restriction"/);
  assert.match(xml,/%c4Summary%/);
  assert.match(xml,/%c4Ref%/);
});
