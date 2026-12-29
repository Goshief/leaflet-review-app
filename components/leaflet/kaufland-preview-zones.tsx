"use client";

import { useEffect, useState } from "react";
import { zoneKind, zonePosition, type ZoneCandidate } from "@/lib/leaflet-monitor/kaufland-preview-zones";

type Candidate = ZoneCandidate & { product_name: string | null; price_sale: number | null; price_per_unit: number | null; price_per_unit_unit: string | null };
type ImageData = { url: string; width: number; height: number; hash: string };
const money = (price: number | null) => price == null ? "—" : price.toLocaleString("cs-CZ", { style: "currency", currency: "CZK" });

export function KauflandPreviewZones({ leafletId, page, items }: { leafletId: string; page: number; items: Candidate[] }) {
  const [image, setImage] = useState<ImageData | null>(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    async function load() {
      try {
        const response = await fetch(`/api/leaflet-monitor/kaufland-preview?leaflet_id=${encodeURIComponent(leafletId)}&page=${page}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Náhled strany není dostupný.");
        const width = Number(response.headers.get("X-Leaflet-Width")), height = Number(response.headers.get("X-Leaflet-Height"));
        const hash = response.headers.get("X-Leaflet-Hash") ?? "";
        if (!(width > 0 && height > 0) || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("Chybí rozměry originálu.");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setImage({ url, width, height, hash });
      } catch {
        if (!controller.signal.aborted) setError("Náhled strany není dostupný.");
      }
    }
    void load();
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [leafletId, page]);

  if (error) return <p role="alert" className="p-5 text-sm text-rose-700">{error}</p>;
  if (!image) return <p role="status" className="p-5 text-sm text-slate-600">Načítám náhled strany…</p>;
  const zones = items.flatMap(item => {
    const kind = item.page_no === page ? zoneKind(item, image.hash) : null;
    const position = kind ? zonePosition(item.source_bbox, image.width, image.height) : null;
    return kind && position ? [{ item, kind, position }] : [];
  }).sort((a, b) => Number(a.kind === "verified") - Number(b.kind === "verified") || b.position.width * b.position.height - a.position.width * a.position.height);
  const selected = zones.find(z => z.item.id === selectedId);
  return <div className="bg-white p-2">
    <div className="mb-2 flex flex-wrap gap-3 text-xs font-semibold">
      <span className="text-emerald-800">● Ověřeno ({zones.filter(z => z.kind === "verified").length})</span>
      <span className="text-amber-900">▧ Karanténa – neověřený náhled ({zones.filter(z => z.kind === "quarantine").length})</span>
    </div>
    <div className="relative w-full">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image.url} alt={`Kaufland – strana ${page}`} className="block h-auto w-full" />
      {zones.map(({ item, kind, position }) => <button key={item.id} type="button"
        aria-label={`${kind === "verified" ? "Ověřeno" : "Karanténa – náhled"}: ${item.product_name || "Název nezjištěn"}`}
        aria-pressed={selectedId === item.id} title={item.product_name || "Název nezjištěn"}
        onClick={() => setSelectedId(item.id)}
        style={{ left: position.left + "%", top: position.top + "%", width: position.width + "%", height: position.height + "%" }}
        className={`absolute border-2 text-left focus-visible:z-30 focus-visible:outline-2 focus-visible:outline-indigo-700 ${kind === "verified" ? "border-solid border-emerald-600 bg-emerald-400/10 hover:bg-emerald-400/30" : "border-dashed border-amber-600 bg-amber-300/10 hover:bg-amber-300/30"} ${selectedId === item.id ? "z-20 ring-2 ring-indigo-700" : ""}`}>
        <span className={`absolute left-0 top-0 rounded-br px-1 text-[10px] font-bold text-white ${kind === "verified" ? "bg-emerald-700" : "bg-amber-800"}`}>{kind === "verified" ? "✓" : "K"}</span>
      </button>)}
    </div>
    {zones.length ? <label className="mt-2 block text-xs font-semibold text-slate-700">Vybrat zónu (i překrývající se)
      <select value={selectedId ?? ""} onChange={event => setSelectedId(event.target.value || null)} className="mt-1 block w-full rounded border p-1.5">
        <option value="">Vyberte položku</option>
        {zones.map(({ item, kind }) => <option value={item.id} key={item.id}>{kind === "verified" ? "Ověřeno" : "Karanténa"} · {item.product_name || "Název nezjištěn"} · {money(item.price_sale)}</option>)}
      </select>
    </label> : null}
    {selected ? <div role="status" className={`mt-3 rounded-lg border p-3 text-sm ${selected.kind === "verified" ? "border-emerald-400 bg-emerald-50" : "border-amber-400 bg-amber-50"}`}>
      <p className="font-bold">{selected.kind === "verified" ? "Ověřeno" : "Karanténa – neověřený náhled"}</p>
      <p>{selected.item.product_name || "Název nezjištěn"}</p>
      <p>Cena ze záznamu: {money(selected.item.price_sale)}</p>
      <p>Jednotková cena: {selected.item.price_per_unit == null ? "Nezjištěna" : `${money(selected.item.price_per_unit)} / ${selected.item.price_per_unit_unit || "—"}`}</p>
    </div> : null}
  </div>;
}
