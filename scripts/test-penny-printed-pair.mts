import assert from "node:assert/strict";
import { recoverPennyPrintedPair } from "../lib/leaflet-review/penny-printed-pair.ts";
import type { ExtractedCandidate } from "../lib/leaflet-review/extractor.ts";
// Real PDF geometry, page 1, official Penny 27–31 Dec 2026; rounded to 0.1 pt.
// PDF SHA-256 b87991e2523435bbf14d4766631d44fca2a6e165ab6b83677c56d65bd65759f0.
const words=[{"text":"4,90","x":102.1,"y":483,"w":23,"h":23.1},{"text":"7","x":109.3,"y":475.1,"w":3.4,"h":5.9},{"text":",90/","x":112.7,"y":475.1,"w":5,"h":5.9},{"text":"37","x":114.4,"y":508.5,"w":16,"h":14.4},{"text":"%","x":129.6,"y":509.5,"w":9,"h":11.1},{"text":"BAGETA FRANCOUZSKÁ","x":21.6,"y":481.1,"w":54.3,"h":6},{"text":"ze zmrazeného polotovaru","x":21.6,"y":475,"w":63.5,"h":6},{"text":"125 g |","x":21.6,"y":469,"w":15.8,"h":6},{"text":"100 g 3,92 Kč","x":38.1,"y":469,"w":24.5,"h":4.8}];
const original={product_name:null,status:"quarantine",price_sale:4.9,source_text:"BAGETA FRANCOUZSKÁ | LISTOVÉ TĚSTO | BOHEMIA SEKT",field_evidence:{},extraction_payload:{main_price:{x:102.1,y:483,raw:"4,90"}}} as unknown as ExtractedCandidate;
const recovered=recoverPennyPrintedPair(original,words);
assert.equal(recovered.product_name,"BAGETA FRANCOUZSKÁ");
assert.equal(recovered.pack_unit_qty,125);
assert.equal(recovered.pack_unit,"g");
assert.equal(recovered.price_per_unit,3.92);
assert.equal(recovered.price_per_unit_unit,"100g");
assert.deepEqual(recovered.extraction_payload.name_candidates,["BAGETA FRANCOUZSKÁ"]);
assert.equal(recovered.status,"quarantine");
assert.equal(recovered.source_text,original.source_text);
assert.equal(recoverPennyPrintedPair(original,words.map(w=>w.text==="100 g 3,92 Kč"?{...w,text:"100 g 9,92 Kč"}:w)),original);
assert.equal(recoverPennyPrintedPair(original,[...words,{text:"DALŠÍ ZNAČKA",x:21.6,y:487,w:40,h:6}]),original);
assert.equal(recoverPennyPrintedPair({...original,status:"unreviewed"},words).product_name,null);
const mixed={...original,product_name:"BAGETA FRANCOUZSKÁ LISTOVÉ TĚSTO BOHEMIA SEKT",status:"unreviewed" as const,extraction_payload:{...original.extraction_payload,name_lines:["BAGETA FRANCOUZSKÁ","LISTOVÉ TĚSTO","BOHEMIA SEKT"]}};
assert.equal(recoverPennyPrintedPair(mixed,words).product_name,"BAGETA FRANCOUZSKÁ");
assert.equal(recoverPennyPrintedPair(mixed,words).status,"quarantine");
console.log("Penny actual PDF label evidence: 13 checks passed");

import {rasterProof} from "../lib/leaflet-review/printed-raster.ts";
const derived={name:"Vepřová kýta bez kosti",packText:"1 kg",sale:59.9,qty:1,packUnit:"kg",unitBasis:"1kg",unitPrice:59.9,unitDerived:true,warnings:[]} as Parameters<typeof rasterProof>[0];
assert.equal(rasterProof(derived,"Vepřová kýta bez kosti","cena za 1 kg","59,90").pass,true);
assert.equal(rasterProof(derived,"Vepřová kýta bez kosti","cena za 1 kg","59").pass,false);
assert.equal(rasterProof(derived,"Vepřová kýta bez kosti","cena za 1 kg","59,80").pass,false);
assert.equal(rasterProof(derived,"Jiný výrobek","cena za 1 kg","59,90").pass,false);
console.log("Calculated unit price requires full independent visual price");
