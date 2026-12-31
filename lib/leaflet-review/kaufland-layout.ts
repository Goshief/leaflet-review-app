import type { OcrWord } from "../ocr/types.ts";
import { extractLeafletCandidates, type ExtractedCandidate } from "./extractor.ts";

/**
 * Kaufland-specific conservative page reader. Never promotes a price/name pair
 * when its name overlaps another offer or is shared by multiple price anchors.
 * Does not touch stored candidates; the caller owns persistence and review.
 */
export function kauflandLayout(words: OcrWord[], pageNo: number, dates: {from:string|null;to:string|null}): ExtractedCandidate[] {
  const candidates = extractLeafletCandidates(words, {
    pageNo, validFrom: dates.from, validTo: dates.to, retailer: "kaufland"
  });
  const normalized = (name:string|null) => (name??"").normalize("NFC").toLocaleLowerCase("cs").replace(/\s+/g," ").trim();
  const byName = new Map<string, ExtractedCandidate[]>();
  for (const candidate of candidates) {
    const name=normalized(candidate.product_name);
    if (!name) continue;
    const matches=byName.get(name)??[];
    matches.push(candidate);
    byName.set(name,matches);
  }
  for (const candidate of candidates) {
    const name=normalized(candidate.product_name);
    if (!name) continue;
    const shared=byName.get(name)??[];
    const own=candidate.field_evidence?.product_name as {bbox?:{x:number;y:number;width:number;height:number}}|undefined;
    const ownBox=own?.bbox;
    const overlapsOther=!!ownBox && candidates.some(other=>{
      if(other===candidate||!other.source_bbox) return false;
      const b=other.source_bbox;
      const cx=ownBox.x+ownBox.width/2, cy=ownBox.y+ownBox.height/2;
      const otherCx=b.x+b.width/2, otherCy=b.y+b.height/2;
      const self=candidate.source_bbox;
      if(!self) return false;
      const selfDist=Math.hypot(cx-(self.x+self.width/2),cy-(self.y+self.height/2));
      return Math.hypot(cx-otherCx,cy-otherCy)+16<selfDist;
    });
    if(shared.length>1||overlapsOther) {
      candidate.product_name=null;
      candidate.status="quarantine";
      candidate.review_reason="Kaufland: název sdílí více cenovek nebo geometricky patří jiné nabídce.";
      candidate.extraction_payload={...candidate.extraction_payload,kaufland_layout_conflict:true};
    }
  }
  return candidates;
}
