import type { OcrWord } from "../ocr/types.ts";
import type { ExtractedCandidate } from "./extractor.ts";

const num = (s: string) => Number(s.replace(",", "."));
const packPattern = /^(\d+(?:[,.]\d+)?)\s*(g|kg|ml|l|ks)\s*\|?$/i;
const unitPattern = /^(100\s*g|1\s*kg|100\s*ml|1\s*l|1\s*ks)\s+(\d+[,.]\d{2})\s*Kč$/i;
const box = (words: OcrWord[]) => {
  const x = Math.min(...words.map(w => w.x)), y = Math.min(...words.map(w => w.y));
  return { x, y, width: Math.max(...words.map(w => w.x+w.w))-x, height: Math.max(...words.map(w => w.y+w.h))-y };
};
function amountInBase(q:number, unit:string) { return q * (/^(kg|l)$/i.test(unit) ? 1000 : 1); }
function dimension(unit:string){return /^(g|kg)$/i.test(unit)?"mass":/^(ml|l)$/i.test(unit)?"volume":"count";}
function evidence(raw_text:string, words:OcrWord[]){return {raw_text,bbox:box(words),source:"pdf_text"};}

/** Conservative recovery of a single, uppercase Penny product label next to a
 * printed pack/unit-price pair. It does NOT approve an offer or infer a price. */
export function recoverPennyPrintedPair(candidate:ExtractedCandidate, words:OcrWord[]):ExtractedCandidate {
  if (candidate.price_sale == null) return candidate;
  const priorLines = candidate.extraction_payload.name_lines;
  const mixed = candidate.status === "unreviewed" && !!candidate.product_name && Array.isArray(priorLines) && priorLines.length >= 3;
  if (!mixed && (candidate.product_name || candidate.status !== "quarantine")) return candidate;
  const anchor = candidate.extraction_payload.main_price as {x?:number;y?:number;raw?:string}|undefined;
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return candidate;
  const price = words.find(w=>w.text===anchor.raw && Math.abs(w.x-anchor.x!)<.2 && Math.abs(w.y-anchor.y!)<.2);
  if (!price) return candidate;
  const matches: {pack:OcrWord; unit:OcrWord; name:OcrWord; qty:number; packUnit:string; unitBasis:string; unitPrice:number}[]=[];
  for (const p of words) {
    const m=packPattern.exec(p.text.trim());
    if(!m || p.h>12 || p.x>=price.x || price.x-p.x>130 || p.y>price.y+3 || price.y-p.y>32) continue;
    const qty=num(m[1]!),packUnit=m[2]!.toLowerCase();
    if(!(qty>0))continue;
    for(const u of words){
      const hit=unitPattern.exec(u.text.trim());
      if(!hit || Math.abs(u.y-p.y)>2 || u.x<p.x+p.w-1 || u.x-p.x-p.w>12 || u.x+u.w>price.x+5)continue;
      const basis=/^(100|1)\s*(g|kg|ml|l|ks)$/i.exec(hit[1]!)!;
      if(dimension(packUnit)!==dimension(basis[2]!))continue;
      const unitPrice=num(hit[2]!);
      const expected=candidate.price_sale*amountInBase(Number(basis[1]),basis[2]!)/amountInBase(qty,packUnit);
      if(Math.abs(expected-unitPrice)>.011)continue;
      const competing=words.filter(other=>other!==price&&other.h>=18&&/^\d{1,3}[,.]\d{2}$/.test(other.text)
        && other.x>=u.x+u.w-5&&other.x-p.x<=130&&other.y>=p.y-3&&other.y-p.y<=32
        &&Math.abs(num(other.text)*amountInBase(Number(basis[1]),basis[2]!)/amountInBase(qty,packUnit)-unitPrice)<=.011);
      if(competing.length)continue;
      const names=words.filter(w=>Math.abs(w.x-p.x)<2.1&&w.y-p.y>=4&&w.y-p.y<=24
        && w.h>=4&&w.h<=12 && w.x+w.w<=price.x+5
        && /\p{Lu}/u.test(w.text)&&! /\p{Ll}/u.test(w.text)
        && /\p{L}{3,}\s+\p{L}{3,}/u.test(w.text) && !/\d|%|(?:VYBRANÉ|VÍCE|RŮZNÉ)\s+DRUHY|ILUSTRAČNÍ|NABÍDKA|CENA|BALENÍ/i.test(w.text));
      if(names.length!==1)continue;
      // Do not truncate a multiline uppercase name/brand: leave it for review.
      const otherName=words.some(w=>w!==names[0]&&Math.abs(w.x-p.x)<2.1&&w.y-p.y>=4&&w.y-p.y<=24
        && w.h>=4&&w.h<=12 && /\p{Lu}{3}/u.test(w.text)&&! /\p{Ll}/u.test(w.text));
      if(otherName)continue;
      matches.push({pack:p,unit:u,name:names[0]!,qty,packUnit,unitBasis:hit[1]!.replace(/\s+/g,""),unitPrice});
    }
  }
  if(matches.length!==1)return candidate;
  const m=matches[0]!;
  if (mixed && !(priorLines as unknown[]).includes(m.name.text.trim())) return candidate;
  // Preserve all prior conditions and original source text; this is evidence for
  // review, not a claim that the offer or image region is already verified.
  return {...candidate,product_name:m.name.text.trim(),pack_qty:1,pack_unit:m.packUnit,pack_unit_qty:m.qty,pack_text:m.pack.text.replace(/\s*\|\s*$/,"").trim(),
    price_per_unit:m.unitPrice,price_per_unit_unit:m.unitBasis,
    field_evidence:{...candidate.field_evidence,product_name:evidence(m.name.text,[m.name]),pack_text:evidence(m.pack.text,[m.pack]),price_per_unit:evidence(m.unit.text,[m.unit])},
    extraction_payload:{...candidate.extraction_payload,previous_name_candidates:candidate.extraction_payload.name_candidates??[],previous_name_lines:candidate.extraction_payload.name_lines??[],name_candidates:[m.name.text.trim()],name_lines:[m.name.text.trim()],penny_printed_pair:{name:m.name.text,pack:m.pack.text,unit_price:m.unit.text,verified_arithmetic:true}},
    review_reason:"Penny: doložený samostatný název a balení s kontrolou tištěné jednotkové ceny; před publikací ověřit podmínky a klikací oblast.",
    status:"quarantine"};
}
