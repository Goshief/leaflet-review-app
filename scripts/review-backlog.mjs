// Bounded release catch-up. Only the production main deployment can write.
import {registerHooks} from "node:module";
import {existsSync} from "node:fs";
import {createClient} from "@supabase/supabase-js";
const root=new URL("../",import.meta.url);
registerHooks({resolve(specifier,ctx,next){
  if(specifier.startsWith("@/") || (specifier.startsWith(".") && ctx.parentURL?.startsWith(root.href+"lib/"))){
    const file=specifier.startsWith("@/")?new URL(specifier.slice(2),root):new URL(specifier,ctx.parentURL);
    if(file.href.startsWith(root.href+"lib/") && existsSync(new URL(file.href+".ts")))return {url:file.href+".ts",shortCircuit:true};
  }
  return next(specifier,ctx);
}});
const {reviewNext}=await import("../lib/leaflet-review/catalog-queue.ts");
const env=process.env;
if(env.VERCEL_ENV==="production" && env.VERCEL_GIT_COMMIT_REF==="main" &&
 Date.now()<Date.parse("2026-12-20T23:00:00Z") && env.SUPABASE_SERVICE_ROLE_KEY && env.NEXT_PUBLIC_SUPABASE_URL){
 const client=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const stop=Date.now()+360000;
 const targets=[{"id":"c850fa57-287d-4509-941d-c6d42a7a7b35","s":"rossmann","p":24,"processing_status":"ready_for_review"},{"id":"16c8b3c7-fd71-42d2-9291-f695462ae8ea","s":"tesco","p":16,"processing_status":"completed"},{"id":"aa69ed7b-b9b9-4a58-802f-c78b928cc3c8","s":"teta","p":8,"processing_status":"completed"},{"id":"3b414150-abb2-4b7e-a85f-9e8dfbafa154","s":"tesco","p":40,"processing_status":"downloaded"}];
 for(const target of targets){
   if(Date.now()>stop)break;
   try{
     const result=await reviewNext(client,target.s,{id:target.id,status:target.processing_status,pages:target.p});
     console.log("Catalog review",target.s,JSON.stringify(result));
   }catch{console.warn("Catalog review unavailable",target.s);}
 }
}
