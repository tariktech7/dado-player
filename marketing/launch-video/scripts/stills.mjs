// Rendert Kontrollbilder beider Formate aus einem Bundle und legt Kontaktbögen an.
import { bundle } from '@remotion/bundler';
import { renderStill, selectComposition } from '@remotion/renderer';
import path from 'node:path';
import fs from 'node:fs';

import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, process.argv[2] || 'frames');
const frames = (process.argv[3] || '40,120,170,260,300,380,420,470,540,580,650,700,780,835').split(',').map(Number);
const comps = (process.argv[4] || 'Landscape,Portrait').split(',');
fs.mkdirSync(outDir, { recursive: true });
const serveUrl = await bundle({ entryPoint: path.join(root, 'src/index.ts') });
for (const id of comps) {
  const composition = await selectComposition({ serveUrl, id });
  for (const frame of frames) {
    const output = path.join(outDir, `${id[0]}-${String(frame).padStart(3, '0')}.png`);
    await renderStill({ serveUrl, composition, frame, output, scale: id === 'Portrait' ? 0.5 : 0.5 });
    console.log(output);
  }
}
