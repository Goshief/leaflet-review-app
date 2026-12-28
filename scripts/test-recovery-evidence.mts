import assert from "node:assert/strict";
import {canAppendEvidence,pageNeedsEvidence,safeIncompletePages} from "../lib/leaflet-review/recovery-evidence.ts";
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
assert.equal(pageNeedsEvidence("lidl","Jablka 19,90",0),false);
assert.equal(pageNeedsEvidence("tesco","Jablka 19,90",1),false);
console.log("Append-only recovery safety checks passed");

const generic="Vína z celého světa pro sváteční chvíle U NÁS V NABÍDCE ZA CENU JIŽ OD 59,90 Kč";
assert.equal(pageNeedsEvidence("penny",generic,0),false);
assert.equal(pageNeedsEvidence("penny",generic+" Jablka 19,90",0),true);
assert.equal(pageNeedsEvidence("penny","Jablka od 59,90 Kč",0),true);
assert.equal(pageNeedsEvidence("albert",generic,0),true);
const pageStates=[{page_no:1,status:"completed",source_text_hash:"a".repeat(64)},{page_no:2,status:"failed",source_text_hash:null}];
assert.deepEqual(safeIncompletePages(pageStates,[1],2),[2]);
assert.throws(()=>safeIncompletePages(pageStates,[1,2],2),/Page changed/);
assert.throws(()=>safeIncompletePages(pageStates.slice(1),[],2),/edition_page_count_changed/);
assert.throws(()=>safeIncompletePages([{...pageStates[0],source_text_hash:null},pageStates[1]],[],2),/edition_identity_changed/);
console.log("Penny assortment-only and protected resume checks passed");

// Actual page 23 text runs from the official 27–31 December PDF, sha256 b87991e2…
const printedAdvert="Nízké ceny hezky česky DALŠÍ SUPER NABÍDKA 27. 12. – 31. 12. 2026 Objevte výběr kvalitních vín z Francie, Itálie, Španělska, Chile, Argentiny, Austrálie a dalších vinařských oblastí. Červená, bílá, růžová i šumivá vína pro každou příležitost. U NÁS V NABÍDCE ZA CENU již od 59,90 K č";
assert.equal(pageNeedsEvidence("penny",printedAdvert,0),false);
assert.equal(pageNeedsEvidence("penny",printedAdvert+" Jablka 19,90",0),true);
