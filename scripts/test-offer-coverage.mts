import assert from "node:assert/strict";
import { measureOfferCoverage, validateCoverageManifest, type CoverageOffer } from "../lib/leaflet-review/offer-coverage.ts";
const offer=(i:number,patch:Partial<CoverageOffer>={}):CoverageOffer=>({
  retailer:"billa",edition:"test-edition",page:1,category:"dairy",name:"Mléko "+i,
  priceCents:1990,pack:"1 l",loyalty:false,validFrom:"2026-12-21",validTo:"2026-12-27",condition:null,...patch,
});
const expected=Array.from({length:10},(_,i)=>offer(i));
const observed=[...expected.slice(0,9),offer(0),offer(9,{loyalty:true})];
const measured=measureOfferCoverage(expected,observed);
assert.equal(measured.overall.recall,.9);
assert.equal(measured.overall.matched,9);
assert.equal(measured.overall.extra,2);
assert.equal(measured.overall.missing[0]?.name,"Mléko 9");
assert.equal(measured.overall.passes90,true);
assert.equal(measureOfferCoverage(expected,[...expected.slice(0,8),offer(8,{pack:"2 l"})]).overall.passes90,false);
const split=measureOfferCoverage([...expected,offer(10,{retailer:"lidl",category:"hygiene"})],expected);
assert.equal(split.byRetailer.lidl.passes90,false);
assert.equal(split.byCategory.hygiene.recall,0);
assert.equal(measureOfferCoverage([],[]).overall.passes90,false);
const page={retailer:"billa",edition:"test-edition",page:1,pageCount:2,expectedOffers:10,reviewed:true};
assert.throws(()=>validateCoverageManifest([page],expected,observed),/Incomplete edition/);
const blank={...page,page:2,expectedOffers:0};
validateCoverageManifest([page,blank],expected,observed);
assert.throws(()=>validateCoverageManifest([{...page,expectedOffers:9},blank],expected,observed),/manual page count/);
assert.throws(()=>validateCoverageManifest([page,{...blank,reviewed:false}],expected,observed),/unreviewed/);
assert.equal(Object.values(split.byEdition).find(row=>row.expected===1)?.recall,0);
console.log("PASS coverage: one-to-one matches, price/pack/loyalty, duplicates and per-category/retailer threshold");
