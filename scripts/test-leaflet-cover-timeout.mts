import assert from "node:assert/strict";
import { MAX_CATALOG_PDF_BYTES, readCatalogSource } from "../lib/leaflet-monitor/public-catalog.ts";

const observed: number[] = [];
const timeout = AbortSignal.timeout;
AbortSignal.timeout = (delay) => {
  observed.push(delay);
  return new AbortController().signal;
};
const fetchPdf: typeof fetch = async () => new Response("%PDF-");
const url = "https://gapi.globus.cz/OnlineAsset/3/asset?assetID=2f9dbe65-1c74-4c2f-a8ed-027f9d582abd";
try {
  assert.equal((await readCatalogSource(url, fetchPdf)).ok, true);
  assert.equal((await readCatalogSource(url, fetchPdf, MAX_CATALOG_PDF_BYTES)).ok, true);
  assert.deepEqual(observed, [25_000, 55_000]);
} finally {
  AbortSignal.timeout = timeout;
}
