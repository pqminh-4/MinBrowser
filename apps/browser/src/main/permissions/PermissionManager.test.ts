import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MinDatabase } from '../storage/Database';
import { PermissionManager } from './PermissionManager';

function createFakeSession() {
  let reqHandler:
    | ((wc: unknown, perm: string, cb: (granted: boolean) => void, details?: { requestingUrl?: string }) => void)
    | null = null;
  let checkHandler: ((wc: unknown, perm: string, origin: string) => boolean) | null = null;

  return {
    session: {
      setPermissionRequestHandler: vi.fn((fn) => {
        reqHandler = fn;
      }),
      setPermissionCheckHandler: vi.fn((fn) => {
        checkHandler = fn;
      }),
    },
    triggerRequest(wc: unknown, perm: string, cb: (granted: boolean) => void, requestingUrl?: string) {
      reqHandler?.(wc, perm, cb, requestingUrl ? { requestingUrl } : undefined);
    },
    check(wc: unknown, perm: string, origin: string) {
      return checkHandler?.(wc, perm, origin) ?? false;
    },
  };
}

function createFakeWc(id: number, url: string) {
  return Object.assign(new EventEmitter(), {
    id,
    getURL: () => url,
  });
}

describe('PermissionManager per-tab & origin lifecycle (P0 banner fix)', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('hides banner when switching to another tab and restores it only on the originating tab', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-perm-switch-'));
    dirs.push(dir);
    const db = new MinDatabase(dir);
    const onChanged = vi.fn();
    const pm = new PermissionManager(db, false, onChanged, () => 'vi');

    const fakeSes = createFakeSession();
    pm.attachToSession(fakeSes.session as never);

    const wcSpeedtest = createFakeWc(101, 'https://www.speedtest.net/');
    const wcTally = createFakeWc(202, 'https://tally.so/popup/81RxPo');
    const cb = vi.fn();

    fakeSes.triggerRequest(wcSpeedtest, 'geolocation', cb, 'https://www.speedtest.net/');

    // Active tab is speedtest.net -> banner visible
    expect(pm.getPendingForWebContents(wcSpeedtest.id)?.domain).toBe('speedtest.net');
    // User switches to tally.so tab -> banner MUST be hidden immediately
    expect(pm.getPendingForWebContents(wcTally.id)).toBeNull();
    // User returns to speedtest.net tab -> still pending & visible
    expect(pm.getPendingForWebContents(wcSpeedtest.id)?.domain).toBe('speedtest.net');
    expect(cb).not.toHaveBeenCalled();

    pm.dispose();
    db.close();
  });

  it('auto-dismisses and denies pending permission when tab navigates to another site or closes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-perm-nav-'));
    dirs.push(dir);
    const db = new MinDatabase(dir);
    const pm = new PermissionManager(db, false, () => {}, () => 'vi');

    const fakeSes = createFakeSession();
    pm.attachToSession(fakeSes.session as never);

    const wc = createFakeWc(301, 'https://www.speedtest.net/');
    const cb = vi.fn();
    fakeSes.triggerRequest(wc, 'geolocation', cb, 'https://www.speedtest.net/');
    expect(pm.getPendingForWebContents(301)?.domain).toBe('speedtest.net');

    // Same-origin sub-path navigation keeps prompt alive
    expect(pm.clearForNavigation(301, 'https://www.speedtest.net/result/123')).toBe(false);
    expect(pm.getPendingForWebContents(301)?.domain).toBe('speedtest.net');

    // Navigating away to tally.so immediately dismisses and calls callback(false)
    expect(pm.clearForNavigation(301, 'https://tally.so/popup/81RxPo')).toBe(true);
    expect(pm.getPendingForWebContents(301)).toBeNull();
    expect(cb).toHaveBeenCalledWith(false);

    // WebContents destroyed also auto-denies cleanly
    const cb2 = vi.fn();
    fakeSes.triggerRequest(wc, 'notifications', cb2, 'https://tally.so/popup/81RxPo');
    expect(pm.getPendingForWebContents(301)?.permission).toBe('notifications');
    wc.emit('destroyed');
    expect(pm.getPendingForWebContents(301)).toBeNull();
    expect(cb2).toHaveBeenCalledWith(false);

    pm.dispose();
    db.close();
  });

  it('supports Site Info rule overrides and resolves matching pending prompts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-perm-rule-'));
    dirs.push(dir);
    const db = new MinDatabase(dir);
    const pm = new PermissionManager(db, false, () => {}, () => 'en');

    const fakeSes = createFakeSession();
    pm.attachToSession(fakeSes.session as never);

    const wc = createFakeWc(401, 'https://meet.example.com/');
    const cb = vi.fn();
    fakeSes.triggerRequest(wc, 'media', cb, 'https://meet.example.com/');
    expect(pm.getPendingForWebContents(401)).not.toBeNull();

    pm.setRule('meet.example.com', 'media', 'allow');
    expect(cb).toHaveBeenCalledWith(true);
    expect(pm.getPendingForWebContents(401)).toBeNull();
    expect(pm.getDomainPermissionsSummary('meet.example.com').find((r) => r.permission === 'media')?.decision).toBe(
      'allow',
    );

    pm.setRule('meet.example.com', 'media', 'ask');
    expect(pm.getDomainPermissionsSummary('meet.example.com').find((r) => r.permission === 'media')?.decision).toBe(
      'ask',
    );

    pm.dispose();
    db.close();
  });
});
