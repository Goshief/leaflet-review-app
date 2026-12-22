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
 if(name.length<3||!Number.isFinite(Number(item.price_sale))||Number(item.price_sale)<=0)return "Chybí doložený název nebo kladná hlavní cena.";
 const from=item.item_valid_from||item.leaflet_valid_from||doc.valid_from;
 const to=item.item_valid_to||item.leaflet_valid_to||doc.valid_to;
 if(!to||!/^\d{4}-\d{2}-\d{2}$/.test(to)||to<today||from&&(!/^\d{4}-\d{2}-\d{2}$/.test(from)||from>to))return "Nabídka nemá doloženou neukončenou platnost.";
 if(publicSalePrice(item)==null)return "Je nutné doložit kladnou cenu bez karty.";
 if(item.price_loyalty!=null&&(!Number.isFinite(Number(item.price_loyalty))||Number(item.price_loyalty)<=0||Number(item.price_loyalty)>publicSalePrice(item)!))return "Klubová cena je neplatná nebo vyšší než cena bez karty.";
 if(item.minimum_quantity!=null&&Number(item.minimum_quantity)>1)return "Množstevní akce vyžaduje samostatný způsob zobrazení ceny.";
 if(/^(?:pouze|vybrané|samoobslužný|pultový|balení|více druhů)(?:\s|$)/i.test(name))return "Název je pouze neúplný popis či podmínka.";
 return null;
}
