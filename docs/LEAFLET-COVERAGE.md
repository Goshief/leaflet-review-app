# Šetřík – úplnost extrakce letáků

Cíl: nejméně 90 % **správně** zachycených nabídek v dohodnutých kategoriích,
a to pro každý testovaný řetězec, vydání a kategorii. Není to confidence OCR,
procento zpracovaných stran ani candidate_count. Chybná cena, podmínka,
datum nebo gramáž je chybějící správná nabídka, ne úspěšný výsledek.

## Co tento krok mění

- Zachovává dosavadní extraktor. Doplňkový průchod využívá nižší prahovou výšku
  cenovek a bere pouze dosud nepokryté cenové pozice. Nové návrhy jdou do karantény.
- V ručním opakovaném čtení konkrétní strany se využije existující PDFium a
  Tesseract (čeština + angličtina, překrývající se výřezy). Souřadnice OCR se
  převedou do původního PDF. Bez placeného API.
- Dávkové OCR pro strany bez cenové evidence lze pilotně použít po nastavení
  LEAFLET_OCR_RECOVERY=1; nejvýše dvě strany na zpracování dokumentu. Bez
  změřených dob běhu a reálných letáků není tato volba zapnuta.
- Stránka Lidlu bez cenových kotev už není výjimkou. Prázdný opakovaný import
  nesmí vymazat dříve rozpoznané nabídky žádného řetězce.
- Ponechává se lidské schvalování, pravidla RLS a oddělení od veřejného webu.

## Měření před nasazením

Připravit nezávislou referenci z originálních vydání a jejich všech stran,
včetně těch bez nabídky. Pro každý řádek zaznamenat přesné vydání, stranu,
kategorii, název, cenu v haléřích, balení, věrnostní podmínku, termín a další
podmínky. Zahrnout všechny varianty v dohodnutém rozsahu. Číslo strany není
pořadí produktu; nabídky na stejné straně jsou samostatné řádky.
Před srovnáním sjednotit stejným způsobem názvy obou souborů (bez doplňování
chybějících údajů z reference).

`reference.json` a `observed.json` jsou pole objektů s poli:
retailer, edition, page, category, name, priceCents, pack (text nebo null),
loyalty (boolean nebo null), validFrom, validTo, condition (text nebo null).
Výstup parseru se do tohoto formátu převádí podle doložené nabídky; neznámou
podmínku nenahrazovat vymyšlenou. Nezapočítávat nesprávně rozpoznané návrhy.

`manifest.json`: pole objektů retailer, edition, page, pageCount,
expectedOffers, reviewed. Musí pokrývat všechny strany každého zvoleného
vydání (i strany s 0 nabídkami). expectedOffers je nezávisle zjištěný počet.

```sh
node --experimental-strip-types scripts/measure-offer-coverage.mts reference.json observed.json manifest.json
```

Zobrazí recall, precision, chybějící řádky a duplicity/nadbytečné řádky
celkově a podle vydání, řetězce a kategorie. Výsledek s neúplným seznamem
stran je odmítnut. Práh 90 % je kontrolován i v jednotlivých skupinách.
Rozšířit pilot minimálně na všechny používané formáty a zdroje, včetně
Albert supermarket/hypermarket, Lidl, Kaufland, Penny, Billa, Globus, Tesco,
Rossmann a Teta; kategoriím s chybějící referencí nelze připsat dosažených 90 %.
Veřejný katalog schválených nabídek je samostatná kontrola.

## Aktuální důkaz

Lokální syntetické regresní testy pokrývají malé cenovky, ochranu již
obsazených cenových pozic, původ evidence, převod souřadnic, duplicitní řádky
a kontrolu úplnosti referenčních stran. Výsledky skutečných letáků ani
rychlost OCR v produkci zatím nebyly změřeny. Toto není potvrzení 90 %.

Aktuální veřejná taxonomie Šetříku (zdroj: setrik-cz, publicRetailTaxonomy.ts):
ovoce a zelenina, pekárna/cukrárna, mléčné/chlazené, maso/ryby, uzeniny/lahůdky,
trvanlivé, nápoje, mražené, hotová jídla, drogerie, kosmetika, dítě,
zvířata, domácnost/zahrada, zdraví/životní styl a lékárna.
Používat existující identifikátory kategorií, ne paralelní taxonomii.
Nářadí, spotřebiče a oblečení jsou podle veřejného filtru mimo hlavní rozsah.
