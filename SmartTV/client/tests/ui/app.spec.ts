import { test, expect, Page } from "@playwright/test";
import { fresh } from "../../src/store";
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import termsData from '../../../../shared/terms.json' with { type: 'json' };
import {createPrivateKey, sign} from 'node:crypto';
import qrcode from 'qrcode-generator';
import {page as connectPage,script as connectScript,css as connectCss} from '../../../../connect/web.mjs';
import {deviceCode,fingerprint,signLicense} from '../../../../licensing/shared/protocol.mjs';
import {withPin,emptyPolicy,lockKey} from '../../src/parental';
import {accessStorage, signingContext, updateStorage} from '../../src/update-format';
// @ts-ignore Plain module of the connect service.
const profile = {
  id: "qa",
  name: "TV Demo",
  kind: "Xtream" as const,
  host: "https://provider.invalid",
  username: "demo",
  password: "demo",
  m3uUrl: "",
  epgUrl: "",
};
const menuTargets: ('samsung' | 'lg')[] =
  process.env.DADO_TIZEN_PROFILE === '2019' ? ['samsung'] : ['samsung', 'lg'];
async function parentalPin(page:Page,pin:string,setup=false) {
  const modal=page.locator('[data-parental]');
  for(const n of pin)await modal.getByRole('button',{name:n,exact:true}).click();
  await modal.getByRole('button',{name:setup?/^(Weiter|PIN speichern)$/:/^Entsperren$/}).click();
}

async function signedUpdate(page: Page, script: string, offset = 1, beforeBoot = false) {
  const installed = beforeBoot ? JSON.parse(readFileSync('dist/version.json', 'utf8')).update
    : await page.evaluate(() => window.dadoTvBoot!.installed);
  const key = createPrivateKey({key: JSON.parse(readFileSync(process.env.DADO_LICENSE_TEST_KEYS!, 'utf8')), format: 'jwk'});
  const payload = JSON.stringify({...installed, build: installed.build + offset, script, css: 'body { outline: 0; }'});
  const signature = sign('sha256', Buffer.from(signingContext + payload), {key, dsaEncoding: 'ieee-p1363'}).toString('base64url');
  return {payload, signature};
}

test('one saved profile loads without showing the profile picker', async ({page}) => {
  await fixture(page, false);
  await page.addInitScript((profile) => {
    localStorage.setItem('dado.tv.v1', JSON.stringify({version: 1, profiles: [profile], settings: {termsAccepted: 1}}));
    (window as any).profilePickerShown = false;
    new MutationObserver(() => {
      if (document.querySelector('.welcome:not([data-license-gate])')) {
        (window as any).profilePickerShown = true;
      }
    }).observe(document, {childList:true, subtree:true});
  }, profile);
  let releaseLogin!: () => void;
  const waiting = new Promise<void>(resolve => { releaseLogin = resolve; });
  await page.route('https://provider.invalid/**', async route => { await waiting; await route.fallback(); });
  try {
    await page.goto('/');
    await expect(page.getByRole('heading', {name:'Deine Bibliothek wird geladen'})).toBeVisible();
    await expect(page.getByRole('heading', {name:'Deine Profile'})).toHaveCount(0);
  } finally {
    releaseLogin();
  }
  await expect(page.locator('.shell[data-focus-scope="home"]')).toBeVisible();
  expect(await page.evaluate(() => (window as any).profilePickerShown)).toBe(false);
});

test('startup retries and applies a signed update without opening settings', async ({page}) => {
  await fixture(page);
  const app = readFileSync('dist/app.js', 'utf8');
  const signed = await signedUpdate(page, app + '\n;document.title = "Dado startup OTA";', 1, true);
  let calls = 0;
  await page.route('https://api.github.com/repos/tariktech7/dado-player/contents/*', route => {
    if (++calls === 1) return route.fulfill({status:503, headers:{'Access-Control-Allow-Origin':'*'}});
    const bytes = Buffer.from(JSON.stringify(signed));
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'}, json:{encoding:'base64', size:bytes.length, content:bytes.toString('base64')}});
  });
  await page.goto('/');
  await expect(page).toHaveTitle('Dado startup OTA', {timeout:20_000});
  expect(calls).toBeGreaterThanOrEqual(2);
  await expect.poll(() => page.evaluate(() => window.dadoTvBoot?.fromUpdate)).toBe(true);
});

test('Samsung installs a raw signed update when the public API quota is exhausted', async ({page}) => {
  await fixture(page);
  const app = readFileSync('dist/app.js', 'utf8');
  const signed = await signedUpdate(page, app + '\n;document.title = "Dado raw OTA";', 1, true);
  let apiCalls = 0;
  let rawCalls = 0;
  await page.route('https://api.github.com/repos/tariktech7/dado-player/contents/*', route => {
    apiCalls++;
    return route.fulfill({ status: 403, headers: { 'Access-Control-Allow-Origin': '*', 'X-RateLimit-Remaining': '0' } });
  });
  await page.route('https://raw.githubusercontent.com/tariktech7/dado-player/tizen-updates/dado-tizen-*.json?*', route => {
    rawCalls++;
    expect(route.request().headers()).not.toHaveProperty('authorization');
    return route.fulfill({ json: signed, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.goto('/');
  await expect(page).toHaveTitle('Dado raw OTA', {timeout: 15_000});
  expect(rawCalls).toBeGreaterThan(0);
  expect(apiCalls).toBe(0);
});

test('update history lists packages and the automatic switch survives a restart', async ({page}, testInfo) => {
  await fixture(page);
  const url = 'https://github.com/tariktech7/dado-player/releases/tag/';
  const packageUrl = url + 'v0.8.3-beta';
  const packages = ['v0.8.3-beta', 'v0.8.2', ...Array.from({length: 9}, (_, i) => `v0.8.5.${i + 1}`),
    'v0.8.7.3', 'v0.8.7.4', 'v0.8.7.5']
    .map(tag_name => ({tag_name, draft:false, html_url:url + tag_name,
      assets:[{name:'Dado-Player-Tizen-test.wgt'}, {name:'Dado-Player-Tizen5-test.wgt'}]}));

  await page.route('https://api.github.com/repos/tariktech7/dado-player/releases?*', route =>
    route.fulfill({headers:{'Access-Control-Allow-Origin':'*'}, json:packages}));
  await page.route('https://api.github.com/repos/tariktech7/dado-player/commits?*', route =>
    route.fulfill({headers:{'Access-Control-Allow-Origin':'*'}, json:[]}));
  let checks = 0;
  let requestedBranch = '';
  await page.route('https://api.github.com/repos/tariktech7/dado-player/contents/*', route => {
    checks++;
    requestedBranch = new URL(route.request().url()).searchParams.get('ref') || '';
    return route.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.goto('/');
  await page.getByRole('button', {name:'⚙ Einstellungen', exact:true}).click();
  await openSettingsSection(page, 'updates');
  const closed = page.getByRole('combobox', {name:'Versionsliste'});
  const install = page.getByRole('button', {name:'Version installieren', exact:true});
  await expect(install).toBeDisabled();
  await closed.click();
  const older = page.getByRole('option', {name:/v0\.8\.3-beta/});
  await expect(older).toBeFocused();
  await expect(page.getByRole('option', {name:/v0\.8\.2/})).toHaveCount(0);
  await expect(page.getByRole('option', {name:/v0\.8\.7\.[34]/})).toHaveCount(0);
  await expect(page.getByRole('option', {name:/v0\.8\.7\.5/})).toHaveCount(1);
  const options = page.locator('.selection-options');
  await options.hover();
  await page.mouse.wheel(0, 900);
  await expect.poll(() => options.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(older).toBeFocused();

  await page.screenshot({path: testInfo.outputPath('update-version-dropdown.png'), animations: 'disabled'});
  await page.evaluate(() => {
    window.open = (url) => {
      document.body.dataset.testOpenedVersion = String(url);
      return null;
    };
  });
  await page.keyboard.press('Enter');
  await expect(closed).toContainText('v0.8.3-beta');
  await expect(page.locator('body')).not.toHaveAttribute('data-test-opened-version');
  await page.screenshot({path: testInfo.outputPath('update-version-list.png'), animations: 'disabled'});
  await page.getByRole('button', {name:'Installationspaket öffnen', exact:true}).click();
  await expect(page.locator('body')).toHaveAttribute('data-test-opened-version', packageUrl);
  const toggle = page.getByRole('checkbox', {name:'Automatische Updates'});
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  const before = checks;
  await page.reload();
  await page.getByRole('button', {name:'⚙ Einstellungen', exact:true}).click();
  await openSettingsSection(page, 'updates');
  await expect(toggle).not.toBeChecked();
  expect(checks).toBe(before);
  const beta = page.getByRole('checkbox', {name:'Beta-Updates erhalten'});
  await expect(beta).toBeChecked();
  await beta.uncheck();
  await closed.click();
  await expect(older).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name:'App-Update prüfen und installieren'}).click();
  await expect.poll(() => requestedBranch).toBe('tizen-updates-stable');
});

test('Samsung installs a signed GitHub update and boots it again offline', async ({page}) => {
  await fixture(page);
  await page.addInitScript(({accessStorage}) => localStorage.setItem(accessStorage, 'read-only-test-token'), {accessStorage});
  await page.goto('/');
  await page.getByRole('button', {name:'⚙ Einstellungen', exact:true}).click();
  await page.locator('.settings-sections button').filter({hasText: /Update/}).click();
  const app = readFileSync('dist/app.js', 'utf8');
  let signed = await signedUpdate(page, app + '\n;document.title = "Dado Player OTA";');
  const pattern = 'https://api.github.com/repos/tariktech7/dado-player/contents/*';
  await page.route(pattern, (route) => {
    expect(route.request().headers()).not.toHaveProperty('authorization');
    const bytes = Buffer.from(JSON.stringify(signed));
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'}, json:{encoding:'base64', size:bytes.length, content:bytes.toString('base64')}});
  });
  await page.getByRole('button', {name:'App-Update prüfen und installieren'}).click();
  await expect(page).toHaveTitle('Dado Player OTA', {timeout:12_000});
  expect(await page.evaluate(key => localStorage.getItem(key), accessStorage)).toBeNull();
  await expect.poll(() => page.evaluate(() => window.dadoTvBoot?.fromUpdate)).toBe(true);
  await page.unroute(pattern);
  await page.route(pattern, (route) => route.abort());
  await page.reload();
  await expect(page).toHaveTitle('Dado Player OTA');
  await expect(page.getByRole('button', {name:'⚙ Einstellungen', exact:true})).toBeVisible();
  await page.unroute(pattern);
  signed = await signedUpdate(page, app + '\n;document.title = "Dado Player New OTA";', 2);
  const selectedRef = '1'.repeat(40);
  const selectedBuild = JSON.parse(signed.payload).build;
  await page.route('https://api.github.com/repos/tariktech7/dado-player/commits?*', route =>
    route.fulfill({headers:{'Access-Control-Allow-Origin':'*'}, json:[
      {sha:selectedRef, commit:{message:`Tizen 0.8.6 build ${selectedBuild}`}},
    ]}));
  let selectedDownloads = 0;
  await page.route(pattern, route => {
    if (new URL(route.request().url()).searchParams.get('ref') !== selectedRef)
      return route.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}});
    selectedDownloads++;
    const bytes = Buffer.from(JSON.stringify(signed));
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'}, json:{encoding:'base64', size:bytes.length, content:bytes.toString('base64')}});
  });
  const openUpdates = async () => {
    await page.getByRole('button', {name:'⚙ Einstellungen', exact:true}).click();
    await openSettingsSection(page, 'updates');
  };
  await openUpdates();
  await page.getByRole('combobox', {name:'Versionsliste'}).click();
  await page.getByRole('option', {name:`0.8.6 · Build ${selectedBuild}`}).click();
  expect(selectedDownloads).toBe(0);
  await page.getByRole('button', {name:'Version installieren', exact:true}).click();
  await expect(page).toHaveTitle('Dado Player New OTA');
  expect(selectedDownloads).toBe(1);
  await openUpdates();
  await page.getByRole('button', {name:'Vorherige Version wiederherstellen'}).click();
  await expect(page).toHaveTitle('Dado Player OTA');

});

test('Samsung ignores a tampered bundle and rolls back a failed signed boot', async ({page}) => {
  await fixture(page);
  await page.goto('/');
  await expect(page.getByRole('button', {name:'⚙ Einstellungen', exact:true})).toBeVisible();
  const signed = await signedUpdate(page, 'throw new Error("QA startup error");');
  const tampered = {...signed, payload:signed.payload.replace('QA startup error','unauthorized code')};
  await page.evaluate(({updateStorage, tampered}) => localStorage.setItem(updateStorage, JSON.stringify({bundle:tampered})), {updateStorage, tampered});
  await page.reload();
  await expect(page.getByRole('button', {name:'⚙ Einstellungen', exact:true})).toBeVisible();
  expect(await page.evaluate(() => window.dadoTvBoot!.fromUpdate)).toBe(false);
  await page.evaluate(({updateStorage, signed}) => localStorage.setItem(updateStorage, JSON.stringify({bundle:signed})), {updateStorage, signed});
  await page.reload();
  await expect(page.getByRole('button', {name:'⚙ Einstellungen', exact:true})).toBeVisible({timeout:20_000});
  expect(await page.evaluate(() => window.dadoTvBoot!.fromUpdate)).toBe(false);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).blocked, updateStorage)).toBe(JSON.parse(signed.payload).build);
});

test('LG webOS reuses Classic navigation, playback, licensing and device registration', async ({page}, testInfo) => {
  await fixture(page, true, false, 'permanent', true, 'lg');
  await page.route('https://provider.invalid/movie/**', route => route.fulfill({
    path: 'dist/test-video.mp4',
    contentType: 'video/mp4',
    headers: {'Access-Control-Allow-Origin': '*'},
  }));
  const registration = page.waitForRequest(request => request.url().endsWith('/v1/device/register'));
  await page.goto('/');
  expect((await registration).postDataJSON()).toEqual({platform: 'lg', mac: null});
  await expect(page.locator('.classic-dashboard .version-caption')).toHaveText(/^Version /);
  await expect(page.locator('[data-license-gate]')).toHaveCount(0);
  await page.screenshot({path: testInfo.outputPath('lg-klassisch.png'), animations: 'disabled'});
  await page.locator('.classic-primary [data-focus-key="vod"]').click();
  const card = page.locator('.catalog-poster').first();
  await card.click();
  const detail = page.locator('.catalog-details');
  await expect(detail.getByRole('heading', {name:'Demo Film'})).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('lg-filmdetail.png'), animations: 'disabled'});
  await detail.getByRole('button', {name:'▶ Abspielen',exact:true}).click();
  const video = page.locator('#video-host video');
  await expect(video).toBeVisible();
  const hasH264 = await video.evaluate(video => !!(video as HTMLVideoElement).canPlayType('video/mp4; codecs="avc1.42E01E"'));
  if (process.env.DADO_REQUIRE_H264 === '1') expect(hasH264, 'The verification browser must support H.264').toBe(true);
  if (hasH264) {
    // Keep the six-second fixture available while the remote actions are checked.
    await video.evaluate(element => { (element as HTMLVideoElement).loop = true; });
    await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
    const height = await video.evaluate(element => (element as HTMLVideoElement).videoHeight);
    expect(height).toBeGreaterThan(0);
    const player = page.locator('.vod-player');
    await expect(player).not.toHaveClass(/playback-failed/);
    const transport = player.locator('.transport');
    const aspect = transport.getByRole('button', {name:'Bildformat', exact:true});
    await page.mouse.move(960, 540);
    await expect(player).not.toHaveClass(/controls-hidden/);
    await player.locator('.player-play-toggle').click();
    await expect(video).toHaveJSProperty('paused', true);
    await expect(transport.getByRole('button', {name:'Audio', exact:true})).toBeInViewport();
    await expect(aspect).toBeInViewport();
    await page.screenshot({path: testInfo.outputPath('lg-wiedergabe.png'), animations: 'disabled'});
    await aspect.click();
    const options = player.locator('.player-options');
    await expect(options.getByRole('button', {name:'Automatisch', exact:true})).toBeInViewport();
    await page.screenshot({path: testInfo.outputPath('lg-bildformat.png'), animations: 'disabled'});
    const stretch = options.getByRole('button', {name:'Strecken', exact:true});
    await expect(stretch).toHaveAttribute('aria-pressed', 'false');
    await stretch.click();
    await expect(player.locator('.player-aspect-notice')).toHaveText('Strecken');
    await expect(aspect).toBeFocused();
  } else {
    await page.screenshot({path: testInfo.outputPath('lg-player-ohne-h264.png'), animations: 'disabled'});
  }
  const back = () => page.evaluate(() => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, keyCode: 461 })));
  await back();
  await expect(page.locator('.fullscreen')).toHaveCount(0);
  await back();
  await expect(card).toBeFocused();
  await back();
  await expect(page.locator('.classic-primary [data-focus-key="vod"]')).toBeFocused();

  await page.locator('.classic-actions [data-focus-key="settings"]').click();
  await openSettingsSection(page, 'general');
  const layout = page.getByRole('combobox', {name:'Oberfläche'});
  await layout.click();
  await expect(page.getByRole('listbox', {name:'Oberfläche'})).toBeVisible();
  await back();
  await expect(page.getByRole('listbox', {name:'Oberfläche'})).toHaveCount(0);
  await expect(layout).toBeFocused();
});

test('catalogue opens a title page and restores the unchanged poster grid', async ({page}) => {
  await fixture(page, true, true);
  await page.goto('/');
  await page.locator('.navigation [data-focus-key="vod"]').click();
  const preview = page.locator('.catalog-details');
  await expect(preview).toHaveCount(0);
  const card = page.locator('.catalog-poster').first();
  const grid = page.locator('.catalog-grid');
  const columns = await grid.getAttribute('data-focus-grid');
  await card.click();
  await expect(preview.getByRole('heading', {name:'Demo Film'})).toBeVisible();
  // Without a wide picture the cover stays a normal poster.
  await expect(preview.locator('.film-poster')).toBeVisible();
  await expect(preview.locator('.movie-art')).toHaveCount(0);
  await expect(preview.locator('.title-copy p')).not.toBeEmpty();
  await expect(preview.locator('.movie-actions button')).toHaveCount(2);
  await expect(card).toBeHidden();
  await expect(grid).toHaveAttribute('data-focus-grid', columns!);
  const play = preview.getByRole('button', {name: '▶ Abspielen', exact:true});
  const description = preview.locator('.title-copy p');
  for (const viewport of [{width: 1920, height: 1080}, {width: 1280, height: 720}, {width: 960, height: 540}]) {
    await page.setViewportSize(viewport);
    expect((await play.boundingBox())!.y).toBeGreaterThan((await description.boundingBox())!.y);
    await expect(play).toBeInViewport({ratio: 0.99});
    await expect(description).toBeInViewport({ratio: 0.99});
    if (viewport.width === 1920) {
      await page.screenshot({path: test.info().outputPath('movie-play-detail.png'), animations: 'disabled'});
    }
  }
  await page.setViewportSize({width: 1920, height: 1080});
  await preview.getByRole('button', {name:'‹ Zurück'}).click();
  await expect(card).toBeFocused();
  await expect(grid).toHaveAttribute('data-focus-grid', columns!);
  await page.locator('.navigation [data-focus-key="live"]').click();
  await expect(page.locator('.preview-panel')).toBeVisible();
});

for (const layout of ['classic', 'modern']) {
  test(`Live logos stay centered inside compact rows in ${layout}`, async ({page}) => {
    await fixture(page);
    await page.addInitScript((layout) => {
      const saved = JSON.parse(localStorage.getItem('dado.tv.v1')!);
      saved.settings.interfaceLayout = layout;
      saved.settings.density = 'compact';
      localStorage.setItem('dado.tv.v1', JSON.stringify(saved));
    }, layout);
    await page.goto('/');
    await page.locator(`${layout === 'classic' ? '.classic-primary' : '.navigation'} [data-focus-key="live"]`).click();
    const rows = page.locator('.channel');
    for (const index of [0, 1]) {
      const row = rows.nth(index);
      const logo = row.locator('.logo');
      const img = logo.locator('img');
      await expect.poll(() => img.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      const outer = (await row.boundingBox())!;
      const box = (await logo.boundingBox())!;
      expect(Math.abs(box.y + box.height / 2 - outer.y - outer.height / 2)).toBeLessThan(1);
      expect(box.y - outer.y).toBeGreaterThanOrEqual(3);
      expect(outer.y + outer.height - box.y - box.height).toBeGreaterThanOrEqual(3);
      expect(await img.evaluate(element => getComputedStyle(element).objectFit)).toBe('contain');
    }
    await page.screenshot({path: test.info().outputPath(`live-logos-${layout}.png`), animations: 'disabled'});
  });
}

test('saved titles ask at one minute and show the full playback timestamp', async ({ page }, testInfo) => {
  await fixture(page, true, true);
  await page.goto('/');
  await expect(page.locator('.home-hero')).toBeVisible();
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('dado.tv.v1')!);
    saved.history.qa = [
      { item: { id: '1', kind: 'vod', name: 'Demo Film', category: '1', logo: '', url: 'https://provider.invalid/movie/demo/demo/1.mp4' }, position: 59, duration: 1200, at: 1 },
      { item: { id: '10', kind: 'episode', seriesId: '2', name: 'Staffel 1 · Folge 1', season: 1, episode: 1,
        category: '1', logo: '', url: 'https://provider.invalid/series/demo/demo/10.mp4' },
        position: 3723, duration: 4200, at: 2 },
    ];
    localStorage.setItem('dado.tv.v1', JSON.stringify(saved));
  });
  await page.reload();
  const dialog = page.getByRole('dialog', { name: 'Wiedergabe fortsetzen?' });
  await page.locator('.navigation [data-focus-key="vod"]').click();
  await page.getByRole('button', { name: 'Demo Film', exact: true }).click();
  await page.getByRole('button', { name: '▶ Abspielen', exact: true }).click();
  await expect(page.locator('.vod-player')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.locator('.navigation [data-focus-key="series"]').click();
  await page.getByRole('button', { name: 'Demo Serie', exact: true }).click();
  await expect(dialog).toContainText('01:02:03');
  const actionRows = await dialog.getByRole('button').evaluateAll(buttons =>
    buttons.map(button => {
      const {top, width, height} = button.getBoundingClientRect();
      return [top, width, height];
    }));
  expect(actionRows).toHaveLength(4);
  expect(actionRows[1]).toEqual(actionRows[0]);
  expect(actionRows[3]).toEqual(actionRows[2]);
  expect(actionRows[2][0]).toBeGreaterThan(actionRows[0][0]);
  await page.screenshot({path: testInfo.outputPath('wiedergabe-fortsetzen.png'), animations: 'disabled'});
  await dialog.getByRole('button', { name: 'Von vorne anfangen' }).click();
  await expect(page.locator('.vod-player')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__avLog.filter((entry: unknown[]) => entry[0] === 'seek'))).toHaveLength(0);
});

for (const target of menuTargets) test(`${target === 'lg' ? 'LG webOS ' : ''}long series descriptions scroll with the remote and keep the close button visible`, async ({page}, testInfo) => {
  await fixture(page, true, target === 'samsung', 'permanent', false, target);
  const plot = Array.from({length: 24}, (_, i) =>
    `Abschnitt ${i + 1}. In der Stadt begegnen sich drei Menschen, deren Wege sich im Laufe der Staffel kreuzen.`).join('\n\n');
  await page.route(url => url.searchParams.get('action') === 'get_series', route => route.fulfill({
    headers: {'Access-Control-Allow-Origin': '*'},
    json: [{series_id: 2, name:'Demo Serie', category_id: '1', cover: 'https://logos.invalid/wide.svg', plot}],
  }));
  await page.goto('/');
  await page.locator('.navigation [data-focus-key="series"]').click();
  await page.locator('.catalog-poster').filter({hasText: 'Demo Serie'}).click();
  await expect(page.locator('.catalog-details').getByRole('heading', {name:'Demo Serie'})).toBeVisible();
  if (target === 'lg') {
    await page.screenshot({path: testInfo.outputPath('seriendetails.png'), animations: 'disabled'});
  }
  const readMore = page.getByRole('button', {name:'Mehr lesen', exact:true});
  await readMore.click();
  const dialog = page.getByRole('dialog', {name:'Beschreibung'});
  const close = dialog.getByRole('button', {name:'Schließen'});
  const copy = dialog.locator('.modal-copy');
  await expect(close).toBeInViewport({ratio: 1});
  await expect(close).toBeFocused();
  const closeBounds = await close.boundingBox();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => copy.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(close).toBeFocused();
  expect(await close.boundingBox()).toEqual(closeBounds);
  await page.screenshot({path: testInfo.outputPath('serienbeschreibung.png'), animations: 'disabled'});
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(readMore).toBeFocused();
});

test('Classic persists, keeps its navigation usable and shares the playback layout with Modern', async ({page}) => {
  await fixture(page, true, true, 'permanent', true);
  await page.goto('/');
  await expect(page.locator('.classic-dashboard')).toBeVisible();
  await expect(page.locator('.classic-primary button')).toHaveText(['Live-TV', 'Filme', 'Serien']);
  await expect(page.locator('.classic-actions button svg')).toHaveCount(6);
  await expect(page.getByRole('list', {name: 'Farbtasten'})).toHaveCount(0);
  await page.screenshot({path: test.info().outputPath('classic-dashboard.png')});
  await page.locator('.classic-primary [data-focus-key="vod"]').click();
  await expect(page.getByRole('button', {name: 'Sortierung: Anbieter'})).toBeVisible();
  await page.getByRole('button', {name: 'Sortierung: Anbieter'}).click();
  await expect(page.getByRole('button', {name: 'Sortierung: A–Z'})).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', {name: /Fortsetzen/}).click();
  await expect(page.getByText('Keine passenden Titel.')).toBeVisible();
  await page.getByRole('button', {name: /Alle Titel/}).click();
  await page.locator('.catalog-poster').first().click();
  await page.screenshot({path: test.info().outputPath('classic-movies.png')});
  await page.locator('.catalog-details button.primary').click();
  await expect(page.locator('.vod-player .seek-transport .player-play-toggle')).toBeVisible();
  const transport = page.locator('.vod-player .transport');
  await expect(transport.getByRole('button', {name: 'Audio', exact: true})).toBeVisible();
  const aspect = transport.getByRole('button', {name: 'Bildformat', exact: true});
  await aspect.click();
  const formats = page.locator('.player-options');
  await expect(formats.getByRole('button', {name: 'Automatisch', exact: true})).toBeVisible();
  await expect(formats.getByRole('button', {name: /Audio|Beenden/})).toHaveCount(0);
  await formats.getByRole('button', {name: 'Einpassen', exact: true}).click();
  await expect(aspect).toBeFocused();
  await expect(transport.getByRole('button', {name: /10 s/})).toHaveCount(0);
  expect(await page.locator('.vod-player').evaluate(node => getComputedStyle(node, '::before').backgroundImage)).toContain('linear-gradient');
  await expect(page.locator('.vod-player .seek-bar')).toBeVisible();
  await page.screenshot({path: test.info().outputPath('compact-vod-player.png')});
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.catalog-details')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('.classic-primary [data-focus-key="live"]').click();
  const programme = page.locator('.channel').first().locator('.epg-pair small');
  await expect(programme).toHaveText([/^Jetzt: (?!Keine)/, /^Danach: (?!Keine)/]);
  const row = (await page.locator('.channel').first().boundingBox())!;
  for (const line of await programme.all()) {
    const box = (await line.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(row.y + row.height);
  }
  const legend = page.locator('.preview-panel .shortcut-legend');
  const surface = page.locator('.preview-panel .preview-surface');
  await expect(legend).toBeVisible();
  const beforePreview = await legend.boundingBox();
  await page.locator('.channel').first().click();
  await expect(page.locator('.classic-epg')).toBeVisible();
  const guide = (await legend.boundingBox())!;
  const picture = (await surface.boundingBox())!;
  expect(guide).toEqual(beforePreview);
  expect(guide.y + guide.height).toBeLessThan(picture.y);
  expect(guide.x + guide.width).toBeLessThan(picture.x + picture.width);
  await page.screenshot({path: test.info().outputPath('classic-live-tv.png')});
  await page.getByRole('button', {name: /Vollbild öffnen/}).click();
  await expect(page.locator('.live-player .on-air')).toContainText('Dado Kanal 0001');
  await expect(page.locator('.live-player .player-top')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('.fullscreen')).toHaveCount(0);
  await expect(page.locator('.channel').first()).toBeFocused();
  expect(await page.evaluate(() => (window as any).webapis.avplay.getState())).toBe('PLAYING');
  await page.locator('.classic-header').getByRole('button', {name: '‹ Zurück'}).click();
  await page.locator('.classic-actions').getByRole('button', {name: 'Einstellungen'}).click();
  await openSettingsSection(page, 'general');
  await page.getByRole('combobox', {name: 'Oberfläche'}).click();
  await page.getByRole('option', {name: 'Modern', exact: true}).click();
  await expect(page.locator('.navigation')).toBeVisible();
  await page.reload();
  await expect(page.locator('.navigation')).toBeVisible();
});

test('Classic remote separates horizontal rails and vertical menu rows', async ({page}) => {
  await fixture(page, true, true, 'permanent', true);
  await page.goto('/');
  const live = page.locator('.classic-primary [data-focus-key="live"]');
  const movies = page.locator('.classic-primary [data-focus-key="vod"]');
  const series = page.locator('.classic-primary [data-focus-key="series"]');
  await live.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(live).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(movies).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(series).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(series).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.classic-actions button:focus')).toHaveCount(1);
  await page.keyboard.press('ArrowUp');
  await expect(series).toBeFocused();
  await page.keyboard.press('Enter');
  const header = page.locator('.classic-header');
  const back = header.getByRole('button', {name: '‹ Zurück'});
  const category = page.locator('.category-list button').first();
  await expect(back).toBeVisible();
  const bounds = (await header.boundingBox())!;
  const button = (await back.boundingBox())!;
  expect(button.y).toBeGreaterThan(bounds.y);
  expect(button.y + button.height).toBeLessThan(bounds.y + bounds.height);
  await category.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(category).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.catalog-poster:focus')).toHaveCount(1);
  await page.keyboard.press('ArrowLeft');
  await expect(category).toBeFocused();
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(series).toBeFocused();
});

test('Classic tiles keep their spacing, scale and visible focus on HD and 4K displays', async ({page}) => {
  await fixture(page, true, true, 'permanent', true);
  for (const width of [1280, 1920, 3840]) {
    await page.setViewportSize({width, height: width * 9 / 16});
    if (width === 1280) await page.goto('/');
    await expect.poll(() => page.locator('#app').evaluate(el => el.getBoundingClientRect().width)).toBeCloseTo(width, 0);
    const tiles = page.locator('.classic-primary button');
    await expect(tiles).toHaveCount(3);
    await expect(tiles.first()).toBeFocused();
    const sizes = await tiles.evaluateAll(nodes => nodes.map(node => {
      const card = node.getBoundingClientRect();
      const icon = node.querySelector('.classic-media-icon')!.getBoundingClientRect();
      const plate = node.querySelector('.classic-icon-plate')!.getBoundingClientRect();
      const text = node.querySelector('.classic-tile-title')!.getBoundingClientRect();
      return {left: card.left, right: card.right, height: card.height, top: card.top,
        icon: icon.height, title: text.height, titleBaseline: text.bottom,
        haloGap: text.top - plate.bottom - plate.height * .29, shadow: getComputedStyle(node).boxShadow};
    }));
    const unit = width / 1920;
    const header = (await page.locator('.classic-header').boundingBox())!;
    const search = (await page.locator('.header-search-field').boundingBox())!;
    const logo = (await page.locator('.classic-header img:visible').boundingBox())!;
    const refresh = (await page.locator('.classic-header .refresh-library').boundingBox())!;
    expect(header.height / unit).toBeCloseTo(80, 0);
    expect(logo.height / unit).toBeCloseTo(42, 0);
    for (const control of [search, refresh]) {
      expect(control.height / unit).toBeCloseTo(52, 0);
      expect((control.y - header.y) / unit).toBeGreaterThanOrEqual(12);
      expect((header.y + header.height - control.y - control.height) / unit).toBeGreaterThanOrEqual(12);
    }
    expect((await page.locator('.classic-deck').boundingBox())!.height / unit).toBeGreaterThan(710);
    expect(Math.max(...sizes.map(card => card.top)) - Math.min(...sizes.map(card => card.top))).toBeLessThan(8 * unit);
    expect(sizes[1].left - sizes[0].right).toBeGreaterThan(18 * unit);
    expect(sizes[2].left - sizes[1].right).toBeGreaterThan(18 * unit);
    expect(Math.max(...sizes.map(card => card.titleBaseline)) - Math.min(...sizes.map(card => card.titleBaseline))).toBeLessThan(2 * unit);
    for (const card of sizes) {
      expect(card.icon).toBeGreaterThanOrEqual(100 * unit);
      expect(card.title).toBeGreaterThanOrEqual(47 * unit);
      expect(card.haloGap).toBeGreaterThan(18 * unit);
      expect(card.shadow).not.toBe('none');
    }
    if (width === 1920) await page.screenshot({path: test.info().outputPath('classic-depth-1920.png')});
  }
});

test('classic channel list loads each programme once while the remote moves ahead of the preload', async ({page}) => {
  await fixture(page, true, true, 'permanent', true);
  const requests = new Map<string, number>();
  await page.route('https://provider.invalid/**', async route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('action') !== 'get_short_epg') return route.fallback();
    const id = query.get('stream_id')!;
    requests.set(id, (requests.get(id) ?? 0) + 1);
    await new Promise(resolve => setTimeout(resolve, 60));
    return route.fallback();
  });
  await page.goto('/');
  await page.locator('.classic-primary [data-focus-key="live"]').click();
  await page.locator('.channel').nth(6).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => requests.size).toBeGreaterThanOrEqual(14);
  await page.waitForTimeout(400);
  expect([...requests.values()].filter(count => count > 1)).toEqual([]);
});

test('modern pages share one right edge and keep every list on the screen', async ({page}) => {
  await fixture(page, true, true);
  await page.setViewportSize({width: 1920, height: 1080});
  await page.goto('/');
  for (const view of ['home', 'live', 'vod', 'series', 'favorites', 'settings']) {
    await page.locator(`.navigation [data-focus-key="${view}"]`).click();
    await expect(page.locator('.shell')).toHaveAttribute('data-focus-scope', view);
    const bar = page.locator('.modern-header');
    await expect.poll(async () => { const box = (await bar.boundingBox())!; return Math.round(box.x + box.width); }).toBe(1888);
    const header = (await bar.boundingBox())!;
    for (const list of await page.locator('.category-list, .channel-list, .catalog-title-list').all()) {
      const box = (await list.boundingBox())!;
      expect(box.y).toBeGreaterThan(header.y + header.height);
      expect(box.y + box.height).toBeLessThanOrEqual(1080);
    }
  }
});

test('long live-preview metadata stays inside its own panel and retains a usable video area',async({page})=>{
  await fixture(page,true,true);
  await page.route('https://provider.invalid/**',async route=>{
    const action=new URL(route.request().url()).searchParams.get('action');
    if(action==='get_live_streams')return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:[{stream_id:1,name:'Live Preview '+('InternationalerPremiumSenderOhneTrennzeichen'.repeat(8)),category_id:'1',stream_icon:''}]});
    if(action==='get_short_epg'){
      const now=Math.floor(Date.now()/1000);
      return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{epg_listings:[{title:'Eine sehr ausführliche Programmbezeichnung '+('LangtextOhneLeerzeichen'.repeat(12)),description:('Beschreibung mit vielen Details zur Sendung. ').repeat(100),start_timestamp:now-600,stop_timestamp:now+1200},{title:'Danach '+('WeitereProgramminformationen'.repeat(12)),description:'Weitere Informationen. '.repeat(60),start_timestamp:now+1200,stop_timestamp:now+2400}]}});
    }
    return route.fallback();
  });
  await page.goto('/');await page.getByRole('button',{name:'▣ Live TV',exact:true}).click();await page.locator('.channel').first().click();
  await expect(page.locator('.epg-detail h3').first()).toBeVisible();
  await page.locator('.channels').evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
  await page.screenshot({path:test.info().outputPath('tizen-long-preview.png')});
  const sizes=await page.locator('.preview-panel').evaluate(panel=>{
    const box=panel.getBoundingClientRect(),video=panel.querySelector('.preview-surface')!.getBoundingClientRect(),epg=panel.querySelector('.epg-detail')!;
    return {panelWidth:box.width,epgWidth:epg.clientWidth,epgScrollWidth:epg.scrollWidth,videoHeight:video.height,videoWidth:video.width,headings:[...panel.querySelectorAll('h2,h3')].map(h=>({width:h.getBoundingClientRect().width,scroll:h.scrollWidth}))};
  });
  expect(sizes.epgScrollWidth).toBeLessThanOrEqual(sizes.epgWidth+1);
  expect(sizes.videoHeight/sizes.videoWidth).toBeCloseTo(9/16,1);
  for(const heading of sizes.headings)expect(heading.scroll).toBeLessThanOrEqual(heading.width+1);
});
test("live preview fits the stream from prepare and follows fullscreen transitions", async ({page}) => {
  await page.setViewportSize({width: 1280, height: 720});
  await fixture(page, true, true);
  await page.addInitScript(() => {
    const saved = JSON.parse(localStorage.getItem("dado.tv.v1")!);
    saved.settings.aspect = "stretch";
    localStorage.setItem("dado.tv.v1", JSON.stringify(saved));
    const av = (window as any).webapis.avplay;
    const prepare = av.prepareAsync;
    av.prepareAsync = (...args: any[]) => {
      (window as any).__avLog.push(["prepare"]);
      prepare(...args);
    };
  });
  await page.goto("/");
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  await page.locator(".channel").first().click();
  const log = () => page.evaluate(() => (window as any).__avLog as [string, ...any[]][]);
  await expect.poll(async () => (await log()).filter(([event]) => event === "play").length).toBe(1);
  const inlineCalls = await log();
  const beforePrepare = inlineCalls.slice(0, inlineCalls.findIndex(([event]) => event === "prepare"));
  expect(beforePrepare).toContainEqual(["aspect", "PLAYER_DISPLAY_MODE_LETTER_BOX"]);
  const previewSize = [712, Math.round(712 * 9 / 16)];
  expect(beforePrepare.find(([event]) => event === "rect")?.slice(3)).toEqual(previewSize);

  const surface = page.locator(".preview-surface");
  const size = (await surface.boundingBox())!;
  expect(size.width).toBeCloseTo(previewSize[0] * 2 / 3, 0);
  expect(1280 - size.x - size.width).toBeCloseTo(32 * 2 / 3, 0);
  const nativeWidth = () => page.locator("#video-host object").evaluate(o => (o as HTMLElement).style.width);
  expect(await nativeWidth()).toBe(`${previewSize[0]}px`);

  await page.locator(".navigation button[data-focus-key='live']").focus();
  await page.locator(".channels").evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
  const channelGap = await page.locator(".shell").evaluate(shell => {
    shell.querySelector<HTMLElement>(".channel.selected")!.focus();
    const channels = shell.querySelector<HTMLElement>(".channels")!;
    const preview = shell.querySelector(".preview-panel")!.getBoundingClientRect();
    const animation = channels.getAnimations().slice(-1)[0];
    if (!animation) throw new Error("Expected the live column to animate");
    animation.pause();
    const gaps = [0, 60, 160].map(time => {
      animation.currentTime = time;
      const clip = getComputedStyle(channels).clipPath.match(/-?[\d.]+px/g);
      if (!clip) throw new Error("The live column must clip its animated right edge");
      const scale = channels.getBoundingClientRect().width / channels.offsetWidth;
      const visibleRight = channels.getBoundingClientRect().right - parseFloat(clip[1]) * scale;
      return preview.left - visibleRight;
    });
    animation.play();
    return Math.min(...gaps);
  });
  expect(channelGap).toBeGreaterThanOrEqual(8);

  await page.getByRole("button", {name: /Vollbild öffnen/}).click();
  await expect.poll(async () => (await log()).filter(([event]) => event === "rect").slice(-1)[0]).toEqual(["rect", 0, 0, 1920, 1080]);
  await expect.poll(async () => (await log()).filter(([event]) => event === "aspect").slice(-1)[0]).toEqual(["aspect", "PLAYER_DISPLAY_MODE_FULL_SCREEN"]);
  await page.getByRole("button", {name: "← Zurück"}).click();
  await expect.poll(async () => (await log()).filter(([event]) => event === "rect").slice(-1)[0]?.slice(3)).toEqual(previewSize);
  expect((await log()).filter(([event]) => event === "aspect").slice(-1)[0]).toEqual(["aspect", "PLAYER_DISPLAY_MODE_LETTER_BOX"]);
  expect((await log()).filter(([event]) => event === "open")).toHaveLength(1);
});
test("hovering the collapsed navigation is temporary but clicking pins it open", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  const rail = page.locator(".navigation");
  const shell = page.locator(".shell");
  await rail.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  const allChannels = page.locator(".category-list button").first();
  await allChannels.focus();
  await expect(shell).toHaveClass(/nav-collapsed/);
  const origin = (await rail.boundingBox())!;
  const hover = () => page.mouse.move(origin.x + 32, origin.y + 28);
  const leave = () => page.mouse.move(900, 80);
  await leave();
  await hover();
  await expect(shell).not.toHaveClass(/nav-collapsed/);
  await leave();
  await expect(shell).not.toHaveClass(/nav-collapsed/);
  await expect(shell).toHaveClass(/nav-collapsed/);

  await hover();
  await rail.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  await leave();
  await page.waitForTimeout(900);
  await expect(shell).not.toHaveClass(/nav-collapsed/);
});
test("player chrome preserves contrast over dark, bright and colored video", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  await page.locator(".channel").first().click();
  await page.getByRole("button", {name: /Vollbild öffnen/}).click();
  const controls = page.locator(".fullscreen .player-controls");
  await expect(controls).toBeVisible();
  await expect(page.locator(".fullscreen.live-player")).toBeFocused();
  const frame = (await page.locator(".fullscreen .full-surface").boundingBox())!;
  expect(frame).toMatchObject({x: 0, y: 0, width: 1920, height: 1080});
  await expect(controls.locator(".transport,.player-play-toggle")).toHaveCount(0);
  await expect(controls.locator(".on-air-label")).toHaveText("1");
  await expect(controls.getByRole("button")).toHaveText(["Elternsperre", "Senderliste", "Favorit", "Bildformat"]);
  expect((await controls.locator('.logo').boundingBox())!.width).toBeGreaterThanOrEqual(160);
  const labelsFit = await controls.getByRole('button').evaluateAll(buttons =>
    buttons.every(button => button.scrollWidth <= button.clientWidth
      && button.getBoundingClientRect().right <= window.innerWidth));
  expect(labelsFit).toBe(true);
  const measurements = await controls.evaluate(node => {
    const rgba = (value: string) => value.match(/[\d.]+/g)!.map(Number);
    const linear = (channel: number) => {
      const c = channel / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    const luminance = (rgb: number[]) => rgb.slice(0, 3).reduce((sum, value, i) =>
      sum + linear(value) * [0.2126, 0.7152, 0.0722][i], 0);
    const contrast = (fg: number[], bg: number[]) => {
      const [a, b] = [luminance(fg) + 0.05, luminance(bg) + 0.05];
      return Math.max(a, b) / Math.min(a, b);
    };
    const scrim = getComputedStyle(node.parentElement!, "::before");
    const gradient = scrim.backgroundImage;
    const shade = (gradient.match(/rgba\([^)]*\)/g) || []).map(rgba).find(color => color[3] > 0.8)!;
    const label = rgba(getComputedStyle(node.querySelector(".on-air-copy small") || node).color);
    const samples = [{ink: label, fill: [0, 0, 0, 0]}];
    for (const button of node.querySelectorAll("button")) {
      const style = getComputedStyle(button);
      samples.push({ink: rgba(style.color), fill: rgba(style.backgroundColor)});
    }
    return {
      gradient,
      panelAlpha: rgba(getComputedStyle(node).backgroundColor)[3],
      guide: Math.min(...[[0,0,0], [255,255,255], [255,160,25], [45,230,110]].flatMap(frame => {
        const backdrop = frame.map((value, i) => shade[i] * shade[3] + value * (1 - shade[3]));
        return samples.map(({ink, fill}) => {
          const alpha = fill[3] ?? 1;
          return contrast(ink, backdrop.map((value, i) => fill[i] * alpha + value * (1 - alpha)));
        });
      })),
    };
  });
  expect(measurements.gradient).toContain("linear-gradient");
  expect(measurements.gradient).toContain("rgba(0, 0, 0, 0)");
  expect(measurements.panelAlpha).toBe(0);
  expect(measurements.guide).toBeGreaterThan(4.5);
  await page.addStyleTag({content: ".full-surface { background: linear-gradient(104deg,#182b43 0% 27%,#5f92d2 27% 50%,#ffdc99 50% 73%,#f9f8f4 73%); } #video-host { visibility: hidden !important; }"});
  await page.screenshot({path: test.info().outputPath('live-player-scrim.png')});
});
test("blue and the aspect hint cycle the running live decoder without opening a menu", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  await page.locator(".channel").first().click();
  await page.getByRole("button", {name: /Vollbild öffnen/}).click();
  await page.clock.install();
  const dispatchBlue = () => page.evaluate(() => document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {keyCode: 406, bubbles: true})));
  const popup = page.locator(".player-aspect-notice");
  for (const [aspect, mode, label] of [["stretch", "FULL_SCREEN", "Strecken"], ["fill", "AUTO_ASPECT_RATIO", "Automatisch"], ["fit", "LETTER_BOX", "Einpassen"]]) {
    if (aspect === "fill") await page.getByRole("button", {name: "Bildformat", exact: true}).click();
    else await dispatchBlue();
    await expect(popup).toHaveText(label);
    await expect(page.locator(".player-options,.selection-dialog")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as any).__avLog
      .filter((entry: string[]) => entry[0] === "aspect").slice(-1)[0]?.[1]))
      .toBe(`PLAYER_DISPLAY_MODE_${mode}`);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("dado.tv.v1")!).settings.aspect)).toBe(aspect);
  }
  await page.clock.runFor(1100);
  await expect(popup).toHaveCount(0);
});
test('parental controls protect movies, every series episode and home continue',async({page})=>{
  await fixture(page,true,true);
  const make=(kind:any,id:string)=>({kind,id,name:'Test',category:'1',logo:'',url:''});
  const policy={...await withPin(emptyPolicy(),'1234'),blocked:[lockKey('qa',make('vod','1')),lockKey('qa',make('series','2'))]};
  await page.addInitScript(p=>localStorage.setItem('dado.parental.v1',JSON.stringify(p)),policy);
  await page.goto('/');
  await page.getByRole('button',{name:'▷ Filme',exact:true}).click();
  await page.getByRole('button',{name:/Demo Film/}).click();
  await page.locator('.catalog-details button.primary').click();
  const modal=page.locator('[data-parental]');await expect(modal).toBeVisible();await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'▤ Serien',exact:true}).click();
  await page.getByRole('button',{name:/Demo Serie/}).click();
  await page.locator('.series-play').click();await expect(modal).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__avLog.filter((x:any)=>x[0]==='open').length)).toBe(0);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{
    const s=JSON.parse(localStorage.getItem('dado.tv.v1')!);
    s.history.qa=[{item:{id:'10',kind:'episode',seriesId:'2',name:'Staffel 1 · Folge 1',season:1,episode:1,category:'1',logo:'',url:'https://provider.invalid/series/demo/demo/10.mp4'},position:200,duration:1200,at:Date.now()}];
    localStorage.setItem('dado.tv.v1',JSON.stringify(s));
  });
  await page.reload();await page.locator('.home-hero button').click();await expect(modal).toBeVisible();
  await parentalPin(page,'1234');await expect(modal).not.toBeVisible();
  await expect.poll(()=>page.evaluate(()=>(window as any).__avLog.filter((x:any)=>x[0]==='play').length)).toBe(1);
});
test('parental controls persist, block live previews and require PIN for every new playback',async({page})=>{
  await fixture(page,true,true);await page.goto('/');
  await page.getByRole('button',{name:'⚙ Einstellungen',exact:true}).click();
  await openSettingsSection(page, 'parental');
  await page.getByRole('button',{name:'Eltern-PIN einrichten',exact:true}).click();
  const modal=page.locator('[data-parental]');
  await expect(modal).toBeVisible();
  await expect(page.locator('.settings-options')).toBeVisible();
  const box = (await modal.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(960, 0);
  expect(box.y + box.height / 2).toBeCloseTo(540, 0);
  const [confirm, cancel] = await modal.locator('.parental-actions button').evaluateAll(nodes =>
    nodes.map(node => {
      const {top, left, width, height} = node.getBoundingClientRect();
      return {top, left, width, height};
    }),
  );
  expect(confirm.top).toBeCloseTo(cancel.top, 0);
  expect(confirm.width).toBeCloseTo(cancel.width, 0);
  expect(confirm.height).toBeCloseTo(cancel.height, 0);
  expect(cancel.left).toBeGreaterThan(confirm.left + confirm.width);
  await expect(page.locator('.parental-scrim')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.54)');
  await page.screenshot({path:test.info().outputPath('parental-centered.png')});
  await parentalPin(page,'0123',true);await parentalPin(page,'0123',true);
  await modal.getByRole('button',{name:'Freigegeben · Dado Kanal 0001',exact:true}).click();
  await expect(modal.getByRole('button',{name:'Gesperrt · Dado Kanal 0001',exact:true})).toBeVisible();
  await modal.getByRole('button',{name:'Zurück / Abbrechen'}).click();
  await page.reload();
  await page.getByRole('button',{name:'▣ Live TV',exact:true}).click();await page.locator('.channel').first().click();
  await expect(modal).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__avLog.filter((x:any)=>x[0]==='open').length)).toBe(0);
  await parentalPin(page,'1111');await expect(modal.locator('p[role="status"]')).toContainText('Falsche PIN');
  await page.screenshot({path:test.info().outputPath('parental-pin.png')});
  await parentalPin(page,'0123');await expect(modal).not.toBeVisible();
  await expect.poll(()=>page.evaluate(()=>(window as any).__avLog.filter((x:any)=>x[0]==='play').length)).toBe(1);
  await page.keyboard.press('Escape');
  await page.locator('.channel').first().click();await expect(modal).toBeVisible();
  await page.keyboard.press('Escape');await expect(modal).not.toBeVisible();
  await page.getByRole('button',{name:'⚙ Einstellungen',exact:true}).click();
  await openSettingsSection(page, 'parental');
  await page.getByRole('button',{name:'Elternsperre verwalten',exact:true}).click();
  await expect(modal.getByRole('button',{name:'Elternsperre ausschalten'})).toHaveCount(0);
  await parentalPin(page,'0123');await modal.getByRole('button',{name:'Elternsperre ausschalten'}).click();
  await expect(modal).not.toBeVisible();
});
async function fixture(page: Page, seed = true, native = false, licenseKind: 'permanent'|'expired'|'missing' = 'permanent', withoutLayout = false, target: 'samsung' | 'lg' = 'samsung', deviceIdentity = true, favoriteLive = false) {
  await page.route('https://license-fixture.invalid/**', route =>
    route.fulfill({status:404,json:{code:'NOT_APPROVED'}}));
  await page.route('https://checkout-fixture.invalid/api/config', route =>
    route.fulfill({ json: { checkoutReady: false } }));
  for (const resource of ['releases', 'commits']) {
    await page.route(`https://api.github.com/repos/tariktech7/dado-player/${resource}?*`, route =>
      route.fulfill({headers:{'Access-Control-Allow-Origin':'*'}, json:[]}));
  }
  await page.route('https://api.github.com/repos/tariktech7/dado-player/contents/*', route =>
    route.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}}));
  if(process.env.DADO_TIZEN_PROFILE==='2019')await page.addInitScript(()=>{
    (String.prototype as any).replaceAll=undefined;
    (Array.prototype as any).flatMap=undefined;
    (window as any).ResizeObserver=undefined;
    (window as any).AbortController=undefined;
    (crypto as any).randomUUID=undefined;
  });
  await page.route('https://dado-connect.dado-licensing.workers.dev/v1/device/**',async route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{deviceId:'D7C-fixture',address:'02:11:22:33:44:55',owner:null,messages:[]}});
  });
  const subject=await fingerprint(target,'tv-ui-fixture'),now=Math.floor(Date.now()/1000);
  const key=JSON.parse(readFileSync(process.env.DADO_LICENSE_TEST_KEYS!,'utf8'));
  const token=await signLicense({v:1,product:'dado-player',subject,platform:target,license_id:'ui-only',kind:licenseKind==='expired'?'trial':'permanent',started_at:licenseKind==='expired'?now-604801:now,issued_at:now,expires_at:licenseKind==='expired'?now-1:null},key,'ui-test');
  await page.addInitScript(({token,now,licenseKind,target,deviceIdentity})=>{
    if (target === 'lg') {
      Object.defineProperty(navigator, 'userAgent', {value:'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 Chrome/68.0.3440.106 Safari/537.36 WebAppManager'});
      localStorage.setItem('dado.preview-device','tv-ui-fixture');
    } else {
      const api=(window as any).webapis ||= {};
      api.productinfo={getDuid:()=> deviceIdentity ? 'tv-ui-fixture' : ''};
      api.network={getMac:()=> deviceIdentity ? 'AA:BB:CC:DD:EE:10' : ''};
    }
    if(licenseKind!=='missing' && !localStorage.getItem('dado.license.v1'))localStorage.setItem('dado.license.v1',JSON.stringify({token,high:now,lastCheck:now}));
  },{token,now,licenseKind,target,deviceIdentity});
  await page.route('https://raw.githubusercontent.com/tariktech7/dado-player/**', route =>
    route.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}}));
  await page.route("https://provider.invalid/**", async (route) => {
    const url = new URL(route.request().url()),
      action = url.searchParams.get("action"),
      now = Math.floor(Date.now() / 1000);
    let data: unknown = [];
    if (url.pathname !== "/player_api.php") {
      return route.fulfill({ status: 404, body: "" });
    }
    if (!action) data = { user_info: { auth: 1 } };
    else if (action.endsWith("_categories"))
      data = Array.from({ length: 12 }, (_, i) => ({
        category_id: String(i + 1),
        category_name:
          ["Sport", "Nachrichten", "Dokumentation", "Unterhaltung"][i % 4] +
          " " +
          (i + 1),
      }));
    else if (action === "get_live_streams")
      data = Array.from({ length: 4800 }, (_, i) => ({
        stream_id: i + 1,
        num: i + 1,
        name: `Dado Kanal ${String(i + 1).padStart(4, "0")}`,
        category_id: String((i % 12) + 1),
        stream_icon: `https://logos.invalid/${i % 2 ? "tall" : "wide"}.svg`,
      }));
    else if (action === "get_vod_streams")
      data = [
        {
          stream_id: 1,
          name: "Demo Film",
          category_id: "1",
          stream_icon: "https://logos.invalid/tall.svg",
          container_extension: "mp4",
        },
      ];
    else if (action === "get_series")
      data = [
        {
          series_id: 2,
          name: "Demo Serie",
          category_id: "1",
          cover: "https://logos.invalid/wide.svg",
        },
      ];
    else if (action === "get_short_epg")
      data = {
        epg_listings: [
          {
            title: "Sport am Abend",
            description: "Analysen, Interviews und die Höhepunkte des Tages.",
            start_timestamp: now - 600,
            stop_timestamp: now + 1200,
          },
          {
            title: "Die Nachrichten",
            description: "Danach im Programm.",
            start_timestamp: now + 1200,
            stop_timestamp: now + 2400,
          },
        ],
      };
    else if (action === "get_vod_info")
      data = { info: { plot: "Ein Film für die Testbibliothek." } };
    else if (action === "get_series_info")
      data = {
        episodes: {
          "1": [
            {
              id: 10,
              title: "Der Anfang",
              season: 1,
              episode_num: 1,
              container_extension: "mp4",
            },
            {
              id: 11,
              title: "Die Fortsetzung",
              season: 1,
              episode_num: 2,
              container_extension: "mp4",
            },
          ],
          "2": [
            {
              id: 12,
              title: "avx.skyfall.raw",
              season: 2,
              episode_num: 1,
              container_extension: "mp4",
            },
          ],
        },
      };
    await route.fulfill({
      json: data,
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await page.route("https://logos.invalid/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${route.request().url().includes("wide") ? 320 : 80}" height="${route.request().url().includes("wide") ? 80 : 160}"><rect width="100%" height="100%" rx="12" fill="#71dfd1"/><circle cx="50%" cy="50%" r="22" fill="white"/></svg>`,
    }),
  );
  const s = fresh();
  s.settings.interfaceLayout = 'modern';
  s.settings.termsAccepted = termsData.version;
  if (seed) {
    s.profiles = [profile];
    s.activeProfile = profile.id;
    if (favoriteLive) s.favorites[profile.id] = [{
      id: "1", kind: "live", name: "Dado Kanal 0001", url: "https://provider.invalid/favorite.m3u8", category: "1", logo: "",
    }];
  }
  const serialized = JSON.stringify(s, (key, value) => withoutLayout && key === 'interfaceLayout' ? undefined : value);
  await page.addInitScript((value) => {
    if (!localStorage.getItem("dado.tv.v1")) localStorage.setItem("dado.tv.v1", value);
    if (!sessionStorage.getItem("show-multiview-notice")) {
      localStorage.setItem("dado.tv.multiview-notice", "1");
      localStorage.setItem("dado.tv.multiview-single-notice", "1");
    }
  }, serialized);
  if (native) {
    await page.route("**/$WEBAPIS/webapis/webapis.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: "" }),
    );
    await page.addInitScript((deviceIdentity) => {
      let state = "NONE",
        time = 0;
      const log: any[] = [];
      (window as any).__avLog = log;
      (window as any).tizen = {
        tvinputdevice: { registerKey() {} },
        application: {
          getCurrentApplication: () => ({ exit: () => log.push(["exit"]) }),
        },
      };
      (window as any).webapis = {
        productinfo:{getDuid:()=> deviceIdentity ? 'tv-ui-fixture' : ''},
        network:{getMac:()=> deviceIdentity ? 'AA:BB:CC:DD:EE:10' : ''},
        appcommon: {
          AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 },
          setScreenSaver: (...a: any[]) => log.push(["screensaver", a[0]]),
        },
        avplay: {
          getState: () => state,
          open: (url: string) => {
            state = "IDLE";
            log.push(["open", url]);
          },
          setListener: (listener: any) => { (window as any).__avListener = listener; },
          setBufferingParam() {},
          setStreamingProperty() {},
          prepareAsync: (ok: any) =>
            setTimeout(() => {
              state = "READY";
              ok();
            }, 20),
          setDisplayRect: (...r: any[]) => log.push(["rect", ...r]),
          setDisplayMethod: (m: any) => log.push(["aspect", m]),
          play: () => {
            state = "PLAYING";
            log.push(["play"]);
          },
          pause: () => {
            state = "PAUSED";
            log.push(["pause"]);
          },
          seekTo: (n: number, ok: any) => {
            time = n;
            log.push(["seek", n]);
            ok?.();
          },
          stop: () => (state = "IDLE"),
          close: () => {
            state = "NONE";
            log.push(["close"]);
          },
          getCurrentTime: () => time,
          getDuration: () => 120000,
          getTotalTrackInfo: () => [
            {
              type: "AUDIO",
              index: 0,
              extra_info: '{"language":"deu","codec":"AAC"}',
            },
            { type: "TEXT", index: 1, extra_info: '{"language":"eng"}' },
          ],
          setSelectTrack: (...a: any[]) => log.push(["track", ...a]),
          setSilentSubtitle: () => {},
          suspend: () => log.push(["suspend"]),
          restoreAsync: (_u: any, _n: any, _b: any, ok: any) => {
            state = "PLAYING";
            ok();
          },
        },
      };
    },deviceIdentity);
  }
}
test('blue, midnight and white appearances switch immediately and persist', async({page})=>{
  await fixture(page);
  await page.goto('/');
  await page.getByRole('button',{name:'⚙ Einstellungen',exact:true}).click();
  await openSettingsSection(page, 'general');
  for(const [name,value,color] of [['Blau','warm','rgb(25, 51, 78)'],['Dunkel','dark','rgb(16, 25, 39)'],['Hell','light','rgb(247, 248, 250)'],['Schwarz','black','rgb(0, 0, 0)']] as const){
    await page.getByRole('combobox',{name:'Farbschema',exact:true}).click();
    await page.getByRole('option',{name,exact:true}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme',value);
    await expect(page.locator('body')).toHaveCSS('background-color',color);
    await expect(page.locator('.navigation '+(value==='dark'||value==='black'?'.brand-dark':'.brand-normal'))).toBeVisible();
    await page.screenshot({path:test.info().outputPath(`dado-theme-${value}-074.png`)});
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme',value);
    await page.getByRole('button',{name:'⚙ Einstellungen',exact:true}).click();
  await openSettingsSection(page, 'general');
  }
  await page.getByRole('combobox',{name:'Farbschema',exact:true}).click();
  await page.getByRole('option',{name:'Blau',exact:true}).click();
  await page.getByRole('button',{name:'⌂ Startseite',exact:true}).click();
  await page.mouse.move(1880,1040);
  await page.waitForTimeout(500);
  await page.screenshot({path:test.info().outputPath('dado-blue-074.png')});
});

test('license settings show real MAC and Unlimited, and paid restarts never query the license server',async({page})=>{
  await fixture(page,true,true);
  let requests=0;page.on('request',r=>{if(r.url().startsWith('https://license-fixture.invalid'))requests++;});
  await page.goto('/');
  await page.getByRole('button',{name:'⚙ Einstellungen',exact:true}).click();
  const section=page.locator('[data-license-status]');
  await openSettingsSection(page, 'license');
  await expect(section.getByText('Unlimited',{exact:true})).toBeVisible();
  await expect(section).toContainText('AA:BB:CC:DD:EE:10');
  await expect(section).toContainText('D7-');
  await page.reload();
  await page.getByRole('button',{name:'⚙ Einstellungen',exact:true}).click();
  await openSettingsSection(page, 'license');
  await expect(section.getByText('Unlimited',{exact:true})).toBeVisible();
  expect(requests).toBe(0);
});

test('expired trial replaces catalogue with device gate and verified activation restores access',async({page})=>{
  await fixture(page,true,true,'expired');
  const now=Math.floor(Date.now()/1000),subject=await fingerprint('samsung','tv-ui-fixture');
  const key=JSON.parse(readFileSync(process.env.DADO_LICENSE_TEST_KEYS!,'utf8'));
  const token=await signLicense({v:1,product:'dado-player',subject,platform:'samsung',license_id:'ui-only',kind:'permanent',started_at:now-604801,issued_at:now,expires_at:null},key,'ui-test');
  let calls=0;
  await page.route('https://checkout-fixture.invalid/api/config',route=>route.fulfill({json:{checkoutReady:true}}));
  await page.route('https://license-fixture.invalid/v1/device/register',route=>route.fulfill({json:{registered:true}}));
  await page.route('https://license-fixture.invalid/v1/license/activation',async route=>{calls++;await route.fulfill({json:{license:token}});});
  await page.goto('/');
  const gate=page.locator('[data-license-gate]');
  await expect(gate.getByRole('heading',{name:'Deine Testzeit ist abgelaufen'})).toBeVisible();
  await expect(gate).toContainText('AA:BB:CC:DD:EE:10');
  await expect(gate).toContainText('D7-');
  await expect(gate.getByRole('img',{name:/QR-Code zur Freischaltung/})).toBeVisible();
  const checkout=gate.getByRole('link',{name:/Testzeit abgelaufen.*Auf dadopay.pages.dev freischalten/});
  await expect(checkout).toHaveAttribute('href',`https://checkout-fixture.invalid/#device=${deviceCode(subject)}&mac=AA%3ABB%3ACC%3ADD%3AEE%3A10`);
  expect((await gate.locator('.welcome-panel').boundingBox())!.width).toBeGreaterThan(800);
  await page.screenshot({path:test.info().outputPath('license-expired.png')});
  await expect(page.locator('.navigation')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');await page.keyboard.press('Escape');
  await expect(gate).toBeVisible();expect(calls).toBe(0);
  await gate.getByRole('button',{name:'Freischaltung abrufen',exact:true}).click();
  await expect(gate).toHaveCount(0);expect(calls).toBe(1);
  await page.reload();await expect(gate).toHaveCount(0);expect(calls).toBe(1);
});

test('first launch requires explicit trial start and offline failure keeps device gate available',async({page})=>{
  await fixture(page,false,true,'missing');
  let calls=0;
  await page.route('https://license-fixture.invalid/v1/trial/start',async route=>{calls++;await route.abort();});
  await page.goto('/');
  const gate=page.locator('[data-license-gate]');
  const start=gate.getByRole('button',{name:'7 Tage kostenlos testen',exact:true});
  await expect(gate.getByRole('button',{name:'Ohne Gerätekennung fortfahren'})).toHaveCount(0);
  await expect(start).toBeEnabled();expect(calls).toBe(0);
  const buttons = await gate.locator('.license-actions button').evaluateAll(elements => elements.map(element => {
    const {top, bottom, width} = element.getBoundingClientRect();
    return {top, bottom, width};
  }));
  expect(buttons).toHaveLength(3);
  const height = await page.evaluate(() => innerHeight);
  for (const button of buttons) {
    expect(Math.abs(button.top - buttons[0].top)).toBeLessThan(2);
    expect(Math.abs(button.width - buttons[0].width)).toBeLessThan(2);
    expect(button.bottom).toBeLessThan(height);
  }
  await page.screenshot({path:test.info().outputPath('license-first-launch.png')});
  await start.click();await expect(gate.getByRole('status')).toBeVisible();
  await expect(start).toBeEnabled();await expect(gate).toContainText('AA:BB:CC:DD:EE:10');
  expect(calls).toBe(1);
});

test('TV can skip for one session when both device ID and MAC are unavailable',async({page})=>{
  await fixture(page,true,true,'missing',false,'samsung',false);
  let trialRequests=0;
  await page.route('https://license-fixture.invalid/v1/trial/start',async route=>{
    trialRequests++;
    await route.abort();
  });
  await page.goto('/');
  const gate=page.locator('[data-license-gate]');
  const skip=gate.getByRole('button',{name:'Ohne Gerätekennung fortfahren',exact:true});
  await expect(skip).toBeEnabled();
  await expect(gate.locator('dd')).toHaveText(['Nicht verfügbar','Nicht verfügbar']);
  await page.screenshot({path:test.info().outputPath('license-without-device-identity.png')});
  await skip.focus();
  await page.keyboard.press('Enter');
  await expect(gate).toHaveCount(0);
  await expect(page.locator('.shell[data-focus-scope="home"]')).toBeVisible();
  expect(trialRequests).toBe(0);
  expect(await page.evaluate(()=>localStorage.getItem('dado.license.v1'))).toBeNull();
  await page.reload();
  await expect(skip).toBeVisible();
});

test('activation cannot start a trial; explicit start shows remaining days and paid activation removes badge',async({page})=>{
  await fixture(page,true,true,'missing');
  const now=Math.floor(Date.now()/1000),subject=await fingerprint('samsung','tv-ui-fixture');
  const key=JSON.parse(readFileSync(process.env.DADO_LICENSE_TEST_KEYS!,'utf8'));
  const base={v:1 as const,product:'dado-player',subject,platform:'samsung' as const,license_id:'ui-only',started_at:now,issued_at:now};
  const trial=await signLicense({...base,kind:'trial',expires_at:now+604800},key,'ui-test');
  const paid=await signLicense({...base,kind:'permanent',expires_at:null},key,'ui-test');
  const paths:string[]=[];let approved=false;
  await page.route('https://license-fixture.invalid/**',async route=>{
    const path=new URL(route.request().url()).pathname;paths.push(path);
    if(path==='/v1/trial/start')return route.fulfill({json:{license:trial}});
    if(path==='/v1/license/activation')return approved?route.fulfill({json:{license:paid}}):route.fulfill({status:409,json:{code:'NOT_APPROVED',error:'Noch keine Freischaltung vorhanden.'}});
    return route.fulfill({status:500});
  });
  await page.goto('/');const gate=page.locator('[data-license-gate]');
  await gate.getByRole('button',{name:'Freischaltung abrufen',exact:true}).click();
  await expect(gate.getByRole('status')).toHaveText('Noch keine Freischaltung vorhanden.');
  await expect(gate).toBeVisible();expect(paths).toEqual(['/v1/license/activation','/v1/license/activation']);
  await gate.getByRole('button',{name:'7 Tage kostenlos testen',exact:true}).click();
  await expect(gate).toHaveCount(0);
  await expect(page.locator('[data-trial-badge]')).toContainText('7 Tage');
  await page.evaluate(()=>{const original=Date.now;Date.now=()=>original()+86400000;window.dispatchEvent(new Event('focus'));});
  await expect(page.locator('[data-trial-badge]')).toContainText('6 Tage');
  await page.getByRole('button',{name:'▣ Live TV',exact:true}).click();
  await page.locator('[data-focus-zone="categories"] button').first().focus();
  await expect(page.locator('.trial-badge-compact')).toBeVisible();
  await expect(page.locator('.trial-badge-compact')).toContainText('6 T');
  await page.screenshot({path:test.info().outputPath('trial-indicator.png')});
  approved=true;
  await page.getByRole('button',{name:'⚙ Einstellungen',exact:true}).click();
  await openSettingsSection(page, 'license');
  const status=page.locator('[data-license-status]');
  await status.getByRole('button',{name:'Freischaltung abrufen',exact:true}).click();
  await expect(status.getByText('Unlimited',{exact:true})).toBeVisible();
  await expect(page.locator('[data-trial-badge]')).toHaveCount(0);
  await page.reload();await expect(gate).toHaveCount(0);
  expect(paths).toEqual(['/v1/license/activation','/v1/license/activation','/v1/trial/start','/v1/license/activation']);
});

for (const target of menuTargets) test(`${target === 'lg' ? 'LG webOS ' : ''}login is inline, saved profile resumes without a profile prompt`, async ({
  page,
}, testInfo) => {
  await fixture(page, false, false, 'permanent', false, target);
  await page.goto("/");
  const form = page.locator('.welcome .profile-form');
  await expect(form.locator('.field')).toHaveCount(5);
  const fieldOffsets = await form.locator('.field').evaluateAll(fields => fields.map(field => {
    const label = field.firstElementChild!.getBoundingClientRect();
    const control = field.lastElementChild!.getBoundingClientRect();
    const bounds = field.getBoundingClientRect();
    return Math.max(Math.abs(label.left - control.left), Math.abs(bounds.right - control.right));
  }));
  expect(Math.max(...fieldOffsets)).toBeLessThan(2);
  const rows = await form.evaluate(element => {
    const fields = [...element.querySelectorAll('.field')].map(field => field.lastElementChild!.getBoundingClientRect());
    const actions = [...element.querySelectorAll('.profile-login-actions button')].map(button => button.getBoundingClientRect());
    return {
      firstRowY: Math.abs(fields[0].top - fields[1].top),
      lastRowY: Math.abs(fields[3].top - fields[4].top),
      actionY: Math.abs(actions[0].top - actions[1].top),
      actionWidth: Math.abs(actions[0].width - actions[1].width),
      railLeft: Math.abs(fields[0].left - actions[0].left),
      railRight: Math.abs(fields[1].right - actions[1].right),
    };
  });
  expect(Math.max(...Object.values(rows))).toBeLessThan(2);
  await page.screenshot({path: testInfo.outputPath('login-xtream.png'), animations: 'disabled'});
  const method = form.getByRole('combobox', {name: 'Anmeldemethode'});
  await method.click();
  await page.getByRole('option', {name: 'M3U-Wiedergabeliste'}).click();
  const m3u = form.getByLabel('M3U-Adresse', {exact: true});
  const epg = form.getByLabel('XMLTV-EPG-Adresse (optional)', {exact: true});
  await expect(m3u).toBeVisible();
  expect(Math.abs((await m3u.boundingBox())!.y - (await epg.boundingBox())!.y)).toBeLessThan(2);
  await page.screenshot({path: testInfo.outputPath('login-m3u.png'), animations: 'disabled'});
  await method.click();
  await page.getByRole('option', {name: 'Xtream Codes'}).click();
  await page.getByLabel("Profilname", { exact: true }).click();
  await page.getByLabel("Profilname", { exact: true }).fill("TV Demo");
  await page.getByLabel("Server-Adresse").click();
  await page.getByLabel("Server-Adresse").fill(profile.host);
  await page.getByLabel("Benutzername").click();
  await page.getByLabel("Benutzername").fill("demo");
  await page.getByLabel("Passwort", { exact: true }).click();
  await page.getByLabel("Passwort", { exact: true }).fill("demo");
  await page.getByRole("button", { name: "Verbinden & speichern" }).click();
  await expect(
    page.getByRole("heading", { name: "Guten Tag, TV Demo." }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Guten Tag, TV Demo." }),
  ).toBeVisible();
  await expect(page.getByText("Schön, dass du da bist.")).toHaveCount(0);
});
test("Full HD and 4K keep aligned headings, ten rows, side-by-side EPG and contain logos", async ({
  page,
}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await expect(page.locator(".channel")).toHaveCount(24);
  await page.locator(".channel").first().click();
  await expect(page.locator(".preview-panel")).toBeVisible();
  await expect(page.locator(".epg-detail")).toContainText("Sport am Abend");
  for (const size of [
    { width: 1920, height: 1080 },
    { width: 3840, height: 2160 },
  ]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(100);
    const geometry = await page.evaluate(() => {
      const rect = (s: string) =>
          document.querySelector(s)!.getBoundingClientRect(),
        brand = rect(".brand"),
        cat = rect(".categories>h1"),
        title = rect(".channels>h1"),
        list = rect(".channel-list");
      const visible = [...document.querySelectorAll(".channel")].filter(
        (el) => {
          const r = el.getBoundingClientRect();
          return r.top >= list.top && r.bottom <= list.bottom;
        },
      ).length;
      const [a, b] = [...document.querySelectorAll(".epg-pair small")]
        .slice(0, 2)
        .map((el) => el.getBoundingClientRect());
      return {
        brand: brand.y + brand.height / 2,
        cat: cat.y + cat.height / 2,
        title: title.y + title.height / 2,
        visible,
        gap: b.left - a.right,
        dy: a.y - b.y,
        fit: getComputedStyle(document.querySelector(".logo img")!).objectFit,
        dom: document.querySelectorAll(".channel").length,
        left: rect(".navigation").left / (innerWidth / 1920),
        previewWidth: rect(".preview-surface").width / (innerWidth / 1920),
        previewRight: (innerWidth - rect(".preview-surface").right) / (innerWidth / 1920),
      };
    });
    expect(geometry.brand).toBeLessThan(geometry.cat);
    expect(Math.abs(geometry.cat - geometry.title)).toBeLessThan(2);
    expect(geometry.visible).toBeGreaterThanOrEqual(10);
    expect(geometry.left).toBeCloseTo(36, 0);
    expect(geometry.previewWidth).toBeGreaterThanOrEqual(710);
    expect(geometry.previewRight).toBeCloseTo(32, 0);
    expect(geometry.gap).toBeGreaterThanOrEqual(47);
    expect(geometry.dy).toBe(0);
    expect(geometry.fit).toBe("contain");
    expect(geometry.dom).toBeLessThan(40);
    await page.screenshot({
      path: test.info().outputPath(`tizen-live-${size.width}.png`),
    });
  }
});
test('subtitles can be chosen, are shown without markup, turn off and come back automatically on the next channel', async ({page}) => {
  await fixture(page, true, true);
  await page.addInitScript(() => {
    const av = (window as any).webapis.avplay, listener = av.setListener;
    av.setListener = (value: any) => { (window as any).__nativeListener = value; listener(value); };
  });
  const textTracks = () => page.evaluate(() => (window as any).__avLog.filter((a: any[]) => a[0] === 'track' && a[1] === 'TEXT').length);
  const cue = (text: string) => page.evaluate(text => (window as any).__nativeListener.onsubtitlechange(5000, text), text);
  await page.goto('/');
  await page.getByRole('button', {name: '▣ Live TV', exact: true}).click();
  await page.locator('.channel').first().click();
  await page.locator('.channel').first().click();
  await expect(page.locator('.fullscreen')).toBeVisible();
  expect(await textTracks()).toBe(0);
  await cue('Nicht gewählt');
  await expect(page.locator('.subtitles')).toHaveCount(0);

  await page.evaluate(() => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {key: 'Info', bubbles: true})));
  const dialog = page.getByRole('dialog', {name: 'Ton & Untertitel'});
  await dialog.getByRole('button', {name: 'eng', exact: true}).click();
  expect(await textTracks()).toBe(1);
  await page.keyboard.press('Escape');
  await cue('<i>Guten</i> <b>Abend</b>');
  await expect(page.locator('.subtitles')).toHaveText('Guten Abend');

  await page.evaluate(() => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {key: 'Info', bubbles: true})));
  await dialog.getByRole('button', {name: 'Aus', exact: true}).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.subtitles')).toHaveCount(0);
  await cue('Bleibt aus');
  await expect(page.locator('.subtitles')).toHaveCount(0);

  await dialog.waitFor({state: 'detached'});
  await page.evaluate(() => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {key: 'Info', bubbles: true})));
  await dialog.getByRole('button', {name: 'eng', exact: true}).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await expect(page.locator('.fullscreen')).toHaveCount(0);
  const before = await textTracks();
  await page.locator('.channel').nth(1).click();
  await expect.poll(textTracks).toBe(before + 1);
  await cue('Nächster Sender');
  await page.locator('.channel').nth(1).click();
  await expect(page.locator('.fullscreen .subtitles, .subtitles')).toHaveText('Nächster Sender');
});

test("Samsung player preserves stream across preview/fullscreen, exposes tracks and handles Back in order", async ({
  page,
}, testInfo) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await page.locator(".channel").first().click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).__avLog.filter((a: any) => a[0] === "play").length,
      ),
    )
    .toBe(1);
  await page.locator(".channel").first().click();
  await expect(page.locator(".fullscreen")).toBeVisible();
  await expect(page.locator(".live-player .shortcut-legend > li")).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Ton & Untertitel" })).toHaveCount(0);
  await page.evaluate(() => document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {key: "Info", bubbles: true})));
  await expect(page.getByRole("dialog", { name: "Ton & Untertitel" })).toBeVisible();
  const tracks = page.getByRole("dialog", {name: "Ton & Untertitel"});
  const audioHeading = (await tracks.getByRole('heading', {name: 'Tonspuren'}).boundingBox())!;
  const subtitleHeading = (await tracks.getByRole('heading', {name: 'Untertitel', exact: true}).boundingBox())!;
  expect(audioHeading.y).toBe(subtitleHeading.y);
  expect(subtitleHeading.x - audioHeading.x - audioHeading.width).toBeGreaterThan(12);
  await page.screenshot({path: testInfo.outputPath('live-ton-und-untertitel.png'), animations: 'disabled'});
  await page.getByRole("button", { name: "deu · AAC" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".fullscreen")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".fullscreen")).toHaveCount(0);
  await expect(page.locator(".preview-panel")).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as any).__avLog.filter((a: any) => a[0] === "open").length,
    ),
  ).toBe(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "▣ Live TV", exact: true })).toBeFocused();
  await expect(page.locator(".shell")).not.toHaveClass(/nav-collapsed/);
  await expect(page.locator(".preview-panel")).toContainText("Dado Kanal 0001");
  expect(await page.evaluate(() => (window as any).__avLog.filter((a: any) => a[0] === "close"))).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Dado Player beenden?" })).toBeVisible();
  const exit = page.getByRole("dialog", {name: "Dado Player beenden?"});
  const stay = (await exit.getByRole('button', {name: 'Weitersehen'}).boundingBox())!;
  const leave = (await exit.getByRole('button', {name: 'Beenden'}).boundingBox())!;
  expect(stay.y).toBe(leave.y);
  expect(stay.width).toBe(leave.width);
  await page.screenshot({path: testInfo.outputPath('beenden.png'), animations: 'disabled'});
});
test("LG webOS Back on the start page goes to the Home screen without an exit dialog", async ({ page }) => {
  await fixture(page, true, false, 'permanent', false, 'lg');
  await page.addInitScript(() => {
    (window as any).__home = 0;
    (window as any).PalmSystem = {platformBack: () => { (window as any).__home++; }};
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "▣ Live TV", exact: true })).toBeVisible();
  const home = () => page.evaluate(() => (window as any).__home as number);
  for (let i = 0; i < 4 && !(await home()); i++) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Dado Player beenden?" })).toHaveCount(0);
  }
  expect(await home()).toBe(1);
});
test("Live TV, movies and series use the same category column", async ({ page }) => {
  await fixture(page, true, true);
  await page.goto("/");
  const geometry = () => page.locator(".categories").evaluate(el => ({
    width: el.clientWidth,
    heading: (el.querySelector("h1") as HTMLElement).offsetHeight,
    button: (el.querySelector("button") as HTMLElement).offsetWidth,
  }));
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  const live = await geometry();
  for (const name of ["▷ Filme", "▤ Serien"]) {
    await page.getByRole("button", { name, exact: true }).click();
    expect(await geometry()).toEqual(live);
  }
});

test("colored remote keys act on the focused title or current player", async ({ page }) => {
  await fixture(page, true, true);
  await page.goto("/");
  await expect(page.locator(".navigation")).toBeVisible();
  const legend = page.getByRole("list", { name: "Farbtasten" });
  await expect(legend).toHaveCount(0);
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await expect(legend.getByRole("listitem")).toHaveText(["Elternsperre", "Kategorien", "Favorit", "Vollbild"]);
  await expect(page.locator(".preview-panel header .shortcut-legend")).toHaveCount(1);
  const color = (keyCode: number, repeat = false) => page.evaluate(({keyCode, repeat}) => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { keyCode, repeat, bubbles: true }));
  }, {keyCode, repeat});
  await color(404);
  await expect(page.locator(".categories button").first()).toBeFocused();
  const first = page.locator(".channel").first();
  await first.click();
  const second = page.locator('.channel[data-channel="2"]');
  await second.focus();
  await expect(second.locator(".favorite-mark")).toHaveAttribute("fill", "none");
  await color(405);
  await color(405, true);
  await expect(second.locator(".favorite-mark")).toHaveAttribute("fill", "currentColor");
  await page.getByRole("button", { name: "Favoriten", exact: true }).click();
  await expect(page.locator(".channel")).toHaveCount(1);
  await expect(second).toBeVisible();
  await second.click();
  await second.click();
  await expect(page.locator(".fullscreen")).toBeVisible();
  await expect(page.locator(".fullscreen").getByRole("button", { name: "Favorit" })).toHaveAttribute("aria-pressed", "true");
  await color(406);
  await expect(legend.getByRole("listitem")).toHaveText(["Elternsperre", "Senderliste", "Favorit", "Bildformat"]);
  await expect(page.locator(".player-options")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(second).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "▣ Live TV", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "▷ Filme", exact: true }).click();
  await expect(legend.getByRole("listitem")).toHaveText(["Elternsperre", "Suche", "Favorit", "Sortierung"]);
  await expect(page.locator(".catalog-heading .shortcut-legend")).toHaveCount(1);
  await color(406);
  await expect(page.locator(".catalog-sort")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", {name:"⚙ Einstellungen", exact:true}).click();
  await expect(legend).toHaveCount(0);
  await color(403);
  await expect(page.locator('[data-parental]')).toContainText('PIN');
  await color(403);
  await expect(page.locator('[data-parental]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-parental]')).toHaveCount(0);
});

test("Back restores focus to the watched channel, movie and episode", async ({ page }) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  const row = page.locator(".channel").first();
  await row.click();
  await row.click();
  const adjacent = page.locator('.channel[data-channel="2"]');
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".on-air")).toContainText("Dado Kanal 0002");
  await page.keyboard.press("Escape");
  await expect(adjacent).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('.channel[data-channel="3"]')).toBeFocused();

  await page.locator(".navigation").getByRole("button", { name: /Filme/ }).click();
  const movie = page.locator(".catalog-poster").filter({ hasText: "Demo Film" });
  await movie.click();
  const playMovie = page.locator(".catalog-details button.primary");
  await playMovie.click();
  await expect(page.locator(".fullscreen")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(playMovie).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(movie).toBeFocused();

  await page.getByRole("button", { name: "▤ Serien", exact: true }).click();
  await page.getByRole("button", { name: "Demo Serie" }).click();
  const episode = page.locator(".episode-list button").first();
  await episode.click();
  await expect(page.locator(".fullscreen")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(episode).toBeFocused();
});

test("favorites remain separate from history; series and settings work with remote input", async ({
  page,
}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await page.locator(".channel").first().click();
  await page.getByRole("button", { name: "Sender als Favorit" }).click();
  await page.getByRole("button", { name: "⌂ Startseite", exact: true }).click();
  await expect(page.locator(".favorite-programs button")).toHaveCount(1);
  await expect(page.locator(".favorite-programs")).toContainText(
    "Dado Kanal 0001",
  );
  await page.getByRole("button", { name: "▤ Serien", exact: true }).click();
  await page.getByRole("button", { name: "Demo Serie" }).click();
  await expect(page.locator(".episode-list button")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "⚙ Einstellungen", exact: true })
    .click();
  await openSettingsSection(page, "stream");
  await page.getByRole("button", {name: "MPEG-TS (.ts)"}).click();
  await page.getByRole("button", {name: "Änderungen speichern"}).click();
  await page.reload();
  await page.getByRole("button", { name: "⚙ Einstellungen", exact: true }).click();
  await openSettingsSection(page, "stream");
  await expect(page.getByRole("button", {name: "MPEG-TS (.ts)"})).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-settings-section="stream"] .settings-choices button').first()).toBeFocused();
  await page.getByRole("button", { name: "⌂ Startseite", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(
    page.getByRole("button", { name: "▣ Live TV", exact: true }),
  ).toBeFocused();
});

test("virtualized remote navigation scrolls beyond the first window of channels", async ({
  page,
}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await page.waitForTimeout(100);
  await page.locator(".channel").first().focus();
  for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowDown");
  await expect(page.locator('.channel[data-channel="31"]')).toBeFocused();
  expect(await page.locator(".channel").count()).toBeLessThan(40);
  const focusBottom = () => page.locator(".channel-list").evaluate(pane => {
    const list = pane.getBoundingClientRect();
    return (document.activeElement!.getBoundingClientRect().bottom - list.top) / list.height;
  });
  await expect.poll(focusBottom).toBeGreaterThan(0.70);
  await expect.poll(focusBottom).toBeLessThanOrEqual(0.76);
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowDown");
  await expect(page.locator('.channel[data-channel="37"]')).toBeFocused();
  await expect.poll(focusBottom).toBeLessThanOrEqual(0.76);
});

test("TV choices only open with OK and never trap plain up/down navigation", async ({
  page,
}, testInfo) => {
  await fixture(page, false);
  await page.goto("/");
  const method = page.getByRole("combobox", {
    name: "Anmeldemethode",
    exact: true,
  });
  await method.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByLabel("Server-Adresse")).toBeFocused();
  await expect(method).toHaveAttribute("aria-expanded", "false");
  await expect(method).toContainText("Xtream Codes");
  await method.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("listbox", { name: "Anmeldemethode" }),
  ).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('anmeldemethode.png'), animations: 'disabled'});
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(method).toContainText("M3U-Wiedergabeliste");
  await expect(page.getByLabel("M3U-Adresse", { exact: true })).toBeVisible();
});

test("keyboard height reduction keeps full-size UI and scrolls the focused field into view", async ({
  page,
}) => {
  await fixture(page, false);
  await page.goto("/");
  const input = page.getByLabel("Passwort", { exact: true });
  await input.focus();
  const before = await input.boundingBox();
  await page.setViewportSize({ width: 1920, height: 620 });
  await expect(page.locator("#app")).toHaveClass(/keyboard-open/);
  await expect
    .poll(async () => {
      const r = await input.boundingBox();
      return r!.y + r!.height;
    })
    .toBeLessThanOrEqual(620);
  const after = await input.boundingBox();
  expect(after!.width).toBeCloseTo(before!.width, 0);
  expect(after!.height).toBeCloseTo(before!.height, 0);
  expect(
    await page
      .locator("#app")
      .evaluate((el) => el.getBoundingClientRect().width),
  ).toBe(1920);
  await page.screenshot({ path: test.info().outputPath("tizen-keyboard-layout.png") });
});

test("bundled test video decodes in HTML preview and controls hide then return with OK", async ({
  page,
}) => {
  await fixture(page, true, false);
  await page.goto("/");
  const h264 = await page.evaluate(
    () =>
      !!document
        .createElement("video")
        .canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'),
  );
  if (process.env.DADO_REQUIRE_H264 === '1') expect(h264, 'The verification browser must support H.264 and AAC').toBe(true);
  test.skip(
    !h264,
    "This Chromium distribution has no H.264/AAC decoder; run with DADO_BROWSER_CHANNEL=msedge or validate on the Samsung TV.",
  );
  await page
    .getByRole("button", { name: "⚙ Einstellungen", exact: true })
    .click();
  await openSettingsSection(page, "advanced");
  await page
    .getByRole("button", { name: "Integriertes Testvideo abspielen" })
    .click();
  await expect
    .poll(() =>
      page
        .locator("#video-host video")
        .evaluate((el: HTMLVideoElement) => el.currentTime),
    )
    .toBeGreaterThan(0);
  const decoded = await page
    .locator("#video-host video")
    .evaluate((el: HTMLVideoElement) => ({
      width: el.videoWidth,
      height: el.videoHeight,
    }));
  expect(decoded.width).toBeGreaterThan(0);
  expect(decoded.height).toBeGreaterThan(0);
  await page.screenshot({ path: test.info().outputPath("tizen-html-playback.png") });
  await expect(page.locator(".fullscreen")).toHaveClass(/controls-hidden/, {
    timeout: 10000,
  });
  await page.keyboard.press("Enter");
  await expect(page.locator(".fullscreen")).not.toHaveClass(/controls-hidden/);
});

test("inputs stay read-only while navigating and activate only with OK", async ({
  page,
}) => {
  await fixture(page, false);
  await page.goto("/");
  const field = page.getByLabel("Server-Adresse");
  await field.focus();
  await expect(field).toHaveJSProperty("readOnly", true);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByLabel("Benutzername")).toBeFocused();
  await field.focus();
  await page.keyboard.press("Enter");
  await expect(field).toHaveJSProperty("readOnly", false);
  await field.fill("https://provider.invalid");
  await page.keyboard.press("Enter");
  await expect(field).toHaveJSProperty("readOnly", true);
});

test("returning to the first form field restores the designed top spacing without moving the canvas", async ({
  page,
}) => {
  await fixture(page, false);
  await page.goto("/");
  await page.getByLabel("Passwort", { exact: true }).click();
  await page.setViewportSize({ width: 1920, height: 620 });
  await page.getByLabel("Profilname", { exact: true }).focus();
  await expect
    .poll(() => page.locator(".welcome-panel").evaluate((el) => el.scrollTop))
    .toBe(0);
  await expect
    .poll(() => page.locator("#app").evaluate((el) => el.scrollTop))
    .toBe(0);
  await expect
    .poll(() =>
      page
        .locator(".welcome-panel")
        .evaluate((el) => el.getBoundingClientRect().top),
    )
    .toBeGreaterThanOrEqual(39);
});

test("catalogues keep seasons, favorites and independent section positions; live preview stays reserved", async ({
  page,
}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await expect(page.locator(".preview-panel")).toContainText(
    "Sender auswählen",
  );
  await page.locator(".channel-list").evaluate((e) => {
    e.scrollTop = 1200;
    e.dispatchEvent(new Event("scroll"));
  });
  await page.getByRole("button", { name: "▤ Serien", exact: true }).click();
  await expect(
    page.locator(".catalog-browser .category-list button").first(),
  ).toHaveText("Favoriten");
  await page.getByRole("button", { name: "Demo Serie", exact: true }).click();
  const canvas = (await page.locator("#app").boundingBox())!;
  const detail = (await page.locator(".movie-detail").boundingBox())!;
  expect(detail).toEqual(canvas);
  const seasonBox = (await page.locator(".season-buttons").boundingBox())!;
  const episodesBox = (await page.locator(".episode-list").boundingBox())!;
  const card = (await page.locator(".episode-list button").first().boundingBox())!;
  expect(episodesBox.y - seasonBox.y - seasonBox.height).toBeGreaterThan(5);
  expect(Math.abs(episodesBox.x + episodesBox.width - (detail.x + detail.width))).toBeLessThan(2);
  expect(card.width / episodesBox.width).toBeGreaterThan(0.21);
  expect(episodesBox.y + episodesBox.height).toBeLessThan(detail.y + detail.height);
  const season = (await page.locator(".season-buttons button").first().boundingBox())!;
  expect(season.y).toBeGreaterThan(seasonBox.y);
  expect(season.y + season.height).toBeLessThan(seasonBox.y + seasonBox.height);
  await expect(page.locator(".season-buttons .selected")).toHaveCount(1);
  expect(season.width / seasonBox.width).toBeGreaterThan(0.22);
  const actions = await page.locator(".series-actions > button").evaluateAll(nodes =>
    nodes.map(node => { const box = node.getBoundingClientRect(); return [box.top, box.height]; }));
  expect(actions.length).toBeGreaterThanOrEqual(3);
  expect(actions.every(box => box[0] === actions[0][0] && box[1] === actions[0][1])).toBe(true);
  expect(actions[0][1]).toBeGreaterThanOrEqual(season.height);
  const seasonButton = page.locator(".season-buttons button").first();
  await seasonButton.focus();
  expect(await seasonButton.evaluate(node => {
    const style = getComputedStyle(node);
    return style.outlineStyle === "none" && style.boxShadow.includes("inset") && parseFloat(style.borderTopLeftRadius) > 0;
  })).toBe(true);
  const heart = page.locator(".series-actions .favorite-toggle");
  const heartIcon = await heart.locator("svg").boundingBox();
  await heart.click();
  expect(await heart.locator("svg").boundingBox()).toEqual(heartIcon);
  await heart.click();
  await expect(page.locator(".episode-list button")).toHaveCount(2);
  await expect(page.locator(".episode-list")).not.toContainText("Der Anfang");
  await page.getByRole("button", { name: "Staffel 2", exact: true }).click();
  await expect(page.locator(".episode-list button")).toHaveCount(1);
  await expect(page.locator(".episode-list button")).toHaveAccessibleName("Folge 1");
  await page.screenshot({path: test.info().outputPath("beta2-series-page.png"), animations: "disabled"});
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "▷ Filme", exact: true }).click();
  await expect(
    page.locator(".catalog-browser .category-list button").first(),
  ).toHaveText("Favoriten");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await expect
    .poll(() => page.locator(".channel-list").evaluate((e) => e.scrollTop))
    .toBe(1200);
});

test("episodes without a picture show their number and never open the provider's video", async ({page}) => {
  await fixture(page, true, true);
  let loads = 0;
  await page.route("https://provider.invalid/series/demo/demo/*.mp4", route => { loads++; return route.abort(); });
  await page.goto("/");
  await page.getByRole("button", {name: "▤ Serien", exact: true}).click();
  await page.getByRole("button", {name: "Demo Serie", exact: true}).click();
  const cards = page.locator(".episode-list button");
  await expect(cards).toHaveCount(2);
  await expect(cards.locator(".episode-number")).toHaveText(["1", "2"]);
  await expect(cards.locator("img")).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(loads).toBe(0);
});

test("series favorites open the same detail page and restore the original card", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", {name: "▤ Serien", exact: true}).click();
  await page.getByRole("button", {name: "Demo Serie", exact: true}).click();
  await page.locator(".series-detail .favorite-toggle").click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", {name: "☆ Favoriten", exact: true}).click();
  await page.getByRole("tab", {name: "Serien", exact: true}).click();
  const card = page.getByRole("button", {name: "Demo Serie", exact: true});
  await card.click();
  const detail = page.locator(".external-title-detail .series-detail");
  await expect(detail.getByRole("heading", {name: "Demo Serie"})).toBeVisible();
  await expect(detail.locator(".episode-list button")).toHaveCount(2);
  await expect(detail.locator(".series-play")).toBeFocused();
  await page.evaluate(() => { Math.random = () => 0; });
  await detail.locator(".series-random").click();
  await expect(page.locator(".fullscreen")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(detail.locator(".series-random")).toBeFocused();
  await detail.getByRole("button", {name: "‹ Zurück"}).click();
  await expect(card).toBeFocused();
});

test("random series playback leaves the saved episode and timestamp untouched", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await expect(page.locator(".home-hero")).toBeVisible();
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("dado.tv.v1")!);
    s.history.qa = [{
      item: {id: "10", kind: "episode", seriesId: "2", season: 1, episode: 1,
        name: "Staffel 1 · Folge 1", category: "1", logo: "",
        url: "https://provider.invalid/series/demo/demo/10.mp4"},
      position: 213, duration: 1200, at: Date.now(),
    }];
    localStorage.setItem("dado.tv.v1", JSON.stringify(s));
  });
  await page.reload();
  const readHistory = () => page.evaluate(() => JSON.parse(localStorage.getItem("dado.tv.v1")!).history.qa);
  const before = await readHistory();
  await page.getByRole("button", {name: "▤ Serien", exact: true}).click();
  await page.getByRole("button", {name: "Demo Serie", exact: true}).click();
  await page.getByRole("dialog", {name: "Wiedergabe fortsetzen?"}).getByRole("button", {name: "Abbrechen"}).click();
  await page.evaluate(() => { Math.random = () => 0.999; });
  const random = page.getByRole("button", {name: "Zufällige Folge"});
  await random.click();
  await expect(page.locator(".fullscreen")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__avLog
    .filter((event: any[]) => event[0] === "open").slice(-1)[0]?.[1])).toMatch(/\/12\.mp4$/);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(random).toBeFocused();
  expect(await readHistory()).toEqual(before);
  await page.locator(".series-play").click();
  await page.getByRole("button", {name: /^Folge 1 noch/}).click();
  await expect.poll(() => page.evaluate(() => (window as any).__avLog
    .filter((event: any[]) => event[0] === "seek").slice(-1)[0]?.[1])).toBe(213000);
});

test("choosing a live category clears the search and restores its channel list", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  const first = page.locator('.channel[data-channel="1"]');
  await first.click();
  await page.getByRole('button', {name:'Sender als Favorit', exact:true}).click();
  const search = page.getByRole("searchbox", {name: "Suchen"});
  const categories = page.locator(".category-list");
  await search.click();
  await search.fill("Dado Kanal 0002");
  await expect(page.locator('.channel[data-channel="2"]')).toBeVisible();
  await expect(first).toHaveCount(0);
  await categories.getByRole("button", {name: "Favoriten", exact: true}).click();
  await expect(search).toHaveValue("");
  await expect(first).toBeVisible();
  await expect(page.locator('.channel[data-channel="2"]')).toHaveCount(0);
  await search.click();
  await search.fill("Dado Kanal 0002");
  await categories.getByRole("button", {name: "Favoriten", exact: true}).focus();
  await page.keyboard.press("Enter");
  await expect(search).toHaveValue("");
  await expect(first).toBeVisible();
});

test("changing live categories leaves the preview open and zero recalls the previous channel in preview", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  await page.locator('.channel[data-channel="1"]').click();
  await expect(page.locator(".preview-panel h2").last()).toHaveText("Dado Kanal 0001");
  const decoderCalls = () => page.evaluate(() => (window as any).__avLog.filter(([action]: string[]) => ["open","stop","close"].includes(action)));
  const before = await decoderCalls();
  const category = page.locator(".category-list");
  await category.getByRole("button", {name: "Favoriten", exact: true}).click();
  await expect(page.locator(".preview-panel h2").last()).toHaveText("Dado Kanal 0001");
  await category.getByRole("button", {name: "Alle Sender", exact: true}).click();
  expect(await decoderCalls()).toEqual(before);
  await page.locator('.channel[data-channel="2"]').click();
  await expect(page.locator(".preview-panel h2").last()).toHaveText("Dado Kanal 0002");
  await page.keyboard.press("0");
  await expect(page.locator(".preview-panel h2").last()).toHaveText("Dado Kanal 0001");
  await page.keyboard.press("Numpad0");
  await expect(page.locator(".preview-panel h2").last()).toHaveText("Dado Kanal 0002");
  await expect(page.locator(".fullscreen")).toHaveCount(0);
});

test("modern Live TV keeps channel panel below header and reconnects a frozen stream only after the TV had time to refill", async ({page}) => {
  await fixture(page, true, true);
  await page.clock.install();
  await page.addInitScript(() => {
    const host = window as any;
    host.webapis.avplay.getCurrentTime = () => host.__frozenTime ?? Date.now();
  });
  await page.goto("/");
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  const rail = page.locator(".channels");
  const panelTop = await rail.evaluate(node => node.getBoundingClientRect().top);
  const header = (await page.locator(".modern-header").boundingBox())!;
  expect(panelTop).toBeGreaterThanOrEqual(header.y + header.height - 1);
  await page.locator('.channel[data-channel="1"]').click();
  const opens = () => page.evaluate(() => (window as any).__avLog.filter((entry: unknown[]) => entry[0] === "open").length);
  await expect.poll(opens).toBe(1);
  await page.clock.runFor(2500);
  await page.evaluate(() => { (window as any).__frozenTime = Date.now(); });
  await page.clock.runFor(5000);
  expect(await opens()).toBe(1);
  await page.clock.runFor(3000);
  await expect.poll(opens).toBe(2);
  await expect(page.locator(".preview-panel h2").last()).toHaveText("Dado Kanal 0001");
});

test("refresh in the left rail reloads the open library and keeps the live preview playing", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  await page.locator('.channel[data-channel="1"]').click();
  await expect(page.locator(".preview-panel h2").last()).toHaveText("Dado Kanal 0001");
  const streamOpenCount = () => page.evaluate(() => (window as any).__avLog.filter(([action]: string[]) => action === "open").length);
  const before = await streamOpenCount();
  let requests = 0;
  await page.route(/action=get_live_streams/, async (route) => {
    requests++;
    await new Promise(resolve => setTimeout(resolve, 250));
    await route.fulfill({json:[{stream_id: 1001, name: "Neuer Sender", category_id: "1"}]});
  });
  const refresh = page.getByRole("navigation").getByRole("button", {name: "Liste aktualisieren"});
  await refresh.focus();
  await expect(page.locator(".shell")).not.toHaveClass(/nav-collapsed/);
  const navLabel = page.getByRole("button", {name: "▣ Live TV", exact: true}).locator(".nav-label");
  await expect(refresh.locator(".nav-label")).toHaveCSS("font-size", await navLabel.evaluate(el => getComputedStyle(el).fontSize));
  expect(await refresh.locator(".nav-label").evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)) + 1)).toBe(true);
  await page.keyboard.press("Enter");
  await expect(refresh).toHaveAttribute("data-refresh-status", "loading");
  await expect(refresh.locator(".refresh-icon .refresh")).toHaveCSS("animation-name", "refresh-spin");
  await expect(refresh).toHaveAttribute("data-refresh-status", "success");
  await expect(page.locator(".channel-list")).toContainText("Neuer Sender");
  await expect(page.locator(".preview-panel h2").last()).toHaveText("Dado Kanal 0001");
  expect(await streamOpenCount()).toBe(before);
  expect(requests).toBe(1);
  await page.route(/action=get_live_streams/, (route) => route.fulfill({status:503, body:""}));
  await refresh.click();
  await expect(refresh).toHaveAttribute("data-refresh-status", "error");
  await expect(page.locator(".notification")).toHaveCount(0);
  await expect(refresh).toHaveAttribute("data-refresh-status", "idle", { timeout: 3500 });
  await expect(page.locator(".channel-list")).toContainText("Neuer Sender");
  await expect(page.locator(".preview-panel h2").last()).toHaveText("Dado Kanal 0001");
  await page.screenshot({path:test.info().outputPath("tizen-refresh-076.png")});
});

test("live remote up/down zaps and zero toggles the last two channels", async ({
  page,
}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await page.locator(".channel").first().click();
  await page.locator(".channel").first().click();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".on-air")).toContainText("Dado Kanal 0002");
  await page.keyboard.press("0");
  await expect(page.locator(".on-air")).toContainText("Dado Kanal 0001");
  await page.keyboard.press("0");
  await expect(page.locator(".on-air")).toContainText("Dado Kanal 0002");
  await expect(page.locator(".fullscreen")).toHaveClass(/controls-hidden/, {
    timeout: 3500,
  });
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".on-air")).toContainText("Dado Kanal 0001");
});

test("live playback ignores seek keys even when the channel has a DVR window", async ({ page }) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await page.locator(".channel").first().click();
  await page.locator(".channel").first().click();
  await expect(page.locator(".on-air")).toContainText("Dado Kanal 0001");
  const calls = (action: string) => page.evaluate(action =>
    (window as any).__avLog.filter((entry: any[]) => entry[0] === action), action);
  await expect.poll(async () => (await calls("play")).length).toBeGreaterThan(0);
  const opens = (await calls("open")).length;
  await page.evaluate(() => {
    (window as any).webapis.avplay.getStreamingProperty = () => "10000|30000";
  });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await page.evaluate(() => {
    for (const keyCode of [412, 417]) {
      document.dispatchEvent(new KeyboardEvent("keydown", { keyCode, bubbles: true }));
    }
  });
  expect(await calls("seek")).toEqual([]);
  await expect(page.locator(".seek-bar")).toHaveCount(0);
  expect(await calls("open")).toHaveLength(opens);
  await expect(page.locator(".on-air")).toContainText("Dado Kanal 0001");
});

test("all home rails scroll horizontally with remote focus and both menus split by kind", async ({
  page,
}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  for (let i = 1; i <= 8; i++) {
    await page.locator(`.channel[data-channel="${i}"]`).click();
  }
  await page.getByRole("button", { name: "⌂ Startseite", exact: true }).click();
  const rail = page
    .locator(".home-section")
    .filter({
      has: page.getByRole("heading", {
        name: "Zuletzt gesehene Sender",
        exact: true,
      }),
    })
    .locator(".card-rail");
  await rail.locator("button").first().focus();
  await page.evaluate(() => {
    const native = HTMLElement.prototype.getBoundingClientRect;
    (window as any).homeCardReads = 0;
    (window as any).homeScrollWrites = 0;
    const scrollTo = HTMLElement.prototype.scrollTo;
    HTMLElement.prototype.scrollTo = function (...args: any[]) {
      if (this.matches(".home-primary .card-rail,.shell[data-focus-scope='home'] > main")) {
        (window as any).homeScrollWrites++;
      }
      Reflect.apply(scrollTo, this, args);
    };
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.matches(".home-primary .media-card")) (window as any).homeCardReads++;
      return native.call(this);
    };
  });
  for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowRight");
  await expect(rail.locator("button").nth(7)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".home-section").filter({hasText:"Live-TV entdecken"}).locator("button").first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(rail.locator("button").nth(7)).toBeFocused();
  expect(await page.evaluate(() => (window as any).homeCardReads)).toBeLessThan(45);
  await expect.poll(() => rail.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
  // Without their own layer the TV redraws the whole pane for every scroll step.
  expect(await page.evaluate(() => [".home-dashboard", ".home-rail-track"].map(
    selector => getComputedStyle(document.querySelector(selector)!).willChange))).toEqual(["transform", "transform"]);
  // A page this size takes the TV up to half a second per scroll write, so
  // each of the nine keys may write at most once per pane.
  const writes = await page.evaluate(() => (window as any).homeScrollWrites);
  expect(writes).toBeGreaterThan(0);
  expect(writes).toBeLessThanOrEqual(18);
  await page.locator(".shell").evaluate(async el => {
    await Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})));
  });
  await expect.poll(async()=>{
    const last=await rail.locator('button').nth(7).boundingBox(),box=await rail.boundingBox();
    return last!.x+last!.width-box!.x-box!.width;
  }).toBeLessThanOrEqual(1);
  for (let i = 0; i < 7; i++) await page.keyboard.down("ArrowLeft");
  await page.keyboard.up("ArrowLeft");
  await expect(rail.locator("button").first()).toBeFocused();
  await expect.poll(() => rail.evaluate((e) => e.scrollLeft)).toBe(0);
  // Rails mount more cards as the focus moves on, also with a held key.
  const channels = page.locator(".home-section").filter({hasText:"Live-TV entdecken"}).locator(".card-rail");
  await channels.locator("button").first().focus();
  const mounted = await channels.locator("button").count();
  expect(mounted).toBeLessThan(20);
  for (let i = 0; i < 19; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect(channels.locator("button").nth(19)).toBeFocused();
  await expect.poll(async()=>{
    const last=await channels.locator('button').nth(19).boundingBox(),box=await channels.boundingBox();
    return last!.x+last!.width-box!.x-box!.width;
  }).toBeLessThanOrEqual(1);
  await expect(page.locator(".home-hero")).toBeVisible();
  await expect(page.locator(".home-favorites")).toHaveCount(0);
  const primary = (await page.locator(".home-primary").boundingBox())!;
  const dashboard = (await page.locator(".home-dashboard").boundingBox())!;
  expect(primary.width).toBeCloseTo(dashboard.width, 0);
  await page.screenshot({ path: test.info().outputPath("tizen-home-014.png") });
  await page.getByRole("button", { name: "☆ Favoriten", exact: true }).click();
  await expect(page.getByRole("tab")).toHaveText([
    "Live-TV",
    "Serien",
    "Filme",
  ]);
  await page.getByRole("tab", { name: "Serien", exact: true }).click();
  await page.getByRole("button", { name: "↻ Fortsetzen", exact: true }).click();
  await expect(page.getByRole("tab")).toHaveText([
    "Live-TV",
    "Serien",
    "Filme",
  ]);
  await page.getByRole("tab", { name: "Filme", exact: true }).click();
  await expect(page.locator(".history-list>div")).toHaveCount(0);
  await page.getByRole("button", { name: "☆ Favoriten", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Serien", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.screenshot({ path: test.info().outputPath("tizen-favorites-014.png") });
});

test("column return restores semantic category/channel focus and home favorites is reachable", async ({
  page,
}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  const category = page
    .locator(".category-list button")
    .filter({ hasText: /^Sport 1$/ });
  await category.click();
  const channel = page.locator('.channel[data-channel="13"]');
  await channel.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(category).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(channel).toBeFocused();
  await channel.click();
  await page.getByRole("button", { name: "Sender als Favorit" }).click();
  await page.getByRole("button", { name: "⌂ Startseite", exact: true }).click();
  const play = page.locator(".home-hero button");
  await play.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".home-favorites button").first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(play).toBeFocused();
});

test("home episode artwork resolves fresh series cover when the saved episode has none", async ({
  page,
}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await expect(page.locator(".home-hero")).toBeVisible();
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("dado.tv.v1")!);
    s.history.qa = [
      {
        item: {
          id: "10",
          kind: "episode",
          seriesId: "2",
          season: 1,
          episode: 1,
          name: "Staffel 1 · Folge 1",
          category: "1",
          logo: "",
          url: "https://provider.invalid/series/demo/demo/10.mp4",
        },
        position: 200,
        duration: 1800,
        at: Date.now(),
      },
    ];
    localStorage.setItem("dado.tv.v1", JSON.stringify(s));
  });
  await page.reload();
  await expect(page.locator(".home-hero-art img")).toHaveAttribute(
    "src",
    "https://logos.invalid/wide.svg",
  );
  const rail = page.locator(".home-section").filter({
    has: page.getByRole("heading", {
      name: "Weiter ansehen · Serien",
      exact: true,
    }),
  });
  await expect(rail.locator("img")).toHaveAttribute(
    "src",
    "https://logos.invalid/wide.svg",
  );
});

async function bigCatalogue(page: Page) {
  await fixture(page, true, true);
  await page.route(
    "https://provider.invalid/player_api.php**",
    async (route) => {
      const action = new URL(route.request().url()).searchParams.get("action");
      if (action === "get_vod_streams")
        return route.fulfill({
          headers: { "Access-Control-Allow-Origin": "*" },
          json: Array.from({ length: 20000 }, (_, n) => ({
            stream_id: n + 1,
            name: `Film ${String(n + 1).padStart(5, "0")}`,
            category_id: "1",
            stream_icon: "https://logos.invalid/tall.svg",
            container_extension: "mp4",
          })),
        });
      if (action === "get_series")
        return route.fulfill({
          headers: { "Access-Control-Allow-Origin": "*" },
          json: [
            {
              series_id: 2,
              name: "Modern Family",
              category_id: "1",
              cover: "https://logos.invalid/tall.svg",
              plot: "Eine ausführliche Beschreibung für die ganze Familie. ".repeat(
                30,
              ),
            },
          ],
        });
      if (action === "get_series_info")
        return route.fulfill({
          headers: { "Access-Control-Allow-Origin": "*" },
          json: {
            episodes: Object.fromEntries(
              Array.from({ length: 12 }, (_, s) => [
                String(s + 1),
                Array.from({ length: 20 }, (_, n) => ({
                  id: (s + 1) * 100 + n + 1,
                  season: s + 1,
                  episode_num: n + 1,
                  title: "avx.provider.filename",
                  container_extension: "mp4",
                })),
              ]),
            ),
          },
        });
      return route.fallback();
    },
  );
}

test("large poster catalogue stays bounded and rail expands only on navigation focus", async ({
  page,
}) => {
  await bigCatalogue(page);
  await page.goto("/");
  await page.getByRole("button", { name: "▷ Filme", exact: true }).click();
  await expect(page.locator(".catalog-poster").first()).toBeVisible();
  expect(await page.locator(".catalog-poster").count()).toBeLessThan(80);
  const category = page
    .locator(".catalog-browser .category-list button")
    .nth(2);
  await category.focus();
  await expect(page.locator(".shell")).toHaveClass(/nav-collapsed/);
  await expect
    .poll(() =>
      page
        .locator(".navigation")
        .evaluate((e) => e.getBoundingClientRect().width),
    )
    .toBe(80);
  expect(
    await page
      .locator(".catalog-browser .categories")
      .evaluate((e) => e.getBoundingClientRect().width),
  ).toBeCloseTo(320, 3);
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("button", { name: "▷ Filme", exact: true }),
  ).toBeFocused();
  await expect(page.locator(".shell")).not.toHaveClass(/nav-collapsed/);
  await category.focus();
  await page.keyboard.press("ArrowRight");
  await page.locator(".catalog-poster").first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('[data-grid-index="1"]')).toBeFocused();
  await page.locator(".catalog-title-list").evaluate((e) => {
    e.scrollTop = 100000;
    e.dispatchEvent(new Event("scroll"));
  });
  await expect
    .poll(() =>
      page.locator(".catalog-poster").first().getAttribute("data-grid-index"),
    )
    .not.toBe("0");
  expect(await page.locator(".catalog-poster").count()).toBeLessThan(80);
  await page.screenshot({ path: test.info().outputPath("tizen-poster-grid.png") });
});

test("series details restore season five and episode six, keep episodes visible, and reuse cached details", async ({
  page,
}) => {
  await bigCatalogue(page);
  await page.goto("/");
  await expect(page.locator(".home-hero")).toBeVisible();
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("dado.tv.v1")!);
    s.history.qa = [
      {
        item: {
          id: "506",
          kind: "episode",
          seriesId: "2",
          season: 5,
          episode: 6,
          name: "Staffel 5 · Folge 6",
          category: "1",
          logo: "",
          url: "https://provider.invalid/series/demo/demo/506.mp4",
        },
        position: 300,
        duration: 1800,
        at: Date.now(),
      },
    ];
    localStorage.setItem("dado.tv.v1", JSON.stringify(s));
  });
  let infoRequests = 0;
  page.on("request", (r) => {
    if (r.url().includes("action=get_series_info")) infoRequests++;
  });
  await page.reload();
  await page.getByRole("button", { name: "▤ Serien", exact: true }).click();
  await page
    .getByRole("button", { name: "Modern Family", exact: true })
    .click();
  await page.getByRole('dialog', { name: 'Wiedergabe fortsetzen?' })
    .getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.locator(".season-buttons .selected")).toHaveText(
    "Staffel 5",
  );
  await expect(page.locator(".episode-list [aria-current=true]")).toContainText(
    "Folge 6",
  );
  const seasons = await page.locator(".season-buttons").boundingBox();
  const selectedSeason = await page.locator(".season-buttons .selected").boundingBox();
  expect(selectedSeason!.x).toBeGreaterThanOrEqual(seasons!.x - 1);
  expect(selectedSeason!.x + selectedSeason!.width).toBeLessThanOrEqual(seasons!.x + seasons!.width + 1);
  const box = await page.locator(".episode-list").boundingBox(),
    episode = await page
      .locator(".episode-list [aria-current=true]")
      .boundingBox();
  expect(episode!.x).toBeGreaterThanOrEqual(box!.x - 1);
  expect(episode!.x + episode!.width).toBeLessThanOrEqual(box!.x + box!.width + 1);
  await page.locator(".episode-list [aria-current=true]").focus();
  for (let step = 0; step < 12; step++) await page.keyboard.press("ArrowRight");
  await expect(page.locator(".episode-list button").nth(17)).toBeFocused();
  await expect.poll(() => page.locator(".episode-list").evaluate(e => e.scrollLeft)).toBeGreaterThan(0);
  const tabs = await page.locator(".season-buttons button").all();
  const y = (await tabs[0].boundingBox())!.y;
  for (const tab of tabs)
    expect((await tab.boundingBox())!.y).toBeCloseTo(y, 0);
  await page.getByRole("button", { name: "Mehr lesen", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Beschreibung" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("tizen-series-season5.png") });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "▷ Filme", exact: true }).click();
  await page.getByRole("button", { name: "▤ Serien", exact: true }).click();
  await page
    .getByRole("button", { name: "Modern Family", exact: true })
    .click();
  await page.getByRole('dialog', { name: 'Wiedergabe fortsetzen?' })
    .getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.locator(".season-buttons .selected")).toHaveText(
    "Staffel 5",
  );
  await page
    .getByRole("button", { name: "Staffel 1", exact: true })
    .evaluate((e) => (e as HTMLButtonElement).click());
  await expect(page.locator(".season-buttons .selected")).toHaveText(
    "Staffel 1",
  );
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Modern Family", exact: true })
    .click();
  await page.getByRole('dialog', { name: 'Wiedergabe fortsetzen?' })
    .getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.locator(".season-buttons .selected")).toHaveText(
    "Staffel 5",
  );
  expect(infoRequests).toBe(1);
});

test('home continue advances across seasons at one minute without a second resume prompt', async ({page}) => {
  await fixture(page, true, true);
  await page.goto('/');
  await expect(page.locator('.home-hero')).toBeVisible();
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('dado.tv.v1')!);
    saved.history.qa = [{item: {
      id:'11', kind:'episode', seriesId:'2', season:1, episode:2,
      name:'Staffel 1 · Folge 2', category:'1', logo:'',
      url:'https://provider.invalid/series/demo/demo/11.mp4',
    }, position:1740, duration:1800, at:Date.now()}];
    localStorage.setItem('dado.tv.v1', JSON.stringify(saved));
  });
  await page.reload();
  await page.locator('.home-hero').getByRole('button', {name:'▶ Fortsetzen', exact:true}).click();
  await expect.poll(() => page.evaluate(() => (window as any).__avLog
    .filter((entry:any[]) => entry[0]==='open').at(-1)?.[1])).toContain('/12.mp4');
  await expect.poll(() => page.evaluate(() => (window as any).__avLog
    .filter((entry:any[]) => entry[0]==='play').length)).toBeGreaterThan(0);
});

test("automatic playback tries HTML once after AVPlay failure and retains the original VOD URL", async ({ page }) => {
  await fixture(page, true, true);
  await page.addInitScript(() => {
    (window as any).webapis.avplay.prepareAsync = (_ok: unknown, fail: () => void) => setTimeout(fail, 10);
    (window as any).__htmlAttempts = [];
    HTMLMediaElement.prototype.play = function() {
      (window as any).__htmlAttempts.push(this.getAttribute("src"));
      return Promise.reject(new Error("Unsupported fixture codec"));
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "▷ Filme", exact: true }).click();
  await page.getByRole("button", { name: /Demo Film/ }).click();
  await page.getByRole("button", { name: "▶ Abspielen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__htmlAttempts.length)).toBe(1);
  const log = await page.evaluate(() => ({ native: (window as any).__avLog.filter((x: any[]) => x[0] === "open"), html: (window as any).__htmlAttempts }));
  expect(log.native).toHaveLength(1);
  expect(log.html[0]).toBe(log.native[0][1]);
  expect(log.html[0]).toContain("/movie/demo/demo/1.mp4");
  await expect(page.locator(".fullscreen [role=alert]")).toBeVisible();
});

async function openSettingsSection(page: Page, id: string) {
  await page.locator(`.settings-sections [data-focus-key="${id}"]`).click();
}

test("rounded list focus stays inside the first row at the scroll boundary", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  for (const listName of [".category-list", ".channel-list"]) {
    const list = page.locator(listName).first();
    const row = list.getByRole("button").first();
    await row.evaluate((element: HTMLElement) => element.focus({preventScroll: true}));
    const geometry = await row.evaluate((element: HTMLElement) => {
      const style = getComputedStyle(element);
      const clip = element.closest(".category-list,.channel-list")!.getBoundingClientRect();
      const bounds = element.getBoundingClientRect();
      return {
        inset: style.boxShadow.includes("inset"),
        outline: style.outlineStyle,
        top: bounds.top - clip.top,
        left: bounds.left - clip.left,
        right: clip.right - bounds.right,
      };
    });
    expect(geometry.inset).toBe(true);
    expect(geometry.outline).toBe("none");
    expect(geometry.top).toBeGreaterThanOrEqual(4);
    expect(geometry.left).toBeGreaterThanOrEqual(4);
    expect(geometry.right).toBeGreaterThanOrEqual(4);
  }
  await page.screenshot({path:test.info().outputPath("tizen-rounded-live-075.png")});
});

test("settings tiles support spatial navigation and return to the originating tile", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", {name: "⚙ Einstellungen", exact: true}).click();
  const general = page.locator('.settings-sections [data-focus-key="general"]');
  const stream = page.locator('.settings-sections [data-focus-key="stream"]');
  const playback = page.locator('.settings-sections [data-focus-key="playback"]');
  await general.focus();
  await page.screenshot({path:test.info().outputPath("dado-settings-tiles.png"), animations:"disabled"});
  await page.keyboard.press("ArrowRight");
  await expect(stream).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(general).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(playback).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-settings-section="playback"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(playback).toBeFocused();
});

test("classic dashboard moves a single focus ring without transitioning the tiles", async ({page}) => {
  await fixture(page, true, true, 'permanent', true);
  await page.goto("/");
  const tiles = page.locator('.classic-primary button');
  await tiles.first().focus();
  const positions = () => tiles.evaluateAll(elements => elements.map(tile => tile.getBoundingClientRect().y));
  const before = await positions();
  for (const [key, index] of [['ArrowRight', 1], ['ArrowRight', 2], ['ArrowRight', 2], ['ArrowLeft', 1], ['ArrowLeft', 0]] as const) {
    await page.keyboard.press(key);
    await expect(tiles.nth(index)).toBeFocused();
    expect(await positions()).toEqual(before);
    expect(await tiles.evaluateAll(elements => elements.map(tile => getComputedStyle(tile, '::after').content !== 'none')))
      .toEqual([0, 1, 2].map(tile => tile === index));
  }
});

test("remote moves through each player choice before reaching save", async ({page}) => {
  await fixture(page, true, true, 'permanent', true);
  await page.goto("/");
  await page.locator('.classic-actions').getByRole('button', {name: 'Einstellungen'}).click();
  const tile = page.locator('.settings-sections [data-focus-key="player"]');
  await tile.focus();
  await page.keyboard.press('Enter');

  const panel = page.locator('[data-settings-section="player"]');
  const back = page.locator('.classic-header').getByRole('button', {name: '‹ Alle Einstellungen'});
  const choices = panel.locator('.settings-choices button');
  const save = panel.getByRole('button', {name: 'Änderungen speichern'});
  await expect(choices.first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(back).toBeFocused();
  const first = (await choices.first().boundingBox())!;
  const second = (await choices.nth(1).boundingBox())!;
  expect(second.y - (first.y + first.height)).toBeGreaterThanOrEqual(12);
  for (let index = 0; index < 3; index++) {
    await page.keyboard.press('ArrowDown');
    await expect(choices.nth(index)).toBeFocused();
  }
  await page.keyboard.press('ArrowDown');
  await expect(save).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(choices.last()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(choices.last()).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.last()).toHaveAttribute('data-draft', '');
  await expect(choices.last()).toContainText('Noch nicht gespeichert');
  await expect(panel.locator('[data-current]')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(tile).toBeFocused();
});

test("header search follows the current catalogue and opens it at the chosen category", async ({page}) => {
  await fixture(page, true, true, 'permanent', true);
  await page.goto("/");
  await page.locator('.classic-primary [data-focus-key="live"]').click();
  const header = page.locator('.classic-header');
  const search = header.locator('.header-search-field');
  await expect(page.locator('.categories .category-list button').first()).toBeFocused();
  await expect(page.locator('input[type=search]')).toHaveCount(1);
  const positions = await header.evaluate(el => ['.header-search-field','.refresh-library','time'].map(selector =>
    el.querySelector(selector)!.getBoundingClientRect().left));
  expect(positions).toEqual([...positions].sort((a,b) => a-b));
  await search.focus();
  await page.keyboard.press('Enter');
  await search.fill('Demo Film');
  await expect(page.locator('.channel')).toHaveCount(0);
  await search.fill('');
  await search.blur();
  await header.getByRole('button', {name:'‹ Zurück'}).click();
  await page.locator('.classic-primary [data-focus-key="series"]').click();
  await expect(page.locator('.catalog-browser .category-list .selected')).toBeFocused();
  await expect(page.locator('input[type=search]')).toHaveCount(1);
  await header.getByRole('button', {name:'‹ Zurück'}).click();
  await header.getByRole('button',{name:'Suche',exact:true}).click();
  await expect(search).toBeFocused();
  await page.keyboard.press('Enter');
  await search.fill('Demo Film');
  await expect(page.locator('.media-grid')).toContainText('Demo Film');
});

test("short personal pages center their messages in the space below their navigation", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  for (const [label, expected] of [
    [/Favoriten$/, "Hier sind noch keine Favoriten gespeichert."],
    [/Fortsetzen$/, "Noch nichts angesehen."],
  ] as const) {
    await page.locator(".navigation").getByRole("button", {name: label}).click();
    const empty = page.locator(".personal-main > .empty-view");
    await expect(empty).toHaveText(expected);
    const offset = await empty.evaluate(message => {
      const main = message.parentElement!;
      const bounds = main.getBoundingClientRect();
      const controls = message.previousElementSibling!;
      const afterControls = controls.getBoundingClientRect().bottom + parseFloat(getComputedStyle(controls).marginBottom);
      const target = (afterControls + bounds.bottom - parseFloat(getComputedStyle(main).paddingBottom)) / 2;
      const box = message.getBoundingClientRect();
      return Math.abs((box.top + box.bottom) / 2 - target);
    });
    expect(offset).toBeLessThan(2);
  }
});

test("profile Back follows the entry point", async ({page}) => {
  await fixture(page, true, true, 'permanent', true);
  await page.goto("/");
  const home = page.locator('.classic-dashboard');
  const profiles = home.getByRole('button', {name: 'Profile', exact: true});
  await profiles.click();
  await expect(page.locator('[data-settings-section="profiles"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(profiles).toBeFocused();
  await home.getByRole('button', {name: 'Einstellungen', exact: true}).click();
  await openSettingsSection(page, 'profiles');
  await page.keyboard.press('Escape');
  await expect(page.locator('.settings-sections [data-focus-key="profiles"]')).toBeFocused();
});

test("turning off watch history hides continue and the saved progress prompts", async ({page}) => {
  await fixture(page, true, true, 'permanent', true);
  await page.goto("/");
  await page.locator('.classic-actions').getByRole('button',{name:'Einstellungen',exact:true}).click();
  await openSettingsSection(page, 'general');
  const history = page.getByRole('checkbox',{name:'Fortsetzen und Wiedergabeverlauf'});
  await expect(history).toBeChecked();
  await history.click();
  await expect(history).not.toBeChecked();
  await page.locator('.classic-back').click();
  await page.locator('.classic-back').click();
  await expect(page.locator('.classic-actions').getByRole('button',{name:'Fortsetzen',exact:true})).toHaveCount(0);
  await page.locator('.classic-primary [data-focus-key="vod"]').click();
  await expect(page.locator('.category-list').getByRole('button',{name:/Fortsetzen/})).toHaveCount(0);
  const stored = () => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('dado.tv.v1')!).history ?? {}));
  const before = await stored();
  await page.locator('.classic-back').click();
  await page.locator('.classic-primary [data-focus-key="live"]').click();
  await page.locator('.channel').first().click();
  await expect.poll(() => page.evaluate(() => (window as any).__avLog.filter((x: any[]) => x[0] === 'play').length)).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(await stored()).toBe(before);
});

test("device sync only requests data after opt-in and applies the latest progress on open",async ({page})=>{
  await fixture(page);
  const exchanges: unknown[]=[];
  let paired=false;
  await page.route('https://dado-connect.dado-licensing.workers.dev/v1/device/sync/**',async route=>{
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    const action=new URL(route.request().url()).pathname.split('/').pop();
    const status={group:paired?'qa-group':null,name:'Wohnzimmer',pending:null,waiting:false,peers:paired?[{id:'phone',platform:'ios',name:'Handy'}]:[]};
    if(action==='invite') return route.fulfill({headers,json:{...status,code:'1B2C3D4',qr:'A'.repeat(43),expires:Math.floor(Date.now()/1000)+600}});
    if(action==='join') {paired=true;return route.fulfill({headers,json:{...status,group:'qa-group',peers:[{id:'phone',platform:'ios',name:'Handy'}]}});}
    if(action==='exchange') {
      exchanges.push(route.request().postDataJSON());
      return route.fulfill({headers,json:{group:'qa-group',cursor:1,more:false,entries:[
        {key:'vod:1',kind:'history',at:Date.now(),value:{position:321,duration:2700}},
        {key:'team:galatasaray',kind:'sport',at:Date.now(),value:{name:'Galatasaray',sport:'football'}},
        {key:'leagues',kind:'sport',at:Date.now(),value:['superlig']}
      ]}});
    }
    return route.fulfill({headers,json:status});
  });
  await page.goto("/");
  await page.getByRole('button',{name:'⚙ Einstellungen',exact:true}).click();
  await page.locator('[data-focus-key="device-sync"]').click();
  expect(exchanges).toHaveLength(0);
  await page.getByRole('button',{name:'Gerätesynchronisierung einrichten'}).click();
  await page.getByRole('button',{name:'Eigenen Code anzeigen'}).click();
  await expect(page.getByText('1B2C3D4')).toBeVisible();
  await expect(page.getByRole('img',{name:'QR-Code für die Gerätekopplung'})).toBeVisible();
  const entry=page.locator('.sync-settings input').last();
  await entry.click();
  await entry.fill('1A2B3C4');
  await page.getByRole('button',{name:'Gerät koppeln',exact:true}).click();
  await expect(page.getByText('Handy',{exact:true})).toBeVisible();
  await expect.poll(()=>exchanges).toEqual([expect.objectContaining({intent:'open',group:'qa-group'})]);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('dado.tv.v1')||'{}').history?.qa?.[0]?.position)).toBe(321);
  const saved=()=>page.evaluate(()=>{const all=JSON.parse(localStorage.getItem('dado.tv.v1')||'{}');return [all.sportTeams?.qa,all.sportLeagues?.qa];});
  expect(await saved()).toEqual([[{id:'galatasaray',name:'Galatasaray',sport:'football'}],['superlig']]);
  // Nothing that just arrived goes back, a new choice does.
  await page.reload();
  await expect.poll(()=>exchanges.length).toBe(2);
  expect(exchanges[1]).toMatchObject({sport:true,changes:[]});
  expect(await saved()).toEqual([[{id:'galatasaray',name:'Galatasaray',sport:'football'}],['superlig']]);
});

for (const target of menuTargets) for (const classic of [false, true]) test(`${target === 'lg' ? 'LG webOS ' : ''}all settings submenus stay centered in the ${classic ? "Classic" : "Modern"} layout`, async ({page}, testInfo) => {
  test.setTimeout(60_000);
  await fixture(page, true, target === 'samsung', 'permanent', classic, target);
  await page.goto("/");
  const startVersion = page.locator('.classic-dashboard .version-caption');
  let installedVersion: string | null = null;
  if (classic) {
    await expect(startVersion).toHaveText(/^Version \d+\.\d+\.\d+/);
    const footer = (await startVersion.boundingBox())!;
    const dashboard = (await page.locator('.classic-dashboard').boundingBox())!;
    const deck = (await page.locator('.classic-deck').boundingBox())!;
    expect(footer.x - dashboard.x).toBeLessThan(dashboard.width * 0.05);
    expect(footer.y).toBeGreaterThan(deck.y + deck.height);
    installedVersion = await startVersion.textContent();
    await page.screenshot({path: testInfo.outputPath('start-mit-version.png'), animations: 'disabled'});
    await page.locator('.classic-actions').getByRole('button', {name:'Einstellungen',exact:true}).click();
  } else {
    await expect(startVersion).toHaveCount(0);
    await page.getByRole('button', {name:'⚙ Einstellungen',exact:true}).click();
  }
  const overview = page.locator('.settings-overview');
  await expect(overview.getByRole('heading', {name:'Einstellungen'})).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('settings-overview.png'), animations: 'disabled'});
  const coverage = await overview.evaluate(element => {
    const box = element.getBoundingClientRect(), parent = element.parentElement!.getBoundingClientRect();
    return {
      verticalOffset: Math.abs(box.top + box.height / 2 - parent.top - parent.height / 2),
      firstPageFits: element.closest('main')!.scrollHeight <= element.closest('main')!.clientHeight + 1,
      width: box.width / parent.width,
      height: box.height / parent.height,
      lastTileFits: [...element.querySelectorAll("button")].every(tile =>
        tile.getBoundingClientRect().bottom <= element.closest("main")!.getBoundingClientRect().bottom),
      tileHeights: [...element.querySelectorAll("button")].map(tile => tile.getBoundingClientRect().height),
    };
  });
  expect(coverage.verticalOffset).toBeLessThan(2);
  expect(coverage.firstPageFits).toBe(true);
  expect(coverage.width).toBeGreaterThan(.9);
  expect(coverage.height).toBeGreaterThan(.8);
  expect(coverage.lastTileFits).toBe(true);
  expect(Math.max(...coverage.tileHeights) - Math.min(...coverage.tileHeights)).toBeLessThan(1);
  const back = page.locator('.classic-header .classic-back');
  if (!classic) await expect(back).toHaveCount(0);
  const backTop = (await page.locator('.classic-header').boundingBox())!.y;
  const keys = await page.locator('.settings-sections button').evaluateAll(nodes =>
    nodes.map(node => (node as HTMLElement).dataset.focusKey!));
  expect(keys).toHaveLength(14);
  for (const key of keys) {
    const tile = page.locator(`.settings-sections [data-focus-key="${key}"]`);
    await tile.focus();
    await page.keyboard.press('Enter');
    if (key === 'terms') {
      const readOnly = page.locator('[data-terms-gate][data-readonly]');
      await expect(readOnly).toBeVisible();
      await readOnly.getByRole('button', { name: 'Schließen' }).click();
      await expect(readOnly).toHaveCount(0);
      await expect(tile).toBeFocused();
      continue;
    }
    const panel = page.locator(`[data-settings-section="${key}"]`);
    await expect(panel.getByRole('heading', {level:2})).toBeVisible();
    if (key === 'updates') {
      const version = page.locator('.settings-page .version-caption');
      await expect(version).toHaveText(installedVersion ?? /^Version \d+\.\d+\.\d+/);
      const footer = (await version.boundingBox())!;
      const surface = (await page.locator('.settings-page').boundingBox())!;
      const card = (await panel.boundingBox())!;
      expect(footer.x - surface.x).toBeLessThan(surface.width * 0.05);
      expect(footer.y).toBeGreaterThan(card.y + card.height);
      expect(surface.y + surface.height - footer.y - footer.height).toBeLessThan(25);
    }
    const firstControl = panel.locator('button:not([disabled]):not([tabindex="-1"]):visible, input:not([disabled]):visible, select:not([disabled]):visible').first();
    if (key === 'license') {
      await expect(firstControl).toHaveCount(0);
      const heading = panel.getByRole('heading', {level: 2});
      await expect(heading).toBeFocused();
      await expect(heading).toHaveCSS('box-shadow', 'none');
      const identity = panel.locator('.license-identity');
      await expect(identity.locator('dt')).toHaveText(['Geräte-ID', 'MAC-Adresse']);
      const rows = await identity.locator('dt, dd').evaluateAll(elements =>
        elements.map(element => element.getBoundingClientRect().toJSON()));
      expect(rows[1].left).toBeCloseTo(rows[3].left, 1);
      expect(rows[0].top).toBeCloseTo(rows[1].top, 1);
      expect(rows[2].top).toBeCloseTo(rows[3].top, 1);
    } else {
      // Never on "Remove".
      await expect(key === 'profiles' ? panel.locator('.profile-add') : firstControl).toBeFocused();
    }
    await expect(back).toHaveAccessibleName('‹ Alle Einstellungen');
    expect((await back.boundingBox())!.y - backTop).toBeGreaterThanOrEqual(0);
    await expect(panel.getByRole('button', {name:'‹ Alle Einstellungen'})).toHaveCount(0);
    const alignment = await panel.evaluate(element => {
      const panel = element.getBoundingClientRect();
      const page = element.closest('.settings-page')!.getBoundingClientRect();
      return {x: Math.abs(panel.left + panel.width / 2 - page.left - page.width / 2),
        y: Math.abs(panel.top + panel.height / 2 - page.top - page.height / 2)};
    });
    expect(alignment.x, key).toBeLessThan(2);
    expect(alignment.y, key).toBeLessThan(2);
    const spacing = await panel.evaluate(element => {
      const panel = element.getBoundingClientRect();
      const title = element.querySelector("h2")!.getBoundingClientRect();
      const content = element.querySelector(".settings-content")!.getBoundingClientRect();
      return {above: title.top - panel.top, below: content.top - title.bottom};
    });
    expect(spacing.below, key).toBeGreaterThan(spacing.above + 8);
    const layout = await panel.locator('.settings-content').evaluate(content => {
      const box = content.getBoundingClientRect();
      const controls = [...content.querySelectorAll('button,input,select')]
        .map(element => element.getBoundingClientRect())
        .filter(rect => rect.width > 0 && rect.height > 0);
      const center = (rect: DOMRect) => rect.left + rect.width / 2;
      const centerDifference = (element: Element) => Math.abs(center(element.getBoundingClientRect()) - center(box));
      const centerY = (rect: DOMRect) => rect.top + rect.height / 2;
      const actions = [...content.querySelectorAll(':scope > button, .settings-choices button, .settings-update-stack > button')];
      const choiceOffsets = [...content.querySelectorAll('.settings-choices button[data-current]')].map(button =>
        Math.abs(centerY(button.querySelector('.settings-choice-check')!.getBoundingClientRect()) -
          centerY(button.querySelector('.settings-choice-label')!.getBoundingClientRect())));
      const dropdownOffsets = [...content.querySelectorAll('.tv-select')].map(button => {
        const label = button.closest('.field')?.firstElementChild?.getBoundingClientRect() ?? button.getBoundingClientRect();
        const value = button.firstElementChild!.getBoundingClientRect();
        const arrow = button.lastElementChild!.getBoundingClientRect();
        return Math.max(Math.abs(centerY(value) - centerY(label)), Math.abs(centerY(value) - centerY(arrow)));
      });
      return {
        count: controls.length, overflow: controls.some(rect => rect.left < box.left - 1 || rect.right > box.right + 1),
        columnOffset: Math.abs(center(box) - center(content.parentElement!.getBoundingClientRect())),
        actionOffset: Math.max(0, ...actions.map(centerDifference)),
        choiceOffset: Math.max(0, ...choiceOffsets),
        dropdownOffset: Math.max(0, ...dropdownOffsets),
      };
    });
    if (key !== 'license') expect(layout.count, key).toBeGreaterThan(0);
    expect(layout.overflow, key).toBe(false);
    expect(layout.columnOffset, key).toBeLessThan(2);
    expect(layout.actionOffset, key).toBeLessThan(2);
    expect(layout.choiceOffset, key).toBeLessThan(2);
    expect(layout.dropdownOffset, key).toBeLessThan(2);
    if (key === 'general' || key === 'playback') {
      const fieldWidths = await panel.evaluate(element => {
        const page = element.closest('.settings-page')!;
        return element.getBoundingClientRect().width / page.getBoundingClientRect().width;
      });
      expect(fieldWidths).toBeGreaterThan(.74);
      const fields = panel.locator('.settings-content > .field');
      const geometry = await fields.evaluateAll(rows => rows.map(row => {
        const bounds = row.getBoundingClientRect();
        const label = row.firstElementChild!.getBoundingClientRect();
        const control = row.querySelector('input, button')!.getBoundingClientRect();
        return {
          font: parseFloat(getComputedStyle(row).fontSize),
          leftInset: label.left - bounds.left,
          rightInset: bounds.right - control.right,
          centerOffset: Math.abs(label.top + label.height / 2 - control.top - control.height / 2),
        };
      }));
      for (const row of geometry) {
        expect(row.font).toBeGreaterThanOrEqual(34);
        expect(row.leftInset).toBeLessThan(26);
        expect(row.rightInset).toBeLessThan(26);
        expect(row.centerOffset).toBeLessThan(2);
      }
      await page.setViewportSize({width: 1280, height: 720});
      await expect.poll(() => panel.evaluate(element =>
        element.getBoundingClientRect().width / element.closest('.settings-page')!.getBoundingClientRect().width,
      )).toBeCloseTo(fieldWidths, 2);
      await page.setViewportSize({width: 1920, height: 1080});
      const gaps = await panel.locator('.settings-content > .field').evaluateAll(fields => {
        const stage = document.getElementById('app')!;
        const scale = stage.getBoundingClientRect().height / stage.offsetHeight;
        return fields.slice(1).map((field, i) =>
          (field.getBoundingClientRect().top - fields[i].getBoundingClientRect().bottom) / scale);
      });
      expect(gaps).toHaveLength(key === 'general' ? 4 : 1);
      expect(Math.min(...gaps)).toBeGreaterThan(30);
    }
    await page.screenshot({path: testInfo.outputPath('settings-' + key + '.png'), animations: 'disabled'});
    const dropdowns = panel.getByRole('combobox');
    for (let i = 0, count = await dropdowns.count(); i < count; i++) {
      const dropdown = dropdowns.nth(i);
      if (await dropdown.isDisabled()) continue;
      const label = (await dropdown.getAttribute('aria-label'))!;
      await dropdown.click();
      const selection = page.getByRole('listbox', {name: label, exact: true});
      await expect(selection).toBeInViewport({ratio: .99});
      const selected = selection.getByRole('option', {selected: true});
      const initial = await selected.count() ? selected : selection.getByRole('option').first();
      await expect(initial).toBeFocused();
      const cancel = selection.getByRole('button', {name: 'Abbrechen', exact: true});
      await expect(cancel).toBeInViewport({ratio: .99});
      const alignment = await selection.getByRole('option').evaluateAll(options => {
        const first = options[0].getBoundingClientRect();
        return options.every(option => {
          const box = option.getBoundingClientRect();
          return Math.abs(first.left - box.left) < 1 && Math.abs(first.width - box.width) < 1;
        });
      });
      expect(alignment, label).toBe(true);
      const firstOption = (await selection.getByRole('option').first().boundingBox())!;
      const footer = (await cancel.boundingBox())!;
      expect(Math.abs(firstOption.x - footer.x), label).toBeLessThan(1);
      expect(Math.abs(firstOption.width - footer.width), label).toBeLessThan(1);
      const partialRow = await selection.locator('.selection-options').evaluate(list => {
        if (list.scrollTop > 1) return false;
        const bottom = list.getBoundingClientRect().bottom;
        return [...list.children].some(option => {
          const box = option.getBoundingClientRect();
          return box.top < bottom - 1 && box.bottom > bottom + 1;
        });
      });
      expect(partialRow, label).toBe(false);
      await page.screenshot({
        path: testInfo.outputPath(`settings-${key}-auswahl-${i + 1}.png`),
        animations: 'disabled',
      });
      await page.keyboard.press('Escape');
      await expect(selection).toHaveCount(0);
      await expect(dropdown).toBeFocused();
    }
    await page.keyboard.press('Escape');
    await expect(tile).toBeFocused();
  }
});

for (const target of menuTargets) for (const classic of [false, true]) test(`${target === 'lg' ? 'LG webOS ' : ''}expert settings and companion fields stay reachable in ${classic ? "Classic" : "Modern"}`, async ({page}, testInfo) => {
  await fixture(page, true, target === 'samsung', 'permanent', classic, target);
  await page.goto('/');
  await page.locator(classic ? '.classic-actions' : '.navigation')
    .locator('[data-focus-key="settings"]').click();
  await openSettingsSection(page, 'advanced');
  const panel = page.locator('[data-settings-section="advanced"]');
  const reload = panel.getByRole('button', {name: 'Bibliothek neu laden', exact: true});
  await panel.getByRole('checkbox', {name: 'Expertenmodus'}).check();
  await expect(panel.getByRole('combobox')).toHaveCount(3);
  await expect(panel.getByRole('heading', {name: 'Erweitert'})).toBeInViewport({ratio: .99});
  await expect(reload).toBeInViewport({ratio: .99});
  await page.screenshot({path: testInfo.outputPath('expertenmodus.png'), animations: 'disabled'});

  for (const [label, file] of [
    ['Stream-Puffer', 'stream-puffer'],
    ['Zeitlimit', 'zeitlimit'],
    ['Anbieterzugriff', 'anbieterzugriff'],
  ]) {
    const dropdown = panel.getByRole('combobox', {name: label, exact: true});
    await dropdown.click();
    const selection = page.getByRole('listbox', {name: label, exact: true});
    await expect(selection).toBeInViewport({ratio: .99});
    await expect(selection.getByRole('option', {selected: true})).toBeFocused();
    await page.screenshot({path: testInfo.outputPath(file + '.png'), animations: 'disabled'});
    if (file === 'anbieterzugriff') {
      await selection.getByRole('option', {name: 'Companion im Heimnetz', exact: true}).click();
    } else {
      await page.keyboard.press('Escape');
    }
    await expect(selection).toHaveCount(0);
    await expect(dropdown).toBeFocused();
  }

  const address = panel.getByRole('textbox', {name: 'Companion-Adresse', exact: true});
  const accessKey = panel.getByLabel('Companion-Zugangsschlüssel', {exact: true});
  const selectedMode = panel.getByRole('combobox', {name: 'Anbieterzugriff', exact: true}).locator('span').first();
  await expect(selectedMode).toHaveText('Companion im Heimnetz');
  expect(await selectedMode.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(address).toHaveValue('');
  await expect(accessKey).toHaveAttribute('type', 'password');
  await expect(accessKey).toHaveValue('');
  for (const control of [address, accessKey, reload]) {
    await page.keyboard.press('ArrowDown');
    await expect(control).toBeFocused();
    await expect(control).toBeInViewport({ratio: .99});
  }
  await page.screenshot({path: testInfo.outputPath('companion.png'), animations: 'disabled'});
  await page.keyboard.press('Escape');
  await expect(page.locator('.settings-sections [data-focus-key="advanced"]')).toBeFocused();
});

for (const target of menuTargets) for (const classic of [false, true]) test(`${target === 'lg' ? 'LG webOS ' : ''}menu positions and header controls in ${classic ? "Classic" : "Modern"}`, async ({page}, testInfo) => {
  await fixture(page, true, target === 'samsung', 'permanent', classic, target);
  await page.setViewportSize({width: 960, height: 540});
  await page.goto('/');
  const shell = page.locator('.shell');
  await expect(shell).toHaveAttribute('data-focus-scope', 'home');
  await page.screenshot({path: testInfo.outputPath('menu-home.png'), animations: 'disabled'});
  const header = page.locator('.classic-header');
  const searchButton = header.getByRole('button', {name:'Suche',exact:true});
  await expect(searchButton).toHaveAttribute('tabindex', '-1');
  for (const [view, body, entry] of [
    ['live', '.channel-list', '.category-list button'],
    ['vod', '.catalog-title-list', '.category-list .selected'],
    ['series', '.catalog-title-list', '.category-list .selected'],
    ['favorites', '.personal-main', '.kind-tabs button'],
    ['history', '.personal-main', '.kind-tabs button'],
    ['settings', '.settings-overview', '.settings-sections button'],
  ]) {
    await shell.locator(`button[data-focus-key="${view}"]`).first().click();
    await expect(shell).toHaveAttribute('data-focus-scope', view);
    await expect(page.locator(body)).toBeVisible();
    await expect(shell.locator(entry).first()).toBeFocused();
    await expect(header.getByRole('searchbox')).toHaveCount(1);
    await page.screenshot({path: testInfo.outputPath(`menu-${view}.png`), animations: 'disabled'});
    const back = header.getByRole('button', {name:'‹ Zurück'});
    if (!classic) {
      await expect(back).toHaveCount(0);
      await shell.locator('.navigation [data-focus-key="home"]').click();
      await expect(shell).toHaveAttribute('data-focus-scope', 'home');
      continue;
    }
    await back.hover();
    const placement = await back.evaluate(element => {
      const button = element.getBoundingClientRect();
      const bar = element.closest('header')!.getBoundingClientRect();
      return {gap: button.left - bar.left, inside: bar.top <= button.top && bar.bottom >= button.bottom};
    });
    expect(placement.gap).toBeGreaterThan(5);
    expect(placement.inside).toBe(true);
    await back.click();
    await expect(shell).toHaveAttribute('data-focus-scope', 'home');
  }
  await searchButton.click();
  await expect(shell).toHaveAttribute('data-focus-scope', 'search');
  const search = header.getByRole('searchbox');
  await expect(search).toBeFocused();
  const empty = page.locator('.personal-main > .search-empty');
  await expect(empty.getByRole('heading', {name: 'Wonach suchst du?'})).toBeVisible();
  await expect(empty.locator('p')).toHaveText('Mindestens zwei Zeichen eingeben.');
  expect(await empty.evaluate(element => {
    const box = element.getBoundingClientRect();
    const parent = element.parentElement!;
    const stage = parent.getBoundingClientRect();
    const style = getComputedStyle(parent);
    const viewportCenter = stage.top + (stage.height
      + (parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) * (stage.height / parent.offsetHeight)) / 2;
    return Math.abs(box.top + box.height / 2 - viewportCenter);
  })).toBeLessThan(2);
  await page.screenshot({path: testInfo.outputPath('menu-search.png'), animations: 'disabled'});
  await page.keyboard.press('Enter');
  await search.fill('xxyyzz');
  await expect(empty.getByRole('heading', {name: 'Keine passenden Titel'})).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('search-no-results.png'), animations: 'disabled'});
  await search.fill('Demo Film');
  await expect(page.locator('.personal-main .media-grid')).toContainText('Demo Film');
  await page.screenshot({path: testInfo.outputPath('search-results.png'), animations: 'disabled'});
});

test("app updates shows the public update actions and automatic updates", async ({page}, testInfo) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole('button', {name:'⚙ Einstellungen',exact:true}).click();
  await openSettingsSection(page, 'updates');
  const panel = page.locator('[data-settings-section="updates"]');
  await expect(panel.getByRole('button')).toHaveCount(3);
  await expect(panel.getByRole('combobox', {name:'Versionsliste', exact:true})).toBeVisible();
  await expect(panel.getByRole('checkbox', {name:'Automatische Updates'})).toBeChecked();
  const bounds = await panel.locator('.settings-update-stack > .field, .settings-update-stack > button, .settings-update-stack .tv-select')
    .evaluateAll(rows => rows.map(row => row.getBoundingClientRect().toJSON()));
  const gap = bounds[1].top - bounds[0].bottom;
  for (const [index, row] of bounds.entries()) {
    expect(row.left).toBeCloseTo(bounds[0].left, 0);
    expect(row.width).toBeCloseTo(bounds[0].width, 0);
    expect(row.height).toBeCloseTo(bounds[0].height, 0);
    if (index > 0) expect(row.top - bounds[index - 1].bottom).toBeCloseTo(gap, 0);
  }
  await page.screenshot({path: testInfo.outputPath('app-updates.png')});
  const check = (await panel.getByRole('button', {name:/Update prüfen und installieren/}).boundingBox())!;
  const restore = panel.getByRole('button', {name:'Vorherige Version wiederherstellen'});
  const position = (await restore.boundingBox())!;
  expect(position.y - check.y - check.height).toBeGreaterThanOrEqual(12);
  await restore.click();
  await expect(panel.getByRole('status')).toContainText('Keine frühere Version');
});

test("language and time format persist and the live guide uses the selected time format", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", {name: "⚙ Einstellungen", exact: true}).click();
  await openSettingsSection(page, "clock");
  await expect(page.locator('.settings-choices button[data-current]')).toHaveText(/✓.*24 h/);
  await page.getByRole("button", {name: "12 h · 06:30 PM"}).click();
  await page.keyboard.press("Escape");
  await openSettingsSection(page, "clock");
  await expect(page.getByRole("button", {name: "24 h · 18:30"})).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", {name: "12 h · 06:30 PM"}).click();
  await page.getByRole("button", {name: "Änderungen speichern"}).click();
  await openSettingsSection(page, "general");
  await page.getByRole("combobox", {name: "App-Sprache"}).click();
  await page.getByRole("option", {name: "English"}).click();
  await page.reload();
  await page.getByRole("button", {name: "⚙ Settings", exact: true}).click();
  await openSettingsSection(page, "clock");
  await expect(page.getByRole("button", {name: "12 h · 06:30 PM"})).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({path:test.info().outputPath("dado-settings-clock.png"), animations:"disabled"});
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  await page.locator(".channel-list button").first().click();
  await expect(page.locator(".epg-detail")).toContainText(/\d{2}:\d{2} (AM|PM)/);
});

test("stream format and page transitions preserve the selected option and skip reduced motion", async ({page}) => {
  await fixture(page, true, true);
  await page.addInitScript(() => {
    const original = Element.prototype.animate;
    (window as any).__pageMoves = [];
    Element.prototype.animate = function (frames, options) {
      if (typeof options === "object" && options?.duration === 180) {
        (window as any).__pageMoves.push(this.className);
      }
      return original.call(this, frames, options);
    };
  });
  await page.goto("/");
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  await expect(page.locator(".channel-list")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__pageMoves)).toContain("channel-list");
  await page.screenshot({path: test.info().outputPath("beta2-live.png"), animations: "disabled"});
  await page.getByRole("button", {name: "⚙ Einstellungen", exact: true}).click();
  await openSettingsSection(page, "stream");
  await page.getByRole("button", {name: "MPEG-TS (.ts)", exact: true}).click();
  await page.getByRole("button", {name: "Änderungen speichern"}).click();
  await openSettingsSection(page, "stream");
  await expect(page.getByRole("button", {name: "MPEG-TS (.ts)", exact: true})).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", {name: "Automatisch", exact: true}).click();
  await page.getByRole("button", {name: "Änderungen speichern"}).click();
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.reload();
  await page.getByRole("button", {name: "⚙ Einstellungen", exact: true}).click();
  await openSettingsSection(page, "stream");
  await expect(page.getByRole("button", {name: "Automatisch", exact: true})).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => (window as any).__pageMoves)).toEqual([]);
  await page.screenshot({path: test.info().outputPath("beta2-stream-format.png"), animations: "disabled"});
});

test("clearing the app cache reloads EPG without discarding saved preferences", async ({page}) => {
  await fixture(page, true, true);
  let requests = 0;
  page.on('request', request => { if (request.url().includes('action=get_short_epg')) requests++; });
  await page.goto("/");
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  await page.locator(".channel-list button").first().click();
  await expect(page.locator(".epg-detail")).toContainText('Sport am Abend');
  await page.getByRole("button", {name: "⚙ Einstellungen", exact: true}).click();
  await openSettingsSection(page, "cache");
  const saved = () => page.evaluate(() => localStorage.getItem('dado.tv.v1'));
  const before = await saved();
  const requestsBefore = requests;
  await page.getByRole('button', {name: 'Jetzt leeren'}).click();
  await expect(page.getByRole('status').filter({hasText: 'Cache geleert.'})).toBeVisible();
  expect(await saved()).toBe(before);
  await page.getByRole("button", {name: "▣ Live TV", exact: true}).click();
  await page.locator(".channel-list button").first().click();
  await expect.poll(() => requests).toBeGreaterThan(requestsBefore);
  await expect(page.locator(".epg-detail")).toContainText('Sport am Abend');
});

test("rail motion keeps layout widths fixed while only transform offsets animate", async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await page.getByRole("button", {name:"▣ Live TV",exact:true}).click();
  await expect(page.locator(".shell")).toHaveClass(/nav-collapsed/);
  await page.getByRole("button", {name:"▣ Live TV",exact:true}).evaluate(button =>
    (button as HTMLButtonElement).focus({preventScroll:true}));
  await expect(page.locator(".shell")).not.toHaveClass(/nav-collapsed/);
  await page.locator(".shell > .categories").evaluate(async column => {
    await Promise.all(column.getAnimations().map(animation => animation.finished.catch(() => {})));
  });
  const samples = await page.evaluate(async () => {
    const shell = document.querySelector<HTMLElement>('.shell')!;
    const column = document.querySelector<HTMLElement>('.shell > .categories')!;
    const control = column.querySelector<HTMLButtonElement>('button')!;
    control.focus();
    const properties = column.getAnimations().flatMap(a => (a.effect as KeyframeEffect).getKeyframes().flatMap(k=>Object.keys(k)));
    const frames: {width:number,x:number}[] = [];
    for (let i=0;i<18;i++) {
      frames.push({width:column.offsetWidth,x:column.getBoundingClientRect().left});
      await new Promise(requestAnimationFrame);
    }
    return {frames,properties,transition:getComputedStyle(shell).transitionProperty};
  });
  expect(new Set(samples.frames.map(f=>f.width)).size).toBe(1);
  expect(samples.frames[0].x-samples.frames[samples.frames.length - 1].x).toBeGreaterThan(100);
  expect(samples.properties).toContain('transform');
  expect(samples.properties).not.toContain('width');
  expect(samples.transition).not.toContain('grid-template-columns');
  // A quick reversal ends in the correct expanded layout, without trapping focus.
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.shell')).not.toHaveClass(/nav-collapsed/);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('.categories button').first().focus();
  expect(await page.locator('.shell > .categories').evaluate(e=>e.getAnimations().length)).toBe(0);
});

test('OK focuses the movie/series play action, including episodes that arrive later',async({page})=>{
  await fixture(page,true,true);await page.goto('/');
  await page.getByRole('button',{name:'▷ Filme',exact:true}).click();
  const movie=page.getByRole('button',{name:/Demo Film/});await movie.focus();await page.keyboard.press('Enter');
  await expect(page.locator('.catalog-details button.primary')).toBeFocused();
  await page.keyboard.press('Escape');await expect(movie).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.catalog-details button.primary')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'▤ Serien',exact:true}).click();
  await page.getByRole('button',{name:'Demo Serie',exact:true}).focus();await page.keyboard.press('Enter');
  await expect(page.locator('.series-play')).toBeFocused();
  await page.keyboard.press('Enter');await expect(page.locator('.fullscreen')).toBeVisible();
  const seeks=()=>page.evaluate(()=> (window as any).__avLog.filter((e:any[])=>e[0]==='seek').map((e:any[])=>e[1]));
  await page.keyboard.press('ArrowRight');await expect.poll(seeks).toContain(10000);
  await page.keyboard.press('ArrowRight');await expect.poll(seeks).toContain(20000);
  await page.keyboard.press('ArrowLeft');await expect.poll(seeks).toContain(10000);
  await page.keyboard.press('ArrowDown');
  const transport = page.locator('.player-play-toggle');
  await expect(transport).toBeFocused();
  await expect(transport).toHaveCSS('background-color', 'rgb(173, 216, 255)');
  await page.keyboard.press('Enter');
  await expect(transport).toHaveAccessibleName('Abspielen');
  await page.keyboard.press('Enter');
  await expect(transport).toHaveAccessibleName('Pause');
  const before=(await seeks()).length;await page.keyboard.press('ArrowRight');expect((await seeks()).length).toBe(before);
  await expect(page.locator('.fullscreen')).toHaveClass(/controls-hidden/,{timeout:7000});
  await page.keyboard.press('ArrowRight');await expect.poll(async()=> (await seeks()).length).toBe(before+1);
  const nextEpisode = page.locator('.vod-player .transport button').last();
  await expect(nextEpisode).toHaveAccessibleName('Nächste Folge');
  await nextEpisode.click();
  await expect(page.locator('.player-top')).toContainText('Staffel 1 · Folge 2');
});

test('failed episode loading keeps retry and the other title actions on one row', async ({page}) => {
  await fixture(page, true, true);
  await page.route(url => url.searchParams.get('action') === 'get_series_info',
    route => route.fulfill({status: 503}), {times: 1});
  await page.goto('/');
  await page.getByRole('button', {name:'▤ Serien', exact:true}).click();
  await page.getByRole('button', {name:'Demo Serie', exact:true}).click();
  const actions = page.locator('.series-actions');
  const retry = actions.getByRole('button', {name:'Folgen erneut laden'});
  await expect(retry).toBeEnabled();
  await expect(actions.getByRole('button', {name:/Abspielen/})).toHaveCount(0);
  const centers = await actions.getByRole('button').evaluateAll(nodes =>
    nodes.map(node => {
      const rect = node.getBoundingClientRect();
      return rect.top + rect.height / 2;
    }));
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2);
  await retry.click();
  await expect(actions.getByRole('button', {name:/Abspielen/})).toBeEnabled();
  await expect(page.getByRole('group', {name:'Staffeln'})).toBeVisible();
});

test('remote scrolling progresses through intermediate positions and honors reduced motion',async({page})=>{
  await fixture(page,true,true);await page.goto('/');await page.getByRole('button',{name:'▣ Live TV',exact:true}).click();
  await expect(page.locator('.channel[data-channel="18"]')).toBeAttached();
  const values=await page.locator('.channel-list').evaluate(async el=>{
    if (getComputedStyle(el, "::-webkit-scrollbar").display !== "none") {
      throw new Error("Channel scrollbar is visible");
    }
    el.querySelector<HTMLElement>('.channel[data-channel="1"]')!.focus({preventScroll:true});
    const values = [el.scrollTop];
    el.querySelector<HTMLElement>('.channel[data-channel="18"]')!.focus({preventScroll:true});
    for(let i=0;i<32;i++){await new Promise(requestAnimationFrame);values.push(el.scrollTop);}
    return values;
  });
  expect(values[values.length-1]).toBeGreaterThan(300);
  expect(new Set(values.map(Math.round)).size).toBeGreaterThan(4);
  await page.emulateMedia({reducedMotion:'reduce'});await page.locator('.channel-list').evaluate(el=>{(el.querySelector('button') as HTMLElement)?.focus();});
});

async function openFixtureMovie(page: Page) {
  await page.goto('/');await page.getByRole('button',{name:'▷ Filme',exact:true}).click();
  await page.getByRole('button',{name:/Demo Film/}).click();await page.locator('.catalog-details button.primary').click();
  await expect.poll(()=>page.evaluate(()=> (window as any).__avLog.filter((x:any[])=>x[0]==='play').length)).toBeGreaterThan(0);
}
test('rapid seeks serialize AVPlay and exiting a file closes the decoder',async({page})=>{
  await fixture(page,true,true);
  await page.addInitScript(()=>{
    const av=(window as any).webapis.avplay, original=av.seekTo;let busy=0;
    (window as any).__maxSeeks=0;
    av.seekTo=(n:number,ok:()=>void,fail:()=>void)=>{
      busy++;(window as any).__maxSeeks=Math.max((window as any).__maxSeeks,busy);
      if(busy>1){busy--;fail?.();return;}
      setTimeout(()=>{busy--;original(n,ok,fail);},180);
    };
  });
  await openFixtureMovie(page);
  for(let i=0;i<8;i++)await page.keyboard.press('ArrowRight');
  await expect.poll(()=>page.evaluate(()=> (window as any).webapis.avplay.getCurrentTime())).toBe(80000);
  expect(await page.evaluate(()=> (window as any).__maxSeeks)).toBe(1);
  const duration = await page.evaluate(() => (window as any).webapis.avplay.getDuration());
  const timeline = page.locator(".seek-bar");
  await timeline.hover();
  const bounds = await timeline.boundingBox();
  if (!bounds) throw new Error("Missing seek bar");
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect.poll(async () => Math.abs(
    await page.evaluate(() => (window as any).webapis.avplay.getCurrentTime()) - duration / 2,
  )).toBeLessThan(2000);
  const before = await page.evaluate(() => (window as any).webapis.avplay.getCurrentTime());
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => (window as any).webapis.avplay.getCurrentTime())).toBe(before + 10000);

  await expect(page.locator('.fullscreen [role=alert]')).toHaveCount(0);
  await page.keyboard.press('Escape');await expect(page.locator('.fullscreen')).toHaveCount(0);
  expect(await page.evaluate(()=> (window as any).webapis.avplay.getState())).toBe('NONE');
});
test('failed seek is nonfatal; fatal playback closes even when stop throws and hides the home background',async({page})=>{
  await fixture(page,true,true);
  await page.addInitScript(()=>{
    const av=(window as any).webapis.avplay,listener=av.setListener;
    av.setListener=(value:any)=>{(window as any).__nativeListener=value;listener(value);};
    av.seekTo=(_n:number,_ok:unknown,fail:()=>void)=>setTimeout(fail,30);
  });
  await openFixtureMovie(page);await page.keyboard.press('ArrowRight');
  await expect(page.locator('.fullscreen [role=status]')).toContainText('Wiedergabe läuft weiter');
  expect(await page.evaluate(()=> (window as any).webapis.avplay.getState())).toBe('PLAYING');
  await page.evaluate(()=>{const av=(window as any).webapis.avplay;av.stop=()=>{throw Error('fixture stop failed');};(window as any).__nativeListener.onerror('PLAYER_ERROR_CONNECTION_FAILED');});
  await expect(page.locator('.fullscreen')).toHaveClass(/playback-failed/);
  await expect(page.locator('.fullscreen [role=alert]')).toContainText('PLAYER_ERROR_CONNECTION_FAILED');
  expect(await page.evaluate(()=> (window as any).webapis.avplay.getState())).toBe('NONE');
  await expect(page.locator('#video-host')).toBeHidden();
  expect(await page.locator('.fullscreen').evaluate(e=>getComputedStyle(e).backgroundColor)).toBe('rgb(0, 0, 0)');
});
test("multiview preserves both streams and routes audio after leaving fullscreen", async ({ page }) => {
  await fixture(page, true, false);
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = function () {
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function () {};
    HTMLMediaElement.prototype.load = function () {};
  });
  await page.route(/\/fixture\//, route => route.fulfill({ status: 204 }));
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  await expect(page.getByRole("button", { name: "2 Fenster" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const tiles = page.locator("[data-mv-tile]");
  await expect(tiles).toHaveCount(4);
  await expect(tiles.first()).toBeFocused();
  const controls = page.locator(".multiview-header .multiview-control");
  await expect(controls).toHaveCount(2);
  const dimensions = await controls.evaluateAll(nodes => nodes.map(node => {
    const rect = node.getBoundingClientRect();
    const font = getComputedStyle(node).fontSize;
    return { width: rect.width, height: rect.height, font };
  }));
  expect(dimensions[0]).toEqual(dimensions[1]);
  const title = await page.locator(".multiview-header h1").boundingBox();
  const back = await controls.first().boundingBox();
  const change = await controls.last().boundingBox();
  expect(title!.x - back!.x - back!.width).toBeGreaterThan(10);
  expect(change!.x - title!.x - title!.width).toBeGreaterThan(10);
  const ratios = await tiles.locator(".multiview-picture").evaluateAll(nodes => nodes.map(node => {
    const box = node.getBoundingClientRect();
    return box.width / box.height;
  }));
  for (const ratio of ratios) expect(ratio).toBeCloseTo(16 / 9, 1);
  await page.setViewportSize({ width: 820, height: 1100 });
  await expect.poll(async () => (await tiles.nth(1).boundingBox())!.y)
    .toBeGreaterThan((await tiles.first().boundingBox())!.y);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect.poll(async () => (await tiles.nth(1).boundingBox())!.y - (await tiles.first().boundingBox())!.y)
    .toBeCloseTo(0, 0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Alle Sender" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-mv-channel]").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Alle Sender" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(tiles.first().locator("video")).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(tiles.nth(1).locator("video")).toHaveCount(1);
  const audio = () => tiles.locator("video").evaluateAll(videos => videos.map(video => (video as HTMLVideoElement).muted));
  expect(await audio()).toEqual([true, false]);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  expect(await audio()).toEqual([false, true]);
  await page.keyboard.press("Enter");
  await expect(page.locator(".multiview-grid-full")).toBeVisible();
  await expect(tiles.first()).toBeVisible();
  await expect(tiles.nth(1)).toBeHidden();
  await expect(page.locator(".live-shell, .fullscreen.live-player")).toHaveCount(0);
  await expect.poll(audio).toEqual([false]);
  const selectedVideo = await tiles.first().locator("video").elementHandle();
  await page.keyboard.press("Escape");
  await expect(page.locator(".multiview-grid-full")).toHaveCount(0);
  await expect(tiles.first()).toBeFocused();
  await expect(tiles.nth(1)).toBeVisible();
  expect(await selectedVideo!.evaluate(node => node.isConnected)).toBe(true);
  await expect.poll(audio).toEqual([false, true]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Multiview" })).toBeFocused();
});

test("Samsung multiview opens directly and restarts only the hidden native stream on return", async ({ page }) => {
  await fixture(page, true, true, "permanent", false, "samsung", true, true);
  await page.clock.install();
  await page.addInitScript(() => {
    const host = window as any;
    host.__tiles = [];
    host.webapis.avplaystore = { getPlayer() {
      const tile = { opens: 0, closed: false, audible: false, bounds: [] as number[], sub: false, audioChanges: 0, playing: false };
      host.__tiles.push(tile);
      return {
        open() { tile.opens++; },
        close() { tile.closed = true; },
        stop() {},
        setDisplayMethod() {},
        setListener() {},
        setStreamingProperty(name: string, value: string) {
          if (name === "IN_APP_MULTIVIEW") tile.sub = value === "VIDEO_VIEW_RESOURCE_SUB";
        },
        setDisplayRect(...bounds: number[]) {
          if (host.__holdRectOnce && tile.sub) {
            host.__holdRectOnce = false;
            throw new DOMException("Display plane is busy", "InvalidStateError");
          }
          tile.bounds = bounds;
        },
        enableAudioStream() {
          if (!tile.playing) throw new DOMException("Player is not ready", "InvalidStateError");
          if (host.__holdAudioOnce) {
            host.__holdAudioOnce = false;
            throw new DOMException("Audio is busy", "InvalidStateError");
          }
          for (const other of host.__tiles) other.audible = other === tile;
          tile.audioChanges++;
        },
        disableAudioStream() { tile.audible = false; tile.audioChanges++; },
        prepareAsync(ready: () => void) { queueMicrotask(ready); },
        getCurrentTime() { return tile.bounds[2] === 2 ? 1000 : Date.now(); },
        play() { tile.playing = true; },
      };
    } };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  await expect(page.locator("[data-mv-layout]")).toHaveCount(0);
  const tiles = page.locator("[data-mv-tile]");
  await expect(tiles).toHaveCount(2);
  await tiles.first().click();
  await page.getByRole("button", { name: "Favoriten", exact: true }).click();
  const channels = page.locator("[data-mv-channel]");
  await expect(channels).toHaveCount(1);
  await channels.first().click();
  await tiles.nth(1).click();
  await page.getByRole("button", { name: "Alle Sender" }).click();
  await channels.nth(1).click();
  await expect.poll(() => page.evaluate(() => (window as any).__tiles.map((slot: any) => slot.opens))).toEqual([1, 1]);
  await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
  const state = () => page.evaluate(() => (window as any).__tiles);
  expect((await state())[1].sub).toBe(true);
  const lastScreensaver = () => page.evaluate(() => (window as any).__avLog
    .filter((entry: unknown[]) => entry[0] === "screensaver").slice(-1)[0]?.[1]);
  await expect.poll(lastScreensaver).toBe(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(lastScreensaver).toBe(1);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(lastScreensaver).toBe(0);
  await expect.poll(async () => (await state()).map((slot: any) => slot.audible)).toEqual([false, true]);
  const beforeSwitch = (await state()).map((slot: any) => slot.audioChanges);
  await page.evaluate(() => { (window as any).__holdAudioOnce = true; });
  await tiles.first().click();
  await expect.poll(async () => (await state()).map((slot: any) => slot.audible)).toEqual([true, false]);
  expect((await state()).map((slot: any) => slot.audioChanges)).toEqual([beforeSwitch[0] + 1, beforeSwitch[1]]);
  await tiles.nth(1).click();
  await expect.poll(async () => (await state()).map((slot: any) => slot.audible)).toEqual([false, true]);
  expect((await state()).map((slot: any) => slot.opens)).toEqual([1, 1]);
  const audioBefore = (await state()).map((slot: any) => slot.audioChanges);
  const firstFrame = await tiles.nth(1).evaluate(async tile => {
    const host = window as any;
    const before = host.__tiles.map((slot: any) => slot.bounds);
    (tile as HTMLElement).click();
    await new Promise(resolve => requestAnimationFrame(resolve));
    return {
      fullscreen: !!tile.closest(".multiview-grid-full"),
      backVisible: !tile.closest(".multiview")!.querySelector("header")!.hidden,
      sameBounds: host.__tiles.every((slot: any, i: number) => slot.bounds === before[i]),
    };
  });
  expect(firstFrame).toEqual({ fullscreen: true, backVisible: false, sameBounds: true });
  await expect(page.locator(".multiview-grid-full")).toBeVisible();
  await expect.poll(async () => (await state())[0].closed).toBe(true);
  await expect.poll(async () => (await state())[1].bounds.slice(2)).toEqual([1920, 1080]);
  const back = page.locator(".multiview-fullscreen-back");
  await expect(back).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(back).toBeVisible();
  expect((await state()).map((slot: any) => slot.audioChanges)).toEqual(audioBefore);
  await page.evaluate(() => { (window as any).__holdRectOnce = true; });
  await page.keyboard.press("Escape");
  await expect(tiles.nth(1)).toBeFocused();
  await expect.poll(async () => (await state())[2]?.bounds[2]).toBeGreaterThan(2);
  await expect.poll(async () => (await state())[1].bounds[2]).toBeLessThan(1920);
  expect((await state()).map((slot: any) => [slot.opens, slot.closed, slot.audible]))
    .toEqual([[1, true, false], [1, false, true], [1, false, false]]);
  await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
  await expect.poll(lastScreensaver).toBe(0);
  await page.keyboard.press("Escape");
  await expect.poll(lastScreensaver).toBe(1);
});

test("Samsung multiview audio switch tolerates the AVPlay clock pause without reopening", async ({ page }) => {
  await fixture(page, true, true, "permanent", false, "samsung", true, true);
  await page.clock.install();
  await page.addInitScript(() => {
    const host = window as any;
    host.__tiles = [];
    host.__switchStall = 0;
    host.__freezeUntil = 0;
    host.__dead = false;
    host.webapis.avplaystore = { getPlayer() {
      const tile = { opens: 0, audible: false, playing: false, time: undefined as number | undefined,
        listener: {} as Record<string, () => void> };
      host.__tiles.push(tile);
      return {
        open() { tile.opens++; },
        close() {},
        stop() {},
        setDisplayMethod() {},
        setDisplayRect() {},
        setStreamingProperty() {},
        setListener(callbacks: Record<string, () => void>) { tile.listener = callbacks; },
        enableAudioStream() {
          if (!tile.playing) throw new DOMException("Player is not ready", "InvalidStateError");
          for (const other of host.__tiles) other.audible = other === tile;
          // Model the device: both clocks pause and AVPlay reports buffering.
          const stall = host.__switchStall;
          if (!stall) return;
          host.__freezeUntil = Date.now() + stall;
          for (const other of host.__tiles) other.listener.onbufferingstart?.();
          setTimeout(() => { for (const other of host.__tiles) other.listener.onbufferingcomplete?.(); }, stall);
        },
        disableAudioStream() { tile.audible = false; },
        prepareAsync(ready: () => void) { queueMicrotask(ready); },
        getCurrentTime() {
          if (!host.__dead && Date.now() >= host.__freezeUntil) tile.time = Date.now();
          return tile.time;
        },
        play() { tile.playing = true; },
      };
    } };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  const tiles = page.locator("[data-mv-tile]");
  await expect(tiles).toHaveCount(2);
  await tiles.first().click();
  await page.getByRole("button", { name: "Favoriten", exact: true }).click();
  const channels = page.locator("[data-mv-channel]");
  await channels.first().click();
  await tiles.nth(1).click();
  await page.getByRole("button", { name: "Alle Sender" }).click();
  await channels.nth(1).click();
  const state = (): Promise<{ opens: number; audible: boolean }[]> => page.evaluate(() =>
    (window as any).__tiles.map((slot: any) => ({ opens: slot.opens, audible: slot.audible })));
  await expect.poll(state).toEqual([{ opens: 1, audible: false }, { opens: 1, audible: true }]);
  await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);

  // A switch stall longer than policy.liveStallMs must not reopen either stream.
  await page.evaluate(() => { (window as any).__switchStall = 3500; });
  for (const target of [0, 1, 0, 1]) {
    await tiles.nth(target).click();
    await expect.poll(async () => (await state()).map(slot => slot.audible))
      .toEqual(target === 0 ? [true, false] : [false, true]);
    await page.clock.runFor(4500);
    expect((await state()).map(slot => slot.opens)).toEqual([1, 1]);
    await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
  }
  await page.clock.runFor(10_000);
  expect(await page.evaluate(() => (window as any).__tiles.length)).toBe(2);

  // A stream that stays frozen after the audio window is still a real outage.
  await page.evaluate(() => { (window as any).__switchStall = 0; (window as any).__dead = true; });
  await tiles.first().click();
  await expect.poll(async () => (await state()).map(slot => slot.audible)).toEqual([true, false]);
  await page.clock.runFor(6000);
  expect(await page.evaluate(() => (window as any).__tiles.length)).toBe(2);
  await page.clock.runFor(3000);
  await expect.poll(() => page.evaluate(() => (window as any).__tiles.length)).toBeGreaterThan(2);
});

test("Samsung multiview audio handoff keeps the running position without reopen or seek", async ({ page }) => {
  await fixture(page, true, true, "permanent", false, "samsung", true, true);
  await page.clock.install();
  await page.addInitScript(() => {
    const host = window as any;
    host.__players = [];
    host.__calls = [];
    host.__switchStall = 0;
    host.__freezeUntil = 0;
    host.webapis.avplaystore = { getPlayer() {
      // The position counts from this instance's start, like a live playlist
      // that a fresh open plays from its first segment. Only a reopen or a
      // seek can therefore move a tile back to where it started.
      const id = host.__players.length;
      const player = { position: 0, playing: false, closed: false, listener: {} as Record<string, (time?: number) => void> };
      host.__players.push(player);
      const log = (name: string) => host.__calls.push([id, name]);
      const seek = (name: string) => (ms: number, ok?: () => void) => {
        log(name);
        player.position = name === "seekTo" ? ms : Math.max(0, player.position + (name === "jumpForward" ? ms : -ms));
        ok?.();
      };
      return {
        open() { log("open"); },
        close() { log("close"); player.closed = true; player.playing = false; },
        stop() { log("stop"); player.playing = false; },
        setDisplayMethod() {},
        setDisplayRect() {},
        setStreamingProperty() {},
        setListener(callbacks: Record<string, (time?: number) => void>) { player.listener = callbacks; },
        enableAudioStream() {
          if (!player.playing) throw new DOMException("Player is not ready", "InvalidStateError");
          log("enableAudioStream");
          const stall = host.__switchStall;
          if (!stall) return;
          host.__freezeUntil = Date.now() + stall;
          for (const other of host.__players) other.listener.onbufferingstart?.();
          setTimeout(() => { for (const other of host.__players) other.listener.onbufferingcomplete?.(); }, stall);
        },
        disableAudioStream() {},
        prepareAsync(ready: () => void) { log("prepareAsync"); queueMicrotask(ready); },
        getCurrentTime() { return player.position; },
        seekTo: seek("seekTo"),
        jumpForward: seek("jumpForward"),
        jumpBackward: seek("jumpBackward"),
        play() {
          log("play");
          player.playing = true;
          host.__ticker ??= setInterval(() => {
            if (Date.now() < host.__freezeUntil) return;
            for (const each of host.__players) {
              if (!each.playing) continue;
              each.position += 100;
              each.listener.oncurrentplaytime?.(each.position);
            }
          }, 100);
        },
      };
    } };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  const tiles = page.locator("[data-mv-tile]");
  await expect(tiles).toHaveCount(2);
  await tiles.first().click();
  await page.getByRole("button", { name: "Favoriten", exact: true }).click();
  const channels = page.locator("[data-mv-channel]");
  await channels.first().click();
  await tiles.nth(1).click();
  await page.getByRole("button", { name: "Alle Sender" }).click();
  await channels.nth(1).click();
  await expect.poll(() => page.evaluate(() => (window as any).__players.length)).toBe(2);
  await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);

  // The visible position of a tile is that of the newest instance for it.
  // With exactly two instances this is index 0 and 1; a reopen would add more.
  const positions = (): Promise<number[]> => page.evaluate(() =>
    (window as any).__players.map((player: any) => player.position));
  await page.clock.runFor(3000);
  const started = await positions();
  expect(started.every(time => time >= 2500)).toBe(true);

  await page.evaluate(() => { (window as any).__switchStall = 3500; });
  const history: number[][] = [started];
  for (const target of [0, 1, 0, 1]) {
    const before = await positions();
    await tiles.nth(target).click();
    for (let step = 0; step < 9; step++) {
      await page.clock.runFor(500);
      history.push(await positions());
    }
    const after = await positions();
    // Monotone over the handoff and running again after the AVPlay pause.
    expect(after.length).toBe(2);
    expect(after[0]).toBeGreaterThan(before[0]);
    expect(after[1]).toBeGreaterThan(before[1]);
    await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
  }
  for (let i = 1; i < history.length; i++) {
    expect(history[i].length).toBe(2);
    expect(history[i][0]).toBeGreaterThanOrEqual(history[i - 1][0]);
    expect(history[i][1]).toBeGreaterThanOrEqual(history[i - 1][1]);
  }
  // Four handoffs with 1 s of running time each after the 3.5 s pause.
  const final = history[history.length - 1];
  expect(final[0] - started[0]).toBeGreaterThanOrEqual(3500);
  expect(final[1] - started[1]).toBeGreaterThanOrEqual(3500);

  // No App path reopened, re-prepared, stopped or seeked a running player.
  const calls: [number, string][] = await page.evaluate(() => (window as any).__calls);
  const named = (name: string) => calls.filter(([, call]) => call === name).map(([id]) => id);
  expect(named("open")).toEqual([0, 1]);
  expect(named("prepareAsync")).toEqual([0, 1]);
  expect(named("enableAudioStream").length).toBe(6);
  expect(named("play")).toEqual([0, 1]);
  expect([...named("stop"), ...named("close")]).toEqual([]);
  expect([...named("seekTo"), ...named("jumpForward"), ...named("jumpBackward")]).toEqual([]);
  expect(named("enableAudioStream").slice(-4)).toEqual([0, 1, 0, 1]);
});

test("multiview opens channel selection from an unavailable tile and can retry the same channel", async ({ page }) => {
  await fixture(page, true, true);
  await page.addInitScript(() => {
    const host = window as any;
    host.tizen.systeminfo = { getCapability: () => "5.0" };
    host.webapis.avplaystore = { getPlayer: () => { throw Error("Tizen 5 should use one playback API for both tiles"); } };
    delete host.webapis.avplay;
    HTMLMediaElement.prototype.play = function () {
      if (!host.__acceptStream) return Promise.reject(Error("Stream unavailable"));
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function () {};
    HTMLMediaElement.prototype.load = function () {};
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  await expect(page.locator("[data-mv-layout]")).toHaveCount(0);
  const tile = page.locator("[data-mv-tile]").first();
  await tile.click();
  await page.getByRole("button", { name: "Alle Sender" }).click();
  const channel = page.locator("[data-mv-channel]").first();
  await channel.click();
  await expect(tile.getByText("Stream nicht verfügbar")).toBeVisible();
  await expect(tile.locator("video")).toHaveCount(1);
  await tile.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Alle Sender" })).toBeFocused();
  await page.getByRole("button", { name: "Alle Sender" }).click();
  await page.evaluate(() => { (window as any).__acceptStream = true; });
  await channel.click();
  await expect(tile.locator(".multiview-video-status")).toHaveCount(0);
  await expect(tile).toBeVisible();
  // A long healthy session earns two retries, not a fresh allowance on every failure.
  await tile.locator("video").evaluate(video => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 31000;
    (window as any).__acceptStream = false;
    video.dispatchEvent(new Event("error"));
  });
  await expect(tile.getByText("Stream nicht verfügbar")).toBeVisible();
});

test("Samsung multiview returns to its position when AVPlay restarts a live playlist on an audio switch", async ({ page }) => {
  await fixture(page, true, true, "permanent", false, "samsung", true, true);
  await page.clock.install();
  await page.addInitScript(() => {
    const host = window as any;
    host.__players = [];
    host.__rewind = false;
    host.webapis.avplaystore = { getPlayer() {
      const player = { position: 60_000, playing: false, opens: 0, seeks: [] as number[] };
      host.__players.push(player);
      return {
        open() { player.opens++; }, close() { player.playing = false; }, stop() { player.playing = false; },
        setDisplayMethod() {}, setDisplayRect() {}, setStreamingProperty() {}, setListener() {}, disableAudioStream() {},
        enableAudioStream() {
          if (!player.playing) throw new DOMException("Player is not ready", "InvalidStateError");
          if (host.__rewind) for (const each of host.__players) each.position = 0;
        },
        prepareAsync(ready: () => void) { queueMicrotask(ready); },
        getCurrentTime() { return player.position; },
        getStreamingProperty(name: string) { return name === "GET_LIVE_DURATION" ? "0|120000" : ""; },
        seekTo(ms: number, done: () => void) { player.seeks.push(ms); player.position = ms; setTimeout(done, 300); },
        play() {
          player.playing = true;
          host.__ticker ??= setInterval(() => {
            for (const each of host.__players) if (each.playing) each.position += 100;
          }, 100);
        },
      };
    } };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  const tiles = page.locator("[data-mv-tile]");
  for (const index of [0, 1]) {
    await tiles.nth(index).click();
    await page.getByRole("button", { name: "Alle Sender" }).click();
    await page.locator("[data-mv-channel]").nth(index).click();
    await expect.poll(() => page.evaluate(() => (window as any).__players.length)).toBe(index + 1);
  }
  await page.clock.runFor(3000);
  await page.evaluate(() => { (window as any).__rewind = true; });
  for (const target of [0, 1, 0]) {
    const before = await page.evaluate(() => (window as any).__players.map((p: any) => p.position));
    await tiles.nth(target).click();
    await page.clock.runFor(2500);
    const after = await page.evaluate(() => (window as any).__players.map((p: any) => p.position));
    expect(after[0]).toBeGreaterThanOrEqual(before[0]);
    expect(after[1]).toBeGreaterThanOrEqual(before[1]);
    await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
  }
  // One correction per tile and switch, never a reopened stream.
  expect(await page.evaluate(() => (window as any).__players.map((p: any) => [p.opens, p.seeks.length]))).toEqual([[1, 3], [1, 3]]);
});

test("Samsung multiview waits out a short rebuffer instead of reopening at the live edge", async ({ page }) => {
  await fixture(page, true, true, "permanent", false, "samsung", true, true);
  await page.clock.install();
  await page.addInitScript(() => {
    const host = window as any;
    host.__players = [];
    host.__end = 120_000;
    host.webapis.avplaystore = { getPlayer() {
      const player = { position: 90_000, playing: false, frozenUntil: 0, frozen: 0, opens: 0, seeks: 0 };
      host.__players.push(player);
      return {
        open() { player.opens++; }, close() { player.playing = false; }, stop() { player.playing = false; },
        setDisplayMethod() {}, setDisplayRect() {}, setStreamingProperty() {}, setListener() {},
        enableAudioStream() {}, disableAudioStream() {},
        prepareAsync(ready: () => void) { queueMicrotask(ready); },
        getCurrentTime() { return player.position; },
        getStreamingProperty(name: string) { return name === "GET_LIVE_DURATION" ? `0|${host.__end}` : ""; },
        seekTo(ms: number, done: () => void) {
          player.seeks++; player.position = ms;
          // Next to the live edge nothing is buffered yet, so playback runs dry.
          if (host.__end - ms < 10_000) player.frozenUntil = Date.now() + 3500;
          setTimeout(done, 300);
        },
        play() {
          player.playing = true;
          host.__ticker ??= setInterval(() => {
            host.__end += 100;
            for (const each of host.__players) {
              if (!each.playing) continue;
              if (Date.now() < each.frozenUntil) each.frozen += 100;
              else each.position += 100;
            }
          }, 100);
        },
      };
    } };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  const tiles = page.locator("[data-mv-tile]");
  for (const index of [0, 1]) {
    await tiles.nth(index).click();
    await page.getByRole("button", { name: "Alle Sender" }).click();
    await page.locator("[data-mv-channel]").nth(index).click();
    await expect.poll(() => page.evaluate(() => (window as any).__players.length)).toBe(index + 1);
  }
  await page.clock.runFor(10_000);
  await page.evaluate(() => { (window as any).__players[0].frozenUntil = Date.now() + 3500; });
  await page.clock.runFor(20_000);
  const summary = () => page.evaluate(() => (window as any).__players.map((p: any) => [p.opens, p.seeks, p.frozen]));
  expect(await summary()).toEqual([[1, 0, 3500], [1, 0, 0]]);
  // A clock restart without an audio switch belongs to the stream, not to the app.
  await page.evaluate(() => { (window as any).__players[1].position = 1000; });
  await page.clock.runFor(5000);
  expect(await summary()).toEqual([[1, 0, 3500], [1, 0, 0]]);
  // A stream that stays frozen still reconnects.
  await page.evaluate(() => { (window as any).__players[1].frozenUntil = Infinity; });
  await page.clock.runFor(8000);
  await expect.poll(() => page.evaluate(() => (window as any).__players.length)).toBe(3);
  expect(await page.evaluate(() => (window as any).__players[2].seeks)).toBe(0);
});

test("Samsung multiview arms the watchdog for a reconnect started in the background and then releases the screen", async ({ page }) => {
  await fixture(page, true, true, "permanent", false, "samsung", true, true);
  await page.clock.install();
  await page.addInitScript(() => {
    const host = window as any;
    host.__players = [];
    host.webapis.avplaystore = { getPlayer() {
      const player: any = { opens: 0, listener: {}, time: 0 };
      host.__players.push(player);
      return {
        open() { player.opens++; }, close() {}, stop() {},
        setDisplayMethod() {}, setDisplayRect() {}, setStreamingProperty() {},
        enableAudioStream() {}, disableAudioStream() {},
        setListener(callbacks: Record<string, () => void>) { player.listener = callbacks; },
        // Only the first player prepares. Every reconnect hangs in prepare.
        prepareAsync(ready: () => void) { if (host.__players.length === 1) queueMicrotask(ready); },
        getCurrentTime() { return player.time += 100; },
        play() {},
      };
    } };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  const tile = page.locator("[data-mv-tile]").first();
  await tile.click();
  await page.getByRole("button", { name: "Alle Sender" }).click();
  await page.locator("[data-mv-channel]").first().click();
  await expect(tile.locator(".multiview-video-status")).toHaveCount(0);
  const lastScreensaver = () => page.evaluate(() => (window as any).__avLog
    .filter((entry: unknown[]) => entry[0] === "screensaver").slice(-1)[0]?.[1]);
  await expect.poll(lastScreensaver).toBe(0);

  // The stream breaks while the app is in the background; the reconnect starts hidden.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    (window as any).__players[0].listener.onerror();
  });
  await page.clock.runFor(1000);
  expect(await page.evaluate(() => (window as any).__players.length)).toBe(2);
  await expect.poll(lastScreensaver).toBe(1);

  // Back in the foreground the recovering tile holds the display awake again,
  // but its hanging prepare must still time out instead of loading forever.
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(lastScreensaver).toBe(0);
  await expect(tile.getByText("Lädt …")).toBeVisible();
  await page.clock.runFor(180_000);
  await expect(tile.getByText("Stream nicht verfügbar")).toBeVisible();
  // Retry limit: the first error and two reconnects, no further players.
  expect(await page.evaluate(() => (window as any).__players.length)).toBe(3);
  await expect.poll(lastScreensaver).toBe(1);
});

test("multiview can open and close if storage access is revoked after sign-in", async ({page}) => {
  await fixture(page);
  await page.goto("/");
  const open = page.getByRole("button", {name:"Multiview"});
  await expect(open).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(window, "localStorage", {
      configurable:true, get() { throw new DOMException("denied", "SecurityError"); },
    });
  });
  await open.click();
  await expect(page.getByRole("button", {name:"Verstanden"})).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-mv-layout]").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".multiview")).toHaveCount(0);
});

test("the first multiview start warns once about a single provider connection", async ({ page }, info) => {
  await page.addInitScript(() => sessionStorage.setItem("show-multiview-notice", "1"));
  await fixture(page);
  await page.goto("/");
  const open = page.getByRole("button", { name: "Multiview" });
  await open.click();
  const notice = page.getByRole("alertdialog", { name: "Hinweis zu Multiview" });
  await expect(notice).toContainText("nur eine Verbindung");
  await expect(page.getByRole("button", { name: "Verstanden" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Verstanden" })).toBeFocused();
  await page.screenshot({ path: info.outputPath("notice.png") });
  await page.keyboard.press("Enter");
  await expect(notice).toHaveCount(0);
  await expect(page.locator("[data-mv-layout]").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await page.reload();
  await open.click();
  await expect(page.locator("[data-mv-layout]").first()).toBeFocused();
  await expect(notice).toHaveCount(0);
});

test("update checkboxes mark their whole row and the multiview list scrolls ahead of the focus", async ({ page }, info) => {
  await fixture(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  await page.locator("[data-mv-layout]").first().click();
  await page.locator("[data-mv-tile]").first().click();
  await page.screenshot({ path: info.outputPath("multiview-categories.png") });
  await page.getByRole("button", { name: "Alle Sender" }).click();
  const list = page.locator(".multiview-picker .channel-list");
  await expect(page.locator("[data-mv-channel]").first()).toBeFocused();
  // Thousands of channels stay windowed instead of filling the DOM.
  expect(await page.locator("[data-mv-channel]").count()).toBeLessThan(60);
  for (let i = 0; i < 25; i++) await page.keyboard.press("ArrowDown");
  await expect(page.locator(":focus")).toContainText("Dado Kanal 0026");
  // Like Live TV, the rows below the focus are visible before it gets there.
  await expect.poll(() => list.evaluate(element => {
    const box = element.getBoundingClientRect(), row = document.activeElement!.getBoundingClientRect();
    return (box.bottom - row.bottom) / row.height;
  })).toBeGreaterThan(1.8);
  await page.screenshot({ path: info.outputPath("multiview-list.png") });
  for (const key of ["Escape", "Escape", "Escape"]) await page.keyboard.press(key);

  await expect(page.locator(".multiview")).toHaveCount(0);
  await page.locator('[data-focus-key="settings"]').first().click();
  await openSettingsSection(page, "updates");
  const ring = (label: string) => page.getByRole("checkbox", { name: label })
    .evaluate(input => getComputedStyle(input.closest(".field")!).boxShadow);
  await page.getByRole("checkbox", { name: "Automatische Updates" }).focus();
  expect(await ring("Automatische Updates")).toContain("inset");
  expect(await ring("Beta-Updates erhalten")).not.toContain("inset");
  await page.screenshot({ path: info.outputPath("updates.png") });
  await page.keyboard.press("ArrowDown");
  expect(await ring("Beta-Updates erhalten")).toContain("inset");
  expect(await ring("Automatische Updates")).not.toContain("inset");
  for (const theme of ["dark", "light"]) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await page.screenshot({ path: info.outputPath(`updates-${theme}.png`) });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = "warm"; });
  await page.keyboard.press("Escape");
  await page.screenshot({ path: info.outputPath("settings.png") });
});

test("multiview keeps the screen awake only while a tile plays and retries rejected AppCommon requests", async ({ page }) => {
  await fixture(page, true, true);
  await page.addInitScript(() => {
    const host = window as any;
    host.tizen.systeminfo = { getCapability: () => "5.0" };
    host.webapis.avplaystore = { getPlayer: () => { throw Error("Tizen 5 uses HTML video tiles"); } };
    delete host.webapis.avplay;
    host.__rejectScreensaver = 0;
    host.webapis.appcommon.setScreenSaver = (state: number, ok: () => void, fail: () => void) => {
      host.__avLog.push(["screensaver", state]);
      if (state === 0 && host.__rejectScreensaver > 0) {
        host.__rejectScreensaver--;
        setTimeout(fail, 0);
      } else setTimeout(ok, 0);
    };
    HTMLMediaElement.prototype.play = function () {
      if (!host.__acceptStream) return Promise.reject(Error("Stream unavailable"));
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function () {};
    HTMLMediaElement.prototype.load = function () {};
  });
  await page.goto("/");
  const saver = () => page.evaluate((): number[] => (window as any).__avLog
    .filter((entry: unknown[]) => entry[0] === "screensaver").map((entry: unknown[]) => entry[1] as number));
  await page.getByRole("button", { name: "Multiview" }).click();
  const tile = page.locator("[data-mv-tile]").first();
  await tile.click();
  await page.getByRole("button", { name: "Alle Sender" }).click();
  const channel = page.locator("[data-mv-channel]").first();
  await channel.click();
  // A failed stream must not hold the display awake.
  await expect(tile.getByText("Stream nicht verfügbar")).toBeVisible();
  expect(await saver()).not.toContain(0);

  await tile.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Alle Sender" }).click();
  await page.evaluate(() => { const host = window as any; host.__acceptStream = true; host.__rejectScreensaver = 1; });
  const before = (await saver()).length;
  await channel.click();
  await expect(tile.locator(".multiview-video-status")).toHaveCount(0);
  // The first OFF request is rejected by the TV; the retry must follow.
  await expect.poll(async () => (await saver()).slice(before).filter((state: number) => state === 0).length,
    { timeout: 5000 }).toBe(2);
  expect((await saver()).slice(-1)[0]).toBe(0);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Multiview" })).toBeFocused();
  await expect.poll(async () => (await saver()).slice(-1)[0]).toBe(1);
});

test("stale AppCommon callbacks do not drive screensaver retries", async ({ page }) => {
  await fixture(page, true, true);
  await page.addInitScript(() => {
    const host = window as any;
    host.tizen.systeminfo = { getCapability: () => "5.0" };
    host.webapis.avplaystore = { getPlayer: () => { throw Error("Tizen 5 uses HTML video tiles"); } };
    delete host.webapis.avplay;
    // Callbacks stay pending until the test settles them, in any order.
    host.__saverCalls = [];
    host.webapis.appcommon.setScreenSaver = (state: number, ok: () => void, fail: () => void) => {
      host.__saverCalls.push({ state, ok, fail, done: false });
    };
    host.__settle = (index: number, success: boolean) => {
      const call = host.__saverCalls[index];
      if (call.done) return;
      call.done = true;
      (success ? call.ok : call.fail)();
    };
    HTMLMediaElement.prototype.play = function () {
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function () {};
    HTMLMediaElement.prototype.load = function () {};
  });
  await page.goto("/");
  const states = () => page.evaluate((): number[] => (window as any).__saverCalls.map((call: { state: number }) => call.state));
  await page.getByRole("button", { name: "Multiview" }).click();
  const tile = page.locator("[data-mv-tile]").first();
  await tile.click();
  await page.getByRole("button", { name: "Alle Sender" }).click();
  await page.locator("[data-mv-channel]").first().click();
  await expect(tile.locator(".multiview-video-status")).toHaveCount(0);
  await expect.poll(async () => (await states()).slice(-1)[0]).toBe(0);

  // OFF, then ON in the background, then OFF again after returning.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await states()).slice(-1)[0]).toBe(1);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await states()).slice(-1)[0]).toBe(0);

  // Late rejections of all superseded requests (old OFF and ON) arrive now.
  const latest = (await states()).length - 1;
  await page.evaluate((latest) => {
    for (let index = 0; index < latest; index++) (window as any).__settle(index, false);
  }, latest);
  await page.waitForTimeout(1500);
  expect((await states()).length).toBe(latest + 1);

  // The current request still owns the full retry budget: three retries, then stop.
  for (let retry = 1; retry <= 4; retry++) {
    await page.evaluate((index) => (window as any).__settle(index, false), latest + retry - 1);
    if (retry <= 3) {
      await expect.poll(async () => (await states()).length, { timeout: 3000 }).toBe(latest + retry + 1);
      expect((await states()).slice(-1)[0]).toBe(0);
    } else {
      await page.waitForTimeout(1500);
      expect((await states()).length).toBe(latest + 4);
    }
  }
});

/** An old Samsung TV: AVPlay for the first window, HTML video for the second one. */
async function oldSamsung(page: Page) {
  await fixture(page, true, true);
  await page.addInitScript(() => {
    const host = window as any;
    host.tizen.systeminfo = { getCapability: () => "5.0" };
    host.__main = { opens: [] as string[], closed: 0, audible: false, properties: [] as string[] };
    host.webapis.avplaystore = { getPlayer: () => ({
      open(url: string) { host.__main.opens.push(url); },
      close() { host.__main.closed++; }, stop() {}, play() {}, setListener() {}, setDisplayMethod() {}, setDisplayRect() {},
      setStreamingProperty(name: string) { host.__main.properties.push(name); },
      enableAudioStream() { host.__main.audible = true; }, disableAudioStream() { host.__main.audible = false; },
      prepareAsync(ready: () => void) { setTimeout(ready, 0); }, getCurrentTime: () => Date.now(),
    }) };
    host.webapis.avplay.getCurrentTime = () => Date.now();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { configurable: true, get: () => Date.now() });
    HTMLMediaElement.prototype.play = function () {
      if (host.__noSecondDecoder) return Promise.reject(Error("No decoder left"));
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function () {};
    HTMLMediaElement.prototype.load = function () {};
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  const tiles = page.locator("[data-mv-tile]");
  for (const index of [0, 1]) {
    await tiles.nth(index).click();
    await page.getByRole("button", { name: "Alle Sender" }).click();
    await page.locator("[data-mv-channel]").nth(index).click();
  }
  return { tiles, main: () => page.evaluate(() => (window as any).__main) };
}

test("Samsung before Tizen 7 plays two multiview windows with two separate players", async ({ page }, info) => {
  const { tiles, main } = await oldSamsung(page);
  await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
  await expect(tiles.first().locator("object")).toHaveCount(1);
  const second = tiles.nth(1).locator("video");
  await expect(second).toHaveCount(1);
  const muted = () => second.evaluate((video: HTMLVideoElement) => video.muted);
  // Only the selected window is heard, in both directions, and nothing reopens.
  await expect.poll(async () => [(await main()).audible, await muted()]).toEqual([false, false]);
  await tiles.first().click();
  await expect.poll(async () => [(await main()).audible, await muted()]).toEqual([true, true]);
  await tiles.nth(1).click();
  await expect.poll(async () => [(await main()).audible, await muted()]).toEqual([false, false]);
  const state = await main();
  expect(state.opens).toHaveLength(1);
  expect(state.closed).toBe(0);
  expect(state.properties).not.toContain("IN_APP_MULTIVIEW");
  const tops = await page.locator(".multiview-header button").evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  await page.screenshot({ path: info.outputPath("tizen5-two.png") });
  // One picture is a choice that stays, two pictures come back on request.
  await page.getByRole("button", { name: "Nur ein Bild" }).click();
  await expect(page.locator(".multiview object, .multiview video")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Multiview" }).click();
  await page.getByRole("button", { name: "Zwei Bilder" }).click();
  await expect(page.getByRole("button", { name: "Nur ein Bild" })).toBeVisible();
});

test("Samsung before Tizen 7 falls back to one picture when the second player fails", async ({ page }) => {
  await page.addInitScript(() => { (window as any).__noSecondDecoder = true; });
  const { tiles } = await oldSamsung(page);
  await expect(page.getByRole("alertdialog")).toContainText("Zwei Bilder gleichzeitig liefen");
  await page.keyboard.press("Enter");
  await expect(tiles.first().getByText("Zum Abspielen auswählen")).toBeVisible();
  await expect(tiles.nth(1).locator("object")).toHaveCount(1);
  await expect(tiles.nth(1).locator(".multiview-video-status")).toHaveCount(0);
});

test("Samsung before Tizen 7 stays with one picture when the windows stop each other", async ({ page }) => {
  const { tiles } = await oldSamsung(page);
  await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
  const interrupt = () => tiles.nth(1).locator("video").evaluate(video => video.dispatchEvent(new Event("error")));
  // One interruption may be the network.
  await interrupt();
  await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await interrupt();
  await expect(page.getByRole("alertdialog")).toContainText("nur eine Verbindung");
  await page.keyboard.press("Enter");
  await expect(page.locator(".multiview object, .multiview video")).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem("dado.tv.multiview-single"))).toBe("1");
});

test("Samsung before Tizen 7 can play one multiview window at a time with the Live TV player", async ({ page }, info) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("show-multiview-notice", "1");
    localStorage.setItem("dado.tv.multiview-single", "1");
  });
  await fixture(page, true, true);
  await page.addInitScript(() => {
    const host = window as any;
    host.tizen.systeminfo = { getCapability: () => "5.0" };
    host.webapis.avplaystore = { getPlayer: () => { throw Error("Tizen 5 has a single video plane"); } };
    host.webapis.avplay.getCurrentTime = () => Date.now();
    HTMLMediaElement.prototype.play = () => { throw Error("HTML video takes the decoder from AVPlay"); };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("nur einen Sender gleichzeitig");
  await page.keyboard.press("Enter");
  const tiles = page.locator("[data-mv-tile]");
  await expect(tiles).toHaveCount(2);
  const log = () => page.evaluate(() => (window as any).__avLog as any[][]);
  const opened = async () => (await log()).filter(([event]) => event === "open").map(([, url]) => url);
  for (const index of [0, 1]) {
    await tiles.nth(index).click();
    await page.getByRole("button", { name: "Alle Sender" }).click();
    await page.locator("[data-mv-channel]").nth(index).click();
    await expect(tiles.nth(index).locator("object")).toHaveCount(1);
    await expect(tiles.nth(index).locator(".multiview-video-status")).toHaveCount(0);
  }
  await expect(page.locator(".multiview object, .multiview video")).toHaveCount(1);
  await expect(tiles.first().getByText("Zum Abspielen auswählen")).toBeVisible();
  // The first window closes its stream before the second one opens.
  const order = (await log()).map(([event]) => event).filter(event => event === "open" || event === "close");
  expect(order.join(",")).toMatch(/open,close(,close)*,open$/);
  const urls = await opened();
  expect(new Set(urls).size).toBe(2);
  const lastRect = async () => (await log()).filter(([event]) => event === "rect").slice(-1)[0].slice(1);
  const matches = (index: number) => expect.poll(async () => {
    const box = (await tiles.nth(index).locator(".multiview-picture").boundingBox())!;
    const [x, y, width, height] = await lastRect();
    return Math.max(Math.abs(x - box.x), Math.abs(y - box.y), Math.abs(width - box.width), Math.abs(height - box.height));
  }).toBeLessThanOrEqual(1);
  await matches(1);
  // No ancestor may clip with round corners: old Chromium would hide the video plane.
  expect(await tiles.nth(1).locator("object").evaluate(object => {
    for (let node = object.parentElement; node && node.id !== "app"; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflow !== "visible" && parseFloat(style.borderTopLeftRadius) > 0) return node.className;
    }
    return "";
  })).toBe("");
  await page.screenshot({ path: info.outputPath("tizen5-multiview.png") });
  await tiles.first().click();
  await matches(0);
  expect((await opened()).slice(-1)[0]).toBe(urls[0]);
  await tiles.first().click();
  await expect.poll(lastRect).toEqual([0, 0, 1920, 1080]);
  const count = (await opened()).length;
  await page.keyboard.press("Escape");
  await matches(0);
  expect((await opened()).length).toBe(count);
  await page.keyboard.press("Escape");
  await expect(page.locator(".multiview")).toHaveCount(0);
  expect((await log()).filter(([event]) => event === "screensaver").slice(-1)[0][1]).toBe(1);
});

test("LG multiview keeps channel assignments with one active video", async ({ page }) => {
  await fixture(page, true, false, "permanent", false, "lg");
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = function () {
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function () {};
    HTMLMediaElement.prototype.load = function () {};
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Multiview" }).click();
  await expect(page.getByText("LG webOS spielt jeweils den ausgewählten Sender ab.")).toBeVisible();
  await page.getByRole("button", { name: "2 Fenster" }).click();
  const tiles = page.locator("[data-mv-tile]");
  for (const index of [0, 1]) {
    await tiles.nth(index).click();
    await page.getByRole("button", { name: "Alle Sender" }).click();
    await page.locator("[data-mv-channel]").nth(index).click();
  }
  await expect(tiles.nth(1).locator("video")).toHaveCount(1);
  await expect(tiles.first().getByText("Zum Abspielen auswählen")).toBeVisible();
  await tiles.first().click();
  await expect(tiles.first().locator("video")).toHaveCount(1);
  await expect(tiles.nth(1).locator("video")).toHaveCount(0);
  await expect(tiles.nth(1)).toHaveAttribute("aria-label", /Dado Kanal/);
});

test("Samsung live playback lets the TV refill its buffer and reconnects in growing steps", async ({ page }) => {
  await fixture(page, true, true);
  await page.addInitScript(() => {
    const host = window as any;
    host.__liveListeners = [];
    host.webapis.avplay.getCurrentTime = () => host.__bufferingAt ?? Date.now();
    host.webapis.avplay.setListener = (listener: { onbufferingstart?: () => void }) => {
      if (listener.onbufferingstart) host.__liveListeners.push(listener);
    };
  });
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await page.locator(".channel").first().click();
  await page.getByRole("button", { name: /Vollbild öffnen/ }).click();
  const plays = () => page.evaluate(() => (window as any).__avLog.filter(([event]: string[]) => event === "play").length);
  await expect.poll(plays).toBe(1);

  const beginBuffering = (index: number) => page.evaluate(index => {
    const host = window as any;
    host.__bufferingAt = Date.now();
    host.__liveListeners[index].onbufferingstart();
  }, index);

  await page.clock.runFor(500);
  await beginBuffering(0);
  await page.clock.runFor(500);
  await page.evaluate(() => {
    const host = window as any;
    delete host.__bufferingAt;
    host.__liveListeners[0].onbufferingcomplete();
  });
  await page.clock.runFor(12_000);
  expect(await plays()).toBe(1);

  // A gap of several seconds belongs to the TV: closing would drop its buffer.
  await beginBuffering(0);
  await page.clock.runFor(8_000);
  expect(await plays()).toBe(1);
  await page.evaluate(() => {
    const host = window as any;
    delete host.__bufferingAt;
    host.__liveListeners[0].onbufferingcomplete();
  });
  await page.clock.runFor(12_000);
  expect(await plays()).toBe(1);

  await beginBuffering(0);
  await page.clock.runFor(11_500);
  await expect.poll(plays).toBe(2);
  // Late events of the closed stream change nothing.
  await page.evaluate(() => (window as any).__liveListeners[0].onbufferingstart());
  await page.clock.runFor(2_500);
  expect(await plays()).toBe(2);
  await expect(page.locator(".fullscreen")).toHaveClass(/live-player/);

  // The provider refuses the new connection: same engine, longer and longer waits, then the message.
  await page.evaluate(() => {
    (window as any).webapis.avplay.prepareAsync = (_ok: unknown, fail: () => void) => setTimeout(fail, 10);
  });
  const opens = () => page.evaluate(() => (window as any).__avLog.filter(([event]: string[]) => event === "open").length);
  const before = await opens();
  await page.evaluate(() => (window as any).__liveListeners[1].onerror("PLAYER_ERROR_CONNECTION_FAILED"));
  await page.clock.runFor(1_900);
  await expect.poll(opens).toBe(before + 1);
  await page.clock.runFor(4_500);
  await expect.poll(opens).toBe(before + 2);
  await expect(page.locator("#video-host video")).toHaveCount(0);
  await page.clock.runFor(9_000);
  await expect.poll(opens).toBe(before + 3);
  await page.clock.runFor(1_000);
  await expect(page.locator(".fullscreen [role=alert]")).toContainText("Live-Signal unterbrochen");
  expect(await plays()).toBe(2);
});

test("Samsung live playback gives an uneven channel more buffer and then the other delivery format", async ({ page }) => {
  await fixture(page, true, true);
  await page.addInitScript(() => {
    const host = window as any;
    const saved = JSON.parse(localStorage.getItem("dado.tv.v1")!);
    saved.settings = {...saved.settings, liveFormat: "default", liveFormatVersion: 1};
    localStorage.setItem("dado.tv.v1", JSON.stringify(saved));
    host.__liveListeners = [];
    host.__buffers = [];
    host.webapis.avplay.getCurrentTime = () => Date.now();
    host.webapis.avplay.setBufferingParam = (kind: string, _unit: string, seconds: number) => {
      if (kind === "PLAYER_BUFFER_FOR_RESUME") host.__buffers.push(seconds);
    };
    host.webapis.avplay.setListener = (listener: { onbufferingstart?: () => void }) => {
      if (listener.onbufferingstart) host.__liveListeners.push(listener);
    };
  });
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "▣ Live TV", exact: true }).click();
  await page.locator(".channel").first().click();
  const opened = () => page.evaluate(() => (window as any).__avLog.filter(([event]: string[]) => event === "open").map(([, url]: string[]) => url.split(".").pop()));
  await expect.poll(opened).toEqual(["m3u8"]);
  const gap = async (index: number) => {
    await page.evaluate(index => (window as any).__liveListeners[index].onbufferingstart(), index);
    await page.clock.runFor(1_000);
    await page.evaluate(index => (window as any).__liveListeners[index].onbufferingcomplete(), index);
    await page.clock.runFor(5_000);
  };
  await page.clock.runFor(3_000);
  await gap(0);
  await gap(0);
  expect(await opened()).toEqual(["m3u8"]);
  await expect(page.locator(".preview-panel .epg-detail")).toContainText("M3U8 · Samsung AVPlay · Aussetzer: 2");
  await gap(0);
  await expect.poll(opened).toEqual(["m3u8", "ts"]);
  expect(await page.evaluate(() => (window as any).__buffers)).toEqual([8, 12]);
  await expect(page.locator(".preview-panel .epg-detail")).toContainText("TS · Samsung AVPlay · Aussetzer: 3");
  // The other format is tried once. More gaps do not bounce between both.
  await gap(1);
  await gap(1);
  await gap(1);
  expect(await opened()).toEqual(["m3u8", "ts"]);
});

for (const layout of ["modern", "classic"]) test(`play asks which episode of a series that was begun: ${layout}`, async ({page}) => {
  await fixture(page, true, true);
  await page.goto("/");
  await expect(page.locator(".shell")).toBeVisible();
  await page.evaluate((layout) => {
    const saved = JSON.parse(localStorage.getItem("dado.tv.v1")!);
    saved.settings.interfaceLayout = layout;
    saved.history.qa = [{ item: { id: "10", kind: "episode", seriesId: "2", name: "Staffel 1 · Folge 1", season: 1, episode: 1,
      category: "1", logo: "", url: "https://provider.invalid/series/demo/demo/10.mp4" }, position: 600, duration: 1800, at: 2 }];
    localStorage.setItem("dado.tv.v1", JSON.stringify(saved));
  }, layout);
  await page.reload();
  const dialog = page.getByRole("dialog", { name: "Wiedergabe fortsetzen?" });
  await page.locator('[data-focus-key="series"]').first().click();
  await page.getByRole("button", { name: "Demo Serie", exact: true }).click();
  // The question comes up when the page opens. Afterwards the focus is on "Play".
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".series-play")).toBeFocused();
  await page.getByRole("button", { name: /^▶ Abspielen/ }).click();
  await expect(dialog.getByRole("button")).toHaveText(["Folge 1 noch 20 Minuten anschauen", "Folge 2 anschauen", "Von vorne anfangen", "Abbrechen"]);
  await expect(dialog.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => (window as any).__avLog.filter((entry: any[]) => entry[0] === "open").pop()?.[1])).toContain("/11.mp4");
});

test("a held seek key moves the bar and jumps once", async ({page}) => {
  await fixture(page, true, true);
  await openFixtureMovie(page);
  await page.evaluate(() => { for (let i = 0; i < 8; i++) document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", repeat: i > 0, bubbles: true })); });
  const seeks = () => page.evaluate(() => (window as any).__avLog.filter((entry: any[]) => entry[0] === "seek").map((entry: any[]) => entry[1]));
  expect(await seeks()).toEqual([]);
  await expect(page.locator(".seek-transport span").first()).toHaveText("01:20");
  await expect.poll(seeks).toEqual([80000]);
  // Drawing the page again must not touch its root, which restyles everything.
  const changes = await page.evaluate(async () => {
    let count = 0;
    const observer = new MutationObserver((list) => { count += list.length; });
    observer.observe(document.documentElement, { attributes: true });
    for (let i = 0; i < 3; i++) document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    return count;
  });
  expect(changes).toBe(0);
});

test('late seek callbacks cannot seek or revive a decoder after leaving playback',async({page})=>{
  await fixture(page,true,true);
  await page.addInitScript(()=>{(window as any).webapis.avplay.seekTo=(_n:number,ok:()=>void)=>{(window as any).__lateSeek=ok;};});
  await openFixtureMovie(page);await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');await page.evaluate(()=> (window as any).__lateSeek?.());
  await expect(page.locator('.fullscreen')).toHaveCount(0);await expect(page.locator('#video-host')).toBeHidden();
  expect(await page.evaluate(()=> (window as any).webapis.avplay.getState())).toBe('NONE');
});

test('poster remote repeat keeps row order and catches up without scrolling backwards',async({page},info)=>{
  await bigCatalogue(page);await page.goto('/');
  await page.getByRole('button',{name:'▷ Filme',exact:true}).click();
  await expect(page.locator('.catalog-poster').first()).toBeVisible();
  await page.locator('.catalog-poster').first().focus();
  await page.waitForTimeout(300);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  const result=await page.evaluate(async()=>{
    const pane=document.querySelector<HTMLElement>('.catalog-title-list')!;
    const columns=Number(pane.querySelector<HTMLElement>('[data-focus-grid]')!.dataset.focusGrid);
    const samples:{top:number,index:number,time:number}[]=[];
    const start=performance.now();let recording=true;
    const frame=()=>{samples.push({top:pane.scrollTop,index:Number((document.activeElement as HTMLElement)?.dataset.gridIndex??-1),time:performance.now()-start});if(recording)requestAnimationFrame(frame);};
    requestAnimationFrame(frame);
    for(let i=0;i<24;i++){
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
      await new Promise(r=>setTimeout(r,80));
    }
    const released=performance.now()-start;
    await new Promise(r=>setTimeout(r,180));recording=false;
    const rect=document.activeElement!.getBoundingClientRect(),box=pane.getBoundingClientRect();
    return {columns,samples,released,visible:rect.top>=box.top && rect.bottom<=box.bottom};
  });
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  await info.attach('poster-scroll-trace',{body:JSON.stringify(result),contentType:'application/json'});
  console.log('Poster repeat trace',JSON.stringify({columns:result.columns,last:result.samples[result.samples.length-1],visible:result.visible,backsteps:result.samples.filter((s,i,a)=>i>0&&s.top<a[i-1].top-2).length}));
  expect(result.samples[result.samples.length-1]!.index).toBe(24*result.columns);
  expect(result.visible).toBe(true);
  expect(result.samples.filter((s,i,a)=>i>0&&s.top<a[i-1].top-2)).toHaveLength(0);
});

test('first mounted poster at a deep offset is not the beginning of the catalogue',async({page})=>{
  await bigCatalogue(page);await page.goto('/');
  await page.getByRole('button',{name:'▷ Filme',exact:true}).click();
  const pane=page.locator('.catalog-title-list');
  await expect(page.locator('.catalog-poster').first()).toBeVisible();
  await page.locator('.catalog-poster').first().focus();
  await expect(page.locator('.shell')).toHaveClass(/nav-collapsed/);
  await page.waitForTimeout(300);
  await pane.evaluate(e=>{e.scrollTop=12000;e.dispatchEvent(new Event('scroll'));});
  await expect.poll(()=>page.locator('.catalog-poster').first().getAttribute('data-grid-index')).not.toBe('0');
  await page.locator('.catalog-poster').first().evaluate(e=>(e as HTMLElement).focus({preventScroll:true}));
  await page.waitForTimeout(450);
  expect(await pane.evaluate(e=>e.scrollTop)).toBeGreaterThan(11000);
  await expect(page.locator('.catalog-poster:focus')).toHaveCount(1);
  const index = await page.locator('.catalog-poster:focus').getAttribute('data-grid-index');
  const scrollTop = await pane.evaluate(e => e.scrollTop);
  const columns = await pane.locator('.catalog-grid').getAttribute('data-focus-grid');
  await page.keyboard.press('Enter');
  await expect(page.locator('.catalog-details')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator(`.catalog-poster[data-grid-index="${index}"]`)).toBeFocused();
  expect(await pane.evaluate(e => e.scrollTop)).toBe(scrollTop);
  await expect(pane.locator('.catalog-grid')).toHaveAttribute('data-focus-grid', columns!);
});

test('poster navigation does not measure hundreds of unrelated category buttons per repeat',async({page})=>{
  await bigCatalogue(page);
  await page.route('https://provider.invalid/player_api.php**',async route=>{
    if(new URL(route.request().url()).searchParams.get('action')?.endsWith('_categories'))
      return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:Array.from({length:600},(_,i)=>({category_id:String(i+1),category_name:`Kategorie ${i+1}`}))});
    return route.fallback();
  });
  await page.goto('/');await page.getByRole('button',{name:'▷ Filme',exact:true}).click();
  await expect(page.locator('.catalog-poster').first()).toBeVisible();
  await page.locator('.catalog-poster').first().focus();await page.waitForTimeout(300);
  const result=await page.evaluate(async()=>{
    const original=Element.prototype.getBoundingClientRect;let reads=0;
    Element.prototype.getBoundingClientRect=function(){reads++;return original.call(this);};
    try{
      for(let i=0;i<10;i++){
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
        await new Promise(r=>setTimeout(r,80));
      }
      await new Promise(r=>setTimeout(r,180));
      return {reads,index:Number((document.activeElement as HTMLElement).dataset.gridIndex),columns:Number(document.querySelector<HTMLElement>('[data-focus-grid]')!.dataset.focusGrid)};
    }finally{Element.prototype.getBoundingClientRect=original;}
  });
  console.log('Poster layout reads with 600 categories',JSON.stringify(result));
  expect(result.index).toBe(result.columns*10);
  expect(result.reads).toBeLessThan(200);
});

for (const target of menuTargets) test(`${target === 'lg' ? 'LG webOS ' : ''}profiles have independent add, select and refresh actions`, async ({page}, testInfo) => {
  await fixture(page, true, target === 'samsung', 'permanent', false, target);
  await page.goto('/');
  await page.getByRole('button', {name:'⚙ Einstellungen',exact:true}).click();
  await openSettingsSection(page, 'profiles');
  const rows = page.locator('.settings-profile-list li');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByRole('button',{name:/Auswählen/})).toBeDisabled();
  const typography = await page.locator('.settings-profiles').evaluate(panel => {
    const named = panel.querySelector('li strong')!;
    const rowButton = panel.querySelector('li button')!;
    const add = panel.querySelector('.profile-add')!;
    const refresh = panel.querySelector('.connect-panel button')!;
    const boxes = [named.closest('li')!, add, refresh].map(node => node.getBoundingClientRect());
    return {
      sizes: [named, rowButton, add, refresh].map(node => getComputedStyle(node).fontSize),
      maxPanelWidth: panel.closest('.settings-options')!.getBoundingClientRect().width / window.innerWidth,
      edges: boxes.map(box => [box.left, box.right, box.height]),
      gaps: boxes.slice(1).map((box, index) => box.top - boxes[index].bottom),
    };
  });
  expect(new Set(typography.sizes).size).toBe(1);
  expect(parseFloat(typography.sizes[0])).toBeGreaterThanOrEqual(30);
  expect(typography.maxPanelWidth).toBeLessThanOrEqual(.50);
  for (const edge of typography.edges.slice(1)) {
    edge.forEach((value, index) => expect(Math.abs(value - typography.edges[0][index])).toBeLessThan(1));
  }
  expect(typography.gaps[0]).toBeGreaterThanOrEqual(24);
  expect(Math.abs(typography.gaps[0] - typography.gaps[1])).toBeLessThan(1);
  await page.getByRole('button',{name:'Profil hinzufügen',exact:true}).click();
  const dialog = page.getByRole('dialog',{name:'Profil hinzufügen'});
  for (const [left, right] of [['Xtream Codes', 'M3U'], ['Profil speichern', 'Abbrechen']]) {
    const first = (await dialog.getByRole('button', {name:left, exact:true}).boundingBox())!;
    const second = (await dialog.getByRole('button', {name:right, exact:true}).boundingBox())!;
    expect(Math.abs(first.y - second.y)).toBeLessThan(1);
    expect(Math.abs(first.width - second.width)).toBeLessThan(1);
    expect(Math.abs(first.height - second.height)).toBeLessThan(1);
    expect(second.x - first.x - first.width).toBeGreaterThanOrEqual(16);
  }
  await page.screenshot({path: testInfo.outputPath('profile-xtream.png'), animations:'disabled'});
  const m3u = dialog.getByRole('button', {name:'M3U', exact:true});
  await m3u.click();
  await expect(m3u).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByLabel('M3U-Adresse', {exact:true})).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('profile-m3u.png'), animations:'disabled'});
  await dialog.getByRole('button', {name:'Abbrechen', exact:true}).click();
  await expect(dialog).toHaveCount(0);
  const addProfile = page.getByRole('button', {name:'Profil hinzufügen', exact:true});
  await expect(addProfile).toBeFocused();
  await addProfile.click();
  await expect(dialog.getByRole('button', {name:'Xtream Codes', exact:true})).toHaveAttribute('aria-pressed', 'true');
  for (const [label,value] of [['Profilname','Profil 2'],['Server-Adresse','https://provider.invalid'],['Benutzername','zweites'],['Passwort','demo']]) {
    const input = dialog.getByLabel(label,{exact:true});
    await input.focus();
    await page.keyboard.press('Enter');
    await input.fill(value);
  }
  await dialog.getByRole('button',{name:'Profil speichern'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  await expect(rows.first().getByRole('button',{name:/Auswählen/})).toBeDisabled();
  await rows.last().getByRole('button',{name:'Auswählen · Profil 2'}).click();
  await page.getByRole('button', {name:'⚙ Einstellungen',exact:true}).click();
  await openSettingsSection(page, 'profiles');
  await expect(rows.last().getByRole('button',{name:'Auswählen · Profil 2'})).toBeDisabled();
  await expect(rows.first().getByRole('button',{name:/Auswählen/})).toBeEnabled();
});

test('cloud inbox persists before ack and retry never duplicates profiles',async({page})=>{
 await fixture(page,true,true);let ack=0;const calls:string[]=[];
 const cloudId='11111111-1111-4111-8111-111111111111';
 await page.route('https://dado-connect.dado-licensing.workers.dev/v1/device/**',async route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
  const action=new URL(route.request().url()).pathname.split('/').pop()!;calls.push(action);
  const state={deviceId:'D7C-test',address:'02:11:22:33:44:55',owner:action==='pairing'?null:'father@example.invalid'};
  if(action==='ack'){const exists=await page.evaluate(id=>JSON.parse(localStorage.getItem('dado.tv.v1')!).profiles.some((p:any)=>p.id==='cloud-'+id),cloudId);expect(exists).toBe(true);ack++;}
  await route.fulfill({headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},json:action==='pairing'?{...state,pairingCode:'TEST123456',pairingExpires:Date.now()/1000+600}:action==='pull'?{...state,messages:[{id:cloudId,profile:{name:'Familienzugang',kind:'Xtream',host:'https://provider.invalid',username:'demo',password:'demo'}}]}:state});
 });
 await page.goto('/');await page.getByRole('button',{name:'⚙ Einstellungen',exact:true}).click();
 await openSettingsSection(page, 'profiles');
 const panel=page.locator('.connect-panel');await expect.poll(()=>calls.filter(c=>c==='register').length).toBe(1);expect(calls).toEqual(['register']);
 await expect(page.getByText('Kopplungscode:',{exact:false})).toHaveCount(0);await expect(page.getByText('Verbunden mit:',{exact:false})).toHaveCount(0);
 await page.evaluate(()=>{const old=Storage.prototype.setItem;(window as any).__restoreStorage=()=>{Storage.prototype.setItem=old;};Storage.prototype.setItem=function(k,v){if(k==='dado.tv.v1')throw Error('fixture full storage');return old.call(this,k,v);};});
 await panel.getByRole('button',{name:'Profilliste aktualisieren',exact:true}).evaluate(e=>(e as HTMLElement).focus({preventScroll:true}));await page.keyboard.press('Enter');await expect(panel).toContainText('Speicher voll');expect(ack).toBe(0);
 await page.evaluate(()=>(window as any).__restoreStorage());
 await panel.getByRole('button',{name:'Profilliste aktualisieren',exact:true}).evaluate(e=>(e as HTMLElement).focus({preventScroll:true}));await page.keyboard.press('Enter');await expect(panel).toContainText('Profilliste aktualisiert');expect(ack).toBe(1);
 await panel.getByRole('button',{name:'Profilliste aktualisieren',exact:true}).evaluate(e=>(e as HTMLElement).focus({preventScroll:true}));await page.keyboard.press('Enter');await expect(panel).toContainText('Profilliste aktualisiert');expect(ack).toBe(2);
 await expect(page.locator('.settings-profile-list')).toContainText('Familienzugang');
 const count=await page.evaluate(()=>JSON.parse(localStorage.getItem('dado.tv.v1')!).profiles.filter((p:any)=>p.name==='Familienzugang').length);expect(count).toBe(1);
});

test('login offers only profile refresh without cloud account or pairing details',async({page})=>{
 await fixture(page,false,true);await page.goto('/');
 await expect(page.getByRole('button',{name:'Profile aktualisieren',exact:true})).toBeVisible();
 await expect(page.getByText('Kopplungscode:',{exact:false})).toHaveCount(0);
 await expect(page.getByText('Verbunden mit:',{exact:false})).toHaveCount(0);
 await expect(page.locator('a[href*="dado-connect"]')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Gerät verbinden',exact:true})).toHaveCount(0);
});

test('Connect portal registration, manual approval, pairing and M3U send work on a phone',async({page})=>{
 await page.setViewportSize({width:390,height:844});let logged=false,approved=false;const devices:any[]=[],messages:any[]=[];
 await page.route('https://connect-ui.invalid/**',async route=>{
  const path=new URL(route.request().url()).pathname;let value:any={ok:true};
  if(path==='/')return route.fulfill({contentType:'text/html',body:connectPage});
  if(path==='/portal.js')return route.fulfill({contentType:'text/javascript',body:connectScript});
  if(path==='/style.css')return route.fulfill({contentType:'text/css',body:connectCss});
  const input=route.request().method()==='POST'?route.request().postDataJSON():{};
  const user={name:'Papa',email:'father@example.invalid',status:approved?'approved':'pending'};
  if(path==='/api/session'&&!logged)return route.fulfill({status:401,json:{error:'Bitte anmelden.'}});
  if(path==='/api/auth/register')value={message:'Konto angelegt. Betreiber muss freigeben.'};
  if(path==='/api/auth/login'){logged=true;value={user};}
  if(path==='/api/session')value={user};
  if(path==='/api/profiles')value={profiles:[]};
  if(path==='/api/devices')value={devices};
  if(path==='/api/pair'){devices.push({id:'tv1',label:input.label,address:input.address,platform:'samsung'});}
  if(path==='/api/messages'&&route.request().method()==='POST'){expect(input.profile.kind).toBe('M3u');expect(input.profile.m3uUrl).toBe('https://provider.invalid/family.m3u');messages.push({id:input.id,device_id:'tv1',name:input.profile.name,kind:'M3u',state:'queued',created_at:Date.now()/1000});}
  if(path==='/api/messages'&&route.request().method()==='GET')value={messages};
  return route.fulfill({json:value});
 });
 await page.goto('https://connect-ui.invalid/');await page.getByRole('button',{name:'Konto erstellen',exact:true}).click();
 await page.locator('#register input[name=name]').fill('Papa');await page.locator('#register input[name=email]').fill('father@example.invalid');await page.locator('#register input[name=password]').fill('a long test password 123!');
 await page.getByRole('button',{name:'Konto zur Freigabe anlegen'}).click();await expect(page.locator('#message')).toContainText('Konto angelegt');
 await page.locator('#login input[name=email]').fill('father@example.invalid');await page.locator('#login input[name=password]').fill('a long test password 123!');await page.locator('#login button').click();
 await expect(page.locator('#pending')).toBeVisible();approved=true;await page.getByRole('button',{name:'Freigabe aktualisieren'}).click();await expect(page.locator('#dashboard')).toBeVisible();
 await page.locator('#pair input[name=address]').fill('02:11:22:33:44:55');await page.locator('#pair input[name=label]').fill('Wohnzimmer');await page.locator('#pair button').click();
 await expect(page.locator('#deviceSelect')).toContainText('Wohnzimmer');await page.locator('#send input[name=providerLabel]').fill('Familienliste');await page.locator('#kind').selectOption('M3u');await page.locator('#send input[name=playlistUrl]').fill('https://provider.invalid/family.m3u');await page.locator('#sendButton').click();
 await expect(page.locator('#history')).toContainText('Familienliste');expect(messages).toHaveLength(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:test.info().outputPath('dado-connect-phone.png'),fullPage:true});
});

for(const width of [390,1280])test('Connect saved provider profiles, password visibility and named device picker at '+width,async({page})=>{
 await page.setViewportSize({width,height:950});
 let logged=false,saved:any=null;const sends:any[]=[];
 const devices=[{id:'tv-papa',label:'Wohnzimmer Papa',address:'02:11:22:33:44:55',platform:'samsung'},{id:'tv-bruder',label:'Fernseher Bruder',address:'02:AA:BB:CC:DD:EE',platform:'android-tv'}];
 await page.route('https://connect-vault.invalid/**',async route=>{
  const path=new URL(route.request().url()).pathname,input=route.request().method()==='POST'?route.request().postDataJSON():{};
  if(path==='/')return route.fulfill({contentType:'text/html',body:connectPage});
  if(path==='/portal.js')return route.fulfill({contentType:'text/javascript',body:connectScript});
  if(path==='/style.css')return route.fulfill({contentType:'text/css',body:connectCss});
  if(path==='/api/auth/login'){expect(input.email).toBe('portal@example.invalid');logged=true;return route.fulfill({json:{ok:true}});}
  if(path==='/api/auth/logout'){logged=false;return route.fulfill({json:{ok:true}});}
  if(path==='/api/session')return route.fulfill(logged?{json:{user:{id:'owner',name:'Papa',email:'portal@example.invalid',status:'approved'}}}:{status:401,json:{error:'Bitte anmelden.'}});
  if(path==='/api/devices')return route.fulfill({json:{devices}});
  if(path==='/api/profiles')return route.fulfill({json:{profiles:saved?[{id:saved.id,name:saved.profile.name,kind:saved.profile.kind}]:[]}});
  if(path==='/api/profiles/save'){expect(input.profile.username).toBe('anbieter-user');expect(input.profile.password).toBe('ANBIETER-SECRET');saved={id:'11111111-1111-4111-8111-111111111111',profile:input.profile};return route.fulfill({json:{ok:true,id:saved.id}});}
  if(path==='/api/profiles/load')return route.fulfill({json:saved});
  if(path==='/api/messages'&&route.request().method()==='POST'){sends.push(input);return route.fulfill({json:{ok:true}});}
  if(path==='/api/messages')return route.fulfill({json:{messages:[]}});
  return route.fulfill({status:404,json:{error:'Unknown fixture endpoint'}});
 });
 await page.goto('https://connect-vault.invalid/');
 await page.locator('#login input[name=email]').fill('portal@example.invalid');
 await page.locator('#login input[name=password]').fill('WEBSEITEN-SECRET1!');
 await page.locator('#login button').click();await expect(page.locator('#dashboard')).toBeVisible();
 const providerUser=page.locator('[name=providerUser]'),secret=page.locator('#providerSecret');
 await expect(providerUser).toHaveValue('');await expect(secret).toHaveValue('');
 await expect(page.locator('#login input[name=password]')).toBeDisabled();
 await expect(secret).toHaveAttribute('autocomplete','section-provider new-password');
 await page.locator('[name=providerLabel]').fill('Familienanbieter');await page.locator('[name=providerHost]').fill('https://provider.invalid');
 await providerUser.click();await providerUser.fill('anbieter-user');await secret.click();await secret.fill('ANBIETER-SECRET');
 await page.getByRole('button',{name:'Anbieter-Passwort anzeigen',exact:true}).click();await expect(secret).toHaveAttribute('type','text');
 await page.getByRole('button',{name:'Anbieter-Passwort verbergen',exact:true}).click();await expect(secret).toHaveAttribute('type','password');
 await page.locator('#saveProfile').click();await expect(page.locator('#message')).toContainText('verschlüsselt');
 await page.reload();await expect(page.locator('#savedProfile option')).toHaveCount(2);
 await expect(secret).toHaveValue('');await page.locator('#savedProfile').selectOption(saved.id);await expect(providerUser).toHaveValue('anbieter-user');
 await expect(page.locator('.pairing #deviceTrigger')).toHaveCount(1);await expect(page.locator('.pairing #newDevice')).not.toHaveAttribute('open','');
 await page.getByRole('combobox',{name:/Gespeicherte Geräte/}).click();
 await page.getByRole('option',{name:/Fernseher Bruder/}).click();
 await expect(page.locator('#deviceCaption strong')).toHaveText('Fernseher Bruder');await expect(page.locator('#deviceCaption small')).toHaveText('02:AA:BB:CC:DD:EE');
 for(let i=0;i<2;i++){await page.locator('#sendButton').click();await expect(page.locator('#message')).toContainText('Gesendet');}
 expect(sends).toHaveLength(2);expect(sends[0].deviceId).toBe('tv-bruder');expect(sends[0].profileId).toBe(saved.id);expect(sends[0].profile).toBeUndefined();expect(sends[0].id).not.toBe(sends[1].id);
 expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('ANBIETER-SECRET');
 await page.reload();await expect(page.locator('#deviceCaption strong')).toHaveText('Fernseher Bruder');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:test.info().outputPath('connect-lavender-'+width+'.png'),fullPage:true});
});

test("DadoPay shows the registered-device QR only until the TV is paid", async ({page}) => {
  await fixture(page, true, true, "missing");
  const now = Math.floor(Date.now()/1000);
  const subject = await fingerprint("samsung", "tv-ui-fixture");
  const key = JSON.parse(readFileSync(process.env.DADO_LICENSE_TEST_KEYS!, "utf8"));
  const shared = { v: 1 as const, product: "dado-player", platform: "samsung" as const,
    subject, license_id: "ui-checkout", started_at: now, issued_at: now };
  const trial = await signLicense({ ...shared, kind: "trial", expires_at: now + 604800 }, key, "ui-test");
  const paid = await signLicense({ ...shared, kind: "permanent", expires_at: null }, key, "ui-test");
  let registered = 0;
  let trialRequests = 0;
  let approved = false;
  await page.route("https://checkout-fixture.invalid/api/config", route => route.fulfill({json:{checkoutReady:true}}));
  await page.route("https://license-fixture.invalid/v1/device/register", async route => {
    expect(route.request().postDataJSON().subject).toBe(subject);
    registered++;
    await route.fulfill({ json: { registered: true } });
  });
  await page.route("https://license-fixture.invalid/v1/trial/start", route => {
    trialRequests++;
    return route.fulfill({json:{license:trial}});
  });
  await page.route("https://license-fixture.invalid/v1/license/activation", route => approved
    ? route.fulfill({json:{license:paid}})
    : route.fulfill({status:404,json:{code:"NOT_APPROVED"}}));
  await page.goto("/");
  const gate = page.locator("[data-license-gate]");
  const footer = page.getByRole("button", {name:/Noch 7 Tage Testzeit.*Auf dadopay.pages.dev freischalten/});
  await expect(footer).toHaveCount(0);
  await expect(gate.getByRole("img", {name:/QR-Code zur Freischaltung/})).toBeVisible();
  expect(registered).toBe(1);
  expect(trialRequests).toBe(0);
  await gate.getByRole("button", {name:"7 Tage kostenlos testen"}).click();
  await expect(footer).toBeVisible();
  await footer.focus();
  await page.screenshot({path:test.info().outputPath("checkout-trial-home.png"),animations:"disabled"});
  await footer.click();
  await expect(footer).toHaveCount(0);
  const activationUrl = `https://checkout-fixture.invalid/#device=${deviceCode(subject)}&mac=AA%3ABB%3ACC%3ADD%3AEE%3A10`;
  const qr = qrcode(0, "M");
  qr.addData(activationUrl);
  qr.make();
  await expect(page.getByRole("img", {name:/QR-Code zur Freischaltung/})).toHaveAttribute("src", qr.createDataURL(5, 20));
  const phone = await page.context().newPage();
  const pageFile = (name: string) => new URL(`../../../../licensing/checkout/public/${name}`, import.meta.url);
  await phone.route("https://checkout-fixture.invalid/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType: "text/html", body: readFileSync(pageFile("index.html"), "utf8") });
    if (path === "/checkout.js") return route.fulfill({ contentType: "text/javascript", body: readFileSync(pageFile("checkout.js"), "utf8") });
    if (path === "/api/config") return route.fulfill({ json: { checkoutReady: true } });
    if (path === "/api/device") {
      expect(route.request().postDataJSON()).toEqual({ identifier: deviceCode(subject) });
      return route.fulfill({ json: { platform: "Samsung TV", maskedCode: "D7-…-0000-0001", selection: "fixture" } });
    }
    return route.fulfill({ status: 404 });
  });
  await phone.goto(activationUrl);
  await expect(phone.locator("#identifier")).toHaveValue("AA:BB:CC:DD:EE:10");
  await expect(phone.getByRole("button", {name: "Weiter zur Zahlung"})).toBeEnabled();
  await expect(phone.getByText("Das ist mein Gerät")).toBeHidden();
  await phone.close();
  approved = true;
  await page.getByRole("button", {name:"Freischaltung abrufen",exact:true}).click();
  await expect(footer).toHaveCount(0);
  await expect(page.getByRole("img", {name:/QR-Code zur Freischaltung/})).toHaveCount(0);
});

test("terms gate blocks start until scrolled, switches language, persists acceptance and opens from settings", async ({page}) => {
  const screenshotDir = resolve(process.cwd(), "../../Releases/Tests/terms");
  mkdirSync(screenshotDir, {recursive: true});

  await fixture(page, false);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("dado-terms-test-seeded")) return;
    sessionStorage.setItem("dado-terms-test-seeded", "1");
    const s = JSON.parse(localStorage.getItem("dado.tv.v1") || "null");
    if (s) {
      s.settings = {...s.settings, termsAccepted: 0, language: "de"};
      localStorage.setItem("dado.tv.v1", JSON.stringify(s));
    }
  });
  await page.setViewportSize({width: 1920, height: 1080});
  await page.goto("/");

  const gate = page.locator("[data-terms-gate]");
  await expect(gate).toBeVisible();
  await expect(page.locator(".shell")).toHaveCount(0);

  const accept = gate.locator("[data-terms-accept]");
  const hint = gate.locator("[data-terms-scroll-hint]");
  await expect(accept).toBeDisabled();
  await expect(hint).toBeVisible();

  // Back / Decline opens exit confirmation instead of bypassing the gate.
  await gate.locator("[data-terms-decline]").click();
  const exitDialog = page.getByRole("dialog", {name: /Dado Player beenden/});
  await expect(exitDialog).toBeVisible();
  await exitDialog.getByRole("button", {name: "Abbrechen"}).click();
  await expect(exitDialog).toHaveCount(0);
  await expect(gate).toBeVisible();

  // Switch to Turkish and capture screenshot of the Terms gate.
  await gate.locator('[data-terms-lang="tr"]').click();
  await expect(gate.getByRole("heading", {name: termsData.tr.title})).toBeVisible();
  await expect(accept).toHaveText(termsData.tr.accept);
  await expect(accept).toBeDisabled();
  await page.screenshot({path: resolve(screenshotDir, "terms-gate-tr.png"), animations: "disabled"});

  // Language persists across reload before accepting.
  await page.reload();
  await expect(gate.getByRole("heading", {name: termsData.tr.title})).toBeVisible();
  await expect(accept).toBeDisabled();

  // Scroll to bottom to enable Accept.
  await gate.locator(".terms-body").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    el.dispatchEvent(new Event("scroll"));
  });
  await expect(hint).toHaveCount(0);
  await expect(accept).toBeEnabled();
  await accept.click();
  await expect(gate).toHaveCount(0);

  // Acceptance stays stored across reload.
  await page.reload();
  await expect(page.locator("[data-terms-gate]")).toHaveCount(0);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("dado.tv.v1")!).settings);
  expect(stored.termsAccepted).toBe(termsData.version);
  expect(stored.language).toBe("tr");
});

test("settings render in French with read-only terms entry", async ({page}) => {
  const screenshotDir = resolve(process.cwd(), "../../Releases/Tests/terms");
  mkdirSync(screenshotDir, {recursive: true});

  await fixture(page, true);
  await page.addInitScript(() => {
    const s = JSON.parse(localStorage.getItem("dado.tv.v1") || "null");
    if (s) {
      s.settings = {...s.settings, language: "fr", termsAccepted: 1};
      localStorage.setItem("dado.tv.v1", JSON.stringify(s));
    }
  });
  await page.setViewportSize({width: 1920, height: 1080});
  await page.goto("/");

  await page.locator('[data-focus-key="settings"]').click();
  const termsTile = page.locator('[data-focus-key="terms"]');
  await expect(termsTile).toBeVisible();
  await expect(termsTile).toContainText(termsData.fr.menu);
  await page.screenshot({path: resolve(screenshotDir, "settings-fr.png"), animations: "disabled"});

  await termsTile.click();
  const readOnlyGate = page.locator("[data-terms-gate][data-readonly]");
  await expect(readOnlyGate).toBeVisible();
  await expect(readOnlyGate.getByRole("heading", {name: termsData.fr.title})).toBeVisible();
  await readOnlyGate.getByRole("button", {name: "Fermer"}).click();
  await expect(readOnlyGate).toHaveCount(0);
  await expect(termsTile).toBeVisible();
});

test("PersonalGrid holds ArrowDown/ArrowUp with 300 favorites, restores deep focus and updates live EPG", async ({page}) => {
  await fixture(page, true);
  let epgTitle = "Erste Sendung";
  await page.route("https://provider.invalid/player_api.php*", async (route) => {
    const action = new URL(route.request().url()).searchParams.get("action");
    if (action === "get_short_epg") {
      const now = Math.floor(Date.now() / 1000);
      return route.fulfill({
        headers: {"Access-Control-Allow-Origin": "*"},
        json: {epg_listings: [{title: epgTitle, description: "", start_timestamp: now - 60, stop_timestamp: now + 3600}]},
      });
    }
    return route.fallback();
  });
  await page.addInitScript(() => {
    const s = JSON.parse(localStorage.getItem("dado.tv.v1") || "null");
    if (!s) return;
    const pid = s.profiles[0].id;
    s.favorites = s.favorites || {};
    s.favorites[pid] = [
      {id: "1", kind: "live", name: "Sender 1", category: "1", logo: "", url: "https://provider.invalid/live/1"},
      ...Array.from({length: 300}, (_, i) => ({
        id: String(1000 + i),
        kind: "vod",
        name: `Fav Film ${String(i + 1).padStart(3, "0")}`,
        category: "1",
        logo: "",
        url: `https://provider.invalid/movie/${1000 + i}.mp4`,
      })),
    ];
    localStorage.setItem("dado.tv.v1", JSON.stringify(s));
  });
  await page.setViewportSize({width: 1920, height: 1080});
  await page.goto("/");
  await page.locator('[data-focus-key="favorites"]').click();
  // Live card shows updated programme text from get_short_epg.
  await expect(page.locator(".media-grid .media-card").first()).toContainText("Erste Sendung");
  // Switch to VOD tab (300 favorites).
  await page.locator('.kind-tabs button[role="tab"]').nth(2).click();
  await expect(page.locator(".media-grid .media-card").first()).toBeVisible();
  const mounted = await page.locator(".media-grid .media-card").count();
  expect(mounted).toBeGreaterThan(20);
  expect(mounted).toBeLessThan(120);
  // Hold ArrowDown then ArrowUp: focus stays inside .media-grid.
  await page.locator(".media-grid .media-card").first().focus();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("ArrowDown");
    const inside = await page.evaluate(() => !!document.activeElement?.closest(".media-grid"));
    expect(inside).toBe(true);
  }
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("ArrowUp");
    const inside = await page.evaluate(() => !!document.activeElement?.closest(".media-grid"));
    expect(inside).toBe(true);
  }
  // Open a deep title and press Back -> focus returns to that title.
  // The focused title stays mounted, any other row may still scroll away.
  const deepKey = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.focusKey);
  expect(deepKey).toMatch(/^vod:/);
  await page.locator(`.media-grid [data-focus-key="${deepKey}"]`).click();
  await expect(page.locator(".catalog-details")).toBeVisible();
  await page.locator(".catalog-details .menu-back").click();
  await expect(page.locator(".catalog-details")).toHaveCount(0);
  await expect(page.locator(`[data-focus-key="${deepKey}"]`)).toBeFocused();
});

test("sign out preserves one-click sign-in and remove requires confirmation for inactive, active and last profile", async ({page}) => {
  await fixture(page, true);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded-profile-test")) return;
    sessionStorage.setItem("seeded-profile-test", "1");
    const s = JSON.parse(localStorage.getItem("dado.tv.v1") || "null");
    if (!s) return;
    s.profiles.push({
      id: "second-profile",
      name: "Zweites Profil",
      kind: "Xtream",
      host: "https://provider.invalid",
      username: "user2",
      password: "pw2",
      m3uUrl: "",
      epgUrl: "",
    });
    localStorage.setItem("dado.tv.v1", JSON.stringify(s));
  });
  await page.setViewportSize({width: 1920, height: 1080});
  await page.goto("/");
  await page.locator('[data-focus-key="settings"]').click();
  await page.locator('[data-focus-key="profiles"]').click();
  // Sign out button shows saved-credentials hint.
  await expect(page.locator(".profile-sign-out-block")).toContainText("Deine Zugangsdaten bleiben gespeichert.");
  await page.locator(".profile-sign-out").click();
  // Welcome screen shows profiles at top with initial focus on last used profile.
  const firstId = await page.evaluate(() => JSON.parse(localStorage.getItem("dado.tv.v1")!).activeProfile);
  expect(firstId).toBeTruthy();
  await expect(page.locator(`.welcome .profile-list [data-profile-select="${firstId}"]`)).toBeFocused();
  // Reload stays signed out with focus still on the last used profile.
  await page.reload();
  await expect(page.locator(`.welcome .profile-list [data-profile-select="${firstId}"]`)).toBeFocused();
  // Delete on welcome screen requires confirmation, initial focus on Abbrechen, Escape cancels.
  await page.locator('.welcome .profile-list [aria-label="Zweites Profil entfernen"]').click();
  const dialog = page.locator('.modal[role="dialog"]');
  await expect(dialog).toContainText("Profil Zweites Profil entfernen?");
  await expect(dialog).toContainText("Du musst sie danach neu eingeben.");
  await expect(dialog.getByRole("button", {name: "Abbrechen"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".welcome .profile-list > div")).toHaveCount(2);
  // One click on last used profile signs straight back in without re-entering credentials.
  await page.locator(`.welcome .profile-list [data-profile-select="${firstId}"]`).click();
  await expect(page.locator(".shell")).toBeVisible();
  // Open Settings > Profiles and remove inactive profile.
  await page.locator('[data-focus-key="settings"]').click();
  await page.locator('[data-focus-key="profiles"]').click();
  await page.locator('.settings-profile-list [aria-label="Zweites Profil entfernen"]').click();
  await expect(dialog.getByRole("button", {name: "Abbrechen"})).toBeFocused();
  await dialog.getByRole("button", {name: "Entfernen"}).click();
  await expect(page.locator(".settings-profile-list li")).toHaveCount(1);
  // Remove active (and last) profile -> signs out and shows empty login form.
  await page.locator(".settings-profile-list .profile-remove").click();
  await dialog.getByRole("button", {name: "Entfernen"}).click();
  await expect(page.locator(".profile-sign-in")).toBeVisible();
  const rawAfter = await page.evaluate(() => localStorage.getItem("dado.tv.v1") || "");
  const storedAfter = JSON.parse(rawAfter);
  expect(storedAfter.profiles).toHaveLength(0);
  expect(rawAfter).not.toContain("pw2");
  await page.reload();
  await expect(page.locator(".profile-sign-in")).toBeVisible();
});

test("empty VOD catalogue shows honest provider message and reload button", async ({page}) => {
  await fixture(page, true);
  await page.route("https://provider.invalid/player_api.php*", async (route) => {
    const action = new URL(route.request().url()).searchParams.get("action");
    if (action === "get_vod_streams" || action === "get_vod_categories") {
      return route.fulfill({headers: {"Access-Control-Allow-Origin": "*"}, json: []});
    }
    return route.fallback();
  });
  await page.setViewportSize({width: 1920, height: 1080});
  await page.goto("/");
  await page.locator('[data-focus-key="vod"]').click();
  await expect(page.locator(".catalog-title-list .empty-view")).toContainText("Dein Anbieter hat keine Filme geliefert.");
  await expect(page.locator(".catalog-title-list .empty-view").getByRole("button", {name: "Erneut laden"})).toBeVisible();
});

/** The "Kino" style with a big library: 6000 films, 300 series, 12 categories. */
async function kino(page: Page, native = true) {
  await fixture(page, true, native);
  const added = Math.floor(Date.now() / 1000);
  const films = Array.from({length: 6000}, (_, i) => ({stream_id: 1000 + i, name: `DE - Kinofilm ${i + 1} (${2000 + i % 27})`, category_id: String(i % 12 + 1),
    stream_icon: "https://logos.invalid/tall.svg", container_extension: "mp4", added: String(added - i * 60), rating: String(5 + i % 5)}));
  const shows = Array.from({length: 300}, (_, i) => ({series_id: 9000 + i, name: i === 7 ? "Köln bei Nacht" : `Reihe ${i + 1}`, category_id: String(i % 12 + 1),
    cover: "https://logos.invalid/tall.svg", last_modified: String(added - i * 60)}));
  const titleRequests: string[] = [];
  await page.route("https://provider.invalid/player_api.php*", async (route) => {
    const url = new URL(route.request().url()), action = url.searchParams.get("action");
    const json = (data: unknown) => route.fulfill({headers: {"Access-Control-Allow-Origin": "*"}, json: data});
    if (action === "get_vod_streams") return json(films);
    if (action === "get_series") return json(shows);
    if (action === "get_vod_info" || action === "get_series_info") titleRequests.push(url.searchParams.get("vod_id") || url.searchParams.get("series_id")!);
    if (action === "get_vod_info") return json({info: {plot: `Handlung ${url.searchParams.get("vod_id")}`, genre: "Drama", releasedate: "2024-01-01", duration_secs: 6000, rating: "7.5"}});
    return route.fallback();
  });
  await page.addInitScript((id) => {
    const saved = JSON.parse(localStorage.getItem("dado.tv.v1")!);
    if (sessionStorage.getItem("kino")) return;
    sessionStorage.setItem("kino", "1");
    saved.settings.interfaceLayout = "cinema";
    saved.settings.theme = "light";
    saved.favorites[id] = [{id: "3", kind: "live", name: "Dado Kanal 0003", category: "3", logo: "", url: "https://provider.invalid/live/3.m3u8"}];
    saved.history[id] = [{item: {id: "12", kind: "episode", name: "Staffel 2 · Folge 1", season: 2, episode: 1, seriesId: "9002", category: "3", logo: "", url: "https://provider.invalid/series/12.mp4"}, position: 65, duration: 180, at: 2}];
    localStorage.setItem("dado.tv.v1", JSON.stringify(saved));
  }, profile.id);
  await page.goto("/");
  await expect(page.locator(".shell.cinema-page")).toBeVisible();
  return titleRequests;
}
const kinoFocus = (page: Page) => page.evaluate(() => {
  const active = document.activeElement as HTMLElement;
  return {row: active.closest<HTMLElement>(".cinema-row")?.dataset.row || (active.closest(".cinema-nav") ? "nav" : active.closest(".cinema-actions") ? "actions" : active.className || active.tagName),
    column: Number(active.dataset.column ?? -1), key: active.dataset.focusKey || ""};
});

test("Kino: arrows and Back walk between the stage, the rows and the navigation", async ({page}) => {
  await kino(page);
  // Always dark, whatever the other layouts use.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", {name: "▶ Abspielen"})).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => kinoFocus(page)).toMatchObject({row: "continue", column: 0});
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => kinoFocus(page)).toMatchObject({row: "channels", key: "live:3"});
  await expect(page.locator(".cinema-copy h1")).toHaveText("Dado Kanal 0003");
  await expect(page.locator(".cinema-facts")).toContainText("Sport am Abend");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("button", {name: "▶ Abspielen"})).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => kinoFocus(page)).toMatchObject({row: "nav", key: "home"});
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.locator('.cinema-nav [data-focus-key="vod"]')).toHaveAttribute("aria-current", "page");
  await expect.poll(async () => (await kinoFocus(page)).row).toBe("actions");
  // Back: content → navigation → home → exit question.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect.poll(() => kinoFocus(page)).toMatchObject({row: "nav", key: "vod"});
  await page.keyboard.press("Escape");
  await expect.poll(() => kinoFocus(page)).toMatchObject({row: "nav", key: "home"});
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal")).toBeVisible();
});

test("Kino: held arrows keep the focus and only nearby cards with 6000 films", async ({page}) => {
  test.setTimeout(60000);
  const requests = await kino(page);
  await page.locator('.cinema-nav [data-focus-key="vod"]').click();
  await expect(page.locator(".cinema-copy h1")).not.toHaveText("");
  await page.keyboard.press("ArrowDown");
  const before = requests.length;
  for (const [key, count] of [["ArrowDown", 12], ["ArrowRight", 45], ["ArrowUp", 5], ["ArrowLeft", 3], ["ArrowDown", 3]] as const)
    for (let i = 0; i < count; i++) {
      await page.keyboard.press(key);
      const state = await page.evaluate(() => {
        const active = document.activeElement!, rows = document.querySelector(".cinema-rows")!;
        return {card: active.matches(".cinema-row.focused .cinema-card"), cards: document.querySelectorAll(".cinema-card").length, scrolled: rows.scrollTop + rows.scrollLeft};
      });
      expect(state.card).toBe(true);
      expect(state.cards).toBeLessThan(60);
      expect(state.scrolled).toBe(0);
    }
  // Fast browsing asks the provider only for titles the focus rests on.
  expect(requests.length - before).toBeLessThan(12);
  await page.waitForTimeout(400);
  const frame = await page.locator(".cinema-frame").boundingBox(), card = await page.locator(".cinema-card:focus").boundingBox();
  expect(Math.abs(frame!.x - card!.x)).toBeLessThan(2);
  expect(card!.y + card!.height).toBeLessThanOrEqual(1080);
});

test("Kino: posters do not cover the numbers of the top ten", async ({page}) => {
  await kino(page);
  await page.locator('.cinema-nav [data-focus-key="vod"]').click();
  await expect.poll(async () => (await kinoFocus(page)).row).toBe("actions");
  const row = page.locator('.cinema-row[data-row="top-vod"]');
  await row.locator(".cinema-card").first().focus();
  const seen = new Set<string>();
  for (let step = 0; step < 10; step++) {
    await expect.poll(() => kinoFocus(page)).toMatchObject({row: "top-vod", column: step});
    const cards = await row.evaluate((node) => Array.from(node.querySelectorAll<HTMLElement>(".cinema-card.cinema-top")).map((card) => {
      const digits = Array.from(card.querySelectorAll(".cinema-rank span")).map((digit) => digit.getBoundingClientRect());
      const poster = card.querySelector(".cinema-picture")!.getBoundingClientRect();
      return {rank: card.querySelector(".cinema-rank")!.textContent!, left: digits[0].left, right: digits[digits.length - 1].right, poster: poster.left, end: poster.right};
    }).sort((a, b) => a.poster - b.poster));
    cards.forEach((card, index) => {
      seen.add(card.rank);
      expect(card.right, `number ${card.rank}`).toBeLessThanOrEqual(card.poster);
      if (index) expect(card.left, `number ${card.rank}`).toBeGreaterThanOrEqual(cards[index - 1].end);
    });
    if (step < 9) await page.keyboard.press("ArrowRight");
  }
  expect(seen.size).toBe(10);
});

test("Kino: a title opens, related titles stack up and Back returns to the same card", async ({page}) => {
  await kino(page);
  await page.locator('.cinema-nav [data-focus-key="vod"]').click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  const opened = await kinoFocus(page);
  expect(opened.column).toBe(4);
  await page.keyboard.press("Enter");
  const title = page.locator(".cinema-title");
  await expect(title.getByRole("button", {name: "▶ Abspielen"})).toBeFocused();
  await expect(title.locator(".cinema-text")).toContainText("Handlung");
  await expect(title.locator(".cinema-facts")).toContainText("100 Min.");
  const first = await title.locator("h1").innerText();
  expect(first).toMatch(/^Kinofilm \d+$/);
  await title.getByRole("button", {name: "+ Meine Liste"}).click();
  await expect(title.getByRole("button", {name: "✓ Meine Liste"})).toBeVisible();
  await title.getByRole("button", {name: "▶ Abspielen"}).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(title.locator("h1")).not.toHaveText(first);
  await expect(title.locator(".cinema-stage")).toHaveClass(/on-stage/);
  await expect(title.getByRole("button", {name: "▶ Abspielen"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(title.locator("h1")).toHaveText(first);
  await page.keyboard.press("Escape");
  await expect(title).toHaveCount(0);
  await expect.poll(() => kinoFocus(page)).toEqual(opened);
  await page.locator('.cinema-nav [data-focus-key="favorites"]').click();
  await expect(page.locator('.cinema-row[data-row="vod"] .cinema-card')).toHaveCount(1);
});

test("Kino: a late series error cannot open the abandoned title over movies", async ({page}) => {
  await kino(page);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const info = (url: URL) => url.searchParams.get("action") === "get_series_info";
  await page.route(info, async route => {
    await pending;
    await route.fulfill({status:503, headers:{"Access-Control-Allow-Origin":"*"}, body:""});
  });
  // The start page may already know this series. Begin again with its answer held back.
  await page.reload();
  await expect(page.locator(".shell.cinema-page")).toBeVisible();
  const response = page.waitForResponse(r => info(new URL(r.url())));
  await page.locator('.cinema-nav [data-focus-key="series"]').click();
  await page.locator('.cinema-stage button[data-focus-key^="feature:series"]').click();
  await page.locator('.cinema-nav [data-focus-key="vod"]').click();
  release();
  await response;
  await page.waitForTimeout(300);
  await expect(page.locator(".cinema-title")).toHaveCount(0);
  await expect(page.locator('.cinema-stage button[data-focus-key^="feature:vod"]')).toBeVisible();
});

test("Kino: a series opens at the due episode, plays it and comes back", async ({page}) => {
  await kino(page);
  await page.locator('.cinema-nav [data-focus-key="series"]').click();
  await page.locator('.cinema-row[data-row="new-series"] .cinema-card[data-column="2"]').click();
  const title = page.locator(".cinema-title");
  const play = title.getByRole("button", {name: /Abspielen/});
  await expect(play).toContainText("Staffel 2 · Folge 1");
  await expect(title.locator(".cinema-facts")).toContainText("2 Staffeln");
  await play.click();
  await expect(page.getByRole("dialog", {name: "Wiedergabe fortsetzen?"}).getByRole("button").first()).toHaveText(/^Folge 1 /);
  await page.keyboard.press("Escape");
  await expect(play).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => kinoFocus(page)).toMatchObject({row: "seasons", column: 1});
  // Resting on a season shows its episodes without a press.
  await page.keyboard.press("ArrowLeft");
  await expect(title.locator('.cinema-row[data-row="episodes-1"] .cinema-card')).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(title.locator("h1")).toHaveText("Staffel 1 · Folge 2");
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => (window as any).__avLog.filter((entry: any[]) => entry[0] === "open").map((entry: any[]) => entry[1]).pop())).toContain("/11.mp4");
  await expect(page.locator(".vod-player")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".vod-player")).toHaveCount(0);
  await expect(title).toBeVisible();
  await expect.poll(() => kinoFocus(page)).toMatchObject({row: "episodes-1", column: 1});
  await page.keyboard.press("Escape");
  await expect.poll(() => kinoFocus(page)).toMatchObject({row: "new-series", column: 2});
});

test("Kino: search types with the key grid and shows results beside it", async ({page}) => {
  await kino(page);
  await page.locator('.cinema-nav [data-focus-key="search"]').click();
  await expect(page.locator(".cinema-keys button").first()).toBeFocused();
  await expect(page.locator('.cinema-row[data-row="top-vod"]')).toBeVisible();
  for (const key of "koln") await page.locator(".cinema-keys").getByRole("button", {name: key, exact: true}).click();
  await expect(page.locator('.cinema-row[data-row="found-series"] .cinema-card')).toHaveCount(1);
  await expect(page.locator(".cinema-row")).toHaveCount(1);
  // "n" stands in the second column: right to the edge, then into the results.
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await kinoFocus(page)).row).toBe("found-series");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".cinema-keys").getByRole("button", {name: "r", exact: true})).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.locator(".cinema-title h1")).toHaveText("Köln bei Nacht");
  await page.keyboard.press("Escape");
  await expect(page.locator(".cinema-pad input")).toHaveValue("koln");
  await expect.poll(async () => (await kinoFocus(page)).row).toBe("found-series");
  await page.getByRole("button", {name: "Leeren"}).click();
  for (const key of "xyxy") await page.keyboard.press(key);
  await expect(page.getByRole("heading", {name: "Keine passenden Titel"})).toBeVisible();
});

test("Kino: live TV, all categories and the settings stay reachable", async ({page}) => {
  await kino(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".fullscreen")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__avLog.some((entry: any[]) => entry[0] === "open" && /\/3\.(m3u8|ts)$/.test(entry[1])))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".fullscreen")).toHaveCount(0);
  await expect.poll(async () => (await kinoFocus(page)).key).toBe("live:3");
  await page.locator('.cinema-nav [data-focus-key="live"]').click();
  await expect(page.locator(".live-shell .channel").first()).toBeVisible();
  await page.locator(".channel").nth(2).focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => (await kinoFocus(page)).key).toBe("live:2");
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => (await kinoFocus(page)).key).toBe("live:1");
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => kinoFocus(page)).toMatchObject({row: "nav", key: "live"});
  await page.locator('.cinema-nav [data-focus-key="vod"]').click();
  await page.getByRole("button", {name: "Alle Kategorien"}).click();
  await expect(page.locator(".catalog-poster").first()).toBeVisible();
  const poster = page.locator(".catalog-poster").nth(3), key = await poster.getAttribute("data-focus-key");
  await poster.click();
  await expect(page.locator(".cinema-title")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".cinema-title")).toHaveCount(0);
  await expect(page.locator(`.catalog-poster[data-focus-key="${key}"]`)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".cinema-stage")).toBeVisible();
  await page.locator('.cinema-nav [data-focus-key="settings"]').click();
  await page.getByRole("button", {name: "Allgemein"}).click();
  // Changing the style changes nothing else. The chosen colour scheme stays visible.
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem("dado.tv.v1")!).settings);
  const before = await settings();
  await expect(page.getByRole("combobox", {name: "Farbschema"})).toContainText("Hell");
  await expect(page.getByText("„Kino“ ist immer dunkel.")).toBeVisible();
  await page.screenshot({path: test.info().outputPath("kino-general.png"), animations: "disabled"});
  for (const [name, value, theme] of [["Modern", "modern", "light"], ["Klassisch", "classic", "light"], ["Kino", "cinema", "dark"]]) {
    await page.getByRole("combobox", {name: "Oberfläche"}).click();
    await page.getByRole("option", {name}).click();
    await expect(page.locator("html")).toHaveAttribute("data-layout", value);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.getByRole("combobox", {name: "Farbschema"})).toContainText("Hell");
    expect(await settings()).toEqual({...before, interfaceLayout: value});
  }
  await expect(page.locator(".settings, main").getByText("Kino", {exact: true}).first()).toBeVisible();
});

// Text or icon next to the middle of its button. Chromium before 83 (Samsung 2019 to 2021)
// ignores grid on buttons, so such a rule looks fine here and wrong on those TVs.
const buttonFaults = () => [...document.querySelectorAll<HTMLElement>('button')].flatMap(button => {
  const box = button.getBoundingClientRect(), style = getComputedStyle(button);
  if (!box.width || !box.height || style.visibility === 'hidden') return [];
  const name = `${button.className || button.dataset.focusKey || ''} "${(button.getAttribute('aria-label') || button.textContent || '').trim().slice(0, 30)}"`;
  const faults = /grid/.test(style.display) ? [`${name}: grid`] : [];
  const icon = button.children.length === 1 && !button.textContent?.trim() ? button.querySelector('svg')?.getBoundingClientRect() : null;
  const centred = icon || (style.textAlign === 'center' && !button.children.length && button.textContent?.trim()
    ? (() => { const range = document.createRange(); range.selectNodeContents(button); return range.getBoundingClientRect(); })() : null);
  if (centred && centred.width && centred.width <= box.width) {
    const x = centred.left + centred.width / 2 - box.left - box.width / 2, y = centred.top + centred.height / 2 - box.top - box.height / 2;
    if (Math.abs(x) > 1.5 || Math.abs(y) > 2.5) faults.push(`${name}: ${x.toFixed(1)} / ${y.toFixed(1)}`);
  }
  return faults;
});

for (const layout of ['classic', 'modern', 'cinema']) test(`${layout}: the refresh button says what it does and buttons are centred`, async ({page}) => {
  await fixture(page, true, layout === 'classic', 'permanent', true);
  await page.goto('/');
  await page.locator('.shell').first().waitFor();
  for (const [language, label] of [['de', 'Liste aktualisieren'], ['en', 'Refresh library'], ['tr', 'Listeyi yenile'], ['fr', 'Actualiser la liste'], ['it', 'Aggiorna elenco']]) {
    await page.evaluate(([layout, language]) => {
      const saved = JSON.parse(localStorage.getItem('dado.tv.v1')!);
      Object.assign(saved.settings, { interfaceLayout: layout, language });
      localStorage.setItem('dado.tv.v1', JSON.stringify(saved));
    }, [layout, language]);
    await page.reload();
    await page.locator('.shell').first().waitFor();
    const header = page.locator(layout === 'cinema' ? '.cinema-nav' : '.classic-header');
    const button = header.locator('.refresh-library');
    await expect(button.locator('.refresh-label')).toHaveText(label);
    await expect(button.locator('.refresh-label')).toBeVisible();
    // The trial badge needs room in the same row.
    await header.evaluate((el, language) => {
      const badge = document.createElement('small');
      badge.className = 'trial-badge';
      badge.textContent = ({"de": "Noch 7 Tage Testzeit", "en": "7 days trial left", "tr": "7 gün deneme süresi kaldı", "fr": "7 jours d'essai restants", "it": "7 giorni di prova rimasti"} as Record<string, string>)[language];
      if (!el.classList.contains('modern-header')) (el.querySelector('.cinema-tools') || el).insertBefore(badge, el.querySelector('.cinema-tools > *, .header-search'));
    }, language);
    const layoutFaults = await header.evaluate(el => {
      const parts = [...el.querySelectorAll<HTMLElement>('button, time, strong, .cinema-brand, .trial-badge, .header-date, .header-search-field')]
        .map(node => node.getBoundingClientRect()).filter(box => box.width).sort((a, b) => a.left - b.left);
      const refresh = el.querySelector('.refresh-library')!, box = refresh.getBoundingClientRect();
      const icon = refresh.querySelector('.refresh-icon')!.getBoundingClientRect(), text = refresh.querySelector('.refresh-label')!.getBoundingClientRect();
      return [parts.slice(1).some((part, i) => part.left < parts[i].right - 1) && 'overlap', parts[parts.length - 1].right > el.getBoundingClientRect().right + 1 && 'too wide',
        [...el.querySelectorAll<HTMLElement>('.cinema-brand')].some(brand => brand.scrollWidth > brand.clientWidth + 1) && 'brand cut',
        Math.abs((icon.left + text.right) / 2 - (box.left + box.right) / 2) > 1.5 && 'content off centre'].filter(Boolean);
    });
    expect(layoutFaults, `${layout} ${language}`).toEqual([]);
    expect(await page.evaluate(buttonFaults), `${layout} ${language}`).toEqual([]);
  }
});

test('buttons are centred on every page of every style', async ({page}) => {
  test.setTimeout(90000);
  await fixture(page, true, true, 'permanent', true);
  await page.goto('/');
  await page.locator('.shell').first().waitFor();
  for (const layout of ['classic', 'modern', 'cinema']) {
    await page.evaluate(layout => {
      const saved = JSON.parse(localStorage.getItem('dado.tv.v1')!);
      saved.settings.interfaceLayout = layout;
      localStorage.setItem('dado.tv.v1', JSON.stringify(saved));
    }, layout);
    await page.reload();
    await page.locator('.shell').first().waitFor();
    for (const view of ['live', 'vod', 'series', 'favorites', 'settings']) {
      await page.locator(`.shell [data-focus-key="${view}"]:visible`).first().click();
      await page.locator(`.shell[data-focus-scope="${view}"]`).waitFor();
      await page.waitForTimeout(250);
      expect(await page.evaluate(buttonFaults), `${layout} ${view}`).toEqual([]);
      if (view === 'settings') {
        const tiles = page.locator('.settings-sections button');
        for (let i = 0; i < await tiles.count(); i++) {
          await tiles.nth(i).click();
          await page.waitForTimeout(120);
          expect(await page.evaluate(buttonFaults), `${layout} settings ${i}`).toEqual([]);
          await page.keyboard.press('Escape');
        }
      }
      if (layout === 'classic') await page.locator('.classic-back').click();
    }
  }
});

const wideArt = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#274a63"/><stop offset="1" stop-color="#8a4b2c"/></linearGradient></defs><path fill="url(#g)" d="M0 0h1280v720H0z"/><circle cx="930" cy="250" r="110" fill="#e9b48a"/><path d="M730 720c0-230 400-230 400 0z" fill="#1d2733"/></svg>`;
const person = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><path fill="#6d83a8" d="M0 0h200v300H0z"/><circle cx="100" cy="110" r="52" fill="#efc19b"/><path d="M10 300c0-170 180-170 180 0z" fill="#222c3d"/></svg>`;
const online = {trailer: "", backdrop: "https://art.invalid/imdb-wide.svg", rating: 7.9, cast: [{name: "Ada Online", role: "Cellistin", photo: "https://art.invalid/online.svg"}, {name: "Jane Roe", role: "", photo: ""}]};
const trailerFile = "https://imdb-video.media-imdb.com/vi1/film-1080p.mp4?Expires=1";
async function films(page: Page, count: number, layout: "modern" | "classic" | "cinema", info: object) {
  await fixture(page, true, true);
  await page.route("https://art.invalid/**", route => route.fulfill({contentType: "image/svg+xml",
    body: route.request().url().includes("wide") ? wideArt : person}));
  await page.route("https://dado-connect.dado-licensing.workers.dev/title.json*", route => route.fulfill({headers: {"Access-Control-Allow-Origin": "*"},
    json: {...online, trailer: new URL(route.request().url()).searchParams.get("t") === "42" ? trailerFile : ""}}));
  await page.route("https://provider.invalid/player_api.php*", async route => {
    const url = new URL(route.request().url()), action = url.searchParams.get("action");
    const json = (data: unknown) => route.fulfill({headers: {"Access-Control-Allow-Origin": "*"}, json: data});
    if (action === "get_vod_streams") return json(Array.from({length: count}, (_, i) => ({stream_id: 1000 + i, category_id: "1", container_extension: "mp4",
      name: i % 5 === 1 ? `DE - Ein ziemlich langer Filmtitel mit Untertitel Nummer ${i + 1} (2026)` : `DE - Behemoth! Stücke eines Lebens ${i + 1} (2026)`, stream_icon: `https://art.invalid/${i}.svg`})));
    if (action === "get_series") return json(Array.from({length: count}, (_, i) => ({series_id: 5000 + i, category_id: "1", name: `Reihe ${i + 1}`, cover: `https://art.invalid/s${i}.svg`})));
    if (action === "get_vod_info") return json({info});
    return route.fallback();
  });
  await page.addInitScript(layout => {
    const saved = JSON.parse(localStorage.getItem("dado.tv.v1")!);
    saved.settings.interfaceLayout = layout;
    localStorage.setItem("dado.tv.v1", JSON.stringify(saved));
  }, layout);
  await page.goto("/");
}
const filmInfo = {
  plot: "Der begnadete Cellist Alex Serian kehrt nach 20 Jahren auf Tournee in seine Heimatstadt Los Angeles zurück. Die Musik, die stets der beständige, alles verzehrende Strom seines Lebens war, trägt Alex nun in ein Abenteuer, das ihn für immer verändern wird. ".repeat(3),
  genre: "Musik, Drama", releasedate: "2026-03-01", duration_secs: 7440, rating: "7.2", youtube_trailer: "abcdefghijk", tmdb_id: 42, backdrop_path: ["https://art.invalid/wide.svg"],
  actors: Array.from({length: 12}, (_, i) => ({name: `Vorname Nachname ${i + 1}`, character: `Rolle ${i + 1}`, profile_path: i % 4 === 3 ? "" : `https://art.invalid/p${i}.svg`})),
};
for (const layout of ["modern", "classic"] as const) for (const kind of ["vod", "series"] as const) {
  test(`${layout} ${kind} shows four columns, two full rows and a quarter of the third`, async ({page}) => {
    await films(page, 400, layout, filmInfo);
    await page.locator(`[data-focus-key="${kind}"]`).first().click();
    const cards = page.locator(".catalog-poster"), list = page.locator(".catalog-title-list");
    for (const viewport of [{width: 1920, height: 1080}, {width: 1280, height: 720}]) {
      await page.setViewportSize(viewport);
      await expect(page.locator(".catalog-grid")).toHaveAttribute("data-focus-grid", "4");
      const visible = () => list.evaluate(el => {
        const box = el.getBoundingClientRect();
        return [...el.querySelectorAll(".catalog-poster")].map(card => card.getBoundingClientRect())
          .map(card => (Math.min(card.bottom, box.bottom) - Math.max(card.top, box.top)) / card.height).filter(part => part > 0.02)
          .map(part => Math.round(part * 100));
      });
      await expect.poll(async () => (await visible()).slice(0, 8)).toEqual(Array(8).fill(100));
      const peek = (await visible()).slice(8);
      expect(peek).toHaveLength(4);
      for (const part of peek) { expect(part).toBeGreaterThanOrEqual(20); expect(part).toBeLessThanOrEqual(30); }
    }
    await page.setViewportSize({width: 1920, height: 1080});
    await page.screenshot({path: test.info().outputPath(`raster-${layout}-${kind}.png`), animations: "disabled"});
    await cards.nth(1).focus();
    for (const index of [5, 9, 13]) {
      await page.keyboard.press("ArrowDown");
      await expect(page.locator(`.catalog-poster[data-grid-index="${index}"]`)).toBeFocused();
      await expect(page.locator(`.catalog-poster[data-grid-index="${index}"]`)).toBeInViewport({ratio: 1});
    }
    // The chosen row is the second full one, the next still peeks out below.
    await expect.poll(() => list.evaluate(el => {
      const box = el.getBoundingClientRect(), part = (index: number) => {
        const card = el.querySelector(`[data-grid-index="${index}"]`)!.getBoundingClientRect();
        return Math.round((Math.min(card.bottom, box.bottom) - Math.max(card.top, box.top)) / card.height * 100);
      };
      return [part(9), part(13), part(17) >= 20 && part(17) <= 30];
    })).toEqual([100, 100, true]);
  });
}
test("short film lists keep the card size and need no filler", async ({page}) => {
  await films(page, 1, "modern", {});
  await page.locator('.navigation [data-focus-key="vod"]').click();
  await expect(page.locator(".catalog-poster")).toHaveCount(1);
  const card = (await page.locator(".catalog-poster").boundingBox())!, list = (await page.locator(".catalog-title-list").boundingBox())!;
  expect(card.width).toBeLessThan(list.width / 4);
  expect(card.height).toBeLessThan(list.height / 2);
});
for (const layout of ["modern", "classic", "cinema"] as const) {
  test(`${layout} film page shows the scene, facts, trailer and cast and returns to the film`, async ({page}) => {
    await films(page, 60, layout, filmInfo);
    await page.locator('[data-focus-key="vod"]').first().click();
    if (layout === "cinema") {
      await page.locator('.cinema-row .cinema-card.cinema-poster').first().click();
      const title = page.locator(".cinema-title");
      await expect(title.locator(".cinema-cast").first()).toContainText("Vorname Nachname 1");
      await expect(title.getByRole("button", {name: "Trailer ansehen"})).toBeVisible();
      await page.screenshot({path: test.info().outputPath("film-cinema.png"), animations: "disabled"});
      await page.keyboard.press("ArrowDown");
      await expect.poll(() => kinoFocus(page)).toMatchObject({row: "cast", column: 0});
      await page.keyboard.press("Enter");
      await expect(title.locator("h1")).toContainText("Behemoth");
      await expect(page.locator(".fullscreen")).toHaveCount(0);
      await page.keyboard.press("ArrowUp");
      await expect.poll(() => kinoFocus(page)).toMatchObject({row: "actions"});
      return;
    }
    for (let i = 0; i < 9; i += 4) await page.locator(`.catalog-poster[data-grid-index="${i}"]`).focus();
    const card = page.locator('.catalog-poster[data-grid-index="8"]');
    await expect(card).toBeInViewport({ratio: 1});
    await card.press("Enter");
    const film = page.locator(".film-detail");
    await expect(film.locator(".movie-art")).toBeVisible();
    await expect(film.locator(".film-poster")).toHaveCount(0);
    await expect(film.locator(".film-facts")).toContainText("2026");
    await expect(film.locator(".film-facts")).toContainText("124 Min.");
    await expect(film.locator(".film-facts")).toContainText("Musik, Drama");
    const play = film.getByRole("button", {name: "▶ Abspielen"}), trailer = film.getByRole("button", {name: "Trailer ansehen"});
    await expect(play).toBeFocused();
    for (const viewport of [{width: 1280, height: 720}, {width: 1920, height: 1080}]) {
      await page.setViewportSize(viewport);
      for (const element of [film.locator("h2"), film.locator(".title-copy p"), play, trailer, film.locator(".film-card").first()])
        await expect(element).toBeInViewport({ratio: 0.99});
    }
    await expect.poll(() => film.locator(".movie-art").evaluate((image: HTMLImageElement) => image.complete)).toBe(true);
    await page.waitForTimeout(300);
    await page.screenshot({path: test.info().outputPath(`film-${layout}.png`), animations: "disabled"});
    await page.keyboard.press("ArrowRight");
    await expect(trailer).toBeFocused();
    await page.keyboard.press("Enter");
    const player = page.locator(".vod-player");
    await expect(player.locator(".player-top")).toContainText("TRAILER");
    await expect(player.getByRole("button", {name: "Favorit"})).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as any).__avLog.filter((entry: any[]) => entry[0] === "open").pop()?.[1])).toBe(trailerFile);
    await expect.poll(() => page.evaluate(() => (window as any).webapis.avplay.getState())).toBe("PLAYING");
    await page.keyboard.press("Escape");
    await expect(player).toHaveCount(0);
    await expect(trailer).toBeFocused();
    await expect(film).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(film.getByRole("button", {name: "Mehr lesen"})).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(film.getByRole("button", {name: "Favorit"})).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator(".film-card:focus")).toHaveCount(1);
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
    await expect(film.locator(".film-card").last()).toBeFocused();
    await expect(film.locator(".film-card").last()).toBeInViewport({ratio: 1});
    await page.keyboard.press("ArrowUp");
    await expect(film.locator(".movie-actions button:focus")).toHaveCount(1);
    expect(await page.evaluate(() => /abcdefghijk|media-imdb|trailer:/.test(localStorage.getItem("dado.tv.v1")!))).toBe(false);
    await page.keyboard.press("Escape");
    await expect(card).toBeFocused();
    await expect(card).toBeInViewport({ratio: 1});
  });
}
test("a film without details keeps its poster and offers no empty sections", async ({page}) => {
  await films(page, 9, "modern", {backdrop_path: ["https://broken.invalid/wide.jpg"], cast: "Ada Beispiel, Bo Muster"});
  await page.route("https://dado-connect.dado-licensing.workers.dev/title.json*", route => route.fulfill({headers: {"Access-Control-Allow-Origin": "*"}, json: {trailer: "", backdrop: "", rating: 0, cast: []}}));
  await page.route("https://broken.invalid/**", route => route.abort());
  await page.locator('.navigation [data-focus-key="vod"]').click();
  await page.locator(".catalog-poster").first().click();
  const film = page.locator(".film-detail");
  await expect(film.locator(".film-poster")).toBeVisible();
  await expect(film.locator(".movie-art")).toHaveCount(0);
  await expect(film.locator(".film-card")).toHaveCount(2);
  await expect(film.locator(".film-initials").first()).toHaveText("AB");
  await expect(film.getByRole("button", {name: "Trailer ansehen"})).toHaveCount(0);
  await expect(film.getByRole("button", {name: "Mehr lesen"})).toHaveCount(0);
  await expect(film.locator(".film-facts")).not.toContainText("Min.");
  await page.screenshot({path: test.info().outputPath("film-ohne-daten.png"), animations: "disabled"});
});
for (const layout of ["modern", "cinema"] as const) test(`${layout}: the trailer closes at its end and returns to the film`, async ({page}) => {
  await films(page, 20, layout, filmInfo);
  const asked = page.waitForRequest(/title\.json\?k=vod/);
  await page.locator('[data-focus-key="vod"]').first().click();
  await page.locator(layout === "cinema" ? ".cinema-card" : ".catalog-poster").first().click();
  // With a number, neither the video named by the provider nor the title is passed on.
  expect(new URL((await asked).url()).search).toBe("?k=vod&t=42");
  const trailer = page.getByRole("button", {name: "Trailer ansehen"});
  await trailer.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => (window as any).webapis.avplay.getState())).toBe("PLAYING");
  await expect(page.locator(".vod-player")).toBeVisible();
  await page.evaluate(() => (window as any).__avListener.onstreamcompleted());
  await expect(page.locator(".vod-player")).toHaveCount(0);
  await expect(trailer).toBeFocused();
  expect(await page.evaluate(() => /media-imdb|trailer:/.test(localStorage.getItem("dado.tv.v1")!))).toBe(false);
});
test("pictures and roles come from IMDb where the provider has none, its texts stay", async ({page}) => {
  await films(page, 9, "modern", {...filmInfo, actors: undefined, cast: "Ada Online, Jane Roe", backdrop_path: [], rating: ""});
  await page.locator('.navigation [data-focus-key="vod"]').click();
  await page.locator(".catalog-poster").first().click();
  const film = page.locator(".film-detail"), card = film.locator(".film-card", {hasText: "Ada Online"});
  await expect(card.locator("img")).toHaveAttribute("src", /online/);
  await expect(card).toContainText("Cellistin");
  await expect(film.locator(".movie-art")).toHaveAttribute("src", /imdb-wide/);
  await expect(film.locator(".title-copy p")).toContainText("Cellist Alex Serian");
});
for (const layout of ["modern", "classic", "cinema"] as const) test(`${layout}: a series is found without a number and shows scene, trailer, cast and episode pictures`, async ({page}) => {
  await films(page, 20, layout, {});
  const asked: string[] = [], seasons: string[] = [], allow = {"Access-Control-Allow-Origin": "*"};
  await page.route("https://dado-connect.dado-licensing.workers.dev/title.json*", route => { asked.push(decodeURIComponent(new URL(route.request().url()).search));
    return route.fulfill({headers: allow, json: {...online, imdb: "tt1234567", year: 2021, trailer: trailerFile}}); });
  await page.route("https://dado-connect.dado-licensing.workers.dev/episodes.json*", route => { seasons.push(new URL(route.request().url()).search);
    return route.fulfill({headers: allow, json: {pictures: {1: "https://art.invalid/imdb-wide-1.svg", 2: "https://gone.invalid/2.jpg", 4: "https://art.invalid/imdb-wide-4.svg"}}}); });
  await page.route("https://gone.invalid/**", route => route.abort());
  const episode = (season: number, number: number, movie_image = "") => ({id: season * 100 + number, season, episode_num: number, container_extension: "mp4", info: {movie_image}});
  await page.route("https://provider.invalid/player_api.php?*get_series_info*", route => route.fulfill({headers: allow, json: {
    info: {name: "Reihe 1", plot: filmInfo.plot, genre: "Drama", releaseDate: "2021-05-02", cast: "Ada Online, Jane Roe", cover: "https://art.invalid/s0.svg", backdrop_path: ["https://art.invalid/provider-4k-wide.svg"]},
    episodes: {1: [episode(1, 1, "https://art.invalid/stamp-wide.svg"), episode(1, 2, "https://art.invalid/own-wide-2.svg"), episode(1, 3, "https://art.invalid/own-wide-3.svg"), episode(1, 4)], 2: [episode(2, 1)]}}}));
  await page.locator('[data-focus-key="series"]').first().click();
  await page.locator(layout === "cinema" ? '.cinema-row .cinema-card.cinema-poster' : ".catalog-poster").first().click();
  if (layout === "cinema") {
    const title = page.locator(".cinema-title");
    await expect(title.getByRole("button", {name: "Trailer ansehen"})).toBeVisible();
    await expect(title.locator(".cinema-art")).toHaveAttribute("src", /imdb-wide/);
    await expect(title.locator(".cinema-wide img").first()).toHaveAttribute("src", /imdb-wide-1/);
    await page.screenshot({path: test.info().outputPath("serie-cinema.png"), animations: "disabled"});
    return;
  }
  const series = page.locator(".series-detail");
  await expect(series.locator(".movie-art")).toHaveAttribute("src", /imdb-wide/);
  await expect(series.locator(".film-poster")).toHaveCount(0);
  for (const fact of ["2021", "7.9", "Drama"]) await expect(series.locator(".film-facts")).toContainText(fact);
  expect(asked[0]).toBe("?k=series&q=Reihe 1&y=2021&c=Ada Online&c=Jane Roe");
  const art = series.locator(".episode-art img");
  await expect(art.nth(0)).toHaveAttribute("src", /imdb-wide-1/);
  await expect(art.nth(1)).toHaveAttribute("src", /own-wide-2/);
  await expect(art.nth(2)).toHaveAttribute("src", /own-wide-3/);
  await expect(art.nth(3)).toHaveAttribute("src", /imdb-wide-4/);
  const play = series.getByRole("button", {name: "▶ Abspielen"}), trailer = series.getByRole("button", {name: "Trailer ansehen"});
  await expect(play).toBeFocused();
  for (const viewport of [{width: 1280, height: 720}, {width: 1920, height: 1080}]) {
    await page.setViewportSize(viewport);
    for (const element of [series.locator("h2"), series.locator(".title-copy p"), play, trailer, series.locator(".film-card").first(), series.locator(".season-buttons button").first(), series.locator(".episode-list button").first()])
      await expect(element).toBeInViewport({ratio: 0.99});
    const box = async (selector: string) => (await series.locator(selector).first().boundingBox())!;
    const order = [await box(".title-copy"), await box(".series-actions"), await box(".film-cast"), await box(".season-buttons"), await box(".episode-list")];
    for (let i = 1; i < order.length; i++) expect(order[i].y).toBeGreaterThanOrEqual(order[i - 1].y + order[i - 1].height - 1);
    // The cast stands midway between the buttons and the word above the seasons (capitals, not their line).
    const button = await box(".series-play"), card = await box(".film-card"), heading = await series.locator(".series-episodes > h3").evaluate(h3 => {
      const box = h3.getBoundingClientRect(), size = parseFloat(getComputedStyle(h3).fontSize);
      return box.top + (box.height - size * .7) / 2;
    });
    const above = card.y - button.y - button.height, below = heading - card.y - card.height;
    expect(Math.abs(above - below)).toBeLessThan(4);
  }
  await page.waitForTimeout(300);
  await page.screenshot({path: test.info().outputPath(`serie-${layout}.png`), animations: "disabled"});
  // Without a text, everything above the seasons stays where it is and only the title comes down.
  const places = () => series.evaluate(root => [".series-play", ".film-card", ".season-buttons"].map(name => Math.round(root.querySelector(name)!.getBoundingClientRect().top)));
  const before = await places(), title = (await series.locator("h2").boundingBox())!.y;
  await series.locator(".title-copy p").evaluate(p => { (p as HTMLElement).style.display = "none"; });
  expect(await places()).toEqual(before);
  expect((await series.locator("h2").boundingBox())!.y).toBeGreaterThan(title + 60);
  await page.screenshot({path: test.info().outputPath(`serie-${layout}-ohne-text.png`), animations: "disabled"});
  await series.locator(".title-copy p").evaluate(p => { (p as HTMLElement).style.display = ""; });
  await page.keyboard.press("ArrowRight");
  await expect(trailer).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(series.getByRole("button", {name: "Zufällige Folge"})).toBeFocused();
  await play.focus();
  await page.keyboard.press("ArrowDown");
  await expect(series.locator(".film-card:focus")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(series.locator(".season-buttons button:focus")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(series.locator(".episode-list button:focus")).toHaveCount(1);
  await series.locator(".season-buttons button").nth(1).click();
  await expect(art.first()).toHaveAttribute("src", /imdb-wide-1/);
  expect(seasons).toEqual(["?i=tt1234567&s=1", "?i=tt1234567&s=2"]);
});
test("a series without any scene shows its poster beside the text", async ({page}) => {
  await films(page, 5, "modern", {});
  await page.route("https://dado-connect.dado-licensing.workers.dev/title.json*", route => route.fulfill({status: 503, body: ""}));
  await page.route("https://provider.invalid/player_api.php?*get_series_info*", route => route.fulfill({headers: {"Access-Control-Allow-Origin": "*"},
    json: {info: {plot: "Kurz."}, episodes: {1: [{id: 1, season: 1, episode_num: 1, container_extension: "mp4"}]}}}));
  await page.locator('.navigation [data-focus-key="series"]').click();
  await page.locator(".catalog-poster").first().click();
  const series = page.locator(".series-detail");
  await expect(series.locator(".film-poster")).toBeVisible();
  await expect(series.locator(".movie-art")).toHaveCount(0);
  await expect(series.getByRole("button", {name: "Trailer ansehen"})).toHaveCount(0);
  await page.screenshot({path: test.info().outputPath("serie-ohne-daten.png"), animations: "disabled"});
});
test("without an official trailer there is no button", async ({page}) => {
  await films(page, 9, "modern", {...filmInfo, tmdb_id: 7});
  const asked = page.waitForResponse(/title\.json/);
  await page.locator('.navigation [data-focus-key="vod"]').click();
  await page.locator(".catalog-poster").first().click();
  await asked;
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", {name: "▶ Abspielen"})).toBeVisible();
  await expect(page.getByRole("button", {name: "Trailer ansehen"})).toHaveCount(0);
});

for (const layout of ["modern", "cinema"] as const) test(`${layout}: cast names get free photos with their credit`, async ({page}) => {
  await films(page, 20, layout, {...filmInfo, tmdb_id: "", actors: undefined, cast: "Jane Roe, Max Muster"});
  await page.route("https://dado-connect.dado-licensing.workers.dev/title.json*", route => route.fulfill({headers: {"Access-Control-Allow-Origin": "*"}, json: {trailer: "", backdrop: "", rating: 0, cast: []}}));
  const asked: string[] = [];
  await page.route("https://dado-connect.dado-licensing.workers.dev/people.json*", route => { asked.push(new URL(route.request().url()).search);
    return route.fulfill({headers: {"Access-Control-Allow-Origin": "*"}, json: {people: {"Jane Roe": {photo: "https://art.invalid/jane.svg", credit: "A. Fotograf, CC BY 4.0"}}}}); });
  await page.locator('[data-focus-key="vod"]').first().click();
  await page.locator(layout === "cinema" ? ".cinema-card" : ".catalog-poster").first().click();
  const card = page.locator(layout === "cinema" ? ".cinema-cast" : ".film-card", {hasText: "Jane Roe"});
  await expect(card).toContainText("Foto: A. Fotograf, CC BY 4.0");
  await expect(card.locator("img")).toHaveAttribute("src", /jane/);
  await expect(page.locator(layout === "cinema" ? ".cinema-cast" : ".film-card", {hasText: "Max Muster"}).locator("img")).toHaveCount(0);
  expect(asked).toEqual(["?n=Jane%20Roe&n=Max%20Muster"]);
});

/** Sports channels with a small guide of their own. Everything in it is made up. */
async function sport(page: Page, layout: "modern" | "classic" | "cinema", count = 6, wait = 86400) {
  await fixture(page, true, true);
  const asked: string[] = [], foreign: string[] = [];
  page.on("request", request => { if (!/127\.0\.0\.1|\.invalid|dado-|data:|blob:/.test(request.url())) foreign.push(request.url()); });
  await page.route("https://dado-connect.dado-licensing.workers.dev/sport.json", route => route.fulfill({headers: {"Access-Control-Allow-Origin": "*"}, json: {rights: {"Premier League": {DE: ["dado sport 5", "dado sport 60"]}}, parts: {test: [
    {sport: "football", start: Math.floor(Date.now() / 1000) + wait, home: "Brighton & Hove Albion", away: "Crystal Palace", competition: "Premier League"}]}}}));
  const now = Math.floor(Date.now() / 1000), list = (rows: [string, number, number, string?][]) => ({epg_listings: rows.map(([title, from, minutes, text]) => ({
    title: Buffer.from(title).toString("base64"), description: Buffer.from(text || "").toString("base64"),
    start_timestamp: String(now + from * 60), stop_timestamp: String(now + (from + minutes) * 60)}))});
  const at = new Date((now + 200 * 60) * 1000), two = (value: number) => String(value).padStart(2, "0");
  const kickoff = `${two(at.getDate())}.${two(at.getMonth() + 1)}.${at.getFullYear()} ${two(at.getHours())}:${two(at.getMinutes())}`;
  const guide: Record<string, object> = {
    1: list([["Fußball: Premier League, Manchester United - FC Arsenal", -20, 130], ["Basketball: NBA, Lakers vs. Celtics", 300, 150]]),
    3: list([["Man United vs. Arsenal FC (Premier League)", -30, 140], ["Frauenfußball: Manchester United Frauen - Chelsea Frauen", 60, 120]]),
    4: list([["Premier League Highlights: Manchester United - FC Arsenal", -10, 60], ["UFC 310: Pantoja vs. Asakura", 400, 240]]),
    5: list([["Fußball: Manchester United - FC Arsenal (Wdh.)", -5, 110]]),
    6: list([["Fußball: Galatasaray - Fenerbahçe", 90, 120]]),
  };
  await page.route("https://provider.invalid/player_api.php*", async route => {
    const url = new URL(route.request().url()), action = url.searchParams.get("action");
    const json = (data: unknown) => route.fulfill({headers: {"Access-Control-Allow-Origin": "*"}, json: data});
    if (action === "get_live_categories") return json([{category_id: "1", category_name: "Sport"}, {category_id: "2", category_name: "Nachrichten"}]);
    if (action === "get_live_streams") return json([
      ...Array.from({length: count}, (_, i) => ({stream_id: i + 1, name: `Dado Sport ${i + 1}${i === 1 ? " FHD" : ""}`, category_id: "1", epg_channel_id: i < 2 ? "dado.sport.1" : `dado.sport.${i + 1}`})),
      {stream_id: 9002, name: `DE: LALIGA - REAL MADRID - GETAFE (${kickoff})`, category_id: "2", epg_channel_id: ""},
      {stream_id: 9001, name: "Manchester United Nachrichten", category_id: "2", epg_channel_id: "news"}]);
    if (action === "get_simple_data_table") { const id = url.searchParams.get("stream_id")!; asked.push(id); return json(guide[id] || {epg_listings: []}); }
    return route.fallback();
  });
  await page.addInitScript(layout => {
    const saved = JSON.parse(localStorage.getItem("dado.tv.v1")!);
    saved.settings.interfaceLayout = layout;
    localStorage.setItem("dado.tv.v1", JSON.stringify(saved));
  }, layout);
  await page.goto("/");
  await page.locator('[data-focus-key="sport"]').first().click();
  await expect(page.locator(".sport-card").first()).toBeVisible();
  return {asked, foreign};
}
for (const layout of ["modern", "classic", "cinema"] as const) test(`${layout}: one match on several own channels opens in the player and comes back`, async ({page}) => {
  const {asked, foreign} = await sport(page, layout);
  // The first section holds what is played now. Around midnight a match may miss under today.
  const card = page.locator(".sport-section").first().locator(".sport-card", {hasText: "Arsenal"});
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("3 Sender");
  await expect(card).toContainText("Läuft · Beginn");
  const soon = page.locator('.sport-section[aria-label="Demnächst"] .sport-card');
  await expect(soon.locator(".sport-timer").first()).toHaveText(/^Noch (1 Std\. \d+ Min\.|\d+ Min\. \d+ Sek\.)$/);
  await expect(page.locator(".sport-timer")).toHaveCount(await soon.count());
  // A channel named after its match counts without a guide.
  await expect(page.locator(".sport-card", {hasText: "Getafe"})).toContainText("LALIGA");
  await expect(page.locator(".sport-section").nth(1).locator(".sport-card")).toHaveCount(2);
  // A match only the public plan knows is shown as such and opens without a channel.
  const planned = page.locator(".sport-card", {hasText: "Crystal Palace"});
  await expect(planned).toContainText("Vielleicht: Dado Sport 5");
  await planned.click();
  await expect(page.locator(".sport-detail")).toContainText("bei keinem Sender");
  await expect(page.locator(".sport-likely button")).toHaveText(["Dado Sport 5"]);
  await expect(page.locator(".sport-detail button:focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(planned).toBeFocused();
  await page.mouse.move(0, 0);
  await page.screenshot({path: test.info().outputPath(`sport-${layout}.png`), animations: "disabled"});
  // Channels that share a guide entry are asked once. General channels show matches too and come last.
  await expect.poll(() => [...asked].sort()).toEqual(["1", "3", "4", "5", "6", "9001"]);
  expect(asked[asked.length - 1]).toBe("9001");
  // By remote from the tabs to the match.
  await page.locator('[data-focus-key="sport-tab:football"]').focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".sport-card:focus")).toHaveCount(1);
  await card.focus();
  await page.keyboard.press("Enter");
  const channels = page.locator(".sport-channels:not(.sport-later) button");
  await expect(channels).toHaveCount(3);
  await expect(page.locator(".sport-later button")).toHaveCount(1);
  await expect(page.locator(".sport-later")).toContainText("Wiederholung");
  await expect(channels.first()).toBeFocused();
  await page.screenshot({path: test.info().outputPath(`sport-spiel-${layout}.png`), animations: "disabled"});
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const chosen = channels.nth(2), name = (await chosen.locator("strong").textContent())!.replace("▶ ", "");
  await page.keyboard.press("Enter");
  await expect(page.locator(".fullscreen.live-player")).toBeVisible();
  await expect(page.locator(".fullscreen.live-player")).toContainText(name);
  await page.waitForTimeout(300);
  await page.keyboard.press("Escape");
  await expect(page.locator(".fullscreen")).toHaveCount(0);
  await expect(chosen).toBeFocused();
  // OK and the button on the screen lead back to the match too, not to Live TV.
  for (const leave of [() => page.keyboard.press("Enter"), () => page.locator(".live-back").click()]) {
    await page.waitForTimeout(300);
    await page.keyboard.press("Enter");
    await expect(page.locator(".fullscreen.live-player")).toBeVisible();
    await page.waitForTimeout(300);
    await page.mouse.move(400, 400);
    await leave();
    await expect(page.locator(".fullscreen")).toHaveCount(0);
    await expect(chosen).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(card).toBeFocused();
  expect(foreign).toEqual([]);
});
for (const layout of ["modern", "classic", "cinema"] as const) test(`${layout}: a chosen match moves to the running ones at its kick-off and keeps the focus`, async ({page}) => {
  await sport(page, layout, 6, 12);
  const card = page.locator('.sport-section[aria-label="Demnächst"] .sport-card', {hasText: "Crystal Palace"});
  await card.focus();
  await expect(card.locator(".sport-timer")).toHaveText(/^Noch 0 Min\. \d Sek\.$/);
  const running = page.locator('.sport-section[aria-label="Jetzt"] .sport-card', {hasText: "Crystal Palace"});
  await expect(running).toContainText("Läuft · Beginn", {timeout: 15_000});
  await expect(card).toHaveCount(0);
  await expect(running).toBeFocused();
});
/** Presses up and down on every control of a page. Nothing may stand between the old and the new focus. */
async function skippedRows(page: Page) {
  return page.evaluate(async () => {
    const frame = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const usable = 'button:not([disabled]):not([tabindex="-1"]),input:not([disabled]),select:not([disabled]),[tabindex="0"]';
    const zone = (el: Element) => el.closest("[data-focus-zone]");
    const name = (el: Element) => (el as HTMLElement).dataset.focusKey || el.textContent!.trim().slice(0, 30) || el.className;
    const all = () => [...document.querySelectorAll<HTMLElement>(usable)].filter(el => { const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && !el.closest('[hidden],[aria-hidden="true"]') && getComputedStyle(el).visibility !== "hidden"; });
    const wrong: string[] = [];
    for (const start of all().slice(0, 70)) for (const key of ["ArrowDown", "ArrowUp"]) {
      if (!start.isConnected) continue;
      start.focus({preventScroll: true});
      if (document.activeElement !== start) continue;
      await frame();
      const before = all().map(el => ({el, box: el.getBoundingClientRect()})), from = start.getBoundingClientRect();
      start.dispatchEvent(new KeyboardEvent("keydown", {key, keyCode: key === "ArrowDown" ? 40 : 38, bubbles: true, cancelable: true}));
      const end = document.activeElement!, to = before.find(({el}) => el === end)?.box;
      if (!to || end === start || zone(end) !== zone(start)) continue;
      const between = before.find(({el, box}) => el !== start && el !== end && zone(el) === zone(start) && (key === "ArrowDown"
        ? box.top >= from.bottom - 2 && box.bottom <= to.top + 2 : box.bottom <= from.top + 2 && box.top >= to.bottom - 2));
      if (between) wrong.push(`${key} ${name(start)} -> ${name(end)} skips ${name(between.el)}`);
    }
    return wrong;
  });
}
for (const layout of ["modern", "classic", "cinema"] as const) test(`${layout}: up and down never skip a row in any menu`, async ({page}) => {
  test.setTimeout(120_000);
  await sport(page, layout);
  const wrong: Record<string, string[]> = {};
  const look = async (name: string) => { await page.waitForTimeout(250); const found = await skippedRows(page); if (found.length) wrong[name] = found; };
  await look("sport");
  // Under the last tab stands nothing. Down still reaches the first section.
  await page.locator('[data-focus-key="sport-filter"]').focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".sport-section").first().locator("button:focus")).toHaveCount(1);
  const visit = async (view: string) => {
    const entry = page.locator(`.navigation [data-focus-key="${view}"],.cinema-nav [data-focus-key="${view}"],.classic-primary [data-focus-key="${view}"],.classic-actions [data-focus-key="${view}"],.classic-header [data-focus-key="${view}"]`).first();
    // The classic design reaches its menus from the start page only.
    for (let back = 0; layout === "classic" && back < 3 && !await entry.isVisible(); back++) { await page.keyboard.press("Escape"); await page.waitForTimeout(200); }
    if (!await entry.isVisible()) return false;
    await entry.click();
    return true;
  };
  const seen = ["sport"];
  for (const view of ["home", "live", "vod", "series", "history", "favorites", "search"]) if (await visit(view)) { seen.push(view); await look(view); }
  await visit("settings");
  await expect(page.locator(".settings-sections button").first()).toBeVisible();
  await look("settings");
  const sections = await page.locator(".settings-sections button").count();
  for (let index = 0; index < sections; index++) {
    if (!await page.locator(".settings-sections button").first().isVisible()) await visit("settings");
    await page.locator(".settings-sections button").nth(index).click();
    await look(`settings ${index}`);
  }
  console.log(layout, seen.join(" "), "settings", sections, JSON.stringify(wrong, null, 1));
  expect(seen).toEqual(expect.arrayContaining(["live", "vod", "series", "favorites"]));
  expect(wrong).toEqual({});
});
test("the menus lead where one expects", async ({page}) => {
  await films(page, 20, "modern", filmInfo);
  const entry = (view: string) => page.locator(`.navigation [data-focus-key="${view}"]`), press = (key: string) => page.keyboard.press(key);
  // Movies open on the chosen category, and the right arrow goes to the posters, not to the sort button above them.
  await entry("vod").click();
  await expect(page.locator(".category-list .selected")).toBeFocused();
  await press("ArrowRight");
  await expect(page.locator('[data-grid-index="0"]')).toBeFocused();
  // The entry of the open page closes a title and otherwise leads into the page.
  await press("Enter");
  await expect(page.locator(".film-detail")).toBeVisible();
  await press("Escape");
  await expect(page.locator('[data-grid-index="0"]')).toBeFocused();
  await entry("vod").focus();
  await press("Enter");
  await expect(page.locator(".catalog-shell main :focus, .catalog-shell .categories :focus")).toHaveCount(1);
  // Nothing stands below an empty search. The menu beside it is not below.
  await entry("search").click();
  await page.locator(".header-search-field").focus();
  await press("ArrowDown");
  await expect(page.locator(".navigation :focus")).toHaveCount(0);
  // The entry "Settings" leads out of a section again.
  await entry("settings").click();
  await page.locator('.settings-sections [data-focus-key="general"]').click();
  await expect(page.locator(".settings-options")).toBeVisible();
  await expect(page.locator(".settings-options :focus")).toHaveCount(1);
  await entry("settings").focus();
  await press("Enter");
  await expect(page.locator('.settings-sections [data-focus-key="general"]')).toBeFocused();
});
test("from the matches the way up leads to the open tab", async ({page}) => {
  await sport(page, "modern");
  // The list still grows while the guide loads.
  await expect(page.locator(".sport-card").first()).toContainText("3 Sender");
  await page.locator(".sport-card").first().focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator('[data-focus-key="sport-tab:football"]')).toBeFocused();
});
test("the menu of a running film opens on pause", async ({page}) => {
  await fixture(page, true, true);
  await openFixtureMovie(page);
  await expect(page.locator(".fullscreen")).toHaveClass(/controls-hidden/, {timeout: 15_000});
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".player-play-toggle")).toBeFocused();
});
test("teams are found, followed per profile and kept after a restart", async ({page}) => {
  await sport(page, "modern");
  await page.locator(".header-search-field").click();
  await page.locator(".header-search-field").fill("manchester united");
  const teams = page.locator(".sport-team");
  await expect(teams).toHaveCount(2);
  await expect(teams.filter({hasText: "Frauen"})).toHaveCount(1);
  const men = teams.filter({hasNotText: "Frauen"});
  await men.click();
  await expect(men).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-focus-key="sport-tab:teams"]').click();
  await expect(page.locator(".sport-card").first()).toContainText("Arsenal");
  await expect(page.locator(".sport-card", {hasNotText: "Arsenal"})).toHaveCount(0);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("dado.tv.v1")!).sportTeams);
  expect(Object.keys(stored)).toEqual([profile.id]);
  expect(stored[profile.id]).toHaveLength(1);
  await page.reload();
  await page.locator('[data-focus-key="sport"]').first().click();
  await page.locator('[data-focus-key="sport-tab:teams"]').click();
  await expect(page.locator(".sport-team")).toHaveText(/Manchester United/);
  await page.locator(".header-search-field").click();
  await page.locator(".header-search-field").fill("Unbekannter Verein");
  await expect(page.locator(".sport-team")).toContainText("Suchbegriff");
  await page.locator('[data-focus-key="sport-tab:mma"]').click();
  await page.locator(".sport-card").click();
  await expect(page.locator(".sport-detail")).toContainText("Die Zeit gilt für die Sendung");
  await expect(page.locator(".sport-channels button")).toContainText("Sender jetzt öffnen");
});
for (const layout of ["modern", "classic", "cinema"] as const) test(`${layout}: leagues are chosen by remote, saved and kept after a restart`, async ({page}) => {
  await sport(page, layout);
  const open = page.locator('[data-focus-key="sport-filter"]'), dialog = page.locator(".league-dialog"), press = (key: string) => page.keyboard.press(key);
  await expect(page.locator(".sport-card", {hasText: "Arsenal"}).first()).toBeVisible();
  await page.locator('[data-focus-key="sport-tab:teams"]').focus();
  await press("ArrowRight");
  await expect(open).toBeFocused();
  await press("Enter");
  await expect(dialog.locator('[aria-checked="true"]')).toHaveCount(31);
  await expect(dialog.getByRole("button", {name: "Alle abwählen"})).toBeFocused();
  await press("Enter");
  await expect(dialog.locator('[aria-checked="true"]')).toHaveCount(0);
  // Down to La Liga, then straight to "Save" and back to the same row.
  for (const key of ["ArrowDown", "ArrowDown", "Enter", "ArrowRight"]) await press(key);
  await expect(dialog.getByRole("button", {name: "Speichern"})).toBeFocused();
  await press("ArrowLeft");
  await expect(dialog.getByRole("checkbox", {name: /^✓?\s*La Liga\s*Spanien/})).toBeFocused();
  for (let i = 0; i < 40; i++) await press("ArrowDown");
  await expect(dialog.getByRole("checkbox", {name: /Weitere Wettbewerbe/})).toBeFocused();
  await expect(dialog.getByRole("checkbox", {name: /Weitere Wettbewerbe/})).toBeInViewport();
  await page.screenshot({path: test.info().outputPath(`sport-filter-${layout}.png`), animations: "disabled"});
  await press("ArrowRight");
  await press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(open).toHaveText("Filter · 1");
  await expect(page.locator(".sport-card", {hasText: "Getafe"})).toHaveCount(1);
  await expect(page.locator(".sport-card", {hasText: "Arsenal"})).toHaveCount(0);
  await page.reload();
  await page.locator('[data-focus-key="sport"]').first().click();
  await expect(open).toHaveText("Filter · 1");
  // Back leaves the choice as it was. All chosen means no filter.
  await open.focus();
  for (const key of ["Enter", "Enter"]) await press(key);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toHaveText("Filter · 1");
  for (const key of ["Enter", "Enter", "Enter", "ArrowRight", "Enter"]) await press(key);
  await expect(open).toHaveText("Filter");
  await expect(page.locator(".sport-card", {hasText: "Arsenal"}).first()).toBeVisible();
});
test("a big list asks for a limited number of sports channels", async ({page}) => {
  const {asked} = await sport(page, "classic", 1500);
  const more = page.getByRole("button", {name: /Weitere Sportsender/});
  await expect(more).toContainText("1200 von 1500", {timeout: 30_000});
  await expect.poll(() => asked.length).toBe(1200);
  await more.click();
  await expect(more).toHaveCount(0);
  await expect.poll(() => asked.length).toBe(1500);
  await page.keyboard.press("Escape");
  await page.locator('[data-focus-key="sport"]').first().click();
  await expect(page.locator(".sport-card").first()).toBeVisible();
  await expect.poll(() => asked.length).toBe(1500);
});
test("a locked channel is not given away by its match", async ({page}) => {
  const channel = (id: string) => ({kind: "live", id, name: "", category: "1", logo: "", url: ""}) as const;
  const policy = {...await withPin(emptyPolicy(), "1234"), blocked: ["3", "6"].map(id => lockKey(profile.id, channel(id)))};
  await page.addInitScript(p => localStorage.setItem("dado.parental.v1", JSON.stringify(p)), policy);
  const {asked} = await sport(page, "modern");
  await expect(page.locator(".sport-card").first()).toContainText("2 Sender");
  await expect(page.locator(".sport-card", {hasText: "Galatasaray"})).toHaveCount(0);
  await expect(page.locator(".sport-foot")).toContainText("Quelle");
  expect(asked).not.toContain("3");
});
test("a playlist finds its matches in one XMLTV file and says when it has none", async ({page}) => {
  await fixture(page, true, true);
  await page.route("https://dado-connect.dado-licensing.workers.dev/sport.json", route => route.fulfill({headers: {"Access-Control-Allow-Origin": "*"}, json: {}}));
  const stamp = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString().replace(/[-:T]/g, "").slice(0, 14) + " +0000";
  let guides = 0;
  await page.route("https://playlist.invalid/**", route => {
    const guide = route.request().url().includes("guide");
    if (guide) guides++;
    return route.fulfill({headers: {"Access-Control-Allow-Origin": "*"}, contentType: "text/plain", body: guide
      ? `<tv>${["eins", "zwei"].map(id => `<programme channel="${id}" start="${stamp(-20)}" stop="${stamp(100)}"><title>Fußball: Bundesliga, FC Bayern München - Borussia Dortmund</title></programme>`).join("")}</tv>`
      : ["eins", "zwei", "drei"].map(id => `#EXTINF:-1 tvg-id="${id}" group-title="TV",Dado ${id}\nhttps://playlist.invalid/live/${id}.ts`).join("\n").replace(/^/, "#EXTM3U\n")});
  });
  await page.addInitScript(id => {
    const saved = JSON.parse(localStorage.getItem("dado.tv.v1")!), profile = saved.profiles.find((entry: {id: string}) => entry.id === id);
    Object.assign(profile, {kind: "M3u", m3uUrl: "https://playlist.invalid/list.m3u", epgUrl: sessionStorage.getItem("ohne") ? "" : "https://playlist.invalid/guide.xml"});
    saved.settings.interfaceLayout = "modern";
    localStorage.setItem("dado.tv.v1", JSON.stringify(saved));
  }, profile.id);
  await page.goto("/");
  await page.locator('[data-focus-key="sport"]').click();
  await expect(page.locator(".sport-section").first().locator(".sport-card")).toHaveCount(1);
  await expect(page.locator(".sport-card").first()).toContainText("2 Sender");
  expect(guides).toBe(1);
  await page.evaluate(() => sessionStorage.setItem("ohne", "1"));
  await page.reload();
  await page.locator('[data-focus-key="sport"]').click();
  await expect(page.locator(".empty-view")).toContainText("fehlt ein Programmführer");
});
