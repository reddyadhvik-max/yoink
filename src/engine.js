import { db, get, set, settings, now, log, norm, addToLibrary, replaceLibrary } from './db.js';
import { findOffers } from './sources.js';
import { withBrowser } from './browser.js';
import { STORES, epicLibrary, NeedsYou, NotLoggedIn } from './stores.js';
import { lookUp } from './info.js';
import { checkUpdates } from './updates.js';
import { notify } from './notify.js';

const HOUR = 3600_000;
export const accounts = () => get('accounts', {});
const setAccount = (store, v) => set('accounts', { ...accounts(), [store]: v });
/** Says so once, and only if the store was connected before. */
export async function signedOut(store) {
  const was = accounts()[store]?.user;
  setAccount(store, { user: null });
  if (!was) return;
  log('login', store, null, 'Signed out');
  await notify(`${store} signed you out`, 'Open Yoink, go to Setup and log in again to keep claiming.');
}
const mark = (key, status, note = null) =>
  db.prepare('UPDATE offers SET status = ?, note = ?, updated_at = ? WHERE key = ?').run(status, note, now(), key);

/** Save what the feeds returned. Gives back the offers not seen before. */
export function record(offers, errors) {
  const fresh = [];
  const find = db.prepare('SELECT * FROM offers WHERE key = ?');
  const inLibrary = db.prepare('SELECT 1 FROM library WHERE store = ? AND norm = ?');
  for (const o of offers) {
    const old = find.get(o.key);
    const status = inLibrary.get(o.store, norm(o.title)) ? 'owned' : 'new';
    if (!old) {
      db.prepare(`INSERT INTO offers (key, store, title, url, image, worth, ends, mode, status, found_at, updated_at, platforms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(o.key, o.store, o.title, o.url, o.image ?? null, o.worth ?? null, o.ends ?? null, o.mode, status, now(), now(), o.platforms ?? 'PC');
    } else {
      db.prepare('UPDATE offers SET url = ?, image = ?, worth = ?, ends = ?, mode = ?, platforms = ? WHERE key = ?')
        .run(o.url, o.image ?? null, o.worth ?? null, o.ends ?? null, o.mode, o.platforms ?? 'PC', o.key);
      // Claimed by hand since the last look.
      if (status === 'owned' && ['new', 'needs_you'].includes(old.status)) mark(o.key, 'owned');
      if (old.status !== 'gone') continue;
      db.prepare('UPDATE offers SET status = ?, attempts = 0, next_try = 0, note = NULL, updated_at = ? WHERE key = ?').run(status, now(), o.key);
    }
    if (status === 'new') fresh.push(o);
  }
  // Only call something over when every feed answered; an outage isn't an ending.
  if (!Object.keys(errors).length) {
    const live = new Set(offers.map(o => o.key));
    for (const r of db.prepare("SELECT key FROM offers WHERE status IN ('new', 'needs_you', 'dismissed')").all()) if (!live.has(r.key)) mark(r.key, 'gone');
  }
  return fresh;
}

export const claimable = () => db.prepare("SELECT * FROM offers WHERE status = 'new' AND mode = 'auto' AND next_try <= ?")
  .all(Date.now()).filter(o => accounts()[o.store]?.user);

export async function claimAll(offers, page) {
  for (const o of offers) {
    if (!accounts()[o.store]?.user) continue;
    state.doing = `Claiming ${o.title} on ${o.store}. Leave the Edge window open.`;
    try {
      const result = await STORES[o.store].claim(page, o);
      mark(o.key, result);
      const known = db.prepare('SELECT 1 FROM library WHERE store = ? AND norm = ?').get(o.store, norm(o.title));
      if (!known) addToLibrary(o.store, `yoink:${norm(o.title)}`, o.title, result === 'claimed' ? now() : null, result === 'claimed' ? 1 : 0);
      log(result, o.store, o.title);
      if (result === 'claimed') await notify(`Yoinked ${o.title}`, `It's in your ${o.store} library for good.${o.worth ? ` Normally ${o.worth}.` : ''}`, { url: o.url, image: o.image });
    } catch (e) {
      if (e instanceof NotLoggedIn) {
        await signedOut(o.store);
        continue;
      }
      if (/has been closed/.test(e.message)) {
        // The window was shut, which says nothing about the games. Leave them all for later.
        db.prepare("UPDATE offers SET next_try = ? WHERE mode = 'auto' AND status = 'new'").run(Date.now() + HOUR);
        log('failed', o.store, o.title, 'The Edge window was closed before Yoink finished. Trying again in an hour, or when you press Check now');
        return;
      }
      const note = e.message.split('\n')[0], attempts = o.attempts + 1;
      const giveUp = e instanceof NeedsYou || attempts >= 3;
      db.prepare('UPDATE offers SET attempts = ?, next_try = ? WHERE key = ?').run(attempts, Date.now() + attempts * HOUR, o.key);
      mark(o.key, giveUp ? 'needs_you' : 'new', note);
      log('failed', o.store, o.title, note);
      if (giveUp) await notify(`Couldn't claim ${o.title}`, `${note}. Claim it yourself on ${o.store}: ${o.url}`, { url: o.url });
    }
  }
}

export async function syncLibraries(stores = Object.keys(STORES)) {
  await withBrowser(async page => {
    for (const s of stores) {
      try {
        const user = await STORES[s].account(page);
        if (!user) { await signedOut(s); continue; }
        setAccount(s, { user });
        const games = await STORES[s].library(page);
        replaceLibrary(s, games);
        log('synced', s, null, `${games.length} games`);
      } catch (e) { log('failed', s, null, `Library sync: ${e.message.split('\n')[0]}`); }
    }
  });
  set('lastSync', Date.now());
}

let looking = false;
/** Runs beside the main loop so a slow lookup never delays a claim. */
export async function learn() {
  if (looking) return;
  looking = true;
  try {
    await lookUp(db.prepare("SELECT title FROM offers WHERE status != 'gone' UNION SELECT title FROM library").all().map(r => r.title));
  } catch (e) { log('failed', null, null, `Player info: ${e.message.split('\n')[0]}`); } finally { looking = false; }
}

export const state = { busy: false, doing: null, lastCheck: null, errors: {} };
export async function tick(retryNow = false) {
  if (state.busy) return;
  if (retryNow) db.exec("UPDATE offers SET next_try = 0 WHERE status = 'new'");
  state.busy = true;
  try {
    await epicLibrary().then(g => replaceLibrary('Epic', g), e => { if (e.code !== 'ENOENT') log('failed', 'Epic', null, `Game list: ${e.message}`); });
    const { offers, errors } = await findOffers(settings().country);
    Object.assign(state, { errors, lastCheck: now() });
    for (const [s, e] of Object.entries(errors)) log('failed', s, null, `Giveaway check: ${e}`);
    const fresh = record(offers, errors);
    fresh.forEach(o => log('found', o.store, o.title));

    // One message per round, however many games turned up.
    const auto = settings().autoClaim;
    const handled = o => auto && o.mode === 'auto' && accounts()[o.store]?.user;
    const manual = fresh.filter(o => !handled(o));
    if (manual.length) await notify(manual.length === 1 ? `Free on ${manual[0].store}: ${manual[0].title}` : `${manual.length} free games to grab`,
      manual.slice(0, 20).map(o => `[${o.title}](${o.url}) on ${o.store}`).join('\n') + (manual.length > 20 ? `\nand ${manual.length - 20} more in Yoink` : ''));

    if (auto && claimable().length) await withBrowser(page => claimAll(claimable(), page));
    const connected = Object.keys(STORES).filter(s => accounts()[s]?.user);
    if (connected.length && Date.now() - get('lastSync', 0) > 24 * HOUR) await syncLibraries(connected);
  } catch (e) { log('failed', null, null, e.message.split('\n')[0]); } finally { state.busy = false; state.doing = null; }
  learn();
  checkUpdates().catch(e => console.error(e.message)); // offline is fine, it tries again next round
}
