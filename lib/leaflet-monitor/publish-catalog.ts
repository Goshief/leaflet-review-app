import {pennyPdfBelongsToViewer} from "../leaflet-review/penny-pdf-source.ts";
import { renderPdfCover } from "../pdf/render-pages-node.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allowedCatalogDocument, boundedBytes, readCatalogSource, MAX_CATALOG_PDF_BYTES, type CatalogResult } from "./public-catalog.ts";

export type CatalogPublication = { published: number; downloaded: number; errors: string[] };
/** Publishes the browsable document independently of OCR/product approval. */
export async function publishPublicCatalog(client: SupabaseClient, result: CatalogResult, fetchImpl: typeof fetch = fetch, renderCover: typeof renderPdfCover = renderPdfCover): Promise<CatalogPublication> {
  const outcome: CatalogPublication = { published: 0, downloaded: 0, errors: [...result.errors] };
  for (const leaflet of result.leaflets) {
    try {
      if (!allowedCatalogDocument(leaflet.retailerId,leaflet.sourceUrl,leaflet.kind)) throw new Error("untrusted_document");
      const {data: existing, error: lookupError} = await client.from("leaflet_documents").select("id,storage_path,cover_storage_path,page_count,valid_to,approved_count,source_url").eq("internal_leaflet_key",leaflet.internalLeafletKey).maybeSingle();
      if (lookupError) throw new Error(`document_lookup: ${lookupError.message}`);
      // Keep legacy archived paths intact for manual review, but never archive new PDFs.
      const storagePath = existing?.storage_path ?? leaflet.storagePath.replace("/catalog-","/remote-catalog-");
      let coverPath = existing?.cover_storage_path || leaflet.coverUrl;
      let pageCount = existing?.page_count ?? null;
      // Generate a small local cover once, outside Cloudflare and public requests.
      // Albert's official covers can fail in the browser; replace those with local JPEGs.
      const needsCover = !coverPath || /^https:\/\//i.test(coverPath);
      if (leaflet.kind === "pdf" && needsCover) {
        try {
          const pdfBytes = await boundedBytes(await readCatalogSource(leaflet.sourceUrl,fetchImpl,MAX_CATALOG_PDF_BYTES),MAX_CATALOG_PDF_BYTES);
          if (new TextDecoder().decode(pdfBytes.slice(0,5)) !== "%PDF-") throw new Error("invalid_pdf_signature");
          outcome.downloaded++;
          const preview = await renderCover(pdfBytes);
          pageCount = preview.pageCount;
          if (preview.jpeg.byteLength > 2 * 1024 * 1024) throw new Error("cover_too_large");
          const path = leaflet.storagePath.replace(/\.pdf$/, ".cover.jpg");
          const {error: coverError} = await client.storage.from("leaflet-intake").upload(path,preview.jpeg,{contentType:"image/jpeg",upsert:true});
          if (coverError) throw new Error("cover_upload_failed");
          coverPath = path;
        } catch (error) {
          if(error instanceof Error && error.message==="invalid_pdf_signature")throw error;
          outcome.errors.push(`${leaflet.retailerId}: cover_generation_failed: ${error instanceof Error ? error.message.slice(0,200) : "unknown"}`);
          console.warn("[leaflet-cover] generation failed", leaflet.retailerId, error instanceof Error ? error.name : "unknown");
        }
      }
      const row = {
        retailer_id: leaflet.retailerId, internal_leaflet_key: leaflet.internalLeafletKey,
        storage_bucket: "leaflet-intake", storage_path: storagePath, filename: leaflet.filename,
        source_url: leaflet.retailerId==="penny" && existing?.source_url && pennyPdfBelongsToViewer(leaflet.sourceUrl,existing.source_url) ? existing.source_url : leaflet.sourceUrl, cover_storage_path: coverPath, ...(pageCount ? {page_count:pageCount} : {}),
        valid_from: leaflet.validFrom, valid_to: leaflet.retailerId==="lidl" && existing?.approved_count && existing.valid_to && leaflet.validTo && existing.valid_to>leaflet.validTo ? existing.valid_to : leaflet.validTo,
        ...(!existing ? { processing_status: "downloaded", notification_status: "disabled" } : {}),
      };
      const {error} = existing
        ? await client.from("leaflet_documents").update(row).eq("id",existing.id)
        : await client.from("leaflet_documents").upsert(row,{onConflict:"internal_leaflet_key",ignoreDuplicates:true});
      if (error) throw new Error(`document_publish: ${error.message}`);
      outcome.published++;
    } catch (error) { outcome.errors.push(`${leaflet.retailerId}: ${error instanceof Error ? error.message : "publication_failed"}`); }
  }
  // Store a compact, inspectable result for every source, including failures/no-current-leaflet.
  const {error: logError} = await client.storage.from("leaflet-intake").upload(`_catalog-checks/${result.retailer}.json`,JSON.stringify({ ...result, leaflets: result.leaflets.map(x => ({ sourceUrl:x.sourceUrl,validFrom:x.validFrom,validTo:x.validTo })), publication:outcome }),{contentType:"application/json",upsert:true});
  if (logError) outcome.errors.push(`${result.retailer}: check_log_failed`);
  return outcome;
}
