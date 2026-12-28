import assert from "node:assert/strict";
import { pennyPdfSource } from "../lib/leaflet-review/penny-pdf-source.ts";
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
