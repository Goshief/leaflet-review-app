import assert from "node:assert/strict";
import {parseGlobusBrno} from "../lib/leaflet-review/globus-official.ts";
const values:unknown[]=[];
function add(v:unknown):number{const i=values.length;values.push(null);values[i]=Array.isArray(v)?v.map(add):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,add(x)])):v;return i}
const base={name:"Máslo 250 g",vanr:"02344222001",ean:["8594005851610"],unitId:"g",unitAmount:250,sellUnitSizeText:"250g",calculatedPrice:{currentPrice:29.9,normalPrice:48.9},productInHouse:{houseNumber:4001,priceType:"VKA0",isActive:true,availability:"A",stockAmount:69,actualPrice:29.9,originalPrice:48.9,priceValidFrom:"2026-12-15T00:00:00.000+01:00",priceValidTo:"2026-12-26T23:59:59.000+01:00",baseComparisonPrice:119.6,baseComparisonSaleUnitSizeText:"1 kg",bonusProgramPrice:{actualPrice:26.9,priceValidFrom:"2026-12-16T00:00:00.000+01:00",priceValidTo:"2026-12-26T23:59:59.000+01:00"},customerClubDiscounts:[]}};
add(base);add({...base,vanr:"02344222002",productInHouse:{...base.productInHouse,houseNumber:4002}});add({...base,vanr:"02344222003",productInHouse:{...base.productInHouse,stockAmount:0}});add({...base,vanr:"02344222004",productInHouse:{...base.productInHouse,priceValidTo:"2026-12-20T23:59:59.000+01:00"}});
const result=parseGlobusBrno("<script type='application/json'>"+JSON.stringify(values)+"</script>Viděli jste 24 z 1198 produktů","2026-12-21");
assert.equal(result.seen,4);assert.equal(result.offers.length,1);assert.equal(result.unavailable,1);assert.equal(result.unsupported,2);assert.equal(result.total,1198);
assert.equal(result.offers[0].price,29.9);assert.equal(result.offers[0].loyalty,26.9);assert.equal(result.offers[0].from,"2026-12-15");assert.equal(result.offers[0].unitPrice,119.6);assert.equal(result.offers[0].ean[0],"8594005851610");
console.log("Globus regional official feed checks passed");
