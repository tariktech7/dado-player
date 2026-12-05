import config from '../../../licensing/public-config.json';
import {androidTvIdentity, googleTv} from './google-tv';
import {webosTv} from './platform';
import {fingerprint,deviceCode,normalizeMac,macAlias,verifyLicense,statusText,type Claims} from '../../../licensing/shared/protocol.mjs';

export interface LicenseSnapshot {
 deviceId:string; subject:string; mac:string|null; identitySource:string;
 claims:Claims|null; busy:boolean; ready:boolean; error:string; warning:string; text:string; allowed:boolean;
}
const STORAGE='dado.license.v1';
const HOST_ID='dado.license.host-device';
// Clients before 0.8.7 identified Google TV devices by this stored random id.
const LEGACY_ID='dado.preview-device';
type LicenseConfig={enabled:boolean;apiUrl:string;keys:Record<string,JsonWebKey>};
interface Identity {raw:string;platform:string;fingerprintAs:string;source:string;warning:string;mac:string|null;}
export class LicenseClient {
 state:LicenseSnapshot={deviceId:'Wird ermittelt …',subject:'',mac:null,identitySource:'',claims:null,busy:false,ready:false,error:'',warning:'',text:'Testzeit noch nicht gestartet',allowed:true};
 private settings:LicenseConfig;
 private platform = googleTv() ? 'android-tv' : webosTv() ? 'lg' : 'samsung';
 private subject='';
 constructor(options:LicenseConfig=config){this.settings=options;this.state.allowed=!options.enabled;}
 private resume:(()=>void)|undefined;
 dispose(){if(this.timer)clearTimeout(this.timer);if(this.resume){document.removeEventListener('visibilitychange',this.resume);window.removeEventListener('focus',this.resume);this.resume=undefined;}this.listeners.clear();}
 private listeners=new Set<()=>void>();
 private high=0; private originTime=0; private originTick=performance.now();
 private token=''; private timer:ReturnType<typeof setTimeout>|undefined;
 private initialized:Promise<void>|null=null;
 subscribe(listener:()=>void){this.listeners.add(listener);return()=>{this.listeners.delete(listener);};}
 private now(){return Math.max(Math.floor(Date.now()/1000),this.high,this.originTime+Math.floor((performance.now()-this.originTick)/1000));}
 private emit(){this.state={...this.state};for(const l of this.listeners)l();}
 private update(){
  const now=this.now(), c=this.state.claims;
  this.state.text=statusText(c,now);
  this.state.allowed=!this.settings.enabled || !!c && (c.kind==='permanent'||now<c.expires_at!);
  if(this.timer) clearTimeout(this.timer);
  if(c?.kind==='trial' && now<c.expires_at!) {
   const remaining=c.expires_at!-now;
   this.timer=setTimeout(()=>{this.update();this.emit();},Math.min(remaining,(remaining%86400)||86400)*1000+50);
  }
 }
 private persist(){localStorage.setItem(STORAGE,JSON.stringify({token:this.token,high:this.now()}));}
 init(){return this.initialized ||= this.initialize();}
 // A missing device identity must never lock the app: the host keeps a stable
 // fallback id and the client shows a hint instead of a blocking error.
 private provisionalId(){
  try {
   const saved=localStorage.getItem(HOST_ID);
   if(saved && /^[0-9a-f]{16}$/.test(saved)) return saved;
   const created=[...crypto.getRandomValues(new Uint8Array(8))].map(b=>b.toString(16).padStart(2,'0')).join('');
   localStorage.setItem(HOST_ID,created);
   return created;
  } catch { return crypto.randomUUID().replace(/-/g,'').slice(0,16); }
 }
 // Identities are ordered by preference. A stored license decides which one is
 // used, so a device that is already approved never loses access because a newer
 // client learned a better hardware id.
 private async identities():Promise<Identity[]>{
  const provisional=this.provisionalId();
  if (this.platform === 'android-tv') {
   // A host that never answers must not leave the license screen spinning; the
   // provisional identity keeps the device usable in the meantime.
   let timer:ReturnType<typeof setTimeout>|undefined;
   const device = await Promise.race([
    androidTvIdentity().catch(() => null),
    new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 3000); }),
   ]);
   if(timer) clearTimeout(timer);
   const mac=normalizeMac(device?.mac||'');
   const list:Identity[]=[];
   if(device?.id) list.push({raw:device.id,platform:'android-tv',fingerprintAs:'android-tv',source:'Android-Gerätekennung',warning:'',mac});
   list.push({raw:provisional,platform:'android-tv',fingerprintAs:'android-tv',source:'Vorläufige Gerätekennung',mac,
    warning:device?.id
     ? 'Dieses Gerät ist noch mit einer vorläufigen Kennung freigeschaltet. Live-TV bleibt nutzbar.'
     : 'Die Geräte-ID des Sticks ist nicht verfügbar. Live-TV ist trotzdem nutzbar; für eine dauerhafte Freischaltung die aktuelle TV-APK installieren.'});
   // Fire TV and Google TV clients before 0.8.7 registered a stored random id
   // under the Samsung platform. Keeping that candidate preserves approvals.
   try {
    const legacy=localStorage.getItem(LEGACY_ID);
    if(legacy) list.push({raw:legacy,platform:'samsung',fingerprintAs:'android-tv',source:'Bisherige Gerätekennung',mac,
     warning:'Dieses Gerät nutzt die Kennung einer früheren TV-Version. Live-TV bleibt nutzbar.'});
   } catch { /* storage unavailable */ }
   return list;
  }
  const api=(window as any).webapis;
  let raw='',mac:string|null=null;
  try {raw=String(api?.productinfo?.getDuid()||'');} catch { /* unavailable */ }
  try {mac=normalizeMac(api?.network?.getMac()||'');} catch { /* MAC not exposed */ }
  if(raw) return [{raw,platform:this.platform,fingerprintAs:this.platform,source:'Samsung DUID',warning:'',mac}];
  try {
   const saved=localStorage.getItem(LEGACY_ID)||crypto.randomUUID();
   localStorage.setItem(LEGACY_ID,saved);
   return [{raw:saved,platform:this.platform,fingerprintAs:this.platform,source:this.platform==='lg' ? 'App-Gerätekennung' : 'Browser-Testgerät',mac,
    warning:api?.avplay?'Die Gerätekennung des TVs ist nicht verfügbar. Live-TV ist trotzdem nutzbar; die Freischaltung gelingt nach einem Neustart.':''}];
  } catch {
   return [{raw:provisional,platform:this.platform,fingerprintAs:this.platform,source:'Vorläufige Gerätekennung',mac,
    warning:'Die Gerätekennung des TVs ist nicht verfügbar. Live-TV ist trotzdem nutzbar.'}];
  }
 }
 private async initialize(){
  try {
   const candidates=await this.identities();
   let saved:{token?:string;high?:number}={}, damaged=false;
   try {saved=JSON.parse(localStorage.getItem(STORAGE)||'{}');} catch {damaged=true;}
   this.high=Number.isSafeInteger(saved.high)?saved.high!:0;this.originTime=this.now();
   let chosen=candidates[0], claims:Claims|null=null;
   if(saved.token) for(const candidate of candidates){
    const subject=await fingerprint(candidate.fingerprintAs,candidate.raw);
    try {
     claims=await verifyLicense(saved.token,this.settings.keys,subject,candidate.platform,this.now());
     chosen=candidate;this.subject=subject;this.token=saved.token;
     this.high=Math.max(this.high,claims.issued_at);
     break;
    } catch { /* try the next identity */ }
   }
   if(!this.subject) this.subject=await fingerprint(chosen.fingerprintAs,chosen.raw);
   this.platform=chosen.platform;
   this.state.subject=this.subject;this.state.deviceId=deviceCode(this.subject);
   this.state.mac=chosen.mac;this.state.identitySource=chosen.source;this.state.warning=chosen.warning;
   this.state.claims=claims;
   if(damaged) this.state.error='Gespeicherte Lizenz ist beschädigt. Bitte wiederherstellen.';
   else if(saved.token && !claims) this.state.error='Lizenz konnte nicht geprüft werden. Bitte wiederherstellen.';
   this.state.ready=true;this.update();this.emit();
   // A permanent cached entitlement never triggers an automatic server request.
   if(this.settings.enabled && this.state.claims?.kind!=='permanent') await this.request('startup');
   const resume=()=>{if(this.state.claims?.kind==='trial'){this.update();try{this.persist();}catch{this.state.error='Lizenzspeicher nicht verfügbar';}this.emit();}};
   this.resume=resume;document.addEventListener('visibilitychange',resume);window.addEventListener('focus',resume);
  }catch(e){
   this.state.ready=true;
   if(!this.state.subject){
    try {
     const raw=this.provisionalId();
     this.state.subject=await fingerprint(this.platform,raw);
     this.state.deviceId=deviceCode(this.state.subject);
     this.state.identitySource=this.state.identitySource||'Vorläufige Gerätekennung';
     this.state.warning=this.state.warning||'Die Gerätekennung ist nicht verfügbar. Live-TV ist trotzdem nutzbar.';
    } catch { this.state.error=String((e as Error).message); }
   } else if(!this.state.warning) this.state.error=String((e as Error).message);
   this.update();this.emit();
  }
 }
 startTrial(){return this.request('trial');}
 refresh(){return this.request('activation');}
 private async request(mode:'trial'|'activation'|'startup'){
  if(this.state.busy || !this.state.subject) return;
  if(!this.settings.enabled || !this.settings.apiUrl){this.state.error='Der Lizenzdienst ist noch nicht eingerichtet.';this.emit();return;}
  const startup=mode==='startup';
  const activation=mode==='activation'||(startup&&!this.state.claims);
  this.state.busy=true;
  if(!startup)this.state.error='';
  this.emit();
  const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),startup?5000:10000);
  try {
   const path=mode==='trial'?'/v1/trial/start':activation?'/v1/license/activation':'/v1/license';
   const response=await fetch(this.settings.apiUrl+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subject:this.state.subject,platform:this.platform,mac_hash:this.state.mac?await macAlias(this.state.mac):null}),signal:controller.signal});
   const data=await response.json();
   if(!response.ok) throw Error(data.code==='NOT_APPROVED'?'Noch keine Freischaltung vorhanden.':data.code==='TRIAL_NOT_STARTED'?'Testversion noch nicht gestartet.':'Freischaltung derzeit nicht abrufbar. Bitte erneut versuchen.');
   const claims=await verifyLicense(data.license,this.settings.keys,this.state.subject,this.platform,this.now());
   if(activation && claims.kind!=='permanent') throw Error('Noch keine Freischaltung vorhanden.');
   this.high=Math.max(this.now(),claims.issued_at);this.originTime=this.high;this.originTick=performance.now();this.token=data.license;
   this.persist();this.state.claims=claims;this.state.error='';this.update();
  }catch(e){if(!startup)this.state.error=(e as Error).message;}
  finally{clearTimeout(timeout);this.state.busy=false;this.emit();}
 }
}
export const licenseClient=new LicenseClient();
