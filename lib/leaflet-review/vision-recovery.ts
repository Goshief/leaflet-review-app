import type { ExtractedCandidate } from "./extractor.ts";
import type { VisionPageSegmentation } from "./vision-segmentation.ts";

type Box = NonNullable<ExtractedCandidate["source_bbox"]>;
function overlaps(a: Box, b: Box) {
  return a.x < b.x+b.width && b.x < a.x+a.width &&
    a.y < b.y+b.height && b.y < a.y+a.height;
}

// Only supplement uncovered regions. No AI-only result is eligible for publication.
export function recoverBlocks(
  page: VisionPageSegmentation, view: number[], occupied: (Box|null)[],
  validity: {from:string|null;to:string|null},
): ExtractedCandidate[] {
  if (view.length !== 4 || !view.every(Number.isFinite) || occupied.some(b=>!b)) return [];
  const [x0,y0,x1,y1] = view as [number,number,number,number];
  const sx=(x1-x0)/1000, sy=(y1-y0)/1000;
  if (sx<=0 || sy<=0) return [];
  const result: ExtractedCandidate[]=[];
  for (const [index,b] of page.blocks.entries()) {
    const {x,y,width,height}=b.bbox;
    const box={x:x0+x*sx,y:y1-(y+height)*sy,width:width*sx,height:height*sy};
    const price=b.price_sale;
    if (!b.product_name || !b.evidence_text || price==null || !Number.isFinite(price)
      || price<=0 || price>99999 || b.confidence<0.7
      || occupied.some(other=>other && overlaps(box,other))
      || result.some(row=>overlaps(box,row.source_bbox!))) continue;
    result.push({
      candidate_key:`p${page.page_no}-vision-${index}-${Math.round(x)}-${Math.round(y)}`,
      page_no:page.page_no,source_bbox:box,source_text:b.evidence_text,
      product_name:b.product_name,brand:b.brand,variant:null,pack_text:b.pack_text,
      pack_qty:null,pack_unit:null,pack_unit_qty:null,price_sale:price,
      price_standard:null,price_loyalty:null,price_without_loyalty:null,
      price_per_unit:null,price_per_unit_unit:null,loyalty_required:null,
      leaflet_valid_from:validity.from,leaflet_valid_to:validity.to,
      item_valid_from:null,item_valid_to:null,promo_label:null,promo_condition:null,
      minimum_quantity:null,field_evidence:{},extraction_payload:{block:b,model:page.model},
      extractor_version:"vision-recovery-v1",confidence:b.confidence,status:"quarantine",
      review_reason:"Pouze vizuální čtení. Ověř název, balení, cenu a podmínky akce ve výřezu.",
    });
  }
  return result;
}
