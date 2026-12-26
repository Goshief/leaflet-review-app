import {canAppendEvidence,pageNeedsEvidence} from "./recovery-evidence";
import {isNonProductName} from "./approval-policy";
import {applyCandidateQuality} from "./quality-resolver";
import {joinPriceParts} from "./price-parts";
import { lidlLayout, reviewLidlPage } from "./lidl-layout";
import { preparePrintedLidl } from "./printed-lidl";
import { createHash } from "node:crypto";
import type { OcrWord } from "@/lib/ocr/types";
import { textItemsToOcrWords } from "@/lib/pdf/text-words";
import { extractLeafletCandidates } from "./extractor";
import { applyBrandAliases, loadBrandAliases } from "./brand-resolver";
import { applyVariantEvidence } from "./variant-resolver";
import { applyPromoEvidence } from "./promo-resolver";
import { sendLeafletNotification } from "./notify";
import { preserveCatalogValidity } from "./processing-queue";

const EXTRACTOR_MODEL = "local-pdf-text-layout-v3";
function pad(n:number){return String(n).padStart(2,"0")}
function iso(y:number,m:number,d:number){return `${y}-${pad(m)}-${pad(d)}`}
function decoded(value:string|null|undefined){if(!value)return"";try{return decodeURIComponent(value.replace(/\+/g," "))}catch{return value}}
function parseValidity(text:string,path:string,sourceUrl:string|null):{from:string|null;to:string|null;source:string|null}{
  const all=`${decoded(sourceUrl)} ${decoded(path)} ${text}`;
  const six=all.match(/(\d{1,2})[.\-_ ]+(\d{1,2})[.\-_ ]+(\d{4})\s*[-–—_]\s*(\d{1,2})[.\-_ ]+(\d{1,2})[.\-_ ]+(\d{4})/);
  if(six)return{from:iso(Number(six[3]),Number(six[2]),Number(six[1])),to:iso(Number(six[6]),Number(six[5]),Number(six[4])),source:six[0]};
  const explicit=all.match(/(?:nabídka\s+platí[^\d]{0,50})?od(?:\s+[A-Za-zÁ-ž]+)?\s+(\d{1,2})\.\s*(\d{1,2})\.?\s+do(?:\s+[A-Za-zÁ-ž]+)?\s+(\d{1,2})\.\s*(\d{1,2})\.?\s*(\d{4})/i);
  if(explicit)return{from:iso(Number(explicit[5]),Number(explicit[2]),Number(explicit[1])),to:iso(Number(explicit[5]),Number(explicit[4]),Number(explicit[3])),source:explicit[0]};
  const simple=all.match(/(\d{1,2})\.\s*(\d{1,2})\.?\s*[-–—]\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*(\d{4})/);
  if(simple)return{from:iso(Number(simple[5]),Number(simple[2]),Number(simple[1])),to:iso(Number(simple[5]),Number(simple[4]),Number(simple[3])),source:simple[0]};
  return{from:null,to:null,source:null};
}
async function ensureImport(s:any,args:{bucket:string;path:string;retailer:string;sourceUrl:string|null}){const key=`leaflet-staging:${args.bucket}:${args.path}`;const{data:old,error:oe}=await s.from("imports").select("id").eq("import_batch_key",key).maybeSingle();if(oe)throw new Error(`imports lookup: ${oe.message}`);if(typeof old?.id==="string")return old.id;const{data,error}=await s.from("imports").insert({source_type:"leaflet",source_url:args.sourceUrl,note:`leaflet_staging | retailer:${args.retailer} | storage:${args.bucket}/${args.path}`,import_batch_key:key,import_contract_version:"leaflet-staging-v3",import_contract_snapshot:{retailer:args.retailer,bucket:args.bucket,path:args.path,model:EXTRACTOR_MODEL}}).select("id").single();if(error||typeof data?.id!=="string")throw new Error(error?.message||"Import nebyl vytvořen.");return data.id;}
async function pageWords(doc:any,pageNo:number):Promise<{words:OcrWord[];text:string}>{const page=await doc.getPage(pageNo);const content=await page.getTextContent();return textItemsToOcrWords(content.items);}
async function refreshCounts(s:any,leafletId:string,pageCount:number,processedPages:number,failed=false){const{data,error}=await s.from("leaflet_item_candidates").select("status").eq("leaflet_id",leafletId);if(error)throw new Error(error.message);const rows=data??[];const count=(x:string)=>rows.filter((r:any)=>r.status===x).length;const unreviewed=count("unreviewed")+count("needs_reread"),approved=count("approved"),rejected=count("rejected"),quarantine=count("quarantine");const status=failed?"failed":processedPages<pageCount?"processing":unreviewed+quarantine>0?"ready_for_review":"completed";const patch={page_count:pageCount,processed_pages:processedPages,candidate_count:rows.length,unreviewed_count:unreviewed,approved_count:approved,rejected_count:rejected,quarantine_count:quarantine,processing_status:status,processing_completed_at:processedPages>=pageCount?new Date().toISOString():null,processing_error:failed?undefined:null,updated_at:new Date().toISOString()};const clean=Object.fromEntries(Object.entries(patch).filter(([,v])=>v!==undefined));const{error:u}=await s.from("leaflet_documents").update(clean).eq("id",leafletId);if(u)throw new Error(u.message);return{candidate_count:rows.length,unreviewed_count:unreviewed,approved_count:approved,rejected_count:rejected,quarantine_count:quarantine,processing_status:status};}
async function queueNotification(s:any,leaflet:any,counts:any){const subject=`${String(leaflet.retailer_id).toUpperCase()} – nový leták ke kontrole`;const waiting=counts.unreviewed_count+counts.quarantine_count;const body=`Na ${String(leaflet.retailer_id).toUpperCase()} je nový leták. Zpracováno ${leaflet.page_count} stran, nalezeno ${counts.candidate_count} položek, ${waiting} čeká na kontrolu.`;await s.from("leaflet_notification_outbox").upsert({leaflet_id:leaflet.id,subject,body_text:body,status:"pending"},{onConflict:"leaflet_id,channel"});await s.from("leaflet_documents").update({notification_status:"queued"}).eq("id",leaflet.id);return sendLeafletNotification(s,leaflet.id);}
function isManualRow(row:any){return Boolean(row?.field_evidence&&typeof row.field_evidence==="object"&&(row.field_evidence as any).manual_edit);}
function boxCenter(box:any){if(!box||!Number.isFinite(Number(box.x))||!Number.isFinite(Number(box.y))||!Number.isFinite(Number(box.width))||!Number.isFinite(Number(box.height)))return null;return{x:Number(box.x)+Number(box.width)/2,y:Number(box.y)+Number(box.height)/2};}
function rowPrice(row:any){const v=row?.price_sale??row?.price_loyalty;return v==null?null:Number(v);}
function sameCandidate(existing:any,candidate:any){if(existing?.candidate_key===candidate?.candidate_key)return true;const ep=rowPrice(existing),cp=rowPrice(candidate);if(ep==null||cp==null||Math.abs(ep-cp)>.011)return false;const ec=boxCenter(existing?.source_bbox),cc=boxCenter(candidate?.source_bbox);if(!ec||!cc)return false;return Math.hypot(ec.x-cc.x,ec.y-cc.y)<=36;}
async function clearPageForReread(s:any,leafletId:string,pageNo:number){const{data,error:lookupError}=await s.from("leaflet_item_candidates").select("id,status,field_evidence").eq("leaflet_id",leafletId).eq("page_no",pageNo);if(lookupError)throw new Error(`reread lookup: ${lookupError.message}`);const removable=(data??[]).filter((r:any)=>!["approved","rejected"].includes(r.status)&&!isManualRow(r)).map((r:any)=>r.id);if(removable.length){const{error}=await s.from("leaflet_item_candidates").delete().in("id",removable);if(error)throw new Error(`reread cleanup: ${error.message}`);}}
async function loadPdfDocument(bytes:Uint8Array){const worker=await import("pdfjs-dist/legacy/build/pdf.worker.mjs");(globalThis as typeof globalThis & {pdfjsWorker?:unknown}).pdfjsWorker={WorkerMessageHandler:worker.WorkerMessageHandler};const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");const task=pdfjs.getDocument({data:bytes.slice()});return task.promise;}
async function ensurePageRows(s:any,leafletId:string,pageCount:number,sourceUrl:string|null){const{data,error}=await s.from("leaflet_page_processing").select("page_no,status").eq("leaflet_id",leafletId);if(error)throw new Error(`page state lookup: ${error.message}`);const have=new Set((data??[]).map((x:any)=>Number(x.page_no)));const missing=Array.from({length:pageCount},(_,i)=>i+1).filter(n=>!have.has(n)).map(page_no=>({leaflet_id:leafletId,page_no,status:"pending",source_kind:"pdf_text",source_url:sourceUrl}));if(missing.length){const{error:ie}=await s.from("leaflet_page_processing").insert(missing);if(ie)throw new Error(`page state insert: ${ie.message}`);}}
async function getPageStates(s:any,leafletId:string){const{data,error}=await s.from("leaflet_page_processing").select("page_no,status,attempt_count").eq("leaflet_id",leafletId).order("page_no");if(error)throw new Error(`page state: ${error.message}`);return data??[];}
async function completedPageCount(s:any,leafletId:string){const{count,error}=await s.from("leaflet_page_processing").select("page_no",{count:"exact",head:true}).eq("leaflet_id",leafletId).eq("status","completed");if(error)throw new Error(`completed pages: ${error.message}`);return Number(count||0);}
async function markPageStart(s:any,leafletId:string,pageNo:number,attempt:number){const now=new Date().toISOString();const{error}=await s.from("leaflet_page_processing").update({status:"processing",attempt_count:attempt+1,processing_error:null,started_at:now,completed_at:null,updated_at:now}).eq("leaflet_id",leafletId).eq("page_no",pageNo);if(error)throw new Error(`page start: ${error.message}`);}
async function markPageDone(s:any,leafletId:string,pageNo:number,text:string){const now=new Date().toISOString();const{error}=await s.from("leaflet_page_processing").update({status:"completed",source_text_hash:createHash("sha256").update(text).digest("hex"),text_length:text.length,processing_error:null,completed_at:now,updated_at:now}).eq("leaflet_id",leafletId).eq("page_no",pageNo);if(error)throw new Error(`page done: ${error.message}`);}
async function markPageFailed(s:any,leafletId:string,pageNo:number,error:unknown){const message=error instanceof Error?error.message:String(error);const now=new Date().toISOString();await s.from("leaflet_page_processing").update({status:"failed",processing_error:message.slice(0,2000),updated_at:now}).eq("leaflet_id",leafletId).eq("page_no",pageNo);const done=await completedPageCount(s,leafletId);await s.from("leaflet_documents").update({processing_status:"failed",processed_pages:done,processing_error:`Strana ${pageNo}: ${message}`.slice(0,2000),updated_at:now}).eq("id",leafletId);}

export async function processLeafletPdf(args:{supabase:any;bucket:string;path:string;retailer:string;sourceUrl:string|null;catalogLidl?:boolean;fillEmptyPages?:boolean;appendOnly?:boolean;allowOccupied?:boolean;expectedPageCount?:number|null;expectedLeafletId?:string;freeOcrRecovery?:boolean;bytes?:Uint8Array;page?:number|null;force?:boolean;failPageForTest?:number|null}){
 const s=args.supabase;let bytes=args.bytes;if(!bytes){const{data,error}=await s.storage.from(args.bucket).download(args.path);if(error||!data)throw new Error(error?.message||"PDF nebylo nalezeno.");bytes=new Uint8Array(await data.arrayBuffer());}
 const doc=args.freeOcrRecovery ? await (await import("@/lib/pdf/render-pages-node")).loadPdfDocument(bytes) : await loadPdfDocument(bytes);
 try{
  if(args.expectedPageCount!=null && doc.numPages!==args.expectedPageCount)throw new Error("edition_page_count_changed");
  if(args.freeOcrRecovery){
    if(!args.catalogLidl||!args.expectedLeafletId||!args.page||args.force||args.appendOnly||args.fillEmptyPages)throw new Error("Invalid OCR retry options");
    const {data:prior,error}=await s.from("leaflet_page_processing").select("page_no,source_text_hash").eq("leaflet_id",args.expectedLeafletId).eq("status","completed");
    if(error||!prior?.length)throw new Error("edition_identity_changed");
    for(const state of prior){
      if(!state.source_text_hash||state.page_no>doc.numPages||createHash("sha256").update((await pageWords(doc,state.page_no)).text).digest("hex")!==state.source_text_hash)
        throw new Error("edition_identity_changed");
    }
  }
  const brandAliases=await loadBrandAliases(s);const importId=await ensureImport(s,{bucket:args.bucket,path:args.path,retailer:args.retailer,sourceUrl:args.sourceUrl});let firstText="";for(let p=1;p<=Math.min(2,doc.numPages);p++)firstText+=(await pageWords(doc,p)).text+" ";const extractedValidity=parseValidity(firstText,args.path,args.sourceUrl);const{data:storedDocument,error:storedDocumentError}=await s.from("leaflet_documents").select("id,valid_from,valid_to,internal_leaflet_key,filename").eq("storage_bucket",args.bucket).eq("storage_path",args.path).maybeSingle();if(storedDocumentError)throw new Error("existing leaflet validity: "+storedDocumentError.message);if(args.expectedLeafletId && storedDocument?.id!==args.expectedLeafletId)throw new Error("edition_identity_changed");const validity=preserveCatalogValidity(args.catalogLidl?{from:null,to:null,source:null}:extractedValidity,{from:storedDocument?.valid_from??null,to:storedDocument?.valid_to??null});const filename=(args.catalogLidl && storedDocument?.filename)||args.path.split("/").pop()||args.path;const internalKey=(args.catalogLidl && storedDocument?.internal_leaflet_key)||`${args.retailer}:${createHash("sha1").update(`${args.bucket}/${args.path}`).digest("hex")}`;
  const base={retailer_id:args.retailer,storage_bucket:args.bucket,storage_path:args.path,filename,source_url:args.sourceUrl,source_leaflet_number:null,internal_leaflet_key:internalKey,valid_from:validity.from,valid_to:validity.to,page_count:doc.numPages,processing_status:"processing",import_id:importId,processing_error:null,updated_at:new Date().toISOString()};const{data:leaflet,error:le}=await s.from("leaflet_documents").upsert(base,{onConflict:"storage_bucket,storage_path"}).select("*").single();if(le||!leaflet)throw new Error(le?.message||"Leaflet document nebyl uložen.");
  await ensurePageRows(s,leaflet.id,doc.numPages,args.sourceUrl);const states=await getPageStates(s,leaflet.id);const stateByPage=new Map(states.map((x:any)=>[Number(x.page_no),x]));let pages:number[];
  if(args.appendOnly){if(args.force||args.page||!args.catalogLidl||!args.expectedLeafletId)throw new Error("Invalid append-only recovery options");pages=Array.from({length:doc.numPages},(_,i)=>i+1);}else if(args.fillEmptyPages){
    if(args.force||args.page||!args.catalogLidl)throw new Error("Invalid recovery options");
    const {data:occupied,error}=await s.from("leaflet_item_candidates").select("page_no").eq("leaflet_id",leaflet.id).limit(1000);
    if(error || (occupied?.length??0)>=1000)throw new Error("Cannot verify page coverage");
    const done=new Set((occupied??[]).map((r:any)=>Number(r.page_no)));
    pages=states.map((x:any)=>Number(x.page_no)).filter((n:number)=>!done.has(n));
  }else if(args.page){pages=[args.page];}else if(args.force){pages=Array.from({length:doc.numPages},(_,i)=>i+1);}else{pages=states.filter((x:any)=>x.status!=="completed").map((x:any)=>Number(x.page_no));}
  const printedEdition=args.catalogLidl&&args.retailer==="lidl"&&args.bytes&&args.expectedLeafletId===leaflet.id&&args.expectedPageCount===doc.numPages&&!args.force&&!args.freeOcrRecovery&&!args.appendOnly&&!args.fillEmptyPages?{id:leaflet.id,sourceUrl:args.sourceUrl,sha256:createHash("sha256").update(bytes).digest("hex"),pageCount:doc.numPages,expectedPageCount:args.expectedPageCount,from:validity.from,to:validity.to}:null;
  let emptyKauflandPages:number[]=[];
  for(const pageNo of pages){if(pageNo<1||pageNo>doc.numPages)throw new Error(`Stránka musí být 1 až ${doc.numPages}.`);const state=stateByPage.get(pageNo) as any;await markPageStart(s,leaflet.id,pageNo,Number(state?.attempt_count||0));try{if(args.failPageForTest===pageNo)throw new Error("TEST_INJECTED_PAGE_FAILURE");const{data:existingBefore,error:existingError}=await s.from("leaflet_item_candidates").select("id,candidate_key,status,field_evidence,source_bbox,price_sale,price_loyalty,review_reason,reviewed_at").eq("leaflet_id",leaflet.id).eq("page_no",pageNo);if(existingError)throw new Error(`candidate lookup: ${existingError.message}`);const existing=existingBefore??[];if(args.freeOcrRecovery&&existing.length)throw new Error("Recovery page already has candidates");if(args.fillEmptyPages && existing.length)throw new Error("Page changed while recovering");const page=await pageWords(doc,pageNo);page.words=joinPriceParts(args.retailer,page.words);const layout=args.retailer.toLowerCase()==="lidl" ? lidlLayout(page.words,pageNo,validity) : null;
    const extracted=layout ?? extractLeafletCandidates(page.words,{pageNo,validFrom:validity.from,validTo:validity.to,retailer:args.retailer}).map(c=>applyPromoEvidence(applyVariantEvidence(applyBrandAliases(c,brandAliases)),page.words));
    if(args.retailer.toLowerCase()!=="lidl")for(let i=0;i<extracted.length;i++)extracted[i]=applyCandidateQuality(extracted[i]!);
    if(args.retailer.toLowerCase()==="lidl") reviewLidlPage(page.words,extracted,pageNo,validity,!layout);
    if(printedEdition&&layout&&!existing.length)for(const row of extracted)preparePrintedLidl(row,page.words,printedEdition);
    if(["tesco","teta","rossmann"].includes(args.retailer)){
      for(const row of extracted){
        const t=row.source_text??"";
        if(/clubcard|klub|kartou|aplikac|kupon|kupón|při koupi|za [2-9] ks|zdarma|\d\s*\+\s*\d|\d+\s*[–-]\s*\d+\s*(g|ml|ks)/i.test(t)
          || (args.retailer==="tesco"&&!/cena pro všechny/i.test(t))
          || (t.match(/\d+[.,]\d{2}/g)?.length??0)>2){
          row.status="quarantine";
          row.review_reason="Ověřit variantu a podmínky akce podle originálu.";
        }
      }
    }
    // Restore the existing free Tesseract path for a failed, empty PDF page.
    // OCR is evidence for review, not permission to publish a guessed price.
    if(args.freeOcrRecovery && !extracted.some(row=>row.product_name&&!isNonProductName(row.product_name)&&row.price_sale&&row.source_bbox)){
      extracted.length=0;
      const {readFreeOcrPage}=await import("./free-ocr-page");
      const words=await readFreeOcrPage(await doc.getPage(pageNo));
      const recovered=extractLeafletCandidates(joinPriceParts(args.retailer,words),{pageNo,validFrom:validity.from,validTo:validity.to,retailer:args.retailer});
      for(const candidate of recovered){
        const row=applyCandidateQuality(applyPromoEvidence(applyVariantEvidence(applyBrandAliases(candidate,brandAliases)),words));
        if(!row.product_name||isNonProductName(row.product_name)||!row.price_sale||!row.source_bbox)continue;
        row.field_evidence=Object.fromEntries(Object.entries(row.field_evidence).map(([key,value])=>[key,value&&typeof value==="object"?{...value,source:"ocr_tesseract"}:value]));
        row.extractor_version="tesseract-layout-recovery-v1";
        row.extraction_payload={...row.extraction_payload,source_kind:"ocr_tesseract"};
        row.status="quarantine";
        row.review_reason="OCR originální stránky: ověřit název, cenu, balení a podmínky.";
        extracted.push(row);
      }
      if(!extracted.length)throw new Error("OCR did not establish product blocks");
    }
    if(args.freeOcrRecovery)for(const row of extracted){row.status="quarantine";row.review_reason="Opakovaná extrakce originální stránky: ověřit cenu, název a podmínky.";}
    // One explicitly selected page per request. Never send a PDF during batch jobs.
    if (!args.catalogLidl && args.page === pageNo && process.env.LEAFLET_VISION_RECOVERY === "1") {
      const pdfPage = await doc.getPage(pageNo);
      if (pdfPage.rotate === 0) {
        const { segmentPdfPageVisually } = await import("./vision-segmentation");
        const { recoverBlocks } = await import("./vision-recovery");
        const vision = await segmentPdfPageVisually({bytes,filename,pageNo});
        const retained = existing.filter((r:any)=>!args.force || r.status==="approved" || r.status==="rejected" || isManualRow(r));
        const occupied = [...extracted,...retained].map(row=>row.source_bbox ?? null);
        const additions = recoverBlocks(vision,pdfPage.view,occupied,validity);
        if (args.force && !extracted.length && !additions.length && existing.length)
          throw new Error("Stránka bez výsledků. Původní záznamy zůstaly zachované.");
        extracted.push(...additions);
      }
    }
    if(pageNeedsEvidence(args.retailer,page.text,extracted.length+existing.length)){
      emptyKauflandPages.push(pageNo);
      await markPageFailed(s,leaflet.id,pageNo,new Error("Žádná cenová kotva; stránka vyžaduje kontrolu originálu."));
      continue;
    }
    if(args.force && args.retailer==="kaufland" && !extracted.length && existing.length)throw new Error("Stránka bez výsledků; stávající položky zachovány.");
    if(args.force)await clearPageForReread(s,leaflet.id,pageNo);
    const protectedRows=existing.filter((x:any)=>x.status==="approved"||isManualRow(x));const rejectedRows=existing.filter((x:any)=>x.status==="rejected");const now=new Date().toISOString();const rows:any[]=[];for(const c of extracted){if(args.appendOnly&&!canAppendEvidence(c,[...existing,...rows],!!args.allowOccupied))continue;if(args.appendOnly){c.status="quarantine";c.review_reason="Opakovaná extrakce: ověřit cenu, název a podmínky podle originálu.";}if(protectedRows.some((x:any)=>sameCandidate(x,c)))continue;const rejected=rejectedRows.find((x:any)=>sameCandidate(x,c));rows.push({leaflet_id:leaflet.id,...c,candidate_key:rejected?.candidate_key??c.candidate_key,status:rejected?"rejected":c.status,review_reason:rejected?.review_reason??c.review_reason,reviewed_at:rejected?.reviewed_at??null,currency:"CZK",updated_at:now});}if(rows.length){const{data:saved,error:se}=await s.from("leaflet_item_candidates").upsert(rows,{onConflict:"leaflet_id,candidate_key",ignoreDuplicates:!!args.fillEmptyPages||!!args.appendOnly||!!args.freeOcrRecovery}).select("id,candidate_key");if(se)throw new Error(`candidate batch: ${se.message}`);const byKey=new Map(rows.map((row:any)=>[row.candidate_key,row]));const audits=(saved??[]).map((entry:any)=>({candidate_id:entry.id,action:"extracted",next_payload:byKey.get(entry.candidate_key)??null,note:"Automatická evidence-first extrakce; batch refresh, nic není automaticky schváleno."}));if(audits.length){const{error:auditError}=await s.from("leaflet_item_review_audit").insert(audits);if(auditError)throw new Error(`candidate audit batch: ${auditError.message}`);}
      if(printedEdition)for(const entry of saved??[]){const row=byKey.get(entry.candidate_key);if(!row||row.status!=="unreviewed"||row.extraction_payload?.printed_verification?.pass!==true)continue;const params={p_candidate_id:entry.id,p_expected_updated_at:row.updated_at};const dry=await s.rpc("approve_printed_leaflet_candidate",{...params,p_dry_run:true});if(dry.error)throw new Error("printed approval preflight: "+dry.error.message);if(dry.data?.state!=="would_approve")continue;const result=await s.rpc("approve_printed_leaflet_candidate",{...params,p_dry_run:false});if(result.error)throw new Error("printed approval: "+result.error.message);}
    }await markPageDone(s,leaflet.id,pageNo,page.text);const done=await completedPageCount(s,leaflet.id);await s.from("leaflet_documents").update({processed_pages:done,processing_status:"processing",processing_error:null,updated_at:new Date().toISOString()}).eq("id",leaflet.id);}catch(error){await markPageFailed(s,leaflet.id,pageNo,error);throw error;}}
  const processedPages=await completedPageCount(s,leaflet.id);const counts=await refreshCounts(s,leaflet.id,doc.numPages,processedPages,emptyKauflandPages.length>0||!!args.freeOcrRecovery&&processedPages<doc.numPages);if(emptyKauflandPages.length){const{error}=await s.from("leaflet_documents").update({processing_error:"Strany bez doložených cenových kotev: "+emptyKauflandPages.join(", "),updated_at:new Date().toISOString()}).eq("id",leaflet.id);if(error)throw new Error(error.message);}const current={...leaflet,page_count:doc.numPages,processed_pages:processedPages,...counts,valid_from:validity.from,valid_to:validity.to};let notification:any=null;if(!args.catalogLidl&&!args.page&&!args.appendOnly&&processedPages>=doc.numPages)notification=await queueNotification(s,current,counts);const{data:candidates}=await s.from("leaflet_item_candidates").select("*").eq("leaflet_id",leaflet.id).order("page_no").limit(args.page?500:20);return{leaflet:current,candidates:candidates??[],validity,notification};
 }finally{await doc.destroy()}
}

