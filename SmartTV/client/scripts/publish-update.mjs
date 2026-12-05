import { createPublicKey, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';

const directory = resolve(process.argv[2] || '../../Releases/Tizen-Updates');
const release = JSON.parse(await readFile('../../release.json', 'utf8'));
const publicVersion = release.revision ? `${release.version}.${release.revision}` : release.version;
const key = createPublicKey({ key: JSON.parse(await readFile('tizen/update-key.json', 'utf8')), format: 'jwk' });
function git(args, input) {
  const result = spawnSync('git', args, { input, encoding: 'utf8', maxBuffer: 2_000_000 });
  if (result.status !== 0) throw new Error(result.stderr || `Git failed: ${args[0]}`);
  return result.stdout.trim();
}

const entries = [];
for (const variant of ['legacy', 'modern']) {
  const name = `dado-tizen-${variant}.json`;
  const path = join(directory, name);
  const bytes = await readFile(path);
  if (bytes.length > 900_000) throw new Error(`Too large: ${name}`);
  const envelope = JSON.parse(bytes);
  const bundle = JSON.parse(envelope.payload);
  if (bundle.variant !== variant || bundle.version !== release.version || bundle.build !== release.tizenBuild ||
      bundle.channel !== release.channel ||
      !verify('sha256', Buffer.from('Dado Player Tizen update v1\n' + envelope.payload),
        { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(envelope.signature, 'base64url'))) {
    throw new Error(`Failed verification: ${name}`);
  }
  entries.push({name, bytes, build: bundle.build, blob: git(['hash-object', '-w', '--', path])});
}
const tree = git(['mktree'], entries.map(({blob, name}) => `100644 blob ${blob}\t${name}\n`).join(''));
const refs = ['refs/heads/tizen-updates'];
if (release.channel === 'stable') refs.unshift('refs/heads/tizen-updates-stable');
const updates = refs.flatMap(ref => {
  const remote = git(['ls-remote', 'origin', ref]);
  const parent = remote ? remote.split(/\s/)[0] : null;
  if (parent) git(['fetch', '--no-tags', 'origin', ref]);
  if (parent) for (const {name, bytes, build} of entries) {
    const previous = git(['show', `${parent}:${name}`]);
    const old = JSON.parse(JSON.parse(previous).payload);
    if (old.build >= build && previous !== bytes.toString('utf8').trim()) {
      throw new Error(`Increase tizenBuild before replacing ${name}`);
    }
  }
  if (parent && tree === git(['rev-parse', `${parent}^{tree}`])) return [];
  const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m',
    `Tizen ${publicVersion} build ${release.tizenBuild} (${release.channel})`]);
  return [{ref, commit}];
});
if (updates.length) {
  git(['push', '--atomic', 'origin', ...updates.map(({commit, ref}) => `${commit}:${ref}`)]);
  for (const {ref, commit} of updates) {
    if (!git(['ls-remote', 'origin', ref]).startsWith(commit + '\t')) throw new Error('Update branch verification failed');
    console.log(`Published both TV profiles at ${commit} on ${ref}`);
  }
} else {
  console.log('The signed bundles are already published.');
}
