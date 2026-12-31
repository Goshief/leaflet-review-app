import { NextRequest, NextResponse } from "next/server";
import { POST as runKauflandReread } from "@/app/api/leaflet-review/route";

export const runtime = "nodejs";
export const maxDuration = 300;

// Temporary one-day recovery. Remove after the first verified batch.
const leafletId = "2e14c8ea-82d7-4d88-b0a5-b40fdb046c96";
const ids = [
  "047879b7-eadc-4eb8-98e5-19fc462004a9",
  "276a4e7d-ae7d-4863-bd8b-70a4b024f4ef",
  "2ef4b2bb-3f0e-4782-acfd-3df2ed0cad8d",
];

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get("authorization") !== "Bearer " + secret)
    return NextResponse.json({ ok: false }, { status: 401 });
  if (new Date().toISOString().slice(0, 10) !== "2026-12-31")
    return NextResponse.json({ ok: true, skipped: true, reason: "outside_one_day_window" });

  // Execute in-process, like Lidl cron; avoid broken project-domain TLS and self-fetch.
  const internalRequest = new NextRequest(req.url.replace(/\\/api\\/cron\\/kaufland-first-batch$/, "/api/leaflet-review"), {
    method: "POST",
    headers: { authorization: "Bearer " + secret, "content-type": "application/json" },
    body: JSON.stringify({ action: "kaufland_batch_reread", leaflet_id: leafletId, ids }),
  });
  return runKauflandReread(internalRequest);
}
