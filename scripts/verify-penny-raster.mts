import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFiumLibrary } from "@hyzyla/pdfium";
import { createCanvas } from "@napi-rs/canvas";
import { createWorker, PSM } from "tesseract.js";
import { pennyPdfSource } from "../lib/leaflet-review/penny-pdf-source.ts";
import { textItemsToOcrWords } from "../lib/pdf/text-words.ts";
import { findPennyProductBlocks } from "../lib/leaflet-review/penny-product-blocks.ts";
import { verifyPennyRasterPage } from "../lib/leaflet-review/printed-raster.ts";

const [source,hash]=process.argv.slice(2);
if(!source||!hash||!/^[a-f0-9]{64}$/.test(hash))throw Error("Provide verified edition");
const max=75*1024*1024;
let bytes:Buffer;
if(source.startsWith("https:")){
 const res=await fetch(pennyPdfSource(source),{redirect:"error",signal:AbortSignal.timeout(60000)});
 if(!res.ok||!res.body)throw Error("Source unavailable");let n=0;const chunks:Uint8Array[]=[];
 for await(const part of res.body){n+=part.length;if(n>max)throw Error("PDF too large");chunks.push(part);}bytes=Buffer.concat(chunks);
}else bytes=await readFile(source);
if(createHash("sha256").update(bytes).digest("hex")!==hash)throw Error("Edition changed");
const pdf=await getDocument({data:new Uint8Array(bytes),useSystemFonts:true}).promise;
const lib=await PDFiumLibrary.init();const raster=await lib.loadDocument(bytes);
let worker:Awaited<ReturnType<typeof createWorker>>|undefined;
try{
 worker=await createWorker("ces+eng");await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,preserve_interword_spaces:"1"});
 let index=0,passed=0,checked=0;
 for(const rp of raster.pages()){
  index++;const page=await pdf.getPage(index);const {words,text}=textItemsToOcrWords((await page.getTextContent()).items);
  const blocks=findPennyProductBlocks(words);if(!blocks.some(b=>!b.warnings.length)){console.log("RASTER_PAGE",index,0,0);continue;}
  const {originalWidth:w,originalHeight:h}=rp.getOriginalSize();
  let canvas:ReturnType<typeof createCanvas>|null=null;
  await rp.render({scale:4.5,render:async({width,height,data})=>{
    canvas=createCanvas(width,height);const ctx=canvas.getContext("2d");const pixels=ctx.createImageData(width,height);pixels.data.set(data);ctx.putImageData(pixels,0,0);
    return new Uint8Array([0]);
  }});
  if(!canvas)throw Error("No rendered page"); 
  const outcomes=await verifyPennyRasterPage(canvas,w,h,blocks,worker);
  const pageHash=createHash("sha256").update(text).digest("hex");
  checked+=outcomes.length;
  if(index===1)console.log("RASTER_DEBUG",JSON.stringify(outcomes.map(x=>[x.block.name,x.block.packText,x.block.sale,x.proof,x.ocr])));
  for(const item of outcomes.filter(x=>x.proof.pass)){passed++;console.log("RASTER_PASS",JSON.stringify([index,pageHash,item.block.anchor,item.ocr]));}
  console.log("RASTER_PAGE",index,outcomes.length,outcomes.filter(x=>x.proof.pass).length);
 }
 console.log("RASTER_TOTAL",JSON.stringify({checked,passed,pages:pdf.numPages,sha256:hash}));
}finally{await worker?.terminate();raster.destroy();lib.destroy();await pdf.destroy();}
