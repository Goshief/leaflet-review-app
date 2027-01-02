import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

// Regression guard for the Lidl/Kaufland printed-verification pipeline.
// This checks scheduling and eligibility only; it is NOT a PDF accuracy test.
const queue=readFileSync(new URL("../lib/leaflet-review/catalog-queue.ts",import.meta.url),"utf8");
const verifier=readFileSync(new URL("../lib/leaflet-review/printed-validation.ts",import.meta.url),"utf8");
assert.match(verifier,/const eligible=new Set\(\[[^\]]*"kaufland"[^\]]*"lidl"/);
assert.doesNotMatch(queue,/if\(retailer==="lidl"\|\|retailer==="globus"\)return/);
assert.match(queue,/const resumeIncomplete=!recovery&&data\.processing_status==="failed"/);
assert.match(queue,/processing_status\.eq\.failed/);
assert.match(verifier,/const pages=\(states\.data\?\?\[\]\)\.filter/);
assert.match(verifier,/return \[\.\.\.pageHashes\]\.some/);
assert.match(verifier,/const VERSION="printed-raster-v7"/);
console.log("Lidl/Kaufland printed verification scheduling regression checks passed");
