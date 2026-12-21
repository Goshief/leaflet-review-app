import {parseGlobusBrno,GLOBUS_BRNO_SOURCE} from "../lib/leaflet-review/globus-official.ts";
if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="fix/all-editions-globus-regional-20261221")process.exit(0);
const url=GLOBUS_BRNO_SOURCE;
const r=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(25000),headers:{"user-agent":"SetrikLeafletCatalog/2.0",accept:"text/html"}});
if(!r.ok)throw new Error("Globus HTTP "+r.status);
const result=parseGlobusBrno(await r.text(),"2026-12-21");
console.log("GLOBUS_REAL_TEST "+JSON.stringify({seen:result.seen,accepted:result.offers.length,unavailable:result.unavailable,unsupported:result.unsupported,total:result.total,samples:result.offers.slice(0,3).map(({name,price,loyalty,from,to,branch})=>({name,price,loyalty,from,to,branch}))}));
if(result.seen<20||result.offers.length<15)throw new Error("Unexpected official listing coverage");
