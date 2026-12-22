export function isRegionalCatalog(doc:{internal_leaflet_key?:unknown;storage_path?:unknown}|null|undefined):boolean{
 return String(doc?.internal_leaflet_key??"").startsWith("globus:official-catalog:brno:")||String(doc?.storage_path??"").startsWith("globus/official-catalog-brno/");
}
export function approvalBlock(item:any,doc:any,today:string):string|null{
 if(isRegionalCatalog(doc))return "Regionální nabídka Globus Brno: zveřejnění vyžaduje pobočkové filtrování na Šetříku.";
 if(!doc)return "Chybí zdrojový dokument.";
 const name=typeof item.product_name==="string"?item.product_name.trim():"";
 if(name.length<3||!Number.isFinite(Number(item.price_sale))||Number(item.price_sale)<=0)return "Chybí doložený název nebo kladná hlavní cena.";
 const from=item.item_valid_from||item.leaflet_valid_from||doc.valid_from;
 const to=item.item_valid_to||item.leaflet_valid_to||doc.valid_to;
 if(!to||!/^\d{4}-\d{2}-\d{2}$/.test(to)||to<today||from&&(!/^\d{4}-\d{2}-\d{2}$/.test(from)||from>to))return "Nabídka nemá doloženou neukončenou platnost.";
 if(item.loyalty_required===true&&item.price_without_loyalty==null)return "Je nutné odlišit cenu bez karty od klubové ceny.";
 return null;
}
