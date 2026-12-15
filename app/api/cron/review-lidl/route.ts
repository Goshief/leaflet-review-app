import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { todayPrague } from "@/lib/leaflet-monitor/public-catalog";
import { processLeafletPdf } from "@/lib/leaflet-review/processor";

export const runtime = "nodejs";
export const maxDuration = 300;

async function pdfBytes(source:string) {
  const url = new URL(source);
  if (url.origin !== "https://assets.leaflets.schwarz" || url.username || url.password ||
      !/^\/leaflets\/pdfs\/[a-f0-9-]+\/[^/]+\.pdf$/i.test(url.pathname))
    throw new Error("Unsupported Lidl PDF source");
  const response = await fetch(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(45000)});
  if (!response.ok || !response.body) throw new Error("Lidl PDF download failed");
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

export async function GET(request:Request){
  const secret=process.env.CRON_SECRET?.trim();
  if(!secret || request.headers.get("authorization")!=="Bearer "+secret)
    return Response.json({ok:false},{status:401});
  const supabase=getSupabaseAdmin();
  if(!supabase) return Response.json({ok:false},{status:503});
  const stale=new Date(Date.now()-900000).toISOString();
  const {data,error}=await supabase.from("leaflet_documents")
    .select("id,storage_bucket,storage_path,source_url,updated_at,processing_status")
    .eq("retailer_id","lidl").eq("storage_bucket","leaflet-intake")
    .like("storage_path","lidl/remote-catalog-%.pdf").gte("valid_to",todayPrague())
    .or("processing_status.eq.downloaded,and(processing_status.eq.processing,updated_at.lt."+stale+")")
    .order("valid_to").limit(1).maybeSingle();
  if(error) return Response.json({ok:false,error:"lookup_failed"},{status:502});
  if(!data) return Response.json({ok:true,pending:false});
  const {data:claim,error:lockError}=await supabase.from("leaflet_documents")
    .update({processing_status:"processing",updated_at:new Date().toISOString()})
    .eq("id",data.id).eq("processing_status",data.processing_status).eq("updated_at",data.updated_at)
    .select("id").maybeSingle();
  if(lockError) return Response.json({ok:false,error:"claim_failed"},{status:502});
  if(!claim) return Response.json({ok:true,skipped:true});
  try{
    const bytes=await pdfBytes(data.source_url??"");
    const result=await processLeafletPdf({supabase,bucket:data.storage_bucket,path:data.storage_path,
      retailer:"lidl",sourceUrl:data.source_url,bytes,catalogLidl:true});
    return Response.json({ok:true,id:data.id,pages:result.leaflet.processed_pages,candidates:result.leaflet.candidate_count});
  }catch{
    await supabase.from("leaflet_documents").update({processing_status:"downloaded",
      processing_error:"Lidl PDF import failed; retry scheduled",updated_at:new Date().toISOString()})
      .eq("id",data.id).in("processing_status",["processing","failed"]);
    return Response.json({ok:false,id:data.id},{status:502});
  }
}
