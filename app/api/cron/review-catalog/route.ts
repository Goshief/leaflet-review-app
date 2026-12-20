import { reviewNext } from "@/lib/leaflet-review/catalog-queue";
import { CATALOG_RETAILERS } from "@/lib/leaflet-monitor/public-catalog";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const preferredRegion = "fra1";
export const maxDuration = 300;


export async function GET(request:Request){
  const secret=process.env.CRON_SECRET?.trim();
  if(!secret || request.headers.get("authorization")!=="Bearer "+secret)
    return Response.json({ok:false},{status:401});
  const supabase=getSupabaseAdmin();
  if(!supabase) return Response.json({ok:false},{status:503});

  const stop=Date.now()+185000;
  const results=[];
  for(const retailer of CATALOG_RETAILERS){
    if(Date.now()>stop)break;
    results.push({retailer,...await reviewNext(supabase,retailer)});
  }
  return Response.json({results},{status:results.some(r=>!r.ok)?502:200});
}