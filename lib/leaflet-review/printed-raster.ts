import type { PennyPrintedBlock } from "./penny-product-blocks.ts";
import type { KauflandRasterOnlyBlock } from "./retailer-printed-blocks.ts";
type RasterBlock=PennyPrintedBlock|KauflandRasterOnlyBlock;
type Box={x:number;y:number;width:number;height:number};
type RasterImage={width:number;height:number};
type Ocr={text:string;bbox:{x0:number;y0:number;x1:number;y1:number}};
type Work={recognize:(image:Buffer,options?:{},output?:{text:true;tsv:true;blocks:true})=>Promise<{data:{words?:Ocr[];tsv?:string|null;text?:string}}>};
const norm=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const money=(n:number)=>n.toFixed(2).replace(".","");
const tokens=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().match(/[a-z0-9]+/g)??[];
/** Verify the printed caption and sale digits independently from the PDF's text layer.
 * No fuzzy substitution, no AI, and never approve a product with flagged conditions. */
export function rasterProof(b:RasterBlock,caption:string,pack:string,price:string,cents=""){
 const wanted=tokens(b.name).filter(t=>t.length>=2);
 const got=norm(caption);
 const label=wanted.length>0&&got.includes(norm(b.name))&&wanted.join("").length>=5;
 const quantity=new RegExp("(^|[^0-9])"+norm(b.packText)+"(?![a-z])").test(pack.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/\s|[,.]/g,""));
 const digits=price.replace(/\D/g,""),exact=money(b.sale);
 // Missing unit-price evidence is allowed only on the dedicated Kaufland
 // candidate type; require exact title, pack and all price digits, no arithmetic.
 if(b.unitPrice===null){
  const exactLabel=wanted.length>0&&wanted.join("").length>=5&&tokens(caption).join(" ")===tokens(b.name).join(" ");
  const exactQuantity=pack.trim().toLowerCase().replace(/\s+/g,"").replace(",",".")===b.packText.trim().toLowerCase().replace(/\s+/g,"").replace(",",".");
  const cleanPrice=price.trim().replace(/^Kč\s*|\s*Kč$/giu,"").trim();
  const whole=exact.slice(0,-2),halere=exact.slice(-2);
  const full=/^\d{1,4}(?:[,.]\s*|\s+)\d{2}$/.test(cleanPrice)&&digits===exact;
  const split=cleanPrice===whole&&cents.trim()===halere;
  const sale=full||split;
  return {label:exactLabel,quantity:exactQuantity,sale,priceMode:sale?"full_raster":"unverified",pass:exactLabel&&exactQuantity&&sale&&b.warnings.length===0};
 }
 const basis=/^(1|100)(kg|g|l|ml|ks)$/i.exec(b.unitBasis.replace(/\s/g,""));
 const physical=(q:number,u:string)=>q*(/^(kg|l)$/i.test(u)?1000:1);
 const unitTotal=basis?b.unitPrice*physical(b.qty,b.packUnit)/physical(Number(basis[1]),basis[2]!):NaN;
 const major=digits===exact.slice(0,-2);
 const exactVisual=digits===exact||(major&&cents.replace(/\D/g,"")===exact.slice(-2));
 // A raised, tiny haléř suffix can be illegible to OCR. The full sale price
 // still comes directly from the original text layer; require the visual
 // whole-koruna digits and a separate *exact* printed unit-price cross-check.
 const exactArithmetic=major&&Math.abs(unitTotal-b.sale)<.005;
 const sale=exactVisual||exactArithmetic;
 const priceMode=exactVisual?"full_raster":exactArithmetic?"raster_major_and_exact_printed_unit_arithmetic":"unverified";
 return {label,quantity,sale,priceMode,pass:label&&quantity&&sale&&b.warnings.length===0};
}
export async function verifyPennyRasterPage<T extends RasterBlock>(image:RasterImage,pdfWidth:number,pdfHeight:number,blocks:T[],worker:Work){
 const {createCanvas}=await import("@napi-rs/canvas");
 // Crop *only* original printed pixels. Keep rows separated and columns distinct.
 const candidates=blocks.filter(b=>!b.warnings.length&&b.name.length>=5&&b.priceBox&&b.packBox);
 const result: {block:T;proof:ReturnType<typeof rasterProof>;ocr:{caption:string;pack:string;price:string;cents:string}}[]=[];
 for(let start=0;start<candidates.length;start+=12){
  const group=candidates.slice(start,start+12);const rowHeight=160,colWidth=440,canvas=createCanvas(4*colWidth,rowHeight*group.length);
  const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
  function paste(b:Box,row:number,col:number){
   const sx=image.width/pdfWidth,sy=image.height/pdfHeight,pad=1.5;
   const left=Math.max(0,(b.x-pad)*sx),top=Math.max(0,(pdfHeight-b.y-b.height-pad)*sy);
   const w=Math.min(image.width-left,(b.width+2*pad)*sx),h=Math.min(image.height-top,(b.height+2*pad)*sy);
   if(w<=0||h<=0)return;
   // Convert isolated coloured print to black on white before recognition.
   // Fixed glyph scale avoids sparse-text OCR treating the montage as huge display signs.
   const targetH=col>=2?80:Math.min(145,Math.max(31,b.height*5.2));
   const fit=Math.min((colWidth-16)/w,targetH/h);
   const tw=Math.max(1,Math.round(w*fit)),th=Math.max(1,Math.round(h*fit));
   const tile=createCanvas(tw,th),tc=tile.getContext("2d");
   tc.drawImage(image as Parameters<typeof ctx.drawImage>[0],left,top,w,h,0,0,tw,th);
   const px=tc.getImageData(0,0,tw,th),d=px.data,hist=new Array<number>(256).fill(0);
   const lum=(i:number)=>Math.round(.2126*d[i]!+.7152*d[i+1]!+.0722*d[i+2]!);
   let sum=0,border=0,borderCount=0;
   for(let i=0;i<d.length;i+=4){const g=lum(i);hist[g]=(hist[g]??0)+1;sum+=g;const k=i/4,x=k%tw,y=Math.floor(k/tw);if(x<2||y<2||x>=tw-2||y>=th-2){border+=g;borderCount++;}}
   let lo=0,loSum=0,max=-1,threshold=128;
   for(let k=0;k<256;k++){lo+=hist[k]!;loSum+=k*hist[k]!;const hi=tw*th-lo;if(!lo||!hi)continue;const v=lo*hi*(loSum/lo-(sum-loSum)/hi)**2;if(v>max){max=v;threshold=k;}}
   const dark=borderCount>0&&border/borderCount<threshold;
   for(let i=0;i<d.length;i+=4){const black=dark?lum(i)>threshold:lum(i)<=threshold;d[i]=d[i+1]=d[i+2]=black?0:255;d[i+3]=255;}
   tc.putImageData(px,0,0);ctx.drawImage(tile,col*colWidth+8,row*rowHeight+7);
  }
  group.forEach((b,i)=>{paste(b.nameBox,i,0);paste(b.packBox,i,1);paste(b.priceBox,i,2);const p=b.priceBox;paste({x:p.x+p.width*.62,y:p.y+p.height*.28,width:p.width*.48,height:p.height*.82},i,3);});
  const {data}=await worker.recognize(canvas.toBuffer("image/png"),{},{text:true,tsv:true,blocks:true});
  // Newer Tesseract versions expose word geometry as TSV instead of data.words.
  const tsvWords=(data.tsv??"").split("\n").slice(1).flatMap(line=>{const f=line.split("\t");if(f[0]!=="5"||f.length<12)return [];const [x0,y0,width,height]=f.slice(6,10).map(Number);return [{text:f.slice(11).join("\t"),bbox:{x0:x0!,y0:y0!,x1:x0!+width!,y1:y0!+height!}}];});
  const grid=Array.from({length:group.length},()=>["","","",""]);
  for(const w of data.words?.length?data.words:tsvWords){const row=Math.floor((w.bbox.y0+w.bbox.y1)/2/rowHeight),col=Math.floor((w.bbox.x0+w.bbox.x1)/2/colWidth);if(grid[row]&&col>=0&&col<4)grid[row]![col]+=" "+w.text;}
  for(let i=0;i<group.length;i++){const b=group[i]!,g=grid[i]!;const proof=rasterProof(b,g[0]!,g[1]!,g[2]!,g[3]!);result.push({block:b,proof,ocr:{caption:g[0]!.trim(),pack:g[1]!.trim(),price:g[2]!.trim(),cents:g[3]!.trim()}});}
 }
 return result;
}
