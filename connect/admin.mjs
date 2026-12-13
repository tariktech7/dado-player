import {adminLayout} from '../shared/admin-shell.mjs';
import {body,json,fail,random,hash,text,safeError} from './protocol.mjs';

export const adminPage = adminLayout({
  title: 'Connect-Konten', path: '/admin/connect',
  body: `<p>Neue Konten können erst nach deiner Freigabe Geräte verbinden und Zugangsdaten senden. E-Mail-Adressen werden nicht automatisch geprüft, bestätige die Person also selbst.</p>
<p><a href="https://dado-connect.dado-licensing.workers.dev" target="_blank" rel="noopener">Kundenportal öffnen</a></p>
<form id="search"><label>E-Mail oder Name<input id="query" autocomplete="off"></label><label>Status<select id="status"><option value="pending">Wartet auf Freigabe</option><option value="approved">Freigegeben</option><option value="suspended">Gesperrt</option><option value="all">Alle</option></select></label><button class="primary">Anzeigen</button></form>
<p id="message" class="status" role="status"></p><div id="results"></div>`,
  script: `
const states={pending:['Wartet auf Freigabe','warn'],approved:['Freigegeben','ok'],suspended:['Gesperrt','bad']};
async function api(path,data){const r=await fetch('/admin/connect/api/'+path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{},...(data?{body:JSON.stringify(data)}:{})});const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.error||'Der Dienst antwortet nicht. Bitte Seite neu laden.');return v;}
async function load(){
  try{
    const {users}=await api('users?status='+encodeURIComponent(el('status').value)+'&q='+encodeURIComponent(el('query').value.trim()));
    el('results').replaceChildren();
    say(users.length?(users.length===1?'1 Konto':users.length+' Konten'):'Keine Konten in dieser Auswahl.');
    for(const u of users){
      const [state,tone]=states[u.status] || [u.status,''];
      const {root,actions}=card(u.name,state,tone,[['E-Mail',u.email],['Angelegt',new Date(u.created_at*1000).toLocaleString('de-DE')],['Freigegeben',u.approved_at?new Date(u.approved_at*1000).toLocaleString('de-DE'):'']]);
      const change=(label,kind,status)=>action(label,kind,async()=>{if(!confirm(u.email+' wirklich '+(status==='approved'?'freigeben':'sperren')+'?'))return;await api('status',{id:u.id,status});await load();});
      if(u.status!=='approved')actions.append(change(u.status==='suspended'?'Sperre aufheben':'Freigeben','primary','approved'));
      actions.append(action('Passwort-Link erzeugen','',async()=>{
        if(!confirm('Reset-Link für '+u.email+' erzeugen? Nur persönlich an diese Person weitergeben.'))return;
        const r=await api('reset',{id:u.id}),line=document.createElement('div'),field=document.createElement('input');
        root.querySelector('.link')?.remove();
        line.className='link';field.readOnly=true;field.value=r.url;field.setAttribute('aria-label','Reset-Link');field.onfocus=()=>field.select();
        line.append(field,action('Kopieren','',async button=>{await navigator.clipboard.writeText(r.url);button.textContent='Kopiert';}));
        actions.append(line);say('Der Link gilt eine Stunde und lässt sich einmal verwenden.');
      }));
      if(u.status!=='suspended')actions.append(change('Sperren','danger','suspended'));
      el('results').append(root);
    }
  }catch(e){say(e.message,true);}
}
el('search').onsubmit=e=>{e.preventDefault();void load();};
el('status').onchange=()=>void load();
void load();
`,
});
export async function handleAdmin(request,env,actor,clock=()=>Math.floor(Date.now()/1000)){
 try{
  if(!env.DB)fail('Connect-Datenbank noch nicht eingerichtet.',503);
  const u=new URL(request.url),path=u.pathname,now=clock();
  if((path==='/admin/connect'||path==='/admin/connect/')&&request.method==='GET')return new Response(adminPage,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'}});
  if(path==='/admin/connect/api/users'&&request.method==='GET'){
   const status=u.searchParams.get('status')||'pending',q=(u.searchParams.get('q')||'').slice(0,100);if(!['pending','approved','suspended','all'].includes(status))fail('Ungültiger Status.');
   const rows=await env.DB.prepare('SELECT id,email,name,status,created_at,approved_at FROM accounts WHERE (?=? OR status=?) AND (email LIKE ? OR name LIKE ?) ORDER BY created_at DESC LIMIT 100').bind(status,'all',status,'%'+q+'%','%'+q+'%').all();return json({users:rows.results});
  }
  if(request.method!=='POST')fail('Nicht gefunden.',404);
  if(request.headers.get('Origin')!==u.origin)fail('Ungültiger Ursprung.',403);
  const input=await body(request),id=text(input.id,80),user=await env.DB.prepare('SELECT id FROM accounts WHERE id=?').bind(id).first();if(!user)fail('Konto nicht gefunden.',404);
  if(path==='/admin/connect/api/status'){
   if(!['approved','suspended'].includes(input.status))fail('Ungültiger Status.');
   await env.DB.batch([env.DB.prepare('UPDATE accounts SET status=?,approved_at=CASE WHEN ?=? THEN COALESCE(approved_at,?) ELSE approved_at END WHERE id=?').bind(input.status,input.status,'approved',now,id),env.DB.prepare('INSERT INTO audit(at,actor,action,subject) VALUES(?,?,?,?)').bind(now,actor,input.status,id)]);return json({ok:true});
  }
  if(path==='/admin/connect/api/reset'){
   const token=random();await env.DB.batch([env.DB.prepare('UPDATE accounts SET reset_hash=?,reset_expires=? WHERE id=?').bind(await hash(token),now+3600,id),env.DB.prepare('INSERT INTO audit(at,actor,action,subject) VALUES(?,?,?,?)').bind(now,actor,'password-reset-link',id)]);
   return json({url:'https://dado-connect.dado-licensing.workers.dev/#reset='+token});
  }fail('Nicht gefunden.',404);
 }catch(error){return safeError(error);}
}
