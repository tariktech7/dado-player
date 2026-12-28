// Google TV UI evidence: drives the packaged WebView over CDP and captures screenshots via ADB.
//
// Device selection: ANDROID_SERIAL pins the target; otherwise exactly one online emulator must be
// attached. Every ADB call is sent with an explicit `-s <serial>`.
//
// Exit codes separate infrastructure from product findings:
//   1  UI/assertion failure (product behaviour under test)
//   2  ADB/emulator failure (device lost, adb timeout, adb error) - not a UI verdict
//   3  WebView DevTools (CDP) connection closed or failed - not a UI verdict by itself
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {PNG} from 'pngjs';
import {fingerprint, signLicense} from '../../licensing/shared/protocol.mjs';

const [apk, output, fixtureKey] = process.argv.slice(2);
const app = 'com.tarik.dadoplayer.tv';
const origin = 'http://10.0.2.2:18498';

class AdbError extends Error { name = 'AdbError'; }
class CdpError extends Error { name = 'CdpError'; }

// Asynchronous so the fixture server and the CDP socket keep running while adb transfers frames.
function runAdb(args, timeout = 30_000) {
  return new Promise((resolve, reject) => {
    execFile('adb', args, {timeout, maxBuffer: 32 * 1024 * 1024, encoding: 'buffer'}, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      const detail = stderr?.toString().trim() || error.message;
      reject(new AdbError('adb ' + args.join(' ') + ' failed'
        + (error.killed ? ' (killed after ' + timeout + ' ms)' : '') + ': ' + detail));
    });
  });
}
let serial;
const adb = (...args) => runAdb(['-s', serial, ...args]);

async function resolveSerial() {
  const devices = (await runAdb(['devices'], 10_000)).toString().split('\n').slice(1)
    .map(line => line.trim().split(/\s+/)).filter(([id]) => id);
  const requested = process.env.ANDROID_SERIAL?.trim();
  if (requested) {
    const state = devices.find(([id]) => id === requested)?.[1];
    if (state !== 'device') throw new AdbError('ANDROID_SERIAL ' + requested + ' is ' + (state ?? 'not attached'));
    return requested;
  }
  const online = devices.filter(([id, state]) => id.startsWith('emulator-') && state === 'device');
  if (online.length !== 1) {
    throw new AdbError('Expected exactly one online emulator, found: '
      + (devices.map(entry => entry.join(' ')).join(', ') || 'none'));
  }
  return online[0][0];
}

const clip = await readFile('ios/Resources/Playback.mp4');
// One plain colour per channel, all with Dolby sound the WebView cannot decode.
const dolby = process.env.DADO_DOLBY_CLIPS
  && await Promise.all(['red', 'blue'].map(color => readFile(join(process.env.DADO_DOLBY_CLIPS, color + '.ts'))));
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
  } else if (dolby && /^\/live\/.*\/[12]\.ts$/.test(url.pathname)) {
    const video = dolby[Number(url.pathname.at(-4)) - 1];
    response.writeHead(200, {'Content-Type': 'video/mp2t', 'Content-Length': video.length});
    response.end(video);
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
  throw new Error('Timed out waiting for ' + (typeof description === 'function' ? description() : description));
}

async function webView() {
  const pid = await waitFor(async () => (await adb('shell', 'pidof ' + app + ' || true')).toString().trim(), 'Google TV app');
  await adb('forward', 'tcp:18497', 'localabstract:webview_devtools_remote_' + pid);
  const target = await waitFor(async () => {
    try {
      const response = await fetch('http://127.0.0.1:18497/json/list', {signal: AbortSignal.timeout(1500)});
      return (await response.json()).find(page => page.url.includes('/assets/tv/index.html'));
    } catch {
      return undefined;
    }
  }, 'packaged WebView');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let closed, intentional = false;
  socket.addEventListener('close', event => {
    closed = new CdpError('WebView CDP socket closed (code ' + event.code + (event.reason ? ', ' + event.reason : '') + ')');
    if (!intentional) console.error(closed.message);
    for (const fail of pending.values()) fail(closed);
    pending.clear();
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, {once: true});
    socket.addEventListener('error', () => reject(new CdpError('WebView CDP socket failed to open')), {once: true});
  });
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    pending.get(message.id)?.(null, message);
  });
  let id = 0;
  return {
    close: () => { intentional = true; socket.close(); },
    evaluate(expression) {
      if (closed) return Promise.reject(closed);
      const command = ++id;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(command);
          reject(new CdpError('WebView did not answer Runtime.evaluate within 15 s: ' + expression.slice(0, 100)));
        }, 15_000);
        pending.set(command, (failure, message) => {
          pending.delete(command);
          clearTimeout(timer);
          if (failure) return reject(failure);
          const issue = message.error ?? message.result?.exceptionDetails;
          if (issue) reject(new Error(issue.exception?.description ?? issue.message ?? issue.text));
          else resolve(message.result.result.value);
        });
        socket.send(JSON.stringify({id: command, method: 'Runtime.evaluate',
          params: {expression, returnByValue: true, awaitPromise: true}}));
      });
    },
  };
}

await new Promise(resolve => server.listen(18498, '127.0.0.1', resolve));
let page;
try {
  serial = await resolveSerial();
  console.log('Using device ' + serial);
  await mkdir(output, {recursive: true});
  console.log((await adb('shell', 'wm', 'size')).toString().trim());
  await adb('install', '-r', apk);
  await adb('shell', 'am', 'start', '-W', '-n', app + '/.GoogleTvActivity');
  page = await webView();
  const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const visible = selector => waitFor(() => page.evaluate(
    '(() => {const e = ' + query(selector) + '; return !!e && e.getBoundingClientRect().height > 0})()',
  ), selector);
  const viewReady = view => waitFor(() => page.evaluate(
    '!!' + query(`.shell[data-focus-scope="${view}"]`),
  ), view + ' view');
  async function click(selector) {
    await visible(selector);
    await page.evaluate(query(selector) + '.click()');
  }
  async function save(name, png) {
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.ok(png.readUInt32BE(16) > png.readUInt32BE(20), 'Google TV screenshot must be landscape');
    await writeFile(join(output, name + '.png'), png);
    console.log(name);
  }
  async function capture(name) {
    // The WebView DOM can be ready before Android has presented the new surface.
    await page.evaluate(`Promise.race([
      document.fonts.ready.then(() => new Promise(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
      })),
      new Promise(resolve => setTimeout(resolve, 750)),
    ])`);
    await delay(900);
    await save(name, await adb('exec-out', 'screencap', '-p'));
  }
  async function captureClassicHomeFrame(name) {
    const tile = await page.evaluate(`(() => {
      const box = document.querySelector('.classic-primary [data-focus-key="vod"]').getBoundingClientRect();
      return [(box.left + box.width / 4) / innerWidth, (box.top + box.height / 4) / innerHeight];
    })()`);
    const screenshot = await waitFor(async () => {
      // The orange film tile confirms that Android presented the home surface.
      const frame = await adb('exec-out', 'screencap', '-p');
      const {width, height, data} = PNG.sync.read(frame);
      if (width <= height) return false;
      const index = (Math.floor(tile[1] * height) * width + Math.floor(tile[0] * width)) * 4;
      const [red, green, blue] = data.subarray(index, index + 3);
      return red > green + 25 && green > blue + 15 && frame;
    }, 'presented classic home frame');
    await save(name, screenshot);
  }
  const back = () => adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  // First start: read the terms to the end and accept them with the remote control.
  await visible('[data-terms-gate] .terms-body');
  assert.equal(await page.evaluate(query('[data-terms-accept]') + '.disabled'), true);
  assert.equal(await page.evaluate('!!' + query('[data-license-gate]')), false);
  await capture('nutzungsbedingungen');
  await waitFor(async () => {
    if (await page.evaluate('!!document.activeElement?.matches("[data-terms-accept]")')) return true;
    await adb('shell', 'input', 'keyevent', 'KEYCODE_DPAD_DOWN');
    return false;
  }, 'terms accept button', 60_000);
  await adb('shell', 'input', 'keyevent', 'KEYCODE_DPAD_CENTER');
  await visible('[data-license-gate] .license-actions');
  const {termsAccepted} = await page.evaluate('JSON.parse(localStorage.getItem("dado.tv.v1")).settings');
  assert.ok(termsAccepted >= 1);
  assert.equal(await page.evaluate('typeof window.DadoGoogleTv.postMessage'), 'function');
  const identity = await page.evaluate("fetch('/assets/tv/device-identity.json').then(response => response.json())");
  assert.match(identity.id, /^[a-f0-9]{16}$/);
  await waitFor(() => page.evaluate('!document.querySelector(".license-actions button").disabled'), 'available trial button');
  await capture('lizenz-start');
  const now = Math.floor(Date.now()/1000);
  const subject = await fingerprint('android-tv',identity.id);
  const token = await signLicense({v:1,product:'dado-player',subject,platform:'android-tv',
    license_id:'ui-fixture',kind:'permanent',started_at:now,issued_at:now,expires_at:null},
    JSON.parse(await readFile(fixtureKey,'utf8')),'ui-test');
  await page.evaluate('localStorage.setItem("dado.license.v1", ' + JSON.stringify(JSON.stringify({token,high:now})) + ')');
  await page.evaluate('setTimeout(() => location.reload(), 0)');
  page.close();
  await delay(750);
  page = await webView();
  await visible('.welcome .profile-form');
  await capture('anmeldung');

  const profile = {id: 'audit', name: 'TV Demo', kind: 'Xtream', host: origin,
    username: 'demo', password: 'demo', m3uUrl: '', epgUrl: ''};
  async function multiview() {
    const color = async picture => {
      const box = await page.evaluate(`(() => {
        const box = document.querySelectorAll('.multiview-picture')[${picture}].getBoundingClientRect();
        return [(box.left + box.width / 2) / innerWidth, (box.top + box.height / 2) / innerHeight];
      })()`);
      const {width, height, data} = PNG.sync.read(await adb('exec-out', 'screencap', '-p'));
      const index = (Math.floor(box[1] * height) * width + Math.floor(box[0] * width)) * 4;
      const [red, , blue] = data.subarray(index, index + 3);
      return red > blue + 100 ? 'red' : blue > red + 100 ? 'blue' : 'none';
    };
    const shows = (picture, expected) => waitFor(async () => await color(picture) === expected,
      'window ' + (picture + 1) + ' showing ' + expected, 40_000);
    const log = async () => (await adb('logcat', '-d', '-s', 'DadoTile:I')).toString();
    await page.evaluate('localStorage.setItem("dado.tv.multiview-notice", "1")');
    await adb('logcat', '-c');
    await click('button[data-focus-key="multiview"]');
    await click('[data-mv-layout]');
    for (const index of [0, 1]) {
      await click('[data-mv-tile="' + index + '"]');
      await click('[data-mv-category=""]');
      await visible('[data-mv-channel]');
      await page.evaluate('document.querySelectorAll("[data-mv-channel]")[' + index + '].click()');
      await visible('[data-mv-tile="' + index + '"] .multiview-picture');
    }
    await shows(0, 'red');
    await shows(1, 'blue');
    await capture('multiview-raster');
    const tile = async line => [...(await log()).matchAll(line)].map(match => Number(match[1]));
    const [first, second] = await waitFor(async () => {
      const found = [...new Set(await tile(/tile=(\d+) decoder=ffmpeg\S*ac3/gi))].sort((a, b) => a - b);
      return found.length === 2 && found;
    }, 'Dolby decoder in both windows');
    const audible = async id => (await log()).match(new RegExp('tile=' + id + ' audible=\\w+', 'g')).at(-1).endsWith('true');
    assert.deepEqual([await audible(first), await audible(second)], [false, true]);
    await click('[data-mv-tile="0"]');
    await waitFor(async () => await audible(first) && !await audible(second), 'sound moved to the first window');
    await click('[data-mv-tile="0"]');
    await visible('.multiview-grid-full');
    await waitFor(async () => {
      const {width, height, data} = PNG.sync.read(await adb('exec-out', 'screencap', '-p'));
      return [[.1, .5], [.9, .9]].every(([x, y]) => {
        const index = (Math.floor(y * height) * width + Math.floor(x * width)) * 4;
        return data[index] > data[index + 2] + 100;
      });
    }, 'first window in fullscreen', 40_000);
    await capture('multiview-vollbild');
    await back();
    await shows(0, 'red');
    await shows(1, 'blue');
    await click('.multiview-header .multiview-control:last-child');
    await visible('.multiview-picker');
    await capture('multiview-senderliste');
    assert.equal(await color(0) === 'red' || await color(1) === 'blue', false, 'videos must not cover the channel list');
    await back();
    await waitFor(() => page.evaluate('!document.querySelector(".multiview-picker")'), 'closed channel list');
    await back();
    await waitFor(() => page.evaluate('!document.querySelector(".multiview")'), 'closed Multiview');
    console.log(await log());
  }

  for (const layout of ['classic', 'modern']) {
    console.log('Opening ' + layout + ' layout');
    const home = layout === 'classic' ? '.classic-dashboard' : '.home-hero';
    const state = {version: 1, profiles: [profile], activeProfile: profile.id,
      settings: {interfaceLayout: layout, autoplayLast: false, termsAccepted}};
    await page.evaluate('localStorage.setItem("dado.tv.v1", ' + JSON.stringify(JSON.stringify(state)) + ')');
    const beforeReload = await page.evaluate('performance.timeOrigin');
    await page.evaluate('setTimeout(() => location.reload(), 0)');
    // Reattach after navigation so the old document cannot strand an evaluation.
    page.close();
    await delay(750);
    page = await webView();
    await waitFor(async () => {
      try {
        return await page.evaluate(`performance.timeOrigin !== ${beforeReload}`);
      } catch (error) {
        if (error instanceof CdpError || !/context|navigation/i.test(error.message)) throw error;
        return false;
      }
    }, 'reloaded WebView');
    await viewReady('home');
    await visible(home);
    const homeFocus = layout === 'classic' ? '.classic-primary' : '.home-primary';
    await waitFor(() => page.evaluate(`!!document.activeElement?.closest('${homeFocus}')`),
      layout + ' start menu action focus');
    if (layout === 'classic') await captureClassicHomeFrame(layout + '-start');
    else await capture(layout + '-start');
    if (dolby && layout === 'classic') await multiview();
    for (const [view, content] of [
      ['live', '.channel-list .channel'], ['vod', '.catalog-poster'],
      ['series', '.catalog-poster'], ['favorites', '.personal-main'], ['history', '.personal-main'],
    ]) {
      await click('.shell button[data-focus-key="' + view + '"]');
      await viewReady(view);
      await visible(content);
      if (view === 'live') {
        await waitFor(() => page.evaluate('!!document.activeElement?.closest(".category-list")'), 'Live TV category focus');
        const first = await page.evaluate('document.activeElement?.textContent');
        await adb('shell', 'input', 'keyevent', 'KEYCODE_DPAD_DOWN');
        await waitFor(() => page.evaluate('!!document.activeElement?.closest(".category-list") && document.activeElement.textContent !== ' + JSON.stringify(first)), 'D-pad category movement');
      }
      await capture(layout + '-' + view);
      if (view === 'vod' || view === 'series') {
        const title = view === 'vod' ? 'Demo Film' : 'Demo Serie';
        await click('.catalog-poster');
        await waitFor(() => page.evaluate(`document.querySelector('.catalog-details .title-copy h2')?.textContent === ${JSON.stringify(title)}`), title + ' details');
        if (view === 'series') {
          await visible('.season-buttons button');
          await visible('.episode-list button');
        }
        await capture(layout + '-' + view + '-details');
        await back();
        await visible('.catalog-poster');
      }
      if (layout === 'classic') await back();
      else await click('.navigation button[data-focus-key="home"]');
      await viewReady('home');
    }
    await click('.header-search button');
    await viewReady('search');
    await visible('.search-empty');
    await capture(layout + '-suche');
    await page.evaluate(`(() => {
      const field = document.querySelector('.header-search-field');
      field.value = 'Demo Film';
      field.dispatchEvent(new Event('input', {bubbles: true}));
    })()`);
    await visible('.personal-main .media-grid');
    await capture(layout + '-suchergebnisse');
    if (layout === 'classic') await back();
    else await click('.navigation button[data-focus-key="home"]');
    await viewReady('home');
    await click('.shell button[data-focus-key="settings"]');
    await viewReady('settings');
    await visible('.settings-overview');
    const sections = await page.evaluate('[...document.querySelectorAll(".settings-sections button")].map(b => b.dataset.focusKey)');
    assert.equal(sections.length, 14);
    await capture(layout + '-einstellungen');
    for (const section of sections) {
      await click('.settings-sections button[data-focus-key="' + section + '"]');
      if (section === 'terms') {
        // The terms open as their own full-screen page instead of a settings panel.
        await visible('[data-terms-gate][data-readonly] .terms-body');
        await capture(layout + '-settings-terms');
        await back();
        await waitFor(() => page.evaluate('!document.querySelector("[data-terms-gate]")'), 'closed terms');
        await visible('.settings-overview');
        continue;
      }
      const panel = '[data-settings-section="' + section + '"]';
      await visible(panel + ' h2');
      await capture(layout + '-settings-' + section);
      const dropdowns = query(panel) + '.querySelectorAll(".tv-select")';
      const dropdownCount = await page.evaluate(dropdowns + '.length');
      for (let index = 0; index < dropdownCount; index++) {
        const trigger = dropdowns + '[' + index + ']';
        if (await page.evaluate(trigger + '.disabled')) continue;
        await page.evaluate(trigger + '.focus()');
        await adb('shell', 'input', 'keyevent', 'KEYCODE_DPAD_CENTER');
        await visible('.selection-dialog');
        await waitFor(() => page.evaluate(`(() => {
          const menu = document.querySelector('.selection-dialog');
          const initial = menu?.querySelector('[aria-selected=true]') ?? menu?.querySelector('[role=option]');
          return initial && initial === document.activeElement;
        })()`), 'initial dropdown option');
        await capture(layout + '-settings-' + section + '-auswahl-' + (index + 1));
        await back();
        await waitFor(() => page.evaluate(`document.activeElement === ${trigger}`), 'dropdown focus restored');
      }
      if (section === 'advanced') {
        await page.evaluate('[...document.querySelectorAll("[data-settings-section=advanced] button")].find(b => b.textContent.trim() === "Integriertes Testvideo abspielen").click()');
        await visible('.vod-player');
        await waitFor(() => page.evaluate('document.querySelector(".seek-bar progress")?.value > 0'), 'advancing test video');
        await click('.vod-player .player-play-toggle');
        await capture(layout + '-player');
        await click('.vod-player .player-options-toggle');
        await visible('.vod-player .player-options');
        await capture(layout + '-player-bildformat');
        await back();
        await waitFor(() => page.evaluate('!document.querySelector(".player-options")'), 'closed picture format');
        await back();
        await waitFor(() => page.evaluate('!document.querySelector(".vod-player")'), 'closed player');
      }
      await back();
      await visible('.settings-overview');
    }
  }
} catch (error) {
  if (error instanceof AdbError) {
    console.error('::error title=ADB/emulator failure (not a UI verdict)::' + error.message);
    // One diagnostic snapshot of the adb transport, no retry.
    await runAdb(['devices', '-l'], 5_000).then(out => console.error(out.toString().trim()), issue => console.error(issue.message));
    process.exitCode = 2;
  } else if (error instanceof CdpError) {
    console.error('::error title=WebView CDP failure (not a UI verdict by itself)::' + error.message);
    process.exitCode = 3;
  } else {
    console.error('::error title=Google TV UI failure::' + (error.stack ?? error));
    process.exitCode = 1;
  }
} finally {
  page?.close();
  server.closeAllConnections();
  server.close();
}
