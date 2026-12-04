import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const [apk, output] = process.argv.slice(2);
const app = 'com.tarik.dadoplayer.tv';
const origin = 'http://10.0.2.2:18498';
const adb = (...args) => execFileSync('adb', args, {timeout: 30_000, maxBuffer: 16 * 1024 * 1024});
const clip = await readFile('ios/Resources/Playback.mp4');
const category = [{category_id: '1', category_name: 'Testbibliothek'}];
const artwork = kind => origin + '/artwork/' + kind;
const library = {
  get_live_categories: category,
  get_vod_categories: category,
  get_series_categories: category,
  get_live_streams: Array.from({length: 12}, (_, i) => ({
    stream_id: i + 1, num: i + 1, name: 'Dado Kanal ' + (i + 1), category_id: '1',
    stream_icon: artwork('channel') + '?channel=' + (i + 1),
  })),
  get_vod_streams: [{stream_id: 21, name: 'Demo Film', category_id: '1',
    stream_icon: artwork('poster'), container_extension: 'mp4'}],
  get_series: [{series_id: 22, name: 'Demo Serie', category_id: '1',
    cover: artwork('poster'), plot: 'Eine kurze Beschreibung für die Testbibliothek.'}],
  get_vod_info: {info: {plot: 'Ein Film für die Testbibliothek.', movie_image: artwork('poster')}},
  get_series_info: {episodes: Object.fromEntries([1, 2, 3].map(season => [season,
    Array.from({length: 5}, (_, i) => ({id: 100 + 10 * season + i, season,
      episode_num: i + 1, title: 'Folge ' + (i + 1), container_extension: 'mp4'}))]))},
};
const server = createServer((request, response) => {
  const url = new URL(request.url, origin);
  if (url.pathname === '/player_api.php') {
    const action = url.searchParams.get('action');
    response.writeHead(200, {'Content-Type': 'application/json'});
    response.end(JSON.stringify(action ? library[action] ?? [] : {user_info: {auth: 1}}));
  } else if (url.pathname.startsWith('/artwork/')) {
    const [width, height] = url.pathname.endsWith('/channel') ? [180, 90] : [160, 240];
    response.writeHead(200, {'Content-Type': 'image/svg+xml'});
    response.end('<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height
      + '"><rect width="100%" height="100%" fill="#315c78"/><circle cx="50%" cy="50%" r="32" fill="#9adadc"/></svg>');
  } else {
    response.writeHead(200, {'Content-Type': 'video/mp4', 'Content-Length': clip.length});
    response.end(clip);
  }
});

async function waitFor(probe, description, milliseconds = 18_000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    const result = await probe();
    if (result) return result;
    await delay(250);
  }
  throw new Error('Timed out waiting for ' + description);
}

async function webView() {
  const pid = await waitFor(() => adb('shell', 'pidof ' + app + ' || true').toString().trim(), 'Google TV app');
  adb('forward', 'tcp:18497', 'localabstract:webview_devtools_remote_' + pid);
  const target = await waitFor(async () => {
    try {
      const response = await fetch('http://127.0.0.1:18497/json/list', {signal: AbortSignal.timeout(1500)});
      return (await response.json()).find(page => page.url.includes('/assets/tv/index.html'));
    } catch {
      return undefined;
    }
  }, 'packaged WebView');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, {once: true});
    socket.addEventListener('error', reject, {once: true});
  });
  let id = 0;
  return {
    close: () => socket.close(),
    async evaluate(expression) {
      const command = ++id;
      return new Promise((resolve, reject) => {
        function settle(event) {
          const message = JSON.parse(event.data);
          if (message.id !== command) return;
          socket.removeEventListener('message', settle);
          clearTimeout(timer);
          const issue = message.error ?? message.result?.exceptionDetails;
          if (issue) reject(new Error(issue.exception?.description ?? issue.message ?? issue.text));
          else resolve(message.result.result.value);
        }
        const timer = setTimeout(() => {
          socket.removeEventListener('message', settle);
          reject(new Error('WebView did not answer Runtime.evaluate'));
        }, 5000);
        socket.addEventListener('message', settle);
        socket.send(JSON.stringify({id: command, method: 'Runtime.evaluate',
          params: {expression, returnByValue: true, awaitPromise: true}}));
      });
    },
  };
}

await new Promise(resolve => server.listen(18498, '127.0.0.1', resolve));
let page;
try {
  await mkdir(output, {recursive: true});
  console.log(adb('shell', 'wm', 'size').toString().trim());
  adb('install', '-r', apk);
  adb('shell', 'am', 'start', '-W', '-n', app + '/.GoogleTvActivity');
  page = await webView();
  const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const visible = selector => waitFor(() => page.evaluate(
    '(() => {const e = ' + query(selector) + '; return !!e && e.getBoundingClientRect().height > 0})()',
  ), selector);
  async function click(selector) {
    await visible(selector);
    await page.evaluate(query(selector) + '.click()');
  }
  async function capture(name) {
    await page.evaluate('document.fonts.ready.then(() => true)');
    await delay(180);
    const png = adb('exec-out', 'screencap', '-p');
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.ok(png.readUInt32BE(16) > png.readUInt32BE(20), 'Google TV screenshot must be landscape');
    await writeFile(join(output, name + '.png'), png);
    console.log(name);
  }
  const back = () => adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await visible('.welcome .profile-form');
  assert.equal(await page.evaluate('typeof window.DadoGoogleTv.postMessage'), 'function');
  await capture('anmeldung');

  const profile = {id: 'audit', name: 'TV Demo', kind: 'Xtream', host: origin,
    username: 'demo', password: 'demo', m3uUrl: '', epgUrl: ''};
  for (const layout of ['classic', 'modern']) {
    const home = layout === 'classic' ? '.classic-dashboard' : '.navigation';
    const state = {version: 1, profiles: [profile], activeProfile: profile.id,
      settings: {interfaceLayout: layout, autoplayLast: false}};
    await page.evaluate('localStorage.setItem("dado.tv.v1", ' + JSON.stringify(JSON.stringify(state)) + ')');
    await page.evaluate('setTimeout(() => location.reload(), 0)');
    await visible(home);
    await waitFor(() => page.evaluate('document.querySelector(".shell")?.dataset.focusScope === "home"'), 'start menu');
    await capture(layout + '-start');
    for (const [view, content] of [
      ['live', '.channel-list .channel'], ['vod', '.catalog-poster'],
      ['series', '.catalog-poster'], ['favorites', '.personal-main'], ['history', '.personal-main'],
    ]) {
      await click('.shell button[data-focus-key="' + view + '"]');
      await visible(content);
      if (view === 'live') {
        await waitFor(() => page.evaluate('!!document.activeElement?.closest(".category-list")'), 'Live TV category focus');
        const first = await page.evaluate('document.activeElement?.textContent');
        adb('shell', 'input', 'keyevent', 'KEYCODE_DPAD_DOWN');
        await waitFor(() => page.evaluate('!!document.activeElement?.closest(".category-list") && document.activeElement.textContent !== ' + JSON.stringify(first)), 'D-pad category movement');
      }
      await capture(layout + '-' + view);
      if (view === 'vod' || view === 'series') {
        await click('.catalog-poster');
        await visible('.catalog-details');
        await capture(layout + '-' + view + '-details');
        back();
        await visible('.catalog-poster');
      }
      if (layout === 'classic') back();
      else await click('.navigation button[data-focus-key="home"]');
      await waitFor(() => page.evaluate('document.querySelector(".shell")?.dataset.focusScope === "home"'), 'return to start');
    }
    await click('.shell button[data-focus-key="settings"]');
    await visible('.settings-overview');
    const sections = await page.evaluate('[...document.querySelectorAll(".settings-sections button")].map(b => b.dataset.focusKey)');
    assert.equal(sections.length, 12);
    await capture(layout + '-einstellungen');
    for (const section of sections) {
      await click('.settings-sections button[data-focus-key="' + section + '"]');
      await visible('[data-settings-section="' + section + '"] h2');
      await capture(layout + '-settings-' + section);
      if (section === 'advanced') {
        await page.evaluate('[...document.querySelectorAll("[data-settings-section=advanced] button")].find(b => b.textContent.trim() === "Integriertes Testvideo abspielen").click()');
        await visible('.vod-player');
        await waitFor(() => page.evaluate('document.querySelector(".seek-bar progress")?.value > 0'), 'advancing test video');
        await click('.vod-player .player-play-toggle');
        await capture(layout + '-player');
        await click('.vod-player .player-options-toggle');
        await visible('.vod-player .player-options');
        await capture(layout + '-player-bildformat');
        back();
        await waitFor(() => page.evaluate('!document.querySelector(".player-options")'), 'closed picture format');
        back();
        await waitFor(() => page.evaluate('!document.querySelector(".vod-player")'), 'closed player');
      }
      back();
      await visible('.settings-overview');
    }
  }
} finally {
  page?.close();
  server.closeAllConnections();
  server.close();
}
