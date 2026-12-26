/** Promotional labels and PDF footer fragments are not product names. */
export function isNonProductName(value:unknown):boolean{
 const name=String(value??"").replace(/\s+/g," ").trim();
 return /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD]|\\u00[01][0-9a-f]/iu.test(name)
 || /^(?:pouze|jen|akce|akční cena|cena|výhodná cena|obsah masa|pultový prodej|na osobu\/den|clubcard|cena pro všechny|bez aplikace|s aplikac[ií]|v aplikaci|pouze v aplikaci|cena v aplikaci|cena bez aplikace|cena s aplikac[ií])[.!]?$/iu.test(name)
 || /(?:^|\s)(?:cena\s+s\s+xtra|s\s+xtra\s+kartou|bez\s+xtra\s+karty|na\s+osobu\s*\/\s*den|kusů\s*\/\s*os\.?\s*\/\s*den|obsah\s+masa\s+pultový\s+prodej|akce\s+akce)(?:\s|$)/iu.test(name)
 || /(?:^|\s)(?:clubcard|cena\s+pro\s+všechny|s\s+kuponem|s\s+kupónem)(?:\s|:|$)/iu.test(name)
 || /^(?:do\s+)?max\.?\s+\d+\s*(?:kusů|ks)(?:\s|\/|$)/iu.test(name);
}
/** Keep unresolved conditions visible; never infer a public price from a card-only label. */
export function unresolvedPromotionReason(item:any):string|null{
 const source=[item.source_text,item.promo_label,item.promo_condition].filter(x=>typeof x==="string").join(" | ");
 if (/(?:s\s+kup[oó]nem|s\s+aplikac[ií]\s+clubcard|kup[oó]n\s+v\s+aplikaci)/iu.test(source)) return "Zdroj obsahuje kuponovou nebo aplikační cenu vyžadující samostatné zobrazení.";
 if (/(?:^|\W)(?:cena\s+s\s+xtra|s\s+xtra\s+kartou|xtra\s+cena|clubcard|s\s+klubem|s\s+kartou|billa\s+klub)(?:\W|$)/iu.test(source)
     && (item.price_loyalty==null||item.price_without_loyalty==null)) return "Zdroj obsahuje klubovou cenu bez doložené dvojice cen.";
 if (/(?:při\s+koupi|při\s+nákupu)\s+(?:od\s+)?(?:[2-9]|[1-9]\d+)\s*(?:ks|kusů|balení)|(?:^|\s)\d+\s*\+\s*\d+(?:\s|$)|(?:druhý|další)\s+kus\s+zdarma/iu.test(source)) return "Zdroj obsahuje množstevní akci vyžadující samostatné zobrazení.";
 return null;
}
export function isRegionalCatalog(doc:{internal_leaflet_key?:unknown;storage_path?:unknown}|null|undefined):boolean{
 return String(doc?.internal_leaflet_key??"").startsWith("globus:official-catalog:brno:")||String(doc?.storage_path??"").startsWith("globus/official-catalog-brno/");
}
export function publicSalePrice(item:any):number|null{
 const card=item.loyalty_required===true||item.price_loyalty!=null;
 const price=card?item.price_without_loyalty:item.price_sale;
 return price!=null&&Number.isFinite(Number(price))&&Number(price)>0?Number(price):null;
}
export function approvalBlock(item:any,doc:any,today:string):string|null{
 if(isRegionalCatalog(doc))return "Regionální nabídka Globus Brno: zveřejnění vyžaduje pobočkové filtrování na Šetříku.";
 if(!doc)return "Chybí zdrojový dokument.";
 const name=typeof item.product_name==="string"?item.product_name.trim():"";
 if(isNonProductName(name))return "Název je reklamní text nebo podmínka akce.";
 if(name.length<3||!Number.isFinite(Number(item.price_sale))||Number(item.price_sale)<=0)return "Chybí doložený název nebo kladná hlavní cena.";
 const from=item.item_valid_from||item.leaflet_valid_from||doc.valid_from;
 const to=item.item_valid_to||item.leaflet_valid_to||doc.valid_to;
 if(!to||!/^\d{4}-\d{2}-\d{2}$/.test(to)||to<today||from&&(!/^\d{4}-\d{2}-\d{2}$/.test(from)||from>to))return "Nabídka nemá doloženou neukončenou platnost.";
 const promoBlock=unresolvedPromotionReason(item);if(promoBlock)return promoBlock;
 if(publicSalePrice(item)==null)return "Je nutné doložit kladnou cenu bez karty.";
 if(item.price_loyalty!=null&&(!Number.isFinite(Number(item.price_loyalty))||Number(item.price_loyalty)<=0||Number(item.price_loyalty)>publicSalePrice(item)!))return "Klubová cena je neplatná nebo vyšší než cena bez karty.";
 if(item.minimum_quantity!=null&&Number(item.minimum_quantity)>1)return "Množstevní akce vyžaduje samostatný způsob zobrazení ceny.";
 if(/^(?:pouze|vybrané|samoobslužný|pultový|balení|více druhů)(?:\s|$)/i.test(name))return "Název je pouze neúplný popis či podmínka.";
 return null;
}
