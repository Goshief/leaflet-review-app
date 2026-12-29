import { verifyNextCatalog } from "@/lib/leaflet-review/catalog-queue";
import { isCatalogRetailer } from "@/lib/leaflet-monitor/public-catalog";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
export const runtime="nodejs";
export const preferredRegion="fra1";
export const maxDuration=300;
export async function GET(request:Request,{params}:{params:Promise<{retailer:string}>}){
 const secret=process.env.CRON_SECRET?.trim();
 if(!secret||request.headers.get("authorization")!=="Bearer "+secret)return Response.json({ok:false},{status:401});
 const {retailer}=await params;
 if(!isCatalogRetailer(retailer))return Response.json({ok:false},{status:404});
 const client=getSupabaseAdmin();
 if(!client)return Response.json({ok:false},{status:503});
 const result=await verifyNextCatalog(client,retailer);
 return Response.json(result,{status:result.ok?200:502});
}
