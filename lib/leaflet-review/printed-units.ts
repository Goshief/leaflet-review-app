// Retailer-specific printed unit-price syntax: preserve actual quantity basis.
// Deliberately reject unclear OCR, price ranges, multiple amounts and conditions.
const basis="(1\\s*kg|100\\s*g|1\\s*l|100\\s*ml|1\\s*m|1\\s*ks)";
const amount="(\\d{1,5}(?:[,.]\\d{1,2})?)";
const prefix=new RegExp("^\\(?\\s*"+basis+"\\s*=\\s*"+amount+"\\s*(?:Kč)?\\s*\\)?$","i");
const reverse=new RegExp("^\\(?\\s*"+amount+"\\s*(?:Kč)?\\s*=\\s*"+basis+"\\s*\\)?$","i");
const kaufland=new RegExp("^\\(\\s*=\\s*"+basis+"\\s+"+amount+"\\s*(?:Kč)?\\s*\\)$","i");
export function cleanPrintedLine(s:string){return s.replace(/^\s*[•·▪]\s*/,"").trim();}
export function parsePrintedUnit(s:string,retailer?:string){
 const raw=cleanPrintedLine(s);let m=raw.match(prefix);
 if(m)return {unit:m[1]!,value:Number(m[2]!.replace(",",".")),raw};
 m=raw.match(reverse);if(m)return {unit:m[2]!,value:Number(m[1]!.replace(",",".")),raw};
 if(retailer==="penny"){m=raw.match(new RegExp("^"+basis+"\\s+"+amount+"\\s*Kč$","i"));if(m)return {unit:m[1]!,value:Number(m[2]!.replace(",",".")),raw};}
 if(retailer==="rossmann"){m=raw.match(new RegExp("^"+amount+"\\s*Kč\\s*/\\s*"+basis+"$","i"));if(m)return {unit:m[2]!,value:Number(m[1]!.replace(",",".")),raw};}
 if(retailer==="kaufland"){m=raw.match(kaufland);if(m)return {unit:m[1]!,value:Number(m[2]!.replace(",",".")),raw};}
 return null;
}
export function normalizePrintedPack(s:string){return cleanPrintedLine(s).replace(/\s+balení[.,]?$/i,"").trim();}
