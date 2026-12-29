import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pennyPdfSource } from '../lib/leaflet-review/penny-pdf-source.ts';
const f={source_url:'https://files.rewe.co.at/PennyIntLeaflet/CZ/27_12_2026_silvestr_qpalym/'};
const res=await fetch(pennyPdfSource(f.source_url),{signal:AbortSignal.timeout(45000)});if(!res.ok)throw Error('HTTP '+res.status);
const d=await getDocument({data:new Uint8Array(await res.arrayBuffer())}).promise;
const p=await d.getPage(4),l=await p.getOperatorList();
const names=Object.fromEntries(Object.entries(OPS).map(([k,v])=>[v,k]));
let counts={},matrix=[1,0,0,1,0,0],stack=[],path=null,boxes=[];
const mul=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
const bounds=(b)=>{let pts=[[b[0],b[1]],[b[0],b[3]],[b[2],b[1]],[b[2],b[3]]].map(([x,y])=>[matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]]);let x=Math.min(...pts.map(v=>v[0])),y=Math.min(...pts.map(v=>v[1]));return [x,y,Math.max(...pts.map(v=>v[0]))-x,Math.max(...pts.map(v=>v[1]))-y].map(v=>Math.round(v*10)/10);};
for(let i=0;i<l.fnArray.length;i++){let k=names[l.fnArray[i]],a=l.argsArray[i];counts[k]=(counts[k]||0)+1;
if(k==='save'||k==='paintFormXObjectBegin'){stack.push(matrix.slice());if(k==='paintFormXObjectBegin'&&a?.[0])matrix=mul(matrix,a[0]);}
else if(k==='restore'||k==='paintFormXObjectEnd'){matrix=stack.pop()??[1,0,0,1,0,0];}
else if(k==='transform')matrix=mul(matrix,a);
else if(k==='constructPath'&&a?.[2])path={box:bounds(a[2]),ops:Array.from(a[0])};
else if(['fill','eoFill','fillStroke','eoFillStroke','closeFillStroke','closeEOFillStroke'].includes(k)){if(path)boxes.push(path);path=null;}
else if(['endPath','stroke','closeStroke'].includes(k))path=null;}
const candidates=boxes.filter(o=>o.box[2]>50&&o.box[2]<p.view[2]*.5&&o.box[3]>45&&o.box[3]<p.view[3]*.5);
console.log('FRAME_COUNTS',JSON.stringify({view:p.view,counts,total:boxes.length,candidates:candidates.length}));
console.log('FRAME_BOXES',JSON.stringify(candidates.slice(0,120)));
await d.destroy();