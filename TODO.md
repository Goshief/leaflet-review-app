# TODO.md — Šetřík.cz (plán po malých krocích)

> **Jak pracovat s tímto souborem:** Do ChatGPT zadávej vždy **jen 1 konkrétní úkol** a jen soubory uvedené u něj. Tím šetříme limity a nezničíme funkční části webu.
>
> **Stav k 29. 12. 2026:**
> - `setrik-cz` (`main`): commit `5ff6fab` (široký prohlížeč letáků, opravené PDF `503`, `publicSeoCatalog.ts` zahrnuje budoucí nabídky i `formatOfferPackaging`)
> - `leaflet-review-app` (`main`): commit `8cac78d` (`printed-raster-v5` nasazena v produkci na Vercelu — na PENNY odemkla 129 → 215/219 bloků)
> - Supabase: `active_products_frontend` čte přímo z `offers_raw`; `public_seo_snapshot` má 483 řádků (481 schválených / 2 neschválené); `sitemap.xml` má živě 849 URL
> - Online sběrače už běží Po/St/Pá pro: Billa, dm, Lidl, Rohlík, Rossmann, Teta

## Závazná pravidla (nikdy neporušovat)
- **Nezasahovat do parseru Lidlu** (`lidlLayout`, `reviewLidlPage`) ani do `approval-policy.ts`.
- **Nepřepisovat existující `product.slug`** (chrání ho trigger `immutable_seo_product_slug`).
- **Nevkládat ani nevypisovat** API klíče, tokeny ani `CRON_SECRET`.
- Před změnou databáze vždy nejdřív **read-only SQL** a návrh diffu.
- Nikdy nevydávat neověřenou změnu za hotovou.

---

## A. Hotovo (neopakovat)
- [x] Široké zobrazení letáků bez prázdného pravého sloupce (`setrik-cz` `6a65a70`)
- [x] Oprava načítání oficiálních PDF PENNY z chyby `503` na `302` (`setrik-cz` `225defa`)
- [x] Budoucí nabídky v SEO katalogu (`setrik-cz` `fcf1ad8`, `5840157`)
- [x] Oprava zobrazení gramáže v SEO katalogu přes `formatOfferPackaging(o)` (`setrik-cz` `5ff6fab`)
- [x] Diagnostika chyb cronu a `printed-raster-v5` na 4 souborech (`leaflet-review-app` `8cac78d`)
- [x] Ověření `public.active_products_frontend` (pohled nad `offers_raw`) a 25/25 gramáží (`pack_unit_qty`)

---

## B. Priorita 1 — Dokončit letáky, propojení a SEO (největší dopad)

- [ ] **B1. Ověřit produkční běh `v5` cronů** (Vercel → *Settings → Cron Jobs*)
  - Zkontrolovat výstup `verify-printed-catalog` pro: `penny`, `albert`, `billa`, `kaufland`, `rossmann`, `tesco`, `teta`.
  - Ověřit živé počty pinů na `setrik.cz/letaky/3a543930-40c8-4c95-afeb-9b461e301b1e` (před `v5`: 48) a `fba0ee80-ccc7-4800-928d-44e0d211c0e1` (před `v5`: 14).
  - Ověřit produkční nasazení commitu `5ff6fab` (`setrik-cz`).

- [ ] **B2. Zjistit, proč Albert a Tesco mají 0 schválených letákových nabídek** (`leaflet-review-app`)
  - Zkontrolovat logy/výstup `verify-printed-catalog/albert` a `verify-printed-catalog/tesco` + stav jejich letáků v Supabase.

- [ ] **B3. Bezpečně napojit 25 chybějících letákových vazeb mimo Lidl** (Supabase)
  - 21× PENNY, 3× Teta (ukončené), 1× Rossmann. Všech 25 má vyplněné `pack_unit_qty`.
  - Cíl: `offers_raw.store_product_id → store_products → products` bez duplicit a bez falešného párování.

- [ ] **B4. Oprava Gemini modelu pro 14/35 stran PENNY bez textového bloku** (`leaflet-review-app`)
  - Soubory: `lib/leaflet-review/vision-segmentation.ts` (ř. 71 model + ř. 73 odebrat `temperature: 0` pro `gemini-helium`), `lib/leaflet/extract-page-vision.ts` (ř. 123), `app/api/parse-lidl-page/route.ts` (ř. 212 — jen výchozí model).
  - Nahradit zastaralý `gemini-2.0-flash` za `gemini-helium` (nebo `gemini-3.5-flash-lite`), nastavit `GEMINI_MODEL` ve Vercelu (anglicky, ne přeložený název) a ověřit volání API.

- [ ] **B5. Automatická synchronizace `products → public_seo_snapshot → sitemap.xml`**
  - Přidat idempotentní SQL funkci / cron (bez změny existujících `id` a `product.slug`, `stores` jako `[{"slug","name"}]`, jen ověřené produkty).
  - Opravit uříznutý SEO slug `a-zeleninou-10-kg` (nejdřív zkontrolovat přes read-only SQL, ať se neporuší redirect/historie).

- [ ] **B6. Doplnit JSON-LD na stálé SEO stránky** (`setrik-cz`)
  - Soubor: `src/app/nabidky/[...seoSegments]/page.tsx` (dnes je JSON-LD jen v `/nabidky/[slug]/OfferDetailStructuredData.tsx`).
  - Přidat `Product`, `Offer` / `AggregateOffer`, `BreadcrumbList` + ověřit `canonical`.

- [ ] **B7. Ověřit budoucí leták PENNY `fba0ee80` (str. 1 má 0 pinů)**
  - Po běhu `v5` zkontrolovat, kolik bloků se na str. 1 rozpoznalo.

---

## C. Priorita 2 — Úklid a rozdělení kódu (`setrik-cz`, šetří limity AI)

- [ ] **M1. Smazat nepoužívaný CSS soubor** *(nejrychlejší, 1 soubor)*
  - `src/app/nabidky/[slug]/OfferDetail.module.css` (916 ř., 0 importů). Existující PR #269; ověřit aktuální stav, `grep`, build a lint před sloučením.

- [ ] **M2. Rozdělit nákupní seznam / košík**
  - Existující PR #270: částečné rozdělení hooku; před sloučením ověřit testy a aktuální stav.
  - `src/hooks/useShoppingList.ts` (1 166 ř.) → `src/hooks/shopping-list/{types,storage,sync,actions}.ts`.
  - `src/app/nabidkova-karta/ShoppingListClient.tsx` (782 ř.) + CSS (3 023 ř.) → `Header`, `ItemRow`, `StoreSummary`, `CartBar`.

- [ ] **M3. Uklidit ploché `src/lib/` (367 souborů na plocho) — SEO a letáky**
  - Přesunout `*Seo*` do `src/lib/seo/` a `*Leaflet*` do `src/lib/leaflets/` bez změny logiky. Upravit importy a spustit testy.

  - M3.1: nejvýše 2–3 související SEO moduly (publicSeoPaths.ts, publicSeoPageIndex.ts; další až po ověření názvu), zachovat kompatibilní reexporty a testy.

- [ ] **M4. Rozdělit homepage**
  - `src/lib/loadHomepagePageData.ts` (975 ř.) → `src/lib/homepage/{queries,grouping,viewModel}.ts`.
  - Rozdělit `src/app/homeCopy.ts` (857 ř.) podle sekcí.

- [ ] **M5. Rozdělit admin a redakční moduly**
  - `src/components/admin/AdminEditorialConsole.tsx` (1 884 ř.) a `AdminProductEditor.tsx` (1 256 ř.) na podkomponenty podle záložek.
  - `src/lib/offerEditorial.ts` (2 330 ř.) do `src/lib/editorial/`.

- [ ] **M6. Rozdělit `src/lib/admin-guard.ts` (706 ř.)** *(dělat jako poslední, s testy)*
  - Rozdělit na `session`, `roles`, `responses`.

---

## D. Priorita 3 — Rozšíření směrem k Cenito (navazující etapa)

- [ ] **D1. Ověřit, že košík reálně kombinuje online + letákové nabídky** (1 obchod vs více obchodů).
- [ ] **D2. Doplnit přehled nenapojených nabídek (`store_product_id IS NULL`) do administrace** (`src/app/admin/`).
- [ ] **D3. Online sběrače pro zbývající řetězce** (dnes chybí: Košík, Albert, Tesco, Globus, Kaufland, PENNY — vždy jen z veřejných oficiálních zdrojů, bez obcházení ochrany).
- [ ] **D4. Globus mimo Brno** (dnes v `catalog-queue.ts:69` omezen na regionální Brno).
- [ ] **D5. Skenování / nahrávání účtenek** (zatím v kódu chybí — třetí zdroj cen jako u Cenito; nejdřív návrh bez ukládání osobních údajů).
- [ ] **D6. Finální produkční audit po řetězcích:** pro každý řetězec doložit získané nabídky, schválené nabídky, napojené produkty a URL v `sitemap.xml`.

---

## E. Inteligentní nákupní asistent a vyhledávání (po stabilizaci letáků a SEO)

- [ ] **E1. Společný serverový Gemini klient** — `src/lib/ai/geminiClient.ts`. Ověřit dostupný model a podporované parametry. Nastavit `GEMINI_API_KEY` také ve Vercel projektu `setrik-cz`, pouze serverově, nikdy NEXT_PUBLIC.
- [ ] **E2. Chatbot s kontextem konverzace** — `src/app/api/assistant/chat/route.ts`. Využít existující setrikAssistant a shoppingAssistant, omezit historii a vracet ověřené nabídky s odkazy.
- [ ] **E3. Otevírací okno asistenta** — `src/components/assistant/SetrikChatDrawer.tsx`. Nezasahovat do LeafletReader ani nákupního seznamu.
- [ ] **E4. Sémantické vyhledávání** — `src/lib/search/semanticMatch.ts`. Využít existující queryIntent a search integrity, zachovat přesné gramáže a varianty.
- [ ] **E5. Vyhledávání podle fotografie** — `src/app/api/search/visual/route.ts`. Rozpoznat značku, název a balení; vracet pouze skutečné shody z DB. Omezit velikost a typ souborů.
- [ ] **E6. Inteligentní porovnávání** — `src/components/search/SmartCompareBar.tsx`. Porovnat 2–4 produkty podle jednotkových cen, platnosti a podmínek online i letákových nabídek.
- [ ] **E7. Propojení asistenta s existujícím nákupním seznamem** — změny seznamu pouze na základě uživatelského potvrzení.
- [ ] **E8. Regresní testy, zabezpečení a limity API** — ověřit autentizaci dle potřeby, rate limiting, ochranu soukromí, validaci vstupů a fallback bez Gemini.

### Pravidla sekce E
- AI pouze rozpoznává záměr a pomáhá s formulací odpovědi. Ceny, dostupnost, platnost, odkazy a výpočty košíku pocházejí výhradně z ověřeného kódu a DB.
- Běžné vyhledávání musí fungovat i bez Gemini. Nikdy nevymýšlet ceny ani produkty.
- Jeden úkol na jeden malý PR; ověřit testy před sloučením. Klíče nikdy nevypisovat ani neukládat do GitHubu.
