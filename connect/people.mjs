// Portraits for cast names. Providers mostly send names only. Wikidata knows who works in films,
// Wikimedia Commons holds free pictures. Only the names are passed on, never a viewer or a film.
const LANGUAGES=['en','mul','de','tr','fr','es','it','pl','ru'],MONTH=30*86400;
const AGENT={'User-Agent':'DadoConnect/1.0 (https://dado-connect.dado-licensing.workers.dev)',Accept:'application/json'};
const plain=html=>String(html||'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&(quot|#0?39|lt|gt|nbsp);/g,' ').replace(/\s+/g,' ').trim();
async function load(url){
 const answer=await globalThis.fetch(url,{headers:AGENT,signal:AbortSignal.timeout(9000),cf:{cacheEverything:true,cacheTtlByStatus:{'200-299':MONTH,'300-599':0}}});
 if(!answer.ok)throw Error('Picture source '+answer.status);
 return answer.json();
}
export const castNames=params=>[...new Set(params.getAll('n').map(name=>name.replace(/["\\\x00-\x1f]/g,' ').trim()).filter(name=>name.length>2&&name.length<=60))].slice(0,20).sort();
export async function people(names){
 const values=names.flatMap(name=>LANGUAGES.map(language=>`"${name}"@${language}`)).join(' ');
 // P4985 is the person's entry in a film database, P18 the picture. Namesakes: the better known one.
 const query=`SELECT ?n ?i ?c WHERE { VALUES ?n { ${values} } ?p rdfs:label ?n; wdt:P4985 ?t; wdt:P18 ?i; wikibase:sitelinks ?c. }`;
 const best=new Map();
 for(const {n,i,c} of (await load('https://query.wikidata.org/sparql?format=json&query='+encodeURIComponent(query))).results.bindings){
  const old=best.get(n.value),count=Number(c.value),file=decodeURIComponent(i.value.split('/').pop()).replace(/_/g,' ');
  if(!old||count>old.count)best.set(n.value,{count,file});
 }
 if(!best.size)return {};
 const files=[...new Set([...best.values()].map(({file})=>'File:'+file))].sort();
 const {query:result}=await load('https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&prop=imageinfo&iiprop=url|extmetadata&iiextmetadatafilter=Artist|LicenseShortName&iiurlwidth=330&titles='+encodeURIComponent(files.join('|')));
 const pictures=new Map(result.pages.map(page=>[page.title,page.imageinfo?.[0]]));
 const answer={};
 for(const [name,{file}] of best){
  const picture=pictures.get('File:'+file),meta=picture?.extmetadata;
  if(!picture?.thumburl||!meta?.LicenseShortName)continue;
  answer[name]={photo:picture.thumburl,credit:[plain(meta.Artist?.value).slice(0,60),plain(meta.LicenseShortName.value)].filter(Boolean).join(', ')};
 }
 return answer;
}
