import {logoSvg,brandCss} from '../shared/brand.mjs';

export const overviewPage = `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Dado · Geräteübersicht</title>
<style>
${brandCss}
body{background:var(--bg);color:var(--text);font:16px system-ui;margin:0}
main{max-width:1180px;margin:42px auto;padding:0 24px}a{color:var(--accent)}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}
dl div,.table{background:var(--panel);border:1px solid var(--line);border-radius:16px}
dl div{padding:14px}dt{font-weight:600}dd{font-size:1.55rem;margin:6px 0 0}
.table{overflow:auto}table{border-collapse:collapse;text-align:left;width:100%}
th,td{padding:12px 16px;border-bottom:1px solid var(--line)}th{white-space:nowrap}
td small{display:block;opacity:.8;margin-top:5px}
button{font:inherit;color:var(--text);background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:8px 14px}
button:disabled{opacity:.55}nav{display:flex;align-items:center;gap:12px;margin:14px 0}
</style></head>
<body><main>
<span class="brand-logo">${logoSvg}</span><p><a href="/admin">Zur Lizenzverwaltung</a></p>
<h1>Geräteübersicht</h1>
<dl id="totals"></dl>
<p id="billing" hidden>Die Kaufzahlen beziehen sich auf DadoPay-Livebestellungen. Der Live-Checkout ist noch nicht angebunden.</p>
<div class="table"><table aria-label="Registrierte Geräte">
<thead><tr><th scope="col">Geräte-ID</th><th scope="col">Plattform</th><th scope="col">Testbeginn</th><th scope="col">Status</th></tr></thead>
<tbody id="devices"></tbody></table></div>
<nav aria-label="Tabellenseiten"><button id="prev" disabled>Zurück</button><button id="next" disabled>Weiter</button><span id="status" role="status"></span></nav>
</main><script>
const el=id=>document.getElementById(id);
const states={registered:'Registriert · Testzeit ungestartet',manual:'Manuell freigeschaltet',paid:'Bezahlt',inactive:'Kauflizenz inaktiv',trial:'Testphase aktiv',expired:'Testzeit abgelaufen',revoked:'Gesperrt'};
const metrics={devices:'Geräte insgesamt',bought:'Mit DadoPay-Kauf',paid:'Aktive Kauflizenzen',manual:'Manuelle Freischaltungen',trial_only:'Nur getestet',registered_only:'Registriert ohne Test',revoked:'Manuell gesperrt'};
const platforms={windows:'Windows',android:'Android','android-tv':'Google TV / Fire TV',samsung:'Samsung TV',lg:'LG webOS'};
let offset=0;
async function load(to){
  el('prev').disabled=el('next').disabled=true;
  try{
    const response=await fetch('/admin/devices/list',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({offset:to})});
    if(!response.ok)throw Error('Die Geräteübersicht konnte nicht geladen werden.');
    const {totals,devices,has_more,purchases_enabled}=await response.json();
    offset=to;
    el('billing').hidden=purchases_enabled;
    el('totals').replaceChildren(...Object.entries(metrics).map(([field,label])=>{
      const box=document.createElement('div'), title=document.createElement('dt'), value=document.createElement('dd');
      title.textContent=label;value.textContent=totals[field].toLocaleString('de-DE');box.append(title,value);return box;
    }));
    el('devices').replaceChildren(...devices.map(device=>{
      const row=document.createElement('tr'), cell=row.insertCell(), link=document.createElement('a');
      link.href='/admin?'+new URLSearchParams({device:device.code});link.textContent=device.code;cell.append(link);
      if(device.linked_codes){
        const aliases=document.createElement('small');aliases.textContent=device.linked_codes.split(',').join(', ');cell.append(aliases);
      }
      row.insertCell().textContent=platforms[device.platform] || device.platform;
      row.insertCell().textContent=device.started_at ? new Date(device.started_at*1000).toLocaleDateString('de-DE') : '–';
      row.insertCell().textContent=states[device.status];
      return row;
    }));
    el('prev').disabled=offset===0;
    el('next').disabled=!has_more;
    el('status').textContent=devices.length ? (offset+1)+'–'+(offset+devices.length)+' von '+totals.devices : 'Keine Geräte gefunden.';
  }catch(error){el('status').textContent=error.message;el('prev').disabled=offset===0;}
}
el('prev').onclick=()=>void load(Math.max(0,offset-50));
el('next').onclick=()=>void load(offset+50);
void load(0);
</script></body></html>`;
