import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { todayPrague } from "@/lib/leaflet-monitor/public-catalog";
import { pdfBytes } from "@/lib/leaflet-review/lidl-download";
import { renderReaderPages } from "@/lib/pdf/render-pages-node";

export const runtime="nodejs";
export const maxDuration=300;
export async function GET(request:Request){
  const secret=process.env.CRON_SECRET?.trim();
  if(!secret || request.headers.get("authorization")!=="Bearer "+secret)
    return Response.json({ok:false},{status:401});
  const db=getSupabaseAdmin();
  if(!db)return Response.json({ok:false},{status:503});
  const {data,error}=await db.from("leaflet_documents").select("id,page_count,source_url,storage_path")
    .eq("retailer_id","lidl").eq("storage_bucket","leaflet-intake")
    .like("storage_path","lidl/remote-catalog-%.pdf").gte("valid_to",todayPrague())
    .order("valid_from").limit(10);
  if(error)return Response.json({ok:false},{status:502});
  const bucket=db.storage.from("leaflet-intake");
  let saved=0,failed=0;
  const start=Date.now();
  for(const row of data??[]){
    if(Date.now()-start>235000)break;
    try{
      const count=Number(row.page_count);
      if(!Number.isInteger(count)||count<1||count>250)continue;
      const folder="lidl/reader-v1/"+row.id;
      const files=await bucket.list(folder,{limit:300});
      if(files.error)throw files.error;
      const existing=new Set(files.data.map(f=>f.name));
      const pending=new Set<number>();
      for(let n=1;n<=count;n++)if(!existing.has(n+".jpg"))pending.add(n);
      if(!pending.size)continue;
      await renderReaderPages(await pdfBytes(row.source_url??""),count,pending,async(n,jpeg)=>{
        if(Date.now()-start>270000)throw new Error("time budget");
        const result=await bucket.upload(folder+"/"+n+".jpg",jpeg,{contentType:"image/jpeg",upsert:false});
        if(result.error)throw result.error;
        saved++;
      });
    }catch{failed++;}
  }
  return Response.json({ok:!failed,saved,failed},{status:failed?502:200});
}
