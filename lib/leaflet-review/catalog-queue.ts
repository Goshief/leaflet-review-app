import {readCatalogSource,boundedBytes,MAX_CATALOG_PDF_BYTES,allowedCatalogDocument, type CatalogRetailer,todayPrague} from "@/lib/leaflet-monitor/public-catalog";
import {processLeafletPdf} from "./processor";
import {pennyPdfSource,pennyPdfSourceFromTitle} from "./penny-pdf-source";
import type {getSupabaseAdmin} from "@/lib/supabase/admin";

export async function catalogBytes(store:CatalogRetailer,source:string,onResolved?:(source:string)=>Promise<void>){
  const viewer=allowedCatalogDocument(store,source,"viewer")?source:null;
  if(viewer)source=pennyPdfSource(viewer);
  else if(!allowedCatalogDocument(store,source))throw new Error("Unsupported PDF source");
  let response:Response;let resolved:string|null=null;
  try {response=await readCatalogSource(source,fetch,MAX_CATALOG_PDF_BYTES);}
  catch(error){
    if(!viewer||!(error instanceof Error)||error.message!=="source_http_404")throw error;
    const html=new TextDecoder().decode(await boundedBytes(await readCatalogSource(viewer,fetch,512*1024),512*1024));
    const actual=pennyPdfSourceFromTitle(viewer,html);
    if(actual===source)throw error;
    response=await readCatalogSource(actual,fetch,MAX_CATALOG_PDF_BYTES);resolved=actual;
  }
  const bytes=await boundedBytes(response,MAX_CATALOG_PDF_BYTES);
  if(new TextDecoder().decode(bytes.subarray(0,5))!=="%PDF-") throw new Error("Invalid PDF");
  if(resolved&&onResolved)await onResolved(resolved);
  return bytes;
}


export async function reviewNext(supabase:NonNullable<ReturnType<typeof getSupabaseAdmin>>,retailer:CatalogRetailer,recovery?:{id:string;pages:number;status:string;append?:boolean;allowOccupied?:boolean;source?:string}){
  const stale=new Date(Date.now()-900000).toISOString();
  const base=supabase.from("leaflet_documents")
    .select("id,storage_bucket,storage_path,page_count,source_url,updated_at,processing_status,leaflet_item_candidates(count)")
    .eq("retailer_id",retailer).eq("storage_bucket","leaflet-intake")
    .like("storage_path",retailer+"/remote-catalog-%").gte("valid_to",todayPrague());
  const pending=recovery?(recovery.source?base.eq("source_url",recovery.source):base).eq("id",recovery.id).eq("page_count",recovery.pages).eq("processing_status",recovery.status):base
    .or("processing_status.eq.downloaded,and(processing_status.eq.processing,updated_at.lt."+stale+")"+(retailer!=="lidl"?",and(processing_status.eq.failed,updated_at.lt."+stale+",page_count.not.is.null)":""));
  const {data:docs,error}=await pending.order("updated_at").limit(100);
  if(error) return ({ok:false,error:"lookup_failed"});
  // Backfilled editions can have a stale document counter. Inspect the relation.
  const data=docs?.find(row=>!!recovery || row.processing_status==="processing" ||
    (retailer!=="lidl" || row.leaflet_item_candidates?.[0]?.count===0));
  if(!data) return ({ok:true,pending:false});
  const {data:claim,error:lockError}=await supabase.from("leaflet_documents")
    .update({processing_status:"processing",updated_at:new Date().toISOString()})
    .eq("id",data.id).eq("processing_status",data.processing_status).eq("updated_at",data.updated_at)
    .select("id").maybeSingle();
  if(lockError) return ({ok:false,error:"claim_failed"});
  if(!claim) return ({ok:true,skipped:true});
  const resumeIncomplete=!recovery&&retailer!=="lidl"&&data.processing_status==="failed"&&data.page_count!=null;
  try{
    let actualSource=data.source_url;
    const bytes=await catalogBytes(retailer,data.source_url??"",async actual=>{
      if((data.leaflet_item_candidates?.[0]?.count??0)!==0)return;
      const saved=await supabase.from("leaflet_documents").update({source_url:actual}).eq("id",data.id).eq("processing_status","processing").eq("source_url",data.source_url??"").select("id").maybeSingle();
      if(saved.error||!saved.data)throw Error("edition_identity_changed");actualSource=actual;
    });
    const result=await processLeafletPdf({supabase,bucket:data.storage_bucket,path:data.storage_path,
      retailer,sourceUrl:actualSource,bytes,catalogLidl:true,retryIncomplete:resumeIncomplete,fillEmptyPages:!!recovery&&!recovery.append,appendOnly:!!recovery?.append || (!recovery && !resumeIncomplete && retailer!=="lidl" && (data.leaflet_item_candidates?.[0]?.count??0)>0),allowOccupied:!!recovery?.allowOccupied,expectedPageCount:data.page_count,expectedLeafletId:data.id});
    return ({ok:true,id:data.id,pages:result.leaflet.processed_pages,candidates:result.leaflet.candidate_count,status:result.leaflet.processing_status});
  }catch(error){
    const detail=error instanceof Error ? error.message : "";
    const reason=error instanceof Error && (error.cause as {code?:string}|undefined)?.code==="UND_ERR_CONNECT_TIMEOUT"?"connection timeout":/^(?:source_http_\d+|Invalid PDF|Unsupported PDF source|Unsupported edition|edition_page_count_changed|edition_identity_changed|untrusted_source|redirect_limit|source_too_large)$/.test(detail)?detail:"processing failed";
    await supabase.from("leaflet_documents").update({processing_status:recovery?.status??(resumeIncomplete?"failed":"downloaded"),
      processing_error:"Catalog PDF: "+reason+"; retry scheduled",updated_at:new Date().toISOString()})
      .eq("id",data.id).in("processing_status",["processing","failed"]);
    return ({ok:false,id:data.id});
  }
}

import {verifyPrintedEdition,needsPrintedVerification} from "./printed-validation";
export async function verifyNextCatalog(supabase:NonNullable<ReturnType<typeof getSupabaseAdmin>>,retailer:CatalogRetailer,stop=Date.now()+240000){
  if(retailer==="lidl"||retailer==="globus")return {ok:true,skipped:true,reason:"existing Lidl workflow or regional source"};
  const {data:docs,error}=await supabase.from("leaflet_documents").select("id,retailer_id,valid_from,valid_to,page_count,source_url").eq("retailer_id",retailer).eq("storage_bucket","leaflet-intake").like("storage_path",retailer+"/remote-catalog-%").gte("valid_to",todayPrague()).not("page_count","is",null).in("processing_status",["ready_for_review","failed","completed"]).order("valid_from",{ascending:true}).limit(12);
  if(error)return {ok:false,error:"verification_lookup_failed"};
  const results=[];
  for(const doc of docs??[]){
    if(Date.now()>stop-45000)break;
    try{
      const [states,rows]=await Promise.all([
        supabase.from("leaflet_page_processing").select("page_no,source_text_hash").eq("leaflet_id",doc.id).eq("status","completed"),
        supabase.from("leaflet_item_candidates").select("page_no,status,approved_offer_id,manual_edit:field_evidence->manual_edit,printed_scan:extraction_payload->printed_scan").eq("leaflet_id",doc.id).limit(1000)
      ]);
      if(states.error||rows.error)throw Error("lookup_failed");
      const hashes=new Map<number,string>((states.data??[]).map((p:any)=>[p.page_no,p.source_text_hash]));
      if(!needsPrintedVerification(rows.data??[],hashes))continue;
      const bytes=await catalogBytes(retailer,doc.source_url??"");
      results.push({id:doc.id,ok:true,...await verifyPrintedEdition(supabase,doc,bytes,stop)});
    }catch(error){const reason=error instanceof Error?error.message.replace(/[^a-zA-Z0-9_.,: ()/-]+/g," ").trim().slice(0,160):"unknown";results.push({id:doc.id,ok:false,error:"printed_verification_failed",detail:reason||"unknown"});}
  }
  return {ok:results.every(r=>r.ok),results};
}
