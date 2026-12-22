import type { OcrWord } from "../ocr/types.ts";
import type { ExtractedCandidate } from "./extractor.ts";
import { verifyPrintedOffer } from "./reader-verification.ts";
import { approvalBlock, isNonProductName } from "./approval-policy.ts";
type Box={x:number;y:number;width:number;height:number};
type Row=Record<string,any>;
const norm=(s:unknown)=>String(s??"").normalize("NFC").toLowerCase().replace(/\s+/g," ").trim();
const box=(b:any):Box|null=>b&&[b.x,b.y,b.width,b.height].every(Number.isFinite)&&b.width>0&&b.height>0?b:null;
const priceBox=(c:Row)=>box(c.field_evidence?.price_sale?.bbox);
function overlap(a:Box,b:Box){return Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));}
function anchorMatches(a:Box,b:Box){return overlap(a,b)/Math.max(a.width*a.height,b.width*b.height)>=0.65;}
function areaMatches(a:Box,b:Box){return overlap(a,b)/Math.max(a.width*a.height,b.width*b.height)>=0.55;}
export function pendingUnedited(row:Row){return ["quarantine","unreviewed","needs_reread"].includes(row.status)&&row.approved_offer_id==null&&row.reviewed_at==null&&!row.field_evidence?.manual_edit;}
export function rasterWordsToPdf(words:OcrWord[],width:number,height:number,view:number[]):OcrWord[]{
 if(view.length!==4||!view.every(Number.isFinite)||![width,height].every(Number.isFinite)||width<=0||height<=0)throw Error("Invalid OCR page geometry");
 const [x0,y0,x1,y1]=view as [number,number,number,number];const sx=(x1-x0)/width,sy=(y1-y0)/height;
 if(sx<=0||sy<=0)throw Error("Invalid OCR PDF bounds");
 return words.filter(w=>[w.x,w.y,w.w,w.h].every(Number.isFinite)&&w.x>=0&&w.y>=0&&w.w>0&&w.h>0&&w.x+w.w<=width+1&&w.y+w.h<=height+1).map(w=>({...w,x:x0+w.x*sx,y:y1-(w.y+w.h)*sy,w:w.w*sx,h:w.h*sy}));
}
export function verifyExistingCandidate(row:Row,native:ExtractedCandidate[],nativeWords:OcrWord[],imageWords:OcrWord[],peers:Row[],doc:Row,today:string){
 const blocked=(reason:string)=>({pass:false as const,reason});
 if(!pendingUnedited(row))return blocked("protected");
 if(!doc.valid_from||!doc.valid_to||today<doc.valid_from||today>doc.valid_to)return blocked("edition_not_active");
 // Do not turn a narrowly dated/conditional old record into an unconditional offer.
 if(row.item_valid_from||row.item_valid_to||row.loyalty_required||row.price_loyalty!=null||row.price_without_loyalty!=null||row.minimum_quantity!=null||row.promo_condition||row.promo_label)return blocked("existing_condition_requires_review");
 const oldPrice=priceBox(row),oldArea=box(row.source_bbox);
 if(!oldArea)return blocked("missing_source_geometry");
 const matches=native.filter(c=>{
   const a=priceBox(c),b=box(c.source_bbox);
   if(!a||!b)return false;
   // For legacy rows without a price box require matching old price and tight block geometry.
   return oldPrice?anchorMatches(oldPrice,a):Number(row.price_sale)===c.price_sale&&areaMatches(oldArea,b);
 });
 if(matches.length!==1)return blocked("ambiguous_source_anchor");
 const c=matches[0]!,a=priceBox(c)!;
 if(peers.some(p=>p.id!==row.id&&(priceBox(p)?anchorMatches(priceBox(p)!,a):box(p.source_bbox)&&areaMatches(box(p.source_bbox)!,box(c.source_bbox)!))))return blocked("duplicate_source_anchor");
 if(!c.product_name||isNonProductName(c.product_name)||approvalBlock(c,doc,today))return blocked("invalid_or_conditional_source");
 // Valid existing product identity must not be silently replaced by another.
 if(row.product_name&&!isNonProductName(row.product_name)&&norm(row.product_name)!==norm(c.product_name))return blocked("existing_name_conflict");
 // A price correction needs a precise stored anchor AND a pre-existing, matching product identity.
 if(Number(row.price_sale)!==c.price_sale&&(!oldPrice||!row.product_name||norm(row.product_name)!==norm(c.product_name)))return blocked("price_change_without_identity");
 const dates={from:doc.valid_from,to:doc.valid_to};
 const textProof=verifyPrintedOffer(c,nativeWords,doc.retailer_id,dates,native);
 if(!textProof.pass)return blocked("text:"+textProof.reasons.join(","));
 const imageProof=verifyPrintedOffer(c,imageWords,doc.retailer_id,dates,native);
 if(!imageProof.pass)return blocked("raster:"+imageProof.reasons.join(","));
 return {pass:true as const,candidate:c,proof:{...textProof,raster_verified:true,reader_version:"dual-pdf-raster-v1",reasons:[]}};
}
