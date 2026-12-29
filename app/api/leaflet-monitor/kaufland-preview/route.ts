import { requireOperatorApi } from "@/lib/auth/guards";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { KAUFLAND_PREVIEW_LEAFLET, showKauflandZones } from "@/lib/leaflet-monitor/kaufland-preview-zones";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Read only: reuse the existing reader images and their original PDF dimensions.
// Never invoke OCR, prepareReaders or any persistence path.
export async function GET(request: Request) {
  const gate = await requireOperatorApi();
  if (!gate.ok) return gate.response;
  const params = new URL(request.url).searchParams;
  const id = params.get("leaflet_id");
  const page = Number(params.get("page"));
  if (id !== KAUFLAND_PREVIEW_LEAFLET || !Number.isInteger(page) || page < 1 || page > 80) return new Response("Neplatná strana.", { status: 400 });
  const s = getSupabaseAdmin();
  if (!s) return new Response("Náhled není nakonfigurovaný.", { status: 503 });
  const { data: doc, error } = await s.from("leaflet_documents").select("id,retailer_id,valid_to,page_count").eq("id", id).maybeSingle();
  if (error || !doc || !showKauflandZones(doc.retailer_id, doc.id) || !doc.page_count || page > doc.page_count || !/^\d{4}-\d{2}-\d{2}$/.test(doc.valid_to ?? "")) return new Response("Náhled nebyl nalezen.", { status: 404 });
  const path = `reader-webp-v1/${doc.valid_to}/${doc.id}/`;
  const bucket = s.storage.from("leaflet-intake");
  try {
    const { data: ready, error: readyError } = await bucket.download(path + "ready.json");
    if (readyError || !ready) throw new Error("manifest unavailable");
    const manifest = JSON.parse(await ready.text());
    if (!Array.isArray(manifest.sizes) || manifest.sizes.length !== doc.page_count ||
        typeof manifest.hash !== "string" || !/^[a-f0-9]{64}$/.test(manifest.hash)) throw new Error("invalid manifest");
    const size = manifest.sizes[page - 1];
    if (!Array.isArray(size) || size.length !== 2 || !size.every((n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 1600)) throw new Error("invalid size");
    const { data: image, error: imageError } = await bucket.download(path + page + ".webp");
    if (imageError || !image) throw new Error("image unavailable");
    return new Response(await image.arrayBuffer(), { headers: {
      "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "X-Leaflet-Width": String(size[0]), "X-Leaflet-Height": String(size[1]), "X-Leaflet-Hash": manifest.hash,
    }});
  } catch {
    return new Response("Náhled strany není dostupný.", { status: 404 });
  }
}
