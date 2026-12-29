import {getDocument,OPS} from "pdfjs-dist/legacy/build/pdf.mjs";
import {pennyPdfSource} from "../lib/leaflet-review/penny-pdf-source.ts";
import {sourceProductFrames,contains,uniqueFrame} from "../lib/leaflet-review/product-frames.ts";
import {textItemsToOcrWords} from "../lib/pdf/text-words.ts";
import {findPennyProductBlocks} from "../lib/leaflet-review/penny-product-blocks.ts";
import assert from "node:assert/strict";
const response=await fetch(pennyPdfSource("https://files.rewe.co.at/PennyIntLeaflet/CZ/27_12_2026_silvestr_qpalym/"),{signal:AbortSignal.timeout(45000)});if(!response.ok)throw Error("HTTP "+response.status);
const d=await getDocument({data:new Uint8Array(await response.arrayBuffer())}).promise;let total=0,isolated=0,global=0,coverage=0;
for(let n=1;n<=d.numPages;n++){const page=await d.getPage(n);const frames=sourceProductFrames(await page.getOperatorList(),OPS,page.view);const {words}=textItemsToOcrWords((await page.getTextContent()).items);const all=findPennyProductBlocks(words);const exact=frames.flatMap(f=>findPennyProductBlocks(words.filter(w=>contains(f,{x:w.x,y:w.y,width:w.w,height:w.h}))));total+=frames.length;global+=all.length;isolated+=exact.length;if(frames.length)coverage++;
if(n===4){const box={x:200.239,y:434.948,width:67.259832,height:26.3672},anchor={x:242.446,y:443.608};const frame=uniqueFrame(frames,box,anchor,[]);console.log("FRAME_PAGE4",JSON.stringify({count:frames.length,frame,global:all.length,isolated:exact.length}));assert.ok(frame&&Math.abs(frame.x-196.2)<.5&&Math.abs(frame.height-117.6)<.5,"actual product tile must be detected");}}
console.log("FRAME_EDITION",JSON.stringify({pages:d.numPages,pagesWithFrames:coverage,frames:total,global,isolated}));await d.destroy();