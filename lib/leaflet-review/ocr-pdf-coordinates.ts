import type {OcrWord} from "../ocr/types.ts";
type View={convertToPdfPoint:(x:number,y:number)=>number[]};
/** OCR pixel bounds become the same bottom-left PDF coordinates as text extraction. */
export function ocrPdfWords(words:OcrWord[],view:View):OcrWord[]{
 return words.flatMap(word=>{
  const [a,b]=view.convertToPdfPoint(word.x,word.y);
  const [c,d]=view.convertToPdfPoint(word.x+word.w,word.y+word.h);
  if(![a,b,c,d].every(Number.isFinite)||a===c||b===d)return [];
  return [{text:word.text,x:Math.min(a,c),y:Math.min(b,d),w:Math.abs(c-a),h:Math.abs(d-b)}];
 });
}
