import {readerSource,cleanupReader} from '../lib/pdf/reader-webp.mjs';
import assert from 'node:assert/strict';
const id="46173583-a52c-46b1-9c40-21315df2537a";
const gone=[];
const bucket={list:async path=>({data:(path.endsWith(id)?["1.webp","2.jpg","ready.json","other.pdf","../a.webp"]:path==="reader-webp-v1"?["2026-12-17","2026-12-18","2026-12-19","lidl"]:[id,"bad"]).map(name=>({name}))}),remove:async paths=>{gone.push(...paths);return {}}};
await cleanupReader({storage:{from:()=>bucket}},"2026-12-18");
assert.deepEqual(gone,["1.webp","ready.json"].map(x=>"reader-webp-v1/2026-12-17/"+id+"/"+x));
assert(!readerSource("lidl","https://assets.leaflets.schwarz.example.org/test.pdf"));
assert(readerSource("penny","https://files.rewe.co.at/PennyIntLeaflet/CZ/16_12_2026_vc").endsWith("16_12_2026.pdf"));
assert.equal(readerSource("penny","https://files.rewe.co.at/PennyIntLeaflet/CZ/27_12_2026_silvestr_qpalym/"),"https://files.rewe.co.at/PennyIntLeaflet/CZ/27_12_2026_silvestr_qpalym/files/assets/common/downloads/27_12_2026.pdf");
assert.equal(readerSource("penny","https://evil.example/PennyIntLeaflet/CZ/27_12_2026_silvestr_qpalym/"),null);
assert.equal(readerSource("penny","https://files.rewe.co.at/PennyIntLeaflet/CZ/invalid"),null);
console.log("ok")
