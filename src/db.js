import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA = process.env.YOINK_DATA || path.join(ROOT, 'data');
mkdirSync(DATA, { recursive: true });

export const db = new DatabaseSync(path.join(DATA, 'yoink.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS offers (
    key TEXT PRIMARY KEY, store TEXT, title TEXT, url TEXT, image TEXT, worth TEXT, ends TEXT,
    mode TEXT, status TEXT, attempts INTEGER DEFAULT 0, next_try INTEGER DEFAULT 0,
    note TEXT, found_at TEXT, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS library (
    store TEXT, id TEXT, title TEXT, norm TEXT, acquired TEXT, yoinked INTEGER DEFAULT 0,
    PRIMARY KEY (store, id));
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY, at TEXT, kind TEXT, store TEXT, title TEXT, text TEXT);
  CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
`);

for (const t of ['offers', 'library'])
  if (!db.prepare(`PRAGMA table_info(${t})`).all().some(c => c.name === 'platforms')) db.exec(`ALTER TABLE ${t} ADD COLUMN platforms TEXT DEFAULT 'PC'`);

const DEFAULTS = {
  webhook: '',
  country: new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).region || 'US',
  autoClaim: true,
  pollMinutes: 15,
};
export const get = (k, fallback = null) => {
  const r = db.prepare('SELECT v FROM kv WHERE k = ?').get(k);
  return r ? JSON.parse(r.v) : fallback;
};
export const set = (k, v) =>
  db.prepare('INSERT INTO kv VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, JSON.stringify(v));
export const settings = () => ({ ...DEFAULTS, ...get('settings', {}) });

export const now = () => new Date().toISOString();
export const log = (kind, store, title, text) => {
  console.log(`[${new Date().toLocaleString()}] ${kind} ${store || ''} ${title || ''} ${text || ''}`);
  db.prepare('INSERT INTO events (at, kind, store, title, text) VALUES (?, ?, ?, ?, ?)')
    .run(now(), kind, store ?? null, title ?? null, text ?? null);
};

/** Comparable form of a title, used to spot the same game on two stores. */
export const norm = t => t.replace(/[™®©]/g, '').normalize('NFKD').toLowerCase()
  .replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function addToLibrary(store, id, title, acquired, yoinked = 0, platforms = 'PC') {
  db.prepare(`INSERT INTO library (store, id, title, norm, acquired, yoinked, platforms) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(store, id) DO UPDATE SET title = excluded.title, norm = excluded.norm, platforms = excluded.platforms,
      acquired = COALESCE(library.acquired, excluded.acquired), yoinked = MAX(yoinked, excluded.yoinked)`)
    .run(store, String(id), title, norm(title), acquired ?? null, yoinked, platforms);
}

/** Replace a store's list with a fresh one, keeping what Yoink itself claimed. */
export function replaceLibrary(store, games) {
  const mine = new Set(db.prepare('SELECT norm FROM library WHERE store = ? AND yoinked = 1').all(store).map(r => r.norm));
  const old = db.prepare("SELECT * FROM library WHERE store = ? AND (yoinked = 1 OR id LIKE 'yoink:%')").all(store);
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM library WHERE store = ?').run(store);
    for (const g of games) addToLibrary(store, g.id, g.title, g.acquired, mine.has(norm(g.title)) ? 1 : 0, g.platforms);
    const seen = new Set(games.map(g => norm(g.title)));
    for (const o of old) if (!seen.has(o.norm)) addToLibrary(store, o.id, o.title, o.acquired, o.yoinked, o.platforms);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
