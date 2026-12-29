// The desktop app: window, tray icon and notifications around the Yoink engine.
import { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, shell } from 'electron';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const ID = 'local.yoink';
const page = path.join(ROOT, 'public/index.html');
const icon = path.join(ROOT, 'assets/yoink.ico');
app.setAppUserModelId(ID);
// A custom data folder is a separate copy of Yoink, so it can run beside the normal one.
const custom = !!process.env.YOINK_DATA;
if (custom) app.setPath('userData', path.join(process.env.YOINK_DATA, 'app'));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  // Installed copies keep their data in %APPDATA%/Yoink. A copy built inside the project
  // (<project>/dist/Yoink-win32-x64) shares the project's data folder.
  if (app.isPackaged && !custom) {
    const dist = path.dirname(path.dirname(process.execPath));
    const shared = path.join(dist, '../data');
    process.env.YOINK_DATA = path.basename(dist) === 'dist' && existsSync(shared) ? shared : path.join(app.getPath('userData'), 'data');
  }
  let win, tray, quitting = false;
  const openOutside = url => { if (/^https:\/\//.test(url)) shell.openExternal(url); };

  const show = () => {
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
    win = new BrowserWindow({ width: 1100, height: 780, minWidth: 420, minHeight: 480, icon, autoHideMenuBar: true, title: 'Yoink',
      webPreferences: { preload: path.join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
    win.webContents.on('will-navigate', e => e.preventDefault());
    // Closing the window leaves Yoink watching from the tray.
    win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
    win.on('closed', () => { win = null; });
    win.loadFile(page);
  };

  app.on('second-instance', show);
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => {});

  // Not a top-level await: Electron only becomes ready after this file has finished loading.
  app.whenReady().then(async () => {
    const { overview, actions, autostart } = await import('./api.js');
    const { tick } = await import('./engine.js');
    const { settings } = await import('./db.js');
    const { desktop } = await import('./notify.js');

    const alive = new Set(); // keeps notifications clickable until they are dismissed
    desktop.toast = (title, body, extra) => {
      const n = new Notification({ title, body: body.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').slice(0, 250), icon });
      alive.add(n);
      n.on('click', () => { extra?.url ? openOutside(extra.url) : show(); alive.delete(n); });
      n.on('close', () => alive.delete(n));
      n.show();
    };

    const login = { path: process.execPath, args: app.isPackaged ? ['--hidden'] : [ROOT, '--hidden'] };
    autostart.get = () => app.getLoginItemSettings(login).openAtLogin;
    autostart.set = on => app.setLoginItemSettings({ ...login, openAtLogin: on });

    if (app.isPackaged && !custom) {
      // Windows only shows notifications for apps with a Start menu entry.
      shell.writeShortcutLink(path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs/Yoink.lnk'),
        { target: process.execPath, appUserModelId: ID, icon: process.execPath, iconIndex: 0, description: 'Free games, claimed' });
      // The earlier version started through a script; move that choice over.
      const old = path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs/Startup/Yoink.vbs');
      if (existsSync(old)) { rmSync(old); autostart.set(true); }
    }

    ipcMain.handle('yoink', async (event, name, body) => {
      try {
        if (event.senderFrame?.parent || !event.senderFrame?.url.startsWith('file:')) throw new Error('Forbidden');
        if (name !== 'overview') {
          if (!Object.hasOwn(actions, name)) throw new Error('Unknown action');
          await actions[name](body ?? {});
        }
        return { data: overview() };
      } catch (e) { return { error: e.message.split('\n')[0] }; }
    });

    tray = new Tray(nativeImage.createFromPath(icon));
    tray.setToolTip('Yoink is watching for free games');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Yoink', click: show },
      { label: 'Check now', click: () => tick(true) },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]));
    tray.on('click', show);

    if (!process.argv.includes('--hidden')) show();
    const loop = async () => { await tick(); setTimeout(loop, settings().pollMinutes * 60_000); };
    loop();
  }).catch(e => { dialog.showErrorBox('Yoink could not start', e.stack ?? String(e)); app.exit(1); });
}
