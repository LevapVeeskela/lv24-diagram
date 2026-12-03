import { execSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Fixed command: no user-controlled shell arguments.
const result = JSON.parse(execSync("npm pack --dry-run --json",{encoding:"utf8"}));
const files = new Set(result[0].files.map(f=>f.path));
for (const file of ["dist/src/cli.js","dist/src/drawio/elk-worker.js","assets/drawio/viewer.min.js","dist/src/drawio/c4-import.js","dist/src/drawio/partition-search.js"]) assert.ok(files.has(file),"missing packed file: "+file);
assert.ok(![...files].some(f=>f.startsWith("dist/test/")));
assert.ok(![...files].some(f=>/(?:^|\/)(?:\.env|e2e-handoff|_handoff)(?:\/|$)/.test(f)));
const pkg = JSON.parse(readFileSync("package.json","utf8"));
assert.ok(files.has(pkg.bin["lv24-diagram"]));
console.log("Package inventory smoke passed: "+files.size+" entries");
