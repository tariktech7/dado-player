// Trailer, scene and cast of a film or series, found by its number in the public film database TMDB or by its name.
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
async function imdb(query,variables){
 const answer=await globalThis.fetch('https://api.graphql.imdb.com/',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json','User-Agent':'DadoConnect/1.0','x-imdb-client-name':'dado-player'},
  body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(9000)});
 if(!answer.ok)throw Error('Title facts '+answer.status);
 const {data}=await answer.json();
 if(!data)throw Error('Title facts without data');
 return data;
}
const plain=text=>String(text||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/ı/g,'i').replace(/ß/g,'ss').replace(/&/g,' and ').replace(/['’`.]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
/** "(TR-) Dadanizm - GAIN" and "DE | Film (2024) 4K" without what providers add. */
export const bareTitle=name=>{
 const bare=String(name||'').replace(/^\s*[[(|]?\s*[A-Z]{2,3}\s*(?:[-:]?\s*[\])|]\s*[-:]?|\s[-–:]|:)\s*/,'').replace(/[[(](?:19|20)\d\d[\])]/g,' ').replace(/\b(?:4K|UHD|HDR10\+?|HDR|FHD|HEVC|1080p|2160p)\b/g,' ')
  .replace(/[[(]\s*[\])]/g,' ').replace(/\s+/g,' ').trim();
 return bare.replace(/\s[-–|]\s*(?:(?:19|20)\d\d|[A-Z][A-Z\d+ ]{0,14})$/,'').trim()||bare;
};
const SEARCH=`query S($q:String!,$type:MainSearchTitleType!){mainSearch(first:6,options:{searchTerm:$q,type:TITLE,titleSearchOptions:{type:[$type]}}){edges{node{entity{... on Title{id titleText{text} originalTitleText{text} releaseYear{year}
 akas(first:60){edges{node{text}}} credits(first:25,filter:{categories:["cast"]}){edges{node{name{nameText{text}}}}}}}}}}}`;
/** Providers often give no number. A name alone is not enough: the year or an actor has to fit as well. */
async function namedTitle({name,year,cast,kind}){
 const wanted=plain(bareTitle(name));
 if(!wanted)return '';
 const {mainSearch}=await imdb(SEARCH,{q:bareTitle(name),type:kind==='series'?'TV':'MOVIE'});
 const people=new Set(cast.map(plain));
 const rated=nodes(mainSearch).map(({entity})=>entity).filter(entity=>entity?.id).map(entity=>{
  const names=[entity.titleText?.text,entity.originalTitleText?.text,...nodes(entity.akas).map(({text})=>text)].map(plain);
  const apart=year&&entity.releaseYear?.year?Math.abs(entity.releaseYear.year-year):null;
  const shared=nodes(entity.credits).filter(({name})=>people.has(plain(name?.nameText?.text))).length;
  const same=names.includes(wanted),close=same||names.some(text=>text.length>3&&(wanted.startsWith(text+' ')||text.startsWith(wanted+' ')));
  // Another season may have been the one the provider dated.
  const sure=shared>1||(shared&&close)||(same&&apart!==null&&apart<=1);
  return {id:entity.id,score:sure?shared*3+(same?4:0)+(apart!==null&&apart<=1?2:0):0};
 });
 return rated.sort((a,b)=>b.score-a.score).find(({score})=>score)?.id||'';
}
const VIDEO='name{value} contentType{displayName{value}} runtime{value} thumbnail{url width height} playbackURLs{url displayName{value} videoMimeType}';
const QUERY=`query T($id:ID!){title(id:$id){releaseYear{year} latestTrailer{${VIDEO}} primaryVideos(first:10){edges{node{${VIDEO}}}}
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
export const EMPTY={imdb:'',year:0,trailer:'',backdrop:'',rating:0,cast:[]};
export const titleQuery=params=>({film:/^[1-9]\d{0,8}$/.test(params.get('t')||'')?params.get('t'):'',kind:params.get('k')==='series'?'series':'vod',
 name:(params.get('q')||'').slice(0,160),year:/^(19|20)\d\d$/.test(params.get('y')||'')?Number(params.get('y')):0,cast:params.getAll('c').slice(0,6).map(name=>name.slice(0,60))});
export async function titleFacts({film,kind,name,year,cast}){
 const id=(film&&await imdbTitle(film,kind).catch(error=>{if(!name)throw error;return '';}))||(name&&await namedTitle({name,year,cast,kind}));
 if(!id)return EMPTY;
 const data=await imdb(QUERY,{id});
 const rate=({name})=>(GOOD.test(name?.value)?1:0)-(POOR.test(name?.value)?2:0);
 const title=data.title||{};
 const trailer=[title.latestTrailer,...nodes(title.primaryVideos)]
  .filter(video=>video?.contentType?.displayName?.value==='Trailer'&&!NOT.test(video.name?.value)&&video.runtime?.value>=45&&video.runtime.value<=360&&playable(video))
  .sort((a,b)=>rate(b)-rate(a)).map(playable)[0]||'';
 const scene=nodes(title.images).find(({type,width,height})=>type==='still_frame'&&width>=1280&&width/height>1.6&&width/height<2.5);
 const still=[title.latestTrailer,...nodes(title.primaryVideos)].map(video=>video?.thumbnail).find(image=>image?.width>=1280&&image.width/image.height>1.6);
 return {imdb:id,year:title.releaseYear?.year||0,trailer,backdrop:picture(scene?.url,1280)||picture(still?.url,1280),rating:title.ratingsSummary?.aggregateRating||0,
  cast:nodes(title.credits).filter(({name})=>name?.nameText?.text).map(({name,characters})=>({name:name.nameText.text,role:characters?.[0]?.name||'',photo:picture(name.primaryImage?.url,342)}))};
}
const LISTS={top:['TOP_RATED_MOVIES','TOP_RATED_TV_SHOWS'],popular:['MOST_POPULAR_MOVIES','MOST_POPULAR_TV_SHOWS']},SPOKEN=['de-DE','en-US','tr-TR','fr-FR','it-IT'];
/** IMDb's best rated and currently most watched titles, each with its name in every language of the app. One request a day per list and language. */
export async function charts(kind){
 const list=async(chart,language)=>{
  // Cloudflare keeps answers by address, so the language has to be part of it.
  const query=`query ${language.slice(0,2)}{chartTitles(first:250,chart:{chartType:${chart}}){edges{node{id titleText{text} originalTitleText{text} releaseYear{year}}}}}`;
  const answer=await globalThis.fetch('https://api.graphql.imdb.com/?query='+encodeURIComponent(query),{headers:{'Content-Type':'application/json',Accept:'application/json','User-Agent':'DadoConnect/1.0','x-imdb-client-name':'dado-player',
   'x-imdb-user-language':language,'x-imdb-user-country':language.slice(3)},signal:AbortSignal.timeout(9000),cf:{cacheEverything:true,cacheTtlByStatus:{'200-299':DAY,'300-599':0}}});
  const found=answer.ok&&nodes((await answer.json()).data?.chartTitles);
  if(!found?.length)throw Error('Title list '+answer.status);
  return found;
 };
 const merged=async names=>{
  const titles=new Map(),chart=names[kind==='series'?1:0];
  for(const found of await Promise.all(SPOKEN.map(language=>list(chart,language))))for(const {id,titleText,originalTitleText,releaseYear} of found){
   if(!titles.has(id))titles.set(id,{year:releaseYear?.year||0,names:new Set()});
   for(const text of [titleText?.text,originalTitleText?.text])if(text)titles.get(id).names.add(text);
  }
  return [...titles.values()].map(({year,names})=>({year,names:[...names]}));
 };
 const [top,popular]=await Promise.all([merged(LISTS.top),merged(LISTS.popular)]);
 return {top,popular};
}
const EPISODES=`query E($id:ID!,$season:[String!]!,$after:ID){title(id:$id){episodes{episodes(first:100,after:$after,filter:{includeSeasons:$season}){pageInfo{hasNextPage endCursor}
 edges{node{series{displayableEpisodeNumber{episodeNumber{text}}} primaryImage{url width height}}}}}}}`;
export const seasonQuery=params=>({id:/^tt\d{5,12}$/.test(params.get('i')||'')?params.get('i'):'',season:/^\d{1,4}$/.test(params.get('s')||'')?String(Number(params.get('s'))):''});
/** Episode number to scene. Posters are no preview. */
export async function seasonPictures({id,season}){
 const pictures={};
 for(let after=null,page=0;id&&season&&page<4;page++){
  const list=(await imdb(EPISODES,{id,season:[season],after})).title?.episodes?.episodes;
  for(const {series,primaryImage:image} of nodes(list)){
   const number=Number(series?.displayableEpisodeNumber?.episodeNumber?.text),url=image?.width>image?.height*1.2&&picture(image.url,480);
   if(number&&url)pictures[number]=url;
  }
  if(!list?.pageInfo?.hasNextPage)break;
  after=list.pageInfo.endCursor;
 }
 return pictures;
}
