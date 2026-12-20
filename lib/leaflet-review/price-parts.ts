import type {OcrWord} from "../ocr/types.ts";

// Both prices must be aligned with the printed baseline and share a right edge.
// A free-standing number, quantity, percent or crossed-out small price is not enough.
export function joinPriceParts(store:string,words:OcrWord[]):OcrWord[]{
  if(store==="rossmann")return words.map(w=>w.h>=18 && /^\d{1,3}\s*\.\s*[-–]$/.test(w.text.trim())
    ? {...w,text:w.text.trim().split(".")[0]!.trim()+",00"} : w);
  if(store!=="tesco" && store!=="teta")return words;
  const cents=words.filter(w=>/^\d\d$/.test(w.text.trim()) && w.h>=7);
  const used=new Set<OcrWord>();
  const result=words.map(w=>{
    if(w.h<18 || !/^[1-9]\d{0,2}$/.test(w.text.trim()))return w;
    const matches=cents.filter(c=>!used.has(c)&&c.h>=w.h*.38&&c.h<=w.h*.68&&
      c.y-w.y>=w.h*.22 && c.y-w.y<=w.h*.52 && Math.abs(c.x-w.x-w.w)<=w.h*.15);
    if(matches.length!==1)return w;
    const c=matches[0]!;
    if(words.some(x=>x.text.trim()==="%"&&Math.abs(x.y-c.y)<w.h*.5&&Math.abs(x.x-c.x-c.w)<w.h*.2))return w;
    used.add(c);
    return {...w,text:w.text.trim()+","+c.text.trim(),w:c.x+c.w-w.x};
  });
  return result.filter(w=>!used.has(w));
}
