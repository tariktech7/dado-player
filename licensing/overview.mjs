import {adminLayout} from '../shared/admin-shell.mjs';

export const overviewPage = adminLayout({
  title: 'Geräte', path: '/admin/devices',
  extraCss: `
#totals{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:24px 0}
#totals div{display:flex;flex-direction:column-reverse;justify-content:flex-end;padding:16px 18px;background:var(--panel);border-radius:var(--radius)}
#totals dt{color:var(--muted);font-size:.94rem;line-height:1.35}#totals dd{margin:0;font-size:2rem;font-weight:700;line-height:1.2}
.table{overflow:auto;background:var(--panel);border-radius:var(--radius-lg)}table{border-collapse:collapse;text-align:left;width:100%}
th,td{padding:13px 18px;border-bottom:1px solid var(--line)}tr:last-child td{border-bottom:0}th{white-space:nowrap;color:var(--muted);font-weight:600}td small{display:block;margin-top:4px}
td:first-child{font-variant-numeric:tabular-nums;white-space:nowrap}
.pager{display:flex;align-items:center;flex-wrap:wrap;gap:12px;margin:18px 0}
`,
  body: `<p>Alle registrierten Geräte. Ein Klick auf die Geräte-ID öffnet die Freischaltung.</p>
<dl id="totals"></dl>
<p id="billing" class="notice" hidden>Die Kaufzahlen beziehen sich auf DadoPay-Livebestellungen. Der Live-Checkout ist noch nicht angebunden.</p>
<div class="table" tabindex="0" role="region" aria-label="Geräteliste"><table aria-label="Registrierte Geräte">
<thead><tr><th scope="col">Geräte-ID</th><th scope="col">Plattform</th><th scope="col">Testbeginn</th><th scope="col">Status</th></tr></thead>
<tbody id="devices"></tbody></table></div>
<nav class="pager" aria-label="Tabellenseiten"><button id="prev" disabled>Zurück</button><button id="next" disabled>Weiter</button><span id="status" role="status"></span></nav>`,
  script: `const states={registered:'Registriert · Testzeit ungestartet',manual:'Manuell freigeschaltet',paid:'Bezahlt',store_test:'Testkauf',inactive:'Kauflizenz inaktiv',trial:'Testphase aktiv',expired:'Testzeit abgelaufen',revoked:'Gesperrt'};
const tones={manual:'ok',paid:'ok',store_test:'ok',trial:'warn',expired:'bad',inactive:'bad',revoked:'bad'};
const metrics={devices:'Geräte insgesamt',bought:'Mit DadoPay-Kauf',paid:'Aktive Kauflizenzen',manual:'Manuelle Freischaltungen',trial_only:'Nur getestet',registered_only:'Registriert ohne Test',revoked:'Manuell gesperrt'};
const stores={dadopay:'DadoPay',google:'Google Play',amazon:'Amazon'};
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
      title.textContent=label;value.textContent=(totals[field] ?? 0).toLocaleString('de-DE');box.append(title,value);return box;
    }));
    el('devices').replaceChildren(...devices.map(device=>{
      const row=document.createElement('tr'), cell=row.insertCell(), link=document.createElement('a');
      link.href='/admin?'+new URLSearchParams({device:device.code});link.textContent=device.code;cell.append(link);
      if(device.linked_codes){
        const aliases=document.createElement('small');aliases.textContent=device.linked_codes.split(',').join(', ');cell.append(aliases);
      }
      row.insertCell().textContent=platforms[device.platform] || device.platform;
      row.insertCell().textContent=device.started_at ? new Date(device.started_at*1000).toLocaleDateString('de-DE') : '–';
      const badge=document.createElement('span');badge.className='badge';badge.dataset.tone=tones[device.status] || '';badge.textContent=(states[device.status] || device.status)+(['paid','store_test'].includes(device.status) && stores[device.store] ? ' · '+stores[device.store] : '');row.insertCell().append(badge);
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
`,
});
