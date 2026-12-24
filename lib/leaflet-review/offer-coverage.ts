/**
 * Independent reference labels, not candidate_count or parser confidence.
 * Each row represents one in-scope advertised offer/variant on one page.
 * The reference must be manually counted from every selected page.
 */
export type CoverageOffer = {
  retailer: string;
  edition: string;
  page: number;
  category: string;
  name: string;
  priceCents: number;
  // Include printed terms, size and validity where present. Null means absent.
  pack: string | null;
  loyalty: boolean | null;
  validFrom: string;
  validTo: string;
  condition: string | null;
};

function normalized(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("cs-CZ")
    .replace(/\s+/g," ").trim();
}

function key(row: CoverageOffer): string {
  if (!row.retailer || !row.edition || !row.category || !row.name.trim() ||
      !Number.isInteger(row.page) || row.page <= 0 ||
      !Number.isInteger(row.priceCents) || row.priceCents <= 0 ||
      !row.validFrom || !row.validTo) throw new Error("Incomplete reference or observed offer");
  return JSON.stringify([row.retailer,row.edition,row.page,row.category,normalized(row.name),
    row.priceCents,row.pack===null?null:normalized(row.pack),row.loyalty,row.validFrom,row.validTo,
    row.condition===null?null:normalized(row.condition)]);
}

function group(reference: CoverageOffer[], observed: CoverageOffer[]) {
  const remain=new Map<string,number>();
  for (const row of observed) {
    const k=key(row); remain.set(k,(remain.get(k)??0)+1);
  }
  const missed: CoverageOffer[]=[];
  let matched=0;
  for (const row of reference) {
    const k=key(row), count=remain.get(k)??0;
    if(count===0) missed.push(row);
    else { matched++; remain.set(k,count-1); }
  }
  return {
    expected:reference.length, observed:observed.length, matched,
    recall:reference.length===0?null:matched/reference.length,
    precision:observed.length===0?null:matched/observed.length,
    missing:missed, extra:observed.length-matched,
    passes90:reference.length>0&&matched/reference.length>=0.9,
  };
}

export type CoverageManifestPage = {
  retailer: string; edition: string; page: number;
  pageCount: number; expectedOffers: number; reviewed: boolean;
};

function pageKey(row: Pick<CoverageOffer,"retailer"|"edition"|"page">) {
  return JSON.stringify([row.retailer,row.edition,row.page]);
}
function editionKey(row: Pick<CoverageOffer,"retailer"|"edition">) {
  return JSON.stringify([row.retailer,row.edition]);
}

/** A labeled subset cannot pass as a complete leaflet. Include zero-offer pages. */
export function validateCoverageManifest(
  pages: CoverageManifestPage[], reference: CoverageOffer[], observed: CoverageOffer[],
) {
  if(!Array.isArray(pages)||!pages.length) throw new Error("Missing page manifest");
  const declared=new Map<string,CoverageManifestPage>();
  const editions=new Map<string,CoverageManifestPage[]>();
  for (const page of pages) {
    if(!page.retailer||!page.edition||!page.reviewed||
      !Number.isInteger(page.page)||!Number.isInteger(page.pageCount)||page.page<1||
      page.page>page.pageCount||!Number.isInteger(page.expectedOffers)||page.expectedOffers<0||
      declared.has(pageKey(page))) throw new Error("Invalid or unreviewed manifest page");
    declared.set(pageKey(page),page);
    const k=editionKey(page), list=editions.get(k)??[];
    list.push(page); editions.set(k,list);
  }
  for(const rows of editions.values()){
    if(rows.length!==rows[0]!.pageCount || rows.some(r=>r.pageCount!==rows.length))
      throw new Error("Incomplete edition page manifest");
  }
  const actualCount=new Map<string,number>();
  for(const row of reference){
    const k=pageKey(row);
    if(!declared.has(k)) throw new Error("Reference outside manifest");
    actualCount.set(k,(actualCount.get(k)??0)+1);
  }
  for(const [k,page] of declared) if((actualCount.get(k)??0)!==page.expectedOffers)
    throw new Error("Reference count differs from manual page count");
  for(const row of observed) if(!declared.has(pageKey(row))) throw new Error("Observed offer outside manifest");
}

export function measureOfferCoverage(reference: CoverageOffer[], observed: CoverageOffer[]) {
  const split=(field:"retailer"|"category") => Object.fromEntries(
    [...new Set([...reference,...observed].map(row=>row[field]))].sort().map(value=>[
      value,group(reference.filter(row=>row[field]===value),observed.filter(row=>row[field]===value)),
    ]),
  );
  const byEdition=Object.fromEntries(
    [...new Set([...reference,...observed].map(editionKey))].sort().map(value=>[
      value,group(reference.filter(row=>editionKey(row)===value),observed.filter(row=>editionKey(row)===value)),
    ]),
  );
  return {overall:group(reference,observed), byRetailer:split("retailer"),byCategory:split("category"),byEdition};
}
