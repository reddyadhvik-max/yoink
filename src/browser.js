// Drives the installed Edge with a profile used only by Yoink.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { DATA } from './db.js';

const PROFILE = path.join(DATA, 'profile');
const EDGE = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean)
  .map(d => path.join(d, 'Microsoft/Edge/Application/msedge.exe')).find(existsSync);

export const LOGIN = {
  Epic: 'https://www.epicgames.com/id/login?redirectUrl=https%3A%2F%2Fstore.epicgames.com%2Fen-US%2F',
  Steam: 'https://store.steampowered.com/login/',
  GOG: 'https://www.gog.com/en##openlogin',
};

let queue = Promise.resolve();
/** The profile can only be open once, so everything using it takes turns. */
const exclusive = fn => {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
};

/** A normal Edge window with no automation attached. Resolves when it is closed. */
export const openWindow = urls => exclusive(() => new Promise((resolve, reject) => {
  if (!EDGE) return reject(new Error('Microsoft Edge was not found'));
  spawn(EDGE, [`--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check',
    '--disable-background-mode', ...urls]).on('error', reject).on('exit', resolve);
}));

export const withBrowser = fn => exclusive(async () => {
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    channel: 'msedge', headless: false, viewport: null, chromiumSandbox: true, args: ['--start-minimized', '--disable-background-mode'],
  });
  try {
    ctx.setDefaultTimeout(30_000);
    return await fn(ctx.pages()[0] ?? await ctx.newPage());
  } finally { await ctx.close(); }
});
