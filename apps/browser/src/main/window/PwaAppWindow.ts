import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, session, shell } from 'electron';
import { extractHostname } from '@minbrowser/shared';
import type { PermissionManager } from '../permissions/PermissionManager';
import type { ShieldManager } from '../shield/ShieldManager';

/**
 * Edge / Chrome style Standalone PWA App Window (`--app=<url>`):
 * Opens a web app in a clean distraction-free window with persistent cookies,
 * Shield protection, and optional Windows Desktop shortcut creation.
 */
export function openStandalonePwaWindow(options: {
  url: string;
  title?: string;
  partition?: string;
  shield?: ShieldManager | null;
  permissions?: PermissionManager | null;
  preloadDir: string;
}): BrowserWindow {
  const domain = extractHostname(options.url);
  const ses = session.fromPartition(options.partition || 'persist:ws-work');
  options.shield?.attachToSession(ses);
  options.permissions?.attachToSession(ses);

  const iconCandidate = app.isPackaged
    ? join(process.resourcesPath, 'icon.ico')
    : join(app.getAppPath(), 'build', 'icon.ico');

  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 480,
    minHeight: 360,
    title: options.title || domain,
    backgroundColor: '#151A20',
    autoHideMenuBar: true,
    icon: existsSync(iconCandidate) ? iconCandidate : undefined,
    webPreferences: {
      session: ses,
      preload: join(options.preloadDir, 'content.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const targetDomain = extractHostname(url);
      if (targetDomain === domain) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 680,
            autoHideMenuBar: true,
            webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true },
          },
        };
      }
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  void win.loadURL(options.url).catch(() => {});
  return win;
}

/**
 * Creates a Windows Desktop `.lnk` shortcut launching MinBrowser directly in `--app=<url>` mode.
 */
export function createWindowsPwaShortcut(name: string, url: string): boolean {
  if (process.platform !== 'win32') return false;
  try {
    const safeName = name.replace(/[<>:"/\\|?*]+/g, '').trim().slice(0, 60) || extractHostname(url);
    const desktopPath = app.getPath('desktop');
    const shortcutPath = join(desktopPath, `${safeName}.lnk`);
    const args = app.isPackaged
      ? `--app="${url}"`
      : `"${app.getAppPath()}" --app="${url}"`;

    return shell.writeShortcutLink(shortcutPath, 'create', {
      target: process.execPath,
      args,
      description: `${safeName} — MinBrowser App`,
    });
  } catch {
    return false;
  }
}
