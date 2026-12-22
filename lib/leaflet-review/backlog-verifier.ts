import {createHash} from "node:crypto";
import {catalogBytes} from "./catalog-queue";
import {parseValidity} from "./processor";
import {extractLeafletCandidates} from "./extractor";
import {applyCandidateQuality} from "./quality-resolver";
import {applyPromoEvidence} from "./promo-resolver";
import {applyVariantEvidence} from "./variant-resolver";
import {applyBrandAliases,loadBrandAliases} from "./brand-resolver";
import {joinPriceParts} from "./price-parts";
import {lidlLayout,reviewLidlPage} from "./lidl-layout";
import {textItemsToOcrWords} from "../pdf/text-words";
import {readPdfPageImageWords} from "./pdf-image-ocr";
import {pendingUnedited,verifyExistingCandidate} from "./independent-verification";
import {todayPrague,type CatalogRetailer} from "../leaflet-monitor/public-catalog";
import {isRegionalCatalog} from "./approval-policy";
import {reconstructPrintedCards,pageWideCondition,sourceCardForAnchor} from "./source-card-reconstruction";

export type BacklogMode="dry-run"|"record"|"publish";
const version="dual-pdf-raster-v1";
const hash=(data:string|Uint8Array)=>createHash("sha256").update(data).digest("hex");
const fields=["source_bbox","source_text","product_name","brand","variant","pack_qty","pack_unit","pack_unit_qty","pack_text","price_sale","price_standard","price_loyalty","price_without_loyalty","price_per_unit","price_per_unit_unit","leaflet_valid_from","leaflet_valid_to","item_valid_from","item_valid_to","loyalty_required","promo_label","promo_condition","minimum_quantity","field_evidence","extractor_version","confidence"] as const;
type Row=Record<string,any>;
const waiting=["quarantine","unreviewed","needs_reread"];
const checkpoint=(c:Row)=>String(c.extraction_payload?.backlog_verification?.checked_at??"");
async function rowsForDoc(s:any,id:string){
 const rows:Row[]=[];
 for(let start=0;start<10000;start+=500){
  const q=await s.from("leaflet_item_candidates").select("*").eq("leaflet_id",id).order("id").range(start,start+499);
  if(q.error)throw Error("candidate_lookup_failed");
  rows.push(...(q.data??[]));if((q.data??[]).length<500)return rows;
 }
 throw Error("candidate_limit_exceeded");
}
export async function verifyNextBacklogPage(s:any,retailer:CatalogRetailer,mode:BacklogMode,requested?:{leafletId:string;pageNo:number},excluded=new Set<string>()){
 // Globus is region-scoped; the current public offer schema cannot publish these safely.
 if(retailer==="globus")return {retailer,mode,ok:true,reason:"regional_scope_requires_public_filter",checked:0,approved:0};
 const today=todayPrague();
 // Failed ingestion can still have completed, hash-verified pages. Never exclude those rows merely because a different page/cover failed.
 const q=await s.from("leaflet_documents").select("*").eq("retailer_id",retailer).lte("valid_from",today).gte("valid_to",today)
   .in("processing_status",["ready_for_review","partially_reviewed","completed","failed"]).order("id").limit(100);
 if(q.error)throw Error("document_lookup_failed");
 let selected:{doc:Row;rows:Row[];pageNo:number;priority:string}|null=null;
 for(const doc of q.data??[]){
  if(isRegionalCatalog(doc)||!doc.source_url||!doc.import_id||requested&&doc.id!==requested.leafletId)continue;
  const rows=await rowsForDoc(s,doc.id);
  for(const row of rows.filter(pendingUnedited)){
   const pageNo=Number(row.page_no);
   if(excluded.has(doc.id+":"+pageNo)||!Number.isInteger(pageNo)||pageNo<1||pageNo>doc.page_count||requested&&pageNo!==requested.pageNo)continue;
   const last=checkpoint(row);
   const p=row.extraction_payload?.backlog_verification;
   const promote=mode==="publish"&&p?.pass===true&&!p?.publication_blocked;
   if(!requested&&!promote&&p?.version===version&&last&&Date.now()-Date.parse(last)<24*60*60*1000)continue;
   const priority=promote?"":last;
   if(!selected||priority<selected.priority)selected={doc,rows,pageNo,priority};
  }
 }
 if(!selected)return {retailer,mode,ok:true,reason:"no_due_page",checked:0,approved:0};
 const {doc,pageNo,rows}=selected;
 // Use the canonical retailer allowlist and bounded original PDF downloader.
 try{
 const bytes=await catalogBytes(retailer,String(doc.source_url));
 const pdfSha=hash(bytes);
 const worker=await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
 (globalThis as typeof globalThis & {pdfjsWorker?:unknown}).pdfjsWorker={WorkerMessageHandler:worker.WorkerMessageHandler};
 const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
 const pdf=await pdfjs.getDocument({data:bytes.slice(),isEvalSupported:false}).promise;
 try{
  if(pdf.numPages!==doc.page_count)throw Error("edition_page_count_changed");
  let header="";
  for(let n=1;n<=Math.min(2,pdf.numPages);n++){const p=await pdf.getPage(n);header+=textItemsToOcrWords((await p.getTextContent()).items).text+" ";}
  const validity=parseValidity(header,"",null);
  const editionVerified=validity.from===doc.valid_from&&validity.to===doc.valid_to;
  const page=await pdf.getPage(pageNo);
  if(page.rotate!==0)throw Error("unsupported_rotated_page");
  const source=textItemsToOcrWords((await page.getTextContent()).items);
  const sourceTextHash=hash(source.text);
  const pageState=await s.from("leaflet_page_processing").select("source_text_hash,status").eq("leaflet_id",doc.id).eq("page_no",pageNo).maybeSingle();
  if(pageState.error||pageState.data?.status!=="completed"||pageState.data?.source_text_hash!==sourceTextHash)throw Error("source_page_hash_changed_or_missing");
  const words=joinPriceParts(retailer,source.words);
  const dates={from:doc.valid_from,to:doc.valid_to};
  const aliases=await loadBrandAliases(s);
  const layout=retailer==="lidl"?lidlLayout(words,pageNo,dates):null;
  const native=layout??extractLeafletCandidates(words,{pageNo,validFrom:doc.valid_from,validTo:doc.valid_to,retailer}).map(c=>applyCandidateQuality(applyPromoEvidence(applyVariantEvidence(applyBrandAliases(c,aliases)),words)));
  if(retailer==="lidl")reviewLidlPage(words,native,pageNo,dates,!layout);
  // OCR sees rendered pixels, never the PDF text layer. No synthetic price joining.
  const raster=await readPdfPageImageWords(bytes,pdf.numPages,pageNo,page.view,false);
  if(!raster.length)throw Error("empty_raster_ocr");
  const peers=rows.filter(c=>Number(c.page_no)===pageNo);
  const proposedCards=reconstructPrintedCards(words,retailer);
  const broadCondition=pageWideCondition(words)||pageWideCondition(raster);
  const results:Row[]=[];
  for(const old of peers.filter(pendingUnedited)){
   const result=verifyExistingCandidate(old,native,words,raster,peers,doc,today);
   const checkedAt=new Date().toISOString();
   const pass=result.pass&&editionVerified&&!broadCondition;
   const reason=!editionVerified?"edition_validity_not_printed":broadCondition?"page_wide_promotion_requires_review":result.pass?"verified":result.reason;
   const card=sourceCardForAnchor(proposedCards,old.field_evidence?.price_sale?.bbox);
   // A source reconstruction is a correction proposal, NOT independent proof.
   // Preserve the existing candidate and its public status unless the strict gate passes.
   const proposal=card?{...card,verification:"pdf_text_only",blocked_by_page_promotion:broadCondition}:null;
   const check={version,pass,reason,checked_at:checkedAt,page_sha256:sourceTextHash,source_sha256:pdfSha,source_card_proposal:proposal};
   if(mode==="dry-run"){results.push({id:old.id,pass,reason,proposal});continue;}
   // Do not touch the live candidate if another processor/operator changed it.
   let patch:Row={extraction_payload:{...old.extraction_payload,backlog_verification:check},updated_at:checkedAt};
   if(pass&&result.pass){
    const c=result.candidate;
    patch={...patch,...Object.fromEntries(fields.map(key=>[key,c[key]])),price_per_unit_unit:String(c.price_per_unit_unit).replace(/\s/g,""),
      extraction_payload:{...c.extraction_payload,backlog_verification:check,printed_verification:{...result.proof,edition_verified:true,document_id:doc.id,source_url:doc.source_url,source_sha256:pdfSha,source_text_hash:sourceTextHash}},
      status:"unreviewed",review_reason:"Ověřeno textem PDF a nezávislým OCR obrázku; cena, název, balení a jednotkový přepočet souhlasí.",
      revision:Number(old.revision??1)+1,reread_count:Number(old.reread_count??0)+1,last_reread_at:checkedAt};
   }
   const saved=await s.from("leaflet_item_candidates").update(patch).eq("id",old.id).eq("updated_at",old.updated_at)
      .in("status",waiting).is("reviewed_at",null).is("approved_offer_id",null).select("*").maybeSingle();
   if(saved.error)throw Error("verification_write_failed");
   if(!saved.data){results.push({id:old.id,pass:false,reason:"changed_concurrently"});continue;}
   if(pass){
    const audit=await s.from("leaflet_item_review_audit").insert({candidate_id:old.id,action:"reread",previous_payload:old,next_payload:saved.data,note:"Automatické dvojí ověření proti původnímu letáku."});
    if(audit.error)throw Error("verification_audit_failed");
   }
   let publication=null;
   if(pass&&mode==="publish"){
    // Existing service-role-only RPC locks the row, checks the exact revision and
    // writes offer, candidate and audit in one transaction. Dry-run first.
    const params={p_candidate_id:old.id,p_expected_updated_at:saved.data.updated_at};
    const preview=await s.rpc("approve_printed_leaflet_candidate",{...params,p_dry_run:true});
    if(preview.error)throw Error("publication_preflight_failed");
    if(preview.data?.state==="would_approve"){
     const publish=await s.rpc("approve_printed_leaflet_candidate",{...params,p_dry_run:false});
     if(publish.error)throw Error("publication_failed");
     publication=publish.data;
    }else publication=preview.data;
    if(publication?.state==="blocked"){
      await s.from("leaflet_item_candidates").update({extraction_payload:{...saved.data.extraction_payload,backlog_verification:{...check,publication_blocked:true}},updated_at:new Date().toISOString()}).eq("id",old.id).eq("updated_at",saved.data.updated_at);
    }
   }
   results.push({id:old.id,pass,reason,publication,proposal});
  }
  // Verified fixes may move quarantine to unreviewed without approval: keep existing
  // document counters aligned, but do not override concurrent extraction state.
  if(mode!=="dry-run"){
   const after=await rowsForDoc(s,doc.id);const cnt=(st:string)=>after.filter(r=>r.status===st).length;
   await s.from("leaflet_documents").update({candidate_count:after.length,unreviewed_count:cnt("unreviewed")+cnt("needs_reread"),quarantine_count:cnt("quarantine"),approved_count:cnt("approved"),rejected_count:cnt("rejected")}).eq("id",doc.id).eq("updated_at",doc.updated_at).in("processing_status",["ready_for_review","partially_reviewed","completed","failed"]);
  }
  return {retailer,mode,ok:true,document_id:doc.id,page:pageNo,edition_verified:editionVerified,checked:results.length,verified:results.filter(x=>x.pass).length,reconstruction_proposals:results.filter(x=>x.proposal).length,approved:results.filter(x=>x.publication?.state==="approved").length,results};
 }finally{await pdf.destroy();}
 }catch(error){
  console.warn("backlog page",retailer,doc.id,pageNo,error instanceof Error?error.message.slice(0,160):"failed");
  return {retailer,mode,ok:false,document_id:doc.id,page:pageNo,reason:"source_or_verification_failed",checked:0,approved:0};
 }
}
