import {test} from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';
import {createHandler,cleanup} from '../worker.mjs';import {handleAdmin} from '../admin.mjs';import {random,profile,decrypt,hash,encrypt} from '../protocol.mjs';
function database(){const db=new DatabaseSync(':memory:');for(const name of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));const prepare=(sql,values=[])=>({sql,values,bind:(...v)=>prepare(sql,v),first:async()=>db.prepare(sql).get(...values)||null,all:async()=>({results:db.prepare(sql).all(...values)}),run:async()=>db.prepare(sql).run(...values)});return {prepare,batch:async ss=>{db.exec('BEGIN');try{const r=ss.map(s=>db.prepare(s.sql).run(...s.values));db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}},raw:db};}
async function setup(){let now=1800000000;const env={DB:database(),AUTH_PEPPER:random(),CRYPTO_KEY:random()},handler=createHandler({clock:()=>now});let ip=0;
const call=async(path,data,headers={})=>handler(new Request('https://connect.example'+path,{method:data===undefined?'GET':'POST',headers:{Origin:'https://connect.example','Content-Type':'application/json','CF-Connecting-IP':String(++ip),...headers},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);
const admin=async(path,data)=>handleAdmin(new Request('https://admin.example/admin/connect/api/'+path,{method:data?'POST':'GET',headers:{Origin:'https://admin.example','Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})}),env,'owner@example.invalid',()=>now);
const account=async(mail='father@example.invalid',approve=true)=>{assert.equal((await call('/api/auth/register',{email:mail,name:'Familie',password:'a long test password 123!'})).status,201);const user=env.DB.raw.prepare('SELECT id FROM accounts WHERE email=?').get(mail);if(approve)assert.equal((await admin('status',{id:user.id,status:'approved'})).status,200);const login=await call('/api/auth/login',{email:mail,password:'a long test password 123!'});return {id:user.id,headers:{Cookie:login.headers.get('set-cookie').split(';')[0]}};};
const device=async()=>{const token=random(),headers={Authorization:'Bearer '+token};const registered=await call('/v1/device/register',{platform:'samsung',mac:'AA:BB:CC:DD:EE:01'},headers);const state=await registered.json();const pair=await (await call('/v1/device/pairing',{},headers)).json();return {headers,...state,...pair};};
return {env,call,admin,account,device,advance:s=>now+=s,now:()=>now};}
const demo={name:'Familienprofil',kind:'Xtream',host:'https://provider.invalid',username:'family',password:'private-provider-pass',epgUrl:''};
test('token transfer isolates readers and writers, carries encrypted data once, and expires',async()=>{
 const {call,env,advance,now}=await setup();
 const readKey=await hash(random()),otherKey=await hash(random()),proof=await hash(random());
 const writeHash=await hash(proof);
 const endpoint='/v1/update-transfer/';
 const open=await call(endpoint+'start',{readKey,writeHash},{Origin:'null'});
 assert.equal(open.status,201);
 assert.equal(open.headers.get('access-control-allow-origin'),'*');
 const {id}=await open.json();
 assert.deepEqual(await(await call(endpoint+'poll',{readKey})).json(),{cipher:null});
 const secret=random(),value='synthetic-transfer-data';
 const cipher=await encrypt(value,secret,id);
 assert.equal((await call(endpoint+'send',{id,proof,cipher},{Origin:'https://other.example'})).status,403);
 assert.equal((await call(endpoint+'send',{id,proof:otherKey,cipher})).status,410);
 assert.equal((await call(endpoint+'send',{id,proof,cipher})).status,200);
 assert.equal((await call(endpoint+'send',{id,proof,cipher})).status,410);
 assert.equal((await call(endpoint+'poll',{readKey:otherKey})).status,410);
 const row=env.DB.raw.prepare('SELECT * FROM update_transfers').get();
 assert.equal(row.cipher,cipher);
 assert.ok(!JSON.stringify(row).includes(value));
 const delivery=await(await call(endpoint+'poll',{readKey})).json();
 assert.equal(await decrypt(delivery.cipher,secret,id),value);
 assert.equal((await call(endpoint+'close',{readKey})).status,200);
 assert.equal((await call(endpoint+'poll',{readKey})).status,410);
 assert.equal((await call(endpoint+'start',{readKey,writeHash})).status,201);
 advance(300);
 assert.equal((await call(endpoint+'send',{id,proof,cipher})).status,410);
 assert.equal((await call(endpoint+'poll',{readKey})).status,410);
 await cleanup(env,now());
 assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM update_transfers').get().n,0);
});
test('saved profiles are encrypted, account-scoped, editable, reusable after login and independently deletable',async()=>{const s=await setup(),a=await s.account(),b=await s.account('other@example.invalid'),d=await s.device();const created=await s.call('/api/profiles/save',{profile:demo},a.headers);assert.equal(created.status,201);const {id}=await created.json();const row=s.env.DB.raw.prepare('SELECT * FROM saved_profiles WHERE id=?').get(id);assert.ok(!row.cipher.includes(demo.password));const list=await(await s.call('/api/profiles',undefined,a.headers)).json();assert.equal(list.profiles[0].name,demo.name);assert.ok(!JSON.stringify(list).includes('cipher'));assert.ok(!JSON.stringify(list).includes(demo.password));assert.equal((await s.call('/api/profiles/load',{id},b.headers)).status,404);assert.equal((await s.call('/api/profiles/save',{id,profile:demo},b.headers)).status,404);assert.equal((await s.call('/api/profiles/delete',{id},b.headers)).status,404);await s.call('/api/auth/logout',{},a.headers);const login=await s.call('/api/auth/login',{email:'father@example.invalid',password:'a long test password 123!'});a.headers={Cookie:login.headers.get('set-cookie').split(';')[0]};assert.deepEqual((await(await s.call('/api/profiles/load',{id},a.headers)).json()).profile,profile(demo));await s.call('/api/profiles/save',{id,profile:{...demo,password:'changed-provider-pass'}},a.headers);await s.call('/api/pair',{address:d.address,code:d.pairingCode,label:'TV'},a.headers);assert.equal((await s.call('/api/messages',{id:crypto.randomUUID(),deviceId:d.deviceId,profileId:id},b.headers)).status,404);for(let i=0;i<2;i++)assert.equal((await s.call('/api/messages',{id:crypto.randomUUID(),deviceId:d.deviceId,profileId:id},a.headers)).status,201);const inbox=await(await s.call('/v1/device/pull',{},d.headers)).json();assert.equal(inbox.messages.length,2);assert.equal(inbox.messages[0].profile.password,'changed-provider-pass');await s.call('/v1/device/ack',{ids:inbox.messages.map(m=>m.id)},d.headers);assert.equal((await(await s.call('/api/profiles',undefined,a.headers)).json()).profiles.length,1);await s.call('/api/profiles/delete',{id},a.headers);assert.equal((await s.call('/api/profiles/load',{id},a.headers)).status,404);});
test('saved-profile endpoints enforce approval and origin, including confidential reads',async()=>{const s=await setup(),a=await s.account(undefined,false);assert.equal((await s.call('/api/profiles',undefined,a.headers)).status,403);await s.admin('status',{id:a.id,status:'approved'});assert.equal((await s.call('/api/profiles/load',{id:crypto.randomUUID()},{...a.headers,Origin:'https://evil.invalid'})).status,403);assert.equal((await s.call('/api/profiles/save',{profile:demo},{...a.headers,Origin:'https://evil.invalid'})).status,403);});
test('five-character password needs both digit and symbol for registration and reset',async()=>{const s=await setup();for(const password of ['ab1!','abcde','abc1d','abcd!','abc1 ','äöü1a']){assert.equal((await s.call('/api/auth/register',{email:'short@example.invalid',name:'Short',password})).status,400);}assert.equal((await s.call('/api/auth/register',{email:'short@example.invalid',name:'Short',password:'abc1!'})).status,201);const id=s.env.DB.raw.prepare('SELECT id FROM accounts').get().id;const r=await(await s.admin('reset',{id})).json();const token=new URLSearchParams(new URL(r.url).hash.slice(1)).get('reset');assert.equal((await s.call('/api/auth/reset',{token,password:'abc12'})).status,400);assert.equal((await s.call('/api/auth/reset',{token,password:'xyz2#'})).status,200);assert.equal((await s.call('/api/auth/login',{email:'short@example.invalid',password:'xyz2#'})).status,200);});
test('full inbox acknowledgement clears all fifty payloads within a single SQL update',async()=>{const s=await setup(),u=await s.account(),d=await s.device();await s.call('/api/pair',{address:d.address,code:d.pairingCode,label:'TV'},u.headers);const first=crypto.randomUUID();await s.call('/api/messages',{id:first,deviceId:d.deviceId,profile:demo},u.headers);const ids=[first];for(let i=1;i<50;i++){const id=crypto.randomUUID();ids.push(id);s.env.DB.raw.prepare('INSERT INTO messages(id,device_id,sender_id,name,kind,cipher,state,created_at,expires,received_at) SELECT ?,device_id,sender_id,name,kind,cipher,state,created_at,expires,received_at FROM messages WHERE id=?').run(id,first);}let updates=0;const prepare=s.env.DB.prepare;s.env.DB.prepare=(sql,...args)=>{if(sql.startsWith('UPDATE messages SET state='))updates++;return prepare(sql,...args);};assert.equal((await s.call('/v1/device/ack',{ids},d.headers)).status,200);assert.equal(updates,1);assert.equal(s.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM messages WHERE cipher IS NOT NULL').get().n,0);});
test('signup is pending; approval is mandatory for pairing and sending',async()=>{const s=await setup(),u=await s.account(undefined,false),d=await s.device();assert.equal((await s.call('/api/devices',undefined,u.headers)).status,403);assert.equal((await s.call('/api/pair',{address:d.address,code:d.pairingCode,label:'TV'},u.headers)).status,403);assert.equal((await s.admin('status',{id:u.id,status:'approved'})).status,200);assert.equal((await s.call('/api/pair',{address:d.address,code:d.pairingCode,label:'TV'},u.headers)).status,200);});
test('displayed address binds device; encrypted delivery is idempotent and acknowledged only by target',async()=>{const s=await setup(),u=await s.account(),d=await s.device(),other=await s.device();assert.equal((await s.call('/api/pair',{address:d.address,label:'Bruder'},u.headers)).status,200);const id=crypto.randomUUID();assert.equal((await s.call('/api/messages',{id,deviceId:d.deviceId,profile:demo},u.headers)).status,201);assert.equal((await s.call('/api/messages',{id,deviceId:d.deviceId,profile:demo},u.headers)).status,200);const row=s.env.DB.raw.prepare('SELECT * FROM messages').get();assert.ok(!row.cipher.includes(demo.password));assert.equal((await s.call('/v1/device/pull',{},other.headers)).status,200);assert.deepEqual((await (await s.call('/v1/device/pull',{},other.headers)).json()).messages,[]);await s.call('/v1/device/ack',{ids:[id]},other.headers);assert.ok(s.env.DB.raw.prepare('SELECT cipher FROM messages').get().cipher);const pulled=await (await s.call('/v1/device/pull',{},d.headers)).json();assert.equal(pulled.messages[0].profile.password,demo.password);await s.call('/v1/device/ack',{ids:[id]},d.headers);assert.equal(s.env.DB.raw.prepare('SELECT cipher FROM messages').get().cipher,null);assert.equal((await (await s.call('/v1/device/pull',{},d.headers)).json()).messages.length,0);});
test('migration preserves existing device links and device names',()=>{
 const db=new DatabaseSync(':memory:');
 const migrate=name=>db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 migrate('0001_connect.sql');
 db.prepare('INSERT INTO accounts(id,email,name,status,salt,password_hash,created_at) VALUES(?,?,?,?,?,?,?)').run('existing','old@example.invalid','Existing','approved','salt','hash',1);
 db.prepare('INSERT INTO devices(id,token_hash,address,platform,owner_id,label,created_at) VALUES(?,?,?,?,?,?,?)').run('tv','token','02:00:00:00:00:01','samsung','existing','Wohnzimmer',2);
 migrate('0002_saved_profiles.sql');migrate('0003_device_senders.sql');
 const membership=db.prepare('SELECT device_id,sender_id,label FROM device_senders').get();
 assert.deepEqual({...membership},{device_id:'tv',sender_id:'existing',label:'Wohnzimmer'});
 db.close();
});
test('two approved accounts can independently send to one registered MAC address',async()=>{
 const s=await setup(),a=await s.account(),b=await s.account('second@example.invalid'),d=await s.device();
 await s.call('/api/pair',{address:d.address,label:'Wohnzimmer'},a.headers);
 assert.deepEqual((await(await s.call('/api/devices',undefined,b.headers)).json()).devices,[]);
 assert.equal((await s.call('/api/messages',{id:crypto.randomUUID(),deviceId:d.deviceId,profile:demo},b.headers)).status,404);
 assert.equal((await s.call('/api/pair',{address:d.address,label:'Familien-TV'},b.headers)).status,200);
 assert.equal((await(await s.call('/api/devices',undefined,a.headers)).json()).devices[0].label,'Wohnzimmer');
 assert.equal((await(await s.call('/api/devices',undefined,b.headers)).json()).devices[0].label,'Familien-TV');
 const first=crypto.randomUUID(),second=crypto.randomUUID();
 assert.equal((await s.call('/api/messages',{id:first,deviceId:d.deviceId,profile:demo},a.headers)).status,201);
 assert.equal((await s.call('/api/messages',{id:second,deviceId:d.deviceId,profile:{...demo,name:'Zweites Profil'}},b.headers)).status,201);
 const pull=async()=> (await(await s.call('/v1/device/pull',{},d.headers)).json()).messages.map(m=>m.id).sort();
 assert.deepEqual(await pull(),[first,second].sort());
 await s.call('/v1/device/ack',{ids:[second]},d.headers);
 assert.deepEqual(await pull(),[first]);
 const pending=crypto.randomUUID();
 await s.call('/api/messages',{id:pending,deviceId:d.deviceId,profile:demo},b.headers);
 assert.equal((await s.call('/api/unpair',{deviceId:d.deviceId},b.headers)).status,200);
 assert.deepEqual(await pull(),[first]);
 assert.equal((await(await s.call('/api/messages',undefined,a.headers)).json()).messages.length,1);
 await s.call('/v1/device/disconnect',{},d.headers);
 assert.deepEqual(await pull(),[]);
 assert.deepEqual((await(await s.call('/api/devices',undefined,a.headers)).json()).devices,[]);
});
test('MAC linking requires a registered, unambiguous device',async()=>{
 const s=await setup(),a=await s.account(),d=await s.device();
 s.advance(601);
 assert.equal((await s.call('/api/pair',{address:'AA:BB:CC:DD:EE:01'},a.headers)).status,200);
 assert.equal((await s.call('/api/pair',{address:'02:00:00:00:00:00'},a.headers)).status,404);
 await s.device();
 assert.equal((await s.call('/api/pair',{address:'AA:BB:CC:DD:EE:01'},a.headers)).status,409);
 assert.equal((await s.call('/api/pair',{address:d.address},a.headers)).status,200);
});
test('suspension blocks pending delivery; no credentials after expiry; sessions honor CSRF/logout',async()=>{const s=await setup(),a=await s.account(),d=await s.device();await s.call('/api/pair',{address:d.address,code:d.pairingCode,label:'TV'},a.headers);await s.call('/api/messages',{id:crypto.randomUUID(),deviceId:d.deviceId,profile:demo},a.headers);await s.admin('status',{id:a.id,status:'suspended'});assert.deepEqual((await (await s.call('/v1/device/pull',{},d.headers)).json()).messages,[]);await s.admin('status',{id:a.id,status:'approved'});s.advance(7*86400+1);await cleanup(s.env,s.now());assert.equal(s.env.DB.raw.prepare('SELECT cipher FROM messages').get().cipher,null);assert.equal((await s.call('/api/auth/logout',{}, {...a.headers,Origin:'https://evil.invalid'})).status,403);await s.call('/api/auth/logout',{},a.headers);assert.equal((await s.call('/api/session',undefined,a.headers)).status,401);});
test('password reset is one-time and does not approve pending accounts',async()=>{const s=await setup(),a=await s.account(undefined,false),r=await (await s.admin('reset',{id:a.id})).json(),token=new URLSearchParams(new URL(r.url).hash.slice(1)).get('reset');assert.equal((await s.call('/api/auth/reset',{token,password:'a different new password 123!'})).status,200);assert.equal((await s.call('/api/auth/reset',{token,password:'a different new password 123!'})).status,400);assert.equal(s.env.DB.raw.prepare('SELECT status FROM accounts').get().status,'pending');assert.equal((await s.call('/api/session',undefined,a.headers)).status,401);});
test('input rejection, origin isolation, admin responses and health never expose secrets',async()=>{const s=await setup();assert.throws(()=>profile({...demo,host:'file:///private'}));assert.throws(()=>profile({kind:'M3u',name:'Unsafe',m3uUrl:'javascript:alert(1)'}));const bad=await s.call('/v1/device/register',{platform:'ios'},{Authorization:'Bearer invalid'});assert.equal(bad.status,401);assert.ok(!(await bad.text()).includes(s.env.CRYPTO_KEY));assert.equal((await s.call('/admin/connect')).status,404);const list=await (await s.admin('users')).json();assert.deepEqual(list,{users:[]});const page=await s.call('/');assert.ok(!page.headers.get('Content-Security-Policy').includes('unsafe-inline'));});

test('device sync requires approval and merges records without provider credentials', async () => {
 const s=await setup(), tv=await s.device(), phone=await s.device(), outsider=await s.device();
 const route=(device,action,value={})=>s.call('/v1/device/sync/'+action,value,device.headers);
 const invite=await(await route(tv,'invite')).json();
 assert.equal(invite.code.length,7);
 assert.equal(invite.code.match(/\d/g).length,4);
 assert.equal(invite.code.match(/[A-Z]/g).length,3);
 assert.equal((await route(outsider,'join',{proof:'1234567'})).status,400);
 assert.equal((await route(phone,'join',{proof:invite.code.toLowerCase()})).status,200);
 const profileKey=await hash('profile'), key='ep:17:64';
 let group=null;
 const exchange=(device,changes=[],cursor=0,profile=profileKey) => route(device,'exchange',{group,profileKey:profile,cursor,changes,intent:'open'});
 assert.equal((await exchange(phone)).status,409);
 assert.equal((await route(outsider,'approve',{pending:phone.deviceId})).status,409);
 const pending=await(await route(tv,'status')).json();
 assert.equal(pending.pending.id,phone.deviceId);
 const approval=await route(tv,'approve',{pending:phone.deviceId});
 assert.equal(approval.status,200);
 assert.equal((await exchange(phone)).status,409);
 group=(await approval.json()).group;
 assert.equal((await route(outsider,'join',{proof:invite.code})).status,404);
 assert.equal((await exchange(outsider)).status,409);

 const at=s.now()*1000;
 const history={key,kind:'history',at,value:{position:1337,duration:2700,password:'discarded'}};
 const a=await(await exchange(tv,[history])).json();
 assert.deepEqual(a.entries,[{key,kind:'history',at,value:{position:1337,duration:2700}}]);
 assert.ok(!JSON.stringify(s.env.DB.raw.prepare('SELECT * FROM sync_items').get()).includes('1337'));
 assert.deepEqual((await(await exchange(phone)).json()).entries,a.entries);
 assert.deepEqual((await(await exchange(phone,[],0,await hash('another profile'))).json()).entries,[]);

 const favorite={key,kind:'favorite',at:at+1,value:true};
 const b=await(await exchange(phone,[favorite],a.cursor)).json();
 assert.deepEqual(b.entries,[favorite]);
 assert.deepEqual((await(await exchange(tv,[{...favorite,at,value:false}],b.cursor)).json()).entries,[]);
 const removal={...favorite,at:at+2,value:false};
 assert.deepEqual((await(await exchange(phone,[removal],b.cursor)).json()).entries,[removal]);
 assert.equal((await route(phone,'leave')).status,200);
 assert.equal((await exchange(phone)).status,409);
 assert.equal((await route(tv,'leave')).status,200);
 assert.equal(s.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM sync_items').get().n,0);
});

test('device sync QR proof is one-use and invitations expire', async () => {
 const s=await setup(), tv=await s.device(), mobile=await s.device();
 const route=(device,action,value={})=>s.call('/v1/device/sync/'+action,value,device.headers);
 const invite=await(await route(tv,'invite')).json();
 assert.equal((await route(mobile,'join',{proof:'dado-sync://pair/'+invite.qr})).status,200);
 s.advance(601);
 assert.equal((await route(tv,'approve',{pending:mobile.deviceId})).status,409);
 assert.equal((await route(mobile,'join',{proof:invite.code})).status,404);
 await cleanup(s.env,s.now());
 assert.equal(s.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM sync_invites').get().n,0);
});

test('named groups support three devices and the active device gets five daily checkpoints', async () => {
 const s=await setup(), tv=await s.device(), phone=await s.device(), tablet=await s.device();
 const route=(device,action,value={})=>s.call('/v1/device/sync/'+action,value,device.headers);
 assert.equal((await route(phone,'name',{name:' Handy '})).status,200);
 assert.equal((await route(tablet,'name',{name:'Tablet'})).status,200);
 assert.equal((await route(tablet,'name',{name:'\n\t'})).status,400);
 let group;
 for (const peer of [phone,tablet]) {
  const {code}=await(await route(tv,'invite')).json();
  assert.equal((await route(peer,'join',{proof:code})).status,200);
  const result=await(await route(tv,'approve',{pending:peer.deviceId})).json();
  if(group) assert.equal(result.group,group);
  group=result.group;
 }
 const state=await(await route(tv,'status')).json();
 assert.deepEqual(state.peers.map(peer=>peer.name).sort(),['Handy','Tablet']);
 const profileKey=await hash('profile');
 const exchange=(device,intent,changes=[])=>route(device,'exchange',{group,profileKey,intent,changes,cursor:0});
 const note=(position)=>({key:'ep:12:34',kind:'history',at:s.now()*1000+position,value:{position,duration:2700}});
 assert.equal((await exchange(tv,'open')).status,200);
 for(let position=1;position<=5;position++) {
  const response=await exchange(tv,'checkpoint',[note(position)]);
  assert.equal(response.status,200);
  assert.equal((await response.json()).budget.used,position);
 }
 assert.equal((await exchange(tv,'checkpoint',[note(6)])).status,429);
 assert.equal((await exchange(tv,'handoff',[note(6)])).status,200);
 const opened=await(await exchange(phone,'open')).json();
 assert.deepEqual(opened.entries,[note(6)]);
 assert.equal((await exchange(tv,'checkpoint',[note(7)])).status,409);
 // A late exit flush never takes ownership back from the new device.
 assert.equal((await exchange(tv,'handoff',[note(7)])).status,200);
 assert.equal((await exchange(phone,'checkpoint',[note(8)])).status,200);
 assert.equal((await exchange(tablet,'open')).status,200);
 assert.equal((await exchange(phone,'checkpoint',[note(9)])).status,409);
 s.advance(86400);
 assert.equal((await exchange(tv,'open')).status,200);
 assert.equal((await exchange(tv,'checkpoint',[note(10)])).status,200);
});
test('trailer page may be framed by the TV apps and only frames the official player',async()=>{const {call}=await setup();
 const page=await call('/trailer?v=abcdefghijk');assert.equal(page.status,200);assert.equal(page.headers.get('x-frame-options'),null);
 const policy=page.headers.get('content-security-policy');assert.match(policy,/frame-src https:\/\/www\.youtube-nocookie\.com;/);assert.ok(!policy.includes('frame-ancestors'));
 assert.ok(!(await page.text()).includes('abcdefghijk'));assert.equal((await call('/trailer.js')).status,200);assert.equal((await call('/trailer.css')).status,200);
 assert.equal((await call('/')).headers.get('x-frame-options'),'DENY');});
test('the official trailer comes as a video file, never a teaser or advert',async t=>{const {call}=await setup(),seen=[];
 const video=(name,seconds=120,type='Trailer',host='imdb-video.media-imdb.com')=>({name:{value:name},contentType:{displayName:{value:type}},runtime:{value:seconds},playbackURLs:[
  ...['480p','2160p','1080p'].map(size=>({url:`https://${host}/${encodeURIComponent(name)}-${size}.mp4`,displayName:{value:size},videoMimeType:'MP4'})),{url:`https://${host}/a.m3u8`,displayName:{value:'AUTO'},videoMimeType:'M3U8'}]});
 let status=200,title,imdb='tt1234567';
 t.mock.method(globalThis,'fetch',async(url,options)=>{seen.push([url,options]);if(status!==200)return new Response('',{status});
  return Response.json(url.includes('wikidata')?{results:{bindings:imdb?[{i:{value:imdb}}]:[]}}:{data:{title}});});
 const ask=async query=>(await call('/title.json?'+query)),url=async query=>(await (await ask(query)).json()).trailer;
 const videos=(latest,...rest)=>{title={latestTrailer:latest,primaryVideos:{edges:rest.map(node=>({node}))}};};
 videos(video('Get Tickets',30),video('Official Teaser'),video('Behind',90,'Clip'),video('Official Trailer 2'),video('Official Trailer'));
 assert.equal(await url('k=vod&t=77'),'https://imdb-video.media-imdb.com/Official%20Trailer-1080p.mp4');
 assert.ok(decodeURIComponent(seen[0][0]).includes('P4947 "77"'));assert.equal(JSON.parse(seen[1][1].body).variables.id,'tt1234567');
 videos(video('Brave'),video('No. 3'));assert.equal(await url('k=series&t=78'),'https://imdb-video.media-imdb.com/Brave-1080p.mp4');
 assert.ok(decodeURIComponent(seen[2][0]).includes('P4983 "78"'));
 videos(video('Official Teaser'));assert.equal(await url('t=79'),'');
 videos(video('Trailer',120,'Trailer','evil.invalid'));assert.equal(await url('t=80'),'');
 title=null;assert.equal(await url('t=81'),'');assert.equal((await ask('t=81')).headers.get('cache-control'),'public, max-age=21600');
 imdb='';seen.length=0;assert.equal(await url('t=82'),'');assert.equal(seen.length,1);
 seen.length=0;assert.equal(await url('t=1%22%20x'),'');assert.equal(await url(''),'');assert.deepEqual(seen,[]);
 status=503;assert.equal((await ask('t=83')).headers.get('cache-control'),'no-store');
});
test('scene and cast come in a size a TV can show',async t=>{const {call}=await setup(),image=(id,extra)=>({url:`https://m.media-amazon.com/images/M/${id}._V1_.jpg`,...extra});
 const title={ratingsSummary:{aggregateRating:7.9},images:{edges:[{type:'poster',width:2000,height:1000},{type:'still_frame',width:900,height:500},{type:'still_frame',width:3000,height:1500}].map((extra,i)=>({node:image('MV'+i+'@',extra)}))},
  credits:{edges:[{node:{name:{nameText:{text:'Ada Roe'},primaryImage:{url:'https://m.media-amazon.com/images/M/MVada._V1_CR15,9,11,16_.jpg'}},characters:[{name:'Cellist'}]}},{node:{name:{nameText:{text:'Bo'},primaryImage:{url:'https://evil.invalid/a._V1_.jpg'}},characters:null}}]}};
 t.mock.method(globalThis,'fetch',async url=>Response.json(url.includes('wikidata')?{results:{bindings:[{i:{value:'tt1234567'}}]}}:{data:{title}}));
 assert.deepEqual(await (await call('/title.json?t=5')).json(),{trailer:'',backdrop:'https://m.media-amazon.com/images/M/MV2@._V1_UX1280_.jpg',rating:7.9,
  cast:[{name:'Ada Roe',role:'Cellist',photo:'https://m.media-amazon.com/images/M/MVada._V1_CR15,9,11,16_UX342_.jpg'},{name:'Bo',role:'',photo:''}]});
});
test('cast pictures come with their credit and only names are passed on',async t=>{const {call}=await setup(),seen=[];
 let ok=true;t.mock.method(globalThis,'fetch',async url=>{seen.push(decodeURIComponent(url));if(!ok)return new Response('',{status:429});
  return Response.json(url.includes('wikidata')?{results:{bindings:[['Small%20One.jpg','2'],['Known_One.jpg','40']].map(([file,count])=>({n:{value:'Jane Roe'},i:{value:'http://commons.wikimedia.org/wiki/Special:FilePath/'+file},c:{value:count}}))}}
   :{query:{pages:[{title:'File:Known One.jpg',imageinfo:[{thumburl:'https://upload.wikimedia.org/k.jpg',extmetadata:{Artist:{value:'<a href="x">A &amp; B</a>'},LicenseShortName:{value:'CC BY 4.0'}}}]}]}});});
 const answer=await call('/people.json?n=Jane%20Roe&n=No%22%20Body');assert.equal(answer.status,200);assert.equal(answer.headers.get('access-control-allow-origin'),'*');
 assert.deepEqual(await answer.json(),{people:{'Jane Roe':{photo:'https://upload.wikimedia.org/k.jpg',credit:'A & B, CC BY 4.0'}}});
 assert.ok(!seen[0].includes('No"')&&seen[1].includes('File:Known One.jpg'));
 ok=false;assert.equal((await call('/people.json?n=Jane%20Roe')).status,503);
 assert.deepEqual(await (await call('/people.json')).json(),{people:{}});
});
test('match plan is public, passes nothing on and fails quietly',async t=>{const {call}=await setup(),seen=[];
 let ok=true;t.mock.method(globalThis,'fetch',async(url,options)=>{seen.push([url,Object.keys(options)]);return ok?new Response('{"parts":{"a":[]}}'):new Response('',{status:500});});
 const answer=await call('/sport.json?x=1');assert.equal(answer.status,200);assert.equal(answer.headers.get('access-control-allow-origin'),'*');assert.deepEqual(await answer.json(),{parts:{a:[]}});
 assert.deepEqual(seen,[['https://raw.githubusercontent.com/tariktech7/dado-player/refs/heads/sport-data/fixtures.json',['cf']]]);
 ok=false;const failed=await call('/sport.json');assert.equal(failed.status,503);assert.equal(failed.headers.get('cache-control'),'no-store');
});
