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

  resolveKauflandEvidenceOwnership(candidates);
  recoverKauflandCaptions(words, candidates);
  return reviewKauflandPage(words, candidates, pageNo, dates);
}

/**
 * Resolve names across the whole page. The same OCR text is allowed at distinct
 * positions; a single OCR box can belong to at most one price.
 * Never use nearest-price distance as a hard rejection criterion.
 */
export function resolveKauflandEvidenceOwnership(rows: ExtractedCandidate[]): void {
  const valid = rows.map((row, index) => ({row, index, box:nameBox(row)}))
    .filter((entry): entry is {row:ExtractedCandidate;index:number;box:Box} =>
      !!entry.box && !!entry.row.product_name);
  const parent = valid.map((_,i)=>i);
  const root = (i:number):number => {
    while(parent[i]!==i){parent[i]=parent[parent[i]!]!;i=parent[i]!;}
    return i;
  };
  for(let i=0;i<valid.length;i++)for(let j=i+1;j<valid.length;j++){
    // Text similarity is NOT ownership: only overlapping source evidence conflicts.
    if(overlap(valid[i]!.box,valid[j]!.box)>0.6){
      const a=root(i),b=root(j);if(a!==b)parent[b]=a;
    }
  }
  const groups=new Map<number,typeof valid>();
  for(let i=0;i<valid.length;i++){
    const r=root(i);groups.set(r,[...(groups.get(r)??[]),valid[i]!]);
  }
  for(const group of groups.values()){
    if(group.length<2)continue;
    const scored=group.map(entry=>{
      const raw=entry.row.extraction_payload.kaufland_v51_pair_score;
      const score=typeof raw==="number"&&Number.isFinite(raw)?raw:Infinity;
      return {...entry,score};
    }).sort((a,b)=>a.score-b.score);
    // Keep a winner only when geometric evidence has an unambiguous margin.
    const unique=scored[0]!.score<Infinity &&
      scored[1]!.score-scored[0]!.score>12;
    for(const entry of unique?scored.slice(1):scored){
      const row=entry.row;
      row.product_name=null;
      row.field_evidence={...row.field_evidence,product_name:null};
      row.status="quarantine";
      row.confidence=.1;
      row.review_reason="Kaufland: jeden OCR důkaz názvu nárokuje více cen; vyžaduje kontrolu.";
      row.extraction_payload={...row.extraction_payload,
        kaufland_layout_conflict:true,kaufland_ownership_v3:true};
    }
  }
}

/**
 * Rebuild printed captions from aligned OCR word lines, rather than borrowing
 * arbitrary individual words from nearby offers. A recovery is ALWAYS quarantined.
 * Never overwrite an existing name with an inferred one.
 */
export function recoverKauflandCaptions(words: OcrWord[], rows: ExtractedCandidate[]): void {
  const claimed = rows.filter(r=>r.product_name && nameBox(r)).map(r=>nameBox(r)!);
  const priceBox=(r:ExtractedCandidate)=>
    (r.field_evidence.price_sale as {bbox?:Box}|undefined)?.bbox??null;
  const priceRows=rows.filter(r=>r.price_sale!=null && priceBox(r) &&
    r.extraction_payload.layout!=="kaufland-unmatched");
  const targets=priceRows.filter(r=>!r.product_name &&
    !r.extraction_payload.kaufland_layout_conflict &&
    !r.extraction_payload.kaufland_v51_duplicate_name_evidence);
  const noise=/^(?:AKCE|Kč|XTRA|NOVINKA|POUZE|SLEVA|OD|DO|PRODEJ|PULTOVÝ|NABÍDKA|PLATÍ|CENA|S|BALENÍ|G|KG|ML|KS|L|K-|KCE)$/iu;
  const valid=(w:OcrWord)=>w.h>=7 && w.h<=28 &&
    /\p{L}/u.test(w.text) && !noise.test(w.text.trim()) &&
    !/\d+[,.]\d{2}|%|=|\//.test(w.text) &&
    !claimed.some(b=>overlap(b,{x:w.x,y:w.y,width:w.w,height:w.h})>.4);
  const pool=words.filter(valid);
  // Source PDF often duplicates text runs; collapse only identical overlapping words.
  const unique=pool.filter((w,i)=>!pool.some((v,j)=>j<i&&v.text===w.text&&
    Math.abs(v.x-w.x)<1&&Math.abs(v.y-w.y)<1));
  type Caption={text:string;box:Box;words:OcrWord[]};
  const lines:OcrWord[][]=[];
  for(const w of unique.slice().sort((a,b)=>a.y-b.y||a.x-b.x)){
    const row=lines.find(l=>Math.abs(l[0]!.y-w.y)<=Math.max(3,Math.min(l[0]!.h,w.h)*.4));
    if(row)row.push(w);else lines.push([w]);
  }
  const captions:Caption[]=[];
  for(const line of lines){
    const ordered=line.sort((a,b)=>a.x-b.x);
    let segment:OcrWord[]=[];
    const flush=()=>{
      if(!segment.length)return;
      const text=segment.map(w=>w.text).join(" ").trim();
      const x=Math.min(...segment.map(w=>w.x)),y=Math.min(...segment.map(w=>w.y));
      const box={x,y,width:Math.max(...segment.map(w=>w.x+w.w))-x,
        height:Math.max(...segment.map(w=>w.y+w.h))-y};
      if(text.length>=4&&text.length<=90&&/[\p{L}]{3}/u.test(text))
        captions.push({text,box,words:segment});
      segment=[];
    };
    for(const w of ordered){
      const last=segment[segment.length-1];
      if(last&&w.x-(last.x+last.w)>Math.max(16,last.h*1.7))flush();
      segment.push(w);
    }
    flush();
  }
  const links=targets.map(row=>{
    const p=priceBox(row)!;
    return captions.map(c=>{
      const b=c.box;
      const above=b.y+b.height<=p.y+5&&p.y-(b.y+b.height)<105;
      const left=b.x+b.width<=p.x+15&&p.x-(b.x+b.width)<155&&
        Math.abs((b.y+b.height/2)-(p.y+p.height/2))<80;
      const column=b.x<p.x+18&&b.x+b.width>=p.x-155;
      const score=Math.abs((b.y+b.height/2)-(p.y+p.height/2))+
        Math.abs((b.x+b.width)-(p.x))*0.22;
      const otherPrice=priceRows.some(other=>other!==row&&priceBox(other)&&(()=>{
        const q=priceBox(other)!;
        const otherScore=Math.abs((b.y+b.height/2)-(q.y+q.height/2))+
          Math.abs((b.x+b.width)-q.x)*.22;
        return otherScore+12<score;
      })());
      return (above||left)&&column&&!otherPrice?{caption:c,score}:null;
    }).filter((v):v is {caption:Caption;score:number}=>!!v)
      .sort((a,b)=>a.score-b.score);
  });
  for(let i=0;i<targets.length;i++){
    const choices=links[i]!;
    if(!choices.length)continue;
    const best=choices[0]!;
    if(choices[1]&&choices[1]!.score-best.score<12)continue;
    if(links.some((l,j)=>j!==i&&l[0]?.caption===best.caption&&
      l[0]!.score<=best.score+12))continue;
    const row=targets[i]!;
    row.product_name=best.caption.text;
    row.field_evidence={...row.field_evidence,product_name:{
      raw_text:best.caption.text,bbox:best.caption.box,source:"pdf_text"
    }};
    row.status="quarantine";row.confidence=.1;
    row.review_reason="Kaufland: řádkový OCR název obnoven; vyžaduje ruční ověření.";
    row.extraction_payload={...row.extraction_payload,kaufland_caption_recovery_v2:true};
  }
}

/** Page-level audit: retain every unclaimed large price for human review. */
export function reviewKauflandPage(words: OcrWord[], rows: ExtractedCandidate[], pageNo: number,
  dates: {from:string|null;to:string|null}): ExtractedCandidate[] {
  const heights=words.map(w=>w.h).filter(h=>Number.isFinite(h)&&h>0).sort((a,b)=>a-b);
  const median=heights[Math.floor(heights.length/2)]??8;
  const minHeight=Math.max(18,Math.min(32,median*1.7));
  const prices = words.filter(w => w.h >= minHeight && /^\d{1,4}[,.](?:\d{2}|-)$/.test(w.text.normalize('NFKC')));
  for (const w of prices) {
    const value = Number(w.text.replace(',', '.').replace(',-', '.00'));
    if (!(value > 0 && value < 10000)) continue;
    // Never discard a possible main price because a unit-price label is nearby.
    // Preserve unclaimed evidence in quarantine for page-level reconciliation.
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

