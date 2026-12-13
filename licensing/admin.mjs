import {adminLayout} from '../shared/admin-shell.mjs';

export const adminPage = adminLayout({
  title: 'Freischaltungen', path: '/admin',
  body: `<p>Geräte von Hand freischalten, sperren oder zusammenführen. Für zwei Einträge desselben Geräts suchst du nach seiner MAC-Adresse.</p>
<form id="search"><label>Geräte-ID oder registrierte MAC<input id="query" required maxlength="100" autocomplete="off" spellcheck="false" placeholder="D7-… oder AA:BB:CC:…"></label><button class="primary">Suchen</button></form>
<p id="message" class="status" role="status"></p><div id="results"></div>`,
  script: `
const platforms={windows:'Windows',android:'Android','android-tv':'Google TV / Fire TV',samsung:'Samsung TV',lg:'LG webOS'};
async function post(path,data){const r=await fetch('/admin/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.error||'Der Dienst antwortet nicht. Bitte Seite neu laden.');return v;}
async function lookup(query){
  query=query.trim();
  say('Wird gesucht …');
  el('results').replaceChildren();
  try{
    const {devices,matched_mac}=await post('lookup',{query});
    say(devices.length?(devices.length===1?'1 Gerät gefunden':devices.length+' Geräte gefunden'):'Nicht gefunden. App zuerst online starten und Kennung kontrollieren.');
    for(const device of devices){
      const activeLicense=device.approved_at || device.purchased;
      const linkedCodes=device.linked_codes?.split(',') || [];
      const [state,tone]=device.revoked_at?['Gesperrt','bad']:device.approved_at?['Unbegrenzt freigeschaltet','ok']:device.purchased?['Kauflizenz','ok']:['Testversion','warn'];
      const {root,actions}=card(device.code,state,tone,[
        ['Plattform',platforms[device.platform] || device.platform],
        ['Testbeginn',device.started_at?new Date(device.started_at*1000).toLocaleString('de-DE'):'Noch nicht gestartet'],
        ['Sperrgrund',device.revoked_reason],
        ['Weitere IDs',linkedCodes.join(', ')],
      ]);
      if(!activeLicense && !device.revoked_at){
        const reference=document.createElement('input');
        reference.placeholder='Zahlungsreferenz (optional)';
        reference.setAttribute('aria-label','Zahlungsreferenz (optional)');
        reference.maxLength=160;
        actions.append(reference,action('Dauerhaft freischalten','primary',async()=>{
          if(!confirm('Zahlung geprüft? '+device.code+' dauerhaft freischalten?'))return;
          await post('approve',{subject:device.subject,reference:reference.value});await lookup(query);
        }));
      }
      if(matched_mac && !device.revoked_at && !linkedCodes.length){
        for(const active of devices.filter(item=>item.subject!==device.subject && item.approved_at && !item.revoked_at && item.platform===device.platform)){
          actions.append(action('Mit '+active.code+' zusammenführen','',async()=>{
            if(!confirm('Bestätigst du, dass '+device.code+' und '+active.code+' zu demselben physischen Gerät gehören?'))return;
            await post('link',{source:active.subject,target:device.subject,query});await lookup(query);
          }));
        }
      }
      for(const code of linkedCodes){
        actions.append(action('Verknüpfung zu '+code+' lösen','',async()=>{
          if(!confirm('Verknüpfung zu '+code+' lösen? Danach gilt wieder der ursprüngliche Lizenzstatus dieser ID.'))return;
          await post('unlink',{source:device.subject,code});await lookup(query);
        }));
      }
      if(activeLicense || device.revoked_at){
        const text=device.revoked_at?'Sperre aufheben':'Freischaltung sperren';
        actions.append(action(text,device.revoked_at?'':'danger',async()=>{
          const reason=prompt(text+' für '+device.code+' und alle verknüpften IDs? Grund (optional):');
          if(reason===null)return;
          await post(device.revoked_at?'reinstate':'revoke',{subject:device.subject,reason});await lookup(query);
        }));
      }
      el('results').append(root);
    }
  }catch(error){say(error.message,true);}
}
el('search').onsubmit=e=>{e.preventDefault();void lookup(el('query').value);};
const selected=new URLSearchParams(location.search).get('device');
if(selected && /^D7(?:-[0-9A-F]{4}){6}$/.test(selected)){
  el('query').value=selected;
  void lookup(selected);
}
`,
});