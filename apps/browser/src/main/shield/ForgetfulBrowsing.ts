import type { Session } from 'electron';
import { extractHostname } from '@minbrowser/shared';

export interface ForgetfulDeps {
  isForgetfulDomain: (domain: string) => boolean;
  clearOriginStorage: (ses: Session, origin: string) => Promise<void>;
  graceDelayMs?: number;
}

/**
 * Brave-style Forgetful Browsing controller:
 * Tracks active tabs per (session, origin). When the LAST tab visiting a forgetful
 * domain closes or navigates away, waits `graceDelayMs` (default 5s to avoid clearing
 * during reloads or rapid back/forward) and wipes cookies, localStorage, IndexedDB,
 * caches, and service workers strictly for that origin.
 */
export class ForgetfulBrowsingManager {
  private readonly deps: ForgetfulDeps;
  private readonly graceDelayMs: number;
  // tabId -> { ses, origin, domain }
  private tabOrigins = new Map<string, { ses: Session; origin: string; domain: string }>();
  // `${origin}` -> pending cleanup timer
  private pendingTimers = new Map<string, NodeJS.Timeout>();

  constructor(deps: ForgetfulDeps) {
    this.deps = deps;
    this.graceDelayMs = deps.graceDelayMs ?? 5_000;
  }

  private normalizeOrigin(url: string): string | null {
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u.origin;
    } catch {
      return null;
    }
  }

  private hasActiveTabForOrigin(origin: string): boolean {
    for (const info of this.tabOrigins.values()) {
      if (info.origin === origin) return true;
    }
    return false;
  }

  private cancelPending(origin: string): void {
    const existing = this.pendingTimers.get(origin);
    if (existing) {
      clearTimeout(existing);
      this.pendingTimers.delete(origin);
    }
  }

  private scheduleCleanupIfUnused(ses: Session, origin: string, domain: string): void {
    if (!this.deps.isForgetfulDomain(domain)) return;
    if (this.hasActiveTabForOrigin(origin)) return;

    this.cancelPending(origin);
    const timer = setTimeout(() => {
      this.pendingTimers.delete(origin);
      if (!this.hasActiveTabForOrigin(origin) && this.deps.isForgetfulDomain(domain)) {
        void this.deps.clearOriginStorage(ses, origin).catch(() => {});
      }
    }, this.graceDelayMs);
    this.pendingTimers.set(origin, timer);
  }

  public trackTabNavigation(tabId: string, ses: Session, nextUrl: string): void {
    const prev = this.tabOrigins.get(tabId);
    const nextOrigin = this.normalizeOrigin(nextUrl);

    if (prev && prev.origin === nextOrigin) return;

    if (nextOrigin) {
      const nextDomain = extractHostname(nextOrigin);
      this.tabOrigins.set(tabId, { ses, origin: nextOrigin, domain: nextDomain });
      this.cancelPending(nextOrigin);
    } else {
      this.tabOrigins.delete(tabId);
    }

    if (prev) {
      this.scheduleCleanupIfUnused(prev.ses, prev.origin, prev.domain);
    }
  }

  public onTabClosed(tabId: string): void {
    const prev = this.tabOrigins.get(tabId);
    if (!prev) return;
    this.tabOrigins.delete(tabId);
    this.scheduleCleanupIfUnused(prev.ses, prev.origin, prev.domain);
  }

  public dispose(): void {
    for (const t of this.pendingTimers.values()) clearTimeout(t);
    this.pendingTimers.clear();
    this.tabOrigins.clear();
  }
}
