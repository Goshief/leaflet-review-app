if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="diagnostic/globus-official-data-20261221")process.exit(0);
const url="https://www.globus.cz/brno/hypermarket/akcni-nabidka";
for(const page of [1,2]){
 try{
 const source=page===1?url:url+"?page=2";
 const r=await fetch(source,{redirect:"error",signal:AbortSignal.timeout(25000),headers:{"user-agent":"SetrikLeafletCatalog/2.0",accept:"text/html"}});
 if(!r.ok)throw new Error("HTTP "+r.status);
 const html=await r.text();
 for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
 let a;try{a=JSON.parse(m[1]);}catch{continue}
 if(!Array.isArray(a))continue;
 const products=a.filter(n=>n&&typeof n==="object"&&!Array.isArray(n)&&"calculatedPrice"in n&&"name"in n);
 if(!products.length)continue;
 const deref=x=>Number.isInteger(x)&&x>=0?a[x]:null;
 const dec=(ref,depth=0,visited=new Set())=>{const x=deref(ref);if(depth>4||!x||typeof x!=="object")return x;if(visited.has(ref))return "[cycle]";const next=new Set([...visited,ref]);if(Array.isArray(x))return x.slice(0,8).map(v=>dec(v,depth+1,next));return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,dec(v,depth+1,next)]))};
 console.log("GLOBUS_PAGE "+JSON.stringify({page,products:products.length,ids:products.map(p=>deref(p.vanr)),first:products.slice(0,3).map(p=>deref(p.name)),visibleCount:html.match(/Viděli jste.{0,220}/)?.[0]?.replace(/<[^>]+>/g," ").slice(0,140)}));
 for(const [i,p] of products.slice(0,4).entries()){
 const house=dec(p.productInHouse);const calc=dec(p.calculatedPrice);
 console.log("GLOBUS_PRODUCT "+JSON.stringify({page,i,name:deref(p.name),id:deref(p.vanr),ean:dec(p.ean),brand:dec(p.brand),unit:deref(p.unitId),size:deref(p.unitAmount),sell:deref(p.sellUnitSizeText),houseKeys:house&&typeof house==="object"?Object.keys(house):null,house:Array.isArray(house)?house.slice(0,1):house,calc}).slice(0,1600));
 }
 }
 }catch(e){console.log("GLOBUS_PAGE "+JSON.stringify({page,error:String(e.message??e)}))}
}
