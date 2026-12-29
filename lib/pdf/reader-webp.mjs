import {pennyPdfSource,pennyPdfSourceFromTitle,pennyDirectPdfSource} from "../leaflet-review/penny-pdf-source.ts";
const root="reader-webp-v1";
const names=["lidl","albert","billa","kaufland","penny"];
const day=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Prague"}).format(new Date());
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const date=/^20\d\d-\d\d-\d\d$/;
export function readerSource(store,source){
  if(typeof source!=="string")return null;
  if(store==="penny"){try{return pennyDirectPdfSource(source)??pennyPdfSource(source);}catch{return null;}}
  const hosts={lidl:"assets.leaflets.schwarz",kaufland:"assets.leaflets.schwarz",albert:"view.publitas.com",billa:"view.publitas.com"};
  if(!Object.hasOwn(hosts,store))return null;
  const u=new URL(source);
  return u.protocol==="https:"&&u.host===hosts[store]&&!u.username&&!u.password&&/\.pdf$/i.test(u.pathname)?u.href:null;
}
async function list(bucket,path){
  const r=await bucket.list(path,{limit:500});
  if(r.error)throw new Error("list failed");
  return r.data.map(x=>x.name);
}
export async function cleanupReader(client,today=day()){
  const bucket=client.storage.from("leaflet-intake");
  for(const end of await list(bucket,root)){
    if(!date.test(end)||end>=today)continue;
    for(const id of await list(bucket,root+"/"+end)){
      if(!uuid.test(id))continue;
      const path=root+"/"+end+"/"+id;
      const files=(await list(bucket,path)).filter(n=>/^(?:[1-9]\d?\.webp|ready\.json)$/.test(n));
      if(files.length){
        const {error}=await bucket.remove(files.map(n=>path+"/"+n));
        if(error)throw new Error("cleanup failed");
      }
    }
  }
}
async function prepare(bucket,row,stop){
  const source=readerSource(row.retailer_id,row.source_url);
  if(!source||!uuid.test(row.id)||!date.test(row.valid_to)||row.page_count>80)return;
  const path=root+"/"+row.valid_to+"/"+row.id;
  const existing=new Set(await list(bucket,path));
  if(existing.has("ready.json"))return;
  let res=await fetch(source,{redirect:"error",signal:AbortSignal.timeout(30000)});
  if(row.retailer_id==="penny"&&res.status===404){
    await res.body?.cancel();
    const viewer=await fetch(row.source_url,{redirect:"error",signal:AbortSignal.timeout(15000)});
    if(!viewer.ok||!viewer.body||Number(viewer.headers.get("content-length"))>512*1024)return;
    const reader=viewer.body.getReader(),chunks=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>512*1024){await reader.cancel();return;}chunks.push(value);}
    const html=new TextDecoder().decode(Buffer.concat(chunks));
    const actual=pennyPdfSourceFromTitle(row.source_url,html);
    if(actual===source)return;
    res=await fetch(actual,{redirect:"error",signal:AbortSignal.timeout(30000)});
  }
  const limit=75*1024*1024;
  if(!res.ok||!res.body||Number(res.headers.get("content-length"))>limit)throw Error("PDF unavailable");
  const parts=[];let size=0;
  for await (const part of res.body){
    size+=part.length;if(size>limit)throw Error("PDF too large");
    parts.push(part);
  }
  const bytes=Buffer.concat(parts);
  if(bytes.subarray(0,5).toString()!=="%PDF-")throw Error("invalid PDF");
  const {createHash}=await import("node:crypto");
  const hash=createHash("sha256").update(bytes).digest("hex");
  const {PDFiumLibrary}=await import("@hyzyla/pdfium");
  const {createCanvas}=await import("@napi-rs/canvas");
  const lib=await PDFiumLibrary.init();
  try{
    const doc=await lib.loadDocument(bytes);
    try{
      const count=doc.getPageCount();
      if(count<1||count>80||(row.page_count&&count!==row.page_count))throw Error("invalid page count");
      let n=0,total=0;
      const sizes=[];
      for(const page of doc.pages()){
        if(Date.now()>stop)throw Error("time budget");
        n++;
        const {originalWidth:w,originalHeight:h}=page.getOriginalSize();
        if(!(w>0&&h>0&&w<=1600&&h<=1600))throw Error("page size");
        sizes.push([w,h]);
        const image=await page.render({scale:2004/Math.max(w,h),render:async({width,height,data})=>{
          const canvas=createCanvas(width,height);
          const ctx=canvas.getContext("2d");
          const pixels=ctx.createImageData(width,height);
          pixels.data.set(data);ctx.putImageData(pixels,0,0);
          return canvas.toBuffer("image/webp",82);
        }});
        const body=Buffer.from(image.data);
        total+=body.length;
        if(body.toString("ascii",8,12)!=="WEBP"||total>24*1024*1024)throw Error("image budget");
        const {error}=await bucket.upload(path+"/"+n+".webp",body,{upsert:true,contentType:"image/webp",cacheControl:"600"});
        if(error)throw Error("upload failed");
      }
      if(n!==count||day()>row.valid_to)throw Error("expired or incomplete");
      const {error}=await bucket.upload(path+"/ready.json",JSON.stringify({hash,sizes}),{contentType:"application/json",upsert:true});
      if(error)throw Error("manifest failed");
      console.log("WebP ready",row.id,n,total);
    }finally{doc.destroy();}
  }finally{lib.destroy();}
}
export async function prepareReaders(client,store,stop=Date.now()+135000){
  if(!names.includes(store))return;
  const today=day();
  const {data,error}=await client.from("leaflet_documents").select("id,retailer_id,valid_from,valid_to,page_count,source_url")
    .eq("retailer_id",store).like("storage_path",store+"/remote-catalog-%").lte("valid_from",store==="penny"?new Date(Date.now()+14*86400000).toISOString().slice(0,10):today).gte("valid_to",today)
    .order("valid_from",{ascending:false}).order("page_count",{ascending:false}).limit(2);
  if(error)throw Error("reader lookup");
  for(const row of data){
    if(row.valid_from<="2026-12-18"&&!["bf5b82c3-65a1-494d-a481-5dc0f830a3da","46173583-a52c-46b1-9c40-21315df2537a","0785a44e-e087-4872-854b-ab5f55a770ff","aa29959c-7be6-453a-aa5a-d708bd6f9781","e88f58b2-307a-48e1-bdc9-648eb4e86c5c","4cc78211-75e2-4cf6-a115-d51444d0cdcc"].includes(row.id))continue;
    if(Date.now()>stop)return;
    try{await prepare(client.storage.from("leaflet-intake"),row,stop);}
    catch(e){console.warn("reader fallback",row.id,String(e.message).slice(0,90));}
  }
}
