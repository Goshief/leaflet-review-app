import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { pennyPdfSource } from "../lib/leaflet-review/penny-pdf-source.ts";
import { textItemsToOcrWords } from "../lib/pdf/text-words.ts";

// Read-only reproducible geometry audit. No database or AI API access.
// Usage: node --experimental-strip-types scripts/probe-penny-layout.mts <official viewer URL or local PDF> 1 23
const [source, ...requested] = process.argv.slice(2);
if (!source || requested.length < 1 || requested.length > 4) throw Error("Specify a PDF and 1–4 page numbers");
const numbers = requested.map(Number);
if (numbers.some(n => !Number.isInteger(n) || n < 1 || n > 80)) throw Error("Invalid page number");
const limit = 75 * 1024 * 1024;
let bytes: Uint8Array;
if (/^https?:/i.test(source)) {
  const response = await fetch(pennyPdfSource(source), { redirect: "error", signal: AbortSignal.timeout(45000) });
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > limit) throw Error("PDF unavailable");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw Error("PDF exceeds size limit");
    chunks.push(chunk);
  }
  bytes = new Uint8Array(Buffer.concat(chunks));
} else {
  bytes = new Uint8Array(await readFile(source));
}
if (bytes.length > limit || Buffer.from(bytes.subarray(0,5)).toString() !== "%PDF-") throw Error("Invalid PDF");
const pdfHash = createHash("sha256").update(bytes).digest("hex");
const doc = await getDocument({ data: bytes, useSystemFonts: true }).promise;
try {
  console.log("PENNY_PROBE", JSON.stringify({ sha256: pdfHash, pages: doc.numPages }));
  for (const n of numbers) {
    if (n > doc.numPages) throw Error("Page out of range");
    const page = await doc.getPage(n);
    const { words, text } = textItemsToOcrWords((await page.getTextContent()).items);
    if (words.length > 1000) throw Error("Page text budget exceeded");
    const round = (v: number) => Math.round(v * 10) / 10;
    console.log("PENNY_PAGE", JSON.stringify({ n, view: page.view, textHash: createHash("sha256").update(text).digest("hex"), count: words.length }));
    for (const w of words) console.log("PENNY_WORD", JSON.stringify([n, w.text, round(w.x), round(w.y), round(w.w), round(w.h)]));
  }
} finally { await doc.destroy(); }
