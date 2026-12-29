import {createHash} from "node:crypto";
import {textItemsToOcrWords} from "../pdf/text-words";
import {findPennyProductBlocks,type PennyPrintedBlock} from "./penny-product-blocks";
import {findRetailerPrintedBlocks} from "./retailer-printed-blocks";
import {verifyPennyRasterPage} from "./printed-raster";
import {otherPrintedBlocks,mergeBlocks} from "./printed-block-import";
import {extractLeafletCandidates} from "./extractor";
import {sourceProductFrames,uniqueFrame,contains,type Frame} from "./product-frames";
const VERSION="printed-raster-v4-source-frames";
const eligible=new Set(["albert","billa","kaufland","penny","rossmann","tesco","teta"]);
const hash=(v:Uint8Array|string)=>createHash("sha256").update(v).digest("hex");
const sameAnchor=(row:any,b:PennyPrintedBlock,tolerance=.2)=>{const a=row.extraction_payload?.main_price;return !!a&&Math.abs(Number(a.x)-b.anchor.x)<tolerance&&Math.abs(Number(a.y)-b.anchor.y)<tolerance;};
const protectedRow=(r:any)=>r.status==="approved"||r.status==="rejected"||r.field_evidence?.manual_edit||r.approved_offer_id!=null;
const conditional=(r:any)=>r.loyalty_required===true||r.price_loyalty!=null||r.price_without_loyalty!=null||r.minimum_quantity!=null||r.promo_condition!=null||r.promo_label!=null||r.item_valid_from!=null||r.item_valid_to!=null;
const literal=(b:PennyPrintedBlock)=>[b.name,b.detail.replace(/\s*\|\s*/g," ")].filter(Boolean).join(" ");
const blockedLabel=/(?:různé|vybrané|další)\s*(?:\|\s*)?druhy|[*]|(?:max\.?|nákup\/den|klub|kartou|při koupi|zdarma|online|outlet)/iu;
const normalize=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim().split(/\s+/).sort().join(" ");
const ev=(raw_text:string,bbox:PennyPrintedBlock["box"])=>({source:"pdf_text",raw_text,bbox});
export function safePrintedBlock(b:PennyPrintedBlock,other:PennyPrintedBlock[]){
 return !b.warnings.length&&!blockedLabel.test(b.name+" "+b.detail)&&!other.some(x=>x!==b&&(Math.abs(x.anchor.x-b.anchor.x)>.2||Math.abs(x.anchor.y-b.anchor.y)>.2)&&x.anchor.x>=b.box.x&&x.anchor.x<=b.box.x+b.box.width&&x.anchor.y>=b.box.y&&x.anchor.y<=b.box.y+b.box.height);
}
export function candidatePatch(row:any,b:PennyPrintedBlock,doc:any,sourceSha:string,pageHash:string,ocr:unknown,priceMode:string,frame?:Frame){
 const name=literal(b);
 return {product_name:name,brand:row?.brand&&normalize(b.name).includes(normalize(row.brand))?row.brand:null,variant:b.detail||null,source_bbox:frame??b.box,source_text:[b.caption,b.packText,b.anchor.raw,b.unitBasis+" "+b.unitPrice].join(" | "),pack_qty:1,pack_unit:b.packUnit,pack_unit_qty:b.qty,pack_text:b.packText,price_sale:b.sale,price_standard:b.old,price_per_unit:b.unitPrice,price_per_unit_unit:b.unitBasis,field_evidence:{...(row?.field_evidence??{}),product_name:ev(b.name,b.nameBox),pack_text:ev(b.packText,b.packBox),price_sale:ev(b.anchor.raw,b.priceBox),price_per_unit:ev(b.unitBasis+" "+b.unitPrice,b.unitBox)},extraction_payload:{...(row?.extraction_payload??{}),main_price:b.anchor,previous_name_candidates:row?.extraction_payload?.name_candidates??[],previous_name_lines:row?.extraction_payload?.name_lines??[],name_candidates:[name],name_lines:[name],ambiguous_name:false,printed_verification:{version:"printed-offer-v1",profile:doc.retailer_id,pass:true,edition_verified:true,document_id:doc.id,source_url:doc.source_url,source_sha256:sourceSha,page_text_sha256:pageHash,reasons:[],method:"aligned original PDF captions + independent raster OCR of title, pack and sale digits + exact printed unit-price arithmetic",price_verification_mode:priceMode,ocr,visual_bbox_method:frame?"source_pdf_drawn_product_frame":"actual printed title, pack, unit and sale bounds; not inferred image bounds",product_frame:frame??null}},status:"unreviewed",review_reason:"Ověřeno podle původního PDF, vykresleného textu a jednotkové ceny.",updated_at:new Date().toISOString()};
}
export async function publishVerifiedBlock(s:any,doc:any,pageNo:number,rows:any[],b:PennyPrintedBlock,sourceSha:string,pageHash:string,ocr:unknown,priceMode:string,allRows=rows,frame?:Frame){
 const matching=rows.filter(r=>sameAnchor(r,b));
 if(matching.length>1)return "ambiguous";
 const old=matching[0];
 if(old&&(protectedRow(old)||conditional(old)||Number(old.price_sale)!==b.sale))return "protected";
 if(!old&&rows.some(r=>sameAnchor(r,b,12)))return "near_existing";
 const patch=candidatePatch(old,b,doc,sourceSha,pageHash,ocr,priceMode,frame);
 let saved:any;
 if(old){
  const res=await s.from("leaflet_item_candidates").update(patch).eq("id",old.id).eq("updated_at",old.updated_at).in("status",["unreviewed","quarantine"]).is("approved_offer_id",null).select("*").maybeSingle();
  if(res.error)throw Error("candidate update failed");saved=res.data;
 }else{
  const key=`p${pageNo}-printed-aligned-v1-${Math.round(b.anchor.x*10)}-${Math.round(b.anchor.y*10)}`;
  const res=await s.from("leaflet_item_candidates").upsert({...patch,leaflet_id:doc.id,candidate_key:key,page_no:pageNo,currency:"CZK",leaflet_valid_from:doc.valid_from,leaflet_valid_to:doc.valid_to,extractor_version:"printed-block-v1",confidence:.9},{onConflict:"leaflet_id,candidate_key",ignoreDuplicates:true}).select("*").maybeSingle();
  if(res.error)throw Error("candidate insert failed");saved=res.data;
 }
 if(!saved)return "changed";
 const audit=await s.from("leaflet_item_review_audit").insert({candidate_id:saved.id,action:old?"reread":"extracted",previous_payload:old??null,next_payload:saved,note:"Independent source raster and printed unit-price verification"});
 if(audit.error)throw Error("candidate audit failed");
 if(saved.status!=="unreviewed")return "quality_gate";
 // Same physical offer, repeated on a second page: keep the clickable position
 // and the canonical raw offer, never create a duplicate product offer.
 const same=allRows.find(r=>r.status==="approved"&&r.approved_offer_id!=null&&normalize(r.product_name??"")===normalize(saved.product_name??"")&&Number(r.price_sale)===b.sale&&Number(r.pack_unit_qty)===b.qty&&r.pack_unit===b.packUnit&&r.leaflet_valid_from===doc.valid_from&&r.leaflet_valid_to===doc.valid_to);
 if(same){
  const linked=await s.from("leaflet_item_candidates").update({status:"approved",approved_offer_id:same.approved_offer_id,reviewed_at:new Date().toISOString(),updated_at:new Date().toISOString(),review_reason:"Totožná ověřená nabídka v témže letáku, bez duplikace."}).eq("id",saved.id).eq("updated_at",saved.updated_at).eq("status","unreviewed").is("approved_offer_id",null).select("*").maybeSingle();
  if(linked.error)throw Error("same offer link failed");
  if(linked.data){const a=await s.from("leaflet_item_review_audit").insert({candidate_id:saved.id,action:"approved",previous_payload:saved,next_payload:linked.data,note:"Verified repeated printed offer"});if(a.error)throw Error("duplicate link audit failed");return "linked";}
  return "changed";
 }
 const result=await s.rpc("approve_printed_leaflet_candidate",{p_candidate_id:saved.id,p_expected_updated_at:saved.updated_at,p_dry_run:false});
 if(result.error)throw Error("approval RPC failed");
 return result.data?.state??"unknown";
}
async function pdf(bytes:Uint8Array){
 const worker=await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
 (globalThis as typeof globalThis&{pdfjsWorker?:unknown}).pdfjsWorker={WorkerMessageHandler:worker.WorkerMessageHandler};
 const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
 return pdfjs.getDocument({data:bytes.slice()}).promise;
}
/** The existing catalogue queue invokes this bounded second pass, without AI
 * APIs or destructive rereads. Each page is checked once per source hash/version. */
export async function verifyPrintedEdition(s:any,doc:any,bytes:Uint8Array,stop:number){
 if(!eligible.has(doc.retailer_id)||!doc.valid_from||!doc.valid_to||!doc.source_url||!doc.page_count||doc.page_count>80)return {verified:0,published:0,pages:0,skipped:true};
 const sourceSha=hash(bytes);
 const states=await s.from("leaflet_page_processing").select("page_no,status,source_text_hash").eq("leaflet_id",doc.id).eq("status","completed");
 const data=await s.from("leaflet_item_candidates").select("*").eq("leaflet_id",doc.id).limit(1000);
 if(states.error||data.error)throw Error("verification lookup failed");
 const all=data.data??[];
 const pages=(states.data??[]).filter((p:any)=>all.some((r:any)=>r.page_no===p.page_no&&(!protectedRow(r)||r.status==="approved"&&r.extraction_payload?.printed_verification?.pass===true&&!r.extraction_payload?.printed_verification?.product_frame))&&!all.some((r:any)=>r.page_no===p.page_no&&r.extraction_payload?.printed_scan?.version===VERSION&&r.extraction_payload?.printed_scan?.source_sha256===sourceSha&&r.extraction_payload?.printed_scan?.page_text_sha256===p.source_text_hash));
 if(!pages.length)return {verified:0,published:0,pages:0,skipped:true};
 let verified=0,published=0,done=0;
 const {PDFiumLibrary}=await import("@hyzyla/pdfium");const {createCanvas}=await import("@napi-rs/canvas");const {createWorker,PSM}=await import("tesseract.js");
 const ops=(await import("pdfjs-dist/legacy/build/pdf.mjs")).OPS;
 const textDoc=await pdf(bytes);const lib=await PDFiumLibrary.init();const raster=await lib.loadDocument(bytes);
 let worker:Awaited<ReturnType<typeof createWorker>>|undefined;
 try{
  if(textDoc.numPages!==doc.page_count||raster.getPageCount()!==doc.page_count)throw Error("verification edition changed");
  for(const p of pages.sort((a:any,b:any)=>a.page_no-b.page_no)){
   if(Date.now()>stop-15000)break;
   const pageNo=Number(p.page_no),page=await textDoc.getPage(pageNo);
   const {words,text}=textItemsToOcrWords((await page.getTextContent()).items);const pageHash=hash(text);
   if(pageHash!==p.source_text_hash)continue;
   const rows=all.filter((r:any)=>r.page_no===pageNo);
   const generic=extractLeafletCandidates(words,{pageNo,validFrom:doc.valid_from,validTo:doc.valid_to,retailer:doc.retailer_id});
   const frames=sourceProductFrames(await page.getOperatorList(),ops,page.view);
   const getBlocks=(ws:typeof words)=>doc.retailer_id==="penny"?findPennyProductBlocks(ws):mergeBlocks(findRetailerPrintedBlocks(ws),otherPrintedBlocks(extractLeafletCandidates(ws,{pageNo,validFrom:doc.valid_from,validTo:doc.valid_to,retailer:doc.retailer_id}),ws));
   // Physical tiles isolate labels from neighboring products before existing extraction.
   const isolated=frames.flatMap(f=>getBlocks(words.filter(w=>contains(f,{x:w.x,y:w.y,width:w.w,height:w.h}))));
   const original=doc.retailer_id==="penny"?findPennyProductBlocks(words):mergeBlocks(findRetailerPrintedBlocks(words),otherPrintedBlocks(generic,words));
   const blocks=mergeBlocks(isolated,original.filter(b=>!frames.some(f=>contains(f,{...b.anchor,width:0,height:0}))));
   const anchors=[...generic.map(r=>r.extraction_payload?.main_price as {x:number;y:number}).filter(a=>a&&Number.isFinite(a.x)&&Number.isFinite(a.y)),...blocks.map(b=>b.anchor)];
   // Already published items retain their identity and price, only proven geometry is improved.
   for(const r of rows.filter((x:any)=>x.status==="approved"&&x.approved_offer_id!=null&&!x.field_evidence?.manual_edit&&!x.extraction_payload?.printed_verification?.product_frame)){
    const evidence=r.extraction_payload?.printed_verification;
    if(evidence?.pass!==true||evidence.source_sha256!==sourceSha||evidence.page_text_sha256!==pageHash||!r.source_bbox)continue;
    const a=r.extraction_payload?.main_price;if(!a||!Number.isFinite(a.x)||!Number.isFinite(a.y))continue;
    const frame=uniqueFrame(frames,r.source_bbox,a,anchors);if(!frame)continue;
    const patch={source_bbox:frame,extraction_payload:{...r.extraction_payload,printed_verification:{...evidence,product_frame:frame,visual_bbox_method:"source_pdf_drawn_product_frame"}},updated_at:new Date().toISOString()};
    const result=await s.from("leaflet_item_candidates").update(patch).eq("id",r.id).eq("updated_at",r.updated_at).eq("status","approved").select("*").maybeSingle();
    if(result.error)throw Error("verified frame update failed");
    if(result.data){const a=await s.from("leaflet_item_review_audit").insert({candidate_id:r.id,action:"reread",previous_payload:r,next_payload:result.data,note:"Exact original PDF product tile; offer identity and price unchanged"});if(a.error)throw Error("frame audit failed");}
   }
   const candidates=blocks.filter(b=>safePrintedBlock(b,blocks)&&!rows.some((r:any)=>sameAnchor(r,b)&&(protectedRow(r)||conditional(r))));
   let count=0,approved=0;
   if(candidates.length){
    worker??=await createWorker("ces+eng");await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,preserve_interword_spaces:"1"});
    const rp=raster.getPage(pageNo-1);let image:{width:number;height:number}|null=null;
    try{
     const {originalWidth:w,originalHeight:h}=rp.getOriginalSize();
     if(w<=0||h<=0||w>1600||h>1600)continue;
     await rp.render({scale:Math.min(4.5,4600/Math.max(w,h)),render:async({width,height,data})=>{const canvas=createCanvas(width,height);image=canvas;const ctx=canvas.getContext("2d");const pixels=ctx.createImageData(width,height);pixels.data.set(data);ctx.putImageData(pixels,0,0);return new Uint8Array([0]);}});
     if(image){
      const outcomes=await verifyPennyRasterPage(image,w,h,candidates,worker);
      for(const item of outcomes.filter(x=>x.proof.pass)){count++;const result=await publishVerifiedBlock(s,doc,pageNo,rows,item.block,sourceSha,pageHash,item.ocr,item.proof.priceMode,all,uniqueFrame(frames,item.block.box,item.block.anchor,anchors));if(result==="approved"||result==="linked")approved++;}
     }
    }finally{rp.close();}
   }
   // Marker on one existing, non-manually-edited row. The optimistic timestamp
   // prevents overwriting any simultaneous administrative edit.
   const marker=await s.from("leaflet_item_candidates").select("id,updated_at,extraction_payload,field_evidence,status").eq("leaflet_id",doc.id).eq("page_no",pageNo).limit(60);
   if(marker.error)throw Error("scan marker lookup failed");
   const row=(marker.data??[]).find((r:any)=>!r.field_evidence?.manual_edit&&r.status!=="rejected"&&r.status!=="approved")??(marker.data??[]).find((r:any)=>!r.field_evidence?.manual_edit&&r.status==="approved");
   if(row){const m=await s.from("leaflet_item_candidates").update({extraction_payload:{...(row.extraction_payload??{}),printed_scan:{version:VERSION,source_sha256:sourceSha,page_text_sha256:pageHash,found:blocks.length,verified:count,published:approved}},updated_at:new Date().toISOString()}).eq("id",row.id).eq("updated_at",row.updated_at);if(m.error)throw Error("scan marker failed");}
   verified+=count;published+=approved;done++;
  }
 }finally{await worker?.terminate();raster.destroy();lib.destroy();await textDoc.destroy();}
 return {verified,published,pages:done};
}
export function needsPrintedVerification(rows:any[],pageHashes:Map<number,string>){
 return rows.some(r=>(!protectedRow(r)||r.status==="approved"&&r.extraction_payload?.printed_verification?.pass===true&&!r.extraction_payload?.printed_verification?.product_frame)&&!r.manual_edit&&pageHashes.has(r.page_no)&&!rows.some(x=>x.page_no===r.page_no&&(x.printed_scan??x.extraction_payload?.printed_scan)?.version===VERSION&&(x.printed_scan??x.extraction_payload?.printed_scan)?.page_text_sha256===pageHashes.get(r.page_no)));
}
