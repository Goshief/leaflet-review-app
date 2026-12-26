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
    const packLine=detail.find(w=>/^(?:cena za |pozdní sběr,\s*)?\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|ks)\b/i.test(w.text) && !/^[^,]*=/.test(w.text));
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

/** Read a unique printed page-wide date range, including explicitly split years.
 * Multiple distinct footers or invalid dates are ambiguous and stay in review. */
export function parseLidlPageValidity(text:string, dates:{from:string|null;to:string|null}):{from:string;to:string}|null {
  if(!dates.from || !dates.to) return null;
  const docFrom=Date.parse(dates.from),docTo=Date.parse(dates.to);
  if(!Number.isFinite(docFrom)||!Number.isFinite(docTo)||docTo<docFrom)return null;
  const date=(year:number,month:number,day:number)=>{
    const d=new Date(Date.UTC(year,month-1,day));
    return d.getUTCFullYear()===year&&d.getUTCMonth()===month-1&&d.getUTCDate()===day?d:null;
  };
  const pattern=/Nabídka zboží platí od\s+(\d{1,2})\.\s*(\d{1,2})\.(?:\s*(20\d{2}))?\s+do\s+(\d{1,2})\.\s*(\d{1,2})\.(?:\s*(20\d{2}))?/giu;
  const matches=[...text.matchAll(pattern)];
  if(!matches.length)return null;
  const found=new Map<string,{from:string;to:string}>();
  for(const m of matches){
    const years=m[3]?[Number(m[3])]:[...new Set([Number(dates.from.slice(0,4)),Number(dates.to.slice(0,4))])];
    const possible=[];
    for(const y of years){
      const from=date(y,Number(m[2]),Number(m[1]));
      if(!from)continue;
      let endYear=Number(m[6]??y);
      if(!m[6]&&(Number(m[5])<Number(m[2])||(Number(m[5])===Number(m[2])&&Number(m[4])<Number(m[1]))))endYear++;
      const to=date(endYear,Number(m[5]),Number(m[4]));
      if(!to||to<from||to.getTime()-from.getTime()>31*86400000||from.getTime()>docTo||to.getTime()<docFrom)continue;
      possible.push({from:from.toISOString().slice(0,10),to:to.toISOString().slice(0,10)});
    }
    if(possible.length!==1)return null;
    const value=possible[0]!;
    found.set(value.from+"|"+value.to,value);
  }
  return found.size===1?[...found.values()][0]!:null;
}

// Keep unknown prices visible to the reviewer without guessing a product.
export function reviewLidlPage(words:OcrWord[], rows:ExtractedCandidate[], page:number,
  dates:{from:string|null;to:string|null}, fallback:boolean) {
  const text=words.map(w=>w.text).join(" ").replace(/\s+/g," ");
  const validity=parseLidlPageValidity(text,dates);
  const expiry=validity?.to??null;
  const fullEdition=!!validity&&validity.from===dates.from&&validity.to===dates.to;
  const itemDateException=/platí do\s*\d|platí pouze|platí od\s*\d/i.test(text.replace(/Nabídka zboží platí od/gi,""));
  const risky=/známek|při koupi|[0-9]\s*\+\s*[0-9]\s*zdarma|pouze online|outlet|platí do\s*\d|aktivuj kup|(?:ml|kg|g|l)\s*\/\s*\d+\s*(?:ml|kg|g|l)\b/i.test(text);
  for(const row of rows){
    if(validity){
      row.field_evidence={...row.field_evidence,printed_page_validity:validity};
      if(!itemDateException){
        row.item_valid_to=validity.to;
        if(!fullEdition)row.item_valid_from=validity.from;
      }
    }
    const duplicate=rows.some(other=>other!==row && other.product_name===row.product_name && other.price_sale===row.price_sale);
    if(fallback || risky || itemDateException || duplicate || !fullEdition){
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
      leaflet_valid_from:dates.from,leaflet_valid_to:dates.to,item_valid_from:validity&&!fullEdition&&!itemDateException?validity.from:null,item_valid_to:itemDateException?null:expiry,
      loyalty_required:null,promo_label:null,promo_condition:null,minimum_quantity:null,
      field_evidence:{price_sale:evidence(w.text,[w]),...(validity?{printed_page_validity:validity}:{})},extraction_payload:{layout:"unmatched"},
      extractor_version:"lidl-unmatched-v1",confidence:0.1,status:"quarantine",
      review_reason:"Cena bez spolehlivě přiřazeného výrobku. Ověř v PDF."});
  }
  if(fallback)recoverCaptions(words,rows);
  return rows;
}


// Match stacked non-food captions to their price. Require mutual uniqueness,
// including when two products on one page have exactly the same price.
function recoverCaptions(words:OcrWord[], rows:ExtractedCandidate[]) {
  const labels=words.filter(w=>((w.h>=12.5&&w.h<=14.2)||(w.h>=20&&w.h<=21.5))&&/\p{L}/u.test(w.text));
  const blocks=labels.filter(w=>/^[\p{Lu}][\p{Lu}0-9-]{3,}(?:[ /]+[\p{Lu}]{2,})*$/u.test(w.text)).map(brand=>{
    const lines=[brand];
    for(let i=0;i<4;i++){
      const last=lines[lines.length-1]!;
      const next=labels.filter(w=>Math.abs(w.x-brand.x)<2 && last.y-w.y>0.85*brand.h && last.y-w.y<1.32*brand.h && Math.abs(w.h-brand.h)<1);
      if(next.length!==1||/^(?:Kč|Super cena|Lidl Plus|\d+ bodů)/i.test(next[0]!.text))break;
      lines.push(next[0]!);
    }
    return {brand,lines};
  }).filter(b=>b.lines.length>1);
  if(!blocks.length || (blocks.length===1 && blocks[0]!.brand.h<20))return;
  const prices=words.filter(w=>w.h>=35&&/^\d{1,5}[.,](?:\d{2}|-)\**$/.test(w.text.normalize("NFKC")));
  if(prices.length!==blocks.length)return;
  const links=prices.map(p=>blocks.filter(({brand:b,lines})=>{
    const dy=b.y-p.y, dx=b.x-p.x;
    const above=Math.abs(dx)<6 && dy>p.h && dy<=p.h*5.7 &&
      lines.at(-1)!.y>p.y+p.h && !prices.some(q=>q!==p&&Math.abs(q.x-p.x)<8&&q.y>p.y&&q.y<b.y);
    const right=dx>=p.w-3 && dx<=p.w+55 && dy>=-6 && dy<1.6*p.h;
    const left=dx<0&&dx>=-165&&Math.abs(dy)<1.5*p.h&&
      lines.every(w=>w.x+w.w<p.x+12);
    return above||right||left;
  }));
  // Propagate forced assignments only. A cycle means more than one
  // plausible placement. Never choose by price, input order or brand alone.
  const assigned=new Set<typeof blocks[number]>();
  const resolved=new Set<number>();
  for(;;){
    let progress=false;
    for(const [index,list] of links.entries()){
      if(resolved.has(index))continue;
      const available=list.filter(b=>!assigned.has(b));
      if(!available.length)return;
      if(available.length!==1)continue;
      links[index]=available;
      assigned.add(available[0]!);
      resolved.add(index);
      progress=true;
    }
    if(!progress)break;
  }
  if(resolved.size!==prices.length)return;
  for(const [i,p] of prices.entries()){
    const candidates=links[i]!;
    if(candidates.length!==1)continue;
    const block=candidates[0]!;
    if(links.filter(list=>list.includes(block)).length!==1)continue;
    const owners=rows.filter(row=>{
      const ev=row.field_evidence.price_sale as {bbox?:{x:number;y:number}}|undefined;
      const b=ev?.bbox;
      return b&&Math.abs(b.x-p.x)<4&&Math.abs(b.y-p.y)<4&&
        row.price_sale===amount({...p,text:p.text.replace(/\*+$/,"")});
    });
    if(owners.length!==1)continue;
    const row=owners[0]!;
    if(row.status!=="quarantine")continue;
    const name=block.lines.map(w=>w.text).join(" ");
    const club=words.filter(w=>/^S Lidl Plus$/i.test(w.text.trim()) &&
      Math.abs(w.x-p.x)<8 && w.y-p.y>p.h && w.y-p.y<1.4*p.h);
    const regular=words.filter(w=>w.h<0.35*p.h && /^\d+[.,](?:\d{2}|-)$/.test(w.text) &&
      Math.abs(w.y-p.y-p.h)<6 && w.x>p.x+p.w*0.72 && w.x<p.x+p.w+20 && amount(w)>amount(p));
    const box=area([...block.lines,p,...club,...(club.length===1&&regular.length===1?regular:[])]);
    if(prices.some(q=>q!==p&&q.x+q.w/2>box.x&&q.x+q.w/2<box.x+box.width&&
      q.y+q.h/2>box.y&&q.y+q.h/2<box.y+box.height))continue;
    if(club.length===1){
      row.loyalty_required=true;
      row.price_loyalty=row.price_sale;
      row.promo_label=club[0]!.text;
      row.field_evidence.price_loyalty=evidence(p.text,[p,...club]);
      if(regular.length===1){
        row.price_without_loyalty=amount(regular[0]!);
        row.field_evidence.price_without_loyalty=evidence(regular[0]!.text,regular);
      }
    }
    row.product_name=name;
    row.brand=block.brand.text;
    row.source_bbox=box;
    row.source_text=name+" "+p.text;
    row.field_evidence.product_name=evidence(name,block.lines);
    row.field_evidence.brand=evidence(block.brand.text,[block.brand]);
    row.extraction_payload.layout="lidl-caption-v1";
    row.confidence=0.45;
    row.review_reason="Název podle polohy popisku. Ponecháno v karanténě pro ověření podmínek.";
  }
}

