import type { OcrWord } from "../ocr/types.ts";

export type PdfTextItem = {
  str?: unknown;
  transform?: unknown;
  width?: unknown;
  height?: unknown;
};

export function textItemsToOcrWords(items: readonly unknown[]): {
  words: OcrWord[];
  text: string;
} {
  const words: OcrWord[] = [];
  const parts: string[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as PdfTextItem;
    if (typeof item.str !== "string") continue;
    const text = item.str.trim();
    if (!text) continue;
    const t = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    words.push({
      text,
      x: Number(t[4] ?? 0),
      y: Number(t[5] ?? 0),
      w: Math.max(1, Number(item.width ?? text.length * 5)),
      h: Math.max(1, Number(item.height ?? Math.abs(Number(t[3] ?? 10)))),
    });
    parts.push(text);
  }
  return { words: joinPriceParts(words), text: parts.join(" ") };
}

export function pdfTextLayerLooksUsable(words: OcrWord[]): boolean {
  if (words.length < 8) return false;
  const priceHits = words.filter((w) => /\d{1,3}[,.]\d{2}/.test(w.text)).length;
  return priceHits >= 1 || words.length >= 40;
}

// Some PDFs put the smaller decimal digits in a separate text run.
// Require an explicit separator and a unique neighbour in both directions.
function joinPriceParts(words: OcrWord[]): OcrWord[] {
  const tails = words.filter(w => /^[,.]?\d{2}$/.test(w.text));
  const pairs = new Map<OcrWord, OcrWord>();
  const counts = new Map<OcrWord, number>();
  for (const left of words) {
    if (left.h < 18 || !/^\d{1,3}[,.]?$/.test(left.text)) continue;
    const matches = tails.filter(right => {
      const gap = right.x - left.x - left.w;
      const overlap = Math.min(left.y + left.h, right.y + right.h) - Math.max(left.y, right.y);
      return right !== left && /^\d{1,3}[,.]\d{2}$/.test(left.text + right.text)
        && gap >= -0.1 * left.h && gap <= 0.25 * left.h
        && right.h >= 0.35 * left.h && right.h <= 1.1 * left.h
        && overlap >= 0.6 * right.h;
    });
    for (const right of matches) counts.set(right, (counts.get(right) ?? 0) + 1);
    if (matches.length === 1) pairs.set(left, matches[0]!);
  }
  const consumed = new Set<OcrWord>();
  const joined = words.map(left => {
    const right = pairs.get(left);
    if (!right || counts.get(right) !== 1 || counts.has(left) || pairs.has(right)) return left;
    consumed.add(right);
    const y = Math.min(left.y, right.y);
    return { text: left.text + right.text, x: left.x, y,
      w: right.x + right.w - left.x, h: Math.max(left.y + left.h, right.y + right.h) - y };
  });
  return joined.filter(word => !consumed.has(word));
}
