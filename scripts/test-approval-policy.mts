import assert from "node:assert/strict";
import {approvalBlock,publicSalePrice} from "../lib/leaflet-review/approval-policy.ts";
const item={product_name:"Banány",price_sale:19.90};const doc={valid_from:"2026-12-21",valid_to:"2026-12-27"};
assert.equal(approvalBlock(item,doc,"2026-12-21"),null);
assert.ok(approvalBlock(item,{...doc,internal_leaflet_key:"globus:official-catalog:brno:2026-12-21"},"2026-12-21"));
assert.ok(approvalBlock({...item,price_sale:0},doc,"2026-12-21"));
assert.ok(approvalBlock(item,doc,"2026-12-28"));
assert.ok(approvalBlock({...item,loyalty_required:true},doc,"2026-12-21"));
assert.equal(approvalBlock({...item,item_valid_from:"2026-12-24"},doc,"2026-12-21"),null);
console.log("Approval safety checks passed");

assert.equal(publicSalePrice({...item,price_sale:19.9,price_loyalty:19.9,price_without_loyalty:24.9}),24.9);
assert.ok(approvalBlock({...item,price_loyalty:19.9},doc,"2026-12-21"));
assert.ok(approvalBlock({...item,price_loyalty:19.9,price_without_loyalty:10},doc,"2026-12-21"));
assert.ok(approvalBlock({...item,minimum_quantity:2},doc,"2026-12-21"));
assert.ok(approvalBlock({...item,product_name:"pouze"},doc,"2026-12-21"));
