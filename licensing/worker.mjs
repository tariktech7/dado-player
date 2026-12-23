import {PRODUCT, TRIAL_SECONDS, PURCHASE_SECONDS, decode, deviceCode, macAlias, signLicense, verifyLicense} from './shared/protocol.mjs';
import {playStoreLease, playStoreReady} from './google-play.mjs';
import {amazonStoreLease} from './amazon-iap.mjs';
import {adminPage} from './admin.mjs';
import {overviewPage} from './overview.mjs';
import {handleAdmin as connectAdmin} from '../connect/admin.mjs';

const json = (value, status=200) => new Response(JSON.stringify(value), {status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','X-Content-Type-Options':'nosniff'}});
const activeAmazonPurchase = subject => `EXISTS (
 SELECT 1 FROM amazon_device_purchases p LEFT JOIN device_links l ON l.subject=p.subject
 WHERE COALESCE(l.primary_subject,p.subject)=${subject}
 AND NOT EXISTS (SELECT 1 FROM amazon_cancellations WHERE license_id=p.license_id))`;
const googlePurchase = (subject, only='') => `EXISTS (
 SELECT 1 FROM google_device_purchases p LEFT JOIN device_links l ON l.subject=p.subject
 WHERE COALESCE(l.primary_subject,p.subject)=${subject} ${only})`;
const activeStorePurchase = subject => `(${activeAmazonPurchase(subject)} OR ${googlePurchase(subject)})`;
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
  ? `EXISTS (SELECT 1 FROM checkout_orders o JOIN checkout_confirmations c ON c.order_id=o.id
       WHERE o.subject=owner.subject AND o.id=? AND o.state='paid' AND o.manual_hold=0 AND c.sent_at IS NOT NULL)`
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
   AND NOT EXISTS (SELECT 1 FROM device_revocations WHERE subject=owner.subject)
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
   AND NOT EXISTS (SELECT 1 FROM device_revocations WHERE subject IN (owner.subject,target.subject))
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
    if (['/admin','/admin/devices'].includes(url.pathname) && request.method==='GET') return new Response(url.pathname==='/admin' ? adminPage : overviewPage, {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'}});
    if (request.method==='POST' && request.headers.get('Origin') !== url.origin) return json({error:'Ungültiger Ursprung'},403);
    if(url.pathname==='/admin/devices/list' && request.method==='POST') {
     const {offset=0}=await body(request);
     if(!Number.isSafeInteger(offset) || offset<0) return json({error:'Ungültige Seite'},400);
     const enabled=env.CHECKOUT_PURCHASES==='enabled';
     const state=`WITH base AS (
      SELECT d.subject,d.code,d.platform,d.started_at,d.approved_at,r.revoked_at,
       ${enabled?"EXISTS (SELECT 1 FROM checkout_orders WHERE subject=d.subject AND (paid_amount IS NOT NULL OR state='paid'))":'0'} AS bought,
       ${enabled?"EXISTS (SELECT 1 FROM checkout_orders WHERE subject=d.subject AND state='paid' AND manual_hold=0)":'0'} AS dadopay,
       ${activeAmazonPurchase('d.subject')} AS amazon,
       ${googlePurchase('d.subject','AND p.is_test=0')} AS google,
       ${googlePurchase('d.subject','AND p.is_test=1')} AS google_test
      FROM devices d LEFT JOIN device_revocations r ON r.subject=d.subject
      WHERE NOT EXISTS (SELECT 1 FROM device_links WHERE subject=d.subject)
     ), inventory AS (SELECT *,(dadopay OR amazon OR google) AS paid,
      (bought OR amazon OR google OR google_test) AS purchased FROM base)`;
     const totals=await env.DB.prepare(state+` SELECT COUNT(*) AS devices,COUNT(CASE WHEN bought THEN 1 END) AS bought,
       COUNT(CASE WHEN paid AND revoked_at IS NULL THEN 1 END) AS paid,
       COUNT(CASE WHEN approved_at IS NOT NULL AND revoked_at IS NULL AND NOT paid THEN 1 END) AS manual,
       COUNT(CASE WHEN NOT purchased AND approved_at IS NULL AND started_at>0 THEN 1 END) AS trial_only,
       COUNT(CASE WHEN NOT purchased AND approved_at IS NULL AND started_at=0 AND revoked_at IS NULL THEN 1 END) AS registered_only,
       COUNT(CASE WHEN revoked_at IS NOT NULL THEN 1 END) AS revoked FROM inventory`).first();
     const {results}=await env.DB.prepare(state+` SELECT code,platform,started_at,
       CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN paid THEN 'paid'
       WHEN approved_at IS NOT NULL THEN 'manual' WHEN google_test THEN 'store_test' WHEN bought THEN 'inactive'
       WHEN started_at=0 THEN 'registered' WHEN started_at+?>? THEN 'trial' ELSE 'expired' END AS status,
       CASE WHEN dadopay THEN 'dadopay' WHEN google OR google_test THEN 'google' WHEN amazon THEN 'amazon' END AS store,
       (SELECT group_concat(alias.code,',') FROM device_links link JOIN devices alias ON alias.subject=link.subject
        WHERE link.primary_subject=inventory.subject) AS linked_codes
       FROM inventory ORDER BY started_at DESC,code LIMIT 51 OFFSET ?`).bind(TRIAL_SECONDS,clock(),offset).all();
     return json({totals,devices:results.slice(0,50),has_more:results.length>50,purchases_enabled:enabled});
    }
    if (url.pathname==='/admin/lookup' && request.method==='POST') {
     const input=await body(request), q=String(input.query || '').trim().toUpperCase();
     const mac=await macAlias(q);
     const matched=mac
      ? 'SELECT subject FROM aliases WHERE mac_hash=?'
      : 'SELECT subject FROM devices WHERE code=? OR subject=?';
     const paid=env.CHECKOUT_PURCHASES==='enabled'
      ? "EXISTS (SELECT 1 FROM checkout_orders WHERE subject=d.subject AND (state='paid' OR paid_amount IS NOT NULL))"
      : '0';
     const rows=await env.DB.prepare(`WITH matched AS (${matched}), owners AS (
       SELECT DISTINCT COALESCE(link.primary_subject,matched.subject) AS subject
       FROM matched LEFT JOIN device_links link ON link.subject=matched.subject
      ) SELECT d.*, r.revoked_at, r.reason AS revoked_reason, (${paid} OR ${activeStorePurchase('d.subject')}) AS purchased,
       (SELECT group_concat(alias.code, ',') FROM device_links link
        JOIN devices alias ON alias.subject=link.subject WHERE link.primary_subject=d.subject) AS linked_codes
      FROM owners JOIN devices d ON d.subject=owners.subject LEFT JOIN device_revocations r ON r.subject=d.subject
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
       AND NOT EXISTS (SELECT 1 FROM device_revocations WHERE subject IN (pending.subject,active.subject))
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
    if(['/admin/revoke','/admin/reinstate'].includes(url.pathname) && request.method==='POST') {
     const input=await body(request);
     const subject=String(input.subject || ''), reason=String(input.reason || '').trim();
     if(!/^[a-f0-9]{64}$/.test(subject) || reason.length>160) return json({error:'Ungültige Eingabe'},400);
     const revoke=url.pathname==='/admin/revoke', now=clock();
     const paid=env.CHECKOUT_PURCHASES==='enabled'
      ? "OR EXISTS (SELECT 1 FROM checkout_orders WHERE subject=devices.subject AND (state='paid' OR paid_amount IS NOT NULL))"
      : '';
     const [updated]=await env.DB.batch([
      revoke ? env.DB.prepare(`INSERT INTO device_revocations(subject,revoked_at,reason)
        SELECT devices.subject,?,? FROM devices
        WHERE subject=COALESCE((SELECT primary_subject FROM device_links WHERE subject=?),?)
        AND (approved_at IS NOT NULL ${paid} OR ${activeStorePurchase('devices.subject')}) ON CONFLICT(subject) DO NOTHING`).bind(now,reason,subject,subject)
       : env.DB.prepare(`DELETE FROM device_revocations
        WHERE subject=COALESCE((SELECT primary_subject FROM device_links WHERE subject=?),?)`).bind(subject,subject),
      env.DB.prepare(`INSERT INTO audit(at,actor,subject,action,reference)
       SELECT ?,?,COALESCE((SELECT primary_subject FROM device_links WHERE subject=?),?),?,?
       WHERE changes()=1`).bind(now,actor,subject,subject,revoke?'revoke':'reinstate',reason)
     ]);
     return updated.meta.changes===1 ? json({revoked:revoke}) : json({error:'Der Lizenzstatus hat sich bereits geändert oder es liegt keine Freischaltung vor.'},409);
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
   if (url.pathname === '/v1/store/google/ready' && request.method === 'GET' && env.ROLE === 'api') {
    const ready = playStoreReady(env);
    return json({ready}, ready ? 200 : 503);
   }
   if (url.pathname === '/v1/store/google/verify' && request.method === 'POST' && env.ROLE === 'api') {
    const input = await body(request);
    const {status, lease} = await playStoreLease({subject:input?.subject, token:input?.token,
     ip:request.headers.get('CF-Connecting-IP') || 'local'}, env, clock());
    return json(lease ? {license:lease} : {error:'Play-Store-Lizenz nicht bestätigt'}, status);
   }
   if (url.pathname === '/v1/store/amazon/verify' && request.method === 'POST' && env.ROLE === 'api') {
    const input = await body(request);
    const {status, lease, code} = await amazonStoreLease({
     subject:input?.subject, userId:input?.userId, receiptId:input?.receiptId,
     ip:request.headers.get('CF-Connecting-IP') || 'local',
    }, env, clock());
    return json(lease ? {license:lease} : {code}, status);
   }
   const startTrial=url.pathname==='/v1/trial/start', activation=url.pathname==='/v1/license/activation';
   const registration=url.pathname==='/v1/device/register';
   if(!['/v1/license','/v1/trial/start','/v1/license/activation','/v1/device/register'].includes(url.pathname) || request.method!=='POST') return json({error:'Nicht gefunden'},404);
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
   if(registration && !purchasesEnabled) return json({error:'Geräteregistrierung für DadoPay derzeit nicht verfügbar'},503);
   if(startTrial || registration) await env.DB.prepare(`INSERT INTO devices(subject,code,platform,started_at,license_id,registered_at)
     VALUES(?,?,?,?,?,?) ON CONFLICT(subject) DO UPDATE SET started_at=excluded.started_at
     WHERE ? AND devices.started_at=0 AND devices.platform=excluded.platform
     AND NOT EXISTS (SELECT 1 FROM device_links WHERE subject=devices.subject)`)
     .bind(input.subject,code,input.platform,startTrial?now:0,crypto.randomUUID(),now,startTrial?1:0).run();
   const row=await env.DB.prepare(`SELECT device.platform,owner.subject AS owner,owner.started_at,owner.approved_at,owner.license_id,r.revoked_at
    FROM devices device LEFT JOIN device_links link ON link.subject=device.subject
    JOIN devices owner ON owner.subject=COALESCE(link.primary_subject,device.subject)
    LEFT JOIN device_revocations r ON r.subject=owner.subject
    WHERE device.subject=?`).bind(input.subject).first();
   if(!row) return json({code:activation?'NOT_APPROVED':'TRIAL_NOT_STARTED',error:activation?'Noch keine Freischaltung vorhanden.':'Testversion noch nicht gestartet.'},404);
   if(row.platform!==input.platform) return json({error:'Geräteplattform stimmt nicht überein'},400);
   if(row.revoked_at!=null) {
    if(input.revocation_version!==1) return json({code:'REVOKED',error:'Die Freischaltung wurde gesperrt.'},409);
    const claims={v:2,product:PRODUCT,subject:input.subject,platform:row.platform,license_id:row.license_id,
     kind:'revoked',issued_at:now,expires_at:now};
    return json({license:await signLicense(claims,key,env.KEY_ID),server_time:now});
   }
   if(input.mac_hash != null) {
    if(!/^[a-f0-9]{64}$/.test(input.mac_hash)) return json({error:'Ungültige MAC-Kennung'},400);
    await env.DB.prepare('INSERT INTO aliases(mac_hash,subject) VALUES(?,?) ON CONFLICT DO NOTHING').bind(input.mac_hash,input.subject).run();
   }
   if(registration) {
    await env.DB.prepare('UPDATE devices SET checkout_registered_at=COALESCE(checkout_registered_at,?) WHERE subject=?')
     .bind(now,input.subject).run();
    return json({registered:true});
   }
   if(row.approved_at==null && input.purchase_version===2 && purchasesEnabled) {
    const order=await env.DB.prepare(`SELECT o.id,o.state,o.manual_hold,c.sent_at
     FROM checkout_orders o LEFT JOIN checkout_confirmations c ON c.order_id=o.id
     WHERE o.subject=? AND (o.state='paid' OR o.paid_amount IS NOT NULL)
     ORDER BY (o.state='paid' AND o.manual_hold=0 AND c.sent_at IS NOT NULL) DESC, o.updated_at DESC LIMIT 1`).bind(row.owner).first();
    if(order) {
     const expires=now+(order.state==='paid' && !order.manual_hold && order.sent_at!=null ? PURCHASE_SECONDS : 0);
     const claims={v:2,product:PRODUCT,subject:input.subject,platform:row.platform,license_id:order.id,kind:'purchase',issued_at:now,expires_at:expires};
     return json({license:await signLicense(claims,key,env.KEY_ID),server_time:now});
    }
   }
   if(activation && row.approved_at==null) return json({code:'NOT_APPROVED',error:'Noch keine Freischaltung vorhanden.'},409);
   if(row.approved_at==null && row.started_at===0) return json({code:'TRIAL_NOT_STARTED',error:'Testversion noch nicht gestartet.'},404);
   const claims={v:1,product:PRODUCT,subject:input.subject,platform:row.platform,license_id:row.license_id,kind:row.approved_at==null?'trial':'permanent',issued_at:now,started_at:row.started_at,expires_at:row.approved_at==null?row.started_at+TRIAL_SECONDS:null};
   return json({license:await signLicense(claims,key,env.KEY_ID),server_time:now});
  } catch(error) {
   // Never return DB/key/account details or echo identifiers to an unauthenticated caller.
   return json({error: error instanceof SyntaxError || error instanceof RangeError ? 'Ungültige Anfrage' : 'Lizenzdienst vorübergehend nicht verfügbar'},error instanceof SyntaxError || error instanceof RangeError?400:503);
  }
 };
}
export default {fetch:createHandler()};
