import type { OcrWord } from "../ocr/types.ts";
import type { ExtractedCandidate } from "./extractor.ts";

function area(words: OcrWord[]) {
  const x=Math.min(...words.map(w=>w.x)), y=Math.min(...words.map(w=>w.y));
  return {x,y,width:Math.max(...words.map(w=>w.x+w.w))-x,height:Math.max(...words.map(w=>w.y+w.h))-y};
}
function evidence(raw_text:string, words:OcrWord[]) {
  return {raw_text,bbox:area(words),source:"pdf_text"};
}
function amount(w:OcrWord) { return Number(w.text.normalize("NFKC").replace(",","." ).replace(/\.-$/,".00")); }

// Lidl digital food layout: large price, aligned stack of bold names and smaller pack lines.
// Fall back for other templates. Do not mix partial results from competing page readers.
export function lidlLayout(words:OcrWord[],page:number,dates:{from:string|null;to:string|null}):ExtractedCandidate[]|null {
  const stamps=words.find(w=>/známek|známka|sbírejte body/i.test(w.text));
  const seen=new Set<string>();
  words=words.filter(w=>{
    const key=JSON.stringify([w.text,Math.round(w.x),Math.round(w.y)]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const prices=words.filter(w=>/^\d{1,5}[.,](?:\d{2}|-)$/.test(w.text.normalize("NFKC")) && amount(w)>0);
  const large=prices.filter(w=>w.h>=35);
  const anchors=large.filter(w=>!large.some(b=>b.h>1.6*w.h && Math.abs(b.x-w.x)<9 && w.y>b.y && w.y-b.y<2*b.h));
  if (!anchors.length) return null;
  const labels=words.filter(w=>w.h>=12.5 && w.h<13.4 && /\p{L}/u.test(w.text) &&
    !/Lidl Plus|Ušetřete|Platí |^Super cena|=|Kč|kupón/i.test(w.text));
  const used=new Set<OcrWord>();
  const result:ExtractedCandidate[]=[];
  for (const a of anchors) {
    const above=labels.filter(w=>Math.abs(w.x-a.x)<6 && w.y>a.y+a.h && w.y<a.y+3.15*a.h+12);
    const side=labels.filter(w=>Math.abs(w.x-a.x-a.w)<21 && w.y>=a.y && w.y<=a.y+a.h*1.35);
    if (above.length && side.length) return null;
    const left=labels.filter(w=>a.x-w.x>0 && a.x-w.x<155 && Math.abs(a.x-w.x-w.w)<24 && Math.abs(w.y-a.y-a.h)<12);
    const names=(above.length?above:side.length?side:left).sort((l,r)=>r.y-l.y);
    if (!names.length || names.some((w,i)=>used.has(w) || (i>0 && names[i-1]!.y-w.y>20))) return null;
    names.forEach(w=>used.add(w));
    const last=names[names.length-1]!;
    const detail=words.filter(w=>Math.abs(w.x-last.x)<6 && w.h>=9 && w.h<11.5 &&
      w.y<last.y && w.y>=Math.max(last.y-61,a.y-2) && !prices.includes(w)).sort((l,r)=>r.y-l.y);
    const multiLine=detail.find(w=>/^\d+\s*[x×]\s*\d+(?:[.,]\d+)?\s*(kg|g|ml|l|ks)\b/i.test(w.text));
    const multi=multiLine?.text.match(/^(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|ks)\b/i);
    const packLine=detail.find(w=>/^(?:cena za )?\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|ks)\b/i.test(w.text) && !/^[^,]*=/.test(w.text));
    const pack=packLine?.text.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|ks)\b/i);
    const piece=detail.find(w=>/^kus$/i.test(w.text));
    const club=words.find(w=>/^S Lidl Plus$/i.test(w.text) && Math.abs(w.x-a.x)<10 && w.y>a.y && w.y-a.y<1.8*a.h);
    const regular=club && prices.find(w=>Math.abs(w.x-a.x)<9 && w.y>club.y && w.y-club.y<a.h*.6 && w.h<a.h*.7 && amount(w)>amount(a));
    const old=prices.find(w=>w.h<a.h*.32 && w.x>a.x+.75*a.h && w.x<a.x+1.9*a.h &&
      w.y>a.y+.4*a.h && w.y<a.y+1.15*a.h && amount(w)>amount(a));
    const name=names.map(w=>w.text).join(" ");
    const block=[...names,...detail,a,...[club,regular,old].filter((w):w is OcrWord=>!!w)];
    const price=amount(a);
    const condition=detail.map(w=>w.text).join(" ").match(/max\.\s*\d+[^|]{0,40}na nákup/i)?.[0];
    const promo=[club?.text,condition,stamps?"Vyžaduje kontrolu věrnostních známek":null].filter(Boolean).join(" · ") || null;
    const brand=names.length>1 && /^[A-ZÁ-Ž][A-ZÁ-Ž .&-]+$/.test(names[0]!.text)?names[0]!.text:null;
    result.push({
      candidate_key:`p${page}-lidl-layout-${Math.round(a.x)}-${Math.round(a.y)}`,
      page_no:page,source_bbox:area(block),source_text:block.map(w=>w.text).join(" | "),
      product_name:name,brand,variant:null,pack_qty:multi?Number(multi[1]):pack||piece?1:null,
      pack_unit:multi?.[3]?.toLowerCase()??pack?.[2]?.toLowerCase()??(piece?"ks":null),
      pack_unit_qty:multi?Number(multi[2]!.replace(",",".")):pack?Number(pack[1]!.replace(",",".")):piece?1:null,pack_text:multi?.[0]??pack?.[0]??piece?.text??null,
      price_sale:price,price_standard:old?amount(old):null,price_loyalty:club?price:null,
      price_without_loyalty:regular?amount(regular):null,
      price_per_unit:null,price_per_unit_unit:null,leaflet_valid_from:dates.from,leaflet_valid_to:dates.to,
      item_valid_from:null,item_valid_to:null,loyalty_required:club?true:null,promo_label:club?.text??null,
      promo_condition:promo,minimum_quantity:null,
      field_evidence:{product_name:evidence(name,names),price_sale:evidence(a.text,[a]),
        price_loyalty:club?evidence(a.text,[a,club]):null,
        price_without_loyalty:regular?evidence(regular.text,[regular]):null,
        price_standard:old?evidence(old.text,[old]):null,
        pack_text:multiLine?evidence(multiLine.text,[multiLine]):packLine?evidence(packLine.text,[packLine]):piece?evidence(piece.text,[piece]):null},
      extraction_payload:{layout:"lidl-food",main_price:{x:a.x,y:a.y,height:a.h,value:price,raw:a.text}},
      extractor_version:"lidl-food-v1",confidence:stamps ? .35 : .75,status:stamps?"quarantine":"unreviewed",
      review_reason:stamps?"Ověř nutný počet známek v letáku.":"Zkontroluj cenu, balení a podmínky akce podle PDF.",
    });
  }
  return result;
}

// Keep unknown prices visible to the reviewer without guessing a product.
export function reviewLidlPage(words:OcrWord[], rows:ExtractedCandidate[], page:number,
  dates:{from:string|null;to:string|null}, fallback:boolean) {
  const text=words.map(w=>w.text).join(" ").replace(/\s+/g," ");
  const range=text.match(/Nabídka zboží platí od (\d+)\. *(\d+)\. do (\d+)\. *(\d+)\.(?: (20\d{2}))?/i);
  let expiry:string|null=null;
  if(range && dates.from && dates.from.slice(5)===range[2]!.padStart(2,"0")+"-"+range[1]!.padStart(2,"0")){
    const year=Number(range[5]??dates.from.slice(0,4));
    const end=new Date(Date.UTC(year,Number(range[4])-1,Number(range[3])));
    if(end.getUTCMonth()===Number(range[4])-1 && end.getUTCDate()===Number(range[3]) &&
       end.getTime()>=Date.parse(dates.from) && end.getTime()-Date.parse(dates.from)<=31*86400000)
      expiry=end.toISOString().slice(0,10);
  }
  const risky=/známek|při koupi|[0-9]\s*\+\s*[0-9]\s*zdarma|pouze online|outlet|platí do\s*\d|aktivuj kup|(?:ml|kg|g|l)\s*\/\s*\d+\s*(?:ml|kg|g|l)\b/i.test(text);
  for(const row of rows){
    if(expiry) row.item_valid_to=expiry;
    const duplicate=rows.some(other=>other!==row && other.product_name===row.product_name && other.price_sale===row.price_sale);
    if(fallback || risky || duplicate || !expiry || expiry!==dates.to){
      row.status="quarantine";
      row.review_reason=duplicate?"Ověř opakovanou položku proti viditelné stránce PDF.":
        "Ověř rozložení, podmínky a platnost na stránce PDF. "+(row.review_reason??"");
    }
  }
  for(const w of words){
    const raw=w.text.normalize("NFKC").replace(/\*+$/,"");
    if(w.h<30 || !/^\d{1,5}[.,](?:\d{2}|-)$/.test(raw))continue;
    const price=Number(raw.replace(",",".").replace(/\.-$/,".00"));
    if(!(price>0) || rows.some(r=>{
      const b=r.source_bbox;
      return b && [r.price_sale,r.price_without_loyalty,r.price_standard].includes(price) &&
        w.x>=b.x-4 && w.x<=b.x+b.width+4 && w.y>=b.y-4 && w.y<=b.y+b.height+4;
    }))continue;
    rows.push({candidate_key:"p"+page+"-unmatched-"+Math.round(w.x)+"-"+Math.round(w.y),page_no:page,
      source_bbox:area([w]),source_text:w.text,product_name:null,brand:null,variant:null,
      pack_qty:null,pack_unit:null,pack_unit_qty:null,pack_text:null,price_sale:price,price_standard:null,
      price_loyalty:null,price_without_loyalty:null,price_per_unit:null,price_per_unit_unit:null,
      leaflet_valid_from:dates.from,leaflet_valid_to:dates.to,item_valid_from:null,item_valid_to:expiry,
      loyalty_required:null,promo_label:null,promo_condition:null,minimum_quantity:null,
      field_evidence:{price_sale:evidence(w.text,[w])},extraction_payload:{layout:"unmatched"},
      extractor_version:"lidl-unmatched-v1",confidence:0.1,status:"quarantine",
      review_reason:"Cena bez spolehlivě přiřazeného výrobku. Ověř v PDF."});
  }
  return rows;
}
