import { maxEnvelope, readSlot, saveSlot, verifyBundle, type SignedBundle } from './update-format';

const previousStorage = 'dado.tv-previous-update.v1';
const automaticHoldStorage = 'dado.tv-automatic-update-hold.v1';
const repo = 'https://api.github.com/repos/tariktech7/dado-player';
export type CheckResult = 'current' | 'ready' | 'reinstall' | 'unavailable' | 'blocked';
export type PublishedVersion = { tag: string; url: string };
export type SignedVersion = { name: string; ref: string };

export async function stageUpdate(automatic = false, ref = 'tizen-updates', enabled?: () => boolean): Promise<CheckResult> {
  const boot = window.dadoTvBoot;
  if (!boot) return 'unavailable';
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      fetch(`${repo}/contents/dado-tizen-${boot.installed.variant}.json?ref=${encodeURIComponent(ref)}`, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
        redirect: 'error',
        signal: controller?.signal,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller?.abort();
          reject(new Error('Update request timed out'));
        }, 20_000);
      }),
    ]);
    if (response.status === 404 || response.status === 401 || response.status === 403) return 'unavailable';
    if (!response.ok) throw new Error('Update request failed');
    const file = await response.json() as { encoding: string; content: string; size: number };
    if (file.encoding !== 'base64' || file.size < 1 || file.size > maxEnvelope ||
        typeof file.content !== 'string' || file.content.length > maxEnvelope * 1.5) throw new Error('Invalid update size');
    const bytes = Uint8Array.from(atob(file.content), c => c.charCodeAt(0));
    if (bytes.length !== file.size) throw new Error('Incomplete update');
    const signed = JSON.parse(new TextDecoder().decode(bytes)) as SignedBundle;
    const bundle = await verifyBundle(signed);
    if (bundle.variant !== boot.installed.variant) throw new Error('Incorrect TV profile');
    const historical = ref !== 'tizen-updates';
    if (bundle.build === boot.running.build || (!historical && bundle.build < boot.running.build)) return 'current';
    if (bundle.build <= boot.installed.build) return 'reinstall';
    if (automatic && bundle.build <= Number(localStorage.getItem(automaticHoldStorage) || 0)) return 'current';
    if (bundle.compatibility !== boot.installed.compatibility) return 'reinstall';
    const slot = readSlot();
    const blocked = slot.blocked;
    if (blocked && bundle.build <= blocked) return 'blocked';
    if (automatic && enabled && !enabled()) return 'current';
    if (boot.fromUpdate && slot.bundle) {
      localStorage.setItem(previousStorage, JSON.stringify({ forBuild: bundle.build, bundle: slot.bundle }));
    } else {
      localStorage.removeItem(previousStorage);
    }
    if (bundle.build < boot.running.build) localStorage.setItem(automaticHoldStorage, String(boot.running.build));
    saveSlot({ bundle: signed, blocked });
    return 'ready';
  } finally {
    clearTimeout(timer);
  }
}

async function pages<T>(resource: string, query = ''): Promise<T[]> {
  const entries: T[] = [];
  for (let page = 1; ; page++) {
    const response = await fetch(`${repo}/${resource}?per_page=100&page=${page}${query}`, {cache:'no-store'});
    if (!response.ok) throw new Error('Versionsliste konnte nicht geladen werden.');
    const batch = await response.json() as T[];
    entries.push(...batch);
    if (batch.length < 100) return entries;
  }
}

export async function publishedVersions(platform: 'samsung' | 'google' | 'lg'): Promise<PublishedVersion[]> {
  type Release = {tag_name: string; draft: boolean; html_url: string; assets: {name: string}[]};
  const releases = await pages<Release>('releases');
  const tizen = window.dadoTvBoot?.installed.variant === 'legacy' ? /^Dado-Player-Tizen5-.*\.wgt$/i : /^Dado-Player-Tizen-.*\.wgt$/i;
  const asset = platform === 'google' ? /^Dado-Player-Google-TV\.apk$/i : platform === 'lg' ? /^Dado-Player-LG-TV\.ipk$/i : tizen;
  return releases.filter(item => !item.draft && item.assets.some(file => asset.test(file.name)) &&
    item.html_url.startsWith('https://github.com/tariktech7/dado-player/releases/tag/'))
    .map(item => ({tag:item.tag_name, url:item.html_url}));
}

export async function signedVersions(): Promise<SignedVersion[]> {
  type Commit = {sha: string; commit: {message: string}};
  const versions: SignedVersion[] = [];
  for (const item of await pages<Commit>('commits', '&sha=tizen-updates')) {
    const label = /^Tizen ([\d.]+) build (\d+)$/.exec(item.commit.message.trim());
    if (label && /^[a-f0-9]{40}$/.test(item.sha) && Number(label[2]) > (window.dadoTvBoot?.installed.build ?? 0))
      versions.push({name:`${label[1]} · Build ${label[2]}`, ref:item.sha});
  }
  return versions;
}

export async function restorePrevious(): Promise<boolean> {
  const boot = window.dadoTvBoot;
  if (!boot?.fromUpdate) return false;

  const { blocked } = readSlot();
  let previous: SignedBundle | undefined;
  try {
    const saved = JSON.parse(localStorage.getItem(previousStorage) || 'null');
    if (saved?.forBuild === boot.running.build) {
      const bundle = await verifyBundle(saved.bundle);
      if (bundle.variant === boot.installed.variant &&
          bundle.compatibility === boot.installed.compatibility &&
          bundle.build > Math.max(boot.installed.build, blocked || 0) &&
          bundle.build < boot.running.build) previous = saved.bundle;
    }
  } catch { /* A missing or invalid backup falls back to the signed installed package. */ }
  saveSlot({ bundle: previous, blocked });
  localStorage.setItem(automaticHoldStorage, String(boot.running.build));
  return true;
}
