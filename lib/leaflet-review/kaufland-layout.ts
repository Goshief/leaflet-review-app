import type { OcrWord } from "../ocr/types.ts";
import { extractLeafletCandidates, type ExtractedCandidate } from "./extractor.ts";

type Box = { x: number; y: number; width: number; height: number };
const normalized = (name: string | null) =>
  (name ?? "").normalize("NFC").toLocaleLowerCase("cs").replace(/\s+/g, " ").trim();

function nameBox(candidate: ExtractedCandidate): Box | null {
  const evidence = candidate.field_evidence?.product_name as { bbox?: Box } | undefined;
  const b = evidence?.bbox;
  return b && [b.x, b.y, b.width, b.height].every(Number.isFinite) &&
    b.width > 0 && b.height > 0 ? b : null;
}

function overlap(a: Box, b: Box): number {
  const x = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return x * y / Math.max(1, Math.min(a.width * a.height, b.width * b.height));
}

function distance(a: Box, b: Box): number {
  return Math.hypot(
    a.x + a.width / 2 - b.x - b.width / 2,
    a.y + a.height / 2 - b.y - b.height / 2
  );
}

/**
 * Kaufland uses repeated prices and sometimes repeated product names.
 * Quarantine only when the SAME name evidence is claimed by two offers, or
 * its position clearly belongs to another offer. Never reject solely by text.
 */
export function kauflandLayout(
  words: OcrWord[],
  pageNo: number,
  dates: { from: string | null; to: string | null }
): ExtractedCandidate[] {
  const candidates = extractLeafletCandidates(words, {
    pageNo, validFrom: dates.from, validTo: dates.to, retailer: "kaufland"
  });

  for (const candidate of candidates) {
    const name = normalized(candidate.product_name);
    const box = nameBox(candidate);
    const own = candidate.source_bbox;
    if (!name || !box || !own) continue;

    const sharedEvidence = candidates.some(other =>
      other !== candidate &&
      normalized(other.product_name) === name &&
      !!nameBox(other) &&
      overlap(box, nameBox(other)!) > 0.6
    );

    const selfDistance = distance(box, own);
    const belongsToOther = candidates.some(other => {
      if (other === candidate || !other.source_bbox) return false;
      // Do not compare overlapping offer boxes: their centers are not
      // independent evidence of which price owns a text fragment.
      if (overlap(own, other.source_bbox) > 0.35) return false;
      return distance(box, other.source_bbox) + 16 < selfDistance;
    });

    if (sharedEvidence || belongsToOther) {
      candidate.product_name = null;
      candidate.status = "quarantine";
      candidate.review_reason =
        "Kaufland: název je sdílený mezi nabídkami nebo geometricky patří jiné nabídce.";
      candidate.extraction_payload = {
        ...candidate.extraction_payload,
        kaufland_layout_conflict: true
      };
    }
  }
  return candidates;
}
