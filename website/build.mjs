// Baut die Website nach website/dist. Aufruf: node website/build.mjs [--preview]
import {cp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {brandCss} from '../shared/brand.mjs';

const here = path => fileURLToPath(new URL(path, import.meta.url));
const dist = here('./dist/');
const site = 'https://dadoplayer.netlify.app';
const github = 'https://github.com/tariktech7/dado-player';
const connect = 'https://dado-connect.dado-licensing.workers.dev/';
const pay = 'https://dadopay.pages.dev/';
const msStore = 'https://apps.microsoft.com/detail/9MTC7Z11S75B';
const playStore = 'https://play.google.com/store/apps/details?id=com.tarik.dadoplayer';
const msLocale = {de: 'de-DE', en: 'en-US', es: 'es-ES', fr: 'fr-FR', it: 'it-IT', pt: 'pt-BR', ru: 'ru-RU', tr: 'tr-TR'};
const msAlt = {de: 'Bei Microsoft herunterladen', en: 'Get it from Microsoft', es: 'Obtener de Microsoft', fr: 'Télécharger depuis Microsoft', it: 'Scarica da Microsoft', pt: 'Baixar da Microsoft', ru: 'Скачать из Microsoft', tr: "Microsoft'tan alın"};
const playAlt = {de: 'Jetzt bei Google Play', en: 'Get it on Google Play', es: 'Disponible en Google Play', fr: 'Disponible sur Google Play', it: 'Disponibile su Google Play', pt: 'Disponível no Google Play', ru: 'Доступно в Google Play', tr: "Google Play'den alın"};
const mail = 'dado7player@gmail.com';
const languages = ['de', 'en', 'tr', 'es', 'ru', 'fr', 'it', 'pt'];
const copy = Object.fromEntries(await Promise.all(languages.map(async lang => [lang, JSON.parse(await readFile(here(`./copy/${lang}.json`), 'utf8'))])));
const esc = text => String(text).replace(/[&<>"]/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[char]);

// Die Anschrift liegt nur lokal und gehört nicht ins öffentliche Repository.
let address, vatId = '';
try { const local = JSON.parse(await readFile(here('./.local/impressum.json'), 'utf8')); address = local.lines; vatId = local.vatId || ''; }
catch {
  if (!process.argv.includes('--preview')) throw Error('website/.local/impressum.json fehlt. Siehe website/README.md. Für einen Entwurf --preview verwenden.');
  address = ['[Anschrift fehlt in der Vorschau]'];
}

// Alle Sprachdateien müssen dieselben Felder füllen. Rechtstexte haben auf Deutsch eine eigene Fassung.
for (const lang of languages) for (const [group, values] of Object.entries(copy.en)) {
  if (typeof values !== 'object') continue;
  for (const key of Object.keys(values)) if (!copy[lang][group]?.[key] && !(lang === 'de' && group === 'legal')) throw Error(`Text fehlt: ${lang} ${group}.${key}`);
}

const latest = `${github}/releases/latest`;
const guide = path => `${github}/blob/main/${path}`;
const packages = [
  {id: 'windows', type: 'EXE', file: 'Dado-Player.exe'},
  {id: 'android', type: 'APK', file: 'Dado-Player-arm64-debug.apk'},
  {id: 'ios', type: 'IPA', file: 'Dado-Player-unsigned.ipa', altstore: true},
  {id: 'firetv', type: 'APK', file: 'Dado-Player-Google-TV.apk', guide: guide('docs/BUILD.md#google-tv-und-android-tv')},
  {id: 'tizen', type: 'WGT', pattern: '^Dado-Player-Tizen-.+\\.wgt$', guide: guide('SmartTV/client/README.md#signierung-und-installation')},
  {id: 'tizen5', type: 'WGT', pattern: '^Dado-Player-Tizen5-.+\\.wgt$', guide: guide('SmartTV/client/README.md#signierung-und-installation')},
  {id: 'webos', type: 'IPK', file: 'Dado-Player-LG-TV.ipk', guide: guide('SmartTV/webos/README.md')},
];
// Offizielle Store-Abzeichen lokal gespeichert, damit Besucher keine Anfrage an Microsoft oder Google senden.
const msBadges = Object.fromEntries(await Promise.all(languages.map(async lang => {
  const svg = await readFile(here(`./static/images/store/microsoft-${lang}.svg`), 'utf8');
  return [lang, Number(svg.match(/width="(\d+)"/)[1])];
})));
const playWidths = {de: 148, en: 148, es: 148, fr: 148, it: 148, pt: 148, ru: 148, tr: 148};
const msBadge = lang => `<a class="store-badge" data-store="windows" href="${msStore}?hl=${msLocale[lang]}&amp;gl=DE" rel="noopener"><img src="/images/store/microsoft-${lang}.svg" width="${msBadges[lang]}" height="44" alt="${esc(msAlt[lang])}"></a>`;
const playBadge = lang => `<a class="store-badge" data-store="android" href="${playStore}&amp;hl=${lang}" rel="noopener"><img src="/images/store/google-play-${lang}.png" width="${playWidths[lang]}" height="44" alt="${esc(playAlt[lang])}"></a>`;
const storeBadges = lang => `<div class="store-badges">${msBadge(lang)}${playBadge(lang)}</div>`;
const storeUrl = (id, lang) => id === 'windows' ? `${msStore}?hl=${msLocale[lang]}&gl=DE` : id === 'android' ? `${playStore}&hl=${lang}` : '';
const literal = text => `^${text.replace(/[.]/g, '\\.')}$`;

function layout({lang, page, title, description, body, root = false, robots = '', locales = languages}) {
  const t = copy[lang], slug = page ? `${page}/` : '', base = `/${lang}/`;
  const link = (path, label) => `<a href="${base}${path}"${path === slug && page ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
  return `<!doctype html>
<html lang="${lang}"${root ? ` data-route="/${slug}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${root ? '<script src="/language.js"></script>\n' : ''}<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#19334e">
${robots ? `<meta name="robots" content="${robots}">` : `<link rel="canonical" href="${site}${base}${slug}">
${locales.map(code => `<link rel="alternate" hreflang="${code}" href="${site}/${code}/${slug}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${site}/${locales === languages ? page : `${locales[0]}/${slug}`}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Dado Player">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${site}${base}${slug}">
<meta property="og:image" content="${site}/images/og.jpg">
<meta name="twitter:card" content="summary_large_image">`}
<link rel="icon" href="/d7.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon.png">
<link rel="preload" href="/fonts/source-sans-3-regular.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/source-sans-3-bold.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/styles.css">
<script src="/device.js"></script>
<script defer src="/app.js"></script>
</head>
<body>
<a class="skip" href="#inhalt">${esc(t.nav.skip)}</a>
<header class="top"><div class="site-bar">
<a class="brand" href="${base}"><span class="brand-logo"><img src="/d7.svg" width="40" height="40" alt=""></span>Dado Player</a>
<nav id="nav" aria-label="Dado Player">
${link('downloads/', t.nav.downloads)}
${link('#funktionen', t.nav.features)}
${link('#freischalten', t.nav.unlock)}
${link('#kontakt', t.nav.contact)}
</nav>
<details class="language" id="language"><summary><span class="sr">${esc(t.nav.language)}: </span>${esc(t.name)}</summary>
<ul>${locales.map(code => `<li><a href="/${code}/${slug}" lang="${code}" hreflang="${code}" data-lang="${code}"${code === lang ? ' aria-current="true"' : ''}>${esc(copy[code].name)}</a></li>`).join('')}</ul></details>
<button class="nav-toggle" id="navToggle" type="button" aria-controls="nav" aria-expanded="false"><span class="sr">${esc(t.nav.menuOpen)}</span><i></i></button>
</div></header>
<main id="inhalt">
${body}
</main>
<footer class="site-foot"><div>
${link('downloads/', t.nav.downloads)}
<a href="${connect}">Dado Connect</a>
<a href="${pay}">DadoPay</a>
<a href="${github}">GitHub</a>
${link('impressum/', t.nav.imprint)}
${link('datenschutz/', t.nav.privacy)}
<p>${esc(t.footer.note)}</p>
</div></footer>
</body>
</html>
`;
}

function home(lang) {
  const t = copy[lang], base = `/${lang}/`;
  const screens = [['live', 'live-tv'], ['classic', 'klassisch'], ['modern', 'modern'], ['kino', 'kino'], ['sport', 'sport'], ['movies', 'filme'], ['series', 'serie'], ['multi', 'multiview']];
  const features = [['sport'], ['resume'], ['lock'], ['audio'], ['profiles'], ['sync'], ['connect']];
  const c = t.contact;
  return `<section class="hero wrap">
<div class="hero-copy">
<h1>${esc(t.hero.line1)}<br><span>${esc(t.hero.line2)}</span></h1>
<p class="lead">${esc(t.hero.lead)}</p>
<div class="actions">
<a class="btn primary" id="mainDownload" href="${base}downloads/" data-label="${esc(t.hero.mainFor)}" ${packages.map(item => `data-${item.id}="${esc(t.downloads[`${item.id}Name`])}"${storeUrl(item.id, lang) ? ` data-${item.id}-href="${esc(storeUrl(item.id, lang))}"` : ''}`).join(' ')}><span>${esc(t.downloads.title)}</span></a>
<a class="btn" href="${base}downloads/">${esc(t.hero.all)}</a>
</div>
${storeBadges(lang)}
<p class="muted">${esc(t.hero.trial)}</p>
</div>
<div class="show">
<div class="tv">${screens.map(([key, file], index) => `<div role="tabpanel" id="bild-${key}" aria-labelledby="tab-${key}"${index ? ' hidden' : ''}>
<div class="screen"><img src="/images/${file}.webp" srcset="/images/${file}-800.webp 800w, /images/${file}.webp 1600w" sizes="(max-width: 960px) 94vw, 720px" width="1600" height="900" alt="${esc(`${t.tv[key]}, Dado Player`)}"${index ? ' loading="lazy"' : ' fetchpriority="high"'}></div>
<p>${esc(t.tv[`${key}Text`])}</p></div>`).join('\n')}</div>
<div class="channels" role="tablist" aria-label="${esc(t.tv.label)}">${screens.map(([key], index) => `<button type="button" role="tab" id="tab-${key}" aria-controls="bild-${key}" aria-selected="${!index}"${index ? ' tabindex="-1"' : ''}>${esc(t.tv[key])}</button>`).join('')}</div>
<small>${esc(t.tv.note)}</small>
</div>
</section>

<section class="wrap" id="funktionen">
<h2>${esc(t.features.title)}</h2>
<div class="features">${features.map(([key]) => `<div><h3>${esc(t.features[key])}</h3><p>${esc(t.features[`${key}Text`])}</p>${key === 'connect' ? `<a href="${connect}">${esc(t.features.connectLink)}</a>` : ''}</div>`).join('\n')}</div>
</section>

<section class="wrap split">
<div><h2>${esc(t.platforms.title)}</h2><p class="lead">${esc(t.platforms.lead)}</p></div>
<ul class="platforms">${packages.map(item => `<li><a href="${base}downloads/#${item.id}"><strong>${esc(t.downloads[`${item.id}Name`])}</strong><span>${item.type}</span></a></li>`).join('')}</ul>
</section>

<section class="wrap">
<h2>${esc(t.steps.title)}</h2>
<ol class="steps">${['one', 'two', 'three'].map(key => `<li><h3>${esc(t.steps[key])}</h3><p>${esc(t.steps[`${key}Text`])}</p></li>`).join('')}</ol>
</section>

<section class="wrap" id="freischalten"><div class="unlock">
<div><h2>${esc(t.unlock.title)}</h2><p>${esc(t.unlock.text)}</p>
<div class="actions"><a class="btn primary" href="${pay}">${esc(t.unlock.pay)}</a><a class="btn" href="${base}?thema=lizenz#kontakt">${esc(t.unlock.support)}</a></div></div>
<p class="price"><strong>${esc(t.unlock.price)}</strong><span>${esc(t.unlock.priceNote)}</span></p>
</div></section>

<section class="wrap split" id="fragen">
<h2>${esc(t.faq.title)}</h2>
<div class="faq">${[1, 2, 3, 4, 5].map(number => `<details><summary>${esc(t.faq[`q${number}`])}</summary><p>${esc(t.faq[`a${number}`])}</p></details>`).join('\n')}</div>
</section>

<section class="wrap split" id="kontakt">
<div><h2>${esc(c.title)}</h2><p class="lead">${esc(c.lead)}</p><p><a class="mail" href="mailto:${mail}">${mail}</a></p></div>
<form class="card" id="contactForm" name="kontakt" method="POST" action="${base}danke/" data-netlify="true" netlify-honeypot="bot-field" data-sending="${esc(c.sending)}">
<input type="hidden" name="form-name" value="kontakt">
<p hidden><label>${esc(c.name)} <input name="bot-field" tabindex="-1" autocomplete="off"></label></p>
<div class="pair">
<p><label for="cName">${esc(c.name)}</label><input id="cName" name="name" autocomplete="name" maxlength="120" required></p>
<p><label for="cMail">${esc(c.email)}</label><input id="cMail" name="email" type="email" autocomplete="email" maxlength="254" required></p>
</div>
<p><label for="cTopic">${esc(c.topic)}</label><select id="cTopic" name="betreff">
${[['Installation', c.optInstall], ['Allgemeine Frage', c.optGeneral], ['Fehler melden', c.optBug], ['Lizenz & Freischaltung', c.optLicence]].map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('')}
</select></p>
<p><label for="cText">${esc(c.message)}</label><textarea id="cText" name="nachricht" rows="5" maxlength="5000" required></textarea></p>
<p class="consent"><input id="cOk" type="checkbox" name="einverstanden" value="ja" required><label for="cOk">${esc(c.consent)}</label> <a href="${base}datenschutz/">${esc(t.nav.privacy)}</a></p>
<button class="primary wide" type="submit">${esc(c.send)}</button>
</form>
</section>`;
}

function downloads(lang) {
  const t = copy[lang], d = t.downloads;
  return `<section class="wrap intro">
<h1>${esc(d.title)}</h1><p class="lead">${esc(d.lead)}</p>
<fieldset class="channel" id="channel" data-beta="${esc(d.betaNote)}" data-loading="${esc(d.loading)}" data-failed="${esc(d.failed)}">
<legend class="sr">${esc(d.channel)}</legend>
<label><input type="radio" name="channel" value="stable" checked><span>${esc(d.stable)}</span></label>
<label><input type="radio" name="channel" value="beta"><span>${esc(d.beta)}</span></label>
</fieldset>
<p class="muted" id="channelNote" role="status">${esc(d.stableNote)}</p>
<noscript><p><a href="${github}/releases">${esc(d.github)}</a></p></noscript>
</section>
<section class="wrap downloads" id="downloads" aria-label="${esc(t.nav.downloads)}">${packages.map(item => {
    const name = esc(d[`${item.id}Name`]);
    const href = item.file ? `${latest}/download/${item.file}` : latest;
    const hasStore = item.id === 'windows' || item.id === 'android';
    return `<article id="${item.id}">
<span class="badge own-label" data-tone="ok" hidden>${esc(d.own)}</span>
<h2>${name}</h2><p>${esc(d[item.id])}</p>
${item.id === 'windows' ? msBadge(lang) : item.id === 'android' ? playBadge(lang) : ''}
<div class="actions"><a class="btn${hasStore ? '' : ' primary'}" href="${href}" data-asset="${esc(item.pattern || literal(item.file))}"${item.file ? '' : ' data-resolve'} aria-label="${esc(d.button)}, ${name}, ${item.type}">${esc(d.button)} <span class="type">${item.type}</span></a>
${item.altstore ? `<a href="altstore://source?url=https://raw.githubusercontent.com/tariktech7/dado-player/altstore/altstore.json">${esc(d.altstore)}</a>` : ''}${item.guide ? `<a href="${item.guide}" hreflang="de">${esc(d.guide)}</a>` : ''}</div>
</article>`;
  }).join('\n')}</section>
<section class="wrap narrow"><h2>${esc(d.install)}</h2><p>${esc(d.installText)}</p>
<ul><li><a href="${github}/releases">${esc(d.github)}</a></li><li><a href="${github}#readme">${esc(d.project)}</a></li><li><a href="${guide('docs/THIRD-PARTY-DOWNLOADS.md')}">${esc(d.libraries)}</a></li></ul></section>`;
}

function imprint(lang) {
  const t = copy[lang], l = t.legal, de = lang === 'de';
  return `<article class="wrap legal"><h1>${esc(t.nav.imprint)}</h1>
<p>${de ? 'Angaben gemäß § 5 DDG' : esc(l.basis)}</p>
<h2>${de ? 'Anbieter' : esc(l.provider)}</h2>
<address>Dado IT Solutions<br>Tarik Ciftci<br>${address.map(esc).join('<br>')}<br>${de ? 'Deutschland' : esc(l.country)}</address>
${vatId ? `<h2>${de ? 'Umsatzsteuer-ID' : 'VAT ID'}</h2>
<p>${de ? 'Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG' : 'VAT identification number under Section 27a of the German VAT Act'}: ${esc(vatId)}</p>
` : ''}<h2>${esc(t.nav.contact)}</h2>
<p>${de ? 'E-Mail' : esc(l.email)}: <a href="mailto:${mail}">${mail}</a><br><a href="/${lang}/#kontakt">${de ? 'Kontaktformular' : esc(l.form)}</a></p>
${de ? '' : `<p><a href="/de/impressum/" hreflang="de">${esc(l.original)}</a></p>`}</article>`;
}

async function privacy(lang) {
  const t = copy[lang], l = t.legal;
  if (lang === 'de') return `<article class="wrap legal">${(await readFile(here('./copy/datenschutz.de.html'), 'utf8')).replace('<!-- beta -->', esc(l.beta))}</article>`;
  const part = (title, ...texts) => `<h2>${esc(title)}</h2>${texts.map(text => `<p>${esc(text)}</p>`).join('')}`;
  return `<article class="wrap legal"><h1>${esc(l.privacyTitle)}</h1>
<h2>${esc(l.controller)}</h2><p>Dado IT Solutions. <a href="/${lang}/impressum/">${esc(t.nav.imprint)}</a></p>
<p><a href="/en/windows-privacy/" hreflang="en">Dado Player for Windows · Privacy</a></p>
<p><a href="/en/android-privacy/" hreflang="en">Dado Player for Android · Privacy</a></p>
${part(t.nav.language, l.storageText)}${part(l.hosting, l.hostingText)}${part(l.contact, l.contactText)}${part(l.downloads, l.downloadsText, l.beta)}${part(l.rights, l.rightsText)}
<p><a href="https://www.netlify.com/privacy/">Netlify</a> · <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub</a> · <a href="https://www.ldi.nrw.de/">LDI Nordrhein-Westfalen</a></p>
<p><a href="/de/datenschutz/" hreflang="de">${esc(l.original)}</a></p></article>`;
}

const message = (title, text, href, label) => `<section class="wrap message"><h1>${esc(title)}</h1><p class="lead">${esc(text)}</p><a class="btn primary" href="${href}">${esc(label)}</a></section>`;

await rm(dist, {recursive: true, force: true});
await mkdir(dist, {recursive: true});
await cp(here('./static'), dist, {recursive: true, filter: path => !path.endsWith('.src.css')});
await cp(here('../assets/d7.svg'), `${dist}d7.svg`);
await cp(here('../assets/icon.png'), `${dist}icon.png`);
await writeFile(`${dist}styles.css`, brandCss + await readFile(here('./static/styles.src.css'), 'utf8'));

async function write(path, text) {
  await mkdir(dirname(dist + path), {recursive: true});
  await writeFile(dist + path, text);
}
for (const lang of languages) {
  const t = copy[lang];
  const pages = {
    '': {title: `Dado Player · ${t.hero.line1} ${t.hero.line2}`, description: t.meta.description, body: home(lang)},
    downloads: {title: `${t.downloads.title} · Windows, Android, iOS, TV`, description: t.downloads.lead, body: downloads(lang)},
    impressum: {title: `${t.nav.imprint} · Dado Player`, description: `${t.nav.imprint}, Dado IT Solutions`, body: imprint(lang)},
    datenschutz: {title: `${t.nav.privacy} · Dado Player`, description: `${t.nav.privacy}, Dado Player`, body: await privacy(lang)},
    danke: {title: `${t.contact.doneTitle} · Dado Player`, description: t.contact.doneTitle, robots: 'noindex', body: message(t.contact.doneTitle, t.contact.doneText, `/${lang}/`, t.contact.back)},
  };
  for (const [page, value] of Object.entries(pages)) {
    await write(`${lang}/${page ? `${page}/` : ''}index.html`, layout({lang, page, ...value}));
    // Kurze Adressen wie /downloads bleiben gültig, weil Apps und Dokumente darauf verweisen.
    if (lang === 'de') await write(`${page || 'index'}.html`, layout({lang, page, root: page !== 'danke', ...value}));
  }
}
const windowsPrivacyLanguages = ['de', 'en'];
for (const lang of windowsPrivacyLanguages) {
  const title = lang === 'de' ? 'Datenschutz in Dado Player für Windows' : 'Privacy in Dado Player for Windows';
  const body = await readFile(here(`./copy/windows-privacy.${lang}.html`), 'utf8');
  await write(`${lang}/windows-privacy/index.html`, layout({lang, page: 'windows-privacy', title,
    description: title, body: `<article class="wrap legal"><h1>${esc(title)}</h1>${body}</article>`,
    locales: windowsPrivacyLanguages}));
}
for (const lang of windowsPrivacyLanguages) {
  const title = lang === 'de' ? 'Datenschutz in Dado Player für Android' : 'Privacy in Dado Player for Android';
  const body = await readFile(here(`./copy/android-privacy.${lang}.html`), 'utf8');
  await write(`${lang}/android-privacy/index.html`, layout({lang, page: 'android-privacy', title,
    description: title, body: `<article class="wrap legal"><h1>${esc(title)}</h1>${body}</article>`,
    locales: windowsPrivacyLanguages}));
}
await write('404.html', layout({lang: 'de', page: '', title: `${copy.de.missing.title} · Dado Player`, description: copy.de.missing.title, robots: 'noindex',
  body: message(copy.de.missing.title, `${copy.de.missing.text} This page does not exist.`, '/', copy.de.contact.back)}));
await write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`);
await write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${languages.flatMap(lang => ['', 'downloads/'].map(page => `<url><loc>${site}/${lang}/${page}</loc></url>`)).join('\n')}\n</urlset>\n`);
console.log(`Website gebaut: ${(await readdir(dist, {recursive: true})).filter(name => name.endsWith('.html')).length} Seiten`);
