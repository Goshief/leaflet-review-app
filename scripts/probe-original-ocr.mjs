import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";

// Node's direct TypeScript runner needs the same extensionless relative import
// resolution Next uses for the existing OCR modules.
registerHooks({resolve(specifier, context, nextResolve) {
  try { return nextResolve(specifier, context); } catch (error) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier) &&
        error?.code === "ERR_MODULE_NOT_FOUND") return nextResolve(specifier + ".ts", context);
    throw error;
  }
}});
const {loadPdfDocument}=await import("../lib/pdf/render-pages-node.ts");
const {readFreeOcrPage}=await import("../lib/leaflet-review/free-ocr-page.ts");
const {extractLeafletCandidates}=await import("../lib/leaflet-review/extractor.ts");
const {isNonProductName}=await import("../lib/leaflet-review/approval-policy.ts");
const {findPriceAnchors}=await import("../lib/ocr/price-anchors.ts");
const {joinPriceParts}=await import("../lib/leaflet-review/price-parts.ts");
const {textItemsToOcrWords}=await import("../lib/pdf/text-words.ts");

const fixtures=[
 { retailer:"kaufland", url:"https://assets.leaflets.schwarz/leaflets/pdfs/01a28464-a687-7e0a-99aa-7309d5573602/Kaufland-21-12-2026-27-12-2026-00.pdf", pages:14, page:11, hash:"6b7a15cc7e12ab3d19c541ca8d3286d0a296baea85b1834d25e577ad6625c3cd", validFrom:"2026-12-21", validTo:"2026-12-27" },
 { retailer:"teta", url:"https://liveecpaperdmp.blob.core.windows.net/cms/Catalogs/32737/32737/dRjDPc/teta-letak-25-komplet.pdf", pages:25, page:2, hash:"60e50e67fd5165849ac1de81ab582501df1642c3d9ba23944ccfae13c62c106a", validFrom:"2026-12-03", validTo:"2026-12-28" }
];
const maxBytes=80*1024*1024;
async function original(url){
  const res=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(60000)});
  assert.ok(res.ok,"Original PDF unavailable: "+res.status);
  assert.ok(res.body,"PDF has no body");
  const reader=res.body.getReader();
  const chunks=[];let total=0;
  try { for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;assert.ok(total<=maxBytes,"PDF too large");chunks.push(value);} }
  finally {await reader.cancel().catch(()=>{});}
  const bytes=Buffer.concat(chunks,total);
  assert.equal(bytes.subarray(0,5).toString(),"%PDF-");
  return new Uint8Array(bytes);
}
const results=[];
await mkdir("ocr-source-results",{recursive:true});
for(const f of fixtures){
  const result={retailer:f.retailer,page:f.page,verifiedEdition:false,candidates:[],error:null};
  let doc;
  try{
    console.log("Fetching original",f.retailer,f.page);
    doc=await loadPdfDocument(await original(f.url));
    console.log("PDF opened",f.retailer,doc.numPages);
    assert.equal(doc.numPages,f.pages,"Edition page count changed");
    const first=await doc.getPage(1);
    const text=textItemsToOcrWords((await first.getTextContent()).items).text;
    assert.equal(createHash("sha256").update(text).digest("hex"),f.hash,"Edition first page changed");
    result.verifiedEdition=true;
    const page=await doc.getPage(f.page);
    console.log("Edition checked; invoking OCR",f.retailer,f.page);
    const words=await readFreeOcrPage(page);
    const extracted=extractLeafletCandidates(joinPriceParts(f.retailer,words),{pageNo:f.page,retailer:f.retailer,validFrom:f.validFrom,validTo:f.validTo});
    result.wordCount=words.length;
    // Existing OCR extraction runs in image pixels, not PDF point units. Compare
    // both geometries on the same recognized text; this does not change production.
    const viewport=page.getViewport({scale:1});
    const imageScale=2000/Math.max(viewport.width,viewport.height);
    const pixelWords=words.map(w=>({...w,x:w.x*imageScale,y:w.y*imageScale,w:w.w*imageScale,h:w.h*imageScale}));
    const pixelCandidates=extractLeafletCandidates(joinPriceParts(f.retailer,pixelWords),{pageNo:f.page,retailer:f.retailer,validFrom:f.validFrom,validTo:f.validTo});
    result.pixelGeometryCandidates=pixelCandidates.filter(r=>r.product_name&&!isNonProductName(r.product_name)&&r.price_sale&&r.source_bbox).map(r=>({name:r.product_name,price:r.price_sale,pack:r.pack_text,box:r.source_bbox,status:'quarantine'}));
    result.geometryDiagnostics={pdfAnchorCount:extracted.length,pixelAnchorCount:pixelCandidates.length,scale:imageScale,originalOcrPriceAnchorCount:findPriceAnchors(pixelWords).length,pdfPriceSamples:words.filter(w=>/\d[,.]\d{2}/.test(w.text)).map(w=>({text:w.text,height:Math.round(w.h*100)/100})).slice(0,40)};
    result.candidates=extracted.filter(r=>r.product_name&&!isNonProductName(r.product_name)&&r.price_sale&&r.source_bbox).map(r=>({name:r.product_name,price:r.price_sale,pack:r.pack_text,box:r.source_bbox,status:"quarantine"}));
    assert.ok(words.length,"OCR found no text");
    assert.ok(result.candidates.length,"OCR established no candidate blocks (manual source review is required)");
    assert.ok(result.candidates.every(r=>r.box.width>0&&r.box.height>0&&r.price>0));
  }catch(error){result.error=String(error?.message??error);}
  finally{await doc?.destroy();}
  results.push(result);
  console.log(JSON.stringify(result));
}
await writeFile("ocr-source-results/results.json",JSON.stringify(results,null,2));
console.log("Read-only source probe: no database calls, no approvals; visual validation remains mandatory.");
// The existing shared Tesseract worker is intended to live for the server
// lifetime. Exit only after saving the results so the CLI doesn't stay alive.
process.exit(results.every(r=>!r.error)?0:1);
