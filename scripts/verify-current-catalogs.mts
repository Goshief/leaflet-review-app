import {createHash} from "node:crypto";
import {getDocument} from "pdfjs-dist/legacy/build/pdf.mjs";
import {PDFiumLibrary} from "@hyzyla/pdfium";
import {createCanvas} from "@napi-rs/canvas";
import {createWorker,PSM} from "tesseract.js";
import {readFile} from "node:fs/promises";
import {pennyPdfSource} from "../lib/leaflet-review/penny-pdf-source.ts";
import {textItemsToOcrWords} from "../lib/pdf/text-words.ts";
import {findPennyProductBlocks} from "../lib/leaflet-review/penny-product-blocks.ts";
import {findRetailerPrintedBlocks,findKauflandRasterOnlyBlocks} from "../lib/leaflet-review/retailer-printed-blocks.ts";
import {mergeBlocks,otherPrintedBlocks} from "../lib/leaflet-review/printed-block-import.ts";
import {extractLeafletCandidates} from "../lib/leaflet-review/extractor.ts";
import {verifyPennyRasterPage} from "../lib/leaflet-review/printed-raster.ts";
type Doc={id:string;retailer_id:string;source_url:string;page_count:number|null;valid_from:string;valid_to:string};
const allFixtures=JSON.parse(await readFile(new URL("./current-catalog-fixtures.json",import.meta.url),"utf8")) as Doc[];
const retailerFilter=process.env.CATALOG_RETAILERS?.split(",").map(x=>x.trim()).filter(Boolean);
const fixtures=retailerFilter?.length?allFixtures.filter(x=>retailerFilter.includes(x.retailer_id)):allFixtures;
const maxPages=Number(process.env.CATALOG_MAX_PAGES??0);
let failedSources=0;
let failedQuality=0;
const allowed=new Set(["view.publitas.com","assets.leaflets.schwarz","files.rewe.co.at","www.rossmann.cz","gapi.globus.cz","liveecpaperdmp.blob.core.windows.net"]);
const max=75*1024*1024;
const hash=(v:Uint8Array|string)=>createHash("sha256").update(v).digest("hex");
const safe=(b:any,all:any[])=>!b.warnings.length&&!/(?:různé|vybrané|další)\s*(?:\|\s*)?druhy|[*]|(?:max\.?|nákup\/den|klub|kartou|při koupi|zdarma|online|outlet)/iu.test(b.name+" "+b.detail)&&!all.some(x=>x!==b&&(Math.abs(x.anchor.x-b.anchor.x)>.2||Math.abs(x.anchor.y-b.anchor.y)>.2)&&x.anchor.x>=b.box.x&&x.anchor.x<=b.box.x+b.box.width&&x.anchor.y>=b.box.y&&x.anchor.y<=b.box.y+b.box.height);
async function original(f:Doc){
 let url=new URL(f.retailer_id==="penny"?pennyPdfSource(f.source_url):f.source_url);
 for(let i=0;i<3;i++){
  if(url.protocol!=="https:"||!allowed.has(url.host)||url.username||url.password)throw Error("unsupported source");
  const res=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(45000)});
  if(res.status>=300&&res.status<400&&res.headers.get("location")){url=new URL(res.headers.get("location")!,url);continue;}
  if(!res.ok||!res.body)throw Error("source HTTP "+res.status);
  const chunks:Uint8Array[]=[];let n=0;for await(const part of res.body){n+=part.length;if(n>max)throw Error("source too large");chunks.push(part);}
  const bytes=Buffer.concat(chunks);if(bytes.subarray(0,5).toString()!=="%PDF-")throw Error("not PDF");return bytes;
 }throw Error("redirect limit");
}
const worker=await createWorker("ces+eng");await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,preserve_interword_spaces:"1"});
try{
 for(const f of fixtures){
  let pdf:Awaited<ReturnType<typeof getDocument>["promise"]>|undefined,lib:Awaited<ReturnType<typeof PDFiumLibrary.init>>|undefined,raster:Awaited<ReturnType<Awaited<ReturnType<typeof PDFiumLibrary.init>>["loadDocument"]>>|undefined;
  let found=0,checked=0,passed=0,priceAnchors=0,rasterOnly=0;
  try{
   const bytes=await original(f);const sha=hash(bytes);pdf=await getDocument({data:new Uint8Array(bytes),useSystemFonts:true}).promise;lib=await PDFiumLibrary.init();raster=await lib.loadDocument(bytes);
   if(pdf.numPages!==raster.getPageCount()||(f.page_count!=null&&pdf.numPages!==f.page_count))throw Error("page count changed");
   console.log("CATALOG_SOURCE",JSON.stringify([f.id,f.retailer_id,pdf.numPages,sha]));
   for(let p=1;p<=pdf.numPages&&(maxPages<=0||p<=maxPages);p++){
    const page=await pdf.getPage(p);const {words,text}=textItemsToOcrWords((await page.getTextContent()).items);const pageHash=hash(text);
    const generic=extractLeafletCandidates(words,{pageNo:p,validFrom:f.valid_from,validTo:f.valid_to,retailer:f.retailer_id});
    const standard=f.retailer_id==="penny"?findPennyProductBlocks(words):mergeBlocks(findRetailerPrintedBlocks(words),otherPrintedBlocks(generic,words));
    const fallback=f.retailer_id==="kaufland"?findKauflandRasterOnlyBlocks(words,standard):[];
    const b=[...standard,...fallback];rasterOnly+=fallback.length;
    const anchors=words.filter(w=>w.h>=12&&/^(?:Kč\s*)?\d{1,4}(?:[,.]\d{2}|,-)$/.test(w.text.trim()));priceAnchors+=anchors.length;
    console.log("CATALOG_PAGE_COVERAGE",JSON.stringify([f.id,p,anchors.length,standard.length,fallback.length,b.filter(x=>safe(x,b)).length]));found+=b.length;
    const blocks=b.filter(x=>safe(x,b));if(!blocks.length)continue;
    const rp=raster.getPage(p-1);let image:{width:number;height:number}|null=null;
    try{
     const {originalWidth:w,originalHeight:h}=rp.getOriginalSize();
     if(w<=0||h<=0||w>1600||h>1600)continue;
     await rp.render({scale:Math.min(4.5,4600/Math.max(w,h)),render:async({width,height,data})=>{const canvas=createCanvas(width,height);image=canvas;const ctx=canvas.getContext("2d");const pix=ctx.createImageData(width,height);pix.data.set(data);ctx.putImageData(pix,0,0);return new Uint8Array([0]);}});
     if(image){const results=await verifyPennyRasterPage(image,w,h,blocks,worker);checked+=results.length;
      for(const r of results.filter(x=>x.proof.pass)){if(r.block.unitPrice===null){console.log("CATALOG_RASTER_ONLY",JSON.stringify([f.id,p,r.block.name,r.block.anchor.raw]));continue;}if(/^(?:polotovaru|pouze|zdarma|akce|sleva|výrobek|produkt)$/iu.test(r.block.name.trim())){failedQuality++;console.log("CATALOG_BAD_NAME",JSON.stringify([f.id,p,r.block.name]));continue;}passed++;console.log("CATALOG_PASS",JSON.stringify([f.id,p,pageHash,sha,r.block,r.ocr,r.proof.priceMode]));}
     }
    }finally{rp.close();}
   }
   console.log("CATALOG_DONE",JSON.stringify([f.id,f.retailer_id,pdf.numPages,found,checked,passed]));
   console.log("CATALOG_COVERAGE",JSON.stringify([f.id,f.retailer_id,{priceAnchors,printedBlocks:found,rasterOnly,ocrChecked:checked,verified:passed,unmatchedPriceAnchors:Math.max(0,priceAnchors-found)}]));
   if(process.env.CATALOG_STRICT==="1"&&passed===0){failedQuality++;console.log("CATALOG_NO_VERIFIED_PRODUCTS",JSON.stringify([f.id,f.retailer_id]));}
  }catch(e){failedSources++;console.log("CATALOG_ERROR",JSON.stringify([f.id,f.retailer_id,String(e instanceof Error?e.message:e)]));}
  finally{raster?.destroy();lib?.destroy();await pdf?.destroy();}
 }
}finally{await worker.terminate();}

if(process.env.CATALOG_STRICT==="1"&&(failedSources>0||failedQuality>0||fixtures.length===0))process.exitCode=1;
