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
if(process.env.VERCEL_ENV==="preview"){
 const {readCatalogSource,boundedBytes,MAX_CATALOG_PDF_BYTES,allowedCatalogDocument}=await import("../lib/leaflet-monitor/public-catalog.ts");
 const pdf=await import("pdfjs-dist/legacy/build/pdf.mjs");
 await Promise.all([{"s":"globus","u":"https://gapi.globus.cz/OnlineAsset/3/asset?assetID=2d8f765c-fc03-4dae-89aa-b9211510b856","p":null},{"s":"rossmann","u":"https://www.rossmann.cz/obsah/-a108009--pdf-OsrQ2nqa/akcni-letak-ra51-2026-2?v=a536915","p":24},{"s":"tesco","u":"https://digitalcontent.api.tesco.com/v2/media/dotcom-cz/9914d22e-0ead-4af4-8816-3f714833f05f/20261209234443321_2026_P42_CZ_SM.pdf","p":16},{"s":"tesco","u":"https://digitalcontent.api.tesco.com/v2/media/dotcom-cz/328f6075-9fdb-45fc-a19e-c250e4891731/20261212062013371_2026_P42_CZ_HM-CHM.pdf","p":40},{"s":"teta","u":"https://liveecpaperdmp.blob.core.windows.net/cms/Catalogs/32737/32737/dRjDPc/teta-letak-25-komplet.pdf","p":25},{"s":"teta","u":"https://liveecpaperdmp.blob.core.windows.net/cms/Catalogs/32713/32713/maqlib/teta-duhova-26-26-posun-data-1.pdf","p":8}].map(async({s,u,p})=>{
 if(!allowedCatalogDocument(s,u))return;
 try {
 const response=await readCatalogSource(u,fetch,MAX_CATALOG_PDF_BYTES);
 const bytes=await boundedBytes(response,MAX_CATALOG_PDF_BYTES);
 const doc=await pdf.getDocument({data:bytes}).promise;
 const page=await doc.getPage(p===25?5:2);const {items}=await page.getTextContent();
 const words=items.filter(x=>x.str&&/\d/.test(x.str)&&!x.str.includes("%")&&x.str.length<12).map(x=>[x.str,Math.round(x.transform[4]),Math.round(x.transform[5]),Math.round(x.width),Math.round(x.height)]);
 const ws=items.filter(x=>x.str?.trim()).map(x=>[x.str,Math.round(x.transform[4]),Math.round(x.transform[5]),Math.round(x.width),Math.round(x.height)]);
 const anchor=words.filter(w=>/^\d+$/.test(w[0])).sort((a,b)=>b[4]-a[4])[0];
 if(anchor)console.log("Price sample",s,p,JSON.stringify(ws.filter(w=>Math.abs(w[1]-anchor[1])<68&&Math.abs(w[2]-anchor[2])<36).slice(0,14)));
 console.log("Price sample",s,p,JSON.stringify(ws.filter(w=>w[4]>10&&w[4]<22).slice(0,10)));
 await doc.destroy();
 } catch(e){console.log("Price sample error",s,e.name,e.cause?.code,e.message.slice(0,65))}
 }));
}
