import { decrypt, encrypt, fail, json, keyed, random } from './protocol.mjs';

const inviteLifetime = 600;
const memberLimit = 12;
const itemLimit = 8_000;
const pullLimit = 400;
const changeLimit = 48;
const hex = /^[a-f0-9]{64}$/;
const itemKey = /^(?:(?:live|vod|series):\d{1,15}|ep:\d{1,15}:\d{1,15}|m3u:[a-f0-9]{64})$/;
const teamKey = /^team:[^\u0000-\u001f\u007f]{1,120}$/;
const text = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const safeInteger = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

function randomIndex(bound) {
  const values = new Uint32Array(1);
  const ceiling = 0x100000000 - 0x100000000 % bound;
  do crypto.getRandomValues(values); while (values[0] >= ceiling);
  return values[0] % bound;
}

function code() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const characters = Array.from({length: 4}, () => String(randomIndex(10)));
  for (let i = 0; i < 3; i++) characters.push(alphabet[randomIndex(alphabet.length)]);
  for (let i = characters.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [characters[i], characters[j]] = [characters[j], characters[i]];
  }
  return characters.join('');
}

const membership = (env, id) => env.DB.prepare(
  'SELECT group_id FROM sync_members WHERE device_id=?',
).bind(id).first();

async function status(env, id, now) {
  const [member, invite, waiting, label] = await Promise.all([
    membership(env, id),
    env.DB.prepare(
      'SELECT sync_invites.pending_id, devices.platform, sync_device_names.name FROM sync_invites LEFT JOIN devices ON sync_invites.pending_id=devices.id LEFT JOIN sync_device_names ON devices.id=sync_device_names.device_id WHERE sync_invites.owner_id=? AND sync_invites.expires>?',
    ).bind(id, now).first(),
    env.DB.prepare('SELECT 1 AS pending FROM sync_invites WHERE pending_id=? AND expires>?').bind(id, now).first(),
    env.DB.prepare('SELECT name FROM sync_device_names WHERE device_id=?').bind(id).first(),
  ]);
  const peers = member ? await env.DB.prepare(
    'SELECT devices.id, devices.platform, sync_device_names.name FROM sync_members JOIN devices ON sync_members.device_id=devices.id LEFT JOIN sync_device_names ON devices.id=sync_device_names.device_id WHERE group_id=? AND sync_members.device_id<>? ORDER BY linked_at, devices.id',
  ).bind(member.group_id, id).all() : {results: []};
  return {
    group: member?.group_id || null,
    pending: invite?.pending_id ? {id: invite.pending_id, platform: invite.platform, name: invite.name} : null,
    name: label?.name || '',
    waiting: !!waiting,
    peers: peers.results,
  };
}

async function rename(env, id, value) {
  if (typeof value !== 'string') fail('Ungültiger Gerätename.');
  const name = value.trim();
  if (!name || name.length > 40 || /[\u0000-\u001f\u007f]/.test(name)) fail('Der Gerätename muss 1 bis 40 Zeichen lang sein.');
  await env.DB.prepare(
    'INSERT INTO sync_device_names(device_id,name) VALUES(?,?) ON CONFLICT(device_id) DO UPDATE SET name=excluded.name WHERE name<>excluded.name',
  ).bind(id,name).run();
}

async function makeInvite(env, id, now) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const short = code();
    const qr = random();
    const inserted = await env.DB.prepare(
      'INSERT INTO sync_invites(owner_id,code_hash,qr_hash,expires) VALUES(?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET code_hash=excluded.code_hash,qr_hash=excluded.qr_hash,expires=excluded.expires,pending_id=NULL ON CONFLICT DO NOTHING RETURNING owner_id',
    ).bind(id, await keyed('sync-code:'+short, env.AUTH_PEPPER), await keyed('sync-qr:'+qr, env.AUTH_PEPPER), now + inviteLifetime).first();
    if (inserted) return {code: short, qr, expires: now + inviteLifetime};
  }
  fail('Kein freier Code verfügbar. Bitte erneut versuchen.', 503);
}

function normalizeProof(raw) {
  if (typeof raw !== 'string' || raw.length > 200) fail('Ungültiger Kopplungscode.');
  const qr = /^dado-sync:\/\/pair\/([A-Za-z0-9_-]{43})$/.exec(raw.trim());
  if (qr) return {value: qr[1], field:'qr_hash', label:'sync-qr:'};
  const short = raw.toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z0-9]{7}$/.test(short) || (short.match(/\d/g)?.length || 0) !== 4)
    fail('Der Code besteht aus vier Zahlen und drei Buchstaben.');
  return {value: short, field:'code_hash', label:'sync-code:'};
}

async function requestPair(env, id, proof, now) {
  const {value, field, label} = normalizeProof(proof);
  const digest = await keyed(label + value, env.AUTH_PEPPER);
  const matched = await env.DB.prepare(
    'SELECT owner_id, pending_id FROM sync_invites WHERE '+field+'=? AND expires>? AND owner_id<>?',
  ).bind(digest, now, id).first();
  if (!matched) fail('Der Kopplungscode ist ungültig oder abgelaufen.', 404);
  if (matched.pending_id === id) return;
  await env.DB.prepare('UPDATE sync_invites SET pending_id=NULL WHERE pending_id=? AND expires<=?').bind(id, now).run();
  const updated = await env.DB.prepare(
    'UPDATE OR IGNORE sync_invites SET pending_id=? WHERE owner_id=? AND '+field+'=? AND expires>? AND pending_id IS NULL RETURNING owner_id',
  ).bind(id, matched.owner_id, digest, now).first();
  if (!updated) fail('Für eines der Geräte wartet bereits eine Kopplungsanfrage.', 409);
}

async function approve(env, id, pending, now) {
  if (typeof pending !== 'string' || !/^D7C-[a-f0-9]{32}$/.test(pending)) fail('Ungültige Kopplungsanfrage.');
  const source = await membership(env, id), target = await membership(env, pending);
  const group = source?.group_id || crypto.randomUUID();
  if (target && target.group_id !== group) fail('Das andere Gerät gehört bereits zu einer Gerätegruppe.', 409);
  const results = await env.DB.prepare(
    'WITH request AS (SELECT owner_id,pending_id FROM sync_invites WHERE owner_id=? AND pending_id=? AND expires>? AND (SELECT COUNT(*) FROM sync_members WHERE group_id=?)<? AND NOT EXISTS(SELECT 1 FROM sync_members WHERE device_id IN (?,?) AND group_id<>?)) INSERT OR IGNORE INTO sync_members(device_id,group_id,linked_at) SELECT owner_id,?,? FROM request UNION ALL SELECT pending_id,?,? FROM request RETURNING device_id',
  ).bind(id,pending,now,group,memberLimit,id,pending,group,group,now,group,now).all();
  if (!results.results.length && target?.group_id !== group) fail('Anfrage abgelaufen oder Gerätegruppe voll.', 409);
  await env.DB.prepare('DELETE FROM sync_invites WHERE owner_id=? AND pending_id=?').bind(id,pending).run();
}

async function detach(env, id) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sync_invites WHERE owner_id=? OR pending_id=?').bind(id,id),
    env.DB.prepare('DELETE FROM sync_active_devices WHERE device_id=?').bind(id),
    env.DB.prepare(
      'DELETE FROM sync_items WHERE group_id=(SELECT group_id FROM sync_members WHERE device_id=?) AND NOT EXISTS(SELECT 1 FROM sync_members WHERE group_id=sync_items.group_id AND device_id<>?)',
    ).bind(id,id),
    env.DB.prepare('DELETE FROM sync_members WHERE device_id=?').bind(id),
  ]);
}

/** A followed team, the chosen leagues, or false once removed. */
function sportValue(key, value) {
  if (value === false && (key === 'leagues' || teamKey.test(key))) return false;
  if (key === 'leagues' && Array.isArray(value) && value.length <= 100 && value.every(id => /^[a-z0-9-]{1,40}$/.test(id))) return value;
  if (teamKey.test(key) && value && text(value.name,120) && value.name &&
      (value.sport === undefined || ['football','basketball','mma'].includes(value.sport)) &&
      (value.variant === undefined || text(value.variant,40)))
    return {name:value.name, sport:value.sport, variant:value.variant || undefined};
}

function validateChange(change, now) {
  if (!change || typeof change.key !== 'string' || (change.kind !== 'sport' && !itemKey.test(change.key)) ||
      !safeInteger(change.at, 0, now * 1000 + 300_000))
    fail('Ungültiger Synchronisierungsdatensatz.');
  if (change.kind === 'sport') {
    const value = sportValue(change.key, change.value);
    if (value !== undefined) return {key:change.key, kind:change.kind, at:change.at, value};
  }
  if (change.kind === 'favorite' && typeof change.value === 'boolean')
    return {key:change.key, kind:change.kind, at:change.at, value:change.value};
  const value = change.value;
  if (change.kind === 'history' && (value === null || (value && typeof value === 'object' &&
      safeInteger(value.position,0,604800) && safeInteger(value.duration,0,604800)))) {
    return {key:change.key, kind:change.kind, at:change.at,
      value:value === null ? null : {position:value.position,duration:value.duration}};
  }
  fail('Ungültige Synchronisierungswerte.');
}

const context = (group, profile, kind, key) => ['sync-v1', group, profile, kind, key].join(':');

async function consumeBudget(env, id, group, now) {
  const day = Math.floor(now / 86_400);
  const reset = (day + 1) * 86_400;
  const row = await env.DB.prepare(
    'INSERT INTO sync_daily_budget(device_id,day,used) SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM sync_active_devices WHERE device_id=? AND group_id=?) ON CONFLICT(device_id) DO UPDATE SET day=excluded.day,used=CASE WHEN sync_daily_budget.day<>excluded.day THEN 1 ELSE sync_daily_budget.used+1 END WHERE sync_daily_budget.day<>excluded.day OR sync_daily_budget.used<5 RETURNING used',
  ).bind(id, day, id, group).first();
  return {used: row?.used, reset};
}

async function transfer(env, id, input, now) {
  const member = await membership(env, id);
  if (!member) fail('Gerät ist noch nicht gekoppelt.', 409);
  const group = member.group_id;
  if (input.group !== group) fail('Die Gerätegruppe hat sich geändert.', 409);
  if (!hex.test(input.profileKey || '') || !safeInteger(input.cursor,0,Number.MAX_SAFE_INTEGER) ||
      !Array.isArray(input.changes) || input.changes.length>changeLimit)
    fail('Ungültige Synchronisierungsanfrage.');
  const profile = input.profileKey;
  const changes = input.changes.map(change => validateChange(change, now));
  const intent = input.intent;
  if (!['open','page','checkpoint','handoff'].includes(intent) ||
      (intent === 'page' && changes.length) ||
      (['checkpoint','handoff'].includes(intent) && !changes.length))
    fail('Ungültiger Synchronisierungszeitpunkt.');
  if (intent === 'open') await env.DB.prepare(
    'INSERT INTO sync_active_devices(group_id,device_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM sync_members WHERE device_id=? AND group_id=?) ON CONFLICT(group_id) DO UPDATE SET device_id=excluded.device_id WHERE device_id<>excluded.device_id',
  ).bind(group,id,id,group).run();
  let budget;
  if (intent === 'checkpoint') {
    budget = await consumeBudget(env, id, group, now);
    if (!budget.used) {
      const active = await env.DB.prepare('SELECT device_id FROM sync_active_devices WHERE group_id=?').bind(group).first();
      if (active?.device_id !== id) return json({error: 'Ein anderes Gerät ist aktiv.', inactive:true},409);
      return json({error: 'Tageslimit für Zwischenstände erreicht.', reset:budget.reset},429,{'Retry-After':String(budget.reset-now)});
    }
  }
  if (changes.length) await env.DB.batch(await Promise.all(changes.map(async change => {
    // The table only knows two kinds. Sport rows are stored as favorites and name their kind inside the encrypted part.
    const sport = change.kind === 'sport', stored = sport ? 'favorite' : change.kind;
    const key = await keyed(context(group,profile,change.kind,change.key),env.AUTH_PEPPER);
    const cipher = await encrypt({key:change.key,value:change.value,...(sport && {kind:change.kind})}, env.CRYPTO_KEY, context(group,profile,stored,key));
    return env.DB.prepare(
      'INSERT OR REPLACE INTO sync_items(group_id,profile_key,kind,item_key,changed_ms,cipher) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sync_members WHERE device_id=? AND group_id=?) AND NOT EXISTS(SELECT 1 FROM sync_items WHERE group_id=? AND profile_key=? AND kind=? AND item_key=? AND changed_ms>=?) AND (EXISTS(SELECT 1 FROM sync_items WHERE group_id=? AND profile_key=? AND kind=? AND item_key=?) OR (SELECT COUNT(*) FROM sync_items WHERE group_id=?)<?)',
    ).bind(group,profile,stored,key,change.at,cipher,id,group,
      group,profile,stored,key,change.at,group,profile,stored,key,group,itemLimit);
  })));
  const result = await env.DB.prepare(
    'SELECT seq,kind,item_key,changed_ms,cipher FROM sync_items WHERE group_id=? AND profile_key=? AND seq>? AND EXISTS(SELECT 1 FROM sync_members WHERE device_id=? AND group_id=?) ORDER BY seq LIMIT ?',
  ).bind(group,profile,input.cursor,id,group,pullLimit+1).all();
  if ((await membership(env,id))?.group_id !== group) fail('Gerät wurde getrennt.',409);
  const page = result.results.slice(0,pullLimit);
  const entries = (await Promise.all(page.map(async row => ({
    kind:row.kind, at:row.changed_ms,
    ...await decrypt(row.cipher,env.CRYPTO_KEY,context(group,profile,row.kind,row.item_key)),
  })))).filter(entry => entry.kind !== 'sport' || input.sport === true); // Apps up to 1.0.9 do not know sport.
  return json({group, cursor:page.at(-1)?.seq || input.cursor, more:result.results.length>pullLimit, entries, budget});
}

export async function deviceSync(env, action, id, input, now) {
  switch (action) {
    case 'status': return json(await status(env,id,now));
    case 'invite': {
      const invite = await makeInvite(env,id,now);
      return json({...await status(env,id,now), ...invite},201);
    }
    case 'join': await requestPair(env,id,input.proof,now); return json(await status(env,id,now));
    case 'approve': await approve(env,id,input.pending,now); return json(await status(env,id,now));
    case 'cancel':
      await env.DB.prepare('DELETE FROM sync_invites WHERE owner_id=? OR pending_id=?').bind(id,id).run();
      return json(await status(env,id,now));
    case 'leave': await detach(env,id); return json(await status(env,id,now));
    case 'name': await rename(env,id,input.name); return json(await status(env,id,now));
    case 'exchange': return transfer(env,id,input,now);
    default: fail('Nicht gefunden.',404);
  }
}
