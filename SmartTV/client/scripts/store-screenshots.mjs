// Store screenshots of the TV client with an invented library: 1920x1080 PNGs.
// Usage: node scripts/store-screenshots.mjs <output-directory>
// Builds a temporary client with a throwaway license key, captures the shots in Chromium
// and restores the production build afterwards. No real provider, brand or account appears.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { fingerprint, signLicense } from '../../../licensing/shared/protocol.mjs';

const output = path.resolve(process.argv[2] || 'store-screenshots');
const root = fileURLToPath(new URL('..', import.meta.url));
process.chdir(root);
await mkdir(output, { recursive: true });
const local = new URL('../../../licensing/.local/', import.meta.url);
await mkdir(local, { recursive: true });
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const config = new URL('store-shot-config.json', local);
await writeFile(config, JSON.stringify({ enabled: true, apiUrl: 'https://license-fixture.invalid',
  keys: { 'ui-test': await crypto.subtle.exportKey('jwk', pair.publicKey) } }));
const secret = await crypto.subtle.exportKey('jwk', pair.privateKey);
const build = env => {
  const p = spawnSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit', env: { ...process.env, ...env } });
  if (p.status !== 0) throw Error('TV client build failed');
};

const palette = ['#1f6feb', '#d9480f', '#2b8a3e', '#7048e8', '#c2255c', '#0b7285', '#e67700', '#5c940d'];
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const channels = ['Dado News 24', 'Arena Sport HD', 'Entdecker TV', 'Planet Doku', 'Kinderwelt', 'Kunterbunt TV',
  'Kultur Doku', 'Forum Live', 'Hintergrund Info', 'Aktuell 24', 'Stadt Nachrichten', 'Arena Sport 2',
  'Musik Welle', 'Kino Klassik', 'Reise Kanal', 'Küche & Genuss', 'Natur Pur', 'Wissen Plus',
  'Comedy Zone', 'Serien Nacht', 'Motor TV', 'Gesund Leben', 'Regional Nord', 'Regional Süd'];
const categories = ['Nachrichten', 'Sport', 'Dokumentation', 'Kinder', 'Unterhaltung', 'Regional'];
const movies = ['Nordlicht', 'Der stille Hafen', 'Sternenfall', 'Die letzte Fähre', 'Leuchtturm', 'Grenzland',
  'Morgenrot', 'Akte 7', 'Sommer am See', 'Die Brücke im Nebel', 'Zeitreise', 'Bergwind'];
const series = ['Leuchtturm', 'Akte 7', 'Kanalzone', 'Die Werkstatt', 'Inselleben', 'Stadtgeflüster'];
const logo = (name, i) => `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">` +
  `<rect width="320" height="180" rx="24" fill="${palette[i % palette.length]}"/>` +
  `<text x="160" y="108" font-family="Arial,sans-serif" font-size="64" font-weight="700" fill="#fff" text-anchor="middle">` +
  `${esc(name.split(' ').map(w => w[0]).join('').slice(0, 3))}</text></svg>`;
const poster = (name, i) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">` +
  `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${palette[i % palette.length]}"/>` +
  `<stop offset="1" stop-color="#0b1220"/></linearGradient></defs><rect width="400" height="600" fill="url(#g)"/>` +
  `<circle cx="${120 + (i * 53) % 180}" cy="${170 + (i * 37) % 120}" r="${70 + (i * 13) % 50}" fill="#ffffff" opacity=".14"/>` +
  `<rect x="40" y="470" width="${120 + (i * 29) % 160}" height="10" rx="5" fill="#fff" opacity=".35"/></svg>`;
const programmes = [
  [['Abendjournal', 'Aktuelle Themen des Tages, kompakt erklärt.'], ['Wetter & Verkehr', 'Die Aussichten für morgen.'], ['Spätausgabe', 'Der Tag im Überblick.']],
  [['Fußball live', 'Das Spitzenspiel des Abends mit Analyse.'], ['Sportschau kompakt', 'Alle Tore und Höhepunkte.'], ['Boxen', 'Der Titelkampf.']],
  [['Wildes Island', 'Vulkane, Gletscher und Polarfüchse.'], ['Tiefsee', 'Leben im Dunkeln.'], ['Wüstenwelten', 'Überleben in der Hitze.']],
  [['Die Pyramiden', 'Neue Funde im Tal der Könige.'], ['Sternstunden', 'Eine Reise durch das All.'], ['Urzeit', 'Als Riesen die Erde beherrschten.']],
  [['Abenteuer im Wald', 'Zeichentrick für Kinder.'], ['Bastelzeit', 'Basteln mit einfachen Mitteln.'], ['Gute-Nacht-Geschichte', 'Zum Einschlafen.']],
];
const still = i => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">` +
  `<defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palette[(i + 2) % palette.length]}"/>` +
  `<stop offset="1" stop-color="#0b1220"/></linearGradient></defs><rect width="640" height="360" fill="url(#s)"/>` +
  `<path d="M0 ${250 + i * 9} Q 160 ${200 + i * 7} 320 ${240 + i * 5} T 640 ${220 + i * 8} V360 H0Z" fill="#000" opacity=".3"/>` +
  `<circle cx="${480 - i * 40}" cy="${90 + i * 10}" r="34" fill="#fff" opacity=".25"/></svg>`;
const plot = 'Ein abgelegener Leuchtturm, ein verschwundener Wärter und ein Dorf voller Geheimnisse. Eine junge Kommissarin kehrt an die Küste zurück.';

async function api(url) {
  const action = url.searchParams.get('action'), now = Math.floor(Date.now() / 1000);
  if (!action) return { user_info: { auth: 1 } };
  if (action.endsWith('_categories')) return categories.map((category_name, i) => ({ category_id: String(i + 1), category_name }));
  if (action === 'get_live_streams') return channels.map((name, i) => ({ stream_id: i + 1, num: i + 1, name,
    category_id: String((i % categories.length) + 1), stream_icon: `https://art.invalid/logo/${i}.svg` }));
  if (action === 'get_vod_streams') return movies.map((name, i) => ({ stream_id: 100 + i, name, category_id: String((i % 4) + 1),
    stream_icon: `https://art.invalid/poster/${i}.svg`, container_extension: 'mp4', rating: String(6 + (i % 4)) }));
  if (action === 'get_series') return series.map((name, i) => ({ series_id: 200 + i, name, category_id: String((i % 4) + 1),
    cover: `https://art.invalid/series/${i}.svg`, plot }));
  if (action === 'get_short_epg' || action === 'get_simple_data_table') {
    const id = Number(url.searchParams.get('stream_id')) || 1, shows = programmes[(id - 1) % programmes.length];
    return { epg_listings: shows.map(([title, description], n) => ({ title, description,
      start_timestamp: now - 900 + n * 2400 - (id % 3) * 300, stop_timestamp: now + 1500 + n * 2400 - (id % 3) * 300 })) };
  }
  if (action === 'get_vod_info') return { info: { plot, genre: 'Drama', releasedate: '2024', duration: '01:42:00' } };
  if (action === 'get_series_info') return { info: { plot, genre: 'Krimi' }, episodes: { 1: [1, 2, 3, 4, 5].map(n => ({
    id: 300 + n, title: ['Der Anfang', 'Nebel', 'Spurensuche', 'Die Wende', 'Heimkehr'][n - 1], season: 1, episode_num: n,
    container_extension: 'mp4', info: { plot, duration: '00:45:00', movie_image: `https://art.invalid/still/${n}.svg` } })) } };
  return [];
}

const clip = await readFile('../../ios/Resources/Playback.mp4');
build({ DADO_LICENSE_TEST_CONFIG: fileURLToPath(config) });
const server = spawn(process.execPath, ['scripts/serve.mjs'], { stdio: 'ignore', env: { ...process.env, PORT: '18496' } });
const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' }));
try {
  await new Promise(r => setTimeout(r, 800));
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.route('https://license-fixture.invalid/**', r => r.fulfill({ status: 404, json: { code: 'NOT_APPROVED' } }));
  await page.route(/^https:\/\/(api\.github\.com|raw\.githubusercontent\.com|dado-connect\.)/, r =>
    r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.route('https://art.invalid/**', r => {
    const [, kind, id] = new URL(r.request().url()).pathname.split('/'), i = parseInt(id, 10);
    return r.fulfill({ contentType: 'image/svg+xml', body: kind === 'logo' ? logo(channels[i], i) : kind === 'still' ? still(i) : kind === 'series' ? poster(series[i], i + 3) : poster(movies[i], i) });
  });
  await page.route('https://demo-provider.invalid/**', async r => {
    const url = new URL(r.request().url());
    if (url.pathname.startsWith('/series/')) return r.fulfill({ status: 404, body: '' });
    if (url.pathname !== '/player_api.php') { if (process.env.DEBUG_SHOTS) console.log('media', url.pathname); return r.fulfill({ contentType: 'video/mp4', body: clip }); }
    return r.fulfill({ json: await api(url), headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  const subject = await fingerprint('samsung', 'store-shot-device'), now = Math.floor(Date.now() / 1000);
  const token = await signLicense({ v: 1, product: 'dado-player', subject, platform: 'samsung', license_id: 'store-shot',
    kind: 'permanent', started_at: now, issued_at: now, expires_at: null }, secret, 'ui-test');
  const profile = { id: 'demo', name: 'Demo', kind: 'Xtream', host: 'https://demo-provider.invalid',
    username: 'demo', password: 'demo', m3uUrl: '', epgUrl: '' };
  await page.addInitScript(({ token, now, profile }) => {
    const api = window.webapis ||= {};
    api.productinfo = { getDuid: () => 'store-shot-device' };
    api.network = { getMac: () => '02:00:00:00:00:01' };
    if (!localStorage.getItem('dado.license.v1')) {
      localStorage.setItem('dado.license.v1', JSON.stringify({ token, high: now, lastCheck: now }));
      localStorage.setItem('dado.tv.v1', JSON.stringify({ version: 1, profiles: [profile], settings: { liveFormat: 'ts' } }));
    }
  }, { token, now, profile });
  if (process.env.DEBUG_SHOTS) { page.on('console', m => console.log('console', m.text())); console.log('browser', browser.version()); }
  const shot = async name => { await page.waitForTimeout(1500); await page.screenshot({ path: path.join(output, name + '.png') }); };
  await page.goto('http://127.0.0.1:18496/');
  await page.locator('.shell[data-focus-scope="home"]').waitFor({ timeout: 20000 });
  await shot('01-home');
  const open = async label => {
    const back = page.getByRole('button', { name: '‹ Zurück', exact: true });
    if (await back.count()) { await back.first().click(); await page.waitForTimeout(500); }
    await page.getByText(label, { exact: true }).first().click();
  };
  await open('Live-TV');
  await page.getByText('Dado News 24', { exact: true }).first().click();
  await shot('02-live');
  await open('Filme');
  await shot('03-movies');
  await open('Serien');
  await shot('04-series');
  await page.getByText(series[0], { exact: true }).first().click();
  await shot('05-series-detail');
  console.log('Store screenshots: ' + output);
} finally {
  await browser.close();
  server.kill();
  build({});
}
