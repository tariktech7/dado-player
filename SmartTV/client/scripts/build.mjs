import { build } from "esbuild";
import { cp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createHash } from 'node:crypto';
const testConfig = process.env.DADO_LICENSE_TEST_CONFIG;
const legacy = process.env.DADO_TIZEN_PROFILE === '2019';
const amazonStore = process.env.DADO_AMAZON_STORE === 'true';
if (legacy && amazonStore) throw new Error('Fire TV requires the modern web profile');
const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);
const release = JSON.parse(await readFile('../../release.json', 'utf8'));
const pkg = JSON.parse(await readFile("package.json", "utf8"));
const publicVersion = release.revision === undefined ? release.version : `${release.version}.${release.revision}`;
if (pkg.version !== release.version || pkg.releaseVersion !== publicVersion) {
  throw new Error("Run python scripts/release_version.py before building");
}
const directory = amazonStore ? "dist-amazon" : "dist";
const out = path.resolve(directory);
const output = (name) => path.join(out, name);
const define = {DADO_AMAZON_STORE:JSON.stringify(amazonStore)};
const testKeyPlugin = testConfig ? [{ name: 'test-update-key', setup(b) {
  b.onLoad({ filter: /tizen[\\/]update-key\.json$/ }, async () => ({
    contents: JSON.stringify(JSON.parse(await readFile(testConfig, 'utf8')).keys['ui-test']), loader: 'json',
  }));
}}] : [];
const licenceConfigPlugin = testConfig || amazonStore ? [{ name: 'licence-config', setup(b) {
  b.onLoad({filter:/licensing[\\/]public-config\.json$/}, async ({path: source}) => {
    const config = JSON.parse(await readFile(testConfig || source, 'utf8'));
    if (amazonStore) delete config.checkoutUrl;
    return {contents:JSON.stringify(config), loader:'json'};
  });
  if (amazonStore) {
    b.onLoad({filter:/shared[\\/]translations\.json$/}, async ({path: source}) => {
      const translations = Object.entries(JSON.parse(await readFile(source, 'utf8')));
      const allowed = translations.filter(([key, value]) => !/dadopay|github/i.test(key + JSON.stringify(value)));
      return {contents:JSON.stringify(Object.fromEntries(allowed)), loader:'json'};
    });
  }
}}] : [];
if (out !== path.join(root, directory)) throw new Error("Unexpected output path");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  // Both packages run exactly the same application and target the oldest supported TV.
  entryPoints: ["src/app.tsx"],
  bundle: true,
  outfile: output("app.js"),
  define,
  format: "iife",
  target: ["chrome63"],
  jsx: "automatic",
  jsxImportSource: "preact",
  minify: true,
  external: ["./fonts/*"],
  legalComments: "eof",
  plugins: [...testKeyPlugin, ...licenceConfigPlugin],
  metafile: true,
}).then(async (result) => {
  await writeFile(
    output("build-meta.json"),
    JSON.stringify(result.metafile, null, 2),
  );
});
await mkdir(output("fonts"), { recursive: true });
for (const weight of ["Regular", "Semibold", "Bold"])
  await cp(
    `../../assets/fonts/SourceSans3-${weight}.ttf`,
    output(`fonts/SourceSans3-${weight}.ttf`),
  );
// Match the SVG bytes in the published TV packages on every build host.
for (const name of ["d7.svg", "d7-dark.svg"]) {
  const logo = await readFile(`../../assets/${name}`, "utf8");
  await writeFile(output(name), logo.replace(/\r?\n/g, "\r\n"));
}
await cp("../../ios/Resources/Playback.mp4", output("test-video.mp4"));
await cp("../../assets/icon.png", output("icon.png"));
await cp("../../assets/fonts/LICENSE.md", output("FONT-LICENSE.md"));
await cp("node_modules/preact/LICENSE", output("PREACT-LICENSE.txt"));
await writeFile(
  output("config.xml"),
  (await readFile("tizen/config.xml", "utf8")).replace('required_version="6.5"',legacy?'required_version="5.0"':'required_version="6.5"').replace(
    "__VERSION__",
    pkg.version,
  ),
);
const html = '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=1920,initial-scale=1"><meta name="application-name" content="Dado Player"><title>Dado Player</title><link id="packaged-css" rel="stylesheet" href="app.css"></head><body><div id="app"></div><script src="boot.js"></script></body></html>';
await writeFile(output('index.html'), html);
const fingerprint = createHash('sha256').update(html).update(legacy ? 'legacy' : 'modern');
const bootSource = amazonStore ? 'src/amazon-boot.ts' : 'src/boot.ts';
for (const name of [bootSource,'src/update-format.ts','tizen/update-key.json','tizen/config.xml',
  'dist/d7.svg','dist/d7-dark.svg','dist/test-video.mp4','dist/icon.png',
  ...['Regular', 'Semibold', 'Bold'].map(weight => `dist/fonts/SourceSans3-${weight}.ttf`)]) {
  const content = await readFile(name.startsWith('dist/') ? output(name.slice(5)) : name);
  // Packages before build 82 cannot show trailers. They still take every web update.
  const stable = /\.(ts|json|xml)$/.test(name) ? content.toString('utf8').replace(/\r\n/g, '\n')
    .replace(/ *<tizen:allow-navigation>.*<\/tizen:allow-navigation>\n/, '') : content;
  fingerprint.update(name).update(createHash('sha256').update(stable).digest());
}
const installed = { version: release.version, build: release.tizenBuild,
  variant: legacy ? 'legacy' : 'modern', compatibility: fingerprint.digest('hex') };
await build({entryPoints:[bootSource], bundle:true, outfile:output('boot.js'), format:'iife',
  target:["chrome63"], minify:true, plugins:testKeyPlugin, define:{...define, INSTALLED:JSON.stringify(installed)}});
await writeFile(
  output("version.json"),
  JSON.stringify(
    {
      name: "Dado Player",
      version: pkg.version,
      releaseVersion: pkg.releaseVersion,
      platform: "Samsung Tizen",
      minimumTizen: legacy ? "5.0" : "6.5",
      browserTarget: "chrome63",
      licenseTestBuild: !!testConfig,
      ...(amazonStore ? {amazonStore:true} : {}),
      update: installed,
    },
    null,
    2,
  ),
);
console.log(`Dado Player ${amazonStore ? 'Fire TV' : 'Tizen'} ${pkg.releaseVersion}: ${out}`);
