import {PRODUCT, TRIAL_SECONDS, PURCHASE_SECONDS, decode, deviceCode, macAlias, signLicense, verifyLicense} from './shared/protocol.mjs';
import {adminPage} from './admin.mjs';
import {handleAdmin as connectAdmin} from '../connect/admin.mjs';

const json = (value, status=200) => new Response(JSON.stringify(value), {status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','X-Content-Type-Options':'nosniff'}});
async function body(request) {
  if (Number(request.headers.get('content-length') || 0) > 4096) throw new RangeError('Anfrage zu groß');
  const reader=request.body?.getReader();if(!reader)throw new SyntaxError('Leere Anfrage');
  const chunks=[];let size=0;
  while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();throw new RangeError('Anfrage zu groß');}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function adminIdentity(request, env, context) {
  const expected=String(env.ADMIN_EMAIL||'').trim().toLowerCase();
  if(!expected)return null;
  if(context?.access){
    const identity=await context.access.getIdentity();
    return typeof identity?.email==='string' && identity.email.toLowerCase()===expected ? identity.email : null;
  }
  // Access is mandatory in production; do not trust its email header alone.
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!env.ACCESS_AUD || !env.ACCESS_TEAM || !env.ADMIN_EMAIL || !jwt) return null;
  const {jwtVerify, createRemoteJWKSet} = await import('jose');
  const issuer = `https://${env.ACCESS_TEAM}.cloudflareaccess.com`;
  const {payload} = await jwtVerify(jwt, createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`)), {issuer,audience:env.ACCESS_AUD,algorithms:['RS256']});
  return typeof payload.email==='string' && payload.email.toLowerCase()===expected ? payload.email : null;
}
async function restoreIdentity(db, input, key, keyId, now, purchasesEnabled) {
 const token=input.previous_license;
 if(!input.mac_hash || typeof token!=='string' || token.length>3000) return;
 let proof;
 try {
  const {subject}=JSON.parse(new TextDecoder().decode(decode(token.split('.')[1])));
  if(!/^[a-f0-9]{64}$/.test(subject) || subject===input.subject) return;
  const {kty,crv,x,y}=key;
  proof=await verifyLicense(token,{[keyId]:{kty,crv,x,y}},subject,input.platform,now,purchasesEnabled);
  if(proof.kind!=='permanent' && !(proof.kind==='purchase' && !proof.expired)) return;
 } catch { return; }
 const valid=proof.kind==='purchase'
  ? `EXISTS (SELECT 1 FROM checkout_orders WHERE subject=owner.subject AND id=? AND state='paid' AND manual_hold=0)`
  : '? IN (owner.license_id,CASE WHEN s.approved_at IS NOT NULL THEN s.license_id END) AND owner.approved_at IS NOT NULL';
 const onlyUnapproved=proof.kind==='purchase' ? 'AND target.approved_at IS NULL' : '';
 const noPurchase=purchasesEnabled
  ? `AND NOT EXISTS (SELECT 1 FROM checkout_orders WHERE subject=target.subject AND state IN ('paid','pending','disputed'))`
  : '';
 await db.batch([
  db.prepare(`INSERT INTO devices(subject,code,platform,started_at,license_id)
   SELECT ?,?,s.platform,owner.started_at,? FROM devices s
   LEFT JOIN device_links link ON link.subject=s.subject
   JOIN devices owner ON owner.subject=COALESCE(link.primary_subject,s.subject)
   JOIN aliases a ON a.subject=s.subject AND a.mac_hash=?
   WHERE s.subject=? AND ${valid}
   ON CONFLICT(subject) DO NOTHING`).bind(input.subject,deviceCode(input.subject),crypto.randomUUID(),input.mac_hash,proof.subject,proof.license_id),
  db.prepare(`INSERT INTO device_links(subject,primary_subject)
   SELECT target.subject,owner.subject FROM devices target JOIN devices s ON s.platform=target.platform
   LEFT JOIN device_links link ON link.subject=s.subject
   JOIN devices owner ON owner.subject=COALESCE(link.primary_subject,s.subject)
   JOIN aliases a ON a.subject=s.subject AND a.mac_hash=?
   WHERE target.subject=? AND s.subject=? AND ${valid}
   AND target.subject<>owner.subject
   ${onlyUnapproved}
   AND NOT EXISTS (SELECT 1 FROM device_links WHERE primary_subject=target.subject)
   AND NOT EXISTS (SELECT 1 FROM device_link_exclusions block
    WHERE (block.subject=target.subject AND block.primary_subject=owner.subject)
       OR (block.subject=owner.subject AND block.primary_subject=target.subject))
   ${noPurchase}
   ON CONFLICT(subject) DO NOTHING`).bind(input.mac_hash,input.subject,proof.subject,proof.license_id),
  db.prepare(`INSERT INTO audit(at,actor,subject,action,reference)
   SELECT ?,'device-recovery',?,'link-device',? WHERE changes()=1`).bind(now,input.subject,proof.subject),
 ]);
}
export function createHandler({clock=()=>Math.floor(Date.now()/1000), authenticate=adminIdentity}={}) {
 return async function fetch(request, env, context) {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null,{headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type'}});
  try {
   if (url.pathname.startsWith('/admin')) {
    if(env.ROLE==='api')return json({error:'Verwaltung nur über den privaten Verwaltungsdienst erreichbar'},403);
    const actor = await authenticate(request, env, context);
    if (!actor) return json({error:'Keine Admin-Berechtigung'},403);
    if(url.pathname==='/admin/connect'||url.pathname.startsWith('/admin/connect/'))return connectAdmin(request,{DB:env.CONNECT_DB},actor,clock);
    if (url.pathname === '/admin' && request.method==='GET') return new Response(adminPage, {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'X-Frame-Options':'DENY'}});
    if (request.method==='POST' && request.headers.get('Origin') !== url.origin) return json({error:'Ungültiger Ursprung'},403);
    if (url.pathname==='/admin/lookup' && request.method==='POST') {
     const input=await body(request), q=String(input.query || '').trim().toUpperCase();
     const mac=await macAlias(q);
     const matched=mac
      ? 'SELECT subject FROM aliases WHERE mac_hash=?'
      : 'SELECT subject FROM devices WHERE code=? OR subject=?';
     const rows=await env.DB.prepare(`WITH matched AS (${matched}), owners AS (
       SELECT DISTINCT COALESCE(link.primary_subject,matched.subject) AS subject
       FROM matched LEFT JOIN device_links link ON link.subject=matched.subject
      ) SELECT d.*,
       (SELECT group_concat(alias.code, ',') FROM device_links link
        JOIN devices alias ON alias.subject=link.subject WHERE link.primary_subject=d.subject) AS linked_codes
      FROM owners JOIN devices d ON d.subject=owners.subject
      ORDER BY d.approved_at IS NULL,d.started_at,d.code`).bind(...(mac?[mac]:[q,q.toLowerCase()])).all();
     return json({devices:rows.results,matched_mac:Boolean(mac)});
    }
    if(url.pathname==='/admin/link' && request.method==='POST') {
     const {source,target,query}=await body(request);
     const mac=await macAlias(query);
     if(!/^[a-f0-9]{64}$/.test(source || '') || !/^[a-f0-9]{64}$/.test(target || '') || source===target || !mac) {
      return json({error:'Ungültige Geräteauswahl'},400);
     }
     const purchaseGuard=env.CHECKOUT_PURCHASES==='enabled'
      ? `AND NOT EXISTS (SELECT 1 FROM checkout_orders WHERE subject=pending.subject AND state IN ('paid','pending','disputed'))`
      : '';
     const [linked]=await env.DB.batch([
      env.DB.prepare(`INSERT INTO device_links(subject,primary_subject)
       SELECT pending.subject, active.subject FROM devices pending JOIN devices active ON active.platform=pending.platform
       JOIN aliases pending_mac ON pending_mac.subject=pending.subject AND pending_mac.mac_hash=?
       JOIN aliases active_mac ON active_mac.subject=active.subject AND active_mac.mac_hash=pending_mac.mac_hash
       WHERE pending.subject=? AND active.subject=? AND active.approved_at IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM device_links WHERE subject IN (pending.subject, active.subject) OR primary_subject=pending.subject)
       ${purchaseGuard}
       ON CONFLICT(subject) DO NOTHING`).bind(mac,target,source),
      env.DB.prepare(`INSERT INTO audit(at,actor,subject,action,reference)
       SELECT ?,?,?,'link-device',? WHERE changes()=1`).bind(clock(),actor,target,source)
     ]);
     return linked.meta.changes===1 ? json({linked:true}) : json({error:'Die Geräte lassen sich nicht zusammenführen. Bitte die Suche aktualisieren.'},409);
    }
    if(url.pathname==='/admin/unlink' && request.method==='POST') {
     const {source,code}=await body(request);
     if(!/^[a-f0-9]{64}$/.test(source || '') || !/^D7(?:-[0-9A-F]{4}){6}$/.test(code || '')) {
      return json({error:'Ungültige Geräteauswahl'},400);
     }
     const [blocked]=await env.DB.batch([
      env.DB.prepare(`INSERT INTO device_link_exclusions(subject,primary_subject,blocked_at)
       SELECT link.subject,link.primary_subject,? FROM device_links link JOIN devices d ON d.subject=link.subject
       WHERE link.primary_subject=? AND d.code=?
       ON CONFLICT(subject,primary_subject) DO UPDATE SET blocked_at=excluded.blocked_at`).bind(clock(),source,code),
      env.DB.prepare(`INSERT INTO audit(at,actor,subject,action,reference)
       SELECT ?,?,link.subject,'unlink-device',link.primary_subject FROM device_links link JOIN devices d ON d.subject=link.subject
       WHERE link.primary_subject=? AND d.code=? AND changes()=1`).bind(clock(),actor,source,code),
      env.DB.prepare('DELETE FROM device_links WHERE primary_subject=? AND subject=(SELECT subject FROM devices WHERE code=?)').bind(source,code)
     ]);
     return blocked.meta.changes===1 ? json({unlinked:true}) : json({error:'Die Verknüpfung wurde bereits geändert.'},409);
    }
    if(url.pathname==='/admin/approve' && request.method==='POST') {
     const input=await body(request), subject=String(input.subject || ''), reference=String(input.reference || '').trim();
     if(!/^[a-f0-9]{64}$/.test(subject) || reference.length>160) return json({error:'Ungültige Eingabe'},400);
     const row=await env.DB.prepare('SELECT * FROM devices WHERE subject=COALESCE((SELECT primary_subject FROM device_links WHERE subject=?),?)').bind(subject,subject).first();
     if(!row) return json({error:'Gerät ist noch nicht registriert'},404);
     await env.DB.batch([
      env.DB.prepare('UPDATE devices SET approved_at=?, reference=? WHERE subject=? AND approved_at IS NULL AND NOT EXISTS (SELECT 1 FROM device_links WHERE subject=?)').bind(clock(),reference,row.subject,row.subject),
      env.DB.prepare('INSERT INTO audit(at,actor,subject,action,reference) SELECT ?,?,?,?,? WHERE changes()=1').bind(clock(),actor,row.subject,'approve',reference)
     ]);
     return json({approved:true,code:row.code});
    }
    return json({error:'Nicht gefunden'},404);
   }
   if(env.ROLE==='admin'){
    if(url.pathname==='/' && request.method==='GET')return Response.redirect(url.origin+'/admin',302);
    return json({error:'Nicht gefunden'},404);
   }
   if(url.pathname==='/health' && request.method==='GET') return json({ok:true,product:PRODUCT});
   const startTrial=url.pathname==='/v1/trial/start', activation=url.pathname==='/v1/license/activation';
   if(!['/v1/license','/v1/trial/start','/v1/license/activation'].includes(url.pathname) || request.method!=='POST') return json({error:'Nicht gefunden'},404);
   if(!env.SIGNING_JWK || !env.KEY_ID) return json({error:'Lizenzdienst wird eingerichtet'},503);
   const input=await body(request);
   if(!/^[a-f0-9]{64}$/.test(input.subject || '') || !['windows','samsung','lg','android-tv','android'].includes(input.platform) || (input.mac_hash != null && !/^[a-f0-9]{64}$/.test(input.mac_hash))) return json({error:'Ungültige Gerätekennung'},400);
   // Persistent per-IP minute budget; no in-memory-only limiter on distributed isolates.
   const now=clock(), minute=Math.floor(now/60), ip=request.headers.get('CF-Connecting-IP') || 'local';
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip));
   const bucket=minute+':'+[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
   const limit=await env.DB.prepare('INSERT INTO rate_limits(bucket,count,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count').bind(bucket,now+120).first();
   if(limit.count>30) return json({error:'Bitte später erneut versuchen'},429);
   await env.DB.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(now).run();
   const key=JSON.parse(env.SIGNING_JWK);
   const purchasesEnabled=env.CHECKOUT_PURCHASES==='enabled';
   if(input.previous_license) await restoreIdentity(env.DB,input,key,env.KEY_ID,now,purchasesEnabled && input.purchase_version===2);
   const code=deviceCode(input.subject);
   // Only the explicit trial-start endpoint may create a trial. Status/activation
   // requests, including requests from older clients, never start or renew it.
   if(startTrial) await env.DB.prepare('INSERT INTO devices(subject,code,platform,started_at,license_id) VALUES(?,?,?,?,?) ON CONFLICT(subject) DO NOTHING').bind(input.subject,code,input.platform,now,crypto.randomUUID()).run();
   const row=await env.DB.prepare(`SELECT device.platform,owner.subject AS owner,owner.started_at,owner.approved_at,owner.license_id
    FROM devices device LEFT JOIN device_links link ON link.subject=device.subject
    JOIN devices owner ON owner.subject=COALESCE(link.primary_subject,device.subject)
    WHERE device.subject=?`).bind(input.subject).first();
   if(!row) return json({code:activation?'NOT_APPROVED':'TRIAL_NOT_STARTED',error:activation?'Noch keine Freischaltung vorhanden.':'Testversion noch nicht gestartet.'},404);
   if(row.platform!==input.platform) return json({error:'Geräteplattform stimmt nicht überein'},400);
   if(input.mac_hash != null) {
    if(!/^[a-f0-9]{64}$/.test(input.mac_hash)) return json({error:'Ungültige MAC-Kennung'},400);
    await env.DB.prepare('INSERT INTO aliases(mac_hash,subject) VALUES(?,?) ON CONFLICT DO NOTHING').bind(input.mac_hash,input.subject).run();
   }
   if(row.approved_at==null && input.purchase_version===2 && purchasesEnabled) {
    const order=await env.DB.prepare(`SELECT id,state,manual_hold FROM checkout_orders
     WHERE subject=? AND (state='paid' OR paid_amount IS NOT NULL)
     ORDER BY (state='paid' AND manual_hold=0) DESC, updated_at DESC LIMIT 1`).bind(row.owner).first();
    if(order) {
     const expires=now+(order.state==='paid' && !order.manual_hold ? PURCHASE_SECONDS : 0);
     const claims={v:2,product:PRODUCT,subject:input.subject,platform:row.platform,license_id:order.id,kind:'purchase',issued_at:now,expires_at:expires};
     return json({license:await signLicense(claims,key,env.KEY_ID),server_time:now});
    }
   }
   if(activation && row.approved_at==null) return json({code:'NOT_APPROVED',error:'Noch keine Freischaltung vorhanden.'},409);
   const claims={v:1,product:PRODUCT,subject:input.subject,platform:row.platform,license_id:row.license_id,kind:row.approved_at==null?'trial':'permanent',issued_at:now,started_at:row.started_at,expires_at:row.approved_at==null?row.started_at+TRIAL_SECONDS:null};
   return json({license:await signLicense(claims,key,env.KEY_ID),server_time:now});
  } catch(error) {
   // Never return DB/key/account details or echo identifiers to an unauthenticated caller.
   return json({error: error instanceof SyntaxError || error instanceof RangeError ? 'Ungültige Anfrage' : 'Lizenzdienst vorübergehend nicht verfügbar'},error instanceof SyntaxError || error instanceof RangeError?400:503);
  }
 };
}
export default {fetch:createHandler()};
