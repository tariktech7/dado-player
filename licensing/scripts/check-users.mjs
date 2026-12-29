// Protects existing customers when the licence server changes. From licensing/:
//   node scripts/check-users.mjs backup                     export the live database
//   node scripts/check-users.mjs replay BACKUP OLD_COMMIT   ask old and new code about every device
//   node scripts/check-users.mjs compare BACKUP NEW_BACKUP  compare rows and every device's licence
// Backups hold customer data. They stay in the ignored licensing/.local/backups of the main checkout.
import {DatabaseSync} from 'node:sqlite';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:1<<28}).trim();
const wrangler=(...args)=>execFileSync(process.execPath,[join(root,'node_modules/wrangler/bin/wrangler.js'),...args],{cwd:root,encoding:'utf8'});
const load=file=>{const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=OFF');db.exec(readFileSync(file,'utf8'));return db;};
const short=value=>String(value).slice(0,8);

// Short-lived counters and one-time codes change all the time and grant nothing.
const temporary=new Set(['rate_limits','checkout_limits','checkout_pairs','sqlite_sequence','d1_migrations','_cf_KV']);
const refreshed={google_device_purchases:['verified_at'],devices:['checkout_registered_at'],checkout_orders:['last_lease_at']};

function binding(db) {
 const prepare=(sql,values=[])=>({bind:(...v)=>prepare(sql,v),sql,values,
  first:async()=>db.prepare(sql).get(...values)||null,
  all:async()=>({results:db.prepare(sql).all(...values)}),
  run:async()=>({meta:db.prepare(sql).run(...values)})});
 return {prepare,batch:async list=>{db.exec('BEGIN');try{const r=list.map(s=>({meta:db.prepare(s.sql).run(...s.values)}));db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
/** What every known device is told, per kind of request. Uses a throwaway key and never leaves this computer. */
async function answers(db,source,now,key) {
 const {createHandler}=await import(pathToFileURL(join(source,'worker.mjs')));
 const {playStoreLease}=await import(pathToFileURL(join(source,'google-play.mjs')));
 const env={DB:binding(db),SIGNING_JWK:key,KEY_ID:'check',ROLE:'api',CHECKOUT_PURCHASES:'enabled',PLAY_STORE_PURCHASES:'enabled',
  GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL:'check',GOOGLE_PLAY_SERVICE_ACCOUNT_KEY:'check'};
 const handler=createHandler({clock:()=>now});
 const claims=token=>JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
 const result=new Map();let ip=0;
 const google=new Set(db.prepare('SELECT subject FROM google_device_purchases').all().map(r=>r.subject));
 for(const {subject,platform} of db.prepare('SELECT subject,platform FROM devices ORDER BY subject').all()) {
  for(const [path,extra] of [['/v1/license',{}],['/v1/license',{purchase_version:2,revocation_version:1}],
    ['/v1/license/activation',{purchase_version:2,revocation_version:1}],['/v1/trial/start',{purchase_version:2,revocation_version:1}]]) {
   const response=await handler(new Request('https://check.invalid'+path,{method:'POST',headers:{'CF-Connecting-IP':String(ip++)},
    body:JSON.stringify({subject,platform,...extra})}),env);
   const body=await response.json();
   result.set(`${subject} ${path} ${extra.purchase_version||1}`,JSON.stringify([response.status,body.license?claims(body.license):body]));
  }
  if(google.has(subject)) {
   const {status,lease}=await playStoreLease({subject,token:'check-purchase-token',ip:String(ip++)},env,now,async()=>({orderId:'check'}));
   result.set(subject+' google',JSON.stringify([status,lease&&claims(lease)]));
  }
 }
 return result;
}
const newKey=async()=>JSON.stringify(await crypto.subtle.exportKey('jwk',(await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign'])).privateKey));
function differences(before,after) {
 const list=[];
 for(const [key,value] of before) if(after.get(key)!==value) list.push(`${short(key)}… ${key.slice(65)}\n   vorher  ${value}\n   nachher ${after.get(key)}`);
 return list;
}
const summary=map=>{const n={};for(const [key,value] of map) if(key.endsWith('/v1/license 2')){const [status,body]=JSON.parse(value);const k=body.kind||body.code||status;n[k]=(n[k]||0)+1;}return JSON.stringify(n);};

const [command,first,second]=process.argv.slice(2);
if(command==='backup') {
 const folder=join(dirname(resolve(root,git('rev-parse','--git-common-dir'))),'licensing/.local/backups');
 mkdirSync(folder,{recursive:true});
 const file=join(folder,new Date().toISOString().replace(/[:.]/g,'-')+'.sql');
 wrangler('d1','export','dado-licenses','--remote','--config','wrangler.jsonc','--output',file);
 const db=load(file); // proves that the backup can be read back
 const live=JSON.parse(wrangler('d1','execute','dado-licenses','--remote','--config','wrangler.jsonc','--json','--command','SELECT count(*) AS n FROM devices'))[0].results[0].n;
 const saved=db.prepare('SELECT count(*) AS n FROM devices').get().n;
 if(saved<live-2||!saved) throw Error(`Backup unvollständig: ${saved} von ${live} Geräten`);
 console.log(`${file}\n${statSync(file).size} Bytes, ${saved} Geräte, live ${live}`);
} else if(command==='replay'&&second) {
 const old=mkdtempSync(join(root,'.local/old-'));
 try {
  const tar=join(old,'source.tar');
  execFileSync('git',['archive','--output',tar,second,'licensing','connect','shared'],{cwd:join(root,'..')});
  execFileSync('tar',['-xf','source.tar'],{cwd:old});
  const now=Math.floor(Date.now()/1000), key=await newKey();
  const before=await answers(load(first),join(old,'licensing'),now,key), after=await answers(load(first),root,now,key);
  const list=differences(before,after);
  console.log(`${before.size} Anfragen, Lizenzen: ${summary(before)}\nAbweichungen alter/neuer Code: ${list.length}`);
  list.forEach(line=>console.log(line));
  process.exitCode=list.length?1:0;
 } finally { rmSync(old,{recursive:true,force:true}); }
} else if(command==='compare'&&second) {
 const a=load(first), b=load(second);let problems=0;
 for(const {name} of a.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()) {
  if(temporary.has(name)) continue;
  const columns=a.prepare(`PRAGMA table_info("${name}")`).all(), keys=columns.filter(c=>c.pk).map(c=>c.name);
  const id=row=>JSON.stringify(keys.map(k=>row[k]));
  const rows=db=>new Map(db.prepare(`SELECT * FROM "${name}"`).all().map(row=>[id(row),row]));
  const before=rows(a),after=rows(b);
  let missing=0;const changed=[];
  for(const [key,row] of before) {
   const now=after.get(key);
   if(!now){missing++;continue;}
   const fields=columns.map(c=>c.name).filter(c=>row[c]!==now[c]&&!(refreshed[name]||[]).includes(c));
   if(fields.length) changed.push(`${short(row[keys[0]])}… ${fields.join(', ')}`);
  }
  problems+=missing+changed.length;
  console.log(`${name}: ${before.size} -> ${after.size}, fehlend ${missing}, geändert ${changed.length}`);
  changed.forEach(line=>console.log('   '+line));
 }
 const now=Math.floor(Date.now()/1000), key=await newKey();
 const before=await answers(a,root,now,key), list=differences(before,await answers(b,root,now,key));
 console.log(`Lizenzen vorher: ${summary(before)}\nGeräte mit anderer Lizenzantwort: ${list.length}`);
 list.forEach(line=>console.log(line));
 process.exitCode=problems+list.length?1:0;
} else { console.error('backup | replay BACKUP ALTER_COMMIT | compare BACKUP NEUES_BACKUP'); process.exitCode=2; }
