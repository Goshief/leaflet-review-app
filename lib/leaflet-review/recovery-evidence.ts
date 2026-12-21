type Box={x:number;y:number;width:number;height:number};
type Row={candidate_key?:string;field_evidence?:unknown;source_bbox?:unknown;price_sale?:number|null;price_loyalty?:number|null};
function box(row:Row):Box|null{
 const evidence=row.field_evidence as {price_sale?:{bbox?:unknown}}|null;
 const b=evidence?.price_sale?.bbox as Box|null;
 if(!b||![b.x,b.y,b.width,b.height].every(Number.isFinite)||b.width<=0||b.height<=0)return null;
 return b;
}
export function canAppendEvidence(candidate:Row,existing:Row[],allowOccupied:boolean):boolean{
 if(existing.some(row=>row.candidate_key===candidate.candidate_key))return false;
 if(!existing.length)return true;
 if(!allowOccupied)return false;
 const a=box(candidate);
 if(!a)return false;
 // Require an explicit price box for every existing row. Block near/overlapping anchors
 // even if prices differ: that situation needs a human, not a second candidate.
 return existing.every(row=>{
  const b=box(row);if(!b)return false;
  const pad=8;
  return a.x+a.width+pad<b.x||b.x+b.width+pad<a.x||
    a.y+a.height+pad<b.y||b.y+b.height+pad<a.y;
 });
}
export function pageNeedsEvidence(retailer:string,text:string,candidateCount:number):boolean{
 if(retailer==="lidl"||candidateCount>0)return false;
 return !text.trim()||/\d{1,4}[,.]\d{2}/.test(text);
}
