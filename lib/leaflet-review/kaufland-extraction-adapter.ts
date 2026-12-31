import type { OcrWord } from "../ocr/types.ts";

/** Extraction-only Kaufland helpers. No approval or publishing decisions. */
const CODE = /\bS\d+-CZ-KW\d+-LFT-\d+_TS-\d{4}-\d{2}\b/giu;
const INVALID = /^(?:KUPTE\s+PŘEPRAVKU|AKCE|POUZE|RŮZNÉ\s+DRUHY(?:\s+(?:AKCE|POUZE))?)$/iu;
const XTRA = /\b(?:KAUFLAND\s+CARD\s+)?XTRA\b/iu;
const LIMIT = /(?:^|[^\p{L}\p{N}])(?:MAX\.?|MAXIMÁLNĚ|MAXIMALNE|LIMIT)\s*(\d+)\s*(?:KS|KUSŮ|KUSU|BALENÍ|BALENI|KG|L)(?![\p{L}\p{N}])/iu;
const SECONDARY = /\b(?:BĚŽNÁ\s+CENA|PŮVODNÍ\s+CENA|CENA\s+ZA|1\s*KG|100\s*G|1\s*L|100\s*ML)\b/iu;
const money = (s: string) => {
  const m = s.trim().match(/^(\d{1,4})(?:[,.](\d{2})|,-)$/);
  if (!m) return null;
  const n = Number(m[1]) + Number(m[2] ?? "0") / 100;
  return n > 0 && n < 10000 ? n : null;
};
/** V51 marketing-copy rejection, limited to Kaufland extraction names. */
const V51_NOISE = /\b(?:NABÍDKA\s+PLATÍ|OD\s+(?:PONDĚLÍ|ÚTERÝ|STŘEDY|ČTVRTKA|PÁTKU)|ROZŠÍŘENÁ\s+NABÍDKA|KUPTE\s+(?:BALENÍ|PŘEPRAVKU)|LZE\s+LIBOVOLNĚ\s+KOMBINOVAT|PLATNOST\s+LETÁKU|DĚKUJEME\s+ZA\s+NÁKUP|SUPERKAUF|MULTIKAUF)(?=\s|$|[.,:;!?])/iu;
const V51_FRAGMENT = /^(?:A\s+ZELENINOU|BEZ\s+LEPKU|OBSAH\s+MASA(?:\s+\d+\s*%)?|SAMOOBSLUŽNÝ|XXL(?:\s+XXL)?|PULTOVÝ\s+PRODEJ)$/iu;
const V51_DATE = /^(?:NABÍDKA\s+PLATÍ\s*:\s*)?(?:OD\s+)?\d{1,2}\.\s*\d{1,2}\.\s*(?:20\d{2})?\s*(?:DO|[-–])\s*\d{1,2}\.\s*\d{1,2}\.\s*20\d{2}$/iu;
/** Product descriptors are separate evidence, never standalone product names. */
export function kauflandProductDescriptors(raw: string | null): string[] {
  const s = (raw ?? "").normalize("NFC").toUpperCase();
  const result: string[] = [];
  if (/\bPULTOVÝ\s+PRODEJ\b/u.test(s)) result.push("PULTOVÝ PRODEJ");
  if (/(?:^|[^\p{L}])(?:X\s+)?XXL(?:\s+XL)?(?=$|[^\p{L}])/u.test(s)) result.push("XXL / XL");
  return result;
}
/** Reject contaminated product identity instead of silently turning an OCR collage into a product. */
export function kauflandNameIsContaminated(raw: string | null): boolean {
  const s = (raw ?? "").normalize("NFC").trim();
  if (!s) return true;
  if (/(?:\\bAKCE\\b[\\s\\W]*){2,}/iu.test(s)) return true;
  if (/(?:\\bPOUZE\\b[\\s\\W]*){2,}/iu.test(s)) return true;
  if (/\\bPULTOVÝ\\s+PRODEJ\\b/iu.test(s)) return true;
  if (/(?:^|\\s)(?:AKCE|POUZE)(?=\\s|$)/iu.test(s)) return true;
  if (/(?:^|\\s)(?:-\\s*){2,}/u.test(s)) return true;
  return V51_NOISE.test(s) || V51_FRAGMENT.test(s) || V51_DATE.test(s);
}
export function sanitizeKauflandName(raw: string | null): string | null {
  // Reject the whole contaminated name. Original OCR remains in source_text and
  // extraction_payload for review; do not guess which fragments belong together.
  if (kauflandNameIsContaminated(raw)) return null;
  const cleaned = (raw ?? "").replace(CODE, " ").replace(/\\s+/gu, " ").trim();
  return cleaned && !INVALID.test(cleaned) && !kauflandNameIsContaminated(cleaned) ? cleaned : null;
}
export function kauflandPromoEvidence(sourceText: string | null) {
  const raw = sourceText ?? "";
  const limit = raw.match(LIMIT);
  return { xtraMarkerPresent: XTRA.test(raw), purchaseLimit: limit ? Number(limit[1]) : null,
    rawLimitText: limit ? limit[0].trim() : null, rawSourceText: raw };
}
/** V51 geometry: penalize prices above/left of the product and across columns.
 * Returns null if the product-to-price evidence is too distant to trust.
 * Coordinates are PDF/OCR page-space; this never approves an offer. */
export function kauflandV51PairScore(
  product: {x:number;y:number;width:number;height:number}|null,
  price: {x:number;y:number;width:number;height:number}|null
): number|null {
  if (!product || !price || product.width<=0 || product.height<=0 || price.width<=0 || price.height<=0) return null;
  const px1=product.x+product.width, py1=product.y+product.height;
  const ax1=price.x+price.width, ay1=price.y+price.height;
  const dx=Math.max(product.x-ax1,price.x-px1,0);
  const dy=Math.max(product.y-ay1,price.y-py1,0);
  let score=Math.hypot(dx,dy);
  if (ay1<product.y-3) score+=45;
  if (ax1<product.x-3) score+=45;
  if (price.y<product.y && price.x<px1) score+=55;
  if (price.y>py1+145) score+=75;
  if (price.y<py1-25) score+=55;
  if (Math.abs((price.x+ax1-product.x-px1)/2)>125) score+=75;
  return score<115?score:null;
}
export type KauflandAnchorProposal = {
  raw: string; value: number; sourceWords: OcrWord[];
  bbox: { x: number; y: number; width: number; height: number };
  kind: "main_candidate" | "secondary_or_ambiguous"; reason: string;
};
const box = (ws: OcrWord[]) => {
  const x = Math.min(...ws.map(w => w.x)), y = Math.min(...ws.map(w => w.y));
  return { x, y, width: Math.max(...ws.map(w => w.x + w.w)) - x,
    height: Math.max(...ws.map(w => w.y + w.h)) - y };
};
/** Keep original sourceWords and coordinates. Split prices require adjacent glyphs. */
export function proposeKauflandPriceAnchors(words: OcrWord[]): KauflandAnchorProposal[] {
  const proposals: KauflandAnchorProposal[] = [];
  for (const first of words) {
    const pairs: OcrWord[][] = [[first]];
    if (/^\d{1,4}$/.test(first.text)) for (const second of words) {
      if (first === second || !/^(?:[,.]\d{2}|,-)$/.test(second.text)) continue;
      const gap = second.x - first.x - first.w;
      const centerDelta = Math.abs(first.y + first.h / 2 - second.y - second.h / 2);
      if (gap >= -1 && gap <= Math.max(5, first.h * .35) && centerDelta <= Math.min(first.h, second.h) * .3)
        pairs.push([first, second]);
    }
    for (const pair of pairs) {
      const raw = pair.map(w => w.text).join("");
      const value = money(raw);
      if (value === null) continue;
      const bbox = box(pair);
      const near = words.filter(w => Math.abs(w.y + w.h / 2 - (bbox.y + bbox.height / 2)) < Math.max(12, bbox.height)
        && w.x < bbox.x + bbox.width + 70 && w.x + w.w > bbox.x - 100);
      const secondary = SECONDARY.test(near.map(w => w.text).join(" ")) ||
        /\/(?:kg|l|ks)\b/i.test(near.map(w => w.text).join(" "));
      const kind = secondary || bbox.height < 12 ? "secondary_or_ambiguous" : "main_candidate";
      proposals.push({ raw, value, sourceWords: pair, bbox, kind,
        reason: secondary ? "secondary_price_context" : bbox.height < 12 ? "small_price_glyph" : "geometric_price_candidate" });
    }
  }
  return proposals.filter((a, i) => !proposals.some((b, j) => j < i && a.raw === b.raw &&
    Math.abs(a.bbox.x - b.bbox.x) < 2 && Math.abs(a.bbox.y - b.bbox.y) < 2));
}
/** Add only split-price virtual anchors; originals stay intact for audit and provenance. */
export function prepareKauflandWords(words: OcrWord[]) {
  const proposals = proposeKauflandPriceAnchors(words);
  const added = proposals.filter(p => p.sourceWords.length === 2 && p.kind === "main_candidate")
    .filter(p => !proposals.some(q => q.sourceWords.length === 1 && q.value === p.value &&
      Math.abs(q.bbox.x - p.bbox.x) < 10 && Math.abs(q.bbox.y - p.bbox.y) < 10))
    .map(p => ({ text: p.raw, x: p.bbox.x, y: p.bbox.y, w: p.bbox.width, h: p.bbox.height }));
  const provenance = added.map((word, i) => ({ virtualWord: word, sourceWords:
    proposals.filter(p => p.sourceWords.length === 2 && p.kind === "main_candidate")
      .filter(p => !proposals.some(q => q.sourceWords.length === 1 && q.value === p.value &&
        Math.abs(q.bbox.x - p.bbox.x) < 10 && Math.abs(q.bbox.y - p.bbox.y) < 10))[i]!.sourceWords }));
  return { words: [...words, ...added], proposals, provenance };
}
