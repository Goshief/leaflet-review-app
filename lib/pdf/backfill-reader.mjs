import {createClient} from "@supabase/supabase-js";
import {prepareReaders} from "./reader-webp.mjs";
// One bounded backfill for the release, never on previews or local builds.
if(process.env.VERCEL_ENV==="production"&&process.env.VERCEL_GIT_COMMIT_REF==="main"&&Date.now()<Date.parse("2026-12-20T23:00:00Z")&&process.env.SUPABASE_SERVICE_ROLE_KEY&&process.env.NEXT_PUBLIC_SUPABASE_URL){
 const client=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const stop=Date.now()+360000;
 for(const store of ["lidl","kaufland","billa","albert","penny"]){
   if(Date.now()>=stop)break;
   await prepareReaders(client,store,stop).catch(()=>console.warn("reader backfill unavailable",store));
 }
}
