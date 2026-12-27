import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DetectedBrowserProfile, ImportResult } from '@minbrowser/shared';
import type { MinDatabase } from '../storage/Database';

interface ChromiumBookmarkNode {
  type?: 'url' | 'folder';
  name?: string;
  url?: string;
  children?: ChromiumBookmarkNode[];
}

interface ChromiumBookmarksFile {
  roots?: Record<string, ChromiumBookmarkNode>;
}

/**
 * Converts Chromium's WebKit epoch (microseconds since 1601-01-01 UTC)
 * into standard Unix epoch milliseconds.
 */
export function chromiumTimeToUnixMs(webkitMicros: number): number {
  if (!webkitMicros || webkitMicros <= 0) return Date.now();
  const UNIX_EPOCH_OFFSET_MICROS = 11_644_473_600_000_000;
  const ms = Math.floor((webkitMicros - UNIX_EPOCH_OFFSET_MICROS) / 1000);
  return ms > 0 ? ms : Date.now();
}

export function parseChromiumBookmarksJson(
  rawJson: string,
): Array<{ title: string; url: string; folder: string }> {
  const parsed = JSON.parse(rawJson) as ChromiumBookmarksFile;
  const out: Array<{ title: string; url: string; folder: string }> = [];

  const walk = (node: ChromiumBookmarkNode | undefined, folderName: string) => {
    if (!node) return;
    if (node.type === 'url' && node.url) {
      out.push({
        title: node.name || node.url,
        url: node.url,
        folder: folderName,
      });
      return;
    }
    if (Array.isArray(node.children)) {
      const nextFolder = node.name ? node.name : folderName;
      for (const child of node.children) {
        walk(child, nextFolder);
      }
    }
  };

  const roots = parsed.roots ?? {};
  for (const [rootKey, rootNode] of Object.entries(roots)) {
    const label =
      rootKey === 'bookmark_bar'
        ? 'Thanh dấu trang'
        : rootKey === 'other'
          ? 'Bookmarks'
          : rootNode?.name || 'Imported';
    walk(rootNode, label);
  }

  return out;
}

export function detectChromiumProfiles(): DetectedBrowserProfile[] {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return [];

  const candidates: Array<{
    browser: 'chrome' | 'edge' | 'brave';
    label: string;
    profilePath: string;
  }> = [
    {
      browser: 'chrome',
      label: 'Google Chrome',
      profilePath: join(localAppData, 'Google', 'Chrome', 'User Data', 'Default'),
    },
    {
      browser: 'edge',
      label: 'Microsoft Edge',
      profilePath: join(localAppData, 'Microsoft', 'Edge', 'User Data', 'Default'),
    },
    {
      browser: 'brave',
      label: 'Brave Browser',
      profilePath: join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default'),
    },
  ];

  return candidates
    .map((c) => {
      const hasBookmarks = existsSync(join(c.profilePath, 'Bookmarks'));
      const hasHistory = existsSync(join(c.profilePath, 'History'));
      return { ...c, hasBookmarks, hasHistory };
    })
    .filter((c) => c.hasBookmarks || c.hasHistory);
}

export function runChromiumImport(
  db: MinDatabase,
  browser: 'chrome' | 'edge' | 'brave',
): ImportResult {
  const detected = detectChromiumProfiles().find((p) => p.browser === browser);
  if (!detected) {
    return { browser, bookmarksImported: 0, historyImported: 0 };
  }

  let bookmarksImported = 0;
  let historyImported = 0;

  // 1. Import Bookmarks JSON
  const bmPath = join(detected.profilePath, 'Bookmarks');
  if (existsSync(bmPath)) {
    try {
      const items = parseChromiumBookmarksJson(readFileSync(bmPath, 'utf-8'));
      bookmarksImported = db.bulkImportBookmarks(items);
    } catch (err) {
      console.warn(`[Importer] Bookmarks import warning for ${browser}:`, err);
    }
  }

  // 2. Import History SQLite safely via temp snapshot copy (works even while Chrome/Edge is open)
  const histPath = join(detected.profilePath, 'History');
  if (existsSync(histPath)) {
    const tempCopy = join(tmpdir(), `min-import-hist-${browser}-${Date.now()}.db`);
    try {
      copyFileSync(histPath, tempCopy);
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const sqlite = require('node:sqlite') as {
        DatabaseSync: new (path: string, opts?: { readOnly?: boolean }) => {
          prepare(sql: string): { all(): Record<string, unknown>[] };
          close(): void;
        };
      };
      const srcDb = new sqlite.DatabaseSync(tempCopy, { readOnly: true });
      try {
        const rows = srcDb
          .prepare(
            `SELECT url, title, visit_count, last_visit_time
             FROM urls
             WHERE url LIKE 'http%'
             ORDER BY last_visit_time DESC
             LIMIT 1500`,
          )
          .all();

        const items = rows.map((r) => ({
          url: String(r.url),
          title: String(r.title || r.url),
          visitCount: Number(r.visit_count || 1),
          lastVisitedAt: chromiumTimeToUnixMs(Number(r.last_visit_time || 0)),
        }));
        historyImported = db.bulkImportHistory(items);
      } finally {
        srcDb.close();
      }
    } catch (err) {
      console.warn(`[Importer] History import warning for ${browser}:`, err);
    } finally {
      try {
        rmSync(tempCopy, { force: true });
      } catch {
        // Ignore
      }
    }
  }

  return { browser, bookmarksImported, historyImported };
}
