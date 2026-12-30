import { NextRequest, NextResponse } from "next/server";
import { requireOperatorApi } from "@/lib/auth/guards";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { catalogBytes } from "@/lib/leaflet-review/catalog-queue";
import { extractLeafletCandidates } from "@/lib/leaflet-review/extractor";
import { applyCandidateQuality } from "@/lib/leaflet-review/quality-resolver";
import { applyBrandAliases, loadBrandAliases } from "@/lib/leaflet-review/brand-resolver";
import { applyVariantEvidence } from "@/lib/leaflet-review/variant-resolver";
import { applyPromoEvidence } from "@/lib/leaflet-review/promo-resolver";
import { joinPriceParts } from "@/lib/leaflet-review/price-parts";
import { textItemsToOcrWords } from "@/lib/pdf/text-words";

export const runtime = "nodejs";
export const maxDuration = 300;

// Operator-only, strictly read-only extraction preview. No processing state, candidate,
// approval, audit or document mutations are performed.
export async function GET(req: NextRequest) {
  const gate = await requireOperatorApi();
  if (!gate.ok) return gate.response;
  const s = getSupabaseAdmin();
  if (!s) return NextResponse.json({ok:false,error:"supabase_missing"},{status:503});
  const leafletId = req.nextUrl.searchParams.get("leaflet_id");
  const pagesArg = req.nextUrl.searchParams.get("pages") ?? "6,12,42,50,54";
  const pages = [...new Set(pagesArg.split(",").map(Number))];
  if (!leafletId || pages.length < 1 || pages.length > 5 || pages.some(p=>!Number.isInteger(p)||p<1||p>200))
    return NextResponse.json({ok:false,error:"invalid_leaflet_or_pages"},{status:400});
  const {data:leaflet,error} = await s.from("leaflet_documents")
    .select("id,retailer_id,source_url,valid_from,valid_to,page_count")
    .eq("id",leafletId).eq("retailer_id","kaufland").single();
  if(error || !leaflet?.source_url) return NextResponse.json({ok:false,error:"leaflet_not_found"},{status:404});
  if(pages.some(p=>p>Number(leaflet.page_count)))
    return NextResponse.json({ok:false,error:"page_out_of_range"},{status:400});
  const bytes = await catalogBytes("kaufland",leaflet.source_url);
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  (globalThis as typeof globalThis & {pdfjsWorker?:unknown}).pdfjsWorker={WorkerMessageHandler:worker.WorkerMessageHandler};
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await pdfjs.getDocument({data:bytes.slice()}).promise;
  try {
    if(pdf.numPages!==leaflet.page_count) return NextResponse.json({ok:false,error:"edition_page_count_changed"},{status:409});
    const aliases = await loadBrandAliases(s);
    const results=[];
    for(const pageNo of pages) {
      const {data:old,error:oldError}=await s.from("leaflet_item_candidates")
        .select("id,status,product_name,price_sale,source_bbox,field_evidence,approved_offer_id")
        .eq("leaflet_id",leafletId).eq("page_no",pageNo);
      if(oldError) throw oldError;
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      const parsed = textItemsToOcrWords(content.items);
      const words = joinPriceParts("kaufland",parsed.words);
      const next = extractLeafletCandidates(words,{pageNo,validFrom:leaflet.valid_from,validTo:leaflet.valid_to,retailer:"kaufland"})
        .map(c=>applyCandidateQuality(applyPromoEvidence(applyVariantEvidence(applyBrandAliases(c,aliases)),words)));
      const previous = old??[];
      const priceKey=(v:unknown)=>Number(v).toFixed(2);
      const samePrice=next.filter(n=>previous.some(p=>priceKey(p.price_sale)===priceKey(n.price_sale))).length;
      results.push({page_no:pageNo,previous_count:previous.length,extracted_count:next.length,
        previous_approved:previous.filter(p=>p.status==="approved").length,
        previous_manual:previous.filter(p=>Boolean((p.field_evidence as {manual_edit?:unknown}|null)?.manual_edit)).length,
        price_matched_count:samePrice,
        new_statuses:{unreviewed:next.filter(n=>n.status==="unreviewed").length,quarantine:next.filter(n=>n.status==="quarantine").length},
        new_candidates:next.map(n=>({product_name:n.product_name,price_sale:n.price_sale,status:n.status,review_reason:n.review_reason,source_bbox:n.source_bbox})),
        old_candidates:previous.map(p=>({id:p.id,product_name:p.product_name,price_sale:p.price_sale,status:p.status,approved_offer_id:p.approved_offer_id}))});
    }
    return NextResponse.json({ok:true,dry_run:true,leaflet_id:leafletId,pages:results});
  } finally {await pdf.destroy();}
}
