import assert from "node:assert/strict";
import { textItemsToOcrWords, pdfTextLayerLooksUsable } from "../lib/pdf/text-words.ts";
import { extractLeafletCandidates } from "../lib/leaflet-review/extractor.ts";

const item = (str:string,x:number,y:number,width:number,height=10) =>
  ({str,transform:[1,0,0,height,x,y],width,height});
const cream = [item("Olma Smetana",40,150,80),item("200 g",40,134,40),item("33 %",40,120,32)];
const butter = [item("Čerstvé máslo",255,150,65),item("250 g",255,130,38),item("39,90",270,75,60,32)];
const major = item("19,",80,75,38,32);
const minor = item("90",120,85,22,20);
function offers(items:unknown[]) {
  const {words} = textItemsToOcrWords(items);
  return extractLeafletCandidates(words,{pageNo:1,validFrom:null,validTo:null})
    .map(c=>[c.product_name,c.price_sale,c.pack_text]).sort();
}
const expected = [["Olma Smetana",19.9,"200 g"],["Čerstvé máslo",39.9,"250 g"]];
assert.deepEqual(offers([...cream,item("19,90",80,75,62,32),...butter]),expected);
assert.deepEqual(offers([...cream,major,minor,...butter]),expected);
assert.deepEqual(offers([...cream,minor,item("19",80,75,38,32),...butter].map(i=>i===minor?{...i,str:",90"}:i)),expected);
for (const pair of [
  [major,{...minor,str:"90 %"}], [major,item("90",180,85,22,20)],
  [major,item("90",120,10,22,20)], [{...major,str:"19"},minor],
  [major,minor,{...minor,str:"50"}], [major,minor,{...major,str:"29,"}],
]) assert.deepEqual(offers([...cream,...pair]),[]);
const page = textItemsToOcrWords([...cream,major,minor,...butter.slice(0,2),item("a",0,0,5),item("b",5,0,5)]);
assert.ok(pdfTextLayerLooksUsable(page.words));
assert.ok(page.text.includes("19, 90"));

import { recoverBlocks } from "../lib/leaflet-review/vision-recovery.ts";
const block = {block_id:"b",bbox:{x:100,y:100,width:200,height:300},
  product_name:"Olma",brand:null,price_sale:19.9,price_standard:null,price_loyalty:null,
  price_without_loyalty:null,pack_text:"200 g",evidence_text:"Olma 200 g 19,90",confidence:0.9};
const vision = {page_no:1,coordinate_system:"normalized_0_1000_top_left" as const,
  model:"fixture",blocks:[block,block,{...block,confidence:0.2,bbox:{...block.bbox,x:500}}]};
const validity={from:null,to:null};
const recovered=recoverBlocks(vision,[10,20,510,1020],[],validity);
assert.equal(recovered.length,1);
assert.deepEqual(recovered[0]?.source_bbox,{x:60,y:620,width:100,height:300});
assert.equal(recovered[0]?.status,"quarantine");
assert.equal(recoverBlocks(vision,[10,20,510,1020],[recovered[0]!.source_bbox],validity).length,0);
