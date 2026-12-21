import {useEffect,useMemo,useState} from 'preact/hooks';
import type {Catalog,Profile} from './types';
import {ParentalControls,emptyPolicy,lockKey,withPin} from './parental';
import {TVInput} from './input';
import {TVSelect} from './select';
import {t} from './i18n';
export function ParentalPanel({controls,catalog,profile,onChange}:{controls:ParentalControls;catalog:Catalog;profile:Profile|null;onChange:()=>void}) {
  const [,render]=useState(0),[authenticated,auth]=useState(false),[pin,setPin]=useState(''),[first,setFirst]=useState(''),[changing,change]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[kind,setKind]=useState<'live'|'vod'|'series'>('live'),[query,setQuery]=useState(''),[limit,setLimit]=useState(40);
  controls.changed=()=>{render(n=>n+1);onChange();};
  useEffect(()=>{
    auth(false);setPin('');setFirst('');change(false);setError('');setQuery('');setLimit(40);
    if(controls.open)requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('[data-parental] button')?.focus());
  },[controls.open,controls.pending]);
  const rows=useMemo(()=>catalog[kind].filter(i=>i.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())),[catalog,kind,query]);
  if(!controls.open)return null;
  const setup=!controls.enabled||changing;
  const pinView=setup||!authenticated||!!controls.pending;
  const run=async(action:()=>Promise<void>|void)=>{setBusy(true);setError('');try{await action();}catch(e){setError((e as Error).message);}finally{setBusy(false);setPin('');}};
  return <div class="scrim parental-scrim"><section class={`modal glass parental-modal${pinView ? " parental-pin" : ""}`} role="dialog" aria-modal="true" aria-label={t("Elternsperre", "Parental lock")} data-parental>
    <h1>{t("Elternsperre", "Parental lock")}</h1>
    <p role="status">{error}</p>
    {pinView?<>
      <p>{setup?(first?t('Neue PIN bestätigen', 'Confirm new PIN'):t('Neue PIN: genau vier Ziffern', 'New PIN: exactly four digits')):t('Geschützt · Eltern-PIN eingeben', 'Protected · Enter parental PIN')}</p>
      {controls.pending&&<h2>{controls.pending.name}</h2>}
      <output aria-label={t("PIN-Eingabe", "PIN entry")}>{'●'.repeat(pin.length)}{'○'.repeat(4-pin.length)}</output>
      <div class="parental-keypad">{['1','2','3','4','5','6','7','8','9','','0','Löschen'].map(n=>n ? <button aria-label={n==='Löschen'?t('Löschen', 'Delete'):n} disabled={busy} onClick={()=>setPin(v=>n==='Löschen'?v.slice(0,-1):(v+n).slice(0,4))}>{n==='Löschen'?'⌫':n}</button> : <span aria-hidden="true" />)}</div>
      <div class="parental-actions">
      <button class="primary" disabled={busy||pin.length!==4} onClick={()=>void run(async()=>{
        if(setup){
          if(!first){setFirst(pin);return;}
          if(first!==pin){setFirst('');throw Error(t('PINs stimmen nicht überein. Bitte erneut einrichten.', 'PINs do not match. Please try again.'));}
          const revision=controls.revision,next=await withPin(controls.policy,pin);
          if(revision!==controls.revision||!controls.open)return;
          controls.persist(next);setFirst('');change(false);auth(true);
        }else{await controls.authenticate(pin);auth(true);}
      })}>{setup?(first?t('PIN speichern', 'Save PIN'):t('Weiter', 'Next')):t('Entsperren', 'Unlock')}</button>
        <button onClick={()=>controls.close()}>{t("Abbrechen", "Cancel")}</button>
      </div>
    </>:<>
      <button onClick={()=>controls.close()}>{t("Zurück / Abbrechen", "Back / Cancel")}</button>
      <p>{t("Gesperrte Serien schützen alle Staffeln und Folgen. Die Auswahl gilt für das jeweilige Anbieterprofil auf diesem Gerät.", "Locked series protect all seasons and episodes. Selections apply to each provider profile on this device.")}</p>
      <button disabled={busy} onClick={()=>change(true)}>{t("PIN ändern", "Change PIN")}</button>
      <button disabled={busy} onClick={()=>void run(()=>{controls.persist(emptyPolicy());controls.close();})}>{t("Elternsperre ausschalten", "Turn off parental lock")}</button>
      <TVSelect value={kind} options={[["live",t("Sender", "Channels")],["vod",t("Filme", "Movies")],["series",t("Serien", "Series")]]} onChange={v=>{setKind(v as typeof kind);setLimit(40);}}/>
      <TVInput aria-label={t("Inhalte suchen", "Search content")} placeholder={t("Inhalte suchen …", "Search content …")} value={query} onInput={e=>{setQuery(e.currentTarget.value);setLimit(40);}}/>
      {!profile?<p>{t("Zuerst ein Anbieterprofil anmelden.", "Sign in to a provider profile first.")}</p>:<div class="parental-items">{rows.slice(0,limit).map(item=>{
        const key=lockKey(profile.id,item),locked=controls.locked(profile.id,item);
        return <button disabled={busy} aria-pressed={locked} onClick={()=>void run(()=>controls.persist({...controls.policy,blocked:locked?controls.policy.blocked.filter(k=>k!==key):[...controls.policy.blocked,key]}))}>{locked?t('Gesperrt · ', 'Locked · '):t('Freigegeben · ', 'Allowed · ')}{item.name}</button>;
      })}{rows.length>limit&&<button onClick={()=>setLimit(n=>n+40)}>{t("Weitere Inhalte anzeigen", "Show more content")}</button>}</div>}
    </>}
  </section></div>;
}
