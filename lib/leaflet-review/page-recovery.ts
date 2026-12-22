import type { OcrWord } from "../ocr/types.ts";
import { extractLeafletCandidates, type ExtractedCandidate } from "./extractor.ts";
import { canAppendEvidence } from "./recovery-evidence.ts";

type Meta = Parameters<typeof extractLeafletCandidates>[1];
type EvidenceRow = Parameters<typeof canAppendEvidence>[0];

export function recoverUncoveredCandidates(
  words: OcrWord[],
  meta: Meta,
  occupied: EvidenceRow[],
  source: "pdf_text" | "image_ocr",
): ExtractedCandidate[] {
  const recovered: ExtractedCandidate[] = [];
  for (const candidate of extractLeafletCandidates(words, { ...meta, recovery: true })) {
    // Smaller labels can be regular or unit prices. They are proposals only;
    // a known (even rejected) price location must never be replaced.
    if (!candidate.product_name || candidate.price_sale == null ||
        !canAppendEvidence(candidate, [...occupied, ...recovered], true)) continue;
    const field_evidence = Object.fromEntries(Object.entries(candidate.field_evidence).map(
      ([key, value]) => [key, source === "image_ocr" && value && typeof value === "object"
        ? { ...value, source: "image_ocr" } : value],
    ));
    recovered.push({
      ...candidate,
      candidate_key: candidate.candidate_key.replace(/^p\d+-/, `p${meta.pageNo}-${source}-rescue-`),
      field_evidence,
      extraction_payload: { ...candidate.extraction_payload, recovery_source: source },
      extractor_version: source === "image_ocr" ? "local-image-ocr-recovery-v1" : "small-price-recovery-v1",
      status: "quarantine",
      confidence: Math.min(candidate.confidence ?? 0, 0.35),
      review_reason: "Druhé čtení: ověř produkt, cenu, balení a podmínky akce podle originálu.",
    });
  }
  return recovered;
}

/** Convert top-left raster coordinates to the original unrotated PDF's space. */
export function rasterWordsToPdf(
  words: OcrWord[], width: number, height: number, view: number[],
): OcrWord[] {
  if (view.length !== 4 || !view.every(Number.isFinite) || !Number.isFinite(width) ||
      !Number.isFinite(height) || width <= 0 || height <= 0) throw new Error("Invalid OCR page geometry");
  const [x0, y0, x1, y1] = view as [number, number, number, number];
  const sx = (x1 - x0) / width, sy = (y1 - y0) / height;
  if (sx <= 0 || sy <= 0) throw new Error("Invalid OCR PDF bounds");
  return words.filter(w => [w.x, w.y, w.w, w.h].every(Number.isFinite) &&
    w.x >= 0 && w.y >= 0 && w.w > 0 && w.h > 0 &&
    w.x + w.w <= width + 1 && w.y + w.h <= height + 1).map(w => ({
    ...w, x: x0 + w.x * sx, y: y1 - (w.y + w.h) * sy, w: w.w * sx, h: w.h * sy,
  }));
}
