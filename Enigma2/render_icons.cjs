const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('../SmartTV/client/node_modules/playwright');

const source = fs.readFileSync(path.join(__dirname, '../SmartTV/client/src/app.tsx'), 'utf8');
const shapes = source.match(/const RAIL_SHAPES:[^{]+{([^}]+)}/)[1];
const rail = Object.fromEntries([...shapes.matchAll(/([a-z]+): "([^"]+)"/g)].map((match) => match.slice(1)));
const svgPath = (d, attrs = '') => `<path d="${d}" ${attrs}/>`;
const profilePath = source.match(/profiles: "(M12 4[^"]+)"/)[1];
const settings = source.match(/<path d="(M10 2h4[^"]+)" transform="([^"]+)"/);
const icons = {
  ...Object.fromEntries(Object.entries(rail).map(([name, d]) => [name, svgPath(d)])),
  profiles: svgPath(profilePath),
  settings: svgPath(settings[1], `transform="${settings[2]}"`) + '<circle cx="12" cy="13" r="3"/>',
  refresh: svgPath('M20 8a8 8 0 1 0-.8 9.1M20 3v5h-5'),
  search: '<circle cx="10.5" cy="10.5" r="6.5"/>' + svgPath('m15.2 15.2 4.8 4.8'),
  'favorite-filled': svgPath(rail.favorites, 'fill="#ffda74" stroke="#ffda74"'),
  play: svgPath('M8 5l11 7-11 7z'),
  back: svgPath('M15 5l-7 7 7 7'),
  selected: svgPath('m5 12 4.5 4.5L19 7'),
};

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const executablePath = process.env.DADO_ICON_BROWSER || (fs.existsSync(edge) ? edge : undefined);
  const target = path.join(__dirname, 'plugin/usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/icons');
  fs.mkdirSync(target, { recursive: true });
  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 36, height: 36 } });
    for (const [resolution, size] of [['hd', 24], ['fhd', 36]]) {
      for (const [name, shape] of Object.entries(icons)) {
        await page.setContent(`<body style="margin:0"><svg style="display:block" viewBox="0 0 24 24"
            width="${size}" height="${size}" fill="none" stroke="#edf4ff" stroke-width="1.8"
            stroke-linecap="round" stroke-linejoin="round">${shape}</svg></body>`);
        await page.locator('svg').screenshot({ path: path.join(target, `${name}-${resolution}.png`), omitBackground: true });
      }
    }
    console.log(`${Object.keys(icons).length * 2} PNG-Symbole`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
