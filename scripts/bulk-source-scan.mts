import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {getDocument} from "pdfjs-dist/legacy/build/pdf.mjs";
import {WorkerMessageHandler} from "pdfjs-dist/legacy/build/pdf.worker.mjs";
(globalThis as any).pdfjsWorker={WorkerMessageHandler};
import {textItemsToOcrWords} from "../lib/pdf/text-words.ts";
import {joinPriceParts} from "../lib/leaflet-review/price-parts.ts";
import {reconstructPrintedCards,pageWideCondition,sourceCardForAnchor} from "../lib/leaflet-review/source-card-reconstruction.ts";
const knownHashes=JSON.parse(readFileSync("bulk/page-hashes.json","utf8"));
const docs=JSON.parse(readFileSync("bulk/docs.json","utf8")),output=[],reports=[];
const hash=(v:string|Uint8Array)=>createHash("sha256").update(v).digest("hex");
for(const doc of docs){
 let pdf:any;const report:any={retailer:doc.retailer_id,id:doc.id,waiting:doc.waiting,checked:0,matched:0,cards:0,proposed:0,blocked:{},pageHashes:[]};reports.push(report);
 const note=(reason:string,n=1)=>report.blocked[reason]=(report.blocked[reason]??0)+n;
 try{
  if(doc.edition_verified!==true)throw new Error('Unverified edition manifest: source dates and scope must be confirmed');
  const rows=JSON.parse(readFileSync("bulk/"+doc.id+".json","utf8"));
  try{const missing=readFileSync("bulk/"+doc.id+"-missing.ndjson","utf8").trim().split("\n").filter(Boolean).map(l=>JSON.parse(l));for(const row of rows)Object.assign(row,missing.find(m=>m.id===row.id)??{});}catch{}
const bytes=new Uint8Array(readFileSync(doc.file));const sha=hash(bytes);
  pdf=await getDocument({data:bytes,isEvalSupported:false}).promise;report.actualPages=pdf.numPages;report.expectedPages=doc.page_count;
  // Inspect every page, even if a document was marked failed; completed page hash is authoritative for the local backlog.
  const sourcePages=[];
  for(let n=1;n<=pdf.numPages;n++){
   const page=await pdf.getPage(n);const source=textItemsToOcrWords((await page.getTextContent()).items);
   sourcePages.push({n,hash:hash(source.text),words:source.words,view:page.view,rotate:page.rotate,text:source.text});
  }
  const exactPrefix=sourcePages.length>=doc.page_count&&Array.from({length:doc.page_count},(_,j)=>j+1).every(n=>{
   const pageRows=rows.filter((r:any)=>r.page_no===n);const stored=knownHashes.find((r:any)=>r.id===doc.id&&r.page_no===n);return stored?stored.source_text_hash===sourcePages[n-1].hash:pageRows.length>0&&pageRows.every((r:any)=>r.source_text_hash===sourcePages[n-1].hash);
  });
  report.prefixProven=exactPrefix;
  for(const src of sourcePages){
   const peers=rows.filter((r:any)=>r.page_no===src.n);
   const waiting=peers.filter((r:any)=>["quarantine","unreviewed","needs_reread"].includes(r.status));if(!waiting.length)continue;
   report.checked+=waiting.length;
   if(src.rotate!==0||peers.some((r:any)=>r.source_text_hash!==src.hash||r.page_status!=="completed")){note("page_hash_or_state",waiting.length);continue}
   report.matched+=waiting.length;
   const words=joinPriceParts(doc.retailer_id,src.words);
   const cards=reconstructPrintedCards(words,doc.retailer_id);
   report.cards+=cards.length;
   const pagePromotion=pageWideCondition(words);
   function matchCard(r:any,cs:any[]){const exact=sourceCardForAnchor(cs,r.price_bbox);if(exact)return exact;if(r.price_bbox||!r.source_bbox||!r.source_text)return null;
    const b=r.source_bbox, norm=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
    const matches=cs.filter(c=>{const a=c.priceBox,n=c.nameBox;const inside=(q:any)=>q.x+q.width/2>=b.x-2&&q.x+q.width/2<=b.x+b.width+2&&q.y+q.height/2>=b.y-2&&q.y+q.height/2<=b.y+b.height+2;return Number(r.price_sale)===c.price&&inside(a)&&inside(n)&&norm(r.source_text).includes(norm(c.name));});return matches.length===1?matches[0]:null;}
   for(const r of waiting){
    const c=matchCard(r,cards);
    if(!c){note("no_unique_card");continue}
    const matches=peers.filter((p:any)=>matchCard(p,[c]));
    if(matches.length!==1){note("duplicate_anchor");continue}
    if(r.manual_edit||r.reviewed_at||r.approved_offer_id){note("protected");continue}
    if(r.item_valid_from||r.item_valid_to||r.promo_condition||r.promo_label||r.loyalty_required||r.price_loyalty!=null||r.price_without_loyalty!=null||r.minimum_quantity!=null){note("prior_condition");continue}
    if(pagePromotion){note("page_promotion");continue}
    if(r.price_sale==null||Number(r.price_sale)!==c.price){note("price_anchor_mismatch");continue}
    if(pdf.numPages!==doc.page_count&&!exactPrefix){note("edition_layout_changed");continue}
    if(!c.name.match(/[\p{L}]{3}/u)){note("name_invalid");continue}
    // Full block + margin is saved as text only for later checking conditions.
    const b=c.sourceBox;const nearby=words.filter(w=>w.x+w.w/2>=b.x-8&&w.x+w.w/2<=b.x+b.width+8&&w.y+w.h/2>=b.y-15&&w.y+w.h/2<=b.y+b.height+15);
    const risk=nearby.map(w=>w.text).join(" ");
    if(/clubcard|xtra|\bklub(?:em|ová|u)?\b|s\s+kartou|bez\s+karty|kup[oó]n|aplikac[ií]|při\s+koupi|max\.?\s*\d+|zdarma|nabídka\s+platí|(?:od|do)\s+\d{1,2}\.\s*\d{1,2}\./iu.test(risk)){note("nearby_condition");continue;}
    if(/nabídka\s+platí\s+(?:od|do)|od\s+\d{1,2}\.\s*\d{1,2}\.\s*do\s+\d{1,2}\.\s*\d{1,2}\./iu.test(src.text)&&doc.retailer_id!=="penny"){note("page_date_condition");continue;}

    output.push({doc,source_sha256:sha,source_text_hash:src.hash,source_view:src.view,page:src.n,source_page_count:pdf.numPages,old:r,card:c,nearbyText:risk});
    report.proposed++;
   }
  }
  report.pageHashes=sourcePages.map(s=>s.hash);
 }catch(e){report.error=String(e)}finally{await pdf?.destroy()}
 console.log(JSON.stringify({...report,pageHashes:undefined}));writeFileSync("bulk/proposals.json",JSON.stringify(output));writeFileSync("bulk/report.json",JSON.stringify(reports));
}
