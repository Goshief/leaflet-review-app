import { createCanvas, DOMMatrix, ImageData, Path2D } from "@napi-rs/canvas";

export type RenderedPdfPage = {
  page_no: number;
  width: number;
  height: number;
  png: Uint8Array;
};

type CanvasAndContext = {
  canvas: ReturnType<typeof createCanvas>;
  context: ReturnType<ReturnType<typeof createCanvas>["getContext"]>;
};

class NapiCanvasFactory {
  create(width: number, height: number): CanvasAndContext {
    const canvas = createCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
    return { canvas: canvas as never, context: canvas.getContext("2d") };
  }
  reset(pair: CanvasAndContext, width: number, height: number) {
    pair.canvas.width = Math.max(1, Math.ceil(width));
    pair.canvas.height = Math.max(1, Math.ceil(height));
  }
  destroy(pair: CanvasAndContext) {
    pair.canvas.width = 0;
    pair.canvas.height = 0;
  }
}

async function loadPdfDocument(bytes: Uint8Array) {
  // PDF.js may resolve its own optional canvas version. Keep paths, image data
  // and the canvas factory from the same native module to avoid native crashes.
  Object.assign(globalThis, { DOMMatrix, ImageData, Path2D });
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  (globalThis as typeof globalThis & { pdfjsWorker?: unknown }).pdfjsWorker = {
    WorkerMessageHandler: worker.WorkerMessageHandler,
  };
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjs.getDocument({
    data: Uint8Array.from(bytes),
    CanvasFactory: NapiCanvasFactory,
    disableFontFace: true,
    isEvalSupported: false,
  } as never).promise;
}

function defaultRenderScale(): number {
  const raw = Number(process.env.LEAFLET_PDF_RENDER_SCALE ?? "0.65");
  if (!Number.isFinite(raw)) return 0.65;
  return Math.min(1, Math.max(0.5, raw));
}

/**
 * Server-side: PDF → one PNG per page. Does not extract products.
 *
 * Keep the production default deliberately low because page PNGs are temporary
 * parser/review artefacts and are the fastest-growing Supabase Storage class.
 * 0.65x uses roughly 42% of the pixels of a 1.0x render while keeping enough
 * detail for the OCR/vision pipeline in normal leaflet layouts.
 */
export async function renderPdfPagesToPng(
  bytes: Uint8Array,
  options?: { scale?: number },
): Promise<RenderedPdfPage[]> {
  const requestedScale = options?.scale ?? defaultRenderScale();
  const scale = Math.min(1, Math.max(0.5, requestedScale));
  const doc = await loadPdfDocument(bytes);
  try {
    const pages: RenderedPdfPage[] = [];
    for (let page_no = 1; page_no <= doc.numPages; page_no++) {
      const page = await doc.getPage(page_no);
      const viewport = page.getViewport({ scale });
      const width = Math.max(1, Math.ceil(viewport.width));
      const height = Math.max(1, Math.ceil(viewport.height));
      const canvas = createCanvas(width, height);
      const context = canvas.getContext("2d");
      await page.render({ canvasContext: context as never, viewport }).promise;
      pages.push({
        page_no,
        width,
        height,
        png: new Uint8Array(canvas.toBuffer("image/png")),
      });
    }
    return pages;
  } finally {
    await doc.destroy();
  }
}

export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  const doc = await loadPdfDocument(bytes);
  try {
    return doc.numPages;
  } finally {
    await doc.destroy();
  }
}

/** Bounded first-page JPEG for public cards; never renders every page. */
export async function renderPdfCover(bytes: Uint8Array): Promise<{ jpeg: Uint8Array; pageCount: number }> {
  const doc = await loadPdfDocument(bytes);
  try {
    const page = await doc.getPage(1);
    const original = page.getViewport({ scale: 1 });
    const scale = Math.min(1, Math.min(240 / original.width, 360 / original.height));
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
    await page.render({ canvasContext: canvas.getContext("2d") as never, viewport }).promise;
    return { jpeg: new Uint8Array(canvas.toBuffer("image/jpeg", 65)), pageCount: doc.numPages };
  } finally { await doc.destroy(); }
}

// PDFium preserves the transparent product artwork found on Lidl covers.
export async function renderReaderPages(bytes:Uint8Array,count:number,pending:Set<number>,
  save:(page:number,jpeg:Uint8Array)=>Promise<void>, options?:{verification?:boolean}){
  const {PDFiumLibrary}=await import("@hyzyla/pdfium");
  const lib=await PDFiumLibrary.init();
  try{
    const doc=await lib.loadDocument(Buffer.from(bytes));
    try{
      if(doc.getPageCount()!==count)throw new Error("Page count changed");
      let n=0;
      for(const page of doc.pages()){
        n++;
        if(!pending.has(n))continue;
        const size=page.getOriginalSize();
        if(size.originalWidth>1100||size.originalHeight>1400)throw new Error("Oversized PDF page");
        // Independent OCR needs legible superscript cents and unit text. Preserve the normal
        // ingestion size; only the bounded verification worker requests a lossless larger raster.
        const scale=options?.verification?Math.min(4.5,4000/Math.max(size.originalWidth,size.originalHeight)):2;
        const image=await page.render({scale,render:async ({width,height,data})=>{
          const canvas=createCanvas(width,height);
          const ctx=canvas.getContext("2d");
          const pixels=ctx.createImageData(width,height);
          pixels.data.set(data);
          ctx.putImageData(pixels,0,0);
          return options?.verification?canvas.toBuffer("image/png"):canvas.toBuffer("image/jpeg",85);
        }});
        await save(n,new Uint8Array(image.data));
      }
    }finally{doc.destroy();}
  }finally{lib.destroy();}
}
