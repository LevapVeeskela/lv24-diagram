import assert from "node:assert/strict";
import {test} from "node:test";
import {labelAssociation,distanceToPath} from "../src/drawio/label-association.js";
import {routingChannels} from "../src/drawio/routing-channels.js";
import {routeOrthogonal,segmentHitsRect,placeEdgeLabel} from "../src/drawio/orthogonal.js";
import {auditRenderedGeometry} from "../src/drawio/render-quality.js";
test("label association reports detached and ambiguous labels, even for diagonal segments",()=>{
 const own=[{x:0,y:0},{x:100,y:0}],other=[{x:0,y:60},{x:100,y:60}];
 assert.equal(distanceToPath({x:5,y:5},[{x:0,y:0},{x:10,y:10}]),0);
 const a=labelAssociation({x:40,y:50,w:20,h:20},own,[other]);
 assert.equal(a.own,60);assert.equal(a.other,0);assert.equal(a.detached,true);assert.equal(a.ambiguous,true);
 const b=labelAssociation({x:40,y:-10,w:20,h:20},own,[other]);
 assert.equal(b.detached,false);assert.equal(b.ambiguous,false);
 const audit=auditRenderedGeometry([{id:"e",kind:"edge",points:own,text:{x:40,y:50,w:20,h:20}},{id:"other",kind:"edge",points:other}]);
 assert.deepEqual(audit.labelAssociation.detached,["e"]);assert.deepEqual(audit.labelAssociation.ambiguous,["e"]);
 assert.equal(audit.labelAssociation.maxOwnDistance,60);
});
test("channel tracks are bounded by endpoint gaps and preserve routing clearance",()=>{
 const a={x:0,y:0,w:100,h:100},b={x:400,y:0,w:100,h:100},block={x:200,y:10,w:80,h:80};
 assert.deepEqual(routingChannels(a,b),{xs:[226,238,250,262,274],ys:[]});
 assert.deepEqual(routingChannels(b,a),routingChannels(a,b));
 const r=routeOrthogonal(a,b,[a,b,block],[],350,false,undefined,true);
 assert.ok(r);
 const p=[{x:a.x+a.w*r.exit.x,y:a.y+a.h*r.exit.y},...r.points,{x:b.x+b.w*r.entry.x,y:b.y+b.h*r.entry.y}];
 assert.ok(p.slice(1).every((v,i)=>!segmentHitsRect(p[i]!,v,block)));
});
test("association-aware label placement prefers an unambiguous clear alternative",()=>{
 const own=[{x:0,y:0},{x:300,y:0}],other=[{x:0,y:10},{x:300,y:10}];
 const p=placeEdgeLabel(own,{w:40,h:12},[],[other],{x:-100,y:-200,w:500,h:400},true);
 assert.equal(p.crowded,false);assert.equal(labelAssociation(p.box,own,[other]).ambiguous,false);
});
