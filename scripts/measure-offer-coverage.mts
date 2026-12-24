import { readFileSync } from "node:fs";
import { measureOfferCoverage, validateCoverageManifest, type CoverageOffer, type CoverageManifestPage } from "../lib/leaflet-review/offer-coverage.ts";
const [truthFile,observedFile,manifestFile]=process.argv.slice(2);
if(!truthFile||!observedFile||!manifestFile) throw new Error("Usage: node --experimental-strip-types scripts/measure-offer-coverage.mts reference.json observed.json manifest.json");
const read=(path:string):CoverageOffer[]=>JSON.parse(readFileSync(path,"utf8"));
const reference=read(truthFile), observed=read(observedFile);
validateCoverageManifest(JSON.parse(readFileSync(manifestFile,"utf8")) as CoverageManifestPage[],reference,observed);
const result=measureOfferCoverage(reference,observed);
console.log(JSON.stringify(result,null,2));
if(!result.overall.passes90 || Object.values(result.byRetailer).some(row=>!row.passes90)
  || Object.values(result.byCategory).some(row=>!row.passes90) || Object.values(result.byEdition).some(row=>!row.passes90)) process.exitCode=1;
