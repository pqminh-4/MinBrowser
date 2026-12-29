import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_SETTINGS,
  DEFAULT_WEB_PANELS,
  normalizeVietnameseSearchText,
  type BookmarkEntry,
  type BrowserSettings,
  type CollectionItemRecord,
  type CollectionRecord,
  type CustomCosmeticRule,
  type CustomFilterListRecord,
  type CustomNetworkRuleRecord,
  type DownloadItemRecord,
  type ExtensionRecord,
  type HistoryEntry,
  type InstalledPwaApp,
  type NoteRecord,
  type ReadingListItem,
  type SitePermissionDecision,
  type SitePermissionRule,
  type SiteRulesOverview,
  type SiteSearchEngine,
  type SpeedDialItem,
  type SyncTombstoneEntity,
  type SyncTombstoneRecord,
  type TabGroup,
  type WebPanelItem,
  type Workspace,
} from '@minbrowser/shared';

interface SqliteRunResult {
  changes?: number | bigint;
  lastInsertRowid?: number | bigint;
}

interface SqliteStatement {
  run(...params: unknown[]): SqliteRunResult;
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

const DEFAULT_WORKSPACES: Workspace[] = [
  { id: 'ws-work', name: 'Công việc', icon: 'briefcase', accentColor: '#5B9CF6', partition: 'persist:ws-work', sortOrder: 0 },
  { id: 'ws-personal', name: 'Cá nhân', icon: 'user', accentColor: '#34C79A', partition: 'persist:ws-personal', sortOrder: 1 },
  { id: 'ws-creative', name: 'Sáng tạo', icon: 'sparkles', accentColor: '#E8925A', partition: 'persist:ws-creative', sortOrder: 2 },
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

function openNodeSqlite(dbPath: string): SqliteDatabase {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const sqlite = require('node:sqlite') as { DatabaseSync: new (path: string) => SqliteDatabase };
  return new sqlite.DatabaseSync(dbPath);
}

export class MinDatabase {
  private readonly dbPath: string;
  private sqlite: SqliteDatabase;
  private closed = false;
  public recoveredFromCorruption = false;
  public readonly backend = 'sqlite-wal' as const;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.dbPath = join(dataDir, 'minbrowser.db');
    let opened: SqliteDatabase | null = null;
    try {
      opened = openNodeSqlite(this.dbPath);
      this.sqlite = opened;
      this.initSchema();
    } catch (err) {
      console.error('[MinDatabase] Failed to open or initialize DB, quarantining corrupt file:', err);
      try {
        opened?.close();
      } catch {
        // Ignore close errors
      }
      const ts = Date.now();
      for (const suffix of ['', '-wal', '-shm']) {
        const src = `${this.dbPath}${suffix}`;
        if (existsSync(src)) {
          try {
            renameSync(src, `${this.dbPath}.corrupt.${ts}${suffix}`);
          } catch {
            // Ignore locked sidecar files
          }
        }
      }
      this.recoveredFromCorruption = true;
      this.sqlite = openNodeSqlite(this.dbPath);
      this.initSchema();
    }
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.sqlite.prepare(`PRAGMA table_info(${table})`).all();
    const exists = cols.some((c) => String(c.name) === column);
    if (!exists) {
      this.sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private initSchema(): void {
    const db = this.sqlite;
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
        allow_file_access INTEGER NOT NULL DEFAULT 0,
        allow_in_incognito INTEGER NOT NULL DEFAULT 0,
        manifest_version INTEGER NOT NULL DEFAULT 3,
        permissions_json TEXT NOT NULL DEFAULT '[]',
        host_permissions_json TEXT NOT NULL DEFAULT '[]',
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

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS web_panels (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT 'globe',
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS sync_tombstones (
        entity_type TEXT NOT NULL,
        entity_key TEXT NOT NULL,
        deleted_at INTEGER NOT NULL,
        PRIMARY KEY (entity_type, entity_key)
      );

      CREATE TABLE IF NOT EXISTS site_forgetful (
        domain TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS site_block_scripts (
        domain TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS custom_filter_lists (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL UNIQUE,
        enabled INTEGER NOT NULL DEFAULT 1,
        rule_count INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS custom_network_rules (
        id TEXT PRIMARY KEY,
        rule TEXT NOT NULL UNIQUE,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#7DA6B8',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS collection_items (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'page',
        title TEXT NOT NULL,
        url TEXT,
        text_content TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reading_list (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        domain TEXT NOT NULL,
        favicon TEXT,
        is_read INTEGER NOT NULL DEFAULT 0,
        added_at INTEGER NOT NULL,
        read_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS site_search_engines (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        keyword TEXT NOT NULL UNIQUE,
        url_template TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS installed_apps (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL UNIQUE,
        domain TEXT NOT NULL,
        favicon TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS domain_favicons (
        domain TEXT PRIMARY KEY,
        data_url TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);

    // Forward-compatible column migrations for existing databases
    this.ensureColumn('extensions', 'allow_file_access', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('extensions', 'allow_in_incognito', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('extensions', 'manifest_version', 'INTEGER NOT NULL DEFAULT 3');
    this.ensureColumn('extensions', 'permissions_json', "TEXT NOT NULL DEFAULT '[]'");
    this.ensureColumn('extensions', 'host_permissions_json', "TEXT NOT NULL DEFAULT '[]'");
    this.ensureColumn('bookmarks', 'updated_at', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('speed_dial', 'updated_at', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('history', 'search_norm', "TEXT NOT NULL DEFAULT ''");

    // Backfill updated_at for legacy bookmarks & speed_dial rows
    db.exec('UPDATE bookmarks SET updated_at = created_at WHERE updated_at = 0;');
    const nowTs = Date.now();
    db.prepare('UPDATE speed_dial SET updated_at = ? WHERE updated_at = 0').run(nowTs);

    // One-time Vietnamese diacritics + đ→d FTS5 migration
    if (this.getMeta('fts_vn_norm_v1') !== '1') {
      const legacyHist = db.prepare('SELECT id, url, title FROM history').all();
      if (legacyHist.length > 0) {
        const upd = db.prepare('UPDATE history SET search_norm = ? WHERE id = ?');
        db.exec('BEGIN TRANSACTION');
        try {
          for (const row of legacyHist) {
            const norm = normalizeVietnameseSearchText(`${String(row.title)} ${String(row.url)}`);
            upd.run(norm, Number(row.id));
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      }
      db.exec(`
        DROP TRIGGER IF EXISTS history_ai;
        DROP TRIGGER IF EXISTS history_ad;
        DROP TRIGGER IF EXISTS history_au;
        DROP TABLE IF EXISTS history_fts;

        CREATE VIRTUAL TABLE history_fts USING fts5(
          url,
          title,
          search_norm,
          content='history',
          content_rowid='id'
        );

        CREATE TRIGGER history_ai AFTER INSERT ON history BEGIN
          INSERT INTO history_fts(rowid, url, title, search_norm)
          VALUES (new.id, new.url, new.title, new.search_norm);
        END;

        CREATE TRIGGER history_ad AFTER DELETE ON history BEGIN
          INSERT INTO history_fts(history_fts, rowid, url, title, search_norm)
          VALUES ('delete', old.id, old.url, old.title, old.search_norm);
        END;

        CREATE TRIGGER history_au AFTER UPDATE ON history BEGIN
          INSERT INTO history_fts(history_fts, rowid, url, title, search_norm)
          VALUES ('delete', old.id, old.url, old.title, old.search_norm);
          INSERT INTO history_fts(rowid, url, title, search_norm)
          VALUES (new.id, new.url, new.title, new.search_norm);
        END;

        INSERT INTO history_fts(history_fts) VALUES('rebuild');
      `);
      this.setMeta('fts_vn_norm_v1', '1');
    }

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

    const wpCount = Number(db.prepare('SELECT COUNT(*) as c FROM web_panels').get()?.c ?? 0);
    if (wpCount === 0 && !this.getMeta('web_panels_seeded')) {
      const insertWp = db.prepare(
        'INSERT INTO web_panels (id, title, url, icon, sort_order) VALUES (?, ?, ?, ?, ?)',
      );
      for (const panel of DEFAULT_WEB_PANELS) {
        insertWp.run(panel.id, panel.title, panel.url, panel.icon, panel.sortOrder ?? 0);
      }
      this.setMeta('web_panels_seeded', '1');
    }

    const ssCount = Number(db.prepare('SELECT COUNT(*) as c FROM site_search_engines').get()?.c ?? 0);
    if (ssCount === 0 && !this.getMeta('site_search_seeded')) {
      const insertSs = db.prepare(
        'INSERT INTO site_search_engines (id, name, keyword, url_template) VALUES (?, ?, ?, ?)',
      );
      const defaults: SiteSearchEngine[] = [
        { id: 'ss-yt', name: 'YouTube', keyword: 'yt', urlTemplate: 'https://www.youtube.com/results?search_query={q}' },
        { id: 'ss-gh', name: 'GitHub', keyword: 'gh', urlTemplate: 'https://github.com/search?q={q}' },
        { id: 'ss-mdn', name: 'MDN Docs', keyword: 'mdn', urlTemplate: 'https://developer.mozilla.org/en-US/search?q={q}' },
        { id: 'ss-npm', name: 'npm', keyword: 'npm', urlTemplate: 'https://www.npmjs.com/search?q={q}' },
        { id: 'ss-wiki', name: 'Wikipedia', keyword: 'wiki', urlTemplate: 'https://en.wikipedia.org/w/index.php?search={q}' },
      ];
      for (const item of defaults) {
        insertSs.run(item.id, item.name, item.keyword, item.urlTemplate);
      }
      this.setMeta('site_search_seeded', '1');
    }
  }

  public getMeta(key: string): string | null {
    if (this.closed) return null;
    const row = this.sqlite.prepare('SELECT value FROM meta WHERE key = ?').get(key);
    return row ? String(row.value) : null;
  }

  public setMeta(key: string, value: string): void {
    if (this.closed) return;
    this.sqlite
      .prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, value);
  }

  public deleteMeta(key: string): void {
    if (this.closed) return;
    this.sqlite.prepare('DELETE FROM meta WHERE key = ?').run(key);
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

  public resetSettings(): BrowserSettings {
    const fresh = { ...DEFAULT_SETTINGS };
    this.saveSettings(fresh);
    return fresh;
  }

  // ---------------- Workspaces ----------------
  public getWorkspaces(): Workspace[] {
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

  public addWorkspace(ws: Workspace): void {
    this.sqlite
      .prepare(
        'INSERT INTO workspaces (id, name, icon, accent_color, partition, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(ws.id, ws.name, ws.icon, ws.accentColor, ws.partition, ws.sortOrder);
  }

  public renameWorkspace(id: string, name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.sqlite.prepare('UPDATE workspaces SET name = ? WHERE id = ?').run(clean, id);
  }

  public deleteWorkspace(id: string): void {
    this.sqlite.prepare('DELETE FROM tab_groups WHERE workspace_id = ?').run(id);
    this.sqlite.prepare('DELETE FROM workspaces WHERE id = ?').run(id);
  }

  // ---------------- Tab Groups ----------------
  public getTabGroups(): TabGroup[] {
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

  public saveTabGroup(group: TabGroup): void {
    this.sqlite
      .prepare(
        `INSERT INTO tab_groups (id, workspace_id, name, color, collapsed) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color, collapsed = excluded.collapsed`,
      )
      .run(group.id, group.workspaceId, group.name, group.color, group.collapsed ? 1 : 0);
  }

  public deleteTabGroup(id: string): void {
    this.sqlite.prepare('DELETE FROM tab_groups WHERE id = ?').run(id);
  }

  // ---------------- Web Panels ----------------
  public getWebPanels(): WebPanelItem[] {
    const rows = this.sqlite
      .prepare('SELECT id, title, url, icon, sort_order FROM web_panels ORDER BY sort_order ASC')
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      url: String(r.url),
      icon: String(r.icon) as WebPanelItem['icon'],
      sortOrder: Number(r.sort_order),
    }));
  }

  public addWebPanel(panel: WebPanelItem): void {
    this.sqlite
      .prepare('INSERT OR REPLACE INTO web_panels (id, title, url, icon, sort_order) VALUES (?, ?, ?, ?, ?)')
      .run(panel.id, panel.title, panel.url, panel.icon, panel.sortOrder ?? this.getWebPanels().length);
  }

  public updateWebPanel(id: string, patch: { title?: string; url?: string; icon?: WebPanelItem['icon'] }): void {
    const existing = this.getWebPanels().find((p) => p.id === id);
    if (!existing) return;
    this.sqlite
      .prepare('UPDATE web_panels SET title = ?, url = ?, icon = ? WHERE id = ?')
      .run(patch.title?.trim() || existing.title, patch.url?.trim() || existing.url, patch.icon ?? existing.icon, id);
  }

  public removeWebPanel(id: string): void {
    this.sqlite.prepare('DELETE FROM web_panels WHERE id = ?').run(id);
  }

  // ---------------- Domain Favicon Local Cache ----------------
  public getDomainFavicon(domain: string): string | null {
    if (this.closed || !domain) return null;
    const row = this.sqlite
      .prepare('SELECT data_url FROM domain_favicons WHERE domain = ?')
      .get(domain.toLowerCase());
    return row ? String(row.data_url) : null;
  }

  public setDomainFavicon(domain: string, dataUrl: string): void {
    if (this.closed || !domain || !dataUrl.startsWith('data:image/')) return;
    this.sqlite
      .prepare(
        `INSERT INTO domain_favicons (domain, data_url, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(domain) DO UPDATE SET data_url = excluded.data_url, updated_at = excluded.updated_at`,
      )
      .run(domain.toLowerCase(), dataUrl, Date.now());
  }

  // ---------------- Speed Dial ----------------
  public getSpeedDial(): SpeedDialItem[] {
    const rows = this.sqlite
      .prepare(
        `SELECT s.id, s.title, s.url, s.domain, s.sort_order, s.updated_at, f.data_url AS favicon_data_url
         FROM speed_dial s
         LEFT JOIN domain_favicons f ON lower(f.domain) = lower(s.domain)
         ORDER BY s.sort_order ASC`,
      )
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      url: String(r.url),
      domain: String(r.domain),
      sortOrder: Number(r.sort_order),
      updatedAt: Number(r.updated_at || 0),
      faviconDataUrl: r.favicon_data_url ? String(r.favicon_data_url) : null,
    }));
  }

  public addSpeedDial(item: SpeedDialItem): void {
    const updatedAt = item.updatedAt && item.updatedAt > 0 ? item.updatedAt : Date.now();
    // Prevent duplicate URL cards when syncing across devices
    const existingByUrl = this.sqlite
      .prepare('SELECT id FROM speed_dial WHERE url = ?')
      .get(item.url);
    if (existingByUrl && String(existingByUrl.id) !== item.id) {
      this.sqlite
        .prepare('UPDATE speed_dial SET title = ?, domain = ?, sort_order = ?, updated_at = ? WHERE id = ?')
        .run(item.title, item.domain, item.sortOrder, updatedAt, String(existingByUrl.id));
    } else {
      this.sqlite
        .prepare(
          'INSERT OR REPLACE INTO speed_dial (id, title, url, domain, sort_order, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(item.id, item.title, item.url, item.domain, item.sortOrder, updatedAt);
    }
    this.clearSyncTombstone('speed_dial', item.url);
  }

  public removeSpeedDial(id: string, recordTombstone = true): void {
    const existing = this.sqlite.prepare('SELECT url FROM speed_dial WHERE id = ?').get(id);
    if (existing && recordTombstone) {
      this.recordSyncTombstone('speed_dial', String(existing.url));
    }
    this.sqlite.prepare('DELETE FROM speed_dial WHERE id = ?').run(id);
  }

  public removeSpeedDialByUrl(url: string): void {
    this.sqlite.prepare('DELETE FROM speed_dial WHERE url = ?').run(url);
  }

  public updateSpeedDial(id: string, title: string, url: string, domain: string): void {
    const prev = this.sqlite.prepare('SELECT url FROM speed_dial WHERE id = ?').get(id);
    if (prev && String(prev.url) !== url) {
      this.recordSyncTombstone('speed_dial', String(prev.url));
    }
    this.sqlite
      .prepare('UPDATE speed_dial SET title = ?, url = ?, domain = ?, updated_at = ? WHERE id = ?')
      .run(title, url, domain, Date.now(), id);
    this.clearSyncTombstone('speed_dial', url);
  }

  public reorderSpeedDial(orderedIds: string[]): SpeedDialItem[] {
    const stmt = this.sqlite.prepare('UPDATE speed_dial SET sort_order = ? WHERE id = ?');
    this.sqlite.exec('BEGIN TRANSACTION');
    try {
      orderedIds.forEach((id, idx) => stmt.run(idx, id));
      this.sqlite.exec('COMMIT');
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }
    return this.getSpeedDial();
  }

  // ---------------- History (FTS5) ----------------
  public recordVisit(url: string, title: string, favicon: string | null, visitedAt = Date.now(), visitCount = 1): void {
    if (this.closed) return;
    if (!url || url.startsWith('min://') || url.startsWith('about:') || url.startsWith('chrome-error://') || url.startsWith('data:')) {
      return;
    }
    const safeTitle = title?.trim() || url;
    const norm = normalizeVietnameseSearchText(`${safeTitle} ${url}`);

    this.sqlite
      .prepare(
        `INSERT INTO history (url, title, favicon, visit_count, last_visited_at, search_norm)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(url) DO UPDATE SET
           title = excluded.title,
           search_norm = excluded.search_norm,
           favicon = COALESCE(excluded.favicon, history.favicon),
           visit_count = history.visit_count + excluded.visit_count,
           last_visited_at = MAX(history.last_visited_at, excluded.last_visited_at)`,
      )
      .run(url, safeTitle, favicon, visitCount, visitedAt, norm);
  }

  /**
   * Updates title and/or favicon for an existing history URL without incrementing `visit_count`.
   */
  public updateHistoryMetadata(url: string, title?: string, favicon?: string | null): void {
    if (this.closed) return;
    if (!url || url.startsWith('min://') || url.startsWith('about:') || url.startsWith('data:')) return;
    if (title && title.trim()) {
      const cleanTitle = title.trim();
      const norm = normalizeVietnameseSearchText(`${cleanTitle} ${url}`);
      this.sqlite.prepare('UPDATE history SET title = ?, search_norm = ? WHERE url = ?').run(cleanTitle, norm, url);
    }
    if (favicon) {
      this.sqlite.prepare('UPDATE history SET favicon = ? WHERE url = ?').run(favicon, url);
    }
  }

  public bulkImportHistory(items: Array<{ url: string; title: string; visitCount: number; lastVisitedAt: number }>): number {
    if (items.length === 0) return 0;
    let count = 0;
    const stmt = this.sqlite.prepare(
      `INSERT INTO history (url, title, favicon, visit_count, last_visited_at, search_norm)
       VALUES (?, ?, NULL, ?, ?, ?)
       ON CONFLICT(url) DO UPDATE SET
         visit_count = MAX(history.visit_count, excluded.visit_count),
         last_visited_at = MAX(history.last_visited_at, excluded.last_visited_at),
         search_norm = CASE WHEN length(history.search_norm) = 0 THEN excluded.search_norm ELSE history.search_norm END`,
    );
    this.sqlite.exec('BEGIN TRANSACTION');
    try {
      for (const it of items) {
        if (!it.url.startsWith('http://') && !it.url.startsWith('https://')) continue;
        const safeTitle = it.title || it.url;
        stmt.run(
          it.url,
          safeTitle,
          Math.max(1, it.visitCount),
          it.lastVisitedAt || Date.now(),
          normalizeVietnameseSearchText(`${safeTitle} ${it.url}`),
        );
        count += 1;
      }
      this.sqlite.exec('COMMIT');
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }
    return count;
  }

  public queryHistory(query: string, limit = 50, offset = 0): HistoryEntry[] {
    const trimmed = query.trim();
    if (!trimmed) {
      const rows = this.sqlite
        .prepare(
          'SELECT id, url, title, favicon, visit_count, last_visited_at FROM history ORDER BY last_visited_at DESC LIMIT ? OFFSET ?',
        )
        .all(limit, offset);
      return rows.map(mapHistoryRow);
    }

    const normQuery = normalizeVietnameseSearchText(trimmed);
    const ftsQuery = normQuery
      .split(/\s+/)
      .filter(Boolean)
      .map((tok) => `"${tok.replace(/"/g, '')}"*`)
      .join(' ');

    if (ftsQuery) {
      try {
        const rows = this.sqlite
          .prepare(
            `SELECT h.id, h.url, h.title, h.favicon, h.visit_count, h.last_visited_at
             FROM history_fts f
             JOIN history h ON h.id = f.rowid
             WHERE history_fts MATCH ?
             ORDER BY (h.visit_count * 1.5 + (h.last_visited_at / 86400000.0)) DESC
             LIMIT ? OFFSET ?`,
          )
          .all(ftsQuery, limit, offset);
        if (rows.length > 0) return rows.map(mapHistoryRow);
      } catch {
        // Fall through to LIKE
      }
    }

    const like = `%${trimmed}%`;
    const normLike = `%${normQuery}%`;
    const rows = this.sqlite
      .prepare(
        `SELECT id, url, title, favicon, visit_count, last_visited_at
         FROM history
         WHERE url LIKE ? OR title LIKE ? OR search_norm LIKE ?
         ORDER BY visit_count DESC, last_visited_at DESC
         LIMIT ? OFFSET ?`,
      )
      .all(like, like, normLike, limit, offset);
    return rows.map(mapHistoryRow);
  }

  public deleteHistoryEntry(id: number): void {
    this.sqlite.prepare('DELETE FROM history WHERE id = ?').run(id);
  }

  public clearHistorySince(sinceMs: number): void {
    if (sinceMs <= 0) {
      this.clearHistory();
      return;
    }
    this.sqlite.prepare('DELETE FROM history WHERE last_visited_at >= ?').run(sinceMs);
  }

  public clearHistory(): void {
    this.sqlite.exec('DELETE FROM history;');
  }

  // ---------------- Bookmarks ----------------
  public getBookmarks(): BookmarkEntry[] {
    const rows = this.sqlite
      .prepare('SELECT id, title, url, folder, favicon, created_at, updated_at FROM bookmarks ORDER BY created_at DESC')
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      url: String(r.url),
      folder: String(r.folder) || 'Bookmarks',
      favicon: r.favicon ? String(r.favicon) : null,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at || r.created_at),
    }));
  }

  public isBookmarked(url: string): boolean {
    if (!url || url.startsWith('min://')) return false;
    return Boolean(this.sqlite.prepare('SELECT 1 FROM bookmarks WHERE url = ?').get(url));
  }

  public createBookmark(entry: {
    title: string;
    url: string;
    folder?: string;
    favicon?: string | null;
    createdAt?: number;
    updatedAt?: number;
  }): {
    entry: BookmarkEntry;
    existed: boolean;
  } {
    const cleanUrl = entry.url.trim();
    const existed = this.isBookmarked(cleanUrl);
    const now = Date.now();
    const createdAt = entry.createdAt ?? now;
    const updatedAt = entry.updatedAt ?? Math.max(createdAt, now);
    const item: BookmarkEntry = {
      id: `bm-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: entry.title.trim() || cleanUrl,
      url: cleanUrl,
      folder: entry.folder?.trim() || 'Bookmarks',
      favicon: entry.favicon ?? null,
      createdAt,
      updatedAt,
    };
    this.sqlite
      .prepare(
        `INSERT INTO bookmarks (id, title, url, folder, favicon, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(url) DO UPDATE SET
           title = excluded.title,
           folder = excluded.folder,
           favicon = COALESCE(excluded.favicon, bookmarks.favicon),
           updated_at = MAX(bookmarks.updated_at, excluded.updated_at)`,
      )
      .run(item.id, item.title, item.url, item.folder, item.favicon, item.createdAt, item.updatedAt);
    this.clearSyncTombstone('bookmark', cleanUrl);
    return { entry: item, existed };
  }

  public updateBookmark(
    id: string,
    patch: { title?: string; url?: string; folder?: string },
  ): BookmarkEntry | null {
    const row = this.sqlite
      .prepare('SELECT id, title, url, folder, favicon, created_at FROM bookmarks WHERE id = ?')
      .get(id);
    if (!row) return null;

    const prevUrl = String(row.url);
    const nextUrl = patch.url?.trim() || prevUrl;
    const nextTitle = patch.title?.trim() || String(row.title);
    const nextFolder = patch.folder?.trim() || 'Bookmarks';
    const updatedAt = Date.now();

    if (nextUrl !== prevUrl) {
      // Remove any existing duplicate row on target URL before updating
      this.sqlite.prepare('DELETE FROM bookmarks WHERE url = ? AND id != ?').run(nextUrl, id);
      this.recordSyncTombstone('bookmark', prevUrl);
    }

    this.sqlite
      .prepare('UPDATE bookmarks SET title = ?, url = ?, folder = ?, updated_at = ? WHERE id = ?')
      .run(nextTitle, nextUrl, nextFolder, updatedAt, id);
    this.clearSyncTombstone('bookmark', nextUrl);

    return {
      id: String(row.id),
      title: nextTitle,
      url: nextUrl,
      folder: nextFolder,
      favicon: row.favicon ? String(row.favicon) : null,
      createdAt: Number(row.created_at),
      updatedAt,
    };
  }

  public renameBookmarkFolder(oldName: string, newName: string): void {
    const cleanNew = newName.trim();
    if (!cleanNew || oldName === cleanNew) return;
    this.sqlite.prepare('UPDATE bookmarks SET folder = ?, updated_at = ? WHERE folder = ?').run(cleanNew, Date.now(), oldName);
  }

  public deleteBookmark(id: string, recordTombstone = true): void {
    const row = this.sqlite.prepare('SELECT url FROM bookmarks WHERE id = ?').get(id);
    if (row && recordTombstone) {
      this.recordSyncTombstone('bookmark', String(row.url));
    }
    this.sqlite.prepare('DELETE FROM bookmarks WHERE id = ?').run(id);
  }

  public deleteBookmarkByUrl(url: string): void {
    this.sqlite.prepare('DELETE FROM bookmarks WHERE url = ?').run(url);
  }

  public toggleBookmark(entry: { title: string; url: string; favicon: string | null; folder?: string }): boolean {
    const existing = this.sqlite.prepare('SELECT id FROM bookmarks WHERE url = ?').get(entry.url);
    if (existing) {
      this.deleteBookmark(String(existing.id), true);
      return false;
    }
    this.createBookmark(entry);
    return true;
  }

  public bulkImportBookmarks(items: Array<{ title: string; url: string; folder: string }>): number {
    if (items.length === 0) return 0;
    let count = 0;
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
        const res = stmt.run(`bm-imp-${now}-${i}`, it.title || it.url, it.url, it.folder?.trim() || 'Imported', now - i);
        if (Number(res.changes ?? 0) > 0) {
          count += 1;
          this.clearSyncTombstone('bookmark', it.url);
        }
      }
      this.sqlite.exec('COMMIT');
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }
    return count;
  }

  // ---------------- Downloads ----------------
  public getDownloads(limit = 100): DownloadItemRecord[] {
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

  public markStaleDownloadsInterrupted(): void {
    this.sqlite
      .prepare(
        "UPDATE downloads SET state = 'interrupted', completed_at = COALESCE(completed_at, ?) WHERE state IN ('progressing', 'paused')",
      )
      .run(Date.now());
  }

  public upsertDownload(rec: DownloadItemRecord): void {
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
  }

  public removeDownload(id: string): void {
    this.sqlite.prepare('DELETE FROM downloads WHERE id = ?').run(id);
  }

  public clearCompletedDownloads(): void {
    this.sqlite.prepare("DELETE FROM downloads WHERE state IN ('completed', 'cancelled', 'interrupted')").run();
  }

  // ---------------- Extensions ----------------
  public getExtensions(): ExtensionRecord[] {
    const rows = this.sqlite
      .prepare(
        `SELECT id, name, version, description, path, enabled, allow_file_access, allow_in_incognito,
                manifest_version, permissions_json, host_permissions_json, icon_data_url, popup_path,
                options_page, source, installed_at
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
      allowFileAccess: Number(r.allow_file_access ?? 0) === 1,
      allowInIncognito: Number(r.allow_in_incognito ?? 0) === 1,
      manifestVersion: Number(r.manifest_version ?? 3),
      permissions: safeJsonArray(r.permissions_json),
      hostPermissions: safeJsonArray(r.host_permissions_json),
      iconDataUrl: r.icon_data_url ? String(r.icon_data_url) : null,
      popupPath: r.popup_path ? String(r.popup_path) : null,
      optionsPage: r.options_page ? String(r.options_page) : null,
      source: String(r.source) as 'unpacked' | 'crx',
      installedAt: Number(r.installed_at),
    }));
  }

  public upsertExtension(ext: ExtensionRecord): void {
    this.sqlite
      .prepare(
        `INSERT INTO extensions (
           id, name, version, description, path, enabled, allow_file_access, allow_in_incognito,
           manifest_version, permissions_json, host_permissions_json, icon_data_url, popup_path,
           options_page, source, installed_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           version = excluded.version,
           description = excluded.description,
           enabled = excluded.enabled,
           allow_file_access = excluded.allow_file_access,
           allow_in_incognito = excluded.allow_in_incognito,
           manifest_version = excluded.manifest_version,
           permissions_json = excluded.permissions_json,
           host_permissions_json = excluded.host_permissions_json,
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
        ext.allowFileAccess ? 1 : 0,
        ext.allowInIncognito ? 1 : 0,
        ext.manifestVersion ?? 3,
        JSON.stringify(ext.permissions ?? []),
        JSON.stringify(ext.hostPermissions ?? []),
        ext.iconDataUrl,
        ext.popupPath,
        ext.optionsPage,
        ext.source,
        ext.installedAt,
      );
  }

  public removeExtension(id: string): void {
    this.sqlite.prepare('DELETE FROM extensions WHERE id = ?').run(id);
  }

  // ---------------- Site Permissions & Zoom & Dark Mode & Cosmetic Rules ----------------
  public getSitePermission(domain: string, permission: string): SitePermissionDecision | null {
    const row = this.sqlite
      .prepare('SELECT decision FROM site_permissions WHERE domain = ? AND permission = ?')
      .get(domain, permission);
    return row ? (String(row.decision) as SitePermissionDecision) : null;
  }

  public setSitePermission(domain: string, permission: string, decision: SitePermissionDecision): void {
    const now = Date.now();
    this.sqlite
      .prepare(
        `INSERT INTO site_permissions (domain, permission, decision, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(domain, permission) DO UPDATE SET decision = excluded.decision, updated_at = excluded.updated_at`,
      )
      .run(domain, permission, decision, now);
  }

  public listSitePermissions(): SitePermissionRule[] {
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

  public revokeSitePermission(domain: string, permission: string): void {
    this.sqlite
      .prepare('DELETE FROM site_permissions WHERE domain = ? AND permission = ?')
      .run(domain, permission);
  }

  public getSiteZoom(domain: string): number {
    if (!domain || domain.startsWith('min://')) return 1.0;
    const row = this.sqlite.prepare('SELECT zoom_factor FROM site_zoom WHERE domain = ?').get(domain);
    return row ? Number(row.zoom_factor) : 1.0;
  }

  public setSiteZoom(domain: string, factor: number): void {
    if (!domain || domain.startsWith('min://')) return;
    const clamped = Math.max(0.5, Math.min(3.0, Math.round(factor * 100) / 100));
    if (clamped === 1.0) {
      this.sqlite.prepare('DELETE FROM site_zoom WHERE domain = ?').run(domain);
    } else {
      this.sqlite
        .prepare(
          'INSERT INTO site_zoom (domain, zoom_factor) VALUES (?, ?) ON CONFLICT(domain) DO UPDATE SET zoom_factor = excluded.zoom_factor',
        )
        .run(domain, clamped);
    }
  }

  public getSiteDarkMode(domain: string): boolean {
    if (!domain || domain.startsWith('min://')) return false;
    const row = this.sqlite.prepare('SELECT enabled FROM site_dark_mode WHERE domain = ?').get(domain);
    return row ? Number(row.enabled) === 1 : false;
  }

  public setSiteDarkMode(domain: string, enabled: boolean): void {
    if (!domain || domain.startsWith('min://')) return;
    if (!enabled) {
      this.sqlite.prepare('DELETE FROM site_dark_mode WHERE domain = ?').run(domain);
    } else {
      this.sqlite
        .prepare(
          'INSERT INTO site_dark_mode (domain, enabled) VALUES (?, 1) ON CONFLICT(domain) DO UPDATE SET enabled = 1',
        )
        .run(domain);
    }
  }

  public listCustomCosmeticRules(domain?: string): CustomCosmeticRule[] {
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

  public addCustomCosmeticRule(domain: string, selector: string, createdAt = Date.now()): CustomCosmeticRule {
    const cleanSel = selector.trim();
    const rec: CustomCosmeticRule = {
      id: `cos-${createdAt}-${Math.random().toString(36).slice(2, 6)}`,
      domain,
      selector: cleanSel,
      createdAt,
    };
    this.sqlite
      .prepare('INSERT INTO custom_cosmetic_rules (id, domain, selector, created_at) VALUES (?, ?, ?, ?)')
      .run(rec.id, rec.domain, rec.selector, rec.createdAt);
    this.clearSyncTombstone('custom_cosmetic', `${domain}|${cleanSel}`);
    return rec;
  }

  public deleteCustomCosmeticRule(id: string, recordTombstone = true): void {
    const row = this.sqlite.prepare('SELECT domain, selector FROM custom_cosmetic_rules WHERE id = ?').get(id);
    if (row && recordTombstone) {
      this.recordSyncTombstone('custom_cosmetic', `${String(row.domain)}|${String(row.selector)}`);
    }
    this.sqlite.prepare('DELETE FROM custom_cosmetic_rules WHERE id = ?').run(id);
  }

  public deleteCustomCosmeticRuleByKey(domain: string, selector: string): void {
    this.sqlite.prepare('DELETE FROM custom_cosmetic_rules WHERE domain = ? AND selector = ?').run(domain, selector);
  }

  public getSiteRulesOverview(): SiteRulesOverview {
    const shieldRows = this.sqlite
      .prepare('SELECT domain, enabled FROM shield_overrides ORDER BY domain ASC')
      .all();
    const zoomRows = this.sqlite
      .prepare('SELECT domain, zoom_factor FROM site_zoom ORDER BY domain ASC')
      .all();
    const darkRows = this.sqlite
      .prepare('SELECT domain FROM site_dark_mode WHERE enabled = 1 ORDER BY domain ASC')
      .all();
    const forgetfulRows = this.sqlite
      .prepare('SELECT domain FROM site_forgetful WHERE enabled = 1 ORDER BY domain ASC')
      .all();
    const scriptRows = this.sqlite
      .prepare('SELECT domain FROM site_block_scripts WHERE enabled = 1 ORDER BY domain ASC')
      .all();

    return {
      shieldOverrides: shieldRows.map((r) => ({
        domain: String(r.domain),
        enabled: Number(r.enabled) === 1,
      })),
      customCosmetics: this.listCustomCosmeticRules(),
      siteZooms: zoomRows.map((r) => ({
        domain: String(r.domain),
        zoomFactor: Number(r.zoom_factor),
      })),
      siteDarkModes: darkRows.map((r) => String(r.domain)),
      forgetfulSites: forgetfulRows.map((r) => String(r.domain)),
      scriptBlockedSites: scriptRows.map((r) => String(r.domain)),
    };
  }

  // ---------------- Forgetful Browsing & Per-Site JS Blocking ----------------
  public getSiteForgetful(domain: string): boolean {
    if (!domain || domain.startsWith('min://')) return false;
    const row = this.sqlite.prepare('SELECT enabled FROM site_forgetful WHERE domain = ?').get(domain);
    return row ? Number(row.enabled) === 1 : false;
  }

  public setSiteForgetful(domain: string, enabled: boolean): void {
    if (!domain || domain.startsWith('min://')) return;
    if (!enabled) {
      this.sqlite.prepare('DELETE FROM site_forgetful WHERE domain = ?').run(domain);
    } else {
      this.sqlite
        .prepare('INSERT INTO site_forgetful (domain, enabled) VALUES (?, 1) ON CONFLICT(domain) DO UPDATE SET enabled = 1')
        .run(domain);
    }
  }

  public getSiteBlockScripts(domain: string): boolean {
    if (!domain || domain.startsWith('min://')) return false;
    const row = this.sqlite.prepare('SELECT enabled FROM site_block_scripts WHERE domain = ?').get(domain);
    return row ? Number(row.enabled) === 1 : false;
  }

  public setSiteBlockScripts(domain: string, enabled: boolean): void {
    if (!domain || domain.startsWith('min://')) return;
    if (!enabled) {
      this.sqlite.prepare('DELETE FROM site_block_scripts WHERE domain = ?').run(domain);
    } else {
      this.sqlite
        .prepare('INSERT INTO site_block_scripts (domain, enabled) VALUES (?, 1) ON CONFLICT(domain) DO UPDATE SET enabled = 1')
        .run(domain);
    }
  }

  // ---------------- Custom Filter Lists & Manual Rules (Brave Shields) ----------------
  public listCustomFilterLists(): CustomFilterListRecord[] {
    const rows = this.sqlite
      .prepare('SELECT id, name, url, enabled, rule_count, updated_at FROM custom_filter_lists ORDER BY name ASC')
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      url: String(r.url),
      enabled: Number(r.enabled) === 1,
      ruleCount: Number(r.rule_count ?? 0),
      updatedAt: r.updated_at ? Number(r.updated_at) : null,
    }));
  }

  public addCustomFilterList(name: string, url: string): CustomFilterListRecord {
    const cleanUrl = url.trim();
    const existing = this.sqlite
      .prepare('SELECT id, name, url, enabled, rule_count, updated_at FROM custom_filter_lists WHERE url = ?')
      .get(cleanUrl);
    if (existing) {
      return {
        id: String(existing.id),
        name: String(existing.name),
        url: String(existing.url),
        enabled: Number(existing.enabled) === 1,
        ruleCount: Number(existing.rule_count ?? 0),
        updatedAt: existing.updated_at ? Number(existing.updated_at) : null,
      };
    }
    const rec: CustomFilterListRecord = {
      id: `cfl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim() || cleanUrl.split('/').pop() || 'Custom List',
      url: cleanUrl,
      enabled: true,
      ruleCount: 0,
      updatedAt: null,
    };
    this.sqlite
      .prepare(
        'INSERT INTO custom_filter_lists (id, name, url, enabled, rule_count, updated_at) VALUES (?, ?, ?, 1, 0, NULL)',
      )
      .run(rec.id, rec.name, rec.url);
    return rec;
  }

  public toggleCustomFilterList(id: string): CustomFilterListRecord[] {
    this.sqlite.prepare('UPDATE custom_filter_lists SET enabled = CASE WHEN enabled = 1 THEN 0 ELSE 1 END WHERE id = ?').run(id);
    return this.listCustomFilterLists();
  }

  public updateCustomFilterListStats(id: string, ruleCount: number, updatedAt: number): void {
    this.sqlite
      .prepare('UPDATE custom_filter_lists SET rule_count = ?, updated_at = ? WHERE id = ?')
      .run(ruleCount, updatedAt, id);
  }

  public removeCustomFilterList(id: string): CustomFilterListRecord[] {
    this.sqlite.prepare('DELETE FROM custom_filter_lists WHERE id = ?').run(id);
    return this.listCustomFilterLists();
  }

  public listCustomNetworkRules(): CustomNetworkRuleRecord[] {
    const rows = this.sqlite
      .prepare('SELECT id, rule, enabled, created_at FROM custom_network_rules ORDER BY created_at DESC')
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      rule: String(r.rule),
      enabled: Number(r.enabled) === 1,
      createdAt: Number(r.created_at),
    }));
  }

  public addCustomNetworkRule(rule: string): CustomNetworkRuleRecord | null {
    const clean = rule.trim();
    if (!clean || clean.startsWith('!') || clean.length > 500) return null;
    const now = Date.now();
    const rec: CustomNetworkRuleRecord = {
      id: `cnr-${now}-${Math.random().toString(36).slice(2, 6)}`,
      rule: clean,
      enabled: true,
      createdAt: now,
    };
    this.sqlite
      .prepare('INSERT OR IGNORE INTO custom_network_rules (id, rule, enabled, created_at) VALUES (?, ?, 1, ?)')
      .run(rec.id, rec.rule, rec.createdAt);
    return rec;
  }

  public removeCustomNetworkRule(id: string): CustomNetworkRuleRecord[] {
    this.sqlite.prepare('DELETE FROM custom_network_rules WHERE id = ?').run(id);
    return this.listCustomNetworkRules();
  }

  // ---------------- Collections (Edge) ----------------
  public listCollections(): CollectionRecord[] {
    const rows = this.sqlite
      .prepare(
        `SELECT c.id, c.name, c.color, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM collection_items ci WHERE ci.collection_id = c.id) AS item_count
         FROM collections c ORDER BY c.updated_at DESC`,
      )
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      color: String(r.color),
      itemCount: Number(r.item_count ?? 0),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  public createCollection(name: string, color = '#7DA6B8'): CollectionRecord {
    const now = Date.now();
    const rec: CollectionRecord = {
      id: `col-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim() || 'Collection',
      color,
      itemCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.sqlite
      .prepare('INSERT INTO collections (id, name, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(rec.id, rec.name, rec.color, rec.createdAt, rec.updatedAt);
    return rec;
  }

  public deleteCollection(id: string): void {
    this.sqlite.prepare('DELETE FROM collection_items WHERE collection_id = ?').run(id);
    this.sqlite.prepare('DELETE FROM collections WHERE id = ?').run(id);
  }

  public listCollectionItems(collectionId: string): CollectionItemRecord[] {
    const rows = this.sqlite
      .prepare(
        `SELECT id, collection_id, kind, title, url, text_content, note, sort_order, created_at
         FROM collection_items WHERE collection_id = ? ORDER BY sort_order ASC, created_at DESC`,
      )
      .all(collectionId);
    return rows.map((r) => ({
      id: String(r.id),
      collectionId: String(r.collection_id),
      kind: String(r.kind) as CollectionItemRecord['kind'],
      title: String(r.title),
      url: r.url ? String(r.url) : null,
      textContent: String(r.text_content ?? ''),
      note: String(r.note ?? ''),
      sortOrder: Number(r.sort_order ?? 0),
      createdAt: Number(r.created_at),
    }));
  }

  public addCollectionItem(input: {
    collectionId: string;
    kind: CollectionItemRecord['kind'];
    title: string;
    url?: string | null;
    textContent?: string;
    note?: string;
  }): CollectionItemRecord {
    const now = Date.now();
    const maxOrder = Number(
      this.sqlite
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM collection_items WHERE collection_id = ?')
        .get(input.collectionId)?.m ?? -1,
    );
    const rec: CollectionItemRecord = {
      id: `ci-${now}-${Math.random().toString(36).slice(2, 6)}`,
      collectionId: input.collectionId,
      kind: input.kind,
      title: input.title.trim() || input.url || 'Item',
      url: input.url ?? null,
      textContent: input.textContent ?? '',
      note: input.note ?? '',
      sortOrder: maxOrder + 1,
      createdAt: now,
    };
    this.sqlite
      .prepare(
        `INSERT INTO collection_items (id, collection_id, kind, title, url, text_content, note, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(rec.id, rec.collectionId, rec.kind, rec.title, rec.url, rec.textContent, rec.note, rec.sortOrder, rec.createdAt);
    this.sqlite.prepare('UPDATE collections SET updated_at = ? WHERE id = ?').run(now, input.collectionId);
    return rec;
  }

  public deleteCollectionItem(id: string): void {
    this.sqlite.prepare('DELETE FROM collection_items WHERE id = ?').run(id);
  }

  // ---------------- Reading List (Chrome / Edge) ----------------
  public listReadingList(): ReadingListItem[] {
    const rows = this.sqlite
      .prepare(
        'SELECT id, url, title, domain, favicon, is_read, added_at, read_at FROM reading_list ORDER BY is_read ASC, added_at DESC',
      )
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      url: String(r.url),
      title: String(r.title),
      domain: String(r.domain),
      favicon: r.favicon ? String(r.favicon) : null,
      isRead: Number(r.is_read) === 1,
      addedAt: Number(r.added_at),
      readAt: r.read_at ? Number(r.read_at) : null,
    }));
  }

  public getReadingListUnreadCount(): number {
    return Number(this.sqlite.prepare('SELECT COUNT(*) AS c FROM reading_list WHERE is_read = 0').get()?.c ?? 0);
  }

  public addReadingListItem(item: { url: string; title: string; domain: string; favicon?: string | null }): ReadingListItem {
    const now = Date.now();
    const existing = this.sqlite
      .prepare('SELECT id, url, title, domain, favicon, is_read, added_at, read_at FROM reading_list WHERE url = ?')
      .get(item.url);
    if (existing) {
      this.sqlite.prepare('UPDATE reading_list SET is_read = 0, read_at = NULL, added_at = ? WHERE id = ?').run(now, existing.id);
      return {
        id: String(existing.id),
        url: String(existing.url),
        title: item.title || String(existing.title),
        domain: String(existing.domain),
        favicon: item.favicon ?? (existing.favicon ? String(existing.favicon) : null),
        isRead: false,
        addedAt: now,
        readAt: null,
      };
    }
    const rec: ReadingListItem = {
      id: `rl-${now}-${Math.random().toString(36).slice(2, 6)}`,
      url: item.url,
      title: item.title.trim() || item.domain || item.url,
      domain: item.domain,
      favicon: item.favicon ?? null,
      isRead: false,
      addedAt: now,
      readAt: null,
    };
    this.sqlite
      .prepare(
        'INSERT INTO reading_list (id, url, title, domain, favicon, is_read, added_at, read_at) VALUES (?, ?, ?, ?, ?, 0, ?, NULL)',
      )
      .run(rec.id, rec.url, rec.title, rec.domain, rec.favicon, rec.addedAt);
    return rec;
  }

  public setReadingListRead(id: string, isRead: boolean): ReadingListItem[] {
    this.sqlite
      .prepare('UPDATE reading_list SET is_read = ?, read_at = ? WHERE id = ?')
      .run(isRead ? 1 : 0, isRead ? Date.now() : null, id);
    return this.listReadingList();
  }

  public removeReadingListItem(id: string): ReadingListItem[] {
    this.sqlite.prepare('DELETE FROM reading_list WHERE id = ?').run(id);
    return this.listReadingList();
  }

  // ---------------- Site Search Engines ----------------
  public listSiteSearchEngines(): SiteSearchEngine[] {
    const rows = this.sqlite
      .prepare('SELECT id, name, keyword, url_template FROM site_search_engines ORDER BY keyword ASC')
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      keyword: String(r.keyword),
      urlTemplate: String(r.url_template),
    }));
  }

  public addSiteSearchEngine(input: { name: string; keyword: string; urlTemplate: string }): SiteSearchEngine | null {
    const kw = input.keyword.trim().toLowerCase().replace(/\s+/g, '');
    const tpl = input.urlTemplate.trim();
    if (!kw || (!tpl.includes('{q}') && !tpl.includes('%s'))) return null;
    const rec: SiteSearchEngine = {
      id: `ss-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: input.name.trim() || kw,
      keyword: kw,
      urlTemplate: tpl,
    };
    this.sqlite
      .prepare(
        `INSERT INTO site_search_engines (id, name, keyword, url_template) VALUES (?, ?, ?, ?)
         ON CONFLICT(keyword) DO UPDATE SET name = excluded.name, url_template = excluded.url_template`,
      )
      .run(rec.id, rec.name, rec.keyword, rec.urlTemplate);
    return rec;
  }

  public removeSiteSearchEngine(id: string): SiteSearchEngine[] {
    this.sqlite.prepare('DELETE FROM site_search_engines WHERE id = ?').run(id);
    return this.listSiteSearchEngines();
  }

  // ---------------- Installed PWA Web Apps ----------------
  public listInstalledApps(): InstalledPwaApp[] {
    const rows = this.sqlite
      .prepare('SELECT id, name, url, domain, favicon, created_at FROM installed_apps ORDER BY created_at DESC')
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      url: String(r.url),
      domain: String(r.domain),
      favicon: r.favicon ? String(r.favicon) : null,
      createdAt: Number(r.created_at),
    }));
  }

  public saveInstalledApp(input: { name: string; url: string; domain: string; favicon?: string | null }): InstalledPwaApp {
    const now = Date.now();
    const rec: InstalledPwaApp = {
      id: `pwa-${now}-${Math.random().toString(36).slice(2, 5)}`,
      name: input.name.trim() || input.domain,
      url: input.url,
      domain: input.domain,
      favicon: input.favicon ?? null,
      createdAt: now,
    };
    this.sqlite
      .prepare(
        `INSERT INTO installed_apps (id, name, url, domain, favicon, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(url) DO UPDATE SET name = excluded.name, favicon = COALESCE(excluded.favicon, installed_apps.favicon)`,
      )
      .run(rec.id, rec.name, rec.url, rec.domain, rec.favicon, rec.createdAt);
    return rec;
  }

  public removeInstalledApp(id: string): InstalledPwaApp[] {
    this.sqlite.prepare('DELETE FROM installed_apps WHERE id = ?').run(id);
    return this.listInstalledApps();
  }

  // ---------------- Encrypted Password Vault Rows ----------------
  public listVaultRows(origin?: string): StoredVaultRow[] {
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

  public getVaultRowById(id: string): StoredVaultRow | null {
    const row = this.sqlite
      .prepare(
        `SELECT id, origin, title, username, password_enc, iv, auth_tag, notes, created_at, updated_at, last_used_at
         FROM password_vault WHERE id = ?`,
      )
      .get(id);
    return row ? mapVaultRow(row) : null;
  }

  public upsertVaultRow(row: StoredVaultRow): void {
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
  }

  public updateVaultRowById(row: StoredVaultRow): void {
    this.sqlite
      .prepare(
        `UPDATE password_vault
         SET origin = ?, title = ?, username = ?, password_enc = ?, iv = ?, auth_tag = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        row.origin,
        row.title,
        row.username,
        row.passwordEnc,
        row.iv,
        row.authTag,
        row.notes,
        row.updatedAt,
        row.id,
      );
  }

  public touchVaultRowUsed(id: string): void {
    this.sqlite.prepare('UPDATE password_vault SET last_used_at = ? WHERE id = ?').run(Date.now(), id);
  }

  public deleteVaultRow(id: string): void {
    this.sqlite.prepare('DELETE FROM password_vault WHERE id = ?').run(id);
  }

  public deleteVaultRowByKey(origin: string, username: string): void {
    this.sqlite.prepare('DELETE FROM password_vault WHERE origin = ? AND username = ?').run(origin, username);
  }

  // ---------------- Notes (SQLite Multi-Note Store) ----------------
  public listNotes(): NoteRecord[] {
    const rows = this.sqlite
      .prepare('SELECT id, title, content, created_at, updated_at FROM notes ORDER BY updated_at DESC')
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      content: String(r.content),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  public createNote(title = '', content = ''): NoteRecord {
    const now = Date.now();
    const note: NoteRecord = {
      id: `note-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      content,
      createdAt: now,
      updatedAt: now,
    };
    this.sqlite
      .prepare('INSERT INTO notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(note.id, note.title, note.content, note.createdAt, note.updatedAt);
    this.clearSyncTombstone('note', note.id);
    return note;
  }

  public updateNote(id: string, patch: { title?: string; content?: string }): NoteRecord | null {
    const row = this.sqlite
      .prepare('SELECT id, title, content, created_at, updated_at FROM notes WHERE id = ?')
      .get(id);
    if (!row) return null;
    const now = Date.now();
    const title = patch.title !== undefined ? patch.title : String(row.title);
    const content = patch.content !== undefined ? patch.content : String(row.content);
    this.sqlite
      .prepare('UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ?')
      .run(title, content, now, id);
    this.clearSyncTombstone('note', id);
    return {
      id: String(row.id),
      title,
      content,
      createdAt: Number(row.created_at),
      updatedAt: now,
    };
  }

  public upsertNoteFromSync(note: NoteRecord): void {
    this.sqlite
      .prepare(
        `INSERT INTO notes (id, title, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = CASE WHEN excluded.updated_at >= notes.updated_at THEN excluded.title ELSE notes.title END,
           content = CASE WHEN excluded.updated_at >= notes.updated_at THEN excluded.content ELSE notes.content END,
           updated_at = MAX(notes.updated_at, excluded.updated_at)`,
      )
      .run(note.id, note.title, note.content, note.createdAt, note.updatedAt);
  }

  public deleteNote(id: string, recordTombstone = true): void {
    if (recordTombstone) {
      this.recordSyncTombstone('note', id);
    }
    this.sqlite.prepare('DELETE FROM notes WHERE id = ?').run(id);
  }

  // ---------------- Sync Tombstones ----------------
  public listSyncTombstones(): SyncTombstoneRecord[] {
    const rows = this.sqlite
      .prepare('SELECT entity_type, entity_key, deleted_at FROM sync_tombstones')
      .all();
    return rows.map((r) => ({
      entityType: String(r.entity_type) as SyncTombstoneEntity,
      entityKey: String(r.entity_key),
      deletedAt: Number(r.deleted_at),
    }));
  }

  public recordSyncTombstone(entityType: SyncTombstoneEntity, entityKey: string, deletedAt = Date.now()): void {
    if (!entityKey) return;
    this.sqlite
      .prepare(
        `INSERT INTO sync_tombstones (entity_type, entity_key, deleted_at) VALUES (?, ?, ?)
         ON CONFLICT(entity_type, entity_key) DO UPDATE SET deleted_at = MAX(sync_tombstones.deleted_at, excluded.deleted_at)`,
      )
      .run(entityType, entityKey, deletedAt);
  }

  public clearSyncTombstone(entityType: SyncTombstoneEntity, entityKey: string): void {
    this.sqlite
      .prepare('DELETE FROM sync_tombstones WHERE entity_type = ? AND entity_key = ?')
      .run(entityType, entityKey);
  }

  // ---------------- Shield & Session ----------------
  public listAllShieldOverrides(): Array<{ domain: string; enabled: boolean }> {
    if (this.closed) return [];
    const rows = this.sqlite.prepare('SELECT domain, enabled FROM shield_overrides').all();
    return rows.map((r) => ({ domain: String(r.domain), enabled: Number(r.enabled) === 1 }));
  }

  public listAllScriptBlockedSites(): string[] {
    if (this.closed) return [];
    const rows = this.sqlite.prepare('SELECT domain FROM site_block_scripts WHERE enabled = 1').all();
    return rows.map((r) => String(r.domain));
  }

  public getShieldSiteOverride(domain: string): boolean | null {
    if (this.closed) return null;
    const row = this.sqlite.prepare('SELECT enabled FROM shield_overrides WHERE domain = ?').get(domain);
    return row ? Number(row.enabled) === 1 : null;
  }

  public setShieldSiteOverride(domain: string, enabled: boolean): void {
    this.sqlite
      .prepare(
        'INSERT INTO shield_overrides (domain, enabled) VALUES (?, ?) ON CONFLICT(domain) DO UPDATE SET enabled = excluded.enabled',
      )
      .run(domain, enabled ? 1 : 0);
  }

  public removeShieldSiteOverride(domain: string): void {
    this.sqlite.prepare('DELETE FROM shield_overrides WHERE domain = ?').run(domain);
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
    if (!this.closed) {
      this.closed = true;
      this.sqlite.close();
    }
  }
}

function safeJsonArray(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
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
