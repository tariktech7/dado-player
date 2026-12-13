import { createPublicKey, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';

const directory = resolve(process.argv[2] || '../../Releases/Tizen-Updates');
const release = JSON.parse(await readFile('../../release.json', 'utf8'));
const publicVersion = release.revision ? `${release.version}.${release.revision}` : release.version;
const key = createPublicKey({ key: JSON.parse(await readFile('tizen/update-key.json', 'utf8')), format: 'jwk' });
function validSignature(envelope) {
  return verify('sha256', Buffer.from('Dado Player Tizen update v1\n' + envelope.payload),
    { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(envelope.signature, 'base64url'));
}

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
      bundle.channel !== release.channel || !validSignature(envelope)) {
    throw new Error(`Failed verification: ${name}`);
  }
  entries.push({name, payload: envelope.payload, build: bundle.build, blob: git(['hash-object', '-w', '--', path])});
}
const refs = ['refs/heads/tizen-updates'];
if (release.channel === 'stable') refs.unshift('refs/heads/tizen-updates-stable');
const updates = refs.flatMap(ref => {
  const remote = git(['ls-remote', 'origin', ref]);
  const parent = remote ? remote.split(/\s/)[0] : null;
  if (parent) git(['fetch', '--no-tags', 'origin', ref]);
  const treeEntries = entries.map(({name, payload, build, blob}) => {
    if (!parent) return {name, blob};
    const previousRef = `${parent}:${name}`;
    const previous = JSON.parse(git(['show', previousRef]));
    const old = JSON.parse(previous.payload);
    if (old.build < build) return {name, blob};
    if (old.build !== build || previous.payload !== payload || !validSignature(previous)) {
      throw new Error(`Increase tizenBuild before replacing ${name}`);
    }
    // Re-signing identical source creates a new signature. Keep the published bytes.
    return {name, blob: git(['rev-parse', previousRef])};
  });
  const tree = git(['mktree'], treeEntries.map(({blob, name}) => `100644 blob ${blob}\t${name}\n`).join(''));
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
