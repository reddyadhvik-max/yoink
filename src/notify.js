import { settings } from './db.js';

export const validWebhook = u => /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(u);

/** Set by the desktop shell to show a Windows notification. */
export const desktop = { toast: () => {} };

async function discord(webhook, title, body, { url, image } = {}) {
  const r = await fetch(webhook, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      username: 'Yoink', allowed_mentions: { parse: [] },
      embeds: [{ title: title.slice(0, 250), description: body.slice(0, 4000), color: 0xf2b705,
        ...(url && { url }), ...(image && { thumbnail: { url: image } }) }],
    }),
  });
  if (!r.ok) throw new Error(`Discord answered HTTP ${r.status}`);
}

/** Returns a list of delivery errors; a broken alert never stops a claim. */
export async function notify(title, body, extra) {
  if (process.env.YOINK_QUIET) return [];
  const { webhook } = settings();
  const results = await Promise.allSettled([(async () => desktop.toast(title, body, extra))(), ...(webhook ? [discord(webhook, title, body, extra)] : [])]);
  const errors = results.filter(r => r.status === 'rejected').map(r => r.reason.message.split('\n')[0]);
  errors.forEach(e => console.error('Alert failed:', e));
  return errors;
}
