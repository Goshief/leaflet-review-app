import type { OcrWord } from "../ocr/types.ts";
type Line={text:string;words:OcrWord[];x:number;y:number;right:number};
const number=(s:string)=>Number(s.replace(",","."));
const pack=/^(\d+(?:[,.]\d+)?)\s*(g|kg|ml|l|ks)\s*$/i;
const unit=/(100\s*g|1\s*kg|100\s*ml|1\s*l|1\s*ks)\s+(\d+[,.]\d{2})\s*K\s*č$/i;
const base=(q:number,u:string)=>q*(/^(kg|l)$/i.test(u)?1000:1);
const dim=(u:string)=>/^(kg|g)$/i.test(u)?"mass":/^(ml|l)$/i.test(u)?"volume":"count";
const normalized=(w:OcrWord[])=>w.map(v=>v.text.trim()).join(" ").replace(/\s+/g," ").trim();
const bbox=(ws:OcrWord[])=>{const x=Math.min(...ws.map(w=>w.x)),y=Math.min(...ws.map(w=>w.y));return {x,y,width:Math.max(...ws.map(w=>w.x+w.w))-x,height:Math.max(...ws.map(w=>w.y+w.h))-y};};
function lines(words:OcrWord[]):Line[]{
 const rows:OcrWord[][]=[];
 for(const w of words.filter(w=>w.h>=4&&w.h<=8).sort((a,b)=>b.y-a.y||a.x-b.x)){
  const row=rows.find(r=>Math.abs(r[0]!.y-w.y)<=.85);if(row)row.push(w);else rows.push([w]);
 }
 const out:Line[]=[];
 for(const row of rows){let group:OcrWord[]=[];const flush=()=>{if(group.length){const b=bbox(group);out.push({text:normalized(group),words:group,x:b.x,y:b.y,right:b.x+b.width});group=[];}};
 for(const w of row.sort((a,b)=>a.x-b.x)){const prev=group.at(-1);if(prev&&w.x-prev.x-prev.w>4.5)flush();group.push(w);}flush();}
 return out;
}
export type PennyPrintedBlock = {anchor:{x:number;y:number;raw:string};name:string;detail:string;packText:string;qty:number;packUnit:string;unitPrice:number;unitBasis:string;unitDerived?:boolean;sale:number;old:number|null;box:ReturnType<typeof bbox>;nameBox:ReturnType<typeof bbox>;packBox:ReturnType<typeof bbox>;unitBox:ReturnType<typeof bbox>;priceBox:ReturnType<typeof bbox>;captionBox:ReturnType<typeof bbox>;warnings:string[];caption:string};
export function findPennyProductBlocks(words:OcrWord[]){
 const ls=lines(words),anchors=words.filter(w=>w.h>=16.5&&/^\d{1,4}[,.]\d{2}$/.test(w.text));
 const result: PennyPrintedBlock[]=[];
 for(const u of ls){const m=unit.exec(u.text);if(!m)continue;
  const basis=/^(100|1)\s*(g|kg|ml|l|ks)$/i.exec(m[1]!)!;
  let p=u,prefix=u.text.slice(0,m.index).replace(/[|\s]+$/,"");
  if(!prefix){const prev=ls.filter(l=>Math.abs(l.x-u.x)<1.8&&l.y-u.y>=4&&l.y-u.y<=7.5);
   if(prev.length!==1)continue;p=prev[0]!;prefix=p.text;}
  const pieces=prefix.split("|");const packText=pieces.at(-1)!.trim(),pm=pack.exec(packText);
  if(!pm)continue;
  const qty=number(pm[1]!),packUnit=pm[2]!.toLowerCase(),unitPrice=number(m[2]!);
  if(qty<=0||dim(packUnit)!==dim(basis[2]!))continue;
  const matches=anchors.filter(a=>Math.abs(a.x-p.x)<=125&&Math.abs(a.y-p.y)<=100&&Math.abs(number(a.text)*base(Number(basis[1]),basis[2]!)/base(qty,packUnit)-unitPrice)<=.011);
  if(matches.length!==1)continue;
  const a=matches[0]!;
  // Follow the actual aligned caption upward, not a nearest-price Voronoi split.
  const nameLines:Line[]=[];let y=p.y;
  for(let i=0;i<6;i++){const above=ls.filter(l=>Math.abs(l.x-p.x)<1.8&&l.y-y>=4.5&&l.y-y<=7.5);
   if(above.length!==1)break;const l=above[0]!;if(/Kč|\d+[,.]\d{2}|\b(?:cena|nabídka|ilustrační foto)\b/i.test(l.text))break;nameLines.unshift(l);y=l.y;}
  const titles=nameLines.filter(l=>/\p{Lu}{2}/u.test(l.text)&&! /\p{Ll}/u.test(l.text)&&! /\d|%/.test(l.text));
  // Do not discard variant descriptors or fragments. Preserve the literal block.
  if(!titles.length||nameLines[0]!==titles[0])continue;
  const name=titles.map(l=>l.text).join(" ");
  const detail=[...nameLines.filter(l=>!titles.includes(l)).map(l=>l.text),...pieces.slice(0,-1).map(s=>s.trim())].filter(Boolean).join(" | ");
  const all=[...new Set([...nameLines.flatMap(l=>l.words),...p.words,...u.words,a])];
  const b=bbox(all);
  const old=ls.filter(l=>l.y<a.y&&a.y-l.y<11&&l.x>=a.x-2&&l.x<a.x+a.w+3&&/^\d{1,4}\s*[, .]\s*\d{2}\s*\/$/.test(l.text));
  const warnings:string[]=[];
  if(nameLines.some((l,i)=>titles.includes(l)&&nameLines.slice(0,i).some(x=>!titles.includes(x))))warnings.push("interleaved_caption");
  const caption=[...nameLines.map(l=>l.text),...pieces.slice(0,-1).map(s=>s.trim())].filter(Boolean).join(" ");
  if(/[*\/]|,|(?:různé|vybrané|další)\s*(?:\|\s*)?druhy/iu.test(name+" "+detail))warnings.push("variant_or_footnote");
  if(words.some(w=>w.x>=b.x-8&&w.x<=b.x+b.width+8&&w.y>=b.y-5&&w.y<=b.y+b.height+90&&/(?:MAX\.?|klub|kartou|při koupi|nákup\/den)/iu.test(w.text)))warnings.push("condition_nearby");
  result.push({anchor:{x:a.x,y:a.y,raw:a.text},name,detail,packText,qty,packUnit,unitPrice,unitBasis:m[1]!.replace(/\s+/g,""),sale:number(a.text),old:old.length===1?number(old[0]!.text.replace(/[\s/]/g,"")):null,box:b,nameBox:bbox(titles.flatMap(l=>l.words)),packBox:bbox(p.words),unitBox:bbox(u.words),priceBox:bbox([a]),captionBox:bbox([...nameLines.flatMap(l=>l.words),...p.words]),warnings,caption});
 }
 // A price must have exactly one supporting label/pack/unit-price group.
 return result.filter(r=>result.filter(s=>Math.abs(s.anchor.x-r.anchor.x)<.2&&Math.abs(s.anchor.y-r.anchor.y)<.2).length===1);
}
