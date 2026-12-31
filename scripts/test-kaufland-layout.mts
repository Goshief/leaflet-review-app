import assert from "node:assert/strict";
import {kauflandProductDescriptors} from "../lib/leaflet-review/kaufland-extraction-adapter.ts";
assert.deepEqual(kauflandProductDescriptors("Hovězí zadní | PULTOVÝ PRODEJ PULTOVÝ PRODEJ"),["PULTOVÝ PRODEJ"]);
assert.deepEqual(kauflandProductDescriptors("X XXL XL | Jablka"),["XXL / XL"]);
assert.deepEqual(kauflandProductDescriptors("Jablka červená"),[]);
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
assert.equal(rows.length,1);assert.equal(rows[0].price_sale,29.9);assert.equal(rows[0].status,"unreviewed");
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
assert.equal(beer[0].confidence,0.64);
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


import { sanitizeKauflandName, kauflandPromoEvidence, proposeKauflandPriceAnchors, kauflandV51PairScore } from "../lib/leaflet-review/kaufland-extraction-adapter.ts";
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
// Technical-code-only input is not a product. No invented candidate is permitted.
assert.equal(techRows.length,0);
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
// Frozen baseline: on pre-adapter extractor, no valid price anchor => no candidates.
// Compare against a literal baseline, never against a second invocation of current code.
const nonKauflandWords=[word("Jablka",10,70,42,10),word("bez ceny",100,35,60,10)];
const preAdapterSnapshots={lidl:[],penny:[]} as const;
for(const retailer of ["lidl","penny"] as const) {
 assert.deepEqual(extractLeafletCandidates(nonKauflandWords,{...meta,retailer}),
   preAdapterSnapshots[retailer],retailer+" pre-adapter zero-anchor snapshot");
}
for(const [input,limit] of [
 ["XTRA MAX. 5 KUSŮ",5],["xtra max 5 ks",5],["XTRA MAX. 5 BALENÍ",5],
 ["XTRA MAX 5 BALENI",5],["XTRA MAX 5 L",5],["XTRA MAX. 5 KG",5],
 ["XTRA max. 5 kusu",5]
] as const) {
 const result=kauflandPromoEvidence(input);
 assert.equal(result.xtraMarkerPresent,true,input);
 assert.equal(result.purchaseLimit,limit,input);
 assert.equal(result.rawLimitText,input.slice(5),input);
}
// Whole-page synthetic spatial fixture, NOT a transcription of the original PDF.
const page1Layout = [
 {label:"sekt",name:"Sekt",price:"79,90",x:10,y:720},
 {label:"cola",name:"Cola",price:"24,90",x:280,y:720},
 {label:"lays",name:"Lay's",price:"39,90",x:550,y:720},
 {label:"bageta",name:"Bageta",price:"9,90",x:10,y:400},
 {label:"maso",name:"Vepřové maso",price:"99,90",x:280,y:400},
] as const;
const page1Words=page1Layout.flatMap(item=>[
 word(item.name,item.x,item.y+55,90,12),
 word(item.price,item.x+120,item.y+20,55,26)
]);
const page1Rows=extractLeafletCandidates(page1Words,{...meta,pageNo:1});
assert.equal(page1Rows.length,5,"page 1 must retain five distinct anchors");
assert.deepEqual(page1Rows.map(r=>r.price_sale).sort((a,b)=>a!-b!),
 [9.9,24.9,39.9,79.9,99.9],"no foreign price or merged price");
assert.ok(page1Rows.every(r=>r.status==="unreviewed"&&r.confidence===0.64),"supported Kaufland candidates should be reviewable, not blanket quarantined");
for(const item of page1Layout) {
 const row=page1Rows.find(r=>r.price_sale===Number(item.price.replace(",",".")));
 assert.ok(row,"missing "+item.label);
 assert.ok(row!.source_bbox,"missing bbox for "+item.label);
 assert.ok(row!.extraction_payload.kaufland_original_words);
}
const page1Xtra=kauflandPromoEvidence("XTRA MAX. 5 KUSŮ");
assert.equal(page1Xtra.purchaseLimit,5);
assert.equal(page1Xtra.rawLimitText,"MAX. 5 KUSŮ");
// V51 regression: reject source-derived marketing copy and broken product fragments.
for (const name of [
 "a zeleninou", "NABÍDKA PLATÍ: OD 29. 12. 2026 DO 5. 1. 2027",
 "KUPTE PŘEPRAVKU", "ROZŠÍŘENÁ NABÍDKA", "OBSAH MASA",
 "OD PONDĚLÍ 29. 12.", "BEZ LEPKU", "PULTOVÝ PRODEJ"
]) assert.equal(sanitizeKauflandName(name),null,"V51 noise: "+name);
assert.equal(sanitizeKauflandName("Bageta ze zmrazeného polotovaru"),"Bageta ze zmrazeného polotovaru");
// V51 spatial evidence: close printed price allowed; distant/wrong-column price rejected.
assert.notEqual(kauflandV51PairScore({x:10,y:55,width:80,height:15},{x:120,y:35,width:55,height:25}),null);
assert.equal(kauflandV51PairScore({x:10,y:55,width:80,height:15},{x:480,y:35,width:55,height:25}),null);
assert.equal(kauflandV51PairScore(null,{x:120,y:35,width:55,height:25}),null);
const distant=extractLeafletCandidates([
 word("Bageta",10,70,50,12),word("99,90",480,35,55,26)
],meta);
assert.ok(distant.every(r=>r.product_name===null&&r.status==="quarantine"&&r.confidence===0.1),"distant price must remain quarantined");
// Global one-to-one name evidence: distinct printed offers must retain distinct names.
assert.equal(page1Rows.filter(r=>r.product_name!==null).length,5);
assert.equal(new Set(page1Rows.map(r=>r.product_name)).size,5);
console.log("Kaufland regression checks passed");

import {mergeRereadKeepingManualEdits} from "../lib/leaflet-review/reread-merge.ts";
const manualPrior={product_name:"Ruční název",field_evidence:{manual_edit:{fields:["product_name"]}}};
const unsafeReread=mergeRereadKeepingManualEdits({product_name:null,status:"quarantine",field_evidence:{}},manualPrior);
assert.equal(unsafeReread.product_name,"Ruční název");
assert.equal(unsafeReread.status,"quarantine","manual edit must not override unsafe extractor evidence");
const safeReread=mergeRereadKeepingManualEdits({product_name:"Nový název",status:"unreviewed",field_evidence:{}},manualPrior);
assert.equal(safeReread.product_name,"Ruční název");
assert.equal(safeReread.status,"unreviewed");


// Page audit: a price without a matching product stays visible but quarantined.
import {kauflandLayout,reviewKauflandPage,resolveKauflandEvidenceOwnership,recoverKauflandCaptions} from "../lib/leaflet-review/kaufland-layout.ts";
const auditWords=[word("Jablka",10,70,42,10),word("29,90",100,35,35,22),word("49,90",340,35,50,24)];
const auditRows=kauflandLayout(auditWords,3,{from:meta.validFrom,to:meta.validTo});
assert.ok(auditRows.some(r=>r.price_sale===29.9),"existing matched price retained");
assert.ok(auditRows.some(r=>r.price_sale===49.9&&r.status==="quarantine"&&r.product_name===null),"unmatched price audited");
const before=auditRows.length;
reviewKauflandPage(auditWords,auditRows,3,{from:meta.validFrom,to:meta.validTo});
assert.equal(auditRows.length,before,"page review must be idempotent");
const repeated=kauflandLayout([
  word("Jogurt",10,775,90,12),word("19,90",130,740,55,26),
  word("Jogurt",280,775,90,12),word("19,90",400,740,55,26)
],4,{from:meta.validFrom,to:meta.validTo});
assert.equal(repeated.filter(r=>r.product_name==="Jogurt").length,2,"repeated names with distinct OCR evidence must survive");


// One OCR name box must never be published as two different products.
const ownedBase=rows[0]!;
const clone=(x:number,score:number)=>({
  ...ownedBase,product_name:"Jablka",status:"unreviewed" as const,confidence:.64,
  field_evidence:{...ownedBase.field_evidence,
    product_name:{raw_text:"Jablka",bbox:{x:10,y:70,width:42,height:10},source:"pdf_text"}},
  extraction_payload:{...ownedBase.extraction_payload,kaufland_v51_pair_score:score},
  candidate_key:"ownership-"+x
});
const owner=clone(1,12),loser=clone(2,38);
resolveKauflandEvidenceOwnership([owner,loser]);
assert.equal(owner.product_name,"Jablka","best geometric owner survives");
assert.equal(loser.product_name,null,"shared OCR evidence is not published twice");
assert.equal(loser.field_evidence.product_name,null,"rejected name evidence must be cleared");
assert.equal(loser.status,"quarantine");
const first=clone(3,12),second=clone(4,12);
second.field_evidence.product_name={raw_text:"Jablka",bbox:{x:300,y:70,width:42,height:10},source:"pdf_text"};
resolveKauflandEvidenceOwnership([first,second]);
assert.equal(first.product_name,"Jablka");
assert.equal(second.product_name,"Jablka","same name at different coordinates is valid");


// Recovery is conservative: uniquely paired captions are review-only.
const recoveryRow={...rows[0]!,candidate_key:"recovery-test",
  product_name:null,field_evidence:{...rows[0]!.field_evidence,product_name:null,
    price_sale:{raw_text:"29,90",bbox:{x:120,y:100,width:50,height:25},source:"pdf_text"}},
  extraction_payload:{},status:"quarantine" as const};
recoverKauflandCaptions([word("Jablka červená",120,150,90,13)],[recoveryRow]);
assert.equal(recoveryRow.product_name,"Jablka červená");
assert.equal(recoveryRow.status,"quarantine","recovered names require human review");
const ambiguousRow={...recoveryRow,product_name:null,field_evidence:{
  ...recoveryRow.field_evidence,product_name:null},extraction_payload:{}};
recoverKauflandCaptions([
  word("Jablka červená",120,150,90,13),word("Hrušky zelené",120,170,90,13)
],[ambiguousRow]);
assert.equal(ambiguousRow.product_name,null,"ambiguous caption recovery must not guess");
