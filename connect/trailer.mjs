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
frame.src=origin+'/embed/'+id+'?autoplay=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&enablejsapi=1&rel=0&playsinline=1&origin='+encodeURIComponent(location.origin);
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

const DAY=86400,VIDEO=/^[\w-]{11}$/;
// Providers often link the wrong video: interviews, advertising, clips. The title of the video tells.
const IS=/(^|[^a-z])(trailers?|tráiler|fragman[ıi]?|bande[\s-]annonce|zwiastun)([^a-z]|$)/i,NOT=/teaser|reaction|review|recap|interview|behind the scenes|making of|breakdown|explained|fan[\s-]?made|concept|parod/i;
// Words in a video title that name its language. Without one the trailer is taken as the original or English.
const SPOKEN={de:/deutsch|trailer german|german trailer/i,tr:/fragman|türkçe/i,fr:/bande[\s-]annonce|français|(^|[^a-z])vf([^a-z]|$)/i,es:/tráiler|español|castellano|latino/i,it:/italiano/i,
 pt:/dublado|legendado|português/i,pl:/zwiastun|polski/i,nl:/nederlands/i,ru:/[а-я]{4}/i,ar:/[\u0600-\u06ff]{3}/,hi:/hindi|[\u0900-\u097f]{2}/i};
const spoken=title=>Object.keys(SPOKEN).find(key=>SPOKEN[key].test(title))||'';
async function load(url,seconds){
 const answer=await globalThis.fetch(url,{headers:{Accept:'application/json','User-Agent':'DadoConnect/1.0'},signal:AbortSignal.timeout(6000),cf:{cacheEverything:true,cacheTtlByStatus:{'200-299':seconds,'400-404':DAY,'429':0,'500-599':0}}});
 // Gone, private or not released for other apps.
 if([400,401,403,404].includes(answer.status))return null;
 if(!answer.ok)throw Error('Trailer source '+answer.status);
 return answer.json();
}
export const trailerQuery=params=>({film:/^\d{1,9}$/.test(params.get('t')||'')?params.get('t'):'',kind:params.get('k')==='series'?'shows':'movies',
 video:VIDEO.test(params.get('v')||'')?params.get('v'):'',language:/^[a-z]{2}$/.test(params.get('l')||'')?params.get('l'):'en'});
/** The trailer in the language of this version of the film, otherwise the English one. Never one in a third language. */
export async function findTrailer({film,kind,video,language}){
 let failed=false;
 const listed=async wanted=>{
  const found=film?(await load(`https://api.kinocheck.com/${kind}?tmdb_id=${film}&language=${wanted}`,7*DAY))?.trailer:null;
  return found&&VIDEO.test(found.youtube_video_id)&&(found.categories||[]).includes('Trailer')?found.youtube_video_id:'';
 };
 const linked=async own=>{
  const title=video?(await load('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent('https://www.youtube.com/watch?v='+video),7*DAY))?.title||'':'';
  const tongue=spoken(title);
  return IS.test(title)&&!NOT.test(title)&&tongue===(own?language:'')?video:'';
 };
 for(const source of [...(language==='de'?[()=>listed('de')]:[]),...(language==='en'?[]:[()=>linked(true)]),()=>listed('en'),()=>linked(false)]){
  const id=await source().catch(()=>{failed=true;return '';});
  if(id)return {id,failed};
 }
 return {id:'',failed};
}
