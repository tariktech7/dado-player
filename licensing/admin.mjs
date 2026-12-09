import {logoSvg,brandCss} from '../shared/brand.mjs';
export const adminPage = `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Dado Freischaltungen</title>
<style>body{background:#10171d;color:#e8f4f2;font:17px system-ui;max-width:760px;margin:60px auto;padding:24px}input,button{font:inherit;padding:14px;border-radius:12px;border:1px solid #41515a;margin:6px 0}input{width:95%;background:#18252c;color:inherit}button{background:#65ddcd;color:#10201e;cursor:pointer}article{padding:20px;background:#1c2a31;border-radius:18px;margin:20px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere}.error{color:#ffa8a8}${brandCss}body{background:var(--bg);color:var(--text)}input,select,button,article{background:var(--panel);color:var(--text);border-color:var(--line)}button{background:var(--accent-fill);color:white}a,#message{color:var(--accent)}.error{color:#ff9fb0}</style>
<span class="brand-logo">${logoSvg}</span><h1>Dado · Freischaltungen</h1><p><a  href="/admin/connect">Dado Connect · Konten freigeben</a></p><p>Zahlungen selbst prüfen. Hier werden ausschließlich Geräte manuell freigeschaltet.</p>
<form id="search"><label>Geräte-ID oder registrierte MAC<input id="query" required maxlength="100" autocomplete="off"></label><button>Suchen</button></form><p id="message" role="status"></p><div id="results"></div>
<script>
const el=id=>document.getElementById(id);
async function post(path,data){const r=await fetch('/admin/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const v=await r.json();if(!r.ok)throw Error(v.error||'Fehler');return v;}
async function lookup(query){
  el('message').textContent='Wird gesucht …';
  el('results').replaceChildren();
  try{
    const {devices}=await post('lookup',{query});
    el('message').textContent=devices.length?devices.length+' Gerät(e) gefunden':'Nicht gefunden. App zuerst online starten und Kennung kontrollieren.';
    for(const device of devices){
      const card=document.createElement('article');
      const info=document.createElement('pre');
      info.textContent=device.code+'\\nPlattform: '+device.platform+'\\nTestbeginn: '+new Date(device.started_at*1000).toLocaleString()+'\\nStatus: '+(device.approved_at?'Unlimited':'Testversion');
      if(device.linked_codes) info.textContent+='\\nWeitere IDs: '+device.linked_codes.split(',').join(', ');
      card.append(info);
      if(!device.approved_at){
        const reference=document.createElement('input');
        reference.placeholder='Zahlungsreferenz (optional)';
        reference.maxLength=160;
        const approve=document.createElement('button');
        approve.textContent='Dauerhaft freischalten';
        approve.onclick=async()=>{
          if(!confirm('Zahlung geprüft? '+device.code+' dauerhaft freischalten?'))return;
          approve.disabled=true;
          try{await post('approve',{subject:device.subject,reference:reference.value});await lookup(query);}
          catch(error){el('message').textContent=error.message;approve.disabled=false;}
        };
        card.append(reference,approve);
        for(const active of devices.filter(item=>item.approved_at && item.platform===device.platform)){
          const link=document.createElement('button');
          link.textContent='Mit '+active.code+' zusammenführen';
          link.onclick=async()=>{
            if(!confirm('Bestätigst du, dass '+device.code+' und '+active.code+' zu demselben physischen Gerät gehören?'))return;
            link.disabled=true;
            try{await post('link',{source:active.subject,target:device.subject,query});await lookup(query);}
            catch(error){el('message').textContent=error.message;link.disabled=false;}
          };
          card.append(link);
        }
      }
      el('results').append(card);
    }
  }catch(error){el('message').textContent=error.message;}
}
el('search').onsubmit=e=>{e.preventDefault();void lookup(el('query').value);};
</script></html>`;
