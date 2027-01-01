// Trailer, scene and cast of a film or series, found by its number in the public film database TMDB.
const DAY=86400,GOOD=/official|theatrical|final|main/i,POOR=/tickets|red band|tv spot|\d$/i,NOT=/teaser|clip|featurette|interview/i;
/** TMDB number to IMDb number. Both are public facts in Wikidata. */
async function imdbTitle(film,kind){
 const query=`SELECT ?i WHERE { ?f wdt:${kind==='series'?'P4983':'P4947'} "${film}"; wdt:P345 ?i. } LIMIT 1`;
 const answer=await globalThis.fetch('https://query.wikidata.org/sparql?format=json&query='+encodeURIComponent(query),{headers:{'User-Agent':'DadoConnect/1.0 (https://dado-connect.dado-licensing.workers.dev)',Accept:'application/json'},
  signal:AbortSignal.timeout(9000),cf:{cacheEverything:true,cacheTtlByStatus:{'200-299':7*DAY,'300-599':0}}});
 if(!answer.ok)throw Error('Title source '+answer.status);
 const id=(await answer.json()).results.bindings[0]?.i.value;
 return /^tt\d{5,12}$/.test(id||'')?id:'';
}
const VIDEO='name{value} contentType{displayName{value}} runtime{value} playbackURLs{url displayName{value} videoMimeType}';
const QUERY=`query T($id:ID!){title(id:$id){latestTrailer{${VIDEO}} primaryVideos(first:10){edges{node{${VIDEO}}}}
 ratingsSummary{aggregateRating} images(first:30){edges{node{url width height type}}}
 credits(first:20,filter:{categories:["cast"]}){edges{node{name{nameText{text} primaryImage{url}} ... on Cast{characters{name}}}}}}}`;
const nodes=list=>(list?.edges||[]).map(({node})=>node).filter(Boolean);
/** The originals are huge, some with a cut (CR). The service scales them by their address. */
const picture=(url,width)=>/^https:\/\/m\.media-amazon\.com\/images\/M\/[\w@.-]+\._V1_(CR[\d,]+_)?\.(jpg|png)$/.test(url||'')?url.replace(/\.(jpg|png)$/,`UX${width}_.$1`):'';
/** The address is signed and lasts for a day. */
function playable(video){
 const files=(video.playbackURLs||[]).filter(({url,videoMimeType})=>videoMimeType==='MP4'&&/^https:\/\/[\w.-]+\.media-imdb\.com\//.test(url)).map(({url,displayName})=>({url,height:parseInt(displayName?.value)||360})).filter(({height})=>height<=1080);
 return files.sort((a,b)=>b.height-a.height)[0]?.url||'';
}
export const EMPTY={trailer:'',backdrop:'',rating:0,cast:[]};
export const titleQuery=params=>({film:/^[1-9]\d{0,8}$/.test(params.get('t')||'')?params.get('t'):'',kind:params.get('k')==='series'?'series':'vod'});
export async function titleFacts({film,kind}){
 const id=film&&await imdbTitle(film,kind);
 if(!id)return EMPTY;
 const answer=await globalThis.fetch('https://api.graphql.imdb.com/',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json','User-Agent':'DadoConnect/1.0','x-imdb-client-name':'dado-player'},
  body:JSON.stringify({query:QUERY,variables:{id}}),signal:AbortSignal.timeout(9000)});
 if(!answer.ok)throw Error('Title facts '+answer.status);
 const {data}=await answer.json();
 if(!data)throw Error('Title facts without data');
 const rate=({name})=>(GOOD.test(name?.value)?1:0)-(POOR.test(name?.value)?2:0);
 const title=data.title||{};
 const trailer=[title.latestTrailer,...nodes(title.primaryVideos)]
  .filter(video=>video?.contentType?.displayName?.value==='Trailer'&&!NOT.test(video.name?.value)&&video.runtime?.value>=45&&video.runtime.value<=360&&playable(video))
  .sort((a,b)=>rate(b)-rate(a)).map(playable)[0]||'';
 const scene=nodes(title.images).find(({type,width,height})=>type==='still_frame'&&width>=1280&&width/height>1.6&&width/height<2.5);
 return {trailer,backdrop:picture(scene?.url,1280),rating:title.ratingsSummary?.aggregateRating||0,
  cast:nodes(title.credits).filter(({name})=>name?.nameText?.text).map(({name,characters})=>({name:name.nameText.text,role:characters?.[0]?.name||'',photo:picture(name.primaryImage?.url,342)}))};
}
