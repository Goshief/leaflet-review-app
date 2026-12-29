/** Resolve the official Penny viewer's date-named PDF (including seasonal issue suffixes). */
export function pennyPdfSource(raw: string): string {
  const url = new URL(raw);
  if (url.origin !== "https://files.rewe.co.at" || url.username || url.password)
    throw new Error("Unsupported edition");
  const match = /^\/PennyIntLeaflet\/CZ\/(\d{2}_\d{2}_20\d{2})_[a-z0-9]+(?:[_-][a-z0-9]+)*\/?$/i.exec(url.pathname);
  if (!match) throw new Error("Unsupported edition");
  return url.origin + url.pathname.replace(/\/$/, "") + "/files/assets/common/downloads/" + match[1] + ".pdf";
}

/** The viewer's official title is also its download filename. This handles
 * publisher filename typos without changing issue identity or trying guesses. */
export function pennyPdfSourceFromTitle(raw:string,html:string):string {
  const standard=pennyPdfSource(raw);
  const title=/<title[^>]*>\s*(\d{2}_\d{2}_20\d{2})\s*<\/title>/i.exec(html)?.[1];
  const current=/\/(\d{2}_\d{2}_20\d{2})\.pdf$/.exec(standard)?.[1];
  if(!title||!current||title.slice(0,6)!==current.slice(0,6)||Math.abs(Number(title.slice(6))-Number(current.slice(6)))>1)throw new Error("Unsupported edition");
  return standard.replace(/\d{2}_\d{2}_20\d{2}\.pdf$/,title+".pdf");
}

/** A resolved PDF must belong to exactly the same official viewer issue. */
export function pennyDirectPdfSource(raw:string):string|null{
  try {
    const u=new URL(raw);
    if(u.origin!=="https://files.rewe.co.at"||u.username||u.password||u.search||u.hash)return null;
    const match=/^(\/PennyIntLeaflet\/CZ\/\d{2}_\d{2}_20\d{2}_[a-z0-9]+(?:[_-][a-z0-9]+)*)\/files\/assets\/common\/downloads\/(\d{2}_\d{2}_20\d{2})\.pdf$/i.exec(u.pathname);
    if(!match)return null;
    const viewer=u.origin+match[1]+"/";
    return pennyPdfSourceFromTitle(viewer,"<title>"+match[2]+"</title>")===u.href?u.href:null;
  }catch{return null;}
}
export function pennyPdfBelongsToViewer(viewer:string,pdf:string):boolean{
  try{
    return !!pennyDirectPdfSource(pdf)&&pennyPdfSource(viewer).replace(/\d{2}_\d{2}_20\d{2}\.pdf$/,"")===pdf.replace(/\d{2}_\d{2}_20\d{2}\.pdf$/,"");
  }catch{return false;}
}
