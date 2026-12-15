import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { textItemsToOcrWords } from "../lib/pdf/text-words.ts";
import { lidlLayout, reviewLidlPage } from "../lib/leaflet-review/lidl-layout.ts";
import { extractLeafletCandidates } from "../lib/leaflet-review/extractor.ts";

// Local regression for the supplied Czech Lidl 14–16 December 2026 issue.
// PDF is intentionally not committed. No network, AI or database calls.
const file=process.argv[2];
if(!file) throw new Error("Provide the original December Lidl PDF path");
const pdf=await getDocument({data:new Uint8Array(await readFile(file)),useSystemFonts:true}).promise;
try {
  assert.equal(pdf.numPages,60);
  let total=0, matched=0;
  const empty:number[]=[];
  for(let n=1;n<=pdf.numPages;n++){
    const page=await pdf.getPage(n);
    const {words}=textItemsToOcrWords((await page.getTextContent()).items);
    const layout=lidlLayout(words,n,{from:null,to:null});
    const rows=layout ?? extractLeafletCandidates(words,{pageNo:n,validFrom:null,validTo:null});
    reviewLidlPage(words,rows,n,{from:"2026-12-14",to:"2026-12-16"},!layout);
    assert.equal(new Set(rows.map(r=>r.candidate_key)).size,rows.length);
    if(n===6) assert.equal(rows[0]?.item_valid_to,"2026-12-24");
    if(n===10) assert.ok(rows.every(r=>r.status==="quarantine" && r.item_valid_to==="2026-12-20"));
    if(n===24) assert.equal(rows[0]?.pack_qty,8);
    if(n===37) assert.ok(rows.some(r=>r.price_sale===2799 && r.status==="quarantine"));
    if(n===59) assert.equal(rows.length,0);
    if(layout) matched++;
    total+=rows.length;
    if(!rows.length) empty.push(n);
    if(n===1){
      assert.equal(rows.length,8);
      for(const [name,price,pack] of [
        ["OLMA Smetana ke šlehání",19.90,"200 g"],["Pomelo červené",24.90,"kus"],
        ["Mandarinky",24.90,"1 kg"],["BELBAKE Cukr krystal",9.90,"1 kg"],
        ["Český čerstvý kapr půlky",14.90,"100 g"],["Krůtí prsa",179.90,"1 kg"],
        ["MIONETTO Prosecco DOC",99.90,"0,75 l"],["PILSNER URQUELL Retro edice",25.90,"0,5 l"],
      ] as const){
        const row=rows.find(r=>r.product_name===name);
        assert.equal(row?.price_sale,price,name);
        assert.equal(row?.pack_text,pack,name);
        assert.ok(row?.source_bbox);
      }
      assert.equal(rows.filter(r=>r.loyalty_required).length,2);
      assert.equal(rows.find(r=>r.product_name==="Pomelo červené")?.price_without_loyalty,29.9);
      assert.equal(rows.find(r=>r.product_name==="BELBAKE Cukr krystal")?.price_loyalty,9.9);
    }
    if(n===21) {
      assert.equal(rows.length,5);
      assert.ok(rows.every(r=>r.status==="quarantine"));
    }
    if(n===40) assert.deepEqual(rows.map(r=>r.price_sale).sort((a,b)=>a-b),[150,200,280]);
    page.cleanup();
  }
  console.log({total,matched,empty});
} finally {await pdf.destroy();}
