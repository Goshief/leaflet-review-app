// Read-only temporary preview probe. Official public Globus data, no images or DB.
if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="diagnostic/globus-official-data-20261221")process.exit(0);
for(const source of ["https://www.globus.cz/brno/letaky/aktualni","https://www.globus.cz/brno/hypermarket/akcni-nabidka"]){
 try{
 const res=await fetch(source,{redirect:"error",signal:AbortSignal.timeout(25000),headers:{"user-agent":"SetrikLeafletCatalog/2.0",accept:"text/html"}});
 if(!res.ok)throw new Error("HTTP "+res.status);
 const html=await res.text();
 const report={source,bytes:html.length,headings:[...html.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)].slice(0,5).map(x=>x[1].replace(/<[^>]+>/g,"").trim().slice(0,100)),groups:[],keys:[]};
 for(const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
  let values;try{values=JSON.parse(match[1]);}catch{continue;}
  if(!Array.isArray(values))continue;
  const groups=new Map();
  for(const node of values){
   if(!node||typeof node!=="object"||Array.isArray(node))continue;
   const keys=Object.keys(node);
   if(!keys.some(k=>/price|offerType|product|validFrom|validTo|promotion/i.test(k)))continue;
   const key=keys.join(",");
   const prev=groups.get(key)??{count:0,sample:{}};
   prev.count++;
   if(prev.count===1)for(const k of keys.filter(k=>/price|name|title|valid|offerType|productId|pageNo|pageNumber|shop|ean|id$/i.test(k)).slice(0,22)){
    const value=typeof node[k]==="number"?values[node[k]]:node[k];
    if(["string","number","boolean"].includes(typeof value)||value===null)prev.sample[k]=typeof value==="string"?value.slice(0,120):value;
    else if(value&&typeof value==="object")prev.sample[k]=Object.keys(value).slice(0,15);
   }
   groups.set(key,prev);
  }
  report.groups.push(...[...groups.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,15).map(([keys,v])=>({keys,count:v.count,sample:v.sample})));
 }
 console.log("GLOBUS_PUBLIC "+JSON.stringify(report));
 }catch(e){console.log("GLOBUS_PUBLIC "+JSON.stringify({source,error:String(e.message??e),cause:e.cause?.code??null}));}
}
