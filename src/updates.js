// Tells the user when a newer Yoink is on GitHub. It never downloads or installs anything itself.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, get, set, log } from './db.js';
import { notify } from './notify.js';

export const VERSION = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const REPO = 'reddyadhvik-max/yoink';
const EVERY = 6 * 3600_000;

export function isNewer(a, b) {
  const [x, y] = [a, b].map(v => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

/** Keep finished releases with a plain x.y.z version and a link into this repo, newest first. */
export const parseReleases = list => list
  .filter(r => !r.draft && !r.prerelease && /^v?\d+\.\d+\.\d+$/.test(r.tag_name) && r.html_url.startsWith(`https://github.com/${REPO}/releases/`))
  .map(r => ({ version: r.tag_name.replace(/^v/, ''), url: r.html_url, date: r.published_at,
    notes: (r.body ?? '').replace(/\r/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|`|^#+ /gm, '').trim().slice(0, 3000) }))
  .sort((a, b) => isNewer(a.version, b.version) ? -1 : 1);

export function updates() {
  const releases = get('releases', []);
  return { version: VERSION, releases, checked: get('updateCheck', null),
    latest: releases[0] && isNewer(releases[0].version, VERSION) ? releases[0] : null };
}

export async function checkUpdates(force = false) {
  if (!force && Date.now() - get('updateCheck', 0) < EVERY) return;
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=10`,
    { headers: { 'user-agent': 'Yoink', accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`Couldn't check for updates (HTTP ${r.status} from GitHub)`);
  set('releases', parseReleases(await r.json()));
  set('updateCheck', Date.now());
  const { latest } = updates();
  if (latest && get('updateTold') !== latest.version) {
    set('updateTold', latest.version);
    log('update', null, `Yoink ${latest.version}`, 'A new version is out');
    await notify(`Yoink ${latest.version} is out`, 'Open Yoink to see what changed and download it.');
  }
}
