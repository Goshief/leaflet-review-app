import {parsePrintedUnit,normalizePrintedPack} from "./printed-units.ts";
import type { OcrWord } from "../ocr/types.ts";
import type { ExtractedCandidate } from "./extractor.ts";

// Profiles intentionally differ for the retailer's printed conditional-price vocabulary.
// Unknown layouts and online regional catalogs never qualify for PDF auto-approval.
export const READER_PROFILES:Record<string,{maxWidth:number;maxHeight:number;risk:RegExp}>={
 lidl:{maxWidth:210,maxHeight:145,risk:/lidl\s*plus|plus\s*cena|kup[oó]n/i},
 kaufland:{maxWidth:200,maxHeight:145,risk:/kaufland\s*card|k-card|xtra|extra\s*sleva/i},
 albert:{maxWidth:195,maxHeight:135,risk:/můj\s*albert|aplikac[ií]|albert\s*karta/i},
 billa:{maxWidth:195,maxHeight:135,risk:/billa\s*klub|klubov[áé]/i},
 penny:{maxWidth:190,maxHeight:130,risk:/penny\s*karta|penny\s*app/i},
 tesco:{maxWidth:190,maxHeight:130,risk:/clubcard|club\s*card/i},
 rossmann:{maxWidth:185,maxHeight:125,risk:/rossmann\s*club|rossmann\s*klub|aplikac[ií]/i},
 teta:{maxWidth:185,maxHeight:125,risk:/teta\s*klub|teta\s*karta|klubov[áé]/i},
};
type Box={x:number;y:number;width:number;height:number};
const norm=(s:unknown)=>String(s??"").normalize("NFC").toLowerCase().replace(/\s+/g," ").trim();
const num=(s:unknown)=>Number(String(s??"").replace(",","."));
const packRe=/^(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|ks)$/i;
const unitRe=/^\(?\s*(?:=\s*)?(1\s*kg|100\s*g|1\s*l|100\s*ml|1\s*ks)\s*=\s*(\d{1,4}[,.]\d{2})\s*(?:kč)?\s*\)?$/i;
const unitReverse=/^\(?\s*(\d{1,4}[,.]\d{2})\s*(?:kč)?\s*=\s*(1\s*kg|100\s*g|1\s*l|100\s*ml|1\s*ks)\s*\)?$/i;
const plainPrice=/^(\d{1,4}[,.]\d{2}|\d{1,4},-)(?:\s*Kč)?$/i;
const genericRisk=/\b(?:s\s+kartou|bez\s+karty|s\s+klubem|klubov[áé]|při\s+koupi|od\s+\d+\s*ks|kup[oó]n|aplikac[ií]|max\.?\s*\d+\s*(?:ks|kusů)|zdarma|druh[ýé]|vybrané|různé|jen\s+v|pouze|sobot[auy]|neděl[ei]|pátek|víkend|\d+\s*[x×+]\s*\d+)\b|\d{1,2}\.\s*\d{1,2}\.\s*[-–]/i;
// Deliberately limited positive recognition of unambiguous product nouns.
 // Brands alone cannot establish the product identity, even with correct arithmetic.
 const productNoun=/(?<![\p{L}\p{N}])(?:jogurt\p{L}*|tvaroh\p{L}*|máslo|mléko|sýr\p{L}*|smetana|šunka|salám\p{L}*|klobás\p{L}*|párk\p{L}*|vejce|banán\p{L}*|jablk\p{L}*|brambor\p{L}*|rajčat\p{L}*|okurk\p{L}*|mrkev|mandarink\p{L}*|jahod\p{L}*|zelí|pralink\p{L}*|mouka|rýže|těstovin\p{L}*|chléb|rohlík\p{L}*|sušenk\p{L}*|čokolád\p{L}*|káva|čaj|džus\p{L}*|limonád\p{L}*|pivo|olej|kečup|hořčice|tuňák\p{L}*|losos\p{L}*|krevety|kuřecí\s+(?:prsa|stehna|řízky)|vepřová\s+(?:kýta|pečeně|plec)|hovězí\s+(?:kýta|svíčková)|šampon\p{L}*|šampón\p{L}*|kondicionér\p{L}*|deodorant\p{L}*|antiperspirant\p{L}*|zubní\s+(?:pasta|kartáček)|mýdlo|sprchový\s+gel|prací\s+(?:gel|prášek|kapsle)|aviváž|čistič\p{L}*|krém\p{L}*|plenk\p{L}*|ubrousk\p{L}*|toaletní\s+papír|papírové\s+kapesníky|granul\p{L}*|konzerv\p{L}*|balzám\p{L}*|řasenk\p{L}*|rtěnk\p{L}*|vůně|parfém\p{L}*|saponát\p{L}*|čisticí\s+prostředek|tablety\s+do\s+myčky)(?![\p{L}\p{N}])/iu;
 const badName=/^(?:vybrané|pouze|sam[oó]obslužný|pultový|balení|více druhů|druhy|akce|sleva|cena|mix|od|do)(?:\s|$)|\b(?:samoobslužný|pultový|cena za|běžná cena|s kartou|sleva)\b/i;
function box(x:any):Box|null{
 if(!x)return null;
 const b="x0" in x?{x:x.x0,y:x.y0,width:x.x1-x.x0,height:x.y1-x.y0}:x;
 return [b.x,b.y,b.width,b.height].every(Number.isFinite)&&b.width>0&&b.height>0?b:null;
}
function inside(w:OcrWord,b:Box,pad=0){return w.x+w.w/2>=b.x-pad&&w.x+w.w/2<=b.x+b.width+pad&&w.y+w.h/2>=b.y-pad&&w.y+w.h/2<=b.y+b.height+pad;}
function overlap(a:Box,b:Box){return Math.min(a.x+a.width,b.x+b.width)>Math.max(a.x,b.x)&&Math.min(a.y+a.height,b.y+b.height)>Math.max(a.y,b.y);}
function money(s:string){const m=s.trim().match(plainPrice);return m?num(m[1].replace(",-",",00")):null;}
function evidence(c:ExtractedCandidate,key:string){return c.field_evidence?.[key] as {raw_text?:string;bbox?:unknown;source?:string}|null;}
function groups(ws:OcrWord[]){
 const rows:OcrWord[][]=[];
 for(const w of [...ws].sort((a,b)=>b.y-a.y||a.x-b.x)){
  const r=rows.find(r=>Math.abs(r[0].y-w.y)<=Math.max(2,Math.min(r[0].h,w.h)*.35));
  if(r)r.push(w);else rows.push([w]);
 }
 return rows.flatMap(r=>{
  const out:string[]=[];let run:OcrWord[]=[];
  for(const w of r.sort((a,b)=>a.x-b.x)){
   if(run.length&&w.x-run[run.length-1].x-run[run.length-1].w>Math.max(7,w.h*.9)){out.push(run.map(x=>x.text).join(" "));run=[];}
   run.push(w);
  }
  if(run.length)out.push(run.map(x=>x.text).join(" "));
  return out;
 });
}
function measure(q:number,u:string):[string,number]{return u==="kg"?["mass",q*1000]:u==="g"?["mass",q]:u==="l"?["volume",q*1000]:u==="ml"?["volume",q]:["count",q];}
export function verifyPrintedOffer(c:ExtractedCandidate,words:OcrWord[],retailer:string,dates:{from:string|null;to:string|null},peers:ExtractedCandidate[]){
 const reasons:string[]=[];
 const profile=READER_PROFILES[retailer],b=box(c.source_bbox),ne=evidence(c,"product_name"),pe=evidence(c,"price_sale");
 const nb=box(ne?.bbox),pb=box(pe?.bbox);
 if(!profile)reasons.push("unsupported_retailer");
 if(!b||!nb||!pb)reasons.push("missing_spatial_evidence");
 if(!c.product_name||badName.test(c.product_name)||c.product_name.length<3||c.product_name.length>75)reasons.push("invalid_product_name");
 if(!productNoun.test(c.product_name??""))reasons.push("product_identity_not_specific");
 if(!dates.from||!dates.to||dates.from>dates.to||c.leaflet_valid_from!==dates.from||c.leaflet_valid_to!==dates.to||c.item_valid_from||c.item_valid_to)reasons.push("ambiguous_validity");
 if(c.loyalty_required||c.price_loyalty!=null||c.price_without_loyalty!=null||c.minimum_quantity!=null||c.promo_condition||c.promo_label)reasons.push("conditional_offer");
 if(c.price_sale==null||!Number.isFinite(c.price_sale)||c.price_sale<=0)reasons.push("invalid_price");
 if(c.extraction_payload?.ambiguous_name)reasons.push("competing_names");
 if(profile&&b&&nb&&pb){
  const local=words.filter(w=>inside(w,b,8));
  const vicinity=words.filter(w=>inside(w,b,Math.max(12,pb.height*.5)));
  const text=groups(vicinity).join(" | ");
  if(genericRisk.test(text)||profile.risk.test(text)||genericRisk.test(c.source_text??"")||profile.risk.test(c.source_text??""))reasons.push("printed_condition");
  if(b.width>profile.maxWidth||b.height>profile.maxHeight||overlap(nb,pb))reasons.push("oversized_or_overlapping_block");
  const nameWords=words.filter(w=>inside(w,nb,0));
  const nameLines=groups(nameWords);
  const sameColumn=nameWords.length>0&&Math.max(...nameWords.map(w=>w.x))-Math.min(...nameWords.map(w=>w.x))<=Math.max(4,Math.min(...nameWords.map(w=>w.h))*.65);
  const nameAdjacent=nb.height<=Math.max(...nameWords.map(w=>w.h),1)*2.8;
  if((nameLines.length!==1&&!(nameLines.length===2&&sameColumn&&nameAdjacent))||norm(nameLines.join(" "))!==norm(c.product_name)||norm(ne?.raw_text)!==norm(c.product_name))reasons.push("name_not_exact_single_run");
  const prices=words.filter(w=>inside(w,pb,0)&&money(w.text)===c.price_sale);
  if(prices.length!==1||money(String(pe?.raw_text??""))!==c.price_sale)reasons.push("price_not_exact");
  const competing=vicinity.filter(w=>money(w.text)!=null&&w.h>=pb.height*.65&&!inside(w,pb,0));
  if(competing.length||peers.some(x=>x!==c&&x.candidate_key!==c.candidate_key&&box(x.source_bbox)&&overlap(b,box(x.source_bbox)!)))reasons.push("competing_price_or_block");
  const pack=norm(c.pack_text).match(packRe);
  const runs=groups(local);
  const printedUnit=runs.flatMap(s=>{const m=parsePrintedUnit(s,retailer);return m?[{unit:norm(m.unit).replace(/ /g,""),value:m.value}]:[];});
  if(!pack||c.pack_qty!==1||num(pack[1])!==c.pack_unit_qty||norm(pack[2])!==norm(c.pack_unit)||runs.filter(s=>norm(normalizePrintedPack(s))===norm(c.pack_text)).length!==1)reasons.push("pack_not_independently_printed");
  if(printedUnit.length!==1||c.price_per_unit==null||printedUnit[0].value!==c.price_per_unit||printedUnit[0].unit!==norm(c.price_per_unit_unit).replace(/ /g,""))reasons.push("unit_price_not_independently_printed");
  if(pack&&printedUnit.length===1){
   const u=printedUnit[0];const m=u.unit.match(/^(\d+)(kg|g|ml|l|ks)$/);if(!m){reasons.push("unsupported_unit_basis");return {version:"printed-offer-v1",profile:retailer,pass:false,reasons:[...new Set(reasons)]};}
   const [kind,size]=measure(num(pack[1]),pack[2].toLowerCase());const [basis,base]=measure(num(m[1]),m[2]);
   if(kind!==basis||Math.abs(size/base*u.value-Number(c.price_sale))>Math.max(.025,size/base*.005+.01))reasons.push("unit_price_arithmetic_mismatch");
  }
 }
 return {version:"printed-offer-v1",profile:retailer,pass:reasons.length===0,reasons:[...new Set(reasons)]};
}
export function annotatePrintedOffer(c:ExtractedCandidate,words:OcrWord[],retailer:string,dates:{from:string|null;to:string|null},peers:ExtractedCandidate[]):ExtractedCandidate{
 const result=verifyPrintedOffer(c,words,retailer,dates,peers);
 return {...c,extraction_payload:{...c.extraction_payload,printed_verification:result},status:result.pass?"unreviewed":c.status,review_reason:result.pass?"Ověřený tištěný název, cena, balení a jednotkový přepočet; připraveno k bezpečnému schválení.":c.review_reason};
}
