import { renderReaderPages } from "../pdf/render-pages-node";
import { extractWordsFromImageBuffer } from "../ocr/tesseract-extract";
import { extractWordsFromLeafletImageBuffer } from "../ocr/tiled-extract";
import { rasterWordsToPdf } from "./independent-verification";
import sharp from "sharp";

/** Use the existing PDFium renderer and local Czech Tesseract; no paid AI. */
export async function readPdfPageImageWords(
  bytes: Uint8Array, pageCount: number, pageNo: number, view: number[], tiled: boolean,
) {
  let words: ReturnType<typeof rasterWordsToPdf> | null = null;
  await renderReaderPages(bytes, pageCount, new Set([pageNo]), async (_page, jpeg) => {
    const buffer = Buffer.from(jpeg);
    const { width, height } = await sharp(buffer).metadata();
    if (!width || !height) throw new Error("Missing OCR image dimensions");
    const raster = tiled
      ? await extractWordsFromLeafletImageBuffer(buffer)
      : await extractWordsFromImageBuffer(buffer);
    words = rasterWordsToPdf(raster, width, height, view);
  }, {verification:true});
  if (words === null) throw new Error("Missing OCR page");
  return words as ReturnType<typeof rasterWordsToPdf>;
}
