import assert from "node:assert/strict";
import { pennyPdfSource, pennyPdfSourceFromTitle, pennyDirectPdfSource, pennyPdfBelongsToViewer } from "../lib/leaflet-review/penny-pdf-source.ts";
const base = "https://files.rewe.co.at/PennyIntLeaflet/CZ/";
for (const issue of ["27_12_2026_silvestr_qpalym", "07_10_2026_tl2", "07_10_2026_va"]) {
  const date = issue.slice(0, 10);
  assert.equal(pennyPdfSource(base + issue + "/"), base + issue + "/files/assets/common/downloads/" + date + ".pdf");
  assert.equal(pennyPdfSource(base + issue + "?x=y"), base + issue + "/files/assets/common/downloads/" + date + ".pdf");
}
for (const bad of ["http://files.rewe.co.at/PennyIntLeaflet/CZ/07_10_2026_tl2/", "https://evil.example/PennyIntLeaflet/CZ/07_10_2026_tl2/", "https://user@files.rewe.co.at/PennyIntLeaflet/CZ/07_10_2026_tl2/", base + "invalid", base + "07_10_2026_tl2/extra"]) {
  assert.throws(() => pennyPdfSource(bad), /Unsupported edition/);
}
console.log("PASS Penny dated viewer URLs including verified seasonal issue");

import { collectPublicCatalog } from "../lib/leaflet-monitor/public-catalog.ts";
const current = base + "27_12_2026_silvestr_qpalym/";
const listing = '<a href="' + current + '">Leták</a> 27. 12. - 31. 1.' + ' '.repeat(1000) + '<p>27. 12. 2026 - 31. 12. 2026</p><a href="' + current + '">Prohlédnout</a>';
const catalog=await collectPublicCatalog("penny",{today:"2026-12-28",fetchImpl:async()=>new Response(listing)});
assert.deepEqual(catalog.leaflets.map(l=>[l.validFrom,l.validTo]), [["2026-12-27","2026-12-31"]]);
console.log("PASS Penny complete printed validity takes precedence over truncated card");

const future=base+"02_01_2027_nwczgdiebsze45fef1s5f5454f45eUUGDuhd4/";
assert.equal(pennyPdfSourceFromTitle(future,"<title>02_01_2026</title>"),future+"files/assets/common/downloads/02_01_2026.pdf");
assert.throws(()=>pennyPdfSourceFromTitle(future,"<title>03_01_2026</title>"),/Unsupported edition/);
assert.throws(()=>pennyPdfSourceFromTitle(future,"<title>02_01_2022</title>"),/Unsupported edition/);
assert.throws(()=>pennyPdfSourceFromTitle(future,"<title>../../evil</title>"),/Unsupported edition/);

const actualPdf=future+"files/assets/common/downloads/02_01_2026.pdf";
assert.equal(pennyDirectPdfSource(actualPdf),actualPdf);
assert.equal(pennyPdfBelongsToViewer(future,actualPdf),true);
assert.equal(pennyPdfBelongsToViewer(base+"02_01_2027_other/",actualPdf),false);
assert.equal(pennyDirectPdfSource(actualPdf.replace("02_01_2026.pdf","03_01_2026.pdf")),null);
