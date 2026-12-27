import type { Session } from 'electron';
import {
  extractHostname,
  type PendingPermissionRequest,
  type SitePermissionDecision,
  type SitePermissionRule,
} from '@minbrowser/shared';
import type { MinDatabase } from '../storage/Database';

const AUTO_ALLOW = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write']);

const PERMISSION_LABELS: Record<string, string> = {
  media: 'Camera & Microphone',
  audioCapture: 'Microphone',
  videoCapture: 'Camera',
  notifications: 'Thông báo (Notifications)',
  geolocation: 'Vị trí (Location)',
  'clipboard-read': 'Đọc Clipboard',
  openExternal: 'Mở ứng dụng bên ngoài',
  displayCapture: 'Chia sẻ màn hình',
};

interface QueuedPermission {
  request: PendingPermissionRequest;
  callback: (granted: boolean) => void;
}

export class PermissionManager {
  private readonly db: MinDatabase;
  private readonly isIncognito: boolean;
  private readonly onChanged: () => void;
  private attachedSessions = new WeakSet<Session>();
  private queue: QueuedPermission[] = [];

  constructor(db: MinDatabase, isIncognito: boolean, onChanged: () => void) {
    this.db = db;
    this.isIncognito = isIncognito;
    this.onChanged = onChanged;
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

    ses.setPermissionRequestHandler((wc, permission, callback) => {
      if (AUTO_ALLOW.has(permission)) {
        callback(true);
        return;
      }

      const originUrl = wc.getURL();
      const domain = extractHostname(originUrl);
      if (!domain || domain.startsWith('min://')) {
        callback(false);
        return;
      }

      const saved = this.db.getSitePermission(domain, permission);
      if (saved === 'allow') {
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
          label: PERMISSION_LABELS[permission] ?? permission,
        },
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
    entry.callback(decision === 'allow');
    this.onChanged();
  }

  public dispose(): void {
    for (const q of this.queue.splice(0)) {
      q.callback(false);
    }
  }
}
