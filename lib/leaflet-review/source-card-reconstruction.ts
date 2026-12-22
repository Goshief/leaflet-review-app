import type {OcrWord} from "../ocr/types.ts";
import {parsePrintedUnit} from "./printed-units.ts";
import {isNonProductName} from "./approval-policy.ts";
type Box={x:number;y:number;width:number;height:number};
type Run={text:string;box:Box;words:OcrWord[]};
function bounds(words:OcrWord[]):Box{
 const x=Math.min(...words.map(w=>w.x)),y=Math.min(...words.map(w=>w.y));
 return{x,y,width:Math.max(...words.map(w=>w.x+w.w))-x,height:Math.max(...words.map(w=>w.y+w.h))-y};
}
const right=(b:Box)=>b.x+b.width;
const top=(b:Box)=>b.y+b.height;
const centered=(b:Box)=>b.x+b.width/2;
const aligned=(a:Box,b:Box)=>Math.min(Math.abs(a.x-b.x),Math.abs(right(a)-right(b)))<=3;
const risk=/(?:při\s+koupi|při\s+nákupu|\b(?:clubcard|xtra|klub|kartou|kart[ayu]|kup[oó]n|zdarma|platí)\b|\d+\s*[x×+]\s*\d+|\d{1,2}\.\s*\d{1,2}\.)/iu;
function runs(words:OcrWord[]):Run[]{
 const rows:OcrWord[][]=[];
 for(const w of words.filter(w=>w.text.trim()&&[w.x,w.y,w.w,w.h].every(Number.isFinite)&&w.w>0&&w.h>0).sort((a,b)=>b.y-a.y||a.x-b.x)){
  const row=rows.find(r=>Math.abs(r[0].y-w.y)<=Math.max(1.6,Math.min(w.h,r[0].h)*.3));
  if(row)row.push(w);else rows.push([w]);
 }
 return rows.flatMap(row=>{
  const groups:OcrWord[][]=[];
  for(const w of row.sort((a,b)=>a.x-b.x)){
   const current=groups.at(-1),last=current?.at(-1);
   if(last&&w.x-last.x-last.w<=Math.max(4,Math.min(last.h,w.h)*1.3)&&w.x>=last.x+last.w-2)current!.push(w);
   else groups.push([w]);
  }
  return groups.map(words=>({words,box:bounds(words),text:words.map(w=>w.text.trim()).join(" ").replace(/\s+/g," ").trim()}));
 });
}
function amount(s:string){
 const m=s.match(/^(\d{1,4})[,.](\d{2}|-)$/);
 return m?Number(m[1])+ (m[2]==="-"?0:Number(m[2])/100):null;
}
function pack(s:string){
 const m=s.match(/^(?:[•·]\s*)?(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|ks)(?:\s*(?:[-–]\s*)?balení)?$/i);
 return m?{qty:Number(m[1].replace(",",".")),unit:m[2].toLowerCase()}:null;
}
function quantity(q:number,u:string):[string,number]{return u==="kg"?["mass",q*1000]:u==="g"?["mass",q]:u==="l"?["volume",q*1000]:u==="ml"?["volume",q]:["count",q];}
export type ReconstructedCard={name:string;price:number;packQty:number;packUnit:string;unitPrice:number;unitBasis:string;nameBox:Box;priceBox:Box;packBox:Box;unitBox:Box;sourceBox:Box;sourceText:string;variant?:string;jointPackUnit?:string;jointNamePack?:string};
/**
 * Independent source-label reconstruction. Unit-price arithmetic links a printed
 * quantity to one sale-price anchor; a stacked name must align with the same label.
 * No confidence boost or publication proof: the result still needs independent raster
 * verification, condition/edition checks and review of conflicting prior identity.
 */
export function reconstructPrintedCards(words:OcrWord[],retailer:string):ReconstructedCard[]{
 const lines=runs(words);
 const prices=words.filter(w=>w.h>=16&&amount(w.text.trim())!=null).map(w=>({word:w,box:bounds([w]),value:amount(w.text.trim())!}));
 const packs=lines.flatMap(r=>{const p=pack(r.text);if(p)return [{...p,run:r,prefix:""}];const m=r.text.match(/^(.{3,70}?)\s+(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|ks)$/iu);return m&&!risk.test(m[1])&&/\p{L}{3}/u.test(m[1])&&!/\d+\s*[x×]/.test(m[1])?[{qty:Number(m[2].replace(",",".")),unit:m[3].toLowerCase(),run:r,prefix:m[1]}]:[];});
 const cards:ReconstructedCard[]=[];
 for(const u of lines){
  const joint=u.text.match(/^(?:[•·]\s*)?(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|ks)\s*(?:[-–]\s*)?(?:balení\s*)?[,;•]\s*(.+)$/iu);
  const unit=parsePrintedUnit(u.text,retailer)??(joint?parsePrintedUnit(joint[3],retailer):null);if(!unit||unit.value<=0)continue;
  const basis=unit.unit.replace(/\s/g,"").match(/^(\d+)(kg|g|ml|l|ks)$/i);if(!basis)continue;
  const [basisKind,basisQty]=quantity(Number(basis[1]),basis[2].toLowerCase());
  // Nearest aligned pack directly above unit; skip neither unrelated text nor promo lines.
  const possible=joint?[{qty:Number(joint[1].replace(",",".")),unit:joint[2].toLowerCase(),run:u,prefix:""}]:packs.filter(p=>p.run.box.y>u.box.y&&p.run.box.y-u.box.y<=Math.max(22,u.box.height*3.4)&&aligned(p.run.box,u.box));
  if(possible.length!==1)continue;
  const p=possible[0],pb=p.run.box,[kind,qty]=quantity(p.qty,p.unit);
  if(kind!==basisKind)continue;
  const price=qty/basisQty*unit.value;
  const anchors=prices.filter(a=>Math.abs(a.value-price)<=Math.max(.025,qty/basisQty*.005+.01)&&Math.abs(centered(a.box)-centered(u.box))<=120&&Math.abs(a.box.y-u.box.y)<=110);
  if(anchors.length!==1)continue;
  const a=anchors[0];
  const between=lines.filter(r=>r!==p.run&&r!==u&&r.box.y>u.box.y&&r.box.y<pb.y&&aligned(r.box,pb));
  const variant=between.length===1&&/^(?:více|různé|vybrané|[2-9])\s+(?:druhy|druhů)$/iu.test(between[0].text)?between[0].text:null;
  if(between.length&&!variant)continue;
  // Start nearest printed line above the pack and follow the same aligned text stack.
  const candidates=lines.filter(r=>r.box.y>pb.y&&r.box.y-pb.y<=Math.max(38,pb.height*5)&&aligned(r.box,pb)&&r.box.height<=Math.max(15,pb.height*2.6)).sort((l,r)=>l.box.y-r.box.y);
  const stack:Run[]=[];let last=pb;
  for(const r of candidates){
   if(r.box.y-last.y>Math.max(13,last.height*2.2))break;
   if(risk.test(r.text)||/^(?:cena|naše cena|super cena|běžná cena|pouze|akce|novinka|sleva)$/iu.test(r.text)||/^(?:více|různé|vybrané|[2-9])\s+(?:druhy|druhů)$/iu.test(r.text)||!/[\p{L}]{3}/u.test(r.text)||/\d\s*(?:kg|g|ml|l|ks)\b/i.test(r.text)||parsePrintedUnit(r.text,retailer))break;
   stack.push(r);last=r.box;if(stack.length===3)break;
  }
  if(!stack.length&&!p.prefix)continue;
  const name=[...stack].reverse().map(r=>r.text).concat(p.prefix?[p.prefix]:[]).join(" ");
  if(name.length<3||name.length>75||isNonProductName(name)||risk.test(name))continue;
  const nameBox=bounds([...stack.flatMap(r=>r.words),...(p.prefix?p.run.words:[])]),sourceBox=bounds([...stack.flatMap(r=>r.words),...p.run.words,...u.words,a.word]);
  if(sourceBox.width>180||sourceBox.height>145)continue;
  const local=words.filter(w=>w.x+w.w/2>=sourceBox.x-3&&w.x+w.w/2<=right(sourceBox)+3&&w.y+w.h/2>=sourceBox.y-3&&w.y+w.h/2<=top(sourceBox)+3);
  const localText=local.map(w=>w.text).join(" ");
  if(risk.test(localText))continue;
  if(prices.some(b=>b!==a&&centered(b.box)>=sourceBox.x&&centered(b.box)<=right(sourceBox)&&b.box.y+b.box.height/2>=sourceBox.y&&b.box.y+b.box.height/2<=top(sourceBox)))continue;
  cards.push({name,price:a.value,packQty:p.qty,packUnit:p.unit,unitPrice:unit.value,unitBasis:unit.unit,nameBox,priceBox:a.box,packBox:pb,unitBox:u.box,sourceBox,sourceText:[name,p.run.text,variant,u.text,a.word.text].filter(Boolean).join(" | "),...(variant?{variant}:{}),...(joint?{jointPackUnit:u.text}:{}),...(p.prefix?{jointNamePack:p.run.text}:{})});
 }
 // One physical price anchor must never yield two product labels.
 return cards.filter(c=>cards.filter(x=>x.priceBox.x===c.priceBox.x&&x.priceBox.y===c.priceBox.y).length===1);
}

/** Page-wide promotion text may live far from the printed price. Never silently
 * turn a multi-buy promotion into a regular price because a narrow crop omitted it. */
export function pageWideCondition(words:OcrWord[]):boolean{
 const text=words.map(w=>w.text).join(" ").replace(/\s+/g," ");
 return /nejlevnější\s+(?:výrobek|produkt|kus)\s+(?:neplatíte|zdarma)|(?:při\s+koupi|nakupte)\s+(?:od\s+)?\d+\s*(?:ks|kusů|produktů)[\s\S]{0,80}(?:zaplatíte|zdarma)|\d+\s*(?:ks|kusů)[\s\S]{0,45}zaplatíte\s+(?:jen\s+)?\d+\s*(?:ks|kusů)/iu.test(text);
}

export function sourceCardForAnchor(cards:ReconstructedCard[],priceBox:unknown):ReconstructedCard|null{
 const b=priceBox as Partial<Box>|null;
 if(!b||![b.x,b.y,b.width,b.height].every(Number.isFinite)||b.width!<=0||b.height!<=0)return null;
 const matches=cards.filter(c=>{
  const a=c.priceBox;
  const intersection=Math.max(0,Math.min(a.x+a.width,b.x!+b.width!)-Math.max(a.x,b.x!))*Math.max(0,Math.min(a.y+a.height,b.y!+b.height!)-Math.max(a.y,b.y!));
  return intersection/(a.width*a.height)>=.9&&intersection/(b.width!*b.height!)>=.5;
 });
 return matches.length===1?matches[0]:null;
}
