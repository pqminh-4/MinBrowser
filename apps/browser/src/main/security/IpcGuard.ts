import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';

export type IpcTrustPolicy = 'chrome' | 'privileged' | 'internal' | 'passwords' | 'web';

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
      return u.pathname.endsWith('/chrome.html') || u.pathname.endsWith('/contextmenu.html');
    }
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl && rawUrl.startsWith(devUrl)) {
      return u.pathname === '/chrome.html' || u.pathname === '/contextmenu.html';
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
}
