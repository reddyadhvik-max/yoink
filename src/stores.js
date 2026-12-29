// What Yoink does inside each store: check login, read the library, claim one offer.
// claim() returns 'claimed' or 'owned', and throws for anything else.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { norm } from './db.js';

const CATALOG = path.join(process.env.ProgramData ?? 'C:/ProgramData', 'Epic/EpicGamesLauncher/Data/Catalog/catcache.bin');
/** Games only: no add-ons, engine assets or tools. One entry per title. */
export function parseEpicCatalog(raw) {
  const games = new Map();
  for (const i of JSON.parse(Buffer.from(raw, 'base64').toString('utf8'))) {
    const kinds = (i.categories ?? []).map(c => c.path);
    if (!i.title || !kinds.includes('games') || kinds.some(k => k.startsWith('addons')) || i.mainGameItem?.id) continue;
    const g = games.get(norm(i.title)) ?? { id: i.id, title: i.title.trim(), acquired: null, on: new Set() };
    for (const p of (i.releaseInfo ?? []).flatMap(r => r.platform ?? [])) g.on.add(/android|ios/i.test(p) ? 'Phone' : 'PC');
    games.set(norm(i.title), g);
  }
  return [...games.values()].map(({ on, ...g }) => ({ ...g, platforms: [...on].sort().join(', ') || 'PC' }));
}

export class NeedsYou extends Error {}
export class NotLoggedIn extends Error {}

const readJson = async (page, url) => {
  const r = await page.context().request.get(url);
  if (!r.ok()) throw new Error(`HTTP ${r.status()} from ${new URL(url).host}`);
  return r.json();
};

function onHost(page, host) {
  const u = new URL(page.url());
  if (u.protocol !== 'https:' || u.hostname !== host) throw new NeedsYou(`The link led to ${u.hostname}, not ${host}`);
}

/** Steam puts the signed-in user on every store page. */
async function steamUser(page) {
  await page.goto('https://store.steampowered.com/', { waitUntil: 'domcontentloaded' });
  const el = page.locator('#application_config');
  await el.waitFor({ state: 'attached' });
  const read = async name => JSON.parse(await el.getAttribute(name) || '{}');
  const info = await read('data-userinfo');
  return info.logged_in ? { id: info.steamid, name: info.account_name } : null;
}
const Steam = {
  async account(page) {
    const u = await steamUser(page);
    return u && (u.name || u.id || 'your Steam account');
  },
  async library(page) {
    await page.goto('https://steamcommunity.com/my/games/?tab=all', { waitUntil: 'domcontentloaded' });
    const games = await page.evaluate(() => JSON.parse(window.SSR.renderContext.queryData).queries
      .find(q => q.queryKey[0] === 'OwnedGames')?.state.data);
    if (!Array.isArray(games)) throw new Error('Steam library came back in an unknown format');
    return games.map(g => ({ id: g.appid, title: g.name || `App ${g.appid}`, acquired: null }));
  },
  async claim(page, offer) {
    if (!await this.account(page)) throw new NotLoggedIn();
    await page.context().addCookies([
      { name: 'birthtime', value: '631152001', domain: 'store.steampowered.com', path: '/' },
      { name: 'wants_mature_content', value: '1', domain: 'store.steampowered.com', path: '/' }]);
    const open = async () => {
      const u = new URL(offer.url);
      if (u.hostname === 'store.steampowered.com') u.searchParams.set('l', 'english');
      await page.goto(u.href, { waitUntil: 'domcontentloaded' });
      await page.waitForURL(x => x.hostname === 'store.steampowered.com').catch(() => {});
      onHost(page, 'store.steampowered.com');
    };
    const owned = () => page.locator('.game_area_already_owned').first().isVisible();
    await open();
    if (await owned()) return 'owned';
    const box = page.locator('.game_area_purchase_game')
      .filter({ has: page.locator('.discount_pct', { hasText: '-100%' }) })
      .filter({ has: page.getByText('Add to Account', { exact: true }) }).first();
    if (!await box.isVisible()) throw new NeedsYou('No free-to-keep "Add to Account" button on the Steam page');
    await box.getByText('Add to Account', { exact: true }).first().click();
    await page.waitForTimeout(5000);
    await open();
    if (!await owned()) throw new Error("Steam doesn't show the game as owned after claiming");
    return 'claimed';
  },
};

const GOG = {
  async account(page) {
    const j = await readJson(page, 'https://www.gog.com/userData.json');
    return j.isLoggedIn ? j.username || 'your GOG account' : null;
  },
  async library(page) {
    const games = [];
    for (let n = 1, total = 1; n <= total; n++) {
      const j = await readJson(page, `https://www.gog.com/account/getFilteredProducts?mediaType=1&page=${n}`);
      if (!Array.isArray(j.products)) throw new Error('GOG library came back in an unknown format');
      total = j.totalPages;
      games.push(...j.products.map(p => ({ id: p.id, title: p.title, acquired: null })));
    }
    return games;
  },
  async claim(page) {
    if (!await this.account(page)) throw new NotLoggedIn();
    // GOG's own giveaway link. It can only ever add the current giveaway.
    await page.goto('https://www.gog.com/giveaway/claim');
    const body = (await page.locator('body').innerText()).trim();
    if (body === '{}') return 'claimed';
    if (/already claimed/i.test(body)) return 'owned';
    throw new NeedsYou(`GOG answered: ${body.slice(0, 120)}`);
  },
};

/** Epic needs no login here: the launcher already keeps the list on this PC. */
export async function epicLibrary() {
  return parseEpicCatalog(await readFile(CATALOG, 'utf8'));
}

export const STORES = { Steam, GOG };
