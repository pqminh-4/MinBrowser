import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  DEFAULT_SETTINGS,
  type BookmarkEntry,
  type BrowserSettings,
  type CustomCosmeticRule,
  type DownloadItemRecord,
  type ExtensionRecord,
  type HistoryEntry,
  type SitePermissionDecision,
  type SitePermissionRule,
  type SpeedDialItem,
  type TabGroup,
  type Workspace,
} from '@minbrowser/shared';

interface SqliteStatement {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

const DEFAULT_WORKSPACES: Workspace[] = [
  { id: 'ws-work', name: 'Công việc', icon: 'briefcase', accentColor: '#7DA6B8', partition: 'persist:ws-work', sortOrder: 0 },
  { id: 'ws-personal', name: 'Cá nhân', icon: 'user', accentColor: '#9AA899', partition: 'persist:ws-personal', sortOrder: 1 },
  { id: 'ws-creative', name: 'Sáng tạo', icon: 'sparkles', accentColor: '#B89E82', partition: 'persist:ws-creative', sortOrder: 2 },
];

const DEFAULT_SPEED_DIAL: SpeedDialItem[] = [
  { id: 'sd-github', title: 'GitHub', url: 'https://github.com', domain: 'github.com', sortOrder: 0 },
  { id: 'sd-youtube', title: 'YouTube', url: 'https://www.youtube.com', domain: 'youtube.com', sortOrder: 1 },
  { id: 'sd-notion', title: 'Notion', url: 'https://www.notion.so', domain: 'notion.so', sortOrder: 2 },
  { id: 'sd-figma', title: 'Figma', url: 'https://www.figma.com', domain: 'figma.com', sortOrder: 3 },
  { id: 'sd-google', title: 'Google', url: 'https://www.google.com', domain: 'google.com', sortOrder: 4 },
  { id: 'sd-wikipedia', title: 'Wikipedia', url: 'https://vi.wikipedia.org', domain: 'vi.wikipedia.org', sortOrder: 5 },
  { id: 'sd-reddit', title: 'Reddit', url: 'https://www.reddit.com', domain: 'reddit.com', sortOrder: 6 },
  { id: 'sd-stackoverflow', title: 'Stack Overflow', url: 'https://stackoverflow.com', domain: 'stackoverflow.com', sortOrder: 7 },
];

export interface PersistedSessionTab {
  id: string;
  workspaceId: string;
  groupId?: string | null;
  url: string;
  title: string;
  favicon: string | null;
  isPinned: boolean;
  scrollY: number;
  sortOrder: number;
}

export interface PersistedSession {
  activeWorkspaceId: string;
  activeTabId: string | null;
  tabs: PersistedSessionTab[];
}

export interface StoredVaultRow {
  id: string;
  origin: string;
  title: string;
  username: string;
  passwordEnc: string;
  iv: string;
  authTag: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
  lastUsedAt: number | null;
}

interface FallbackState {
  settings: BrowserSettings;
  workspaces: Workspace[];
  tabGroups: TabGroup[];
  speedDial: SpeedDialItem[];
  history: HistoryEntry[];
  bookmarks: BookmarkEntry[];
  downloads: DownloadItemRecord[];
  extensions: ExtensionRecord[];
  permissions: SitePermissionRule[];
  zoomMap: Record<string, number>;
  darkModeMap: Record<string, boolean>;
  customCosmetics: CustomCosmeticRule[];
  vaultRows: StoredVaultRow[];
  shieldSiteOverrides: Record<string, boolean>;
  meta: Record<string, string>;
  nextHistoryId: number;
}

function tryOpenNodeSqlite(dbPath: string): SqliteDatabase | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const sqlite = require('node:sqlite') as { DatabaseSync: new (path: string) => SqliteDatabase };
    return new sqlite.DatabaseSync(dbPath);
  } catch {
    return null;
  }
}

export class MinDatabase {
  private readonly dbPath: string;
  private readonly jsonFallbackPath: string;
  private sqlite: SqliteDatabase | null = null;
  private fallback: FallbackState | null = null;
  public readonly backend: 'sqlite-wal' | 'json-fallback';

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.dbPath = join(dataDir, 'minbrowser.db');
    this.jsonFallbackPath = join(dataDir, 'minbrowser.store.json');

    this.sqlite = tryOpenNodeSqlite(this.dbPath);
    if (this.sqlite) {
      this.backend = 'sqlite-wal';
      this.initSqliteSchema();
    } else {
      this.backend = 'json-fallback';
      this.initFallbackStore();
    }
  }

  private initSqliteSchema(): void {
    const db = this.sqlite!;
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        icon TEXT NOT NULL,
        accent_color TEXT NOT NULL,
        partition TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS tab_groups (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        collapsed INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS speed_dial (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        domain TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        url TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        favicon TEXT,
        visit_count INTEGER NOT NULL DEFAULT 1,
        last_visited_at INTEGER NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS history_fts USING fts5(
        url,
        title,
        content='history',
        content_rowid='id'
      );

      CREATE TRIGGER IF NOT EXISTS history_ai AFTER INSERT ON history BEGIN
        INSERT INTO history_fts(rowid, url, title) VALUES (new.id, new.url, new.title);
      END;

      CREATE TRIGGER IF NOT EXISTS history_ad AFTER DELETE ON history BEGIN
        INSERT INTO history_fts(history_fts, rowid, url, title) VALUES ('delete', old.id, old.url, old.title);
      END;

      CREATE TRIGGER IF NOT EXISTS history_au AFTER UPDATE ON history BEGIN
        INSERT INTO history_fts(history_fts, rowid, url, title) VALUES ('delete', old.id, old.url, old.title);
        INSERT INTO history_fts(rowid, url, title) VALUES (new.id, new.url, new.title);
      END;

      CREATE TABLE IF NOT EXISTS bookmarks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        url TEXT NOT NULL UNIQUE,
        folder TEXT NOT NULL DEFAULT 'Bookmarks',
        favicon TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS shield_overrides (
        domain TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS downloads (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        filename TEXT NOT NULL,
        save_path TEXT NOT NULL,
        mime_type TEXT NOT NULL DEFAULT '',
        received_bytes INTEGER NOT NULL DEFAULT 0,
        total_bytes INTEGER NOT NULL DEFAULT 0,
        state TEXT NOT NULL DEFAULT 'progressing',
        started_at INTEGER NOT NULL,
        completed_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS extensions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        version TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        path TEXT NOT NULL UNIQUE,
        enabled INTEGER NOT NULL DEFAULT 1,
        icon_data_url TEXT,
        popup_path TEXT,
        options_page TEXT,
        source TEXT NOT NULL DEFAULT 'unpacked',
        installed_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_permissions (
        domain TEXT NOT NULL,
        permission TEXT NOT NULL,
        decision TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (domain, permission)
      );

      CREATE TABLE IF NOT EXISTS site_zoom (
        domain TEXT PRIMARY KEY,
        zoom_factor REAL NOT NULL DEFAULT 1.0
      );

      CREATE TABLE IF NOT EXISTS site_dark_mode (
        domain TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS custom_cosmetic_rules (
        id TEXT PRIMARY KEY,
        domain TEXT NOT NULL,
        selector TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS password_vault (
        id TEXT PRIMARY KEY,
        origin TEXT NOT NULL,
        title TEXT NOT NULL,
        username TEXT NOT NULL,
        password_enc TEXT NOT NULL,
        iv TEXT NOT NULL,
        auth_tag TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_used_at INTEGER,
        UNIQUE(origin, username)
      );
    `);

    const wsCount = Number(db.prepare('SELECT COUNT(*) as c FROM workspaces').get()?.c ?? 0);
    if (wsCount === 0) {
      const insertWs = db.prepare(
        'INSERT INTO workspaces (id, name, icon, accent_color, partition, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
      );
      for (const ws of DEFAULT_WORKSPACES) {
        insertWs.run(ws.id, ws.name, ws.icon, ws.accentColor, ws.partition, ws.sortOrder);
      }
    }

    const sdCount = Number(db.prepare('SELECT COUNT(*) as c FROM speed_dial').get()?.c ?? 0);
    if (sdCount === 0 && !this.getMeta('speed_dial_seeded')) {
      const insertSd = db.prepare(
        'INSERT INTO speed_dial (id, title, url, domain, sort_order) VALUES (?, ?, ?, ?, ?)',
      );
      for (const item of DEFAULT_SPEED_DIAL) {
        insertSd.run(item.id, item.title, item.url, item.domain, item.sortOrder);
      }
      this.setMeta('speed_dial_seeded', '1');
    }
  }

  private initFallbackStore(): void {
    if (existsSync(this.jsonFallbackPath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.jsonFallbackPath, 'utf-8')) as Partial<FallbackState>;
        this.fallback = {
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
          workspaces: parsed.workspaces?.length ? parsed.workspaces : [...DEFAULT_WORKSPACES],
          tabGroups: parsed.tabGroups ?? [],
          speedDial: parsed.speedDial ?? [...DEFAULT_SPEED_DIAL],
          history: parsed.history ?? [],
          bookmarks: parsed.bookmarks ?? [],
          downloads: parsed.downloads ?? [],
          extensions: parsed.extensions ?? [],
          permissions: parsed.permissions ?? [],
          zoomMap: parsed.zoomMap ?? {},
          darkModeMap: parsed.darkModeMap ?? {},
          customCosmetics: parsed.customCosmetics ?? [],
          vaultRows: parsed.vaultRows ?? [],
          shieldSiteOverrides: parsed.shieldSiteOverrides ?? {},
          meta: parsed.meta ?? {},
          nextHistoryId: parsed.nextHistoryId ?? 1,
        };
        return;
      } catch {
        // Fall through
      }
    }
    this.fallback = {
      settings: { ...DEFAULT_SETTINGS },
      workspaces: [...DEFAULT_WORKSPACES],
      tabGroups: [],
      speedDial: [...DEFAULT_SPEED_DIAL],
      history: [],
      bookmarks: [],
      downloads: [],
      extensions: [],
      permissions: [],
      zoomMap: {},
      darkModeMap: {},
      customCosmetics: [],
      vaultRows: [],
      shieldSiteOverrides: {},
      meta: {},
      nextHistoryId: 1,
    };
    this.flushFallback();
  }

  private flushFallback(): void {
    if (!this.fallback) return;
    mkdirSync(dirname(this.jsonFallbackPath), { recursive: true });
    writeFileSync(this.jsonFallbackPath, JSON.stringify(this.fallback, null, 2), 'utf-8');
  }

  public getMeta(key: string): string | null {
    if (this.sqlite) {
      const row = this.sqlite.prepare('SELECT value FROM meta WHERE key = ?').get(key);
      return row ? String(row.value) : null;
    }
    return this.fallback!.meta[key] ?? null;
  }

  public setMeta(key: string, value: string): void {
    if (this.sqlite) {
      this.sqlite
        .prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(key, value);
    } else {
      this.fallback!.meta[key] = value;
      this.flushFallback();
    }
  }

  public getSettings(): BrowserSettings {
    const raw = this.getMeta('settings');
    if (!raw) return { ...DEFAULT_SETTINGS };
    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<BrowserSettings>) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  public saveSettings(settings: BrowserSettings): void {
    this.setMeta('settings', JSON.stringify(settings));
  }

  public getWorkspaces(): Workspace[] {
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare('SELECT id, name, icon, accent_color, partition, sort_order FROM workspaces ORDER BY sort_order ASC')
        .all();
      return rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        icon: String(r.icon) as Workspace['icon'],
        accentColor: String(r.accent_color),
        partition: String(r.partition),
        sortOrder: Number(r.sort_order),
      }));
    }
    return [...this.fallback!.workspaces].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  public addWorkspace(ws: Workspace): void {
    if (this.sqlite) {
      this.sqlite
        .prepare(
          'INSERT INTO workspaces (id, name, icon, accent_color, partition, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(ws.id, ws.name, ws.icon, ws.accentColor, ws.partition, ws.sortOrder);
    } else {
      this.fallback!.workspaces.push(ws);
      this.flushFallback();
    }
  }

  public renameWorkspace(id: string, name: string): void {
    const clean = name.trim();
    if (!clean) return;
    if (this.sqlite) {
      this.sqlite.prepare('UPDATE workspaces SET name = ? WHERE id = ?').run(clean, id);
    } else {
      const ws = this.fallback!.workspaces.find((w) => w.id === id);
      if (ws) {
        ws.name = clean;
        this.flushFallback();
      }
    }
  }

  public deleteWorkspace(id: string): void {
    if (this.sqlite) {
      this.sqlite.prepare('DELETE FROM workspaces WHERE id = ?').run(id);
    } else {
      this.fallback!.workspaces = this.fallback!.workspaces.filter((w) => w.id !== id);
      this.flushFallback();
    }
  }

  // ---------------- Tab Groups ----------------
  public getTabGroups(): TabGroup[] {
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare('SELECT id, workspace_id, name, color, collapsed FROM tab_groups')
        .all();
      return rows.map((r) => ({
        id: String(r.id),
        workspaceId: String(r.workspace_id),
        name: String(r.name),
        color: String(r.color),
        collapsed: Number(r.collapsed) === 1,
      }));
    }
    return [...this.fallback!.tabGroups];
  }

  public saveTabGroup(group: TabGroup): void {
    if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO tab_groups (id, workspace_id, name, color, collapsed) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color, collapsed = excluded.collapsed`,
        )
        .run(group.id, group.workspaceId, group.name, group.color, group.collapsed ? 1 : 0);
    } else {
      const idx = this.fallback!.tabGroups.findIndex((g) => g.id === group.id);
      if (idx >= 0) this.fallback!.tabGroups[idx] = group;
      else this.fallback!.tabGroups.push(group);
      this.flushFallback();
    }
  }

  public deleteTabGroup(id: string): void {
    if (this.sqlite) {
      this.sqlite.prepare('DELETE FROM tab_groups WHERE id = ?').run(id);
    } else {
      this.fallback!.tabGroups = this.fallback!.tabGroups.filter((g) => g.id !== id);
      this.flushFallback();
    }
  }

  // ---------------- Speed Dial ----------------
  public getSpeedDial(): SpeedDialItem[] {
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare('SELECT id, title, url, domain, sort_order FROM speed_dial ORDER BY sort_order ASC')
        .all();
      return rows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        url: String(r.url),
        domain: String(r.domain),
        sortOrder: Number(r.sort_order),
      }));
    }
    return [...this.fallback!.speedDial].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  public addSpeedDial(item: SpeedDialItem): void {
    if (this.sqlite) {
      this.sqlite
        .prepare(
          'INSERT OR REPLACE INTO speed_dial (id, title, url, domain, sort_order) VALUES (?, ?, ?, ?, ?)',
        )
        .run(item.id, item.title, item.url, item.domain, item.sortOrder);
    } else {
      this.fallback!.speedDial = this.fallback!.speedDial.filter((x) => x.id !== item.id);
      this.fallback!.speedDial.push(item);
      this.flushFallback();
    }
  }

  public removeSpeedDial(id: string): void {
    if (this.sqlite) {
      this.sqlite.prepare('DELETE FROM speed_dial WHERE id = ?').run(id);
    } else {
      this.fallback!.speedDial = this.fallback!.speedDial.filter((x) => x.id !== id);
      this.flushFallback();
    }
  }

  public updateSpeedDial(id: string, title: string, url: string, domain: string): void {
    if (this.sqlite) {
      this.sqlite
        .prepare('UPDATE speed_dial SET title = ?, url = ?, domain = ? WHERE id = ?')
        .run(title, url, domain, id);
    } else {
      const item = this.fallback!.speedDial.find((x) => x.id === id);
      if (item) {
        item.title = title;
        item.url = url;
        item.domain = domain;
        this.flushFallback();
      }
    }
  }

  // ---------------- History (FTS5) ----------------
  public recordVisit(url: string, title: string, favicon: string | null, visitedAt = Date.now(), visitCount = 1): void {
    if (!url || url.startsWith('min://') || url.startsWith('about:') || url.startsWith('chrome-error://')) {
      return;
    }
    const safeTitle = title?.trim() || url;

    if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO history (url, title, favicon, visit_count, last_visited_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(url) DO UPDATE SET
             title = excluded.title,
             favicon = COALESCE(excluded.favicon, history.favicon),
             visit_count = history.visit_count + excluded.visit_count,
             last_visited_at = MAX(history.last_visited_at, excluded.last_visited_at)`,
        )
        .run(url, safeTitle, favicon, visitCount, visitedAt);
    } else {
      const existing = this.fallback!.history.find((h) => h.url === url);
      if (existing) {
        existing.title = safeTitle;
        if (favicon) existing.favicon = favicon;
        existing.visitCount += visitCount;
        existing.lastVisitedAt = Math.max(existing.lastVisitedAt, visitedAt);
      } else {
        this.fallback!.history.push({
          id: this.fallback!.nextHistoryId++,
          url,
          title: safeTitle,
          favicon,
          visitCount,
          lastVisitedAt: visitedAt,
        });
      }
      this.flushFallback();
    }
  }

  public bulkImportHistory(items: Array<{ url: string; title: string; visitCount: number; lastVisitedAt: number }>): number {
    if (items.length === 0) return 0;
    let count = 0;
    if (this.sqlite) {
      const stmt = this.sqlite.prepare(
        `INSERT INTO history (url, title, favicon, visit_count, last_visited_at)
         VALUES (?, ?, NULL, ?, ?)
         ON CONFLICT(url) DO UPDATE SET
           visit_count = MAX(history.visit_count, excluded.visit_count),
           last_visited_at = MAX(history.last_visited_at, excluded.last_visited_at)`,
      );
      this.sqlite.exec('BEGIN TRANSACTION');
      try {
        for (const it of items) {
          if (!it.url.startsWith('http://') && !it.url.startsWith('https://')) continue;
          stmt.run(it.url, it.title || it.url, Math.max(1, it.visitCount), it.lastVisitedAt || Date.now());
          count += 1;
        }
        this.sqlite.exec('COMMIT');
      } catch (err) {
        this.sqlite.exec('ROLLBACK');
        throw err;
      }
      return count;
    }

    for (const it of items) {
      if (!it.url.startsWith('http://') && !it.url.startsWith('https://')) continue;
      this.recordVisit(it.url, it.title, null, it.lastVisitedAt, it.visitCount);
      count += 1;
    }
    return count;
  }

  public queryHistory(query: string, limit = 50): HistoryEntry[] {
    const trimmed = query.trim();
    if (this.sqlite) {
      if (!trimmed) {
        const rows = this.sqlite
          .prepare(
            'SELECT id, url, title, favicon, visit_count, last_visited_at FROM history ORDER BY last_visited_at DESC LIMIT ?',
          )
          .all(limit);
        return rows.map(mapHistoryRow);
      }

      const ftsQuery = trimmed
        .split(/\s+/)
        .filter(Boolean)
        .map((tok) => `"${tok.replace(/"/g, '')}"*`)
        .join(' ');

      try {
        const rows = this.sqlite
          .prepare(
            `SELECT h.id, h.url, h.title, h.favicon, h.visit_count, h.last_visited_at
             FROM history_fts f
             JOIN history h ON h.id = f.rowid
             WHERE history_fts MATCH ?
             ORDER BY (h.visit_count * 1.5 + (h.last_visited_at / 86400000.0)) DESC
             LIMIT ?`,
          )
          .all(ftsQuery, limit);
        if (rows.length > 0) return rows.map(mapHistoryRow);
      } catch {
        // Fall through to LIKE
      }

      const like = `%${trimmed}%`;
      const rows = this.sqlite
        .prepare(
          `SELECT id, url, title, favicon, visit_count, last_visited_at
           FROM history
           WHERE url LIKE ? OR title LIKE ?
           ORDER BY visit_count DESC, last_visited_at DESC
           LIMIT ?`,
        )
        .all(like, like, limit);
      return rows.map(mapHistoryRow);
    }

    const lower = trimmed.toLowerCase();
    return this.fallback!.history
      .filter((h) => !lower || h.url.toLowerCase().includes(lower) || h.title.toLowerCase().includes(lower))
      .sort((a, b) => b.lastVisitedAt - a.lastVisitedAt)
      .slice(0, limit);
  }

  public clearHistory(): void {
    if (this.sqlite) {
      this.sqlite.exec('DELETE FROM history;');
    } else {
      this.fallback!.history = [];
      this.flushFallback();
    }
  }

  // ---------------- Bookmarks ----------------
  public getBookmarks(): BookmarkEntry[] {
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare('SELECT id, title, url, folder, favicon, created_at FROM bookmarks ORDER BY created_at DESC')
        .all();
      return rows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        url: String(r.url),
        folder: String(r.folder),
        favicon: r.favicon ? String(r.favicon) : null,
        createdAt: Number(r.created_at),
      }));
    }
    return [...this.fallback!.bookmarks].sort((a, b) => b.createdAt - a.createdAt);
  }

  public isBookmarked(url: string): boolean {
    if (!url || url.startsWith('min://')) return false;
    if (this.sqlite) {
      return Boolean(this.sqlite.prepare('SELECT 1 FROM bookmarks WHERE url = ?').get(url));
    }
    return this.fallback!.bookmarks.some((b) => b.url === url);
  }

  public createBookmark(entry: { title: string; url: string; folder?: string; favicon?: string | null }): BookmarkEntry {
    const item: BookmarkEntry = {
      id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: entry.title.trim() || entry.url,
      url: entry.url.trim(),
      folder: entry.folder?.trim() || 'Bookmarks',
      favicon: entry.favicon ?? null,
      createdAt: Date.now(),
    };
    if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO bookmarks (id, title, url, folder, favicon, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(url) DO UPDATE SET title = excluded.title, folder = excluded.folder`,
        )
        .run(item.id, item.title, item.url, item.folder, item.favicon, item.createdAt);
    } else {
      this.fallback!.bookmarks = this.fallback!.bookmarks.filter((b) => b.url !== item.url);
      this.fallback!.bookmarks.push(item);
      this.flushFallback();
    }
    return item;
  }

  public deleteBookmark(id: string): void {
    if (this.sqlite) {
      this.sqlite.prepare('DELETE FROM bookmarks WHERE id = ?').run(id);
    } else {
      this.fallback!.bookmarks = this.fallback!.bookmarks.filter((b) => b.id !== id);
      this.flushFallback();
    }
  }

  public toggleBookmark(entry: { title: string; url: string; favicon: string | null; folder?: string }): boolean {
    if (this.sqlite) {
      const existing = this.sqlite.prepare('SELECT id FROM bookmarks WHERE url = ?').get(entry.url);
      if (existing) {
        this.sqlite.prepare('DELETE FROM bookmarks WHERE url = ?').run(entry.url);
        return false;
      }
      this.createBookmark(entry);
      return true;
    }

    const idx = this.fallback!.bookmarks.findIndex((b) => b.url === entry.url);
    if (idx !== -1) {
      this.fallback!.bookmarks.splice(idx, 1);
      this.flushFallback();
      return false;
    }
    this.createBookmark(entry);
    return true;
  }

  public bulkImportBookmarks(items: Array<{ title: string; url: string; folder: string }>): number {
    if (items.length === 0) return 0;
    let count = 0;
    if (this.sqlite) {
      const stmt = this.sqlite.prepare(
        `INSERT OR IGNORE INTO bookmarks (id, title, url, folder, favicon, created_at)
         VALUES (?, ?, ?, ?, NULL, ?)`,
      );
      this.sqlite.exec('BEGIN TRANSACTION');
      try {
        const now = Date.now();
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          if (!it.url.startsWith('http://') && !it.url.startsWith('https://')) continue;
          stmt.run(`bm-imp-${now}-${i}`, it.title || it.url, it.url, it.folder || 'Imported', now - i);
          count += 1;
        }
        this.sqlite.exec('COMMIT');
      } catch (err) {
        this.sqlite.exec('ROLLBACK');
        throw err;
      }
      return count;
    }
    for (const it of items) {
      if (!it.url.startsWith('http://') && !it.url.startsWith('https://')) continue;
      if (!this.isBookmarked(it.url)) {
        this.createBookmark(it);
        count += 1;
      }
    }
    return count;
  }

  // ---------------- Downloads ----------------
  public getDownloads(limit = 100): DownloadItemRecord[] {
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare(
          `SELECT id, url, filename, save_path, mime_type, received_bytes, total_bytes, state, started_at, completed_at
           FROM downloads ORDER BY started_at DESC LIMIT ?`,
        )
        .all(limit);
      return rows.map((r) => ({
        id: String(r.id),
        url: String(r.url),
        filename: String(r.filename),
        savePath: String(r.save_path),
        mimeType: String(r.mime_type),
        receivedBytes: Number(r.received_bytes),
        totalBytes: Number(r.total_bytes),
        speedBytesPerSec: 0,
        state: String(r.state) as DownloadItemRecord['state'],
        startedAt: Number(r.started_at),
        completedAt: r.completed_at ? Number(r.completed_at) : null,
      }));
    }
    return [...this.fallback!.downloads].sort((a, b) => b.startedAt - a.startedAt).slice(0, limit);
  }

  public upsertDownload(rec: DownloadItemRecord): void {
    if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO downloads (id, url, filename, save_path, mime_type, received_bytes, total_bytes, state, started_at, completed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             save_path = excluded.save_path,
             received_bytes = excluded.received_bytes,
             total_bytes = excluded.total_bytes,
             state = excluded.state,
             completed_at = excluded.completed_at`,
        )
        .run(
          rec.id,
          rec.url,
          rec.filename,
          rec.savePath,
          rec.mimeType,
          rec.receivedBytes,
          rec.totalBytes,
          rec.state,
          rec.startedAt,
          rec.completedAt,
        );
    } else {
      const idx = this.fallback!.downloads.findIndex((d) => d.id === rec.id);
      if (idx >= 0) this.fallback!.downloads[idx] = rec;
      else this.fallback!.downloads.unshift(rec);
      this.flushFallback();
    }
  }

  public removeDownload(id: string): void {
    if (this.sqlite) {
      this.sqlite.prepare('DELETE FROM downloads WHERE id = ?').run(id);
    } else {
      this.fallback!.downloads = this.fallback!.downloads.filter((d) => d.id !== id);
      this.flushFallback();
    }
  }

  public clearCompletedDownloads(): void {
    if (this.sqlite) {
      this.sqlite.prepare("DELETE FROM downloads WHERE state IN ('completed', 'cancelled', 'interrupted')").run();
    } else {
      this.fallback!.downloads = this.fallback!.downloads.filter((d) => d.state === 'progressing' || d.state === 'paused');
      this.flushFallback();
    }
  }

  // ---------------- Extensions ----------------
  public getExtensions(): ExtensionRecord[] {
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare(
          `SELECT id, name, version, description, path, enabled, icon_data_url, popup_path, options_page, source, installed_at
           FROM extensions ORDER BY installed_at DESC`,
        )
        .all();
      return rows.map((r) => ({
        id: String(r.id),
        electronId: null,
        name: String(r.name),
        version: String(r.version),
        description: String(r.description),
        path: String(r.path),
        enabled: Number(r.enabled) === 1,
        iconDataUrl: r.icon_data_url ? String(r.icon_data_url) : null,
        popupPath: r.popup_path ? String(r.popup_path) : null,
        optionsPage: r.options_page ? String(r.options_page) : null,
        source: String(r.source) as 'unpacked' | 'crx',
        installedAt: Number(r.installed_at),
      }));
    }
    return [...this.fallback!.extensions];
  }

  public upsertExtension(ext: ExtensionRecord): void {
    if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO extensions (id, name, version, description, path, enabled, icon_data_url, popup_path, options_page, source, installed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             version = excluded.version,
             description = excluded.description,
             enabled = excluded.enabled,
             icon_data_url = excluded.icon_data_url,
             popup_path = excluded.popup_path,
             options_page = excluded.options_page`,
        )
        .run(
          ext.id,
          ext.name,
          ext.version,
          ext.description,
          ext.path,
          ext.enabled ? 1 : 0,
          ext.iconDataUrl,
          ext.popupPath,
          ext.optionsPage,
          ext.source,
          ext.installedAt,
        );
    } else {
      const idx = this.fallback!.extensions.findIndex((e) => e.id === ext.id);
      if (idx >= 0) this.fallback!.extensions[idx] = ext;
      else this.fallback!.extensions.unshift(ext);
      this.flushFallback();
    }
  }

  public removeExtension(id: string): void {
    if (this.sqlite) {
      this.sqlite.prepare('DELETE FROM extensions WHERE id = ?').run(id);
    } else {
      this.fallback!.extensions = this.fallback!.extensions.filter((e) => e.id !== id);
      this.flushFallback();
    }
  }

  // ---------------- Site Permissions & Zoom ----------------
  public getSitePermission(domain: string, permission: string): SitePermissionDecision | null {
    if (this.sqlite) {
      const row = this.sqlite
        .prepare('SELECT decision FROM site_permissions WHERE domain = ? AND permission = ?')
        .get(domain, permission);
      return row ? (String(row.decision) as SitePermissionDecision) : null;
    }
    return (
      this.fallback!.permissions.find((p) => p.domain === domain && p.permission === permission)?.decision ?? null
    );
  }

  public setSitePermission(domain: string, permission: string, decision: SitePermissionDecision): void {
    const now = Date.now();
    if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO site_permissions (domain, permission, decision, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(domain, permission) DO UPDATE SET decision = excluded.decision, updated_at = excluded.updated_at`,
        )
        .run(domain, permission, decision, now);
    } else {
      const idx = this.fallback!.permissions.findIndex((p) => p.domain === domain && p.permission === permission);
      const rec: SitePermissionRule = { domain, permission, decision, updatedAt: now };
      if (idx >= 0) this.fallback!.permissions[idx] = rec;
      else this.fallback!.permissions.unshift(rec);
      this.flushFallback();
    }
  }

  public listSitePermissions(): SitePermissionRule[] {
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare('SELECT domain, permission, decision, updated_at FROM site_permissions ORDER BY updated_at DESC')
        .all();
      return rows.map((r) => ({
        domain: String(r.domain),
        permission: String(r.permission),
        decision: String(r.decision) as SitePermissionDecision,
        updatedAt: Number(r.updated_at),
      }));
    }
    return [...this.fallback!.permissions].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public revokeSitePermission(domain: string, permission: string): void {
    if (this.sqlite) {
      this.sqlite
        .prepare('DELETE FROM site_permissions WHERE domain = ? AND permission = ?')
        .run(domain, permission);
    } else {
      this.fallback!.permissions = this.fallback!.permissions.filter(
        (p) => !(p.domain === domain && p.permission === permission),
      );
      this.flushFallback();
    }
  }

  public getSiteZoom(domain: string): number {
    if (!domain || domain.startsWith('min://')) return 1.0;
    if (this.sqlite) {
      const row = this.sqlite.prepare('SELECT zoom_factor FROM site_zoom WHERE domain = ?').get(domain);
      return row ? Number(row.zoom_factor) : 1.0;
    }
    return this.fallback!.zoomMap[domain] ?? 1.0;
  }

  public setSiteZoom(domain: string, factor: number): void {
    if (!domain || domain.startsWith('min://')) return;
    const clamped = Math.max(0.5, Math.min(3.0, Math.round(factor * 100) / 100));
    if (this.sqlite) {
      if (clamped === 1.0) {
        this.sqlite.prepare('DELETE FROM site_zoom WHERE domain = ?').run(domain);
      } else {
        this.sqlite
          .prepare(
            'INSERT INTO site_zoom (domain, zoom_factor) VALUES (?, ?) ON CONFLICT(domain) DO UPDATE SET zoom_factor = excluded.zoom_factor',
          )
          .run(domain, clamped);
      }
    } else {
      if (clamped === 1.0) delete this.fallback!.zoomMap[domain];
      else this.fallback!.zoomMap[domain] = clamped;
      this.flushFallback();
    }
  }

  // ---------------- Smart Dark Mode & Custom Cosmetic Rules ----------------
  public getSiteDarkMode(domain: string): boolean {
    if (!domain || domain.startsWith('min://')) return false;
    if (this.sqlite) {
      const row = this.sqlite.prepare('SELECT enabled FROM site_dark_mode WHERE domain = ?').get(domain);
      return row ? Number(row.enabled) === 1 : false;
    }
    return Boolean(this.fallback!.darkModeMap[domain]);
  }

  public setSiteDarkMode(domain: string, enabled: boolean): void {
    if (!domain || domain.startsWith('min://')) return;
    if (this.sqlite) {
      if (!enabled) {
        this.sqlite.prepare('DELETE FROM site_dark_mode WHERE domain = ?').run(domain);
      } else {
        this.sqlite
          .prepare(
            'INSERT INTO site_dark_mode (domain, enabled) VALUES (?, 1) ON CONFLICT(domain) DO UPDATE SET enabled = 1',
          )
          .run(domain);
      }
    } else {
      if (!enabled) delete this.fallback!.darkModeMap[domain];
      else this.fallback!.darkModeMap[domain] = true;
      this.flushFallback();
    }
  }

  public listCustomCosmeticRules(domain?: string): CustomCosmeticRule[] {
    if (this.sqlite) {
      const rows = domain
        ? this.sqlite
            .prepare(
              'SELECT id, domain, selector, created_at FROM custom_cosmetic_rules WHERE domain = ? ORDER BY created_at DESC',
            )
            .all(domain)
        : this.sqlite
            .prepare('SELECT id, domain, selector, created_at FROM custom_cosmetic_rules ORDER BY created_at DESC')
            .all();
      return rows.map((r) => ({
        id: String(r.id),
        domain: String(r.domain),
        selector: String(r.selector),
        createdAt: Number(r.created_at),
      }));
    }
    return this.fallback!.customCosmetics
      .filter((r) => !domain || r.domain === domain)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  public addCustomCosmeticRule(domain: string, selector: string): CustomCosmeticRule {
    const cleanSel = selector.trim();
    const rec: CustomCosmeticRule = {
      id: `cos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      domain,
      selector: cleanSel,
      createdAt: Date.now(),
    };
    if (this.sqlite) {
      this.sqlite
        .prepare('INSERT INTO custom_cosmetic_rules (id, domain, selector, created_at) VALUES (?, ?, ?, ?)')
        .run(rec.id, rec.domain, rec.selector, rec.createdAt);
    } else {
      this.fallback!.customCosmetics.unshift(rec);
      this.flushFallback();
    }
    return rec;
  }

  public deleteCustomCosmeticRule(id: string): void {
    if (this.sqlite) {
      this.sqlite.prepare('DELETE FROM custom_cosmetic_rules WHERE id = ?').run(id);
    } else {
      this.fallback!.customCosmetics = this.fallback!.customCosmetics.filter((r) => r.id !== id);
      this.flushFallback();
    }
  }

  // ---------------- Encrypted Password Vault Rows ----------------
  public listVaultRows(origin?: string): StoredVaultRow[] {
    if (this.sqlite) {
      const rows = origin
        ? this.sqlite
            .prepare(
              `SELECT id, origin, title, username, password_enc, iv, auth_tag, notes, created_at, updated_at, last_used_at
               FROM password_vault WHERE origin = ? ORDER BY updated_at DESC`,
            )
            .all(origin)
        : this.sqlite
            .prepare(
              `SELECT id, origin, title, username, password_enc, iv, auth_tag, notes, created_at, updated_at, last_used_at
               FROM password_vault ORDER BY updated_at DESC`,
            )
            .all();
      return rows.map(mapVaultRow);
    }
    return this.fallback!.vaultRows
      .filter((r) => !origin || r.origin === origin)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public getVaultRowById(id: string): StoredVaultRow | null {
    if (this.sqlite) {
      const row = this.sqlite
        .prepare(
          `SELECT id, origin, title, username, password_enc, iv, auth_tag, notes, created_at, updated_at, last_used_at
           FROM password_vault WHERE id = ?`,
        )
        .get(id);
      return row ? mapVaultRow(row) : null;
    }
    return this.fallback!.vaultRows.find((r) => r.id === id) ?? null;
  }

  public upsertVaultRow(row: StoredVaultRow): void {
    if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO password_vault (id, origin, title, username, password_enc, iv, auth_tag, notes, created_at, updated_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(origin, username) DO UPDATE SET
             title = excluded.title,
             password_enc = excluded.password_enc,
             iv = excluded.iv,
             auth_tag = excluded.auth_tag,
             notes = excluded.notes,
             updated_at = excluded.updated_at`,
        )
        .run(
          row.id,
          row.origin,
          row.title,
          row.username,
          row.passwordEnc,
          row.iv,
          row.authTag,
          row.notes,
          row.createdAt,
          row.updatedAt,
          row.lastUsedAt,
        );
    } else {
      const idx = this.fallback!.vaultRows.findIndex(
        (r) => r.origin === row.origin && r.username === row.username,
      );
      if (idx >= 0) this.fallback!.vaultRows[idx] = { ...row, id: this.fallback!.vaultRows[idx].id };
      else this.fallback!.vaultRows.unshift(row);
      this.flushFallback();
    }
  }

  public touchVaultRowUsed(id: string): void {
    const now = Date.now();
    if (this.sqlite) {
      this.sqlite.prepare('UPDATE password_vault SET last_used_at = ? WHERE id = ?').run(now, id);
    } else {
      const r = this.fallback!.vaultRows.find((x) => x.id === id);
      if (r) {
        r.lastUsedAt = now;
        this.flushFallback();
      }
    }
  }

  public deleteVaultRow(id: string): void {
    if (this.sqlite) {
      this.sqlite.prepare('DELETE FROM password_vault WHERE id = ?').run(id);
    } else {
      this.fallback!.vaultRows = this.fallback!.vaultRows.filter((r) => r.id !== id);
      this.flushFallback();
    }
  }

  // ---------------- Shield & Session ----------------
  public getShieldSiteOverride(domain: string): boolean | null {
    if (this.sqlite) {
      const row = this.sqlite.prepare('SELECT enabled FROM shield_overrides WHERE domain = ?').get(domain);
      return row ? Number(row.enabled) === 1 : null;
    }
    const val = this.fallback!.shieldSiteOverrides[domain];
    return typeof val === 'boolean' ? val : null;
  }

  public setShieldSiteOverride(domain: string, enabled: boolean): void {
    if (this.sqlite) {
      this.sqlite
        .prepare(
          'INSERT INTO shield_overrides (domain, enabled) VALUES (?, ?) ON CONFLICT(domain) DO UPDATE SET enabled = excluded.enabled',
        )
        .run(domain, enabled ? 1 : 0);
    } else {
      this.fallback!.shieldSiteOverrides[domain] = enabled;
      this.flushFallback();
    }
  }

  public getTotalBlockedCount(): number {
    return Number(this.getMeta('shield_total_blocked') ?? '0') || 0;
  }

  public saveTotalBlockedCount(count: number): void {
    this.setMeta('shield_total_blocked', String(count));
  }

  public getSession(): PersistedSession | null {
    const raw = this.getMeta('last_session');
    if (!raw) return null;
    try {
      return JSON.parse(raw) as PersistedSession;
    } catch {
      return null;
    }
  }

  public saveSession(session: PersistedSession): void {
    this.setMeta('last_session', JSON.stringify(session));
  }

  public close(): void {
    if (this.sqlite) {
      this.sqlite.close();
      this.sqlite = null;
    }
  }
}

function mapVaultRow(r: Record<string, unknown>): StoredVaultRow {
  return {
    id: String(r.id),
    origin: String(r.origin),
    title: String(r.title),
    username: String(r.username),
    passwordEnc: String(r.password_enc),
    iv: String(r.iv),
    authTag: String(r.auth_tag),
    notes: String(r.notes ?? ''),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    lastUsedAt: r.last_used_at ? Number(r.last_used_at) : null,
  };
}

function mapHistoryRow(r: Record<string, unknown>): HistoryEntry {
  return {
    id: Number(r.id),
    url: String(r.url),
    title: String(r.title),
    favicon: r.favicon ? String(r.favicon) : null,
    visitCount: Number(r.visit_count),
    lastVisitedAt: Number(r.last_visited_at),
  };
}
