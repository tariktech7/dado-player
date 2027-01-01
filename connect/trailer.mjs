// The TV apps run without a web address, and YouTube refuses to play inside such pages.
// This page gives its official player one. It reads the video ID and nothing else.
export const trailerPage=`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Trailer · Dado Player</title><link rel="stylesheet" href="/trailer.css"></head><body><script src="/trailer.js"></script></body></html>`;
export const trailerCss='html,body,iframe{margin:0;width:100%;height:100%;border:0;background:#000;display:block;overflow:hidden}';
export const trailerScript=`(function(){
var id=(/[?&]v=([\\w-]{11})(?:&|$)/.exec(location.search)||[])[1];
// The Android apps open this page on its own and read the state from its title.
function tell(state){state='dado-trailer:'+state;if(parent!==window)parent.postMessage(state,'*');else document.title=state;}
if(!id){tell('error');return;}
var origin='https://www.youtube-nocookie.com',frame=document.createElement('iframe'),state=-1,heard=false,played=false;
frame.title='Trailer';frame.allow='autoplay; encrypted-media';
frame.src=origin+'/embed/'+id+'?autoplay=1&enablejsapi=1&rel=0&playsinline=1&origin='+encodeURIComponent(location.origin);
function send(data){data.id=1;data.channel='widget';frame.contentWindow.postMessage(JSON.stringify(data),origin);}
var greet=setInterval(function(){if(heard)clearInterval(greet);else send({event:'listening'});},250);
addEventListener('message',function(event){
if(event.source===parent&&event.data==='dado-trailer:toggle'){send({event:'command',func:state===1?'pauseVideo':'playVideo',args:[]});return;}
if(event.source!==frame.contentWindow||event.origin!==origin)return;
var data;try{data=JSON.parse(event.data);}catch(ignored){return;}
heard=true;
// 100, 101 and 150: removed, or not released for embedding or this country.
if(data.event==='onError'){if(parent!==window&&/^1(00|01|50)$/.test(data.info))tell('blocked');tell('error');return;}
var next=data.event==='onStateChange'?data.info:data.info&&data.info.playerState;
if(typeof next!=='number'||next===state)return;
state=next;
if(state===1){played=true;tell('playing');}else if(state===0)tell(played?'ended':'error');
});
document.body.appendChild(frame);
})();`;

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
const QUERY=`query T($id:ID!){title(id:$id){latestTrailer{${VIDEO}} primaryVideos(first:10){edges{node{${VIDEO}}}}}}`;
/** The address is signed and lasts for a day. */
function playable(video){
 const files=(video.playbackURLs||[]).filter(({url,videoMimeType})=>videoMimeType==='MP4'&&/^https:\/\/[\w.-]+\.media-imdb\.com\//.test(url)).map(({url,displayName})=>({url,height:parseInt(displayName?.value)||360})).filter(({height})=>height<=1080);
 return files.sort((a,b)=>b.height-a.height)[0]?.url||'';
}
export const trailerQuery=params=>({film:/^[1-9]\d{0,8}$/.test(params.get('t')||'')?params.get('t'):'',kind:params.get('k')==='series'?'series':'vod'});
export async function findTrailer({film,kind}){
 const id=film&&await imdbTitle(film,kind);
 if(!id)return '';
 const answer=await globalThis.fetch('https://api.graphql.imdb.com/',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json','User-Agent':'DadoConnect/1.0','x-imdb-client-name':'dado-player'},
  body:JSON.stringify({query:QUERY,variables:{id}}),signal:AbortSignal.timeout(9000)});
 if(!answer.ok)throw Error('Trailer source '+answer.status);
 const {data}=await answer.json();
 if(!data)throw Error('Trailer source answered without data');
 const rate=({name})=>(GOOD.test(name?.value)?1:0)-(POOR.test(name?.value)?2:0);
 return [data.title?.latestTrailer,...(data.title?.primaryVideos?.edges||[]).map(({node})=>node)]
  .filter(video=>video?.contentType?.displayName?.value==='Trailer'&&!NOT.test(video.name?.value)&&video.runtime?.value>=45&&video.runtime.value<=360&&playable(video))
  .sort((a,b)=>rate(b)-rate(a)).map(playable)[0]||'';
}
