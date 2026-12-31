import assert from "node:assert/strict";
import { pageNeedsEvidence } from "../lib/leaflet-review/recovery-evidence.ts";

const legal = `Tento leták vydává společnost Kaufland Česká republika v.o.s.
Otevírací doba: po – ne 7.00 – 22.00 hodin
Akční kupóny najdete v mobilní aplikaci Kaufland.
SLEVOVÉ KUPÓNY SE NEVZTAHUJÍ NA AKČNÍ A JIŽ ZLEVNĚNÉ ZBOŽÍ`;
assert.equal(pageNeedsEvidence("kaufland",legal,0),false);
assert.equal(pageNeedsEvidence("kaufland",legal+" Cena s body 549 Kč 10 bodů",0),true);
assert.equal(pageNeedsEvidence("kaufland","Běžná prodejní cena Cena s body 549 Kč 1099 Kč 10 bodů",0),true);
assert.equal(pageNeedsEvidence("kaufland","Otevírací doba 7.00 – 22.00",0),true);\nassert.equal(pageNeedsEvidence("kaufland","Ceny 549 Kč a 1099 Kč bez desetinné čárky",0),true);
assert.equal(pageNeedsEvidence("lidl",legal,0),false);
console.log("Kaufland coupon-only page guard passed");
