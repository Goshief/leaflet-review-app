import assert from "node:assert/strict";
import {verifyExistingCandidate,rasterWordsToPdf} from "../lib/leaflet-review/independent-verification.ts";
import {READER_PROFILES} from "../lib/leaflet-review/reader-verification.ts";
import type {ExtractedCandidate} from "../lib/leaflet-review/extractor.ts";
const word=(text:string,x:number,y:number,w:number,h:number)=>({text,x,y,w,h});
const words=[word("Jogurt",10,70,42,10),word("200 g",10,52,32,10),word("19,90",85,35,35,22),word("1 kg = 99,50",10,15,64,8)];
const dates={valid_from:"2026-12-21",valid_to:"2026-12-27"};
const c={candidate_key:"a",source_bbox:{x:7,y:12,width:116,height:71},product_name:"Jogurt",price_sale:19.90,pack_text:"200 g",pack_qty:1,pack_unit:"g",pack_unit_qty:200,price_per_unit:99.5,price_per_unit_unit:"1 kg",leaflet_valid_from:dates.valid_from,leaflet_valid_to:dates.valid_to,field_evidence:{product_name:{raw_text:"Jogurt",bbox:{x:8,y:68,width:46,height:14}},price_sale:{raw_text:"19,90",bbox:{x:83,y:33,width:39,height:26}}},extraction_payload:{}} as unknown as ExtractedCandidate;
const row={...c,id:"old",status:"quarantine",reviewed_at:null,approved_offer_id:null};
for(const retailer_id of Object.keys(READER_PROFILES)){
 const doc={...dates,retailer_id};const verify=(old:any=row,image=words,peers:any[]=[row],native=[c])=>verifyExistingCandidate(old,native,words,image,peers,doc,"2026-12-22");
 assert.equal(verify().pass,true,retailer_id);
 assert.equal(verify({...row,product_name:null}).pass,true,retailer_id+" repair missing name");
 assert.equal(verify({...row,price_sale:29.9}).pass,true,retailer_id+" exact-anchor price repair");
 assert.equal(verify(row,words.map(w=>w.text==="19,90"?{...w,text:"29,90"}:w)).pass,false,retailer_id+" independent price");
 assert.equal(verify(row,words.map(w=>w.text==="Jogurt"?{...w,text:"Jablka"}:w)).pass,false,retailer_id+" independent name");
 assert.equal(verify(row,words.filter(w=>w.text!=="200 g")).pass,false,retailer_id+" pack absent");
 assert.equal(verify(row,words.filter(w=>w.text!=="1 kg = 99,50")).pass,false,retailer_id+" unit absent");
 assert.equal(verify({...row,status:"approved"}).pass,false);
 assert.equal(verify({...row,field_evidence:{...row.field_evidence,manual_edit:{fields:["product_name"]}}}).pass,false);
 assert.equal(verify({...row,product_name:"Jablka"}).pass,false);
 assert.equal(verify({...row,item_valid_to:"2026-12-22"}).pass,false);
 assert.equal(verify(row,words,[row,{...row,id:"duplicate"}]).pass,false);
 assert.equal(verify(row,words,[row],[c,{...c,candidate_key:"other"}]).pass,false);
}
assert.equal(verifyExistingCandidate(row,[c],words,words,[row],{...dates,retailer_id:"globus"},"2026-12-22").pass,false);
assert.deepEqual(rasterWordsToPdf([word("test",20,40,30,10)],200,200,[0,0,100,100]),[word("test",10,75,15,5)]);
console.log("Independent verification: 8 PDF chains, 106 checks passed; Globus remains regional.");
