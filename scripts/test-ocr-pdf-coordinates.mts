import assert from "node:assert/strict";
import {ocrPdfWords} from "../lib/leaflet-review/ocr-pdf-coordinates.ts";
const words=[{text:"12,90",x:20,y:60,w:30,h:20}];
assert.deepEqual(ocrPdfWords(words,{convertToPdfPoint:(x,y)=>[x/2,100-y/2]}),[{text:"12,90",x:10,y:60,w:15,h:10}]);
assert.deepEqual(ocrPdfWords(words,{convertToPdfPoint:()=>[NaN,0]}),[]);
console.log("OCR PDF coordinate conversion passed");