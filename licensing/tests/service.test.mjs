import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHandler} from '../worker.mjs';
import {fingerprint,macAlias,verifyLicense,TRIAL_SECONDS,statusText,deviceCode} from '../shared/protocol.mjs';

function database(checkout = true) {
 const db=new DatabaseSync(':memory:');
 const migrations=new URL('../migrations/',import.meta.url);
 for(const name of readdirSync(migrations).sort()) db.exec(readFileSync(new URL(name,migrations),'utf8'));
 if(checkout) db.exec(readFileSync(new URL('../checkout/schema.sql',import.meta.url),'utf8'));
 const prepare=(sql,values=[])=>({bind:(...v)=>prepare(sql,v),first:async()=>db.prepare(sql).get(...values)||null,all:async()=>({results:db.prepare(sql).all(...values)}),run:async()=>db.prepare(sql).run(...values),sql,values});
 return {prepare, batch:async statements=>{db.exec('BEGIN');try{const r=statements.map(s=>({meta:db.prepare(s.sql).run(...s.values)}));db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
async function setup() {
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const privateKey=await crypto.subtle.exportKey('jwk',pair.privateKey),publicKey=await crypto.subtle.exportKey('jwk',pair.publicKey);
 const env={DB:database(),SIGNING_JWK:JSON.stringify(privateKey),KEY_ID:'test'};
 let now=1800000000;
 const handler=createHandler({clock:()=>now,authenticate:async r=>r.headers.get('X-Test-Admin')==='yes'?'owner@example.invalid':null});
 const post=(path,data,admin=false)=>handler(new Request('https://licenses.example'+path,{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://licenses.example',...(admin?{'X-Test-Admin':'yes'}:{})},body:JSON.stringify(data)}),env);
 return {env,post,keys:{test:publicKey},setTime:t=>now=t,getTime:()=>now};
}
test('server owns trial start; reinstall cannot renew; admin activation creates non-expiring device license',async()=>{
 const s=await setup(),subject=await fingerprint('samsung','fixture-duid');
 const input={subject,platform:'samsung',mac_hash:await macAlias('AA-BB-CC-DD-EE-10'),started_at:9999999999,paid:true};
 let r=await s.post('/v1/trial/start',input);assert.equal(r.status,200);
 let c=await verifyLicense((await r.json()).license,s.keys,subject,'samsung',s.getTime());
 assert.equal(c.kind,'trial');assert.equal(c.started_at,s.getTime());assert.equal(c.expires_at,c.started_at+TRIAL_SECONDS);
 const started=c.started_at;s.setTime(started+TRIAL_SECONDS);
 c=await verifyLicense((await (await s.post('/v1/license',input)).json()).license,s.keys,subject,'samsung',s.getTime());
 assert.equal(c.started_at,started);assert.equal(c.expired,true);assert.equal(statusText(c,s.getTime()),'Testzeit abgelaufen');
 assert.equal((await s.post('/admin/approve',{subject})).status,403);
 const lookup=await (await s.post('/admin/lookup',{query:'aa:bb:cc:dd:ee:10'},true)).json();
 assert.equal(lookup.devices[0].code,deviceCode(subject));
 assert.equal((await s.post('/admin/approve',{subject,reference:'manual fixture'},true)).status,200);
 const token=(await (await s.post('/v1/license',input)).json()).license;
 c=await verifyLicense(token,s.keys,subject,'samsung',s.getTime()+20*365*86400);
 assert.equal(c.kind,'permanent');assert.equal(c.expires_at,null);assert.equal(statusText(c,s.getTime()),'Unlimited');
 await assert.rejects(()=>verifyLicense(token,s.keys,awaitableSubject,'samsung',s.getTime()));
 const parts=token.split('.');parts[1]=parts[1].slice(0,-1)+(parts[1].endsWith('A')?'B':'A');
 await assert.rejects(()=>verifyLicense(parts.join('.'),s.keys,subject,'samsung',s.getTime()));
});
const awaitableSubject='a'.repeat(64);

function amazonFixture(t, s) {
 const sku='com.tarik.dadoplayer.tv.unlock';
 const userId='amazon-fixture-user', receiptId='test/receipt=1';
 const result={receiptId,productId:sku,productType:'ENTITLED',purchaseDate:1799999999000,cancelDate:null};
 let respond=()=>Response.json(result);
 let calls=0;
 t.mock.method(globalThis,'fetch',async (request, options)=>{
  const url=new URL(request);
  assert.equal(url.origin,'https://appstore-sdk.amazon.com');
  const prefix=s.env.AMAZON_IAP_RVS_ENV==='sandbox'?'/sandbox':'';
  assert.ok(url.pathname.startsWith(prefix+'/version/1.0/verifyReceiptId/developer/'));
  assert.ok(url.pathname.endsWith('/user/'+userId+'/receiptId/'+encodeURIComponent(receiptId)));
  assert.equal(options.redirect,'manual'); // Workers reject "error"
  calls++;
  return respond();
 });
 Object.assign(s.env,{ROLE:'api', AMAZON_STORE_PURCHASES:'enabled', AMAZON_IAP_SHARED_SECRET:'fixture'});
 const verify=(subject, extra={})=>s.post('/v1/store/amazon/verify',{subject,userId,receiptId,...extra});
 return {verify, result, reply:fn=>{respond=fn;}, calls:()=>calls};
}

test('Amazon signs a verified entitlement for each device that restores the purchase',async t=>{
 const s=await setup(), amazon=amazonFixture(t,s);
 const first=await fingerprint('android-tv','fire-fixture'), second=await fingerprint('android-tv','replacement');
 const responses=await Promise.all([amazon.verify(first),amazon.verify(second)]);
 const [initial, restored]=await Promise.all(responses.map(async (response,i)=>{
  assert.equal(response.status,200);
  return verifyLicense((await response.json()).license,s.keys,i===0?first:second,'android-tv',s.getTime(),true);
 }));
 assert.equal(initial.kind,'purchase');
 assert.equal(initial.store,'amazon');
 assert.equal(initial.license_id,restored.license_id);
 assert.notEqual(initial.subject,restored.subject);
 assert.equal((await s.post('/v1/license/activation',{subject:first,platform:'android-tv'})).status,409);
 s.env.ROLE='admin';
 assert.equal((await s.post('/admin/revoke',{subject:first,reason:'fixture'},true)).status,200);
 s.env.ROLE='api';
 const blocked=await amazon.verify(first);
 assert.equal(blocked.status,403);
 assert.equal((await blocked.json()).code,'DEVICE_REVOKED');
 assert.equal((await amazon.verify(second)).status,200);
});

test('Amazon refunds invalidate the paid receipt for all devices and preserve manual approval',async t=>{
 const s=await setup(), amazon=amazonFixture(t,s);
 const subject=await fingerprint('android-tv','refund'), other=await fingerprint('android-tv','another-fire');
 assert.equal((await amazon.verify(subject)).status,200);
 assert.equal((await amazon.verify(other)).status,200);
 s.env.ROLE='admin';
 assert.equal((await s.post('/admin/approve',{subject},true)).status,200);
 s.env.ROLE='api';
 amazon.result.cancelDate=1800000010000;
 assert.equal((await amazon.verify(subject)).status,410);
 amazon.reply(()=>{throw Error('network outage');});
 assert.equal((await amazon.verify(other)).status,410);
 const manual=await s.post('/v1/license/activation',{subject,platform:'android-tv'});
 assert.equal((await verifyLicense((await manual.json()).license,s.keys,subject,'android-tv',s.getTime(),true)).kind,'permanent');
});

test('Amazon rejects foreign receipts, unexpected products and canceled RVS responses',async t=>{
 const s=await setup(), amazon=amazonFixture(t,s), subject=await fingerprint('android-tv','foreign');
 s.env.AMAZON_IAP_RVS_ENV='sandbox';
 amazon.reply(()=>new Response(null,{status:497}));
 assert.equal((await amazon.verify(subject)).status,403);
 amazon.reply(()=>Response.json({...amazon.result, productId:'other.sku'}));
 assert.equal((await amazon.verify(subject)).status,403);
 amazon.reply(()=>Response.json({...amazon.result, receiptId:'foreign'}));
 assert.equal((await amazon.verify(subject)).status,403);
 amazon.reply(()=>Response.json({...amazon.result, productType:'CONSUMABLE'}));
 assert.equal((await amazon.verify(subject)).status,403);
 assert.equal(await s.env.DB.prepare('SELECT * FROM devices WHERE subject=?').bind(subject).first(),null);
 amazon.reply(()=>new Response(null,{status:410}));
 assert.equal((await amazon.verify(subject)).status,410);
});

test('Amazon gating and rate limits fail closed, and an RVS outage can be retried',async t=>{
 const s=await setup(), amazon=amazonFixture(t,s), subject=await fingerprint('android-tv','offline');
 s.env.AMAZON_STORE_PURCHASES='disabled';
 assert.equal((await amazon.verify(subject)).status,503);
 assert.equal(amazon.calls(),0);
 s.env.AMAZON_STORE_PURCHASES='enabled';
 amazon.reply(()=>{throw Error('network outage');});
 const offline=await amazon.verify(subject);
 assert.equal(offline.status,503);
 assert.ok(!(await offline.text()).includes('network outage'));
 assert.equal(await s.env.DB.prepare('SELECT * FROM devices WHERE subject=?').bind(subject).first(),null);
 amazon.reply(()=>Response.json(amazon.result));
 assert.equal((await amazon.verify(subject)).status,200);
 for(let i=2;i<20;i++) assert.equal((await amazon.verify(subject)).status,200);
 assert.equal((await amazon.verify(subject)).status,429);
 assert.equal(amazon.calls(),20);
});

test('confirmed MAC duplicates share one license without changing the signed device ID',async()=>{
 const s=await setup(),query='00:11:22:33:44:55',mac_hash=await macAlias(query);
 const make=async (platform,key)=>({subject:await fingerprint(platform,key),platform,mac_hash});
 const original=await make('windows','original'),replacement=await make('windows','replacement');
 const otherPlatform=await make('android','different-device');
 for(const input of [original,replacement,otherPlatform]) {
  assert.equal((await s.post('/v1/trial/start',input)).status,200);
  s.setTime(s.getTime()+10);
 }
 assert.equal((await s.post('/admin/approve',{subject:original.subject,reference:'existing-payment'},true)).status,200);
 const getClaims=async input=>{
  const response=await s.post('/v1/license/activation',input);
  assert.equal(response.status,200);
  return verifyLicense((await response.json()).license,s.keys,input.subject,input.platform,s.getTime());
 };
 const before=await getClaims(original);
 assert.equal((await s.post('/v1/license/activation',replacement)).status,409);
 const link={source:original.subject,target:replacement.subject,query};
 assert.equal((await s.post('/admin/link',link)).status,403);
 assert.equal((await s.post('/admin/link',{...link,target:otherPlatform.subject},true)).status,409);
 assert.equal((await s.post('/admin/link',{...link,query:'00:11:22:33:44:56'},true)).status,409);
 const results=await Promise.all([s.post('/admin/link',link,true),s.post('/admin/link',link,true)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const claims=await getClaims({subject:replacement.subject,platform:replacement.platform});
 assert.equal(claims.kind,'permanent');assert.equal(claims.license_id,before.license_id);
 assert.equal(claims.started_at,before.started_at);
 assert.equal((await getClaims(original)).license_id,before.license_id);
 assert.equal((await s.post('/v1/license/activation',otherPlatform)).status,409);
 const {devices}=await (await s.post('/admin/lookup',{query},true)).json();
 assert.equal(devices.length,2);
 assert.equal(devices[0].linked_codes,deviceCode(replacement.subject));
 const lookup=await (await s.post('/admin/lookup',{query:deviceCode(replacement.subject)},true)).json();
 assert.equal(lookup.devices[0].subject,original.subject);
 assert.equal(lookup.devices[0].reference,'existing-payment');
 const {count}=await s.env.DB.prepare("SELECT COUNT(*) AS count FROM audit WHERE action='link-device'").first();
 assert.equal(count,1);
});

test('a saved signed permanent license automatically links a new same-platform ID, a MAC alone does not',async()=>{
 const s=await setup(), mac_hash=await macAlias('00:11:22:33:44:55');
 const original={subject:await fingerprint('windows','original'),platform:'windows',mac_hash};
 const update={...original,subject:await fingerprint('windows','new')};
 const third={...original,subject:await fingerprint('windows','unrelated')};
 await s.post('/v1/trial/start',original);
 await s.post('/admin/approve',{subject:original.subject},true);
 const {license}=await (await s.post('/v1/license/activation',original)).json();
 assert.equal((await s.post('/v1/license/activation',update)).status,404);
 assert.equal((await s.post('/v1/license/activation',{...update,mac_hash:'a'.repeat(64),previous_license:license})).status,404);
 const linked=await s.post('/v1/license/activation',{...update,previous_license:license});
 assert.equal(linked.status,200);
 const claims=await verifyLicense((await linked.json()).license,s.keys,update.subject,'windows',s.getTime());
 const previous=await verifyLicense(license,s.keys,original.subject,'windows',s.getTime());
 assert.equal(claims.license_id,previous.license_id);
 assert.equal((await s.post('/v1/license/activation',third)).status,404);
});

test('two approved records can be combined and an admin can block automatic relinking',async()=>{
 const s=await setup(),query='00:11:22:33:44:55',mac_hash=await macAlias(query);
 const original={subject:await fingerprint('windows','approved-old'),platform:'windows',mac_hash};
 const update={...original,subject:await fingerprint('windows','approved-new')};
 for(const [input,reference] of [[original,'old purchase'],[update,'second approval']]){
  await s.post('/v1/trial/start',input);
  assert.equal((await s.post('/admin/approve',{subject:input.subject,reference},true)).status,200);
 }
 const {license}=await (await s.post('/v1/license/activation',original)).json();
 assert.equal((await s.post('/admin/link',{source:original.subject,target:update.subject,query},true)).status,200);
 const linked=await (await s.post('/admin/lookup',{query},true)).json();
 assert.equal(linked.devices.length,1);
 assert.equal(linked.devices[0].linked_codes,deviceCode(update.subject));
 const unlink={source:original.subject,code:deviceCode(update.subject)};
 assert.equal((await s.post('/admin/unlink',unlink)).status,403);
 assert.equal((await s.post('/admin/unlink',unlink,true)).status,200);
 assert.equal((await s.post('/admin/unlink',unlink,true)).status,409);
 assert.equal((await s.post('/v1/license/activation',{...update,previous_license:license})).status,200);
 const restored=await (await s.post('/admin/lookup',{query},true)).json();
 assert.equal(restored.devices.length,2);
 assert.equal(restored.devices.find(d=>d.subject===update.subject).reference,'second approval');
});

test('one revocation blocks both linked IDs and the overview counts the device once',async()=>{
 const s=await setup(),query='00:11:22:33:44:55',mac_hash=await macAlias(query);
 const original={subject:await fingerprint('windows','revoke-old'),platform:'windows',mac_hash,revocation_version:1};
 const update={...original,subject:await fingerprint('windows','revoke-new')};
 const trial={subject:await fingerprint('android','trial-only'),platform:'android'};
 for(const identity of [original,update,trial]) await s.post('/v1/trial/start',identity);
 await s.post('/admin/approve',{subject:original.subject},true);
 assert.equal((await s.post('/admin/link',{source:original.subject,target:update.subject,query},true)).status,200);
 const overview=async()=>await (await s.post('/admin/devices/list',{},true)).json();
 assert.equal((await s.post('/admin/devices/list',{})).status,403);
 assert.deepEqual((await overview()).totals,{devices:2,bought:0,paid:0,manual:1,trial_only:1,registered_only:0,revoked:0});
 assert.equal((await s.post('/admin/revoke',{subject:trial.subject},true)).status,409);
 assert.equal((await s.post('/admin/revoke',{subject:update.subject,reason:'Refund checked'},true)).status,200);
 for(const identity of [original,update]){
  const result=await s.post('/v1/license',identity);
  assert.equal(result.status,200);
  const claims=await verifyLicense((await result.json()).license,s.keys,identity.subject,'windows',s.getTime(),true);
  assert.equal(claims.kind,'revoked');
  assert.equal(claims.expired,true);
 }
 assert.equal((await s.post('/v1/license/activation',{...original,revocation_version:undefined})).status,409);
 assert.deepEqual((await overview()).totals,{devices:2,bought:0,paid:0,manual:0,trial_only:1,registered_only:0,revoked:1});
 assert.equal((await s.post('/admin/reinstate',{subject:update.subject},true)).status,200);
 assert.equal((await s.post('/v1/license/activation',update)).status,200);
 assert.deepEqual((await overview()).totals,{devices:2,bought:0,paid:0,manual:1,trial_only:1,registered_only:0,revoked:0});
});

test('purchase-capable clients receive a signed lease only for confirmed orders and a signed expiry after refund',async()=>{
 const s=await setup(), subject=await fingerprint('windows','purchase-fixture');
 const input={subject,platform:'windows',purchase_version:2};
 s.env.CHECKOUT_PURCHASES='enabled';
 await s.post('/v1/trial/start',input);
 const db=s.env.DB;
 await db.prepare("INSERT INTO checkout_devices VALUES(?,?,?,'fixture')").bind(subject,deviceCode(subject),'windows').run();
 await db.prepare("INSERT INTO checkout_orders(id,subject,amount,currency,created_at,updated_at) VALUES('purchase',?,1000,'eur',1,1)").bind(subject).run();
 assert.equal((await s.post('/v1/license/activation',input)).status,409);
 await db.prepare("UPDATE checkout_orders SET state='paid',paid_amount=1000 WHERE subject=?").bind(subject).run();
 assert.equal((await s.post('/v1/license/activation',{subject,platform:'windows'})).status,409);
 const verify=async ()=>{
  const response=await s.post('/v1/license/activation',input);
  assert.equal(response.status,200);
  return verifyLicense((await response.json()).license,s.keys,subject,'windows',s.getTime(),true);
 };
 let claim=await verify();
 assert.equal(claim.expired,true);
 await db.prepare("INSERT INTO checkout_confirmations(order_id,email,message,created_at,sent_at) VALUES('purchase','test@example.invalid','test',?,?)")
  .bind(s.getTime(),s.getTime()).run();
 claim=await verify();
 assert.equal(claim.kind,'purchase');
 assert.equal(claim.expires_at,s.getTime()+604800);
 assert.equal(claim.expired,false);
 const mac_hash=await macAlias('00:11:22:33:44:55');
 const paid=await (await s.post('/v1/license/activation',{...input,mac_hash})).json();
 const replacement={...input,subject:await fingerprint('windows','replacement-purchase'),mac_hash,previous_license:paid.license};
 const restored=await s.post('/v1/license/activation',replacement);
 assert.equal(restored.status,200);
 const restoredClaim=await verifyLicense((await restored.json()).license,s.keys,replacement.subject,'windows',s.getTime(),true);
 assert.equal(restoredClaim.license_id,claim.license_id);
 await db.prepare("UPDATE checkout_orders SET state='refunded' WHERE subject=?").bind(subject).run();
 claim=await verify();
 assert.equal(claim.expired,true);
 const refunded=await s.post('/v1/license/activation',replacement);
 const refundedClaim=await verifyLicense((await refunded.json()).license,s.keys,replacement.subject,'windows',s.getTime(),true);
 assert.equal(refundedClaim.expired,true);
});

test('only explicit trial start creates a trial; activation never returns a trial on Android, Windows, Samsung or LG',async()=>{
 for(const platform of ['android','windows','samsung','lg','android-tv']) {
  const s=await setup(),subject=await fingerprint(platform,'explicit-start-only'),input={subject,platform};
  assert.equal((await s.post('/v1/license',input)).status,404);
  let r=await s.post('/v1/license/activation',input);
  assert.equal(r.status,404);assert.equal((await r.json()).code,'NOT_APPROVED');
  assert.equal((await s.env.DB.prepare('SELECT COUNT(*) AS count FROM devices').first()).count,0);
  r=await s.post('/v1/trial/start',input);assert.equal(r.status,200);
  const trial=await verifyLicense((await r.json()).license,s.keys,subject,platform,s.getTime());
  assert.equal(trial.kind,'trial');const started=trial.started_at;
  s.setTime(started+1234);
  r=await s.post('/v1/license/activation',input);assert.equal(r.status,409);
  const rejected=await r.json();assert.equal(rejected.code,'NOT_APPROVED');assert.equal(rejected.license,undefined);
  r=await s.post('/v1/trial/start',input);
  const repeated=await verifyLicense((await r.json()).license,s.keys,subject,platform,s.getTime());
  assert.equal(repeated.started_at,started);assert.equal(repeated.expires_at,started+TRIAL_SECONDS);
  s.setTime(started+TRIAL_SECONDS);
  const expired=await verifyLicense((await (await s.post('/v1/license',input)).json()).license,s.keys,subject,platform,s.getTime());
  assert.equal(expired.expired,true);
  assert.equal((await s.post('/admin/approve',{subject},true)).status,200);
  r=await s.post('/v1/license/activation',input);assert.equal(r.status,200);
  const paid=await verifyLicense((await r.json()).license,s.keys,subject,platform,s.getTime());
  assert.equal(paid.kind,'permanent');assert.equal(paid.expires_at,null);
 }
});
test('unknown admin, CSRF, malformed devices and flooding fail closed',async()=>{
 const s=await setup();
 assert.equal((await s.post('/admin/lookup',{query:'anything'})).status,403);
 const subject=await fingerprint('windows','fixture-machine');
 assert.equal((await s.post('/v1/license',{subject:'invalid',platform:'windows'})).status,400);
 const r=await createHandler({authenticate:async()=> 'owner'})(new Request('https://licenses.example/admin/approve',{method:'POST',body:JSON.stringify({subject})}),s.env);
 assert.equal(r.status,403);
 for(let i=0;i<30;i++) assert.equal((await s.post(i===0?'/v1/trial/start':'/v1/license',{subject,platform:'windows'})).status,200);
 assert.equal((await s.post('/v1/license',{subject,platform:'windows'})).status,429);
});
test('trial boundary and wrong platform/key do not unlock',async()=>{
 const s=await setup(),subject=await fingerprint('samsung','clock');
 const token=(await (await s.post('/v1/trial/start',{subject,platform:'samsung'})).json()).license;
 let c=await verifyLicense(token,s.keys,subject,'samsung',s.getTime()+TRIAL_SECONDS-1);assert.equal(c.expired,false);
 c=await verifyLicense(token,s.keys,subject,'samsung',s.getTime()+TRIAL_SECONDS);assert.equal(c.expired,true);
 await assert.rejects(()=>verifyLicense(token,s.keys,subject,'windows',s.getTime()));
 await assert.rejects(()=>verifyLicense(token,{},subject,'samsung',s.getTime()));
});
test('public API and private admin worker remain separated',async()=>{
 const s=await setup();s.env.ROLE='api';
 assert.equal((await s.post('/admin/lookup',{query:'anything'},true)).status,403);
 s.env.ROLE='admin';
 assert.equal((await s.post('/v1/license',{subject:'a'.repeat(64),platform:'samsung'})).status,404);
 assert.equal((await s.post('/admin/lookup',{query:'anything'},true)).status,200);
});
test('platform Access identity is checked against owner; arbitrary email headers do not authorize',async()=>{
 const s=await setup();s.env.ROLE='admin';s.env.ADMIN_EMAIL='owner@example.invalid';
 const handler=createHandler();const request=new Request('https://admin.example/admin');
 assert.equal((await handler(request,s.env,{access:{getIdentity:async()=>({email:'owner@example.invalid'})}})).status,200);
 assert.equal((await handler(request,s.env,{access:{getIdentity:async()=>({email:'someone@example.invalid'})}})).status,403);
 assert.equal((await handler(new Request(request,{headers:{'Cf-Access-Authenticated-User-Email':'owner@example.invalid'}}),s.env)).status,403);
});

test('checkout registration preserves the explicit start of a seven-day trial', async () => {
 const s=await setup();
 const subject=await fingerprint('windows','checkout-registration');
 const input={subject,platform:'windows',purchase_version:2};
 assert.equal((await s.post('/v1/device/register',input)).status,503);
 s.env.CHECKOUT_PURCHASES='enabled';
 assert.deepEqual(await (await s.post('/v1/device/register',input)).json(),{registered:true});
 const registration=(await s.env.DB.prepare('SELECT started_at,registered_at FROM devices WHERE subject=?').bind(subject).first());
 assert.equal(registration.started_at,0);
 assert.equal(registration.registered_at,s.getTime());
 assert.equal((await s.post('/v1/license',input)).status,404);
 s.setTime(s.getTime()+600);
 const trial=await verifyLicense((await (await s.post('/v1/trial/start',input)).json()).license,s.keys,subject,'windows',s.getTime());
 assert.equal(trial.started_at,s.getTime());
 assert.deepEqual(await (await s.post('/v1/device/register',input)).json(),{registered:true});
 s.setTime(s.getTime()+600);
 const same=await verifyLicense((await (await s.post('/v1/trial/start',input)).json()).license,s.keys,subject,'windows',s.getTime());
 assert.equal(same.started_at,trial.started_at);
});

test('Google Play restores with only licensing migrations and respects linked revocation', async () => {
 const {playStoreLease}=await import('../google-play.mjs');
 const s=await setup();
 Object.assign(s.env,{PLAY_STORE_PURCHASES:'enabled',GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL:'fixture@example.invalid',GOOGLE_PLAY_SERVICE_ACCOUNT_KEY:'fixture'});
 const owner=await fingerprint('android','primary'), subject=await fingerprint('android','replacement');
 const verify=async()=>({orderId:'TEST-ORDER'});
 const restore=()=>playStoreLease({subject,token:'google-fixture-purchase',ip:'local'},s.env,s.getTime(),verify);
 for(const device of [owner,subject]) await s.post('/v1/trial/start',{subject:device,platform:'android'});
 await s.env.DB.prepare('INSERT INTO device_links(subject,primary_subject) VALUES(?,?)').bind(subject,owner).run();
 await s.env.DB.prepare('INSERT INTO device_revocations(subject,revoked_at,reason) VALUES(?,?,?)').bind(owner,s.getTime(),'fixture').run();
 const revoked=await restore();
 s.env.DB=database(false);
 const restored=await restore();
 assert.equal(revoked.status,403);
 assert.equal(restored.status,200);
});

test('Google Play issues device-scoped leases only for verified purchases', async () => {
 const {playStoreLease}=await import('../google-play.mjs');
 const s=await setup();
 const subject=await fingerprint('android','store-device');
 const input={subject,token:'google-fixture-purchase',ip:'127.0.0.1'};
 assert.equal((await playStoreLease(input,s.env,s.getTime())).status,503);
 Object.assign(s.env,{PLAY_STORE_PURCHASES:'enabled',GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL:'fixture@example.invalid',GOOGLE_PLAY_SERVICE_ACCOUNT_KEY:'fixture'});
 assert.equal((await playStoreLease(input,s.env,s.getTime(),async()=>null)).status,403);
 const verified=await playStoreLease(input,s.env,s.getTime(),async()=>({orderId:'TEST-ORDER'}));
 assert.equal(verified.status,200);
 const claims=await verifyLicense(verified.lease,s.keys,subject,'android',s.getTime(),true);
 assert.equal(claims.kind,'purchase');
 assert.equal(claims.expires_at-s.getTime(),TRIAL_SECONDS);
 const other=await fingerprint('android','other-store-device');
 await assert.rejects(verifyLicense(verified.lease,s.keys,other,'android',s.getTime(),true));
});

test('the overview shows Google Play and Amazon purchases instead of the trial',async t=>{
 const {playStoreLease}=await import('../google-play.mjs');
 const s=await setup(), subject=await fingerprint('android','buyer'), now=s.getTime();
 const list=async()=>(await s.post('/admin/devices/list',{},true)).json();
 assert.equal((await s.post('/v1/trial/start',{subject,platform:'android'})).status,200);
 assert.equal((await list()).devices[0].status,'trial');
 Object.assign(s.env,{PLAY_STORE_PURCHASES:'enabled',GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL:'fixture@example.invalid',GOOGLE_PLAY_SERVICE_ACCOUNT_KEY:'fixture'});
 const verify=(target,purchase,token='google-fixture-purchase')=>playStoreLease({subject:target,token,ip:'127.0.0.1'},s.env,now,async()=>purchase);
 assert.equal((await verify(subject,{orderId:'A',testPurchaseContext:{}})).status,200);
 let view=await list();
 assert.deepEqual([view.devices[0].status,view.devices[0].store],['store_test','google']);
 assert.equal(view.totals.paid,0);assert.equal(view.totals.trial_only,0);
 await verify(subject,{orderId:'A'});view=await list();
 assert.deepEqual([view.devices[0].status,view.devices[0].store],['paid','google']);
 assert.equal(view.totals.paid,1);
 const found=await (await s.post('/admin/lookup',{query:deviceCode(subject)},true)).json();
 assert.equal(Boolean(found.devices[0].purchased),true);
 // A refund removes it again.
 assert.equal((await verify(subject,null)).status,403);
 assert.equal((await list()).devices[0].status,'trial');
 // A purchase without any earlier trial is listed as well.
 const fresh=await fingerprint('android','fresh');
 await verify(fresh,{orderId:'B'},'google-fixture-second');
 assert.equal((await list()).devices.find(d=>d.code===deviceCode(fresh)).status,'paid');
 // Bookkeeping problems never cost the customer the unlock.
 const batch=s.env.DB.batch;s.env.DB.batch=async()=>{throw Error('offline');};
 t.mock.method(console,'error',()=>{});
 assert.equal((await verify(subject,{orderId:'A'})).status,200);
 s.env.DB.batch=batch;
 const amazon=amazonFixture(t,s), fire=await fingerprint('android-tv','fire');
 assert.equal((await amazon.verify(fire)).status,200);
 delete s.env.ROLE;
 const row=(await list()).devices.find(d=>d.code===deviceCode(fire));
 assert.deepEqual([row.status,row.store],['paid','amazon']);
});
