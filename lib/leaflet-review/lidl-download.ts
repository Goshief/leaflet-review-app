export async function pdfBytes(source:string) {
  const url = new URL(source);
  if (url.origin !== "https://assets.leaflets.schwarz" || url.username || url.password ||
      !/^\/leaflets\/pdfs\/[a-f0-9-]+\/[^/]+\.pdf$/i.test(url.pathname))
    throw new Error("Unsupported Lidl PDF source");
  const response = await fetch(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(45000)});
  if (!response.ok || !response.body) throw new Error("Lidl PDF download failed");
  const reader=response.body.getReader();
  const chunks:Uint8Array[]=[];
  let size=0;
  for(;;){
    const part=await reader.read();
    if(part.done) break;
    size+=part.value.byteLength;
    if(size>64*1024*1024){await reader.cancel();throw new Error("PDF too large");}
    chunks.push(part.value);
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  if(new TextDecoder().decode(bytes.subarray(0,5))!=="%PDF-") throw new Error("Invalid PDF");
  return bytes;
}

