// Draws the icons of the plugin from the vector shapes of the TV app: node Enigma2/render_icons.cjs
// Plain icons become palette pictures without colour of their own, the plugin tints them for each style.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium } = require('../SmartTV/client/node_modules/playwright');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('SmartTV/client/src/app.tsx');
const shapes = (start) => Object.fromEntries([...app.slice(app.indexOf(start)).match(/{([^}]+)}/)[1]
  .matchAll(/([a-z]+): "([^"]+)"/g)].map((match) => match.slice(1)));
const rail = shapes('RAIL_SHAPES: Record<string, string> =');
const sections = shapes('shapes: Record<string, string> =');
const settings = app.match(/<path d="(M10 2h4[^"]+)" transform="([^"]+)"/);
const star = read('SmartTV/client/src/favorite-mark.tsx').match(/<path d="([^"]+)"/)[1];
const heart = read('SmartTV/client/src/library.tsx').match(/<path d="(M12 20\.5[^"]+)"/)[1];
const d = (value, attributes = '') => `<path d="${value}" ${attributes}/>`;
const solid = 'fill="#fff"';
const gear = d(settings[1], `transform="${settings[2]}"`) + '<circle cx="12" cy="13" r="3"/>';

// name: [shape, stroke width, sizes on the 1920 x 1080 stage]
const glyphs = {
  home: [d(rail.home), 1.8, 32], live: [d(rail.live), 1.8, 32], vod: [d(rail.vod), 1.8, 32], series: [d(rail.series), 1.8, 32],
  history: [d(rail.history), 1.8, 32], favorites: [d(rail.favorites), 1.8, 32], sport: [d(rail.sport), 1.8, 32],
  search: ['<circle cx="10.5" cy="10.5" r="6.5"/>' + d('m15.2 15.2 4.8 4.8'), 1.8, 28, 30, 32],
  refresh: [d('M20 8a8 8 0 1 0-.8 9.1M20 3v5h-5'), 1.8, 28, 30, 32],
  success: [d('m5 12 4.5 4.5L19 7'), 1.8, 28, 30, 32],
  error: [d('m6 6 12 12M18 6 6 18'), 1.8, 28, 30, 32],
  settings: [gear, 1.8, 30, 32, 45, 50],
  multiview: ['<g transform="scale(.5) translate(0 8)" stroke-width="2.5"><rect x="3" y="3" width="42" height="26" rx="4"/>'
    + d('M24 3v26M3 16h42') + '</g>', 1.8, 30, 32, 45],
  star: [d(star, solid), 1.7, 22, 24], 'star-open': [d(star), 1.7, 22],
  heart: [d(heart), 1.8, 32], 'heart-filled': [d(heart, solid), 1.8, 32],
  check: [d('m5 12 4.5 4.5L19 7'), 3.2, 30],
  chevron: [d('m4 8 8 8 8-8'), 3, 16],
  delete: [d('M8.5 5H20a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 20 19H8.5L2.5 12zM12 9.5l5 5m0-5-5 5'), 1.8, 30],
  'corner-top': [d('M0 0H24V24A24 24 0 0 0 0 0z', solid), 0, 24], 'corner-bottom': [d('M24 0V24H0A24 24 0 0 0 24 0z', solid), 0, 24],
  play: [d('M7 4l13 8-13 8z', solid), 0, 24, 45], pause: [d('M6 4h4v16H6zm8 0h4v16h-4z', solid), 0, 24],
  'action-favorites': [d('m12 2 3 6.6 7 .9-5.2 5 1.3 7.1-6.1-3.5-6.1 3.5 1.3-7.1L2 9.5l7-.9z'), 1.8, 45],
  'action-profiles': ['<circle cx="12" cy="8" r="3.6"/>' + d('M4 21v-1.5a8 6 0 0 1 16 0V21z'), 1.8, 45],
  ...Object.fromEntries(['stream', 'clock', 'player', 'playback', 'audio', 'profiles', 'parental', 'cache', 'updates', 'advanced']
    .map((name) => ['section-' + name, [d(sections[name]), 1.6, 50]])),
};
const svg = (shape, stroke, box = '0 0 24 24') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="960" height="960"
  fill="none" stroke="#fff" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;

// The plate and the picture of the three tiles on the classic start page.
const palette = JSON.parse(read('shared/classic-tile-palette.json'));
const library = app.slice(app.indexOf('function LibraryIcon'), app.indexOf('const nav = ['));
const parts = library.match(/<>[^]*?<\/>/g).map((part) => part.slice(2, -3).replace('strokeWidth', 'stroke-width').replace('"currentColor"', '"INK"'));
const tile = (kind, index) => {
  const colors = palette[kind];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 154 154" width="960" height="960"><defs>
    <linearGradient id="g" x1=".33" y1="0" x2=".67" y2="1"><stop stop-color="${colors['icon-light']}"/><stop offset="1" stop-color="${colors['icon-shade']}"/></linearGradient></defs>
    <rect x=".5" y=".5" width="153" height="153" rx="43" fill="url(#g)" stroke="#fff" stroke-opacity=".75"/>
    <g transform="translate(21.5 21.5) scale(2.3125)" fill="none" stroke="${colors['icon-ink']}" stroke-width="2.8" stroke-linecap="round"
    stroke-linejoin="round">${parts[index].replace('INK', colors['icon-ink'])}</g></svg>`;
};
const badge = (marked) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 47" width="640" height="940">
  <rect width="32" height="47" rx="8" fill="#101e32" fill-opacity=".875"/><g transform="translate(5 12.5) scale(.9167)" stroke-width="1.7"
  stroke-linejoin="round" ${marked ? 'fill="#ffd36b" stroke="#ffd36b"' : 'fill="none" stroke="#d0def0"'}>${d(star)}</g></svg>`;
const logo = read('assets/d7.svg');
const RINGS = 16;
/** The logo at one point of a round: its ring fills from the top and then empties from the top. */
const ring = (round) => logo.replace(/<circle [^>]+>/, (circle) => {
  const from = Math.max(0, round * 2 - 1), to = Math.min(1, round * 2);
  return circle.replace('/>', ' stroke-opacity=".2"/>') + (to > from ? circle.replace('/>',
    ` pathLength="1" stroke-dasharray="${to - from} 2" transform="rotate(${from * 360 - 90} 64 64)"/>`) : '');
});
const pictures = {
  brand: [logo, [42, 42], [44, 44], [55, 55], [78, 78], [218, 218]],
  ...Object.fromEntries(Array.from({ length: RINGS }, (_, step) => ['ring-' + step, [ring(step / RINGS), [240, 240]]])),
  'tile-live': [tile('live', 0), [154, 154]], 'tile-vod': [tile('vod', 1), [154, 154]], 'tile-series': [tile('series', 2), [154, 154]],
  'badge-on': [badge(true), [32, 47]], 'badge-off': [badge(false), [32, 47]],
};

function chunk(kind, data) {
  const body = Buffer.concat([Buffer.from(kind), data]);
  const result = Buffer.alloc(body.length + 8);
  result.writeUInt32BE(data.length, 0);
  body.copy(result, 4);
  result.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return result;
}

/** A picture with 33 steps of transparency and one colour. */
function mask(width, height, alpha) {
  const steps = 32;
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    rows[y * (width + 1) + x + 1] = Math.round(alpha[y * width + x] / 255 * steps);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 3, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('PLTE', Buffer.alloc((steps + 1) * 3, 255)),
    chunk('tRNS', Buffer.from(Array.from({ length: steps + 1 }, (_, step) => Math.round(step * 255 / steps)))),
    chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const executablePath = process.env.DADO_ICON_BROWSER || (fs.existsSync(edge) ? edge : undefined);
  const target = path.join(__dirname, 'plugin/usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/icons');
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  const pixels = (size) => [...new Set([size, Math.floor(size * 2 / 3 + .5)])];
  let count = 0;
  const save = (name, width, data) => { fs.writeFileSync(path.join(target, `${name}-${width}.png`), data); count++; };
  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage();
    await page.evaluate(async (font) => {
      const face = new FontFace('Dado', `url(data:font/ttf;base64,${font})`, { weight: '700' });
      document.fonts.add(await face.load());
      window.drawn = async (source, width, height) => {
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width, height });
        canvas.getContext('2d').drawImage(image, 0, 0, width, height);
        return canvas;
      };
    }, fs.readFileSync(path.join(root, 'assets/fonts/SourceSans3-Bold.ttf')).toString('base64'));
    for (const [name, [shape, stroke, ...sizes]] of Object.entries(glyphs)) {
      for (const size of new Set(sizes.flatMap(pixels))) {
        const alpha = await page.evaluate(async ([source, size]) => {
          const data = (await drawn(source, size, size)).getContext('2d').getImageData(0, 0, size, size).data;
          return Array.from({ length: size * size }, (_, index) => data[index * 4 + 3]);
        }, [svg(shape, stroke), size]);
        save(name, size, mask(size, size, alpha));
      }
    }
    for (const size of pixels(600)) save('bar', size, mask(size, 6, new Array(size * 6).fill(255)));
    for (const size of pixels(600)) save('bar-track', size, mask(size, 6, new Array(size * 6).fill(102)));
    for (const [name, [source, ...sizes]] of Object.entries(pictures)) {
      for (const [width, height] of sizes) for (const factor of [1, 2 / 3]) {
        const wide = Math.floor(width * factor + .5), tall = Math.floor(height * factor + .5);
        const data = await page.evaluate(async ([source, wide, tall]) => (await drawn(source, wide, tall)).toDataURL('image/png'),
          [source, wide, tall]);
        save(name, wide, Buffer.from(data.split(',')[1], 'base64'));
      }
    }
    for (let place = 1; place <= 10; place++) for (const factor of [1, 2 / 3]) {
      const wide = Math.floor(144 * factor + .5), tall = Math.floor(228 * factor + .5);
      const data = await page.evaluate(([text, factor, wide, tall]) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: wide, height: tall });
        const context = canvas.getContext('2d');
        const size = text.length > 1 ? 156 : 228;
        context.scale(factor, factor);
        context.font = `700 ${size}px Dado`;
        Object.assign(context, { fillStyle: '#0b0c0f', strokeStyle: '#7d8696', lineWidth: 5 });
        const steps = [...text].map((digit) => context.measureText(digit).width - (text.length > 1 ? size * .17 : 0));
        let x = (144 - steps.reduce((sum, step) => sum + step, 0)) / 2;
        const y = (text.length > 1 ? 64 : 0) + size * .8555;
        [...text].forEach((digit, index) => {
          const left = x - (text.length > 1 ? size * .085 : 0);
          context.fillText(digit, left, y);
          context.strokeText(digit, left, y);
          x += steps[index];
        });
        return canvas.toDataURL('image/png');
      }, [String(place), factor, wide, tall]);
      save(`rank-${place}`, wide, Buffer.from(data.split(',')[1], 'base64'));
    }
    console.log(`${count} icons`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
