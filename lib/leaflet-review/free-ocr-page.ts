import type { PDFPageProxy } from "pdfjs-dist";
import { ocrPdfWords } from "./ocr-pdf-coordinates.ts";

/** The existing free, tiled Tesseract reader; no network vision API or database writes. */
export async function readFreeOcrPage(pdfPage: PDFPageProxy) {
  if(pdfPage.rotate!==0)throw new Error("OCR recovery requires an unrotated page");
  const original=pdfPage.getViewport({scale:1});
  const scale=2000/Math.max(original.width,original.height);
  const viewport=pdfPage.getViewport({scale});
  const {createCanvas}=await import("@napi-rs/canvas");
  const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
  await pdfPage.render({canvasContext:canvas.getContext("2d") as never,viewport}).promise;
  const {extractWordsFromLeafletImageBuffer}=await import("../ocr/tiled-extract.ts");
  const words=ocrPdfWords(await extractWordsFromLeafletImageBuffer(canvas.toBuffer("image/png"),{columns:2,rows:2,overlap:48,scale:1.3}),viewport);
  return words;
}
