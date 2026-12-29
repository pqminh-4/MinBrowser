import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';

export type IpcTrustPolicy = 'chrome' | 'privileged' | 'internal' | 'passwords' | 'web';

const CHROME_HTML_FILES = ['chrome.html', 'overlay.html', 'contextmenu.html'] as const;

let trustedRendererOutDir: string | null = null;
const trustedChromeWebContentsIds = new Set<number>();

export function setTrustedRendererOutDir(dir: string | null): void {
  trustedRendererOutDir = dir ? resolve(dir) : null;
}

export function registerTrustedChromeWebContents(webContentsId: number): void {
  if (typeof webContentsId === 'number' && webContentsId > 0) {
    trustedChromeWebContentsIds.add(webContentsId);
  }
}

export function unregisterTrustedChromeWebContents(webContentsId: number): void {
  trustedChromeWebContentsIds.delete(webContentsId);
}

export function clearTrustedChromeRegistryForTests(): void {
  trustedRendererOutDir = null;
  trustedChromeWebContentsIds.clear();
}

export function getTrustedSenderUrl(event: IpcMainInvokeEvent | IpcMainEvent): string {
  try {
    return event.senderFrame?.url || event.sender.getURL() || '';
  } catch {
    return '';
  }
}

export function isChromeSenderUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl);
    if (u.protocol === 'file:') {
      if (trustedRendererOutDir) {
        try {
          const actualPath = resolve(fileURLToPath(u)).toLowerCase();
          return CHROME_HTML_FILES.some(
            (name) => resolve(join(trustedRendererOutDir!, name)).toLowerCase() === actualPath,
          );
        } catch {
          return false;
        }
      }
      return CHROME_HTML_FILES.some((name) => u.pathname.endsWith(`/${name}`));
    }
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl && rawUrl.startsWith(devUrl)) {
      return CHROME_HTML_FILES.some((name) => u.pathname === `/${name}`);
    }
    return false;
  } catch {
    return false;
  }
}

export function isInternalMinUrl(rawUrl: string, allowedHosts?: readonly string[]): boolean {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'min:') return false;
    const host = (u.hostname || u.pathname.replace(/^\/+/, '').split('/')[0] || '').toLowerCase();
    if (!host) return false;
    if (allowedHosts && allowedHosts.length > 0) {
      return allowedHosts.includes(host);
    }
    return true;
  } catch {
    return false;
  }
}

export function isWebSenderUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSenderAllowedByUrl(rawUrl: string, policy: IpcTrustPolicy): boolean {
  switch (policy) {
    case 'chrome':
      return isChromeSenderUrl(rawUrl);
    case 'internal':
      return isInternalMinUrl(rawUrl);
    case 'passwords':
      return isInternalMinUrl(rawUrl, ['passwords']);
    case 'privileged':
      return isChromeSenderUrl(rawUrl) || isInternalMinUrl(rawUrl);
    case 'web':
      return isWebSenderUrl(rawUrl);
  }
}

export function assertIpcSender(
  event: IpcMainInvokeEvent | IpcMainEvent,
  policy: IpcTrustPolicy,
  channel: string,
): void {
  const senderUrl = getTrustedSenderUrl(event);
  if (!isSenderAllowedByUrl(senderUrl, policy)) {
    throw new Error(`[Security] Blocked IPC "${channel}" from untrusted origin: ${senderUrl || '(empty)'}`);
  }
  if (trustedChromeWebContentsIds.size > 0) {
    const senderId = (event.sender as { id?: number } | undefined)?.id;
    const needsTrustedChromeId =
      policy === 'chrome' || (policy === 'privileged' && isChromeSenderUrl(senderUrl));
    if (needsTrustedChromeId && (typeof senderId !== 'number' || !trustedChromeWebContentsIds.has(senderId))) {
      throw new Error(`[Security] Blocked IPC "${channel}" from unregistered Chrome WebContents #${String(senderId)}`);
    }
  }
}
