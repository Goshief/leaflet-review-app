// Public official Globus listing: branch 4001 (Brno). No photographs, no PDF cuts.
export const GLOBUS_BRNO_SOURCE="https://www.globus.cz/brno/hypermarket/akcni-nabidka";
export const GLOBUS_BRNO_SCOPE="globus:official-catalog:brno:";
type Obj=Record<string,unknown>;
export type GlobusOffer={
 id:string;name:string;ean:string[];branch:number;from:string;to:string;price:number;standard:number|null;
 loyalty:number|null;loyaltyFrom:string|null;loyaltyTo:string|null;clubUnresolved:boolean;
 unitPrice:number|null;unitBasis:string|null;quantity:number|null;unit:string|null;pack:string|null;
};
function obj(x:unknown):Obj|null{return x&&typeof x==="object"&&!Array.isArray(x)?x as Obj:null}
function num(x:unknown):number|null{return typeof x==="number"&&Number.isFinite(x)&&x>0?x:null}
function str(x:unknown):string|null{return typeof x==="string"&&x.trim()?x.trim():null}
function day(x:unknown):string|null{const s=str(x);return s&&/^\d{4}-\d{2}-\d{2}T/.test(s)?s.slice(0,10):null}
export function parseGlobusBrno(html:string,today:string):{offers:GlobusOffer[];seen:number;unavailable:number;unsupported:number;total:number|null}{
 const found=new Map<string,GlobusOffer>();let seen=0,unavailable=0,unsupported=0;
 const totalMatch=html.match(/Viděli jste\s*\d+\s*z\s*([\d\s]+)\s*produktů/);
 const total=totalMatch?Number(totalMatch[1].replace(/\s/g,"")):null;
 for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
  let values:unknown;try{values=JSON.parse(m[1]!)}catch{continue}
  if(!Array.isArray(values))continue;const a:unknown[]=values;
  const ref=(x:unknown)=>typeof x==="number"&&Number.isInteger(x)&&x>=0&&x<a.length?a[x]:null;
  const field=(node:Obj,k:string)=>ref(node[k]);
  for(const raw of a){
   const p=obj(raw);if(!p||!("calculatedPrice"in p)||!("productInHouse"in p)||!("vanr"in p)||!("name"in p))continue;
   seen++;
   const h=obj(field(p,"productInHouse"));const id=str(field(p,"vanr"));const name=str(field(p,"name"));
   if(!h||!id||!/^\d{8,20}$/.test(id)||!name||field(h,"houseNumber")!==4001||field(h,"priceType")!=="VKA0"){unsupported++;continue}
   if(field(h,"isActive")!==true||field(h,"availability")!=="A"||field(h,"stockAmount")===0){unavailable++;continue}
   const price=num(field(h,"actualPrice")),from=day(field(h,"priceValidFrom")),to=day(field(h,"priceValidTo"));
   if(!price||!from||!to||from>today||to<today||from>to){unsupported++;continue}
   const calc=obj(field(p,"calculatedPrice"));
   if(!calc){unsupported++;continue}
   const regular=num(field(h,"originalPrice"));
   const club=obj(field(h,"bonusProgramPrice"));
   const clubFrom=club?day(field(club,"priceValidFrom")):null,clubTo=club?day(field(club,"priceValidTo")):null,clubPrice=club?num(field(club,"actualPrice")):null;
   const loyalty=clubPrice!=null&&clubPrice<price&&clubFrom&&clubTo&&clubFrom<=today&&clubTo>=today?clubPrice:null;
   const discounts=field(h,"customerClubDiscounts");
   const quantity=num(field(p,"unitAmount")),rawUnit=str(field(p,"unitId"));
   const unit=rawUnit&&["g","kg","ml","l","ks"].includes(rawUnit)?rawUnit:null;
   const basis=str(field(h,"baseComparisonSaleUnitSizeText"));
   const unitBasis=basis&&/^1\s*(kg|l|ks|m)$/i.test(basis)?basis.trim():null;
   const eans=field(p,"ean");
   const ean=Array.isArray(eans)?eans.map(ref).filter((x):x is string=>typeof x==="string"&&/^\d{8,14}$/.test(x)):[];
   found.set(id,{id,name,ean,branch:4001,from,to,price,standard:regular!=null&&regular>price?regular:null,loyalty,loyaltyFrom:loyalty!=null?clubFrom:null,loyaltyTo:loyalty!=null?clubTo:null,clubUnresolved:Array.isArray(discounts)&&discounts.length>0,unitPrice:unitBasis?num(field(h,"baseComparisonPrice")):null,unitBasis,quantity:unit?quantity:null,unit,pack:str(field(p,"sellUnitSizeText"))});
  }
 }
 return {offers:[...found.values()],seen,unavailable,unsupported,total:Number.isFinite(total)&&total!>0?total:null};
}
