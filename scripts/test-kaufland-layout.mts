import assert from "node:assert/strict";
import {extractLeafletCandidates,cleanKauflandTextRuns} from "../lib/leaflet-review/extractor.ts";
const word=(text:string,x:number,y:number,w:number,h:number)=>({text,x,y,w,h});
const meta={pageNo:2,validFrom:"2026-12-21",validTo:"2026-12-27",retailer:"kaufland"};
// Synthetic boxes modeled on the duplicate-price pattern observed in the production review rows.
const full=word("49,90",480.78729,648.01916,65,37.6142);
const suffix=word("9,90",501.02374,648.01916,44,37.6142);
const separate=word("9,90",565,648.01916,44,37.6142);
assert.deepEqual(cleanKauflandTextRuns([full,suffix,separate]),[full,separate]);
const words=[word("Jablka",10,70,42,10),word("červená",10,58,42,10),word("1 kg",10,46,22,10),word("29,90",100,35,35,15)];
assert.equal(extractLeafletCandidates(words,{...meta,retailer:"lidl"}).length,0);
const rows=extractLeafletCandidates(words,meta);
assert.equal(rows.length,1);assert.equal(rows[0].price_sale,29.9);assert.equal(rows[0].status,"quarantine");
assert.equal(extractLeafletCandidates([word("500",10,35,35,30)],meta).length,0);
assert.equal(extractLeafletCandidates([word("(=1 kg",10,35,25,15),word("29,90",38,35,35,15)],meta).length,0);
const large=extractLeafletCandidates([...words.slice(0,3),word("1299,90",100,35,60,30)],meta);
assert.equal(large[0].price_sale,1299.9);
console.log("Kaufland regression checks passed");

const noisy=extractLeafletCandidates([word("pouze",100,60,35,10),word("CENA S XTRA",95,49,65,10),word("29,90",100,35,35,15)],meta);
assert.equal(noisy.length,1);assert.equal(noisy[0].product_name,null);
const validName=extractLeafletCandidates([word("Jablka",100,75,35,10),word("pouze",100,60,35,10),word("29,90",100,35,35,15)],meta);
assert.equal(validName[0].product_name,"Jablka");

const ocrLabel=extractLeafletCandidates([word("BEZ APLIKACE",100,60,90,10),word("29,90",100,35,35,15)],meta);
assert.ok(ocrLabel.every(row=>!row.product_name),"OCR promotion label cannot become a product name");
const ocrReal=extractLeafletCandidates([word("Jablka",100,75,35,10),word("BEZ APLIKACE",100,60,90,10),word("29,90",100,35,35,15)],meta);
assert.equal(ocrReal[0]?.product_name,"Jablka");
