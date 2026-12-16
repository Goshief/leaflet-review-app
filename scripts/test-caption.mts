import assert from "node:assert/strict";
import {reviewLidlPage} from "../lib/leaflet-review/lidl-layout.ts";
const word=(text:string,x:number,y:number,h=13,w=80)=>({text,x,y,h,w});
const p1=word("399.90",26,114,64,141),p2=word("399.90**",26,634,64,154);
const title=[word("SANITAS",215,211),word("Výhřevná",215,196),word("podložka do",215,181),word("postele 60 W",215,167)];
const second=[word("SANITAS",187,683),word("Nahřívací",187,668),word("podložka 100 W",187,653)];
const prices=[p1,p2,word("S Lidl Plus",29,192,8),word("549.90",167,178)];
const parse=(words:typeof prices)=>reviewLidlPage(words,[],47,{from:"2026-12-14",to:"2026-12-20"},true);
for(const words of [[...prices,...title,...second],[...second,...title,...prices].reverse()]){
  const result=parse(words);
  assert.equal(result.length,2);
  assert.ok(result.every(r=>r.status==="quarantine"&&r.price_sale===399.9));
  const offer=result.find(r=>r.product_name?.includes("60 W"))!;
  assert.equal(offer.price_without_loyalty,549.9);
  assert.equal(offer.loyalty_required,true);
  assert.equal(result.find(r=>r.product_name?.includes("100 W"))!.loyalty_required,null);
}
assert.ok(parse([...prices,...title]).every(r=>!r.product_name));
assert.ok(parse([...prices,...title,...title.map(w=>({...w,x:w.x+5}))]).every(r=>!r.product_name));
console.log("PASS caption geometry, reversed order, duplicate price, loyalty, ambiguous and missing titles");
