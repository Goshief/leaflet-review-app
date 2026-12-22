import {readCatalogSource,boundedBytes,MAX_CATALOG_PDF_BYTES,allowedCatalogDocument, type CatalogRetailer,todayPrague} from "@/lib/leaflet-monitor/public-catalog";
import {processLeafletPdf} from "./processor";
import type {getSupabaseAdmin} from "@/lib/supabase/admin";

export async function catalogBytes(store:CatalogRetailer,source:string){
  if (allowedCatalogDocument(store,source,"viewer")){
    const match=new URL(source).pathname.match(/^\/PennyIntLeaflet\/CZ\/(\d\d_\d\d_20\d\d)_v[a-z]\/?$/);
    if(!match) throw new Error("Unsupported edition");
    source=new URL(source).origin+new URL(source).pathname.replace(/\/$/,"")+"/files/assets/common/downloads/"+match[1]+".pdf";
  } else if(!allowedCatalogDocument(store,source)) throw new Error("Unsupported PDF source");
  const response=await readCatalogSource(source,fetch,MAX_CATALOG_PDF_BYTES);
  const bytes=await boundedBytes(response,MAX_CATALOG_PDF_BYTES);
  if(new TextDecoder().decode(bytes.subarray(0,5))!=="%PDF-") throw new Error("Invalid PDF");
  return bytes;
}


export async function reviewNext(supabase:NonNullable<ReturnType<typeof getSupabaseAdmin>>,retailer:CatalogRetailer,recovery?:{id:string;pages:number;status:string;append?:boolean;allowOccupied?:boolean;source?:string}){
  const stale=new Date(Date.now()-900000).toISOString();
  const base=supabase.from("leaflet_documents")
    .select("id,storage_bucket,storage_path,page_count,processed_pages,source_url,updated_at,processing_status,leaflet_item_candidates(count)")
    .eq("retailer_id",retailer).eq("storage_bucket","leaflet-intake")
    .like("storage_path",retailer+"/remote-catalog-%").gte("valid_to",todayPrague());
  const pending=recovery?(recovery.source?base.eq("source_url",recovery.source):base).eq("id",recovery.id).eq("page_count",recovery.pages).eq("processing_status",recovery.status):base
    .or("processing_status.eq.downloaded,and(processing_status.eq.processing,updated_at.lt."+stale+"),and(processing_status.eq.failed,updated_at.lt."+stale+")");
  const {data:docs,error}=await pending.order("updated_at").limit(100);
  if(error) return ({ok:false,error:"lookup_failed"});
  // Backfilled editions can have a stale document counter. Inspect the relation.
  const data=docs?.find(row=>!!recovery || row.processing_status==="processing" || (row.processing_status==="failed" && Number(row.page_count)>Number(row.processed_pages)) ||
    (row.processing_status==="downloaded" && (retailer!=="lidl" || row.leaflet_item_candidates?.[0]?.count===0)));
  if(!data) return ({ok:true,pending:false});
  // Retry one empty failed page in the existing queue; never clear a page
  // with existing candidates. Oldest/least-attempted failures get a turn.
  let retryPage:number|undefined;
  if(!recovery&&["failed","processing"].includes(data.processing_status)&&Number(data.processed_pages)>0&&Number(data.processed_pages)<Number(data.page_count)){
    const pages=await supabase.from("leaflet_page_processing").select("page_no,attempt_count")
      .eq("leaflet_id",data.id).neq("status","completed").order("attempt_count").order("page_no");
    const occupied=await supabase.from("leaflet_item_candidates").select("page_no").eq("leaflet_id",data.id).limit(1000);
    if(pages.error||occupied.error||(occupied.data?.length??0)>=1000)return {ok:false,error:"coverage_lookup_failed"};
    const have=new Set((occupied.data??[]).map(row=>row.page_no));
    retryPage=pages.data?.find(row=>!have.has(row.page_no))?.page_no;
    if(!retryPage)return {ok:false,id:data.id,error:"failed_pages_need_review"};
  }
  const {data:claim,error:lockError}=await supabase.from("leaflet_documents")
    .update({processing_status:"processing",updated_at:new Date().toISOString()})
    .eq("id",data.id).eq("processing_status",data.processing_status).eq("updated_at",data.updated_at)
    .select("id").maybeSingle();
  if(lockError) return ({ok:false,error:"claim_failed"});
  if(!claim) return ({ok:true,skipped:true});
  try{
    const bytes=await catalogBytes(retailer,data.source_url??"");
    const result=await processLeafletPdf({supabase,bucket:data.storage_bucket,path:data.storage_path,
      retailer,sourceUrl:data.source_url,bytes,catalogLidl:true,page:retryPage,freeOcrRecovery:!!retryPage,fillEmptyPages:!!recovery&&!recovery.append,appendOnly:!!recovery?.append || (!retryPage && !recovery && retailer!=="lidl" && (data.leaflet_item_candidates?.[0]?.count??0)>0),allowOccupied:!!recovery?.allowOccupied,expectedPageCount:data.page_count,expectedLeafletId:data.id});
    return ({ok:true,id:data.id,pages:result.leaflet.processed_pages,candidates:result.leaflet.candidate_count,status:result.leaflet.processing_status});
  }catch(error){
    const detail=error instanceof Error ? error.message : "";
    const reason=error instanceof Error && (error.cause as {code?:string}|undefined)?.code==="UND_ERR_CONNECT_TIMEOUT"?"connection timeout":/^(?:source_http_\d+|Invalid PDF|Unsupported PDF source|Unsupported edition|edition_page_count_changed|edition_identity_changed|untrusted_source|redirect_limit|source_too_large)$/.test(detail)?detail:"processing failed";
    await supabase.from("leaflet_documents").update({processing_status:recovery?.status??(retryPage?"failed":"downloaded"),
      processing_error:"Catalog PDF: "+reason+"; retry scheduled",updated_at:new Date().toISOString()})
      .eq("id",data.id).in("processing_status",["processing","failed"]);
    return ({ok:false,id:data.id});
  }
}
