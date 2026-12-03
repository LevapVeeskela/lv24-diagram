import assert from "node:assert/strict";
import {test} from "node:test";
import {paretoFront} from "../src/drawio/pareto.js";
test("Pareto front retains compact and low-crossing tradeoffs without dominated duplicates",()=>{
 const items=[{id:"compact",m:[10,100]},{id:"clear",m:[3,300]},{id:"dominated",m:[11,110]},{id:"duplicate",m:[10,100]}];
 assert.deepEqual(paretoFront(items,i=>i.m).map(i=>i.id),["compact","clear"]);
 assert.deepEqual(paretoFront([],()=>[]),[]);
});
