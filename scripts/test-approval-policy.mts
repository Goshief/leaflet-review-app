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

for(const product_name of ["pouze","DO MAX. 5 KUSŮ/OS./DEN CENA S XTRA PLATÍ","OBSAH MASA PULTOVÝ PRODEJ","ochucená AKCE AKCE pouze"]){
 assert.ok(approvalBlock({...item,product_name},doc,"2026-12-21"),product_name);
}
for(const source_text of ["Jablka | CENA S XTRA | 19,90","Banány | Clubcard cena | 19,90","Banány | při koupi 2 ks | 19,90","Banány | při koupi 10 ks | 19,90","Banány | 2 + 1 | 19,90"]){
 assert.ok(approvalBlock({...item,source_text},doc,"2026-12-21"),source_text);
}
assert.equal(approvalBlock({...item,source_text:"Banány | CENA S XTRA | 19,90",price_loyalty:19.9,price_without_loyalty:24.9},doc,"2026-12-21"),null);
assert.equal(approvalBlock({...item,product_name:"Xtra čokoláda"},doc,"2026-12-21"),null);

assert.ok(approvalBlock({...item,product_name:"Clubcard"},doc,"2026-12-21"));
assert.ok(approvalBlock({...item,product_name:"\u0003Nečitelný"},doc,"2026-12-21"));
assert.ok(approvalBlock({...item,product_name:"Zboží \\u0003 Název"},doc,"2026-12-21"));
assert.ok(approvalBlock({...item,source_text:"Banány | Clubcard | cena | 19,90"},doc,"2026-12-21"));
assert.ok(approvalBlock({...item,source_text:"Banány | s kuponem v aplikaci | 19,90",price_loyalty:19.9,price_without_loyalty:24.9},doc,"2026-12-21"));

for(const product_name of ["BEZ APLIKACE","S APLIKACÍ","Cena bez aplikace","Pouze v aplikaci"]){
 assert.ok(approvalBlock({...item,product_name},doc,"2026-12-21"),product_name);
}
assert.equal(approvalBlock({...item,product_name:"Banány"},doc,"2026-12-21"),null);
