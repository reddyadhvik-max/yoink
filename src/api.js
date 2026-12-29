// Everything the window can ask for.
import { db, set, settings, log, now, norm, addToLibrary } from './db.js';
import { state, tick, accounts, syncLibraries } from './engine.js';
import { openWindow, LOGIN } from './browser.js';
import { STORES } from './stores.js';
import { updates, checkUpdates } from './updates.js';
import { notify, validWebhook } from './notify.js';

/** The desktop shell fills this in; it knows how to start with Windows. */
export const autostart = { get: () => false, set: () => {} };
const all = (sql, ...a) => db.prepare(sql).all(...a);
let signingIn = false;

export const overview = () => {
  const { webhook, ...s } = settings();
  return {
    offers: all("SELECT * FROM offers WHERE status != 'gone' ORDER BY ends IS NULL, ends").map(o => ({ ...o, norm: norm(o.title) })),
    library: all('SELECT * FROM library ORDER BY title COLLATE NOCASE'),
    info: Object.fromEntries(all('SELECT * FROM info').map(r => [r.norm, r])),
    events: all("SELECT * FROM events ORDER BY id DESC LIMIT 100"),
    accounts: Object.fromEntries(Object.keys(STORES).map(k => [k, accounts()[k]?.user ?? null])),
    // The webhook is a secret, so the page only learns whether there is one.
    settings: { ...s, hasWebhook: !!webhook, autostart: autostart.get() },
    state: { ...state, signingIn },
    updates: updates(),
  };
};

export const actions = {
  updates: () => checkUpdates(true),
  check: () => { tick(true); },
  login: ({ stores }) => {
    const pick = (stores ?? []).filter(s => Object.hasOwn(LOGIN, s));
    if (!pick.length) throw new Error('Pick a store');
    if (signingIn) throw new Error('A login window is already open');
    signingIn = true;
    const synced = pick.filter(s => s in STORES);
    openWindow(pick.map(s => LOGIN[s])).then(() => synced.length && syncLibraries(synced))
      .then(() => synced.filter(s => !accounts()[s]?.user).forEach(s => log('failed', s, null, 'No login found after the window closed. Try again and tick "Remember me"'))).then(() => tick(true))
      .catch(e => log('failed', null, null, `Login: ${e.message.split('\n')[0]}`)).finally(() => { signingIn = false; });
  },
  sync: () => { syncLibraries().catch(e => log('failed', null, null, e.message)); },
  // A normal window with no automation, where the user is logged in and clicks "Get".
  epic: () => {
    if (signingIn) throw new Error('A Yoink window is already open');
    const urls = all("SELECT url FROM offers WHERE store = 'Epic' AND mode = 'alert' AND status IN ('new', 'needs_you')").map(o => o.url).filter(u => u.startsWith('https://'));
    if (!urls.length) throw new Error('No Epic games to claim');
    signingIn = true;
    openWindow(urls).catch(e => log('failed', 'Epic', null, e.message.split('\n')[0])).finally(() => { signingIn = false; });
  },
  got: ({ key }) => {
    const o = db.prepare("SELECT * FROM offers WHERE key = ? AND status IN ('new', 'needs_you')").get(String(key));
    if (!o) return;
    db.prepare("UPDATE offers SET status = 'owned' WHERE key = ?").run(o.key);
    if (!db.prepare('SELECT 1 FROM library WHERE store = ? AND norm = ?').get(o.store, norm(o.title))) addToLibrary(o.store, `yoink:${norm(o.title)}`, o.title, now(), 0, o.platforms);
    log('owned', o.store, o.title, 'Claimed by hand');
  },
  dismiss: ({ key }) => { db.prepare("UPDATE offers SET status = 'dismissed' WHERE key = ? AND status IN ('new', 'needs_you')").run(String(key)); },
  settings: b => {
    const next = settings();
    if (typeof b.webhook === 'string') {
      if (b.webhook && !validWebhook(b.webhook)) throw new Error("That isn't a Discord webhook URL");
      next.webhook = b.webhook;
    }
    if (typeof b.autoClaim === 'boolean') next.autoClaim = b.autoClaim;
    if (/^[A-Z]{2}$/.test(b.country ?? '')) next.country = b.country;
    set('settings', next);
  },
  test: async () => {
    const errors = await notify('Yoink is working', 'This is what an alert looks like.');
    if (errors.length) throw new Error(errors.join('; '));
  },
  autostart: ({ on }) => autostart.set(!!on),
};
