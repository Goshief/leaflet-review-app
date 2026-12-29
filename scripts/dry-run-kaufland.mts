/**
 * Read-only Kaufland PDF text-layer segmentation probe.
 * Usage: node --experimental-strip-types scripts/dry-run-kaufland.mts --leaflet-id 2e14c8ea
 * Optional: --page 1 --json ; environment: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 * No inserts, updates, RPCs, approvals, or calls to production processing queues.
 * Structural checks are NOT independent raster/OCR printed verification.
 */
import {createClient} from "@supabase/supabase-js";
import {WorkerMessageHandler} from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import {textItemsToOcrWords} from "../lib/pdf/text-words.ts";
import {joinPriceParts} from "../lib/leaflet-review/price-parts.ts";
import {extractLeafletCandidates,EXTRACTOR_VERSION,kauflandNameIsAmbiguous} from "../lib/leaflet-review/extractor.ts";

const argv=process.argv.slice(2);
function option(flag:string){const i=argv.indexOf(flag);return i<0?null:argv[i+1]??null;}
const prefix=option("--leaflet-id");
const pageArg=option("--page");
const pageNo=pageArg==null?1:Number(pageArg);
if(!prefix||!/^[a-f0-9]{8}(?:-[a-f0-9-]{1,28})?$/i.test(prefix)||!Number.isInteger(pageNo)||pageNo<1){
  console.error("Usage: node --experimental-strip-types scripts/dry-run-kaufland.mts --leaflet-id <uuid-or-prefix> [--page 1] [--json]");
  process.exitCode=2;
}else{
  const url=process.env.SUPABASE_URL??process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key)throw Error("SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY required");
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const leafletId=prefix.toLowerCase()==="2e14c8ea"?"2e14c8ea-82d7-4d88-b0a5-b40fdb046c96":prefix;
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(leafletId))throw Error("Use a full UUID (or the known prefix 2e14c8ea)");
  const {data:matches,error:lookupError}=await db.from("leaflet_documents")
    .select("id,retailer_id,storage_bucket,storage_path,valid_from,valid_to")
    .eq("id",leafletId).limit(2);
  if(lookupError)throw Error("Document lookup failed: "+lookupError.message);
  if(matches?.length!==1||matches[0]?.retailer_id!=="kaufland")throw Error("Expected exactly one Kaufland leaflet matching "+prefix);
  const doc=matches[0];
  if(!doc.storage_bucket||!doc.storage_path)throw Error("Leaflet PDF not available in storage");
  const {data:blob,error:downloadError}=await db.storage.from(doc.storage_bucket).download(doc.storage_path);
  if(downloadError||!blob)throw Error("PDF download failed: "+(downloadError?.message??"no data"));
  const bytes=new Uint8Array(await blob.arrayBuffer());
  if(new TextDecoder().decode(bytes.subarray(0,5))!=="%PDF-")throw Error("Stored document is not a PDF");
  (globalThis as typeof globalThis & {pdfjsWorker?:unknown}).pdfjsWorker={WorkerMessageHandler};
  const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf=await pdfjs.getDocument({data:bytes}).promise;
  try{
    if(pageNo>pdf.numPages)throw Error("Page out of range");
    const page=await pdf.getPage(pageNo);
    try{
      const {words,text}=textItemsToOcrWords((await page.getTextContent()).items);
      const candidates=extractLeafletCandidates(joinPriceParts("kaufland",words),{
        pageNo,validFrom:doc.valid_from??null,validTo:doc.valid_to??null,retailer:"kaufland"
      });
      const items=candidates.map(c=>{
        const name=String(c.product_name??"").trim();
        const validName=name.length>=3&&!kauflandNameIsAmbiguous(name);
        const validPrice=typeof c.price_sale==="number"&&Number.isFinite(c.price_sale)&&c.price_sale>0;
        const validPack=typeof c.pack_qty==="number"&&c.pack_qty>0&&
          typeof c.pack_unit_qty==="number"&&c.pack_unit_qty>0&&!!c.pack_unit?.trim();
        return {key:c.candidate_key,status:c.status,name:c.product_name,price:c.price_sale,
          pack:c.pack_text,validName,validPrice,validPack,complete:validName&&validPrice&&validPack,
          bbox:c.source_bbox,segmentation:c.extraction_payload?.segmentation??null,
          reviewReason:c.review_reason};
      });
      const count=(fn:(x:typeof items[number])=>boolean)=>items.filter(fn).length;
      const result={
        mode:"read-only-text-layer-dry-run",leafletId:doc.id,page:pageNo,pdfPages:pdf.numPages,
        extractorVersion:EXTRACTOR_VERSION,wordCount:words.length,textLength:text.length,
        counts:{total:items.length,unreviewed:count(x=>x.status==="unreviewed"),
          quarantine:count(x=>x.status==="quarantine"),validName:count(x=>x.validName),
          validPrice:count(x=>x.validPrice),validPack:count(x=>x.validPack),
          complete:count(x=>x.complete),withBBox:count(x=>x.bbox!==null)},
        verification:{type:"structural-text-layer-only",rasterOcrVerified:false,
          databaseCompared:false,approvedCreated:0,databaseWrites:0},
        candidates:items
      };
      console.log(JSON.stringify(result,null,argv.includes("--json")?2:2));
    }finally{page.cleanup();}
  }finally{await pdf.destroy();}
}
