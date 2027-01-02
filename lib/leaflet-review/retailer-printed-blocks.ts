import type {OcrWord} from "../ocr/types.ts";
import type {PennyPrintedBlock} from "./penny-product-blocks.ts";
type Box=PennyPrintedBlock["box"];
type Line={text:string;words:OcrWord[];x:number;y:number;h:number;right:number};
const box=(ws:OcrWord[]):Box=>{const x=Math.min(...ws.map(w=>w.x)),y=Math.min(...ws.map(w=>w.y));return {x,y,width:Math.max(...ws.map(w=>w.x+w.w))-x,height:Math.max(...ws.map(w=>w.y+w.h))-y};};
const num=(s:string)=>Number(s.replace(",","."));
const scale=(q:number,u:string)=>q*(/^(kg|l)$/i.test(u)?1000:1);
const dim=(u:string)=>/^(kg|g)$/i.test(u)?"mass":/^(ml|l)$/i.test(u)?"volume":"count";
const normalized=(w:OcrWord[])=>w.map(v=>v.text.trim()).join(" ").replace(/\s+/g," ").trim();
const pack=/^(?:[•·]\s*)?(?:balení\s*[,]?\s*)?(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|ks)\s*$/iu;
const unitPrefix=/(?:\(\s*)?(?:=\s*)?(100|1)\s*(kg|g|ml|l|ks)\s*(?:=\s*)?(\d{1,5}[,.]\d{2})\s*(?:K\s*č)?\s*\)?$/iu;
const unitSuffix=/(\d{1,5}[,.]\d{2})\s*K\s*č\s*\/\s*(100|1)\s*(kg|g|ml|l|ks)\s*\)?$/iu;
const condition=/(?:klub|clubcard|kup[oó]n|kartou|aplikac|při\s+(?:koupi|nákupu)|zdarma|nákup\/den|max\.?|(?:pouze|jen)\s+(?:online|s kartou)|outlet|platí\s+(?:od|do)|\d\s*\+\s*\d)/iu;
const nonName=/(?:^\s*(?:od|do|cena|akce|super|sleva|nabídka|výhodně|běžná|původní|různé|vybrané|balení|ilustrační foto|za 1|\d+\s*%)\b|\d+[,.]\d{2}|Kč|www\.|\b(?:cena|nabídka|prodejny|nejnižší|dní)\b)/iu;
function lines(words:OcrWord[],maxH:number):Line[]{
 const rows:OcrWord[][]=[];
 for(const w of words.filter(w=>w.h>=3&&w.h<=maxH).sort((a,b)=>b.y-a.y||a.x-b.x)){const row=rows.find(r=>Math.abs(r[0]!.y-w.y)<=Math.max(.7,Math.min(r[0]!.h,w.h)*.14));if(row)row.push(w);else rows.push([w]);}
 const out:Line[]=[];
 for(const row of rows){let group:OcrWord[]=[];function flush(){if(!group.length)return;const b=box(group);out.push({text:normalized(group),words:group,x:b.x,y:b.y,h:Math.max(...group.map(w=>w.h)),right:b.x+b.width});group=[];}
 for(const w of row.sort((a,b)=>a.x-b.x)){const prev=group.at(-1);if(prev&&w.x-prev.x-prev.w>Math.max(3,Math.min(prev.h,w.h)*.65))flush();group.push(w);}flush();}
 return out;
}
/** Common PDF caption/pack/unit patterns, independently of generic Voronoi text assignment.
 * The original title, pack, and unit arithmetic must point to a unique real price.
 * Unknown/conditional/multi-variant offers remain in the existing review queue. */
export function findRetailerPrintedBlocks(words:OcrWord[]):PennyPrintedBlock[]{
 if(!words.length)return[];
 const anchors=words.filter(w=>w.h>=12&&/^(?:Kč\s*)?\d{1,4}(?:[,.]\d{2}|,-)$/.test(w.text.trim()));
 const hs=words.map(w=>w.h).filter(h=>h>=3&&h<=20).sort((a,b)=>a-b),mid=hs[Math.floor(hs.length/2)]??7;
 const ls=lines(words,Math.max(15,mid*2.7));const out:PennyPrintedBlock[]=[];
 for(const u of ls){
  const prefix=unitPrefix.exec(u.text),suffix=unitSuffix.exec(u.text);
  const m=prefix?{basis:Number(prefix[1]),unit:prefix[2]!.toLowerCase(),price:num(prefix[3]!),index:prefix.index}:suffix?{basis:Number(suffix[2]),unit:suffix[3]!.toLowerCase(),price:num(suffix[1]!),index:suffix.index}:null;if(!m||m.price<=0)continue;
  const before=u.text.slice(0,m.index).replace(/[|,;\s]+$/,"");
  const inline=pack.exec(before);
  const possible=ls.filter(l=>l!==u&&pack.test(l.text)&&Math.abs(l.x-u.x)<=Math.max(3,l.h*.6)&&Math.abs(l.y-u.y)>=Math.min(l.h,u.h)*.55&&Math.abs(l.y-u.y)<=Math.max(l.h,u.h)*2.1);
  if(!inline&&possible.length!==1)continue;
  const p=inline?u:possible[0]!,pm=inline??pack.exec(p.text)!;
  const qty=num(pm[1]!),packUnit=pm[2]!.toLowerCase();if(qty<=0||dim(packUnit)!==dim(m.unit))continue;
  const candidates=anchors.filter(a=>{const sale=num(a.text.replace(/^Kč\s*/,"").replace(/,-$/,".00"));return Math.abs(a.x-p.x)<=Math.max(105,a.h*4.5)&&Math.abs(a.y-p.y)<=Math.max(115,a.h*4.8)&&Math.abs(sale*scale(m.basis,m.unit)/scale(qty,packUnit)-m.price)<=.05;});
  if(candidates.length!==1)continue;
  const a=candidates[0]!,sale=num(a.text.replace(/^Kč\s*/,"").replace(/,-$/,".00"));
  const above:Line[]=[];let y=Math.max(p.y,u.y);
  for(let i=0;i<5;i++){const near=ls.filter(l=>l!==p&&l!==u&&(Math.abs(l.x-p.x)<=Math.max(12,l.h*1.5)||(l.x<=p.x+Math.max(20,p.h*3)&&l.right>=p.x-Math.max(20,p.h*3)))&&l.y-y>=Math.min(l.h,p.h)*.45&&l.y-y<=Math.max(l.h,p.h)*2.2);
   if(near.length!==1)break;const l=near[0]!;if(nonName.test(l.text)||condition.test(l.text)||pack.test(l.text)||!/[\p{L}]{3}/u.test(l.text))break;above.unshift(l);y=l.y;}
  if(!above.length)continue;
  const name=above.map(l=>l.text).join(" ").trim();
  if(name.length<5||name.length>100||!/\p{L}{3,}/u.test(name)||nonName.test(name)||condition.test(name))continue;
  const evidence=[...new Set([...above.flatMap(l=>l.words),...p.words,...u.words,a])],b=box(evidence);
  // Never claim a region spanning another major price or marked condition.
  if(anchors.some(w=>w!==a&&w.x>=b.x-1&&w.x<=b.x+b.width+1&&w.y>=b.y-1&&w.y<=b.y+b.height+1))continue;
  const local=words.filter(w=>w.x>=b.x-9&&w.x<=b.x+b.width+9&&w.y>=b.y-12&&w.y<=b.y+b.height+Math.max(38,a.h*2.7));
  if(condition.test(local.map(w=>w.text).join(" ")))continue;
  out.push({anchor:{x:a.x,y:a.y,raw:a.text},name,caption:name,detail:"",packText:pm[1]+" "+packUnit,qty,packUnit,unitPrice:m.price,unitBasis:m.basis+m.unit,sale,old:null,box:b,nameBox:box(above.flatMap(l=>l.words)),captionBox:box(above.flatMap(l=>l.words)),packBox:box(p.words),unitBox:box(u.words),priceBox:box([a]),warnings:[]});
 }
 return out.filter(r=>out.filter(s=>Math.abs(s.anchor.x-r.anchor.x)<.2&&Math.abs(s.anchor.y-r.anchor.y)<.2).length===1);
}

/** A Kaufland-only raster candidate, with missing unit-price evidence represented
 * explicitly rather than calculated or fabricated. Never pass it to publishing. */
export type KauflandRasterOnlyBlock=Omit<PennyPrintedBlock,"unitPrice"|"unitBasis"|"unitBox">&{
 unitPrice:null;unitBasis:null;unitBox:null;
};
export function findKauflandRasterOnlyBlocks(words:OcrWord[],existing:PennyPrintedBlock[]):KauflandRasterOnlyBlock[]{
 const anchors=words.filter(w=>w.h>=12&&/^(?:Kč\s*)?\d{1,4}[,.]\d{2}$/.test(w.text.trim()));
 const hs=words.map(w=>w.h).filter(h=>h>=3&&h<=20).sort((a,b)=>a-b),mid=hs[Math.floor(hs.length/2)]??7;
 const ls=lines(words,Math.max(15,mid*2.7)),out:KauflandRasterOnlyBlock[]=[];
 for(const p of ls){
  const pm=pack.exec(p.text);if(!pm)continue;
  const qty=num(pm[1]!),packUnit=pm[2]!.toLowerCase();if(qty<=0)continue;
  // Without arithmetic, require an unambiguous nearby sale anchor and title.
  const nearby=anchors.filter(a=>Math.abs(a.x-p.x)<=Math.max(70,a.h*3)&&Math.abs(a.y-p.y)<=Math.max(35,a.h*1.6));
  if(nearby.length!==1)continue;
  const a=nearby[0]!,sale=num(a.text.replace(/^Kč\s*/,""));if(sale<=0||existing.some(b=>Math.abs(b.anchor.x-a.x)<.2&&Math.abs(b.anchor.y-a.y)<.2))continue;
  const above:Line[]=[];let y=p.y;
  for(let i=0;i<5;i++){
   const near=ls.filter(l=>l!==p&&(Math.abs(l.x-p.x)<=Math.max(12,l.h*1.5)||(l.x<=p.x+Math.max(20,p.h*3)&&l.right>=p.x-Math.max(20,p.h*3)))&&l.y-y>=Math.min(l.h,p.h)*.45&&l.y-y<=Math.max(l.h,p.h)*2.2);
   if(near.length!==1)break;
   const l=near[0]!;if(nonName.test(l.text)||condition.test(l.text)||pack.test(l.text)||!/[\p{L}]{3}/u.test(l.text))break;above.unshift(l);y=l.y;
  }
  if(!above.length)continue;
  const name=above.map(l=>l.text).join(" ").trim();if(name.length<5||name.length>100||nonName.test(name)||condition.test(name))continue;
  const b=box([...above.flatMap(l=>l.words),...p.words,a]);
  if(anchors.some(w=>w!==a&&w.x>=b.x-1&&w.x<=b.x+b.width+1&&w.y>=b.y-1&&w.y<=b.y+b.height+1))continue;
  const local=words.filter(w=>w.x>=b.x-9&&w.x<=b.x+b.width+9&&w.y>=b.y-12&&w.y<=b.y+b.height+Math.max(38,a.h*2.7));
  if(condition.test(local.map(w=>w.text).join(" ")))continue;
  // Do not turn unreadable or conflicting printed unit-price evidence into a
  // missing-unit exception, including common fragmented Kaufland labels.
  if(ls.some(l=>l.x>=b.x-9&&l.x<=b.x+b.width+9&&l.y>=b.y-12&&l.y<=b.y+b.height+Math.max(38,a.h*2.7)&&(unitPrefix.test(l.text)||unitSuffix.test(l.text))))continue;
  if(/(?:=\s*(?:1|100)\s*(?:kg|g|ml|l|ks)\b|K\s*č\s*\/\s*(?:1|100)?\s*(?:kg|g|ml|l|ks)\b|multikauf)/iu.test(local.map(w=>w.text).join(" ")))continue;
  const nameBox=box(above.flatMap(l=>l.words));
  out.push({anchor:{x:a.x,y:a.y,raw:a.text},name,caption:name,detail:"",packText:pm[1]+" "+packUnit,qty,packUnit,unitPrice:null,unitBasis:null,unitBox:null,sale,old:null,box:b,nameBox,captionBox:nameBox,packBox:box(p.words),priceBox:box([a]),warnings:[]});
 }
 return out.filter(r=>out.filter(s=>Math.abs(s.anchor.x-r.anchor.x)<.2&&Math.abs(s.anchor.y-r.anchor.y)<.2).length===1);
}
