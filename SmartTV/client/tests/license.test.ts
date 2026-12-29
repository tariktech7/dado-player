import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LicenseClient} from '../src/licensing';
import {fingerprint,deviceCode,signLicense,TRIAL_SECONDS,type LegacyClaims} from '../../../licensing/shared/protocol.mjs';

async function fixture(t:any,kind:'trial'|'permanent',saved=true,platform:'samsung'|'android-tv'='samsung',legacy=false){
 const hardwareId='e3c33a82f87ac165', legacyId='6f1e2d3c-4b5a-4978-8796-a5b4c3d2e1f0';
 const id=platform==='android-tv'?hardwareId:'TV-test-only';
 const now=Math.floor(Date.now()/1000), subject=await fingerprint(legacy?'android-tv':platform,legacy?legacyId:id);
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const pub=await crypto.subtle.exportKey('jwk',pair.publicKey),secret=await crypto.subtle.exportKey('jwk',pair.privateKey);
 const claims:LegacyClaims={v:1,product:'dado-player',platform:legacy?'samsung':platform,subject,kind,issued_at:now,started_at:now,expires_at:kind==='trial'?now+TRIAL_SECONDS:null,license_id:'test-license'};
 const token=await signLicense(claims,secret,'test');
 const values=new Map<string,string>();if(saved)values.set('dado.license.v1',JSON.stringify({token,high:now,lastCheck:now}));
 if(legacy)values.set('dado.preview-device',legacyId);
 const prior={window:globalThis.window,document:globalThis.document,localStorage:globalThis.localStorage,fetch:globalThis.fetch};
 const win=new EventTarget() as any;
 if(platform==='android-tv')win.DadoGoogleTv={postMessage(){}};
 else win.webapis={productinfo:{getDuid:()=>id},network:{getMac:()=> 'aa:bb:cc:dd:ee:10'},avplay:{}};
 const requests:unknown[]=[];
 Object.assign(globalThis,{window:win,document:new EventTarget(),localStorage:{getItem:(key:string)=>values.get(key)||null,setItem:(key:string,value:string)=>values.set(key,value)}});
 let calls=0;const paths:string[]=[];
 let approved=kind==='permanent';
 globalThis.fetch=async(input,options)=>{
  if(String(input).endsWith('/device-identity.json'))return Response.json({id,mac:'AA:BB:CC:DD:EE:10'});
  calls++;const path=new URL(String(input)).pathname;paths.push(path);
  const request=JSON.parse(String(options?.body));
  requests.push(request);
  if(request.subject!==claims.subject || request.platform!==claims.platform){
   return Response.json({code:path.endsWith('/activation')?'NOT_APPROVED':'TRIAL_NOT_STARTED'},{status:404});
  }
  if(path.endsWith('/activation')&&!approved)return Response.json({code:'NOT_APPROVED'},{status:404});
  const license=approved&&kind==='trial'?await signLicense({...claims,kind:'permanent',expires_at:null},secret,'test'):token;
  return Response.json({license,server_time:now});
 };
 const clients=new Set<LicenseClient>();
 const create=(checkManualRevocations=false)=>{
  const instance=new LicenseClient({enabled:true,checkManualRevocations,apiUrl:'https://licenses.example',keys:{test:pub}});
  clients.add(instance);
  return instance;
 };
 const client=create();
 t.after(()=>{for(const instance of clients) instance.dispose();Object.assign(globalThis,prior);});
 return {client,values,claims,now,calls:()=>calls,win,paths,requests,create,approve:()=>{approved=true;},token,
  purchase:(end:number)=>signLicense({v:2,kind:'purchase',product:claims.product,platform:claims.platform,subject,
   issued_at:now,expires_at:end,license_id:'test-purchase'},secret,'test'),
  revoke:()=>signLicense({v:2,kind:'revoked',product:claims.product,platform:claims.platform,subject,
   issued_at:now,expires_at:now,license_id:claims.license_id},secret,'test')};
}
test('a configured client rechecks a cached manual license and keeps the signed revocation offline',async t=>{
 const f=await fixture(t,'permanent');
 const revoked=await f.revoke();
 globalThis.fetch=async()=>Response.json({license:revoked});
 const client=f.create(true);await client.init();
 assert.equal(client.state.text,'Freischaltung gesperrt');
 assert.equal(client.state.allowed,false);
 client.dispose();
 globalThis.fetch=async()=>{throw Error('offline');};
 const restarted=f.create(true);await restarted.init();
 assert.equal(restarted.state.allowed,false);
 globalThis.fetch=async()=>Response.json({license:f.token});
 await restarted.refresh();
 assert.equal(restarted.state.allowed,true);
});
test('a checkout license survives an offline restart and a signed refund removes access',async t=>{
 const f=await fixture(t,'trial',false);
 const paid=await f.purchase(f.now+604800), refunded=await f.purchase(f.now);
 globalThis.fetch=async input=>String(input).endsWith('/device-identity.json')
  ? Response.json({id:'TV-test-only',mac:'AA:BB:CC:DD:EE:10'}) : Response.json({license:paid});
 await f.client.init();
 assert.equal(f.client.state.claims?.kind,'purchase');
 assert.equal(f.client.state.allowed,true);
 f.client.dispose();
 globalThis.fetch=async()=>{throw Error('offline');};
 const restarted=f.create();await restarted.init();
 assert.equal(restarted.state.allowed,true);
 globalThis.fetch=async()=>Response.json({license:refunded});
 await restarted.refresh();
 assert.equal(restarted.state.text,'Kauflizenz derzeit inaktiv');
 assert.equal(restarted.state.allowed,false);
});
test('verified checkout and refund take effect even if local storage is full',async t=>{
 const f=await fixture(t,'trial',false);
 await f.client.init();
 const paid=await f.purchase(f.now+604800), refunded=await f.purchase(f.now);
 globalThis.localStorage.setItem=()=>{throw Error('quota');};
 globalThis.fetch=async()=>Response.json({license:paid});
 await f.client.refresh();
 assert.equal(f.client.state.allowed,true);
 assert.match(f.client.state.error,/Lizenzspeicher/);
 globalThis.fetch=async()=>Response.json({license:refunded});
 await f.client.refresh();
 assert.equal(f.client.state.allowed,false);
});
test('a signed purchase remains active during a 500 and ignores a trial fallback',async t=>{
 const f=await fixture(t,'trial',false);
 const paid=await f.purchase(f.now+604800);
 globalThis.fetch=async()=>Response.json({license:paid});
 await f.client.init();
 assert.equal(f.client.state.allowed,true);
 globalThis.fetch=async()=>Response.json({},{status:500});
 await f.client.refresh();
 assert.equal(f.client.state.allowed,true);
 assert.equal(f.client.state.claims?.kind,'purchase');
 f.client.dispose();
 globalThis.fetch=async()=>Response.json({license:f.token});
 const reopened=f.create();await reopened.init();
 assert.equal(reopened.state.claims?.kind,'purchase');
});
test('saved permanent license starts Unlimited with zero network requests',async t=>{
 const f=await fixture(t,'permanent');await f.client.init();
 assert.equal(f.calls(),0);assert.equal(f.client.state.text,'Unlimited');assert.equal(f.client.state.allowed,true);
 assert.equal(f.client.state.mac,'AA:BB:CC:DD:EE:10');
 f.win.dispatchEvent(new Event('focus'));assert.equal(f.calls(),0);
});
test('trial registers once, persists signed token and reuses fresh cache without another call',async t=>{
 const f=await fixture(t,'trial',false);await f.client.init();assert.equal(f.calls(),1);await f.client.startTrial();
 assert.equal(f.calls(),2);assert.equal(f.client.state.allowed,true);assert.match(f.client.state.text,/7 Tage/);
 assert.ok(JSON.parse(f.values.get('dado.license.v1')!).token);
 assert.deepEqual(f.paths,['/v1/license/activation','/v1/trial/start']);
 f.win.dispatchEvent(new Event('focus'));assert.equal(f.calls(),2);
});
test('a trial already expired at offline startup stays expired after clock correction',async t=>{
 const f=await fixture(t,'trial');
 const original=Date.now;t.after(()=>{Date.now=original;});
 globalThis.fetch=async()=>{throw Error('offline');};
 Date.now=()=> (f.now+TRIAL_SECONDS)*1000;
 await f.client.init();
 assert.equal(f.client.state.allowed,false);
 f.client.dispose();
 Date.now=()=>f.now*1000;
 const reopened=f.create();await reopened.init();
 assert.equal(reopened.state.allowed,false);
});
test('expiry after resume blocks playback locally without a heartbeat',async t=>{
 const f=await fixture(t,'trial');await f.client.init();
 const original=Date.now;t.after(()=>{Date.now=original;});Date.now=()=> (f.now+TRIAL_SECONDS)*1000;
 f.win.dispatchEvent(new Event('focus'));
 assert.equal(f.client.state.allowed,false);assert.equal(f.client.state.text,'Testzeit abgelaufen');assert.equal(f.calls(),1);
});
test('a failed refresh preserves a previously verified permanent license',async t=>{
 const f=await fixture(t,'permanent');await f.client.init();globalThis.fetch=async()=>{throw Error('offline');};
 await f.client.refresh();assert.equal(f.client.state.allowed,true);assert.equal(f.client.state.text,'Unlimited');assert.match(f.client.state.error,/offline/);
});

test('activation rejects even a correctly signed trial returned by a misconfigured server',async t=>{
 const f=await fixture(t,'trial',false);await f.client.init();
 const original=globalThis.fetch;globalThis.fetch=async()=>Response.json({license:f.token});
 await f.client.refresh();globalThis.fetch=original;
 assert.deepEqual(f.paths,['/v1/license/activation']);
 assert.equal(f.client.state.allowed,false);assert.equal(f.client.state.claims,null);
 assert.equal(f.values.has('dado.license.v1'),false);assert.match(f.client.state.error,/Noch keine Freischaltung/);
 await f.client.startTrial();assert.equal(f.client.state.allowed,true);
});

test('Android TV restores approval once at boot and then works offline',async t=>{
 const f=await fixture(t,'trial',true,'android-tv');await f.client.init();
 assert.deepEqual(f.paths,['/v1/license']);
 assert.equal(f.client.state.allowed,true);
 assert.equal(f.client.state.mac,'AA:BB:CC:DD:EE:10');
 assert.deepEqual(f.requests[0],{subject:f.claims.subject,platform:'android-tv',
  mac_hash:await fingerprint('mac-alias','AA:BB:CC:DD:EE:10'),purchase_version:2,revocation_version:1});
 f.client.dispose();f.approve();
 const second=f.create();await second.init();
 assert.equal(second.state.text,'Unlimited');
 assert.deepEqual(f.paths,['/v1/license','/v1/license']);
 second.dispose();
 const third=f.create();await third.init();
 assert.equal(third.state.allowed,true);
 assert.equal(third.state.text,'Unlimited');
 assert.equal(f.calls(),2);
 third.dispose();
});

test('Android TV without a host device identity stays usable instead of blocking the viewer',async t=>{
 const f=await fixture(t,'trial',false,'android-tv');
 const original=globalThis.fetch;
 globalThis.fetch=async(input,options)=>String(input).endsWith('/device-identity.json')
  ?new Response('',{status:404}):original(input,options);
 await f.client.init();
 assert.equal(f.client.state.ready,true);
 assert.equal(f.client.state.error,'');
 assert.match(f.client.state.identitySource,/Vorläufige/);
 assert.match(f.client.state.warning,/Geräte-ID/);
 assert.match(f.client.state.deviceId,/^D7-/);
 assert.ok(f.client.state.subject.length>0,'subject must exist so the gate buttons stay usable');
 const second=f.create();
 await second.init();
 assert.equal(second.state.subject,f.client.state.subject);
 assert.equal(second.state.error,'');
 second.dispose();
 globalThis.fetch=original;
 await f.client.startTrial();
 assert.ok(f.paths.includes('/v1/trial/start'),'trial start must reach the license service');
});

test('an approved Fire TV device keeps its license after the APK starts reporting a hardware id',async t=>{
 const f=await fixture(t,'permanent',true,'android-tv',true);await f.client.init();
 assert.equal(f.client.state.allowed,true);assert.equal(f.client.state.text,'Unlimited');
 assert.match(f.client.state.identitySource,/Bisherige/);
 assert.equal(f.client.state.deviceId,deviceCode(f.claims.subject));
 assert.equal(f.client.state.error,'');assert.equal(f.calls(),0);
});

test('a TV without a MAC address still reaches the license service',async t=>{
 const f=await fixture(t,'trial',false,'android-tv');
 const original=globalThis.fetch;
 globalThis.fetch=async(input,options)=>String(input).endsWith('/device-identity.json')
  ?Response.json({id:'e3c33a82f87ac165'}):original(input,options);
 await f.client.init();
 assert.equal(f.client.state.mac,null);
 assert.equal(f.client.state.error,'');
 assert.equal(f.requests.length,1);
 assert.equal((f.requests[0] as {mac_hash:unknown}).mac_hash,null);
 globalThis.fetch=original;
});

test('a host that never answers the identity request still yields a usable device',async t=>{
 const f=await fixture(t,'trial',false,'android-tv');
 const original=globalThis.fetch;
 globalThis.fetch=((input,options)=>String(input).endsWith('/device-identity.json')
  ?new Promise<Response>(()=>{})
  :original(input,options)) as typeof fetch;
 const started=Date.now();
 await f.client.init();
 assert.ok(Date.now()-started<6000,'identity wait must be bounded');
 assert.equal(f.client.state.ready,true);
 assert.equal(f.client.state.error,'');
 assert.match(f.client.state.deviceId,/^D7-/);
 globalThis.fetch=original;
});

test('cached Android TV approval survives a later host failure without a server call',async t=>{
 const f=await fixture(t,'permanent',true,'android-tv');
 await f.client.init();
 f.client.dispose();
 const original=globalThis.fetch;
 globalThis.fetch=async(input,options)=>String(input).endsWith('/device-identity.json')
  ?Response.json({mac:'AA:BB:CC:DD:EE:10'}):original(input,options);
 const second=f.create();
 await second.init();
 assert.equal(second.state.subject,f.claims.subject);
 assert.equal(second.state.allowed,true);
 assert.equal(second.state.mac,'AA:BB:CC:DD:EE:10');
 assert.equal(f.calls(),0);
});

test('Android TV restores a host fallback license when Android starts reporting its real ID',async t=>{
 const f=await fixture(t,'permanent',true,'android-tv');
 const original=globalThis.fetch;
 globalThis.fetch=async(input,options)=>String(input).endsWith('/device-identity.json')
  ?Response.json({id:'cfd1a86ee7952643',fallbackId:'e3c33a82f87ac165'}):original(input,options);
 await f.client.init();
 assert.equal(f.client.state.subject,f.claims.subject);
 assert.equal(f.client.state.allowed,true);
 assert.equal(f.calls(),0);
});

test('Android TV retrieves an older approval without a local token or a new trial',async t=>{
 const f=await fixture(t,'permanent',false,'android-tv',true);
 await f.client.init();
 assert.deepEqual(f.paths,['/v1/license/activation','/v1/license/activation']);
 assert.equal(f.client.state.subject,f.claims.subject);
 assert.equal(f.client.state.allowed,true);
 f.client.dispose();
 const second=f.create();
 await second.init();
 assert.equal(second.state.allowed,true);
 assert.equal(f.calls(),2);
});

test('a cached Samsung approval survives an unavailable DUID',async t=>{
 const f=await fixture(t,'permanent');
 await f.client.init();
 f.client.dispose();
 f.win.webapis.productinfo.getDuid=()=>{throw Error('unavailable');};
 const second=f.create();
 await second.init();
 assert.equal(second.state.subject,f.claims.subject);
 assert.equal(second.state.allowed,true);
 assert.equal(f.calls(),0);
});

test('starting a trial reuses the old trial record across an Android TV identity change',async t=>{
 const f=await fixture(t,'trial',false,'android-tv',true);
 await f.client.init();
 assert.equal(f.client.state.allowed,false);
 await f.client.startTrial();
 assert.equal(f.client.state.allowed,true);
 assert.equal(f.client.state.subject,f.claims.subject);
 assert.equal(f.client.state.claims?.started_at,f.claims.started_at);
 assert.deepEqual(f.paths,['/v1/license/activation','/v1/license/activation','/v1/license','/v1/license']);
});

test('license requests can complete in a WebView without AbortController',async t=>{
 const f=await fixture(t,'trial',false,'android-tv');
 const controller=globalThis.AbortController;
 Object.assign(globalThis,{AbortController:undefined});
 t.after(()=>Object.assign(globalThis,{AbortController:controller}));
 // The mocked response does not use fetch's network machinery.
 await f.client.init();
 await f.client.startTrial();
 assert.equal(f.client.state.allowed,true);
});

for (const [label,identity] of [
 ['keine Kennung',{}],
 ['nur Geräte-ID',{id:'e3c33a82f87ac165'}],
 ['nur MAC',{mac:'AA:BB:CC:DD:EE:10'}],
] as const) test(`Fire TV: Überspringen mit ${label}`,async t=>{
 const f=await fixture(t,'trial',false,'android-tv');
 const original=globalThis.fetch;
 globalThis.fetch=async(input,options)=>String(input).endsWith('/device-identity.json')
  ?Response.json(identity):original(input,options);
 const eligible=label==='keine Kennung';
 f.client.continueWithoutIdentity();
 assert.equal(f.client.state.allowed,false);
 await f.client.init();
 assert.equal(f.client.state.canSkip,eligible);
 f.client.continueWithoutIdentity();
 assert.equal(f.client.state.allowed,eligible);
 assert.equal(f.client.state.temporaryAccess,eligible);
 assert.equal(f.client.state.claims,null);
 assert.equal(f.values.has('dado.license.v1'),false);
 assert.ok(!f.paths.includes('/v1/trial/start'));
 const reopened=f.create();
 await reopened.init();
 assert.equal(reopened.state.allowed,false);
});
