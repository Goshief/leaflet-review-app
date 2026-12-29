# AGENTS.md — Šetřík

Tento soubor definuje pevná pravidla, mapu repozitářů a omezení pro všechny AI agenty (ChatGPT, Gemini, Cursor apod.).
Aktuální stav úkolů, čísla a priority udržuj v `STATUS.md`. Kompletní seznam plánovaných úkolů je v `TODO.md`.

---

## 1. Mapa repozitářů (kde co je)

| Repozitář | Účel | Vercel projekt / produkce |
| --- | --- | --- |
| **`setrik-cz`** | Hlavní veřejný web (`setrik.cz`), katalog produktů, SEO, API pro letáky (`/api/letaky/<id>/offers`), chytré produkty a porovnávání. | `setrik-cz` → `https://setrik.cz` |
| **`leaflet-review-app`** | Zpracování letáků, OCR / parsery, crony (`/api/cron/*`), Gemini/OpenAI vision extrakce a úklid úložiště. | `leaflet-review-app` → `https://leaflet-review-app.vercel.app` |
| **Supabase (`Setrik`)** | Sdílená PostgreSQL databáze a Storage (`product-types`, `leaflet-intake`). | Nano instance |

### Důležité cesty a moduly
- **PENNY parser a dávkování (`leaflet-review-app`):** `lib/leaflet-review/printed-validation.ts` (B1.1: max. 5 dokončených stránek na jednotlivou edici letáku za běh, render max. 3200 px, `page.cleanup()` v `finally`).
- **Gemini vision integrace (`leaflet-review-app`):**
  - `lib/leaflet-review/vision-segmentation.ts`
  - `lib/leaflet/extract-page-vision.ts`
  - `app/api/parse-lidl-page/route.ts`
  - `lib/gemini/vision-extract.ts`
- **Párování a chytré produkty (existující infrastruktura):** `canonical_products`, `generic_products`, `generic_product_members`, `matcher.ts`, `repository.ts`, `smart-products.ts`.
- **SEO tok:** `offers_raw → store_products → products → public_seo_snapshot → sitemap.xml`.

---

## 2. Pevná pravidla (co MUSÍŠ dodržovat)

1. **Šetři tokeny a kontext:** Neprocházej celý repozitář (`src` má >100k řádků). Čti a upravuj jen cílené soubory potřebné pro daný úkol.
2. **Žádné duplicitní systémy:** Vždy nejprve prověř existující tabulky, crony a moduly. Nevytvářej paralelní mechanismy.
3. **Nejprve diagnostika, pak změna:** U databáze a Storage vždy dělej nejdřív read-only audit (SQL `SELECT`, dry-run). Teprve po potvrzení maž nebo přepisuj.
4. **Minimální diff a ověření:** Po každé úpravě vrať jen stručný diff, výsledek testů/buildu a commit SHA.
5. **Reálná data především:** U cen, gramáží, dostupnosti a AI funkcí se nikdy nevymýšlí hodnoty — vše musí pocházet ze skutečné DB.
6. **Jeden úkol na konverzaci:** Řeš pouze zadanou položku z `TODO.md`. Bez výslovného zadání nerozšiřuj rozsah práce.
7. **Průběžná aktualizace stavu:** Po dokončení úkolu aktualizuj příslušnou položku v `STATUS.md`. Vždy jasně rozlišuj změnu kódu, úspěšné testy, nasazení a skutečné ověření v produkci.

---

## 3. Přísná omezení a bezpečnost (na co NESAHAT)

- **Nikdy nezveřejňuj tajné údaje:** Do kódu, logů, PR ani odpovědí nevkládej API klíče, `service_role` klíče, `CRON_SECRET` ani přihlašovací údaje.
- **Nespouštěj těžké crony souběžně** (riziko HTTP 502/503 a vyčerpání Disk IO budgetu na Supabase Nano). Vždy počkej, až předchozí běh doběhne.
- **Neměň pravidla schvalování v5**, soubor `approval-policy.ts` ani fungující **Lidl** pipeline.
- **Nerozbij staré URL a produktové slugy** v `public_seo_snapshot` a `sitemap.xml`.
- **Gemini model `gemini-helium` a jeho parametry** (včetně odstraněné `temperature`) jsou zatím neověřené živým API — neměnit bez ověření reálným voláním.
- **Nerestartuj Supabase ani neměň tarif**, dokud není potvrzená příčina (nejprve zkontroluj Billing, Disk IO a Storage).
- **Nemaž `.png` v `product-types`**, dokud není SQL dotazem ověřeno, že pro každý soubor existuje `.webp` protějšek a DB odkazy jsou přepsané.

---

## 4. Rychlý tahák pro časté akce

- **Cron PENNY (dávkovaný B1.1):** `/api/cron/verify-printed-catalog/penny` (pouze 1× `Run`, počkat na HTTP 200).
- **Veřejná kontrola letáku:** `GET https://setrik.cz/api/letaky/<id>/offers?page=all`
- **Úložiště (potenciál k auditu):** `.png` v bucketu `product-types` (195,21 MB / 120 souborů vs. 121 `.webp` / 16,58 MB podle výpisu z 29. 12. 2026). Nejedná se o potvrzený bezpečný prostor k odstranění.
- **Odkazované commity:** `905166c` (B1.1), `fe521b1` (B6 SEO), `af1c088` (B4 Gemini), `5ff6fab` (gramáže).
