type Box={x:number;y:number;width:number;height:number};
type Row={candidate_key?:string;field_evidence?:unknown;source_bbox?:unknown;price_sale?:number|null;price_loyalty?:number|null};
function box(row:Row):Box|null{
 const evidence=row.field_evidence as {price_sale?:{bbox?:unknown}}|null;
 const b=evidence?.price_sale?.bbox as Box|null;
 if(!b||![b.x,b.y,b.width,b.height].every(Number.isFinite)||b.width<=0||b.height<=0)return null;
 return b;
}
export function canAppendEvidence(candidate:Row,existing:Row[],allowOccupied:boolean):boolean{
 if(existing.some(row=>row.candidate_key===candidate.candidate_key))return false;
 if(!existing.length)return true;
 if(!allowOccupied)return false;
 const a=box(candidate);
 if(!a)return false;
 // Require an explicit price box for every existing row. Block near/overlapping anchors
 // even if prices differ: that situation needs a human, not a second candidate.
 return existing.every(row=>{
  const b=box(row);if(!b)return false;
  const pad=8;
  return a.x+a.width+pad<b.x||b.x+b.width+pad<a.x||
    a.y+a.height+pad<b.y||b.y+b.height+pad<a.y;
 });
}
export function pageNeedsEvidence(retailer:string,text:string,candidateCount:number):boolean{
 if(retailer==="lidl"||candidateCount>0)return false;
 // Penny's assortment-only advert uses a single starting price with no
 // product-specific price. Other ambiguous/no-text pages remain blocked.
 const normalized=text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
 const isKauflandLegalCouponPage=retailer==="kaufland" &&
   normalized.includes("tento letak vydava spolecnost kaufland") &&
   normalized.includes("slevove kupony se nevztahuji") &&
   normalized.includes("akcni kupony najdete") &&
   !normalized.includes("cena s body") &&
   !normalized.includes("bezna prodejni cena");
 if(isKauflandLegalCouponPage)return false;
 // Whole-koruna XTRA points prices are real offers, not an empty page.
 // Keep this page failed until a price/name-aware parser can review them.
 if(retailer==="kaufland" && /\\bcena s body\\b/.test(normalized) &&
    /\\b\\d{1,4}\\s*k\\s*c\\b/.test(normalized))return true;
 const prices=normalized.match(/\b\d{1,4}[,.]\d{2}\b/g)??[];
 if(retailer==="penny"&&prices.length===1&&/\bu nas v nabidce za cenu jiz od\s+\d{1,4}[,.]\d{2}\s*k\s*c\b/.test(normalized))return false;
 return !text.trim()||/\d{1,4}[,.]\d{2}/.test(text);
}

/** A failed catalog page may be retried only when no candidate exists there.
 * Every completed page's saved hash must be checked against the source first. */
export function safeIncompletePages(states:{page_no:number;status:string;source_text_hash?:string|null}[],occupied:number[],pageCount:number):number[]{
 if(states.length!==pageCount||new Set(states.map(s=>s.page_no)).size!==pageCount||states.some(s=>!Number.isInteger(s.page_no)||s.page_no<1||s.page_no>pageCount))throw new Error("edition_page_count_changed");
 if(!states.some(s=>s.status==="completed")||states.some(s=>s.status==="completed"&&!/^[a-f0-9]{64}$/.test(s.source_text_hash??"")))throw new Error("edition_identity_changed");
 const incomplete=states.filter(s=>s.status!=="completed").map(s=>s.page_no);
 if(incomplete.some(n=>occupied.includes(n)))throw new Error("Page changed while recovering");
 return incomplete;
}
