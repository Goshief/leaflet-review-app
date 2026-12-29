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


import { sanitizeKauflandName, kauflandPromoEvidence, proposeKauflandPriceAnchors } from "../lib/leaflet-review/kaufland-extraction-adapter.ts";
const tech="S1-CZ-KW53-LFT-01_TS-2000-12";
assert.equal(sanitizeKauflandName(tech),null);
assert.equal(sanitizeKauflandName("Bageta "+tech),"Bageta");
assert.equal(sanitizeKauflandName("KUPTE PŘEPRAVKU"),null);
assert.deepEqual(kauflandPromoEvidence("XTRA MAX. 5 KUSŮ"),{
 xtraMarkerPresent:true,purchaseLimit:5,rawLimitText:"MAX. 5 KUSŮ",rawSourceText:"XTRA MAX. 5 KUSŮ"
});
const split=[word("49",100,40,20,20),word(",90",121,40,22,20)];
const splitAnchor=proposeKauflandPriceAnchors(split).find(p=>p.value===49.9);
assert.ok(splitAnchor);
assert.deepEqual(splitAnchor.sourceWords,split);
assert.deepEqual(splitAnchor.bbox,{x:100,y:40,width:43,height:20});
assert.equal(proposeKauflandPriceAnchors([word("49",100,40,20,20),word(",90",190,40,22,20)]).length,0);
const techRows=extractLeafletCandidates([word(tech,10,70,200,10),word("29,90",110,35,45,18)],meta);
assert.equal(techRows.length,1);
assert.equal(techRows[0]!.product_name,null);
assert.equal(techRows[0]!.status,"quarantine");
assert.equal(techRows[0]!.confidence,0.1);
assert.ok(techRows[0]!.extraction_payload.kaufland_original_words);
const xtraRows=extractLeafletCandidates([
 word("Uzené",10,92,42,10),word("ramínko",55,92,48,10),
 word("XTRA",10,78,35,10),word("MAX.",10,65,30,10),
 word("5 KUSŮ",45,65,48,10),word("19,90",120,35,45,18)
],meta);
assert.equal(xtraRows.length,1);
assert.equal(xtraRows[0]!.status,"quarantine");
assert.equal(xtraRows[0]!.confidence,0.1);
assert.equal(xtraRows[0]!.price_loyalty,null);
assert.ok(xtraRows[0]!.extraction_payload.kaufland_promo);
const nonKauflandWords=[word("Jablka",10,70,42,10),word("29,90",100,35,40,30)];
for(const retailer of ["lidl","penny"]) {
 const actual=extractLeafletCandidates(nonKauflandWords,{...meta,retailer});
 const expected=extractLeafletCandidates(nonKauflandWords.map(w=>({...w})),{...meta,retailer});
 assert.deepEqual(actual,expected,retailer+" output must remain deterministic");
}

// Page 1 layout regression (synthetic transcription; original PDF OCR fixture not supplied).
// Distinct regions for sekt, cola, Lay's, bageta, meat, XTRA.
const page1Layout = [
 {label:"sekt",name:"Sekt",price:"79,90",x:10,y:720},
 {label:"cola",name:"Cola",price:"24,90",x:280,y:720},
 {label:"lays",name:"Lay's",price:"39,90",x:550,y:720},
 {label:"bageta",name:"Bageta",price:"9,90",x:10,y:400},
 {label:"maso",name:"Vepřové maso",price:"99,90",x:280,y:400},
] as const;
for(const item of page1Layout) {
 const input=[word(item.name,item.x,item.y+55,90,12),word(item.price,item.x+120,item.y+20,55,26)];
 const extracted=extractLeafletCandidates(input,{...meta,pageNo:1});
 assert.ok(extracted.length>0,"page 1 "+item.label+" must produce price candidate");
 assert.ok(extracted.every(c=>c.status==="quarantine"&&c.confidence===0.1),"page 1 "+item.label+" quarantine");
}
const page1Xtra = kauflandPromoEvidence("XTRA MAX. 5 KUSŮ");
assert.equal(page1Xtra.xtraMarkerPresent,true);
assert.equal(page1Xtra.purchaseLimit,5);

console.log("Kaufland regression checks passed");
