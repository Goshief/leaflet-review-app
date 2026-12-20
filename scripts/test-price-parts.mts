import assert from "node:assert/strict";
import {joinPriceParts} from "../lib/leaflet-review/price-parts.ts";
const price={x:116,y:288,w:33,h:23,text:"129"};
const cents={x:148,y:296,w:13,h:11,text:"90"};
assert.equal(joinPriceParts("tesco",[price,cents])[0].text,"129,90");
assert.equal(joinPriceParts("teta",[{x:138,y:435,w:32,h:27,text:"399"},{x:171,y:444,w:12,h:15,text:"00"}])[0].text,"399,00");
assert.equal(joinPriceParts("rossmann",[{...price,text:"349.-"}])[0].text,"349,00");
for(const words of [[price,{...cents,y:288}],[price,cents,{...cents,x:150}],[price,{...cents,x:188}],[price,cents,{...cents,text:"%",x:161}]]){
  assert.deepEqual(joinPriceParts("tesco",words),words);
}
assert.deepEqual(joinPriceParts("lidl",[price,cents]),[price,cents]);
