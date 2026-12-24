import assert from "node:assert/strict";
import { extractLeafletCandidates } from "../lib/leaflet-review/extractor.ts";
import { recoverUncoveredCandidates, rasterWordsToPdf } from "../lib/leaflet-review/page-recovery.ts";
const word = (text:string,x:number,y:number,w:number,h:number)=>({text,x,y,w,h});
const meta = {pageNo:2,validFrom:"2026-12-21",validTo:"2026-12-27",retailer:"billa"};
const words=[
  word("Jablka",10,70,42,10),word("červená",10,58,42,10),word("1 kg",10,46,22,10),word("29,90",100,35,35,15),
  word("Mléko",400,300,42,10),word("plnotučné",400,288,42,10),word("1 l",400,276,22,10),word("24,90",490,265,50,35),
];
const initial=extractLeafletCandidates(words,meta);
assert.equal(initial.length,1);
const recovered=recoverUncoveredCandidates(words,meta,initial,"pdf_text");
assert.equal(recovered.length,1);
assert.equal(recovered[0]?.price_sale,29.9);
assert.match(recovered[0]?.product_name??"",/Jablka/i);
assert.equal(recovered[0]?.status,"quarantine");
assert.equal(recoverUncoveredCandidates(words,meta,[...initial,...recovered],"image_ocr").length,0);
const ocr=recoverUncoveredCandidates(words,meta,initial,"image_ocr");
assert.equal((ocr[0]?.field_evidence.price_sale as {source:string}).source,"image_ocr");
assert.equal(recoverUncoveredCandidates(words,meta,[{candidate_key:"unknown"}],"pdf_text").length,0);
const pdf=rasterWordsToPdf([word("29,90",100,200,50,40)],1000,1200,[10,20,510,620]);
assert.deepEqual(pdf,[{text:"29,90",x:60,y:500,w:25,h:20}]);
assert.throws(()=>rasterWordsToPdf([],0,1200,[0,0,500,600]));
console.log("PASS page recovery: smaller price, deduplication, quarantine, raster geometry");
