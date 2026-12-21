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
// One bounded catch-up, authorized for the exact audited editions only. No publication.
if(env.VERCEL_ENV==="production" && env.VERCEL_GIT_COMMIT_REF==="main" &&
 Date.now()>=Date.parse("2026-12-21T20:00:00Z") && Date.now()<Date.parse("2026-12-22T00:00:00Z") &&
 env.SUPABASE_SERVICE_ROLE_KEY && env.NEXT_PUBLIC_SUPABASE_URL){
 const client=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const stop=Date.now()+360000;
 const targets=[
  {
    "id": "7a8fb708-4bb5-488a-b69a-a15eed2dac5b",
    "s": "kaufland",
    "p": 55,
    "status": "ready_for_review",
    "source": "https://assets.leaflets.schwarz/leaflets/pdfs/01a26133-bec3-7bd3-b99c-2cc484983cc0/Kaufland-21-12-2026-27-12-2026-00.pdf",
    "allowOccupied": true
  },
  {
    "id": "66c81cff-9ef4-443a-9fa3-2274ed2ae97f",
    "s": "kaufland",
    "p": 14,
    "status": "downloaded",
    "source": "https://assets.leaflets.schwarz/leaflets/pdfs/01a28464-a687-7e0a-99aa-7309d5573602/Kaufland-21-12-2026-27-12-2026-00.pdf",
    "allowOccupied": true
  },
  {
    "id": "70fe61e3-526a-4080-8360-e06fe8b46340",
    "s": "kaufland",
    "p": 24,
    "status": "ready_for_review",
    "source": "https://assets.leaflets.schwarz/leaflets/pdfs/01a1b1e4-77a0-7eac-8fe1-37fc5b370e2f/Kaufland-25-11-2026-24-12-2026-00.pdf",
    "allowOccupied": true
  },
  {
    "id": "c850fa57-287d-4509-941d-c6d42a7a7b35",
    "s": "rossmann",
    "p": 24,
    "status": "ready_for_review",
    "source": "https://www.rossmann.cz/obsah/-a108009--pdf-OsrQ2nqa/akcni-letak-ra51-2026-2?v=a536915",
    "allowOccupied": true
  },
  {
    "id": "aa69ed7b-b9b9-4a58-802f-c78b928cc3c8",
    "s": "teta",
    "p": 8,
    "status": "ready_for_review",
    "source": "https://liveecpaperdmp.blob.core.windows.net/cms/Catalogs/32713/32713/maqlib/teta-duhova-26-26-posun-data-1.pdf",
    "allowOccupied": false
  },
  {
    "id": "7382cab0-dc94-43ef-a78d-617feb01f8b8",
    "s": "teta",
    "p": 25,
    "status": "downloaded",
    "source": "https://liveecpaperdmp.blob.core.windows.net/cms/Catalogs/32737/32737/dRjDPc/teta-letak-25-komplet.pdf",
    "allowOccupied": false
  },
  {
    "id": "5d703c68-13ba-4282-a086-738830750efb",
    "s": "albert",
    "p": 42,
    "status": "downloaded",
    "source": "https://view.publitas.com/90263/3621414/pdfs/31e15d18-6bec-4829-bc68-df27e04e97b8.pdf",
    "allowOccupied": false
  },
  {
    "id": "3e42146c-f334-464b-b3ee-b06a136af65a",
    "s": "albert",
    "p": 56,
    "status": "ready_for_review",
    "source": "https://view.publitas.com/90263/3621412/pdfs/9a964d29-2f38-4be2-a778-12924c8ce26e.pdf",
    "allowOccupied": false
  },
  {
    "id": "aa29959c-7be6-453a-aa5a-d708bd6f9781",
    "s": "billa",
    "p": 44,
    "status": "downloaded",
    "source": "https://view.publitas.com/64069/2700042/pdfs/f958bc46-316e-49a4-9cfc-7b9fb59f6c51.pdf",
    "allowOccupied": false
  },
  {
    "id": "7d7ea0a3-b356-49ab-80bd-6736dd5ac981",
    "s": "billa",
    "p": 44,
    "status": "ready_for_review",
    "source": "https://view.publitas.com/64069/2700042/pdfs/865be09f-3a84-4e1f-85a7-412f028d0203.pdf",
    "allowOccupied": false
  },
  {
    "id": "3b414150-abb2-4b7e-a85f-9e8dfbafa154",
    "s": "tesco",
    "p": 40,
    "status": "ready_for_review",
    "source": "https://digitalcontent.api.tesco.com/v2/media/dotcom-cz/328f6075-9fdb-45fc-a19e-c250e4891731/20261212062013371_2026_P42_CZ_HM-CHM.pdf",
    "allowOccupied": false
  },
  {
    "id": "16c8b3c7-fd71-42d2-9291-f695462ae8ea",
    "s": "tesco",
    "p": 16,
    "status": "ready_for_review",
    "source": "https://digitalcontent.api.tesco.com/v2/media/dotcom-cz/9914d22e-0ead-4af4-8816-3f714833f05f/20261209234443321_2026_P42_CZ_SM.pdf",
    "allowOccupied": false
  }
];
 let index=0;
 await Promise.all(Array.from({length:3},async()=>{
  while(index<targets.length && Date.now()<stop){
   const target=targets[index++];
   try{
    const result=await reviewNext(client,target.s,{id:target.id,status:target.status,pages:target.p,source:target.source,append:true,allowOccupied:target.allowOccupied});
    console.log("Catalog recovery",target.s,JSON.stringify(result));
   }catch(error){console.warn("Catalog recovery unavailable",target.s,String(error.message??error));}
  }
 }));
 console.log("Catalog recovery targets attempted",index,"of",targets.length);
}
