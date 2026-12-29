// Single-player or multiplayer, and how many can play. Player counts come from
// PCGamingWiki, modes from Steam. Each title is looked up once and then kept.
import { db, norm, now } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS info (norm TEXT PRIMARY KEY, appid INTEGER, kind TEXT, coop INTEGER, versus INTEGER,
  online INTEGER, lan INTEGER, local INTEGER, checked_at TEXT)`);

const sleep = ms => new Promise(r => setTimeout(r, ms));
const json = async url => {
  const r = await fetch(url, { headers: { 'user-agent': 'Yoink/0.1 (personal game library tool)' }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${new URL(url).host}`);
  return r.json();
};
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Read the multiplayer table of a PCGamingWiki article. "hackable" means unofficial, so it doesn't count. */
export function parseWiki(text) {
  const field = n => text.match(new RegExp(`\\|\\s*${n}[^\\S\\n]*=[^\\S\\n]*([^\\n]*)`, 'i'))?.[1].trim() ?? '';
  const out = { appid: Number(field('steam appid').match(/^\d+/)?.[0]) || null, coop: false, versus: false };
  for (const [key, name] of [['online', 'online play'], ['lan', 'lan play'], ['local', 'local play']]) {
    if (!/^true/i.test(field(name))) { out[key] = null; continue; }
    // 0 stands for "supported, number not known".
    out[key] = Math.max(0, ...(field(`${name} players`).replace(/<ref.*|\{\{.*/i, '').match(/\d+/g) ?? []).map(Number));
    out.coop ||= /co-?op/i.test(field(`${name} modes`));
    out.versus ||= /versus/i.test(field(`${name} modes`));
  }
  return out;
}

const COOP = [9, 38, 39, 48], VERSUS = [36, 37, 47, 49], MULTI = [1, 20, 24, 27, ...COOP, ...VERSUS];
/** Merge both sources. Without evidence either way the answer is "unknown", never a guess. */
export function decide(wiki, cats) {
  const has = ids => !!cats?.some(c => ids.includes(c));
  const w = wiki ?? { online: null, lan: null, local: null };
  const multi = has(MULTI) || [w.online, w.lan, w.local].some(v => v !== null);
  return { kind: multi ? 'multi' : cats?.includes(2) ? 'single' : 'unknown',
    coop: !!(w.coop || has(COOP)), versus: !!(w.versus || has(VERSUS)), online: w.online, lan: w.lan, local: w.local };
}

/** Look up titles not seen before; unknown ones get another try after 30 days. */
export async function lookUp(titles) {
  const stale = new Date(Date.now() - 30 * 86400_000).toISOString();
  const seen = new Set(db.prepare("SELECT norm FROM info WHERE kind != 'unknown' OR checked_at > ?").all(stale).map(r => r.norm));
  const todo = [...new Map(titles.map(t => [norm(t), t.replace(/[™®©]/g, '').trim()])).entries()].filter(([n]) => n && !seen.has(n)).slice(0, 400);
  const wiki = new Map(), apps = new Map(), cats = new Map();
  for (const part of chunks(todo, 40)) {
    const q = new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1',
      format: 'json', formatversion: '2', titles: part.map(([, t]) => t.replace(/[|#<>[\]{}]/g, ' ')).join('|') });
    const j = await json(`https://www.pcgamingwiki.com/w/api.php?${q}`);
    const alias = new Map([...(j.query?.normalized ?? []), ...(j.query?.redirects ?? [])].map(r => [r.from, r.to]));
    const pages = new Map((j.query?.pages ?? []).filter(p => !p.missing).map(p => [p.title, p.revisions?.[0]?.slots?.main?.content ?? '']));
    for (const [n, t] of part) {
      let name = t; for (let i = 0; i < 3 && alias.has(name); i++) name = alias.get(name);
      if (pages.has(name)) { const w = parseWiki(pages.get(name)); wiki.set(n, w); if (w.appid) apps.set(n, w.appid); }
    }
    await sleep(1000);
  }
  for (const [n, t] of todo.filter(([n]) => !apps.has(n))) {
    const j = await json(`https://store.steampowered.com/api/storesearch/?l=english&cc=US&term=${encodeURIComponent(t)}`).catch(() => null);
    const hit = j?.items?.find(i => i.type === 'app' && norm(i.name) === n);
    if (hit) apps.set(n, hit.id);
    await sleep(700);
  }
  for (const part of chunks([...new Set(apps.values())], 50)) {
    const input = { ids: part.map(appid => ({ appid })), context: { language: 'english', country_code: 'US' }, data_request: { include_basic_info: true } };
    const j = await json(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
    for (const i of j.response?.store_items ?? []) if (i.categories) cats.set(i.appid, i.categories.supported_player_categoryids ?? []);
  }
  const put = db.prepare('INSERT OR REPLACE INTO info VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const [n] of todo) {
    const d = decide(wiki.get(n), cats.get(apps.get(n)));
    put.run(n, apps.get(n) ?? null, d.kind, +d.coop, +d.versus, d.online, d.lan, d.local, now());
  }
  return todo.length;
}
