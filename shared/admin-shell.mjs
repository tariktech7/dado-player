import {logoSvg, brandCss} from './brand.mjs';

const pages = [['/admin', 'Freischaltungen'], ['/admin/devices', 'Geräte'], ['/admin/connect', 'Connect-Konten']];
const css = `${brandCss}
.page>p{color:#d5e2ef}h1{font-size:2.2rem;margin-bottom:12px}
#search{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin:26px 0 0}#search label{flex:1 1 260px;margin:0}#search input,#search select{margin-top:6px;font-weight:400}
#results{display:grid;gap:16px;margin-top:20px}
article{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius-lg);padding:22px 24px}
article header{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin-bottom:12px}article header h2{font-size:1.2rem;margin-right:auto;overflow-wrap:anywhere}
article dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 22px;margin:0}article dt{color:var(--muted)}article dd{margin:0;overflow-wrap:anywhere}
.do{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:18px}.do input{flex:1 1 220px;width:auto}
.link{flex-basis:100%;display:flex;gap:10px}.link input{flex:1}
`;

// Läuft auf allen Verwaltungsseiten. Keine Backticks oder Platzhalter verwenden, der Text steht in einer Vorlage.
export const adminScript = `
const el=id=>document.getElementById(id);
function say(text,bad){el('message').textContent=text;el('message').dataset.tone=bad?'bad':'';}
function card(title,badgeText,tone,rows){
  const root=document.createElement('article'),head=document.createElement('header'),name=document.createElement('h2'),badge=document.createElement('span'),list=document.createElement('dl'),actions=document.createElement('div');
  name.textContent=title;badge.className='badge';badge.dataset.tone=tone;badge.textContent=badgeText;head.append(name,badge);
  for(const [label,value] of rows){if(!value)continue;const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;list.append(dt,dd);}
  actions.className='do';root.append(head,list,actions);return {root,actions};
}
function action(text,kind,run){
  const button=document.createElement('button');button.type='button';button.className=kind;button.textContent=text;
  button.onclick=async()=>{button.disabled=true;try{await run(button);}catch(error){say(error.message,true);}finally{button.disabled=false;}};
  return button;
}
`;

export const adminLayout = ({title, path, body, script, extraCss = ''}) => `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Dado Verwaltung</title><style>${css}${extraCss}</style></head><body>
<header class="site-bar"><a class="brand" href="/admin"><span class="brand-logo">${logoSvg}</span>Dado Verwaltung</a><nav aria-label="Verwaltung">${pages.map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav></header>
<main class="page"><h1>${title}</h1>
${body}
</main><script>${adminScript}${script}</script></body></html>`;