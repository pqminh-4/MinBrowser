import type { Session, WebContents } from 'electron';
import {
  extractHostname,
  getDict,
  type Locale,
  type PendingPermissionRequest,
  type SitePermissionDecision,
  type SitePermissionRule,
} from '@minbrowser/shared';
import type { MinDatabase } from '../storage/Database';

const AUTO_ALLOW = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write']);
const MEDIA_CAPTURE_PERMISSIONS = new Set(['media', 'audioCapture', 'videoCapture', 'displayCapture']);
export const MANAGED_SITE_PERMISSIONS = [
  'geolocation',
  'notifications',
  'media',
  'clipboard-read',
  'openExternal',
] as const;

function normalizePermissionOrigin(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.origin.toLowerCase();
    }
    return '';
  } catch {
    return '';
  }
}

export function getLocalizedPermissionLabel(permission: string, locale: Locale): string {
  const labels = getDict(locale).permissions.labels;
  switch (permission) {
    case 'media':
      return labels.media;
    case 'audioCapture':
      return labels.audioCapture;
    case 'videoCapture':
      return labels.videoCapture;
    case 'notifications':
      return labels.notifications;
    case 'geolocation':
      return labels.geolocation;
    case 'clipboard-read':
      return labels.clipboardRead;
    case 'openExternal':
      return labels.openExternal;
    case 'displayCapture':
      return labels.displayCapture;
    default:
      return permission;
  }
}

interface QueuedPermission {
  request: PendingPermissionRequest;
  webContentsId: number;
  origin: string;
  callback: (granted: boolean) => void;
  settled: boolean;
}

export class PermissionManager {
  private readonly db: MinDatabase;
  private readonly isIncognito: boolean;
  private readonly getLocale: () => Locale;
  private readonly onChanged: () => void;
  private readonly onMediaCaptureGranted?: (webContentsId: number) => void;
  private attachedSessions = new WeakSet<Session>();
  private watchedWebContents = new WeakSet<WebContents>();
  private queue: QueuedPermission[] = [];

  constructor(
    db: MinDatabase,
    isIncognito: boolean,
    onChanged: () => void,
    getLocale: () => Locale = () => 'vi',
    onMediaCaptureGranted?: (webContentsId: number) => void,
  ) {
    this.db = db;
    this.isIncognito = isIncognito;
    this.getLocale = getLocale;
    this.onChanged = onChanged;
    this.onMediaCaptureGranted = onMediaCaptureGranted;
  }

  private settleEntry(entry: QueuedPermission, granted: boolean): void {
    if (entry.settled) return;
    entry.settled = true;
    try {
      entry.callback(granted);
    } catch {
      // Ignore already-disposed webContents callback
    }
  }

  private watchWebContentsLifecycle(wc: WebContents): void {
    if (this.watchedWebContents.has(wc)) return;
    this.watchedWebContents.add(wc);
    const wcId = wc.id;

    wc.once('destroyed', () => {
      this.clearForWebContents(wcId);
    });
    wc.on('render-process-gone', () => {
      this.clearForWebContents(wcId);
    });
  }

  /**
   * Returns the active permission request strictly scoped to the currently visible WebContents.
   * Switching to another tab hides the banner immediately; returning to the original tab
   * (if it hasn't navigated away) restores it.
   */
  public getPendingForWebContents(webContentsId: number | null): PendingPermissionRequest | null {
    if (webContentsId === null) return null;
    const match = this.queue.find((q) => q.webContentsId === webContentsId && !q.settled);
    return match?.request ?? null;
  }

  public getPending(): PendingPermissionRequest | null {
    return this.queue.find((q) => !q.settled)?.request ?? null;
  }

  /**
   * Dismisses (denies) all pending permission prompts owned by a WebContents
   * when that tab closes, hibernates, crashes, or is destroyed.
   */
  public clearForWebContents(webContentsId: number): boolean {
    let changed = false;
    const remaining: QueuedPermission[] = [];
    for (const entry of this.queue) {
      if (entry.webContentsId === webContentsId) {
        this.settleEntry(entry, false);
        changed = true;
      } else {
        remaining.push(entry);
      }
    }
    if (changed) {
      this.queue = remaining;
      this.onChanged();
    }
    return changed;
  }

  /**
   * Dismisses (denies) pending permission prompts when the WebContents navigates
   * to a different origin (or reloads / leaves to an internal page).
   */
  public clearForNavigation(webContentsId: number, nextUrl: string, forceClear = false): boolean {
    const nextOrigin = normalizePermissionOrigin(nextUrl);
    let changed = false;
    const remaining: QueuedPermission[] = [];

    for (const entry of this.queue) {
      if (entry.webContentsId === webContentsId) {
        if (forceClear || !nextOrigin || nextOrigin !== entry.origin) {
          this.settleEntry(entry, false);
          changed = true;
          continue;
        }
      }
      remaining.push(entry);
    }

    if (changed) {
      this.queue = remaining;
      this.onChanged();
    }
    return changed;
  }

  public listRules(): SitePermissionRule[] {
    return this.db.listSitePermissions();
  }

  public getDomainPermissionsSummary(
    domain: string,
  ): Array<{ permission: string; label: string; decision: SitePermissionDecision | 'ask' }> {
    const locale = this.getLocale();
    return MANAGED_SITE_PERMISSIONS.map((permission) => ({
      permission,
      label: getLocalizedPermissionLabel(permission, locale),
      decision: this.db.getSitePermission(domain, permission) ?? 'ask',
    }));
  }

  public setRule(domain: string, permission: string, decision: SitePermissionDecision | 'ask'): void {
    if (!domain) return;
    if (decision === 'ask') {
      this.db.revokeSitePermission(domain, permission);
    } else if (!this.isIncognito) {
      this.db.setSitePermission(domain, permission, decision);
    }
    // Also resolve any pending request matching this domain + permission
    const remaining: QueuedPermission[] = [];
    for (const entry of this.queue) {
      if (entry.request.domain === domain && entry.request.permission === permission && decision !== 'ask') {
        this.settleEntry(entry, decision === 'allow');
      } else {
        remaining.push(entry);
      }
    }
    this.queue = remaining;
    this.onChanged();
  }

  public revokeRule(domain: string, permission: string): SitePermissionRule[] {
    this.db.revokeSitePermission(domain, permission);
    this.onChanged();
    return this.db.listSitePermissions();
  }

  public attachToSession(ses: Session): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);

    ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
      if (AUTO_ALLOW.has(permission)) return true;
      const domain = extractHostname(requestingOrigin);
      const saved = this.db.getSitePermission(domain, permission);
      return saved === 'allow';
    });

    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      if (AUTO_ALLOW.has(permission)) {
        callback(true);
        return;
      }

      // Use details.requestingUrl so cross-origin iframes cannot piggyback on the top-level domain
      const rawOriginUrl =
        (details as { requestingUrl?: string } | undefined)?.requestingUrl || wc.getURL();
      const domain = extractHostname(rawOriginUrl);
      const origin = normalizePermissionOrigin(rawOriginUrl);
      if (!domain || domain.startsWith('min://') || !origin) {
        callback(false);
        return;
      }

      const saved = this.db.getSitePermission(domain, permission);
      if (saved === 'allow') {
        if (MEDIA_CAPTURE_PERMISSIONS.has(permission)) {
          this.onMediaCaptureGranted?.(wc.id);
        }
        callback(true);
        return;
      }
      if (saved === 'deny') {
        callback(false);
        return;
      }

      // Deduplicate identical active request on the same WebContents
      const duplicate = this.queue.find(
        (q) =>
          !q.settled &&
          q.webContentsId === wc.id &&
          q.request.domain === domain &&
          q.request.permission === permission,
      );
      if (duplicate) {
        const prevCb = duplicate.callback;
        duplicate.callback = (granted: boolean) => {
          prevCb(granted);
          callback(granted);
        };
        return;
      }

      this.watchWebContentsLifecycle(wc);

      const id = `perm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      this.queue.push({
        request: {
          id,
          domain,
          origin,
          permission,
          label: getLocalizedPermissionLabel(permission, this.getLocale()),
        },
        webContentsId: wc.id,
        origin,
        callback,
        settled: false,
      });
      this.onChanged();
    });
  }

  public respond(id: string, decision: SitePermissionDecision, remember: boolean): void {
    const idx = this.queue.findIndex((q) => q.request.id === id);
    if (idx === -1) return;

    const [entry] = this.queue.splice(idx, 1);
    if (remember && !this.isIncognito) {
      this.db.setSitePermission(entry.request.domain, entry.request.permission, decision);
    }
    if (decision === 'allow' && MEDIA_CAPTURE_PERMISSIONS.has(entry.request.permission)) {
      this.onMediaCaptureGranted?.(entry.webContentsId);
    }
    this.settleEntry(entry, decision === 'allow');
    this.onChanged();
  }

  public dispose(): void {
    for (const q of this.queue.splice(0)) {
      this.settleEntry(q, false);
    }
  }
}
