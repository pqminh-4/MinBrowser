import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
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

interface ChromiumLocalState {
  profile?: {
    info_cache?: Record<string, { name?: string; gaia_name?: string }>;
  };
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
        ? 'Bookmarks Bar'
        : rootKey === 'other'
          ? 'Bookmarks'
          : rootNode?.name || 'Imported';
    walk(rootNode, label);
  }

  return out;
}

/**
 * Scans a Chromium `User Data` directory for `Default` and all `Profile *` directories,
 * reading friendly profile display names from `Local State` when present.
 */
export function scanChromiumUserDataDir(
  browser: 'chrome' | 'edge' | 'brave',
  label: string,
  userDataDir: string,
): DetectedBrowserProfile[] {
  if (!existsSync(userDataDir)) return [];

  let infoCache: Record<string, { name?: string; gaia_name?: string }> = {};
  const localStatePath = join(userDataDir, 'Local State');
  if (existsSync(localStatePath)) {
    try {
      const state = JSON.parse(readFileSync(localStatePath, 'utf-8')) as ChromiumLocalState;
      infoCache = state.profile?.info_cache ?? {};
    } catch {
      // Ignore malformed Local State
    }
  }

  let dirNames: string[] = [];
  try {
    dirNames = readdirSync(userDataDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && (d.name === 'Default' || /^Profile \d+$/i.test(d.name)))
      .map((d) => d.name)
      .sort((a, b) => (a === 'Default' ? -1 : b === 'Default' ? 1 : a.localeCompare(b, undefined, { numeric: true })));
  } catch {
    return [];
  }

  const results: DetectedBrowserProfile[] = [];
  for (const dirName of dirNames) {
    const profilePath = join(userDataDir, dirName);
    const hasBookmarks = existsSync(join(profilePath, 'Bookmarks'));
    const hasHistory = existsSync(join(profilePath, 'History'));
    if (!hasBookmarks && !hasHistory) continue;

    const friendly = infoCache[dirName]?.name || infoCache[dirName]?.gaia_name || dirName;
    results.push({
      id: `${browser}:${dirName}`,
      browser,
      label: dirName === 'Default' && friendly === 'Default' ? label : `${label} (${friendly})`,
      profileName: friendly,
      profilePath,
      hasBookmarks,
      hasHistory,
    });
  }

  return results;
}

export function detectChromiumProfiles(): DetectedBrowserProfile[] {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return [];

  const roots: Array<{ browser: 'chrome' | 'edge' | 'brave'; label: string; userDataDir: string }> = [
    { browser: 'chrome', label: 'Google Chrome', userDataDir: join(localAppData, 'Google', 'Chrome', 'User Data') },
    { browser: 'edge', label: 'Microsoft Edge', userDataDir: join(localAppData, 'Microsoft', 'Edge', 'User Data') },
    {
      browser: 'brave',
      label: 'Brave Browser',
      userDataDir: join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data'),
    },
  ];

  return roots.flatMap((r) => scanChromiumUserDataDir(r.browser, r.label, r.userDataDir));
}

export function runChromiumImport(
  db: MinDatabase,
  browserOrProfileId: string,
  explicitProfiles?: DetectedBrowserProfile[],
): ImportResult {
  const profiles = explicitProfiles ?? detectChromiumProfiles();
  const detected =
    profiles.find((p) => p.id === browserOrProfileId) ??
    profiles.find((p) => p.browser === browserOrProfileId);

  if (!detected) {
    const fallbackBrowser =
      browserOrProfileId === 'edge' || browserOrProfileId === 'brave' ? browserOrProfileId : 'chrome';
    return { browser: fallbackBrowser, bookmarksImported: 0, historyImported: 0 };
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
      console.warn(`[Importer] Bookmarks import warning for ${detected.id}:`, err);
    }
  }

  // 2. Import History SQLite safely via temp snapshot copy INCLUDING -wal/-shm sidecars
  const histPath = join(detected.profilePath, 'History');
  if (existsSync(histPath)) {
    const tempDir = mkdtempSync(join(tmpdir(), `min-import-${detected.browser}-`));
    const tempCopy = join(tempDir, 'History');
    try {
      copyFileSync(histPath, tempCopy);
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${histPath}${suffix}`;
        if (existsSync(sidecar)) {
          try {
            copyFileSync(sidecar, `${tempCopy}${suffix}`);
          } catch {
            // Best-effort WAL copy
          }
        }
      }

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
             LIMIT 2000`,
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
      console.warn(`[Importer] History import warning for ${detected.id}:`, err);
    } finally {
      try {
        rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Ignore
      }
    }
  }

  return {
    browser: detected.browser,
    profileName: detected.profileName,
    bookmarksImported,
    historyImported,
  };
}
