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
 * Second-pass caption recovery. Only a single eligible caption and a single
 * eligible price may claim each other. Never infer a name from price equality.
 * This intentionally remains conservative: doubtful candidates stay quarantined.
 */
export function recoverKauflandCaptions(words: OcrWord[], rows: ExtractedCandidate[]): void {
  const claimed = rows.filter(r=>r.product_name && nameBox(r)).map(r=>nameBox(r)!);
  const prices = rows.filter(r=>!r.product_name && r.price_sale!=null &&
    r.extraction_payload.layout!=="kaufland-unmatched");
  const captions = words.filter(w=>
    w.w>18 && w.h>=9 && w.h<=28 &&
    /\\p{L}/u.test(w.text) &&
    !/^(?:AKCE|Kč|XTRA|NOVINKA|POUZE|SLEVA|OD|DO)$/iu.test(w.text.trim()) &&
    !/\\d+\\s*(?:kg|g|ml|l|ks)\\b/i.test(w.text) &&
    !claimed.some(b=>overlap(b,{x:w.x,y:w.y,width:w.w,height:w.h})>.4)
  );
  const eligible = captions.filter(w=>{
    const value=w.text.trim();
    return value.length>=5 && value.length<=100 &&
      !/\\d+[,.]\\d{2}/.test(value) && !/^[\\d\\W]+$/u.test(value);
  });
  const priceBox=(r:ExtractedCandidate)=>
    (r.field_evidence.price_sale as {bbox?:Box}|undefined)?.bbox??null;
  const links=prices.map(row=>{
    const p=priceBox(row);
    if(!p)return [] as OcrWord[];
    return eligible.filter(w=>{
      const b={x:w.x,y:w.y,width:w.w,height:w.h};
      const dx=Math.abs((b.x+b.width/2)-(p.x+p.width/2));
      const dy=Math.abs((b.y+b.height/2)-(p.y+p.height/2));
      const aligned=Math.abs(b.x-p.x)<Math.max(14,p.width*.45);
      const above=b.y>=p.y+p.height-4 && b.y-p.y<Math.max(100,p.height*4);
      const side=b.x+b.width<=p.x+12 && p.x-(b.x+b.width)<Math.max(75,p.width*1.6) &&
        dy<Math.max(40,p.height*1.5);
      return (aligned&&above || side) && dx<240;
    });
  });
  for(let i=0;i<prices.length;i++){
    const choices=links[i]!;
    if(choices.length!==1)continue;
    const caption=choices[0]!;
    if(links.filter(list=>list.includes(caption)).length!==1)continue;
    const row=prices[i]!;
    // An earlier quarantine reason (e.g. XTRA) must never be overridden.
    if(row.extraction_payload.kaufland_layout_conflict ||
       row.extraction_payload.kaufland_v51_duplicate_name_evidence)continue;
    const b={x:caption.x,y:caption.y,width:caption.w,height:caption.h};
    row.product_name=caption.text.trim();
    row.field_evidence={...row.field_evidence,product_name:{
      raw_text:caption.text,bbox:b,source:"pdf_text"
    }};
    row.status="quarantine";
    row.confidence=.1;
    row.review_reason="Kaufland: název obnoven druhým průchodem; vyžaduje ruční ověření.";
    row.extraction_payload={...row.extraction_payload,kaufland_caption_recovery_v1:true};
    claimed.push(b);
  }
}

/** Page-level audit: retain every unclaimed large price for human review. */
export function reviewKauflandPage(words: OcrWord[], rows: ExtractedCandidate[], pageNo: number,
  dates: {from:string|null;to:string|null}): ExtractedCandidate[] {
  const prices = words.filter(w => w.h >= 18 && /^\d{1,4}[,.](?:\d{2}|-)$/.test(w.text.normalize('NFKC')));
  for (const w of prices) {
    const value = Number(w.text.replace(',', '.').replace(',-', '.00'));
    if (!(value > 0 && value < 10000)) continue;
    // Secondary/loyalty/unit prices must not be counted as missing main prices.
    const near=words.filter(other=>other!==w &&
      Math.abs(other.y-w.y)<Math.max(20,w.h*1.2) &&
      Math.abs(other.x-w.x)<Math.max(115,w.w*2.2));
    const context=near.map(other=>other.text).join(' ');
    if(/(?:=\\s*(?:1\\s*(?:kg|l|m|ks)|100\\s*(?:g|ml))|\\b(?:kg|100\\s*g|100\\s*ml|běžná cena|původní cena)\\b)/iu.test(context))continue;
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

