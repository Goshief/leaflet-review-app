import {allowedCatalogDocument, type CatalogRetailer,todayPrague} from "@/lib/leaflet-monitor/public-catalog";
import {processLeafletPdf} from "./processor";
import type {getSupabaseAdmin} from "@/lib/supabase/admin";

async function catalogBytes(store:CatalogRetailer,source:string){
  if (allowedCatalogDocument(store,source,"viewer")){
    const match=new URL(source).pathname.match(/^\/PennyIntLeaflet\/CZ\/(\d\d_\d\d_20\d\d)_v[a-z]\/?$/);
    if(!match) throw new Error("Unsupported edition");
    source=new URL(source).origin+new URL(source).pathname.replace(/\/$/,"")+"/files/assets/common/downloads/"+match[1]+".pdf";
  } else if(!allowedCatalogDocument(store,source)) throw new Error("Unsupported PDF source");
  const url=new URL(source);
  const response = await fetch(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(45000)});
  if (!response.ok || !response.body) throw new Error("Catalog PDF download failed");
  const reader=response.body.getReader();
  const chunks:Uint8Array[]=[];
  let size=0;
  for(;;){
    const part=await reader.read();
    if(part.done) break;
    size+=part.value.byteLength;
    if(size>64*1024*1024){await reader.cancel();throw new Error("PDF too large");}
    chunks.push(part.value);
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  if(new TextDecoder().decode(bytes.subarray(0,5))!=="%PDF-") throw new Error("Invalid PDF");
  return bytes;
}


export async function reviewNext(supabase:NonNullable<ReturnType<typeof getSupabaseAdmin>>,retailer:CatalogRetailer){
  const stale=new Date(Date.now()-900000).toISOString();
  const {data,error}=await supabase.from("leaflet_documents")
    .select("id,storage_bucket,storage_path,source_url,updated_at,processing_status")
    .eq("retailer_id",retailer).eq("storage_bucket","leaflet-intake")
    .like("storage_path",retailer+"/remote-catalog-%").gte("valid_to",todayPrague())
    .or("and(processing_status.eq.downloaded,candidate_count.eq.0),and(processing_status.eq.processing,updated_at.lt."+stale+")")
    .order("updated_at").limit(1).maybeSingle();
  if(error) return ({ok:false,error:"lookup_failed"});
  if(!data) return ({ok:true,pending:false});
  const {data:claim,error:lockError}=await supabase.from("leaflet_documents")
    .update({processing_status:"processing",updated_at:new Date().toISOString()})
    .eq("id",data.id).eq("processing_status",data.processing_status).eq("updated_at",data.updated_at)
    .select("id").maybeSingle();
  if(lockError) return ({ok:false,error:"claim_failed"});
  if(!claim) return ({ok:true,skipped:true});
  try{
    const bytes=await catalogBytes(retailer,data.source_url??"");
    const result=await processLeafletPdf({supabase,bucket:data.storage_bucket,path:data.storage_path,
      retailer,sourceUrl:data.source_url,bytes,catalogLidl:true});
    return ({ok:true,id:data.id,pages:result.leaflet.processed_pages,candidates:result.leaflet.candidate_count});
  }catch{
    await supabase.from("leaflet_documents").update({processing_status:"downloaded",
      processing_error:"Catalog PDF import failed; retry scheduled",updated_at:new Date().toISOString()})
      .eq("id",data.id).in("processing_status",["processing","failed"]);
    return ({ok:false,id:data.id});
  }
}
