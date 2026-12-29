import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.env.YOINK_DATA = mkdtempSync(path.join(tmpdir(), 'yoink-'));
process.env.YOINK_QUIET = '1';
const { parseEpic, parseSteam, parseGog, parseGamerPower, merge } = await import('../src/sources.js');
const { db, set, norm, addToLibrary, replaceLibrary } = await import('../src/db.js');
const { parseEpicCatalog, STORES, NeedsYou } = await import('../src/stores.js');
const { record, claimable, claimAll, signedOut, accounts } = await import('../src/engine.js');
const { parseWiki, decide } = await import('../src/info.js');
const { validWebhook } = await import('../src/notify.js');

test('Epic: only live 100% offers', () => {
  const e = (title, pct, price, start, end) => ({ title, productSlug: 'x/home', price: { totalPrice: { discountPrice: price } },
    promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: start, endDate: end, discountSetting: { discountPercentage: pct } }] }] } });
  const got = parseEpic({ data: { Catalog: { searchStore: { elements: [
    e('Live', 0, 0, '2026-01-01', '2026-01-08'), e('Half off', 50, 500, '2026-01-01', '2026-01-08'),
    e('Over', 0, 0, '2025-01-01', '2025-01-08'), { title: 'Mystery', promotions: null }] } } } }, Date.parse('2026-01-03'));
  assert.deepEqual(got.map(o => [o.title, o.url]), [['Live', 'https://store.epicgames.com/en-US/p/x']]);
});

test('Steam: only -100%', () => {
  const row = (id, pct) => `<a href="https://store.steampowered.com/app/${id}/A/?snr=1"><img src="i"><span class="title">Tom &amp; Co</span><div data-discount="${pct}"></div></a>`;
  assert.deepEqual(parseSteam({ results_html: row(1, 80) + row(2, 100) }).map(o => [o.url, o.title]), [['https://store.steampowered.com/app/2', 'Tom & Co']]);
});

test('GOG: styles alone are not a giveaway', () => {
  assert.equal(parseGog('<style>.giveaway{}</style>').length, 0);
  assert.equal(parseGog(`<a id="giveaway"><p>Claim Foo and don't miss the</p></a>`)[0].title, 'Foo');
});

test('GamerPower: keys and mobile games are never auto-claimed', () => {
  const g = (title, platforms, type = 'Game') => ({ title, platforms, type, status: 'Active', worth: 'N/A', end_date: 'N/A', open_giveaway_url: 'https://x' });
  const got = parseGamerPower([g('A (Epic Games) Giveaway', 'PC, Epic Games Store'), g('B (Steam) Key Giveaway', 'PC, Steam'),
    g('C (Mobile) Giveaway', 'Epic Games Store, Android, iOS'), g('D (IndieGala) Giveaway', 'PC, DRM-Free'),
    g('E Free Weekend (Steam) Giveaway', 'PC, Steam'), g('F Pack', 'PC, Steam', 'DLC')]);
  assert.deepEqual(got.map(o => [o.title, o.store, o.mode]),
    [['A', 'Epic', 'alert'], ['B', 'Steam', 'alert'], ['C', 'Epic', 'alert'], ['D', 'IndieGala', 'alert']]);
});

test('offers: no repeats, outages keep them, endings close them, returns reopen them', () => {
  const offers = merge([[{ store: 'Epic', title: 'Foo™', url: 'u1', mode: 'auto' }], [{ store: 'Epic', title: 'foo', url: 'u2', mode: 'auto' }]]);
  assert.equal(offers.length, 1);
  assert.equal(record(offers, {}).length, 1);
  assert.equal(record(offers, {}).length, 0);
  assert.equal(claimable().length, 0, 'not logged in');
  set('accounts', { Epic: { user: 'me' } });
  assert.equal(claimable().length, 1);
  record([], { Epic: 'down' });
  assert.equal(claimable().length, 1);
  record([], {});
  assert.equal(claimable().length, 0);
  assert.equal(record(offers, {}).length, 1);
  addToLibrary('Epic', 1, 'Bar', null);
  assert.equal(record([{ key: 'Epic:bar', store: 'Epic', title: 'Bar', url: 'u', mode: 'auto' }], {}).length, 0, 'already owned');
});

test('library sync keeps the Yoinked mark and merges the store id', () => {
  addToLibrary('GOG', 'yoink:baz', 'Baz', '2026-01-01', 1);
  replaceLibrary('GOG', [{ id: 9, title: 'Baz' }, { id: 10, title: 'Qux' }]);
  const rows = db.prepare("SELECT id, yoinked FROM library WHERE store = 'GOG' ORDER BY title").all().map(r => ({ ...r }));
  assert.deepEqual(rows, [{ id: '9', yoinked: 1 }, { id: '10', yoinked: 0 }]);
  assert.equal(norm('Pokémon® & Co: II'), 'pokemon and co ii');
});

test('player info: official modes only, unknown stays unknown', () => {
  const w = parseWiki('|steam appid = 239140\n|local play = hackable\n|local play players = 4\n|lan play = \n|lan play players = \n|online play = true\n|online play players = 2-4\n|online play modes = Co-op, Versus\n');
  assert.deepEqual(w, { appid: 239140, coop: true, versus: true, online: 4, lan: null, local: null });
  assert.equal(decide(w, null).kind, 'multi');
  assert.equal(decide(parseWiki(''), [2, 22]).kind, 'single');
  assert.equal(decide(null, null).kind, 'unknown');
  assert.equal(decide(null, [2, 38]).coop, true);
});

test('webhook must be Discord', () => {
  assert.ok(validWebhook('https://discord.com/api/webhooks/123/ab-C_d'));
  assert.ok(!validWebhook('https://discord.com.evil.io/api/webhooks/123/abc'));
});

test('claiming: failures are flagged, a success lands in the library', async () => {
  db.exec('DELETE FROM offers');
  set('accounts', { Steam: { user: 'me' } });
  record(['S1', 'S2'].map(t => ({ key: `Steam:${norm(t)}`, store: 'Steam', title: t, url: 'https://x', mode: 'auto' })), {});
  const real = STORES.Steam.claim;
  STORES.Steam.claim = async (_, x) => { if (x.title === 'S2') throw new NeedsYou('odd button'); return 'claimed'; };
  await claimAll(claimable(), null);
  STORES.Steam.claim = real;
  const st = Object.fromEntries(db.prepare('SELECT title, status FROM offers').all().map(r => [r.title, r.status]));
  assert.deepEqual(st, { S1: 'claimed', S2: 'needs_you' });
  assert.equal(db.prepare("SELECT yoinked FROM library WHERE title = 'S1'").get().yoinked, 1);
});

test('a game claimed by hand is noticed on the next look', () => {
  const o = [{ key: 'Epic:hand', store: 'Epic', title: 'Hand', url: 'https://x', mode: 'alert' }];
  record(o, {});
  replaceLibrary('Epic', [{ id: 5, title: 'Hand' }]);
  record(o, {});
  assert.equal(db.prepare("SELECT status FROM offers WHERE key = 'Epic:hand'").get().status, 'owned');
});

test('being signed out is reported once', async () => {
  const count = () => db.prepare("SELECT COUNT(*) n FROM events WHERE kind = 'login' AND store = 'GOG'").get().n;
  set('accounts', { GOG: { user: 'me' } });
  await signedOut('GOG');
  await signedOut('GOG');
  assert.equal(count(), 1);
  assert.equal(accounts().GOG.user, null);
});

test('Epic launcher list: games only, once each', () => {
  const item = (id, title, cats, mainGameItem = {}) => ({ id, title, mainGameItem, categories: cats.map(path => ({ path })) });
  const raw = Buffer.from(JSON.stringify([{ ...item(1, 'Foo', ['games', 'applications']), releaseInfo: [{ platform: ['Windows'] }] }, { ...item(2, 'Foo™', ['public', 'games']), releaseInfo: [{ platform: ['Android'] }] },
    item(3, 'Foo DLC', ['addons', 'games']), item(4, 'Extra', ['games'], { id: 1 }), item(5, 'Engine', ['engines'])])).toString('base64');
  assert.deepEqual(parseEpicCatalog(raw).map(g => [g.title, g.platforms]), [['Foo', 'PC, Phone']]);
});

test('a closed window stops the round without using up attempts', async () => {
  db.exec('DELETE FROM offers');
  set('accounts', { Steam: { user: 'me' } });
  record(['W1', 'W2'].map(t => ({ key: `Steam:${norm(t)}`, store: 'Steam', title: t, url: 'https://x', mode: 'auto' })), {});
  const real = STORES.Steam.claim; let calls = 0;
  STORES.Steam.claim = async () => { calls++; throw new Error('page.goto: Target page, context or browser has been closed'); };
  await claimAll(claimable(), null);
  STORES.Steam.claim = real;
  assert.equal(calls, 1);
  assert.ok(db.prepare('SELECT attempts, status FROM offers').all().every(r => r.attempts === 0 && r.status === 'new'));
});

test('updates: version order, and only real releases of this repo', async () => {
  const { isNewer, parseReleases } = await import('../src/updates.js');
  assert.ok(isNewer('1.10.0', '1.9.9'));
  assert.ok(!isNewer('1.1.0', '1.1.0'));
  assert.ok(!isNewer('1.0.9', '1.1.0'));
  const r = (tag_name, x = {}) => ({ tag_name, html_url: 'https://github.com/reddyadhvik-max/yoink/releases/tag/' + tag_name, body: '**Hi** [x](https://y)', ...x });
  const got = parseReleases([r('v1.0.0'), r('v1.2.0'), r('v2.0.0', { draft: true }), r('v3.0.0', { prerelease: true }), r('beta'), r('v9.0.0', { html_url: 'https://evil.io/' })]);
  assert.deepEqual(got.map(g => g.version), ['1.2.0', '1.0.0']);
  assert.equal(got[0].notes, 'Hi x');
});
