# Independent free OCR backlog recovery

The native PDF scan and offline Poppler/Tesseract validation are separate from the existing admin; they use the same candidates and restricted approval RPC. No paid model calls. This is a batch recovery workflow, not an enabled cron job.

## Inputs (private local snapshot, never commit)
Run from repo root with Node 24, pdfjs dependencies, Python 3, Pillow, Poppler pdftoppm, Tesseract and local ces/eng traineddata under tessdata/. Prepare bulk/docs.json with active document id, retailer_id, source_url, valid_from/to, page_count, local PDF file, waiting count and edition_verified=true only after inspecting original cover, dates and region. bulk/page-hashes.json lists id (document), page_no, source_text_hash. bulk/<document uuid>.json contains candidate rows incl. id, leaflet_id, page_no, status, product_name, price_sale, pack_unit, pack_unit_qty, updated_at, reviewed_at, approved_offer_id, price_bbox (field_evidence.price_sale.bbox), manual_edit (field_evidence manual_edit key), item_valid_from/to, promo_condition, promo_label, loyalty_required, price_loyalty, price_without_loyalty, minimum_quantity, page_status, source_text_hash, source_bbox, source_text. Capture approved peers too for duplicate anchors. Download the exact original public PDF; don't use current or previous editions interchangeably.

## Run
1. node --experimental-strip-types scripts/bulk-source-scan.mts
2. python scripts/bulk-ocr-verify.py
3. Review report and candidate proof completeness (especially generic product names and promotional/region scope). python scripts/bulk-approval-payload.py
4. Use authorized SQL executor after replacing the single __VERIFIED_BATCH__ marker in scripts/bulk-approval-template.sql with the generated JSON, rejecting any payload containing the dollar quote delimiter. Never run on unverified data. The transaction locks and rechecks revisions, stored price anchor, active document, completed page hash, original conditions and overlapping raw offers; it runs the RPC dry-run before writing, rolls back blocked candidates, and reports reasons. Start in a test environment to verify the schema version. No keys are included.
5. Verify actual active public offers independently by get_active_leaflet_offers() and compare counts. Unresolved offers remain pending and source disputes are never force-approved.

2026-12-22 production recovery (separate executed batch): 3,543 pending checked in all eight chains with pending offers, 3,413 matched source hashes, 503 proposed, 105 independently passed, 101 reached transactional publication, 94 approved, 7 existing overlapping offers blocked, 155 active public leaflet offers returned after run. Regional Globus remains blocked in public publication; Lidl changed edition requires reconciliation. 2,795 pending rows initially lacked a uniquely reconstructed source card; this is the principal unresolved coverage bottleneck. Automatic recurring publication is not enabled by these scripts.
