import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { collectPublicCatalog,parseStructuredCatalog,CATALOG_RETAILERS,allowedCatalogDocument } from "../lib/leaflet-monitor/public-catalog.ts";
const fixture=(name:string)=>readFileSync(new URL("../fixtures/public-catalog/"+name,import.meta.url),"utf8");
const today="2026-10-07";
for(const retailer of CATALOG_RETAILERS){
  const calls:string[]=[];
  const result=await collectPublicCatalog(retailer,{today,fetchImpl:async url=>{
    const u=String(url);calls.push(u);
    if(retailer==="tesco"&&calls.length===1)return new Response("<html></html>");
    if(retailer==="lidl"||retailer==="kaufland")return new Response(fixture(retailer+".json"));
    if(retailer==="albert"||retailer==="globus"||retailer==="tesco")return new Response(fixture(retailer+".html"));
    if(u.startsWith("https://letak.tetadrogerie.cz/"))return new Response("https://liveecpaperdmp.blob.core.windows.net/test/letak.pdf");
    const link={penny:"https://files.rewe.co.at/PennyIntLeaflet/CZ/07_10_2026_tl2/",teta:"https://letak.tetadrogerie.cz/teta-letak-21-2026/",rossmann:"https://www.rossmann.cz/obsah/test--pdf-123/akcni-letak-123",billa:"https://view.publitas.com/64069/2700042/pdfs/test.pdf"}[retailer];
    return new Response('<div>Akční leták 7. 10. - 13. 10. 2026 <a href="'+link+'">Stáhnout PDF</a></div>');
  }});
  console.log(retailer,result.status,result.leaflets.length,result.errors);
  assert.ok(result.leaflets.length>0,retailer);
  assert.ok(result.leaflets.every(r=>allowedCatalogDocument(retailer,r.sourceUrl,r.kind)));
  assert.equal(new Set(result.leaflets.map(l=>l.sourceUrl)).size,result.leaflets.length);
  if(retailer==="tesco")assert.equal(calls.length,3);
  if(retailer==="lidl")assert.deepEqual(result.leaflets.map(l=>l.validFrom),["2026-10-05","2026-10-08"]);
}
const cover="https://action-offers.globus.cz/0123456789abcdef0123456789abcdef";
const sample=fixture("globus.html").replace('"pdfAsset": 5','"coverUrl": "'+cover+'", "pdfAsset": 5');
assert.equal(parseStructuredCatalog("globus",sample,today)[0]?.coverUrl,cover);
assert.equal(parseStructuredCatalog("globus",sample.replace(cover,"https://other.invalid/img.jpg"),today)[0]?.coverUrl,null);
