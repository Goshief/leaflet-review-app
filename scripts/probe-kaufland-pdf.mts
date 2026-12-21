// Read-only comparison against an original Kaufland PDF. No Supabase connection or writes.
import {textItemsToOcrWords} from "../lib/pdf/text-words.ts";
import {extractLeafletCandidates} from "../lib/leaflet-review/extractor.ts";
import {joinPriceParts} from "../lib/leaflet-review/price-parts.ts";
import {WorkerMessageHandler} from "pdfjs-dist/legacy/build/pdf.worker.mjs";
(globalThis as typeof globalThis & {pdfjsWorker?:unknown}).pdfjsWorker={WorkerMessageHandler};
const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
const source=new URL(process.argv[2]??"");
if(source.protocol!=="https:"||source.hostname!=="assets.leaflets.schwarz"||!source.pathname.endsWith(".pdf"))throw new Error("Official Schwarz PDF URL required");
const response=await fetch(source,{redirect:"error",signal:AbortSignal.timeout(60000)});
if(!response.ok)throw new Error("PDF HTTP "+response.status);
const bytes=new Uint8Array(await response.arrayBuffer());
const doc=await pdfjs.getDocument({data:bytes}).promise;
try {
  let before=0,after=0,empty=0;
  for(let pageNo=1;pageNo<=doc.numPages;pageNo++){
    const page=await doc.getPage(pageNo);
    const {words,text}=textItemsToOcrWords((await page.getTextContent()).items);
    const input=joinPriceParts("kaufland",words), meta={pageNo,validFrom:null,validTo:null};
    const old=extractLeafletCandidates(input,meta);
    const next=extractLeafletCandidates(input,{...meta,retailer:"kaufland"});
    before+=old.length;after+=next.length;if(!next.length)empty++;
    console.log(JSON.stringify({pageNo,textLength:text.length,before:old.length,after:next.length,quarantined:next.filter(c=>c.status==="quarantine").length}));
    page.cleanup();
  }
  console.log(JSON.stringify({pages:doc.numPages,before,after,empty}));
}finally{await doc.destroy();}
