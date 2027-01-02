#!/usr/bin/env node
/** Run the real Kaufland layout parser on the 54-page PDF-text fixture.
 * Usage: node --experimental-strip-types scripts/audit-kaufland-54.mts fixture.json out-prefix
 * This is a local, read-only audit; it never touches database or approved edits.
 */
import fs from "node:fs";
import assert from "node:assert/strict";
import { kauflandLayout } from "../lib/leaflet-review/kaufland-layout.ts";

const [, , input, prefix] = process.argv;
if (!input || !prefix) throw Error("Usage: node --experimental-strip-types scripts/audit-kaufland-54.mts fixture.json out-prefix");
const fixture = JSON.parse(fs.readFileSync(input, "utf8"));
assert.equal(fixture.page_count, 54, "Expected exactly 54 pages");
assert.equal(fixture.pages.length, 54, "Expected 54 page records");
const dates = { from: "2026-12-28", to: "2027-01-05" };
const csv = (s) => '"' + String(s ?? "").replaceAll('"', '""') + '"';
const headers = ["page", "candidate_key", "product_name", "price_sale", "price_standard", "price_loyalty", "price_per_unit", "status", "review_reason", "source_text", "field_evidence", "extraction_payload"];
const rows = [];
const pages = [];
for (let i = 0; i < 54; i++) {
  const page = fixture.pages[i];
  assert.equal(page.page, i + 1, "Page numbering mismatch");
  const words = page.words.map(w => ({ text: w.text, x: w.x, y: w.y, w: w.w, h: w.h }));
  const candidates = kauflandLayout(words, i + 1, dates);
  const keys = new Set();
  for (const c of candidates) {
    assert.equal(c.page_no, i + 1);
    assert.ok(!keys.has(c.candidate_key), "Duplicate candidate key: " + c.candidate_key);
    keys.add(c.candidate_key);
    assert.ok(["quarantine", "unreviewed", "approved", "rejected"].includes(c.status), "Invalid review status on page " + (i + 1));
    if (c.price_sale != null) assert.ok(Number.isFinite(c.price_sale) && c.price_sale > 0, "Invalid sale price on page " + (i + 1));
    if (c.status === "approved") assert.ok(c.product_name && c.price_sale != null, "Incomplete approved offer on page " + (i + 1));
    rows.push([i + 1, c.candidate_key, c.product_name, c.price_sale, c.price_standard, c.price_loyalty, c.price_per_unit, c.status, c.review_reason, c.source_text, JSON.stringify(c.field_evidence), JSON.stringify(c.extraction_payload)]);
  }
  pages.push({
    page: i + 1, pdf_words: words.length, parser_candidates: candidates.length,
    named: candidates.filter(c => c.product_name).length,
    quarantine: candidates.filter(c => c.status === "quarantine").length,
    unmatched_prices: candidates.filter(c => c.extraction_payload.layout === "kaufland-unmatched").length
  });
}
assert.equal(pages.length, 54, "All 54 pages must be audited");
assert.ok(rows.length > 0, "Parser returned no candidates");
assert.ok(pages.some(p => p.named > 0), "Parser returned no named products");
fs.writeFileSync(prefix + "-offers.csv", [headers.map(csv).join(","), ...rows.map(r => r.map(csv).join(","))].join("\n") + "\n");
fs.writeFileSync(prefix + "-pages.json", JSON.stringify({source: input, dates, pages}, null, 2) + "\n");
console.log(JSON.stringify({pages: pages.length, candidates: rows.length, named: pages.reduce((n,p)=>n+p.named,0), quarantine: pages.reduce((n,p)=>n+p.quarantine,0), unmatched_prices: pages.reduce((n,p)=>n+p.unmatched_prices,0)},null,2));
