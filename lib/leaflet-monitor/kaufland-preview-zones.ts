export const KAUFLAND_PREVIEW_LEAFLET = "2e14c8ea-82d7-4d88-b0a5-b40fdb046c96";
export type ZoneCandidate = {
  id: string;
  page_no: number;
  status: string;
  source_bbox?: unknown;
  extraction_payload?: { printed_verification?: { pass?: boolean; edition_verified?: boolean; document_id?: string; profile?: string; source_sha256?: string } } | null;
};

export function showKauflandZones(retailer: string, id: string) {
  return retailer === "kaufland" && id === KAUFLAND_PREVIEW_LEAFLET;
}

// PDF text layer coordinates have their origin at the lower left. The reader
// WebP has its origin at the upper left; use the manifest's original PDF size.
export function zonePosition(bbox: unknown, width: number, height: number) {
  if (!bbox || typeof bbox !== "object" || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const { x, y, width: w, height: h } = bbox as Record<string, unknown>;
  if (typeof x !== "number" || typeof y !== "number" || typeof w !== "number" || typeof h !== "number" ||
      ![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  const left = Math.max(0, x), right = Math.min(width, x + w);
  const bottom = Math.max(0, y), top = Math.min(height, y + h);
  if (right <= left || top <= bottom) return null;
  return { left: left / width * 100, top: (height - top) / height * 100, width: (right - left) / width * 100, height: (top - bottom) / height * 100 };
}

export function zoneKind(candidate: ZoneCandidate, sourceHash: string): "verified" | "quarantine" | null {
  if (candidate.status === "quarantine") return "quarantine";
  if (candidate.status !== "approved" && candidate.status !== "unreviewed") return null;
  const proof = candidate.extraction_payload?.printed_verification;
  return proof?.pass === true && proof.edition_verified === true &&
    proof.document_id === KAUFLAND_PREVIEW_LEAFLET && proof.profile === "kaufland" &&
    proof.source_sha256 === sourceHash ? "verified" : null;
}
