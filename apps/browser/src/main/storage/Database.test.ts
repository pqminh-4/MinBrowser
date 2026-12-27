import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MinDatabase } from './Database';

describe('MinDatabase (SQLite WAL + FTS5 + Phase 2 tables)', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('uses native sqlite-wal backend, indexes history with FTS5, and persists Phase 1 & Phase 2 records', () => {
    const dir = mkdtempSync(join(tmpdir(), 'minbrowser-db-'));
    dirs.push(dir);

    const db = new MinDatabase(dir);
    expect(db.backend).toBe('sqlite-wal');

    // Workspaces & Speed Dial
    expect(db.getWorkspaces().length).toBe(3);
    expect(db.getSpeedDial().length).toBe(8);

    // History FTS5 & bulk import
    db.recordVisit('https://vnexpress.net/cong-nghe', 'Tin Công Nghệ VnExpress', null);
    db.recordVisit('https://github.com/solidjs/solid', 'SolidJS Reactive Library', null);
    expect(db.queryHistory('SolidJS')[0].url).toBe('https://github.com/solidjs/solid');

    const importedHist = db.bulkImportHistory([
      { url: 'https://linear.app', title: 'Linear', visitCount: 5, lastVisitedAt: Date.now() },
    ]);
    expect(importedHist).toBe(1);

    // Bookmarks & bulk import
    expect(db.toggleBookmark({ title: 'Solid', url: 'https://solidjs.com', favicon: null })).toBe(true);
    expect(db.isBookmarked('https://solidjs.com')).toBe(true);
    const importedBm = db.bulkImportBookmarks([
      { title: 'MDN', url: 'https://developer.mozilla.org', folder: 'Dev' },
    ]);
    expect(importedBm).toBe(1);
    expect(db.getBookmarks().length).toBe(2);

    // Downloads persistence
    db.upsertDownload({
      id: 'dl-1',
      url: 'https://example.com/file.zip',
      filename: 'file.zip',
      savePath: 'C:\\Downloads\\file.zip',
      mimeType: 'application/zip',
      receivedBytes: 1024,
      totalBytes: 1024,
      speedBytesPerSec: 0,
      state: 'completed',
      startedAt: Date.now(),
      completedAt: Date.now(),
    });
    expect(db.getDownloads().length).toBe(1);
    db.clearCompletedDownloads();
    expect(db.getDownloads().length).toBe(0);

    // Extensions persistence
    db.upsertExtension({
      id: 'ext-1',
      electronId: null,
      name: 'Sample Extension',
      version: '1.0.0',
      description: 'Test',
      path: 'C:\\ext\\sample',
      enabled: true,
      iconDataUrl: null,
      popupPath: 'popup.html',
      optionsPage: null,
      source: 'unpacked',
      installedAt: Date.now(),
    });
    expect(db.getExtensions().length).toBe(1);
    db.removeExtension('ext-1');
    expect(db.getExtensions().length).toBe(0);

    // Site Permissions & Per-site Zoom
    db.setSitePermission('meet.google.com', 'media', 'allow');
    expect(db.getSitePermission('meet.google.com', 'media')).toBe('allow');
    db.revokeSitePermission('meet.google.com', 'media');
    expect(db.getSitePermission('meet.google.com', 'media')).toBeNull();

    db.setSiteZoom('github.com', 1.25);
    expect(db.getSiteZoom('github.com')).toBe(1.25);
    db.setSiteZoom('github.com', 1.0);
    expect(db.getSiteZoom('github.com')).toBe(1.0);

    // Tab Groups
    db.saveTabGroup({
      id: 'grp-1',
      workspaceId: 'ws-work',
      name: 'Research',
      color: '#7DA6B8',
      collapsed: false,
    });
    expect(db.getTabGroups().length).toBe(1);
    db.deleteTabGroup('grp-1');
    expect(db.getTabGroups().length).toBe(0);

    // Phase 3: Smart Dark Mode & Custom Element Picker rules
    expect(db.getSiteDarkMode('news.ycombinator.com')).toBe(false);
    db.setSiteDarkMode('news.ycombinator.com', true);
    expect(db.getSiteDarkMode('news.ycombinator.com')).toBe(true);
    db.setSiteDarkMode('news.ycombinator.com', false);
    expect(db.getSiteDarkMode('news.ycombinator.com')).toBe(false);

    const rule = db.addCustomCosmeticRule('vnexpress.net', '#annoying-popup');
    expect(db.listCustomCosmeticRules('vnexpress.net').length).toBe(1);
    db.deleteCustomCosmeticRule(rule.id);
    expect(db.listCustomCosmeticRules('vnexpress.net').length).toBe(0);

    // Phase 4: Encrypted password_vault table
    db.upsertVaultRow({
      id: 'v-1',
      origin: 'https://github.com',
      title: 'GitHub',
      username: 'alice',
      passwordEnc: 'ZW5j',
      iv: 'aXY=',
      authTag: 'dGFn',
      notes: 'work',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      lastUsedAt: null,
    });
    expect(db.listVaultRows('https://github.com').length).toBe(1);
    db.touchVaultRowUsed('v-1');
    expect(db.getVaultRowById('v-1')?.lastUsedAt).not.toBeNull();
    db.deleteVaultRow('v-1');
    expect(db.listVaultRows().length).toBe(0);

    db.close();
  });
});
