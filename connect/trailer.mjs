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
