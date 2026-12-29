import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, session, shell } from 'electron';
import { extractHostname } from '@minbrowser/shared';
import type { PermissionManager } from '../permissions/PermissionManager';
import type { ShieldManager } from '../shield/ShieldManager';

const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function buildPwaShortcutArgs(rawUrl: string, isPackaged: boolean, appPath: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const encoded = Buffer.from(parsed.toString(), 'utf-8').toString('base64url');
    return isPackaged ? `--app-b64=${encoded}` : `"${appPath}" --app-b64=${encoded}`;
  } catch {
    return null;
  }
}

export function sanitizePwaShortcutName(name: string, fallbackUrl: string): string {
  let clean = (name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, '')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 60);
  if (!clean) clean = extractHostname(fallbackUrl).replace(/[<>:"/\\|?*]+/g, '').trim() || 'MinBrowser App';
  if (WINDOWS_RESERVED_NAME_RE.test(clean)) clean = `App-${clean}`;
  return clean;
}

/**
 * Edge / Chrome style Standalone PWA App Window (`--app-b64=<encoded>` or `--app=<url>`):
 * Opens a web app in a clean distraction-free window with persistent cookies,
 * Shield protection, and optional Windows Desktop shortcut creation.
 */
export function openStandalonePwaWindow(options: {
  url: string;
  title?: string;
  partition?: string;
  backgroundColor?: string;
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
    backgroundColor: options.backgroundColor || '#1A2130',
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
 * Creates a Windows Desktop `.lnk` shortcut launching MinBrowser directly in `--app-b64=<encoded>` mode.
 */
export function createWindowsPwaShortcut(name: string, url: string): boolean {
  if (process.platform !== 'win32') return false;
  try {
    const args = buildPwaShortcutArgs(url, app.isPackaged, app.getAppPath());
    if (!args) return false;
    const safeName = sanitizePwaShortcutName(name, url);
    const desktopPath = app.getPath('desktop');
    const shortcutPath = join(desktopPath, `${safeName}.lnk`);

    return shell.writeShortcutLink(shortcutPath, 'create', {
      target: process.execPath,
      args,
      description: `${safeName} — MinBrowser App`,
    });
  } catch {
    return false;
  }
}
