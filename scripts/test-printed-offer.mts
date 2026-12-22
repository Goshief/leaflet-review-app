import assert from "node:assert/strict";
import {verifyPrintedOffer,READER_PROFILES} from "../lib/leaflet-review/reader-verification.ts";
import type {ExtractedCandidate} from "../lib/leaflet-review/extractor.ts";
const word=(text:string,x:number,y:number,w:number,h:number)=>({text,x,y,w,h});
const words=[word("Jogurt",10,70,42,10),word("200 g",10,52,32,10),word("19,90",85,35,35,22),word("1 kg = 99,50",10,15,64,8)];
const dates={from:"2026-12-21",to:"2026-12-27"};
const c={candidate_key:"a",source_bbox:{x:7,y:12,width:116,height:71},product_name:"Jogurt",price_sale:19.90,pack_text:"200 g",pack_qty:1,pack_unit:"g",pack_unit_qty:200,price_per_unit:99.5,price_per_unit_unit:"1 kg",leaflet_valid_from:dates.from,leaflet_valid_to:dates.to,field_evidence:{product_name:{raw_text:"Jogurt",bbox:{x:8,y:68,width:46,height:14}},price_sale:{raw_text:"19,90",bbox:{x:83,y:33,width:39,height:26}}},extraction_payload:{}} as unknown as ExtractedCandidate;
for(const r of Object.keys(READER_PROFILES)){
 assert.equal(verifyPrintedOffer(c,words,r,dates,[c]).pass,true,r);
 assert.equal(verifyPrintedOffer({...c,product_name:"Jablka"},words,r,dates,[c]).pass,false,r+" name");
 assert.equal(verifyPrintedOffer({...c,price_sale:29.9},words,r,dates,[c]).pass,false,r+" price");
 assert.equal(verifyPrintedOffer({...c,pack_unit_qty:300},words,r,dates,[c]).pass,false,r+" pack");
 assert.equal(verifyPrintedOffer({...c,price_per_unit:80},words,r,dates,[c]).pass,false,r+" unit");
 assert.equal(verifyPrintedOffer(c,[...words,word("při koupi",15,30,45,10)],r,dates,[c]).pass,false,r+" promo");
 assert.equal(verifyPrintedOffer(c,words,r,dates,[c,{...c,candidate_key:"b"}]).pass,false,r+" duplicate");
 assert.equal(verifyPrintedOffer({...c,loyalty_required:true},words,r,dates,[c]).pass,false,r+" loyalty");
}
assert.equal(verifyPrintedOffer(c,words,"globus",dates,[c]).pass,false);
assert.equal(verifyPrintedOffer(c,[...words,word("Clubcard",15,30,45,10)],"tesco",dates,[c]).pass,false);
assert.equal(verifyPrintedOffer(c,[...words,word("Lidl Plus",15,30,45,10)],"lidl",dates,[c]).pass,false);
assert.equal(verifyPrintedOffer(c,words,"lidl",{...dates,to:null},[c]).pass,false);
console.log("Printed source verification: 8 retailer profiles, 60 checks passed");

import {parsePrintedUnit,normalizePrintedPack} from "../lib/leaflet-review/printed-units.ts";
assert.deepEqual(parsePrintedUnit("(=100 g 147,79)","kaufland"),{unit:"100 g",value:147.79,raw:"(=100 g 147,79)"});
assert.equal(parsePrintedUnit("(=100 g 147,79)","tesco"),null);
assert.equal(parsePrintedUnit("• 1 l = 438 Kč","albert")?.value,438);
assert.equal(parsePrintedUnit("(*=100 g X: 9,96/","kaufland"),null);
assert.equal(normalizePrintedPack("• 250 g balení"),"250 g");
assert.equal(verifyPrintedOffer({...c,product_name:"BILLA Premium"},words,"billa",dates,[c]).pass,false);

for(const name of ["Šunka","Čaj","Šampon","Čisticí prostředek","Zubní pasta","Deodorant","Prací gel"]){
 const fixture={...c,product_name:name,field_evidence:{...c.field_evidence,product_name:{raw_text:name,bbox:{x:8,y:68,width:46,height:14}}}};
 const labelWords=words.map(w=>w.text==="Jogurt"?{...w,text:name}:w);
 assert.equal(verifyPrintedOffer(fixture,labelWords,"teta",dates,[fixture]).pass,true,name);
}
