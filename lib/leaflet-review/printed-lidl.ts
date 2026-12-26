import type {OcrWord} from "../ocr/types.ts";
import type {ExtractedCandidate} from "./extractor.ts";
import {isNonProductName} from "./approval-policy.ts";

type Edition = {id:string; sourceUrl:string|null; sha256:string; pageCount:number; expectedPageCount:number|null|undefined; from:string|null; to:string|null};
const amount=(v:string)=>Number(v.replace(",","."));
const norm=(v:string)=>v.normalize("NFKC").replace(/\s+/g," ").trim();

/** A narrow proof for the existing printed-offer RPC. Unknown layouts stay in review. */
export function preparePrintedLidl(row:ExtractedCandidate,words:OcrWord[],edition:Edition):boolean {
  if(!edition.id||!edition.from||!edition.to||!edition.sourceUrl||!/^https:\/\/assets\.leaflets\.schwarz\/leaflets\/pdfs\//.test(edition.sourceUrl)
    ||edition.expectedPageCount!==edition.pageCount||!Number.isInteger(edition.pageCount)||! /^[a-f0-9]{64}$/.test(edition.sha256)
    ||row.page_no<1||row.page_no>edition.pageCount||row.status!=="unreviewed"||row.extractor_version!=="lidl-food-v1"
    ||row.item_valid_from!==null||row.item_valid_to!==edition.to||row.leaflet_valid_from!==edition.from||row.leaflet_valid_to!==edition.to
    ||!row.product_name||isNonProductName(row.product_name)||!row.source_bbox||row.pack_qty!==1||!row.pack_unit_qty||!row.pack_unit
    ||row.price_standard!==null||row.price_loyalty!==null||row.price_without_loyalty!==null||row.loyalty_required===true
    ||row.promo_label!==null||row.promo_condition!==null||row.minimum_quantity!==null||!row.price_sale||row.price_sale<=0)return false;
  const b=row.source_bbox;
  const within=(w:OcrWord)=>w.x>=b.x-1&&w.y>=b.y-1&&w.x+w.w<=b.x+b.width+1&&w.y+w.h<=b.y+b.height+1;
  const local=words.filter(within);
  const localText=local.map(w=>w.text).join(" ");
  if(/lidl plus|kup[oó]n|známk|při koupi|při nákupu|max\.|zdarma|pouze|platí do|\d\s*\+\s*\d/iu.test(localText))return false;
  const prices=local.filter(w=>w.h>=30&&/^\d{1,5}[.,]\d{2}$/.test(norm(w.text)));
  if(prices.length!==1||amount(prices[0]!.text)!==row.price_sale)return false;
  const anchor=prices[0]!;
  // Only an explicit unconditional "Super cena" label immediately above this anchor.
  const above=local.filter(w=>Math.abs(w.x-anchor.x)<7&&w.y>anchor.y&&w.y-anchor.y<2*anchor.h&&w.h>=15&&w.h<=30);
  if(!above.some(w=>norm(w.text)==="Super cena")&&!(above.some(w=>norm(w.text)==="Super")&&above.some(w=>norm(w.text)==="cena")))return false;
  // Pull the printed unit-price independently from the positioned text layer.
  const units=local.flatMap(w=>{
    const m=norm(w.text).match(/^(1|100)\s*(kg|g|l|ml|ks)\s*=\s*(\d{1,6}[.,]\d{2})\s*Kč$/iu);
    return m?[{word:w,basis:m[1]+" "+m[2]!.toLowerCase(),price:amount(m[3]!)}]:[];
  });
  const pack=local.filter(w=>{const m=norm(w.text).match(/^(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|ks)\b(?!\s*=)/iu);return !!m&&amount(m[1]!)===row.pack_unit_qty&&m[2]!.toLowerCase()===row.pack_unit;});
  if(units.length!==1||pack.length!==1)return false;
  const u=units[0]!;
  const quantities:Record<string,number>={ "1 kg:g":.001,"1 kg:kg":1,"100 g:g":.01,"100 g:kg":10,"1 l:ml":.001,"1 l:l":1,"100 ml:ml":.01,"100 ml:l":10,"1 ks:ks":1 };
  const quantity=(quantities[u.basis+":"+row.pack_unit]??0)*row.pack_unit_qty;
  if(!quantity||!Number.isFinite(u.price)||u.price<=0||Math.abs(quantity*u.price-row.price_sale)>Math.max(.025,quantity*.005+.01))return false;
  // Product name evidence must be contained in the exact block, not elsewhere on page.
  const nameEvidence=row.field_evidence.product_name as {raw_text?:unknown;source?:unknown}|undefined;
  const nameWords=local.filter(w=>w.h>=12.5&&w.h<13.4&&/\p{L}/u.test(w.text)).sort((a,b)=>b.y-a.y);
  if(nameEvidence?.source!=="pdf_text"||nameEvidence.raw_text!==row.product_name||norm(nameWords.map(w=>w.text).join(" "))!==norm(row.product_name))return false;
  row.price_per_unit=u.price;
  row.price_per_unit_unit=u.basis;
  row.field_evidence={...row.field_evidence,price_per_unit:{source:"pdf_text",raw_text:u.word.text,bbox:{x:u.word.x,y:u.word.y,width:u.word.w,height:u.word.h}},printed_page_valid_to:row.item_valid_to};
  // This is the explicitly verified edition-level validity, not a shorter item override.
  row.item_valid_to=null;
  row.extraction_payload={...row.extraction_payload,printed_verification:{version:"printed-offer-v1",pass:true,profile:"lidl",edition_verified:true,document_id:edition.id,source_url:edition.sourceUrl,source_sha256:edition.sha256,reasons:[]}};
  return true;
}
