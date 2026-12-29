// Finds giveaways using public feeds. No login needed here.
import { norm } from './db.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const grab = async url => {
  const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${new URL(url).host}`);
  return r;
};
const decode = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&quot;/g, '"').replace(/&#x27;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function parseEpic(json, at = Date.now()) {
  return json.data.Catalog.searchStore.elements.flatMap(e => {
    const live = (e.promotions?.promotionalOffers ?? []).flatMap(p => p.promotionalOffers).find(p =>
      p.discountSetting?.discountPercentage === 0 && Date.parse(p.startDate) <= at && at < Date.parse(p.endDate));
    if (!live || e.price?.totalPrice?.discountPrice !== 0) return [];
    const slug = (e.offerMappings?.[0]?.pageSlug || e.catalogNs?.mappings?.[0]?.pageSlug || e.productSlug || e.urlSlug || '')
      .replace(/\/home$/, '');
    const kind = e.categories?.some(c => c.path === 'bundles') ? 'bundles' : 'p';
    return [{
      store: 'Epic', title: e.title, mode: 'alert', ends: live.endDate,
      url: `https://store.epicgames.com/en-US/${kind}/${slug}`,
      image: e.keyImages?.find(i => /Wide|Landscape/.test(i.type))?.url ?? null,
      worth: e.price.totalPrice.originalPrice ? e.price.totalPrice.fmtPrice?.originalPrice ?? null : null,
    }];
  });
}

export function parseSteam(json) {
  return json.results_html.split(/(?=<a href="https:\/\/store\.steampowered\.com\/)/).flatMap(row => {
    const url = row.match(/^<a href="(https:\/\/store\.steampowered\.com\/(?:app|sub|bundle)\/\d+)/)?.[1];
    // Free-to-keep means a paid game at -100%. Free-to-play games carry no discount.
    if (!url || !/data-discount="100"/.test(row)) return [];
    return [{
      store: 'Steam', mode: 'auto', url, ends: null,
      title: decode(row.match(/class="title">([^<]+)/)?.[1] ?? url),
      image: row.match(/<img src="([^"]+)"/)?.[1] ?? null,
      worth: row.match(/discount_original_price">([^<]+)/)?.[1] ?? null,
    }];
  });
}

export function parseGog(html) {
  if (!/<[^>]+id="giveaway"/.test(html)) return [];
  const title = html.match(/Claim ([^<>{}]{1,120}?) and don(?:'|’|&#39;|&#x27;)t miss/)?.[1];
  return [{ store: 'GOG', mode: 'auto', title: title ? decode(title) : 'GOG giveaway',
    url: 'https://www.gog.com/en#giveaway', image: null, worth: null, ends: null }];
}

const NOT_KEEPS = /\b(free weekend|play ?test|beta|demo|trial|free to play)\b/i;
export function parseGamerPower(list) {
  return list.filter(g => g.type === 'Game' && g.status === 'Active' && !NOT_KEEPS.test(g.title)).map(g => {
    const p = g.platforms, label = g.title.match(/\(([^()]+)\)[^()]*$/)?.[1] ?? '';
    const store = /Epic/.test(p) ? 'Epic' : /Steam/.test(p) ? 'Steam' : /GOG/.test(p) ? 'GOG'
      : /Itch/i.test(p) ? 'itch.io' : label || p.split(', ')[0];
    // Epic shows automated browsers a human check, so those are claimed by hand.
    // Key drops and mobile-only games can't be claimed from a store page on a PC.
    const auto = ['Steam', 'GOG'].includes(store) && /\bPC\b/.test(p) && !/\bkey\b/i.test(g.title);
    return {
      platforms: [/\bPC\b/.test(p) && 'PC', /Android|iOS/.test(p) && 'Phone', /\bVR\b/.test(p) && 'VR'].filter(Boolean).join(', ') || p,
      store, mode: auto ? 'auto' : 'alert', url: g.open_giveaway_url, image: g.thumbnail,
      title: g.title.replace(/\s*(Steam )?(Key )?Giveaway\s*$/i, '').replace(/\s*\([^()]*\)\s*$/, '').trim(),
      worth: g.worth === 'N/A' ? null : g.worth,
      ends: g.end_date === 'N/A' ? null : g.end_date.replace(' ', 'T') + 'Z',
    };
  });
}

/** Earlier lists win, so the stores' own feeds beat GamerPower. */
export function merge(lists) {
  const out = new Map();
  for (const o of lists.flat()) {
    const key = `${o.store}:${norm(o.title)}`;
    if (!out.has(key)) out.set(key, { key, ...o });
  }
  return [...out.values()];
}

export async function findOffers(country) {
  const jobs = {
    Epic: async () => parseEpic(await (await grab(`https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=${country}&allowCountries=${country}`)).json()),
    Steam: async () => parseSteam(await (await grab(`https://store.steampowered.com/search/results/?query&start=0&count=50&maxprice=free&specials=1&infinite=1&l=english&cc=${country.toLowerCase()}`)).json()),
    GOG: async () => parseGog(await (await grab('https://www.gog.com/en')).text()),
    GamerPower: async () => parseGamerPower(await (await grab('https://www.gamerpower.com/api/giveaways')).json()),
  };
  const errors = {};
  const lists = await Promise.all(Object.entries(jobs).map(([name, f]) => f().catch(e => { errors[name] = e.message; return []; })));
  return { offers: merge(lists), errors };
}
