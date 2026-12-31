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

    const priceEvidence = candidate.field_evidence?.price_sale as { bbox?: Box } | undefined;
    const ownPrice = priceEvidence?.bbox;
    if (!ownPrice) continue;
    const selfDistance = distance(box, ownPrice);
    const belongsToOther = candidates.some(other => {
      if (other === candidate) return false;
      const otherPrice = (other.field_evidence?.price_sale as {bbox?: Box} | undefined)?.bbox;
      if (!otherPrice || overlap(ownPrice, otherPrice) > 0.35) return false;
      // Only a clearly closer price with a distinct text region is a conflict.
      return distance(box, otherPrice) + Math.max(16, box.height * 1.5) < selfDistance;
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
  return reviewKauflandPage(words, candidates, pageNo, dates);
}

/** Page-level audit: retain every unclaimed large price for human review. */
export function reviewKauflandPage(words: OcrWord[], rows: ExtractedCandidate[], pageNo: number,
  dates: {from:string|null;to:string|null}): ExtractedCandidate[] {
  const prices = words.filter(w => w.h >= 18 && /^\d{1,4}[,.](?:\d{2}|-)$/.test(w.text.normalize('NFKC')));
  for (const w of prices) {
    const value = Number(w.text.replace(',', '.').replace(',-', '.00'));
    if (!(value > 0 && value < 10000)) continue;
    const matched = rows.some(row => {
      const e = row.field_evidence?.price_sale as {bbox?: Box} | undefined;
      const b = e?.bbox;
      return !!b && Math.abs(b.x-w.x) < Math.max(8,w.w*.25) &&
        Math.abs(b.y-w.y) < Math.max(8,w.h*.25) && row.price_sale === value;
    });
    if (matched) continue;
    // Do not promote unverified numbers to offers: preserve as a quarantined price.
    const box: Box = {x:w.x,y:w.y,width:w.w,height:w.h};
    rows.push({
      candidate_key:`p${pageNo}-kaufland-unmatched-${Math.round(w.x)}-${Math.round(w.y)}`,
      page_no:pageNo,source_bbox:box,source_text:w.text,product_name:null,brand:null,variant:null,
      pack_qty:null,pack_unit:null,pack_unit_qty:null,pack_text:null,price_sale:value,
      price_standard:null,price_loyalty:null,price_without_loyalty:null,price_per_unit:null,
      price_per_unit_unit:null,leaflet_valid_from:dates.from,leaflet_valid_to:dates.to,
      item_valid_from:null,item_valid_to:null,loyalty_required:null,promo_label:null,
      promo_condition:null,minimum_quantity:null,
      field_evidence:{price_sale:{raw_text:w.text,bbox:box,source:'pdf_text'}},
      extraction_payload:{layout:'kaufland-unmatched',requires_price_classification:true},
      extractor_version:'kaufland-page-review-v1',confidence:.1,status:'quarantine',
      review_reason:'Nepřiřazená cenovka: ověřit, zda nejde o běžnou nebo jednotkovou cenu.'
    });
  }
  return rows;
}

