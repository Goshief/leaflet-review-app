import assert from "node:assert/strict";
import {canAppendEvidence,pageNeedsEvidence} from "../lib/leaflet-review/recovery-evidence.ts";
const row=(key:string,x:number,price=19.9)=>({candidate_key:key,price_sale:price,field_evidence:{price_sale:{bbox:{x,y:20,width:30,height:18}}}});
assert.equal(canAppendEvidence(row("new",80),[],false),true);
assert.equal(canAppendEvidence(row("new",80),[row("old",0)],false),false);
assert.equal(canAppendEvidence(row("new",80),[row("old",0)],true),true);
assert.equal(canAppendEvidence(row("new",2,29.9),[row("old",0)],true),false);
assert.equal(canAppendEvidence(row("old",80),[row("old",0)],true),false);
assert.equal(canAppendEvidence(row("new",80),[{candidate_key:"old"}],true),false);
assert.equal(pageNeedsEvidence("kaufland","Jablka 19,90",0),true);
assert.equal(pageNeedsEvidence("albert","",0),true);
assert.equal(pageNeedsEvidence("billa","Otevírací doba",0),false);
assert.equal(pageNeedsEvidence("lidl","Jablka 19,90",0),true);
assert.equal(pageNeedsEvidence("tesco","Jablka 19,90",1),false);
assert.equal(pageNeedsEvidence("lidl","",0),true);
assert.equal(pageNeedsEvidence("rossmann","Mýdlo 39,-",0),true);
console.log("Append-only recovery safety checks passed");

