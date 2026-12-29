import type { ExtractedCandidate } from "./extractor.ts";
import type { OcrWord } from "../ocr/types.ts";
import { findPennyProductBlocks, type PennyPrintedBlock } from "./penny-product-blocks.ts";
import { findRetailerPrintedBlocks } from "./retailer-printed-blocks.ts";
type Box=PennyPrintedBlock["box"];
type Evidence={raw_text?:unknown;bbox?:Box;source?:unknown};
const normalize=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const amount=(s:string)=>Number(s.replace(",","."));
const box=(ws:OcrWord[]):Box=>{const x=Math.min(...ws.map(w=>w.x)),y=Math.min(...ws.map(w=>w.y));return {x,y,width:Math.max(...ws.map(w=>w.x+w.w))-x,height:Math.max(...ws.map(w=>w.y+w.h))-y};};
const within=(w:OcrWord,b:Box)=>w.x>=b.x-2&&w.y>=b.y-2&&w.x+w.w<=b.x+b.width+2&&w.y+w.h<=b.y+b.height+2;
const evidence=(raw_text:string,bbox:Box)=>({raw_text,bbox,source:"pdf_text"});
const dim=(u:string)=>/^(kg|g)$/.test(u)?"mass":/^(ml|l)$/.test(u)?"volume":"count";
const base=(q:number,u:string)=>q*(/^(kg|l)$/.test(u)?1000:1);
const unsafe=/\b(?:clubcard|klub|kartou|kupon|kupón|při koupi|při nákupu|zdarma|pouze|vybrané druhy|různé druhy|více druhů|další druhy|max\.?|nákup\/den|online|outlet|platí od|platí do)\b|\d\s*\+\s*\d/iu;
function anchorMatch(row:ExtractedCandidate,b:PennyPrintedBlock){
 const a=row.extraction_payload.main_price as {x?:number;y?:number;raw?:string}|undefined;
 return !!a&&a.raw===b.anchor.raw&&Math.abs(Number(a.x)-b.anchor.x)<.2&&Math.abs(Number(a.y)-b.anchor.y)<.2&&Math.abs(Number(row.price_sale)-b.sale)<.001;
}
/** For other retailers use existing reader's actual isolated text block, never
 * manufacture a product merely from a matching number. Lidl workflow unchanged. */
export function otherPrintedBlocks(rows:ExtractedCandidate[],words:OcrWord[]):PennyPrintedBlock[]{
 const result:PennyPrintedBlock[]=[];
 for(const r of rows){
  if(r.status!=="unreviewed"||!r.product_name||!r.source_bbox||r.price_sale==null||r.price_sale<=0||r.pack_qty!==1||!r.pack_unit_qty||!r.pack_unit||!r.pack_text||r.loyalty_required||r.price_loyalty!=null||r.price_without_loyalty!=null||r.promo_condition||r.promo_label||r.minimum_quantity!=null||r.item_valid_from||r.item_valid_to||unsafe.test(r.source_text??""))continue;
  const n=r.field_evidence.product_name as Evidence|undefined,pr=r.field_evidence.price_sale as Evidence|undefined,u=r.field_evidence.price_per_unit as Evidence|undefined;
  const a=r.extraction_payload.main_price as {x?:number;y?:number;raw?:string}|undefined;
  if(!n?.bbox||!pr?.bbox||!a||n.source!=="pdf_text"||typeof n.raw_text!=="string"||normalize(n.raw_text)!==normalize(r.product_name))continue;
  const p=words.filter(w=>w.text===a.raw&&Math.abs(w.x-Number(a.x))<.2&&Math.abs(w.y-Number(a.y))<.2);
  if(p.length!==1)continue;
  const pack=words.filter(w=>within(w,r.source_bbox!)&&(normalize(w.text)===normalize(r.pack_text!)||normalize(w.text)===normalize("cena za "+r.pack_text!)||normalize(w.text)===normalize("cena za "+r.pack_text!+" /")));
  const names=words.filter(w=>within(w,n.bbox!)).sort((a,b)=>Math.abs(a.y-b.y)<2?a.x-b.x:b.y-a.y);
  if(pack.length!==1||!names.length||normalize(names.map(w=>w.text).join(" "))!==normalize(r.product_name))continue;
  const derived=r.price_per_unit==null&&r.price_per_unit_unit==null;
  if(!derived&&(!u?.bbox||u.source!=="pdf_text"||!r.price_per_unit||!r.price_per_unit_unit))continue;
  const unitBasis=derived?(r.pack_unit==="g"?"100g":r.pack_unit==="ml"?"100ml":"1"+r.pack_unit):r.price_per_unit_unit!.replace(/\s+/g,"");
  const unit=/^(1|100)(kg|g|l|ml|ks)$/i.exec(unitBasis);
  if(!unit||dim(r.pack_unit)!==dim(unit[2]!.toLowerCase()))continue;
  const unitPrice=derived?Math.round(r.price_sale*base(Number(unit[1]),unit[2]!)/base(r.pack_unit_qty,r.pack_unit)*100)/100:r.price_per_unit!;
  if(unitPrice<=0||Math.abs(r.price_sale*base(Number(unit[1]),unit[2]!)/base(r.pack_unit_qty,r.pack_unit)-unitPrice)>.015)continue;
  const units=derived?pack:words.filter(w=>within(w,u!.bbox!));
  if(!units.length)continue;
  const b=box([...p,...pack,...names,...units]);
  if(words.some(w=>w!==p[0]&&within(w,b)&&w.h>=p[0]!.h*.75&&/^\d{1,4}[,.]\d{2}$/.test(w.text)))continue;
  result.push({anchor:{x:p[0]!.x,y:p[0]!.y,raw:p[0]!.text},name:r.product_name,caption:r.product_name,detail:"",packText:r.pack_text,qty:r.pack_unit_qty,packUnit:r.pack_unit,unitPrice,unitBasis,unitDerived:derived,sale:r.price_sale,old:null,box:b,nameBox:box(names),captionBox:box(names),packBox:box(pack),unitBox:box(units),priceBox:box(p),warnings:[]});
 }
 return result;
}
export function mergeBlocks(primary:PennyPrintedBlock[],secondary:PennyPrintedBlock[]){
 const result=primary.slice();
 for(const b of secondary){const i=result.findIndex(x=>Math.abs(x.anchor.x-b.anchor.x)<.2&&Math.abs(x.anchor.y-b.anchor.y)<.2);
  if(i<0){result.push(b);continue;}
  const a=result[i]!;if(normalize(a.name)!==normalize(b.name)||a.qty!==b.qty||a.packUnit!==b.packUnit)result[i]={...a,warnings:[...a.warnings,"different_caption_evidence"]};
 }return result;
}
export function attachPrintedBlocks(rows:ExtractedCandidate[],words:OcrWord[],retailer:string,edition:{sourceSha:string;pageHash:string;pageNo:number;from:string|null;to:string|null}){
 if(retailer==="lidl")return;
 const blocks=retailer==="penny"?findPennyProductBlocks(words):mergeBlocks(findRetailerPrintedBlocks(words),otherPrintedBlocks(rows,words));
 for(const b of blocks){
  let row=rows.find(r=>anchorMatch(r,b));
  // Existing generic extractor can miss a small but genuine printed sale anchor.
  // Add only an independently printed, arithmetically corroborated block.
  if(!row&&!b.warnings.length){
   row={candidate_key:`p${edition.pageNo}-printed-aligned-v1-${Math.round(b.anchor.x*10)}-${Math.round(b.anchor.y*10)}`,page_no:edition.pageNo,source_bbox:b.box,source_text:b.caption,product_name:null,brand:null,variant:null,pack_qty:null,pack_unit:null,pack_unit_qty:null,pack_text:null,price_sale:b.sale,price_standard:null,price_loyalty:null,price_without_loyalty:null,price_per_unit:null,price_per_unit_unit:null,leaflet_valid_from:edition.from,leaflet_valid_to:edition.to,item_valid_from:null,item_valid_to:null,loyalty_required:null,promo_label:null,promo_condition:null,minimum_quantity:null,field_evidence:{price_sale:evidence(b.anchor.raw,b.priceBox)},extraction_payload:{main_price:b.anchor},extractor_version:"printed-block-v1",confidence:.5,status:"quarantine",review_reason:"Doložená cenová kotva; čeká na nezávislou vizuální kontrolu."};
   rows.push(row);
  }
  if(!row)continue;
  row.extraction_payload={...row.extraction_payload,printed_aligned_block_v1:{...b,source_sha256:edition.sourceSha,page_text_sha256:edition.pageHash,verified_arithmetic:!b.unitDerived,visual_verified:false,profile:retailer}};
  if(!b.warnings.length&&!unsafe.test(b.caption)&&!row.promo_condition&&!row.promo_label&&row.minimum_quantity==null&&!row.loyalty_required&&row.price_loyalty==null&&row.price_without_loyalty==null){
   row.product_name=[b.name,b.detail.replace(/\s*\|\s*/g," ")].filter(Boolean).join(" ");row.variant=b.detail||null;row.pack_qty=1;row.pack_unit=b.packUnit;row.pack_unit_qty=b.qty;row.pack_text=b.packText;row.price_per_unit=b.unitPrice;row.price_per_unit_unit=b.unitBasis;row.source_bbox=b.box;
   row.field_evidence={...row.field_evidence,product_name:evidence(b.name,b.nameBox),pack_text:evidence(b.packText,b.packBox),price_per_unit:b.unitDerived?{source:"calculated",raw_text:b.unitBasis+" "+b.unitPrice,bbox:b.unitBox}:evidence(b.unitBasis+" "+b.unitPrice,b.unitBox),price_sale:evidence(b.anchor.raw,b.priceBox)};
   row.extraction_payload={...row.extraction_payload,previous_name_candidates:row.extraction_payload.name_candidates??[],previous_name_lines:row.extraction_payload.name_lines??[],name_candidates:[row.product_name],name_lines:[row.product_name]};
   row.status="quarantine";row.review_reason="Tištěný blok doložen názvem, balením a jednotkovou cenou. Čeká na vizuální kontrolu.";
  }
 }
}
