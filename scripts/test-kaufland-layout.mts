import assert from "node:assert/strict";
import {extractLeafletCandidates,cleanKauflandTextRuns,kauflandNameIsAmbiguous} from "../lib/leaflet-review/extractor.ts";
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
// Regression examples from Kaufland issue 2e14c8ea, page 1.
assert.equal(kauflandNameIsAmbiguous("Rajčata mini Hrozny bílé - Hrozny bílé - bezsemenné Roma"),true);
assert.equal(kauflandNameIsAmbiguous("pouze"),true);
assert.equal(kauflandNameIsAmbiguous("různé druhy AKCE"),true);
assert.equal(kauflandNameIsAmbiguous("Bageta ze zmrazeného polotovaru"),false);
const beer=extractLeafletCandidates([
 word("Pivo",10,70,30,10),word("světlý",10,58,40,10),
 word("109,9 l",10,46,48,10),word("109,90",100,35,55,18)
],meta);
assert.equal(beer.length,1);
assert.equal(beer[0].pack_unit_qty,null,"price must not become pack quantity");
assert.equal(beer[0].confidence,0.1);
assert.equal(beer[0].price_per_unit,null);
// Two distinct printed price anchors, as in the conflicting Bageta records.
// The text-layer cleanup must preserve both; candidate extraction may legitimately
// quarantine or discard a price without an independently matched product block.
const bagetaApprovedPrice=word("9,90",388,525,39,18);
const bagetaConflictingPrice=word("39,90",388,585,49,18);
const bagetaTextLayer=[
 word("Bageta",300,555,42,10),word("220 g",300,541,32,10),
 bagetaApprovedPrice,bagetaConflictingPrice
];
const retained=cleanKauflandTextRuns(bagetaTextLayer);
assert.ok(retained.includes(bagetaApprovedPrice),"approved price anchor must survive cleanup");
assert.ok(retained.includes(bagetaConflictingPrice),"distinct conflicting price anchor must survive cleanup");
assert.equal(retained.filter(w=>/^(?:9|39),90$/.test(w.text)).length,2);
console.log("Kaufland regression checks passed");
