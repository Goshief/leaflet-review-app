# STATUS.md — Šetřík

**Poslední aktualizace:** 29. 12. 2026, 15:30 SEČ  
**Cíl:** Dostat Šetřík na úroveň Cenita a překonat jej kvalitou produktových dat, interaktivními letáky, porovnáváním cen, chytrým nákupním seznamem a AI asistentem.

---

## 1. Aktuální stav (Priority)

| Priorita | Úkol | Stav | Poznámka / Commit |
| --- | --- | --- | --- |
| **P0** | Dostupnost webu a Supabase | Obnoveno (sledovat) | HTTP 200 (PENNY 1,06 s, Lidl 0,94 s). Disk IO budget varování; Billing a audit 195,21 MB PNG zatím neověřeny. |
| **B1.1** | Stabilizace PENNY cronu | **HOTOVO** | `905166c` (`leaflet-review-app`). Max. 5 dokončených stránek na jednotlivou edici letáku za běh, render 3200 px, `page.cleanup()`. Paměť **1 703 → 744 MB (−56,3 %)**, **HTTP 502 → 200** (83,2 s). |
| **B1** | Dokončení PENNY letáků | Rozpracováno | Schváleno v DB: **62 → 118 (+90,3 %)**. Chybí dojet zbývající stránky a ověřit všechny živé piny na `setrik.cz`. |
| **B1.2** | Bezpečná tolerance OCR | Návrh | Ověřit `safeCandidates` vs. `verified` (přísná 100% shoda `rasterProof` může zahazovat položky). |
| **B6** | Strukturovaná SEO data | **HOTOVO** | `fe521b1`. `Product` JSON-LD, `AggregateOffer`, `BreadcrumbList`, odstraněn „Testovací katalog“ (ověřeno na `bageta-francouzska-125-g`). |
| **B4** | Gemini fallback | Kód hotov | `af1c088`. Výchozí model `gemini-helium`, odstraněna `temperature`. **Podpora modelu i parametrů zatím neověřena živým API**; nutno ověřit `GEMINI_MODEL` ve Vercelu. |
| **B2** | Albert a Tesco – chybějící nabídky | Čeká | |
| **B3** | Propojení nabídek s produkty | Čeká | `offers_raw → store_products → products` (25 chybějících vazeb mimo Lidl při posledním auditu). |
| **B5** | Automatická SEO synchronizace | Čeká | `products → public_seo_snapshot → sitemap.xml` (nerozbít staré URL a slugy). |
| **B7** | Budoucí PENNY leták | Částečně hotovo | 14 → 32 schválených položek v DB. |
| **—** | Rossmann | Nový problém | Chybějící PDF fonty a CMap. |
| **D1–D6** | Online ceny, nákup, účtenky, E2E | Čeká | Online sběr funguje u 6 obchodů (Billa, dm, Lidl, Rohlík, Rossmann, Teta). Doplnit: Tesco, Albert, Košík, Globus, Kaufland, PENNY. |
| **E1–E8** | AI asistent Šetříku | Naplánováno | Nad reálnou DB (žádné vymýšlení cen/gramáží). |

---

## 2. Klíčová čísla

### PENNY interaktivní letáky (DB)
- **Celkem schválených položek:** 62 → **118** (+90,3 %)
  - Aktuální leták (27.–31. 12., `3a543930`): 48 → **86** (str. 1: 7 → 10)
  - Budoucí leták (2.–5. 1., `fba0ee80`): 14 → **32** (str. 1: 0 → 3)

### Supabase Storage (dle výpisu z 29. 12. 2026: celkem 363,46 MB / 753 souborů)
- `product-types` / **PNG**: **195,21 MB** (120 souborů) — *potenciál úspory, nutné ověřit vazby a .webp protějšky*
- `leaflet-intake` / **JPG**: 82,13 MB (223 souborů)
- `leaflet-intake` / **WEBP**: 69,52 MB (261 souborů)
- `product-types` / **WEBP**: 16,58 MB (121 souborů)
- `leaflet-intake` / **JSON**: 0,02 MB (28 souborů)

### SEO katalog (poslední audit)
- `public_seo_snapshot`: 483 záznamů (481 schválených)
- Sitemap: 849 URL
- Oprava balení / gramáže: `5ff6fab`

---

## 3. Existující architektura (nevytvářet duplicity)

- **Chytré porovnávání a párování:** `canonical_products`, `generic_products`, `generic_product_members`, `matcher.ts`, `repository.ts`, `smart-products.ts`.
- **Gemini integrace (`leaflet-review-app`):** `lib/leaflet-review/vision-segmentation.ts`, `lib/leaflet/extract-page-vision.ts`, `app/api/parse-lidl-page/route.ts`, `lib/gemini/vision-extract.ts`.
- **Úklid kódu:** `PR #269` (M1: nepoužívané CSS), `PR #270` (M2: rozdělení nákupního seznamu) — obě čekají na dokončení/merge.

---

## 4. Nejbližší kroky (v tomto pořadí)

1. **Supabase Billing + Storage audit:** Ověřit kvóty a zkontrolovat 120 PNG v `product-types` proti 121 WEBP (potenciál až 195,21 MB, nic nemazat před auditem).
2. **Dotočit PENNY:** Po jednom běhu `Run` na `/api/cron/verify-printed-catalog/penny` (B1.1), ověřit živé piny na `setrik.cz` a zhodnotit potřebu **B1.2**.
3. **Ověřit Gemini API (B4):** Zkontrolovat `GEMINI_MODEL` ve Vercelu a provést 1 reálné testovací volání (ověřit podporu `gemini-helium` a parametrů).
4. **Opravit Albert, Tesco a Rossmann.**
5. **Dokončit B3 → B5** (propojení produktů a automatická synchronizace do sitemap).

---

## 5. Pravidla pro agenty

- Podrobná pravidla, bezpečnostní omezení a mapa repozitářů jsou v **`AGENTS.md`**.
- Kompletní seznam plánovaných úkolů je v **`TODO.md`**.

## Cloudflare/OpenNext build — 30. 12. 2026

- **Kód:** PR #58, commit `8a4d8a9`: `next.config.ts` nyní zahrnuje `pg-cloudflare/dist/**` a `pg-cloudflare/esm/**` do `outputFileTracingIncludes` pro všechny trasy. Připojení k Supabase (`lib/db/pg.ts`) se neměnilo.
- **Testy:** Změna zatím nemá ověřený nový `npm run cf:build`; předchozí Cloudflare build selhal na `sharp`, `pg-cloudflare` a nativním `@napi-rs/canvas`.
- **Deploy:** Žádný nový deploy neproveden.
- **Produkce:** Funkčnost po změně neověřena; stávající produkční systém záměrně nedotčen.
- **Zbývá:** Sharp alias, nativní canvas a ověření kompletního buildu a Node.js importních tras.

### Cloudflare edge gateway — 30. 12. 2026 (PR #58)

- **Kód:** `cloudflare/node-gateway.mjs` předává veškeré požadavky na existující Vercel Node.js backend; Cloudflare Worker nebalí Sharp, Canvas, PDFium ani `pg`. `wrangler.jsonc` míří na gateway, `cf:build` používá gateway contract test, Next build a `wrangler deploy --dry-run`. `preview`/`deploy` používají Wrangler.
- **Bezpečnost:** Backend origin je pevně zadaný, přeposílají se původní cookies/autorizace/tělo, odstraňují se podvržené forwarding hlavičky, přesměrování se na edge automaticky nenásledují. Zkontrolovat Vercel auth/cookies a ochranu backendu před nasazením.
- **Testy:** Přidán `scripts/test-cloudflare-node-gateway.mjs`; jeho spuštění a celý nový `npm run cf:build` zatím nejsou ověřeny v CI.
- **Deploy:** Neproveden.
- **Produkce:** Neověřena, stávající Node.js pipeline a Supabase kód nedotčeny.
- **Architektura:** Cloudflare slouží jako reverzní proxy, nikoli OpenNext runtime; Node.js/Vercel zůstává jediným backendem. Nasazení vyžaduje ověřit, že Vercel origin odpovídá z Cloudflare a že neexistuje smyčka přesměrování.

### Cloudflare build/deploy — log 30. 12. 2026 21:23 UTC

- **Ověřeno v dodaném Cloudflare logu:** gateway contract test, regresní testy, Next.js/TypeScript build a `wrangler deploy --dry-run` úspěšné. `npm run cf:build` skončil úspěšně.
- **Deploy selhal:** Cloudflare deploy command `npx wrangler deploy` automaticky rozpoznal OpenNext projekt a zavolal `opennextjs-cloudflare deploy`, který skončil `Could not find compiled Open Next config`.
- **Oprava kódu:** Odstraněn nepotřebný `open-next.config.ts`, aby Wrangler používal `wrangler.jsonc` s gateway workerem; doplněn regresní test, že OpenNext config není přítomen.
- **Nový deploy:** Dosud neověřen; vyžaduje nový běh Cloudflare Pages/Workers pipeline. Produkce netestována.

## Kaufland V51 — 30. 12. 2026

- PR #60: sloučeno do `main` (filtry chybných názvů).
- PR #61: **návrh, ne produkce** — geometrické bodování názvu vůči cenovce a syntetické regresní testy; CI a srovnání se skutečným PDF zatím neověřeny.
- V51 globální přiřazení 1:1, druhý průchod cen a kompletní produkční nasazení zůstávají nedokončené. Lidl a schvalovací politika beze změny.
