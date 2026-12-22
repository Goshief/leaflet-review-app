import {getSupabaseAdmin} from "@/lib/supabase/admin";
import {isCatalogRetailer} from "@/lib/leaflet-monitor/public-catalog";
import {verifyNextBacklogPage,type BacklogMode} from "@/lib/leaflet-review/backlog-verifier";
export const runtime="nodejs";
export const preferredRegion="fra1";
export const maxDuration=300;
export async function GET(request:Request,{params}:{params:Promise<{retailer:string}>}){
 const secret=process.env.CRON_SECRET?.trim();
 if(!secret||request.headers.get("authorization")!=="Bearer "+secret)return Response.json({ok:false},{status:401});
 const {retailer}=await params;
 if(!isCatalogRetailer(retailer))return Response.json({ok:false,error:"unsupported_retailer"},{status:404});
 const mode=process.env.LEAFLET_BACKLOG_MODE??"dry-run";
 if(!["dry-run","record","publish"].includes(mode))return Response.json({ok:false,error:"invalid_backlog_mode"},{status:503});
 // Preview is always read-only; publication has a separate explicit opt-in.
 const effective:BacklogMode=process.env.VERCEL_ENV!=="production"?"dry-run":mode==="publish"&&process.env.LEAFLET_AUTO_APPROVE!=="true"?"record":mode as BacklogMode;
 const s=getSupabaseAdmin();
 if(!s)return Response.json({ok:false,error:"supabase_missing"},{status:503});
 const search=new URL(request.url).searchParams;
 const id=search.get("leaflet_id"),page=search.get("page");
 if((id||page)&&(!id||!page||!/^[a-f0-9-]{36}$/i.test(id)||!/^[1-9]\d{0,2}$/.test(page)))return Response.json({ok:false,error:"invalid_page_selection"},{status:400});
 try{
  const requested=id&&page?{leafletId:id,pageNo:Number(page)}:undefined;
  const limit=requested?1:Math.min(4,Math.max(1,Number(process.env.LEAFLET_BACKLOG_PAGES_PER_RUN)||3));
  const stop=Date.now()+180000, excluded=new Set<string>(), pages=[];
  for(let n=0;n<limit&&Date.now()<stop;n++){
   const result=await verifyNextBacklogPage(s,retailer,effective,requested,excluded);pages.push(result);
   if(!("document_id" in result)||!result.document_id||!result.page)break;
   excluded.add(result.document_id+":"+result.page);
  }
  return Response.json({retailer,mode:effective,ok:pages.every(x=>x.ok),checked:pages.reduce((n,x)=>n+x.checked,0),approved:pages.reduce((n,x)=>n+x.approved,0),pages});
 }
 catch(error){console.warn("backlog verification",retailer,error instanceof Error?error.message.slice(0,160):"failed");return Response.json({ok:false,retailer,error:"verification_failed"},{status:502});}
}
