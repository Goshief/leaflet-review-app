// Active PDF editions, read-only. No Supabase credentials or writes.
import {registerHooks} from "node:module";
import {existsSync} from "node:fs";
if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="fix/reader-verification-all-chains-20261222")process.exit(0);
const root=new URL("../",import.meta.url);
registerHooks({resolve(specifier,ctx,next){if(specifier.startsWith("@/")||(specifier.startsWith(".")&&ctx.parentURL?.startsWith(root.href+"lib/"))){const file=specifier.startsWith("@/")?new URL(specifier.slice(2),root):new URL(specifier,ctx.parentURL);if(file.href.startsWith(root.href+"lib/")&&existsSync(new URL(file.href+".ts")))return {url:file.href+".ts",shortCircuit:true};}return next(specifier,ctx);}});
const {allowedCatalogDocument,readCatalogSource,boundedBytes,MAX_CATALOG_PDF_BYTES}=await import("../lib/leaflet-monitor/public-catalog.ts");
const {extractLeafletCandidates}=await import("../lib/leaflet-review/extractor.ts");
const {joinPriceParts}=await import("../lib/leaflet-review/price-parts.ts");
const {textItemsToOcrWords}=await import("../lib/pdf/text-words.ts");
const {lidlLayout,reviewLidlPage}=await import("../lib/leaflet-review/lidl-layout.ts");
const {verifyPrintedOffer}=await import("../lib/leaflet-review/reader-verification.ts");
const worker=await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
globalThis.pdfjsWorker={WorkerMessageHandler:worker.WorkerMessageHandler};
const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
const targets=[{"retailer":"albert","url":"https://view.publitas.com/90263/3621412/pdfs/9a964d29-2f38-4be2-a778-12924c8ce26e.pdf","pages":56,"from":"2026-12-21","to":"2026-12-24"},{"retailer":"albert","url":"https://view.publitas.com/90263/3621414/pdfs/31e15d18-6bec-4829-bc68-df27e04e97b8.pdf","pages":42,"from":"2026-12-21","to":"2026-12-24"},{"retailer":"billa","url":"https://view.publitas.com/64069/2700042/pdfs/865be09f-3a84-4e1f-85a7-412f028d0203.pdf","pages":44,"from":"2026-12-16","to":"2026-12-24"},{"retailer":"billa","url":"https://view.publitas.com/64069/2700042/pdfs/f958bc46-316e-49a4-9cfc-7b9fb59f6c51.pdf","pages":44,"from":"2026-12-16","to":"2026-12-24"},{"retailer":"kaufland","url":"https://assets.leaflets.schwarz/leaflets/pdfs/01a26133-bec3-7bd3-b99c-2cc484983cc0/Kaufland-21-12-2026-27-12-2026-00.pdf","pages":55,"from":"2026-12-21","to":"2026-12-27"},{"retailer":"kaufland","url":"https://assets.leaflets.schwarz/leaflets/pdfs/01a28464-a687-7e0a-99aa-7309d5573602/Kaufland-21-12-2026-27-12-2026-00.pdf","pages":14,"from":"2026-12-21","to":"2026-12-27"},{"retailer":"kaufland","url":"https://assets.leaflets.schwarz/leaflets/pdfs/01a1b1e4-77a0-7eac-8fe1-37fc5b370e2f/Kaufland-25-11-2026-24-12-2026-00.pdf","pages":24,"from":"2026-11-25","to":"2026-12-24"},{"retailer":"lidl","url":"https://assets.leaflets.schwarz/leaflets/pdfs/01a25efb-ec32-7974-a754-fa9f54239d92/Akcni-letak-OD-PONDELI-14-12-16-12-2026-00.pdf","pages":60,"from":"2026-12-14","to":"2026-12-24"},{"retailer":"lidl","url":"https://assets.leaflets.schwarz/leaflets/pdfs/01a28471-c0f0-74dc-a625-85a7542230b2/Akcni-letak-OD-PONDELI-21-12-27-12-2026-00.pdf","pages":48,"from":"2026-12-21","to":"2026-12-27"},{"retailer":"penny","url":"https://files.rewe.co.at/PennyIntLeaflet/CZ/21_12_2026_va/","pages":32,"from":"2026-12-21","to":"2026-12-23"},{"retailer":"rossmann","url":"https://www.rossmann.cz/obsah/-a108009--pdf-OsrQ2nqa/akcni-letak-ra51-2026-2?v=a536915","pages":24,"from":"2026-12-16","to":"2027-01-05"},{"retailer":"tesco","url":"https://digitalcontent.api.tesco.com/v2/media/dotcom-cz/328f6075-9fdb-45fc-a19e-c250e4891731/20261212062013371_2026_P42_CZ_HM-CHM.pdf","pages":40,"from":"2026-12-16","to":"2026-12-24"},{"retailer":"tesco","url":"https://digitalcontent.api.tesco.com/v2/media/dotcom-cz/9914d22e-0ead-4af4-8816-3f714833f05f/20261209234443321_2026_P42_CZ_SM.pdf","pages":16,"from":"2026-12-16","to":"2026-12-24"},{"retailer":"teta","url":"https://liveecpaperdmp.blob.core.windows.net/cms/Catalogs/32737/32737/dRjDPc/teta-letak-25-komplet.pdf","pages":25,"from":"2026-12-03","to":"2026-12-28"},{"retailer":"teta","url":"https://liveecpaperdmp.blob.core.windows.net/cms/Catalogs/32713/32713/maqlib/teta-duhova-26-26-posun-data-1.pdf","pages":8,"from":"2026-12-03","to":"2026-12-28"}];
async function examine(t){
 let pdf;
 try{
  let source=t.url;
  if(allowedCatalogDocument(t.retailer,source,"viewer")){const m=new URL(source).pathname.match(/^\/PennyIntLeaflet\/CZ\/(\d\d_\d\d_20\d\d)_v[a-z]\/?$/);if(!m)throw Error("unsupported viewer");source=new URL(source).origin+new URL(source).pathname.replace(/\/$/,"")+"/files/assets/common/downloads/"+m[1]+".pdf";}
  else if(!allowedCatalogDocument(t.retailer,source))throw Error("unsupported source");
  const response=await readCatalogSource(source,fetch,MAX_CATALOG_PDF_BYTES);
  const bytes=await boundedBytes(response,MAX_CATALOG_PDF_BYTES);
  pdf=await pdfjs.getDocument({data:bytes.slice()}).promise;
  if(pdf.numPages!==t.pages)throw Error("page count changed: expected "+t.pages+", actual "+pdf.numPages);
  let proposed=0,passed=0,read=0;const failures={},samples=[],near=[];
  for(let page=1;page<=pdf.numPages;page++){
   const p=await pdf.getPage(page);const raw=await p.getTextContent();const words=joinPriceParts(t.retailer,textItemsToOcrWords(raw.items).words);
   const dates={from:t.from,to:t.to};const layout=t.retailer==="lidl"?lidlLayout(words,page,dates):null;
   const rows=layout??extractLeafletCandidates(words,{pageNo:page,validFrom:t.from,validTo:t.to,retailer:t.retailer});
   if(t.retailer==="lidl")reviewLidlPage(words,rows,page,dates,!layout);
   proposed+=rows.length;read++;
   for(const c of rows){const v=verifyPrintedOffer(c,words,t.retailer,dates,rows);if(v.pass){passed++;if(samples.length<3)samples.push({page,name:c.product_name,price:c.price_sale,pack:c.pack_text,unit:c.price_per_unit});}else {for(const reason of v.reasons)failures[reason]=(failures[reason]??0)+1;if(v.reasons.length<=3&&near.length<3)near.push({page,name:c.product_name,price:c.price_sale,pack:c.pack_text,unit:c.price_per_unit,reason:v.reasons,source:c.source_text?.slice(0,240)});}}
   p.cleanup();
  }
  console.log("PRINTED_EDITION "+JSON.stringify({retailer:t.retailer,pages:read,proposed,passed,failures,samples,near}));
 }catch(e){console.log("PRINTED_EDITION "+JSON.stringify({retailer:t.retailer,expected_pages:t.pages,error:String(e?.message??e)}));}finally{await pdf?.destroy();}
}
for(let i=0;i<targets.length;i+=3)await Promise.all(targets.slice(i,i+3).map(examine));
