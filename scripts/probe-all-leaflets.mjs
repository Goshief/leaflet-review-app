// Temporary preview-only, read-only comparison. Public source files only, no database client.
import {registerHooks} from "node:module";
import {existsSync} from "node:fs";
const root=new URL("../",import.meta.url);
if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="fix/kaufland-price-coverage-20261221")process.exit(0);
registerHooks({resolve(specifier,ctx,next){
 if(specifier.startsWith("@/") || (specifier.startsWith(".") && ctx.parentURL?.startsWith(root.href+"lib/"))){
  const file=specifier.startsWith("@/")?new URL(specifier.slice(2),root):new URL(specifier,ctx.parentURL);
  if(file.href.startsWith(root.href+"lib/")&&existsSync(new URL(file.href+".ts")))return {url:file.href+".ts",shortCircuit:true};
 }return next(specifier,ctx);
}});
const {allowedCatalogDocument,readCatalogSource,boundedBytes,MAX_CATALOG_PDF_BYTES}=await import("../lib/leaflet-monitor/public-catalog.ts");
const {textItemsToOcrWords}=await import("../lib/pdf/text-words.ts");
const {joinPriceParts}=await import("../lib/leaflet-review/price-parts.ts");
const {extractLeafletCandidates}=await import("../lib/leaflet-review/extractor.ts");
const {lidlLayout}=await import("../lib/leaflet-review/lidl-layout.ts");
const worker=await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
globalThis.pdfjsWorker={WorkerMessageHandler:worker.WorkerMessageHandler};
const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
const editions=[
  {
    "retailer": "albert",
    "id": "3e42146c-f334-464b-b3ee-b06a136af65a",
    "source": "https://view.publitas.com/90263/3621412/pdfs/9a964d29-2f38-4be2-a778-12924c8ce26e.pdf",
    "from": "2026-12-21",
    "to": "2026-12-24"
  },
  {
    "retailer": "albert",
    "id": "5d703c68-13ba-4282-a086-738830750efb",
    "source": "https://view.publitas.com/90263/3621414/pdfs/31e15d18-6bec-4829-bc68-df27e04e97b8.pdf",
    "from": "2026-12-21",
    "to": "2026-12-24"
  },
  {
    "retailer": "billa",
    "id": "aa29959c-7be6-453a-aa5a-d708bd6f9781",
    "source": "https://view.publitas.com/64069/2700042/pdfs/f958bc46-316e-49a4-9cfc-7b9fb59f6c51.pdf",
    "from": "2026-12-16",
    "to": "2026-12-24"
  },
  {
    "retailer": "billa",
    "id": "7d7ea0a3-b356-49ab-80bd-6736dd5ac981",
    "source": "https://view.publitas.com/64069/2700042/pdfs/865be09f-3a84-4e1f-85a7-412f028d0203.pdf",
    "from": "2026-12-16",
    "to": "2026-12-24"
  },
  {
    "retailer": "globus",
    "id": "89525547-414d-446b-a8d1-2cd82f88691a",
    "source": "https://gapi.globus.cz/OnlineAsset/3/asset?assetID=536d3c85-214f-4ccc-9ca7-4f8a9201f43c",
    "from": "2026-12-09",
    "to": "2026-12-24"
  },
  {
    "retailer": "globus",
    "id": "23306f6a-2e66-4c17-ada7-93df8bfc0bd5",
    "source": "https://gapi.globus.cz/OnlineAsset/3/asset?assetID=96717f28-ef5b-42a8-b951-6f9422f42d3c",
    "from": "2026-12-09",
    "to": "2026-12-31"
  },
  {
    "retailer": "globus",
    "id": "1bf999f7-49a6-4193-a5b2-bd3fe26edab6",
    "source": "https://gapi.globus.cz/OnlineAsset/3/asset?assetID=4b003d50-3500-49dc-8165-5c99742f994d",
    "from": "2026-12-16",
    "to": "2026-12-24"
  },
  {
    "retailer": "globus",
    "id": "0bcdb3d6-6073-4091-bdda-0e95fd18e03a",
    "source": "https://gapi.globus.cz/OnlineAsset/3/asset?assetID=9047bc90-c379-4b94-a339-4dcb3981defe",
    "from": "2026-12-16",
    "to": "2026-12-24"
  },
  {
    "retailer": "globus",
    "id": "bfa66852-fd25-4a6f-ba0b-2e6395eee003",
    "source": "https://gapi.globus.cz/OnlineAsset/3/asset?assetID=2d8f765c-fc03-4dae-89aa-b9211510b856",
    "from": "2026-12-16",
    "to": "2026-12-24"
  },
  {
    "retailer": "kaufland",
    "id": "7a8fb708-4bb5-488a-b69a-a15eed2dac5b",
    "source": "https://assets.leaflets.schwarz/leaflets/pdfs/01a26133-bec3-7bd3-b99c-2cc484983cc0/Kaufland-21-12-2026-27-12-2026-00.pdf",
    "from": "2026-12-21",
    "to": "2026-12-27"
  },
  {
    "retailer": "kaufland",
    "id": "66c81cff-9ef4-443a-9fa3-2274ed2ae97f",
    "source": "https://assets.leaflets.schwarz/leaflets/pdfs/01a28464-a687-7e0a-99aa-7309d5573602/Kaufland-21-12-2026-27-12-2026-00.pdf",
    "from": "2026-12-21",
    "to": "2026-12-27"
  },
  {
    "retailer": "kaufland",
    "id": "70fe61e3-526a-4080-8360-e06fe8b46340",
    "source": "https://assets.leaflets.schwarz/leaflets/pdfs/01a1b1e4-77a0-7eac-8fe1-37fc5b370e2f/Kaufland-25-11-2026-24-12-2026-00.pdf",
    "from": "2026-11-25",
    "to": "2026-12-24"
  },
  {
    "retailer": "lidl",
    "id": "262028bf-03a7-4af5-9fd7-134734732f4f",
    "source": "https://assets.leaflets.schwarz/leaflets/pdfs/01a25efb-ec32-7974-a754-fa9f54239d92/Akcni-letak-OD-PONDELI-14-12-16-12-2026-00.pdf",
    "from": "2026-12-14",
    "to": "2026-12-24"
  },
  {
    "retailer": "lidl",
    "id": "d5222545-fb93-4449-a01b-e9e897c3973f",
    "source": "https://assets.leaflets.schwarz/leaflets/pdfs/01a28471-c0f0-74dc-a625-85a7542230b2/Akcni-letak-OD-PONDELI-21-12-27-12-2026-00.pdf",
    "from": "2026-12-21",
    "to": "2026-12-27"
  },
  {
    "retailer": "penny",
    "id": "668ab535-4645-45f1-8d24-551fe1548edb",
    "source": "https://files.rewe.co.at/PennyIntLeaflet/CZ/21_12_2026_va/",
    "from": "2026-12-21",
    "to": "2026-12-23"
  },
  {
    "retailer": "rossmann",
    "id": "c850fa57-287d-4509-941d-c6d42a7a7b35",
    "source": "https://www.rossmann.cz/obsah/-a108009--pdf-OsrQ2nqa/akcni-letak-ra51-2026-2?v=a536915",
    "from": "2026-12-16",
    "to": "2027-01-05"
  },
  {
    "retailer": "tesco",
    "id": "3b414150-abb2-4b7e-a85f-9e8dfbafa154",
    "source": "https://digitalcontent.api.tesco.com/v2/media/dotcom-cz/328f6075-9fdb-45fc-a19e-c250e4891731/20261212062013371_2026_P42_CZ_HM-CHM.pdf",
    "from": "2026-12-16",
    "to": "2026-12-24"
  },
  {
    "retailer": "tesco",
    "id": "16c8b3c7-fd71-42d2-9291-f695462ae8ea",
    "source": "https://digitalcontent.api.tesco.com/v2/media/dotcom-cz/9914d22e-0ead-4af4-8816-3f714833f05f/20261209234443321_2026_P42_CZ_SM.pdf",
    "from": "2026-12-16",
    "to": "2026-12-24"
  },
  {
    "retailer": "teta",
    "id": "7382cab0-dc94-43ef-a78d-617feb01f8b8",
    "source": "https://liveecpaperdmp.blob.core.windows.net/cms/Catalogs/32737/32737/dRjDPc/teta-letak-25-komplet.pdf",
    "from": "2026-12-03",
    "to": "2026-12-28"
  },
  {
    "retailer": "teta",
    "id": "aa69ed7b-b9b9-4a58-802f-c78b928cc3c8",
    "source": "https://liveecpaperdmp.blob.core.windows.net/cms/Catalogs/32713/32713/maqlib/teta-duhova-26-26-posun-data-1.pdf",
    "from": "2026-12-03",
    "to": "2026-12-28"
  }
];
const deadline=Date.now()+210000;
let nextIndex=0;
async function audit(edition){
 const {id,retailer,from,to}=edition;
 let source=edition.source;
 if(allowedCatalogDocument(retailer,source,"viewer")){
   const u=new URL(source),match=u.pathname.match(/^\/PennyIntLeaflet\/CZ\/(\d\d_\d\d_20\d\d)_v[a-z]\/?$/);
   if(!match)throw new Error("unsupported viewer");
   source=u.origin+u.pathname.replace(/\/$/,"")+"/files/assets/common/downloads/"+match[1]+".pdf";
 }
 if(!allowedCatalogDocument(retailer,source))throw new Error("source not allowed");
 const read=(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(20000)});
 const response=await readCatalogSource(source,read,MAX_CATALOG_PDF_BYTES);
 const bytes=await boundedBytes(response,MAX_CATALOG_PDF_BYTES);
 if(new TextDecoder().decode(bytes.subarray(0,5))!=="%PDF-")throw new Error("not PDF");
 const doc=await pdfjs.getDocument({data:bytes}).promise;
 try{
  let before=0,after=0,named=0,quarantine=0,empty=0,emptyWithPrices=0;
  let coverage=[],samples=[];
  for(let pageNo=1;pageNo<=doc.numPages;pageNo++){
   if(Date.now()>deadline)throw new Error("time budget exceeded");
   const page=await doc.getPage(pageNo);
   const {words,text}=textItemsToOcrWords((await page.getTextContent()).items);
   const input=joinPriceParts(retailer,words),meta={pageNo,validFrom:from,validTo:to};
   const layout=retailer==="lidl"?lidlLayout(input,pageNo,{from,to}):null;
   const old=layout??extractLeafletCandidates(input,meta);
   const newer=layout??extractLeafletCandidates(input,{...meta,retailer});
   before+=old.length;after+=newer.length;named+=newer.filter(c=>c.product_name).length;
   quarantine+=newer.filter(c=>c.status==="quarantine").length;
   if(!newer.length){empty++;if(/\d{1,4}[,.]\d{2}/.test(text))emptyWithPrices++;}
   coverage.push([pageNo,old.length,newer.length]);
   if(retailer==="kaufland" && !old.length && samples.length<3){
    samples.push({page:pageNo,runs:input.filter(w=>/^[\d,.]+$/.test(w.text)&&w.h>=10).slice(0,30).map(w=>[w.text,Math.round(w.x),Math.round(w.y),Math.round(w.w),Math.round(w.h)])});
   }
   page.cleanup();
  }
  console.log("LEAFLET_AUDIT "+JSON.stringify({id,retailer,pages:doc.numPages,before,after,named,quarantine,empty,emptyWithPrices,coverage,samples}));
 }finally{await doc.destroy();}
}
await Promise.all(Array.from({length:3},async()=>{
 while(nextIndex<editions.length && Date.now()<deadline){
  const edition=editions[nextIndex++];
  try{await audit(edition)}catch(error){console.log("LEAFLET_AUDIT "+JSON.stringify({id:edition.id,retailer:edition.retailer,error:String(error.message??error).slice(0,300),cause:error.cause?.code??null}));}
 }
}));
console.log("LEAFLET_AUDIT_FINISH "+JSON.stringify({attempted:nextIndex,total:editions.length}));
