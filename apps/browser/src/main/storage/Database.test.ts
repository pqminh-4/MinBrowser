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
      allowFileAccess: false,
      allowInIncognito: false,
      manifestVersion: 3,
      permissions: ['storage'],
      hostPermissions: ['https://example.com/*'],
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

  it('supports Notes CRUD, Web Panels CRUD, Sync Tombstones, History metadata/ranges, Bookmark updates, and Site Rules', () => {
    const dir = mkdtempSync(join(tmpdir(), 'minbrowser-db-v2-'));
    dirs.push(dir);

    const db = new MinDatabase(dir);

    // History metadata update does NOT increment visit_count
    db.recordVisit('https://solidjs.com/docs', 'solidjs.com', null);
    db.updateHistoryMetadata('https://solidjs.com/docs', 'SolidJS Docs', 'https://solidjs.com/favicon.ico');
    const hist = db.queryHistory('SolidJS');
    expect(hist.length).toBe(1);
    expect(hist[0].visitCount).toBe(1);
    expect(hist[0].title).toBe('SolidJS Docs');
    expect(hist[0].favicon).toBe('https://solidjs.com/favicon.ico');

    // History delete single entry & range clear
    db.deleteHistoryEntry(hist[0].id);
    expect(db.queryHistory('SolidJS').length).toBe(0);
    db.recordVisit('https://recent.example', 'Recent', null);
    db.clearHistorySince(Date.now() - 60_000);
    expect(db.queryHistory('', 50).length).toBe(0);

    // Bookmarks create/update/folder-rename/dedupe
    const bm1 = db.createBookmark({ title: 'MDN', url: 'https://developer.mozilla.org', folder: 'Dev' });
    expect(bm1.existed).toBe(false);
    const bm1Dup = db.createBookmark({ title: 'MDN Dup', url: 'https://developer.mozilla.org', folder: 'Dev' });
    expect(bm1Dup.existed).toBe(true);
    const updatedBm = db.updateBookmark(bm1.entry.id, { title: 'MDN Web Docs', folder: 'Docs' });
    expect(updatedBm?.title).toBe('MDN Web Docs');
    expect(updatedBm?.folder).toBe('Docs');
    db.renameBookmarkFolder('Docs', 'Reference');
    expect(db.getBookmarks().find((b) => b.id === bm1.entry.id)?.folder).toBe('Reference');

    // Notes CRUD + tombstone recording
    const note = db.createNote('Meeting Notes', '## Agenda\n- Ship v1');
    expect(db.listNotes().length).toBe(1);
    const updatedNote = db.updateNote(note.id, { title: 'Q4 Notes', content: 'Updated content' });
    expect(updatedNote?.title).toBe('Q4 Notes');
    expect(updatedNote?.content).toBe('Updated content');
    db.deleteNote(note.id);
    expect(db.listNotes().length).toBe(0);
    expect(db.listSyncTombstones().some((t) => t.entityType === 'note' && t.entityKey === note.id)).toBe(true);

    // Web Panels CRUD
    const initialPanels = db.getWebPanels().length;
    expect(initialPanels).toBeGreaterThan(0);
    db.addWebPanel({ id: 'wp-test', title: 'Linear', url: 'https://linear.app', icon: 'globe', sortOrder: 99 });
    expect(db.getWebPanels().some((p) => p.id === 'wp-test')).toBe(true);
    db.removeWebPanel('wp-test');
    expect(db.getWebPanels().some((p) => p.id === 'wp-test')).toBe(false);

    // Speed Dial reorder
    const dial = db.getSpeedDial();
    const reversedIds = [...dial.map((d) => d.id)].reverse();
    db.reorderSpeedDial(reversedIds);
    expect(db.getSpeedDial()[0].id).toBe(reversedIds[0]);

    // Site Rules overview & shield override removal
    db.setShieldSiteOverride('news.example', false);
    db.setSitePermission('news.example', 'notifications', 'deny');
    db.setSiteZoom('news.example', 1.25);
    db.setSiteDarkMode('news.example', true);
    const overview = db.getSiteRulesOverview();
    expect(overview.shieldOverrides.find((r) => r.domain === 'news.example')?.enabled).toBe(false);
    expect(overview.siteZooms.find((r) => r.domain === 'news.example')?.zoomFactor).toBe(1.25);
    expect(overview.siteDarkModes).toContain('news.example');
    db.removeShieldSiteOverride('news.example');
    expect(db.getShieldSiteOverride('news.example')).toBeNull();

    // Stale downloads interrupted
    db.upsertDownload({
      id: 'dl-stale',
      url: 'https://example.com/a.zip',
      filename: 'a.zip',
      savePath: 'C:\\a.zip',
      mimeType: 'application/zip',
      receivedBytes: 10,
      totalBytes: 100,
      speedBytesPerSec: 5,
      state: 'progressing',
      startedAt: Date.now() - 5000,
      completedAt: null,
    });
    db.markStaleDownloadsInterrupted();
    expect(db.getDownloads().find((d) => d.id === 'dl-stale')?.state).toBe('interrupted');

    // Brave Custom Filter Lists, Manual Rules, Forgetful & Per-site JS blocking
    const cfl = db.addCustomFilterList('OISD Small', 'https://small.oisd.nl');
    expect(db.listCustomFilterLists().length).toBe(1);
    db.toggleCustomFilterList(cfl.id);
    expect(db.listCustomFilterLists()[0].enabled).toBe(false);
    db.removeCustomFilterList(cfl.id);
    expect(db.listCustomFilterLists().length).toBe(0);

    const cnr = db.addCustomNetworkRule('||ads.example.com^')!;
    expect(db.listCustomNetworkRules().length).toBe(1);
    db.removeCustomNetworkRule(cnr.id);
    expect(db.listCustomNetworkRules().length).toBe(0);

    db.setSiteForgetful('shop.example', true);
    db.setSiteBlockScripts('untrusted.example', true);
    expect(db.getSiteRulesOverview().forgetfulSites).toContain('shop.example');
    expect(db.getSiteRulesOverview().scriptBlockedSites).toContain('untrusted.example');

    // Edge Collections & Reading List
    const col = db.createCollection('UI Inspiration', '#7DA6B8');
    db.addCollectionItem({ collectionId: col.id, kind: 'page', title: 'Linear', url: 'https://linear.app' });
    expect(db.listCollections()[0].itemCount).toBe(1);
    expect(db.listCollectionItems(col.id).length).toBe(1);
    db.deleteCollection(col.id);
    expect(db.listCollections().length).toBe(0);

    const rl = db.addReadingListItem({ url: 'https://blog.example/post', title: 'Deep Dive', domain: 'blog.example' });
    expect(db.getReadingListUnreadCount()).toBe(1);
    db.setReadingListRead(rl.id, true);
    expect(db.getReadingListUnreadCount()).toBe(0);
    db.removeReadingListItem(rl.id);
    expect(db.listReadingList().length).toBe(0);

    // Site Search Engines & Installed PWA Apps
    expect(db.listSiteSearchEngines().length).toBeGreaterThanOrEqual(5);
    const ss = db.addSiteSearchEngine({ name: 'StackOverflow', keyword: 'so', urlTemplate: 'https://stackoverflow.com/search?q={q}' })!;
    expect(db.listSiteSearchEngines().some((s) => s.keyword === 'so')).toBe(true);
    db.removeSiteSearchEngine(ss.id);

    const pwa = db.saveInstalledApp({ name: 'Linear', url: 'https://linear.app', domain: 'linear.app' });
    expect(db.listInstalledApps().length).toBe(1);
    db.removeInstalledApp(pwa.id);
    expect(db.listInstalledApps().length).toBe(0);

    // Legacy settings forward-compatibility for new toolbar/rail defaults
    db.setMeta('settings', JSON.stringify({ themePreset: 'warm-editorial', colorMode: 'light' }));
    const mergedSettings = db.getSettings();
    expect(mergedSettings.themePreset).toBe('warm-editorial');
    expect(mergedSettings.colorMode).toBe('light');
    expect(mergedSettings.pinnedToolbarActions).toEqual(['split-view']);
    expect(mergedSettings.showWebPanelRail).toBe(false);

    // P1-17 Vietnamese diacritic-insensitive FTS5 history search
    db.recordVisit('https://thoitiet.vn/ha-noi', 'Dự báo thời tiết Hà Nội hôm nay', null);
    expect(db.queryHistory('ha noi').some((h) => h.url === 'https://thoitiet.vn/ha-noi')).toBe(true);
    expect(db.queryHistory('du bao thoi tiet').some((h) => h.url === 'https://thoitiet.vn/ha-noi')).toBe(true);

    // P1-07 Local domain favicon cache joined onto Speed Dial
    db.setDomainFavicon('github.com', 'data:image/png;base64,iVBORw0KGgo=');
    const ghDial = db.getSpeedDial().find((s) => s.domain === 'github.com');
    expect(ghDial?.faviconDataUrl).toBe('data:image/png;base64,iVBORw0KGgo=');

    db.close();

    // P0-01 Safe no-op/guard after db.close() without throwing ERR_SQLITE_ERROR
    expect(() => db.getMeta('settings')).not.toThrow();
    expect(db.getMeta('settings')).toBeNull();
    expect(() => db.setMeta('after_close', 'ignored')).not.toThrow();
  });

  it('quarantines a corrupt SQLite database file and recovers cleanly on startup (P1-21)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'minbrowser-db-corrupt-'));
    dirs.push(dir);
    const { writeFileSync, readdirSync } = require('node:fs') as typeof import('node:fs');
    writeFileSync(join(dir, 'minbrowser.db'), 'NOT A VALID SQLITE DATABASE HEADER!!!');

    const db = new MinDatabase(dir);
    expect(db.recoveredFromCorruption).toBe(true);
    expect(db.getWorkspaces().length).toBe(3);
    const files = readdirSync(dir);
    expect(files.some((f) => f.startsWith('minbrowser.db.corrupt.'))).toBe(true);

    db.close();
  });
});
