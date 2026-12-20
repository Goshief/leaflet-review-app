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
const {collectPublicCatalog}=await import("../lib/leaflet-monitor/public-catalog.ts");
const {publishPublicCatalog}=await import("../lib/leaflet-monitor/publish-catalog.ts");
const env=process.env;
if(env.VERCEL_ENV==="production" && env.VERCEL_GIT_COMMIT_REF==="main" &&
 Date.now()<Date.parse("2026-12-20T23:00:00Z") && env.SUPABASE_SERVICE_ROLE_KEY && env.NEXT_PUBLIC_SUPABASE_URL){
 const client=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const stop=Date.now()+360000;
 for(const store of ["rossmann","globus","teta","tesco","globus","globus","globus","globus"]){
   if(Date.now()>stop)break;
   try{
     if(store==="tesco"){
       const catalog=await collectPublicCatalog(store);
       console.log("Catalog discovery",store,catalog.status,catalog.leaflets.length);
       if(catalog.leaflets.length)await publishPublicCatalog(client,catalog);
     }
     const result=await reviewNext(client,store);
     console.log("Catalog review",store,JSON.stringify(result));
   }catch{console.warn("Catalog review unavailable",store);}
 }
}
