import type { Session } from 'electron';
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

function getLocalizedPermissionLabel(permission: string, locale: Locale): string {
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
  callback: (granted: boolean) => void;
}

export class PermissionManager {
  private readonly db: MinDatabase;
  private readonly isIncognito: boolean;
  private readonly getLocale: () => Locale;
  private readonly onChanged: () => void;
  private readonly onMediaCaptureGranted?: (webContentsId: number) => void;
  private attachedSessions = new WeakSet<Session>();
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

  public getPending(): PendingPermissionRequest | null {
    return this.queue[0]?.request ?? null;
  }

  public listRules(): SitePermissionRule[] {
    return this.db.listSitePermissions();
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
      if (!domain || domain.startsWith('min://')) {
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

      const id = `perm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      this.queue.push({
        request: {
          id,
          domain,
          permission,
          label: getLocalizedPermissionLabel(permission, this.getLocale()),
        },
        webContentsId: wc.id,
        callback,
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
    entry.callback(decision === 'allow');
    this.onChanged();
  }

  public dispose(): void {
    for (const q of this.queue.splice(0)) {
      q.callback(false);
    }
  }
}
