import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dialog } from 'electron';
import {
  DEFAULT_SETTINGS,
  type BookmarkEntry,
  type BrowserSettings,
  type CustomCosmeticRule,
  type NoteRecord,
  type SpeedDialItem,
  type SyncBackendMode,
  type SyncConfig,
  type SyncRunResult,
  type SyncTombstoneRecord,
} from '@minbrowser/shared';
import type { MinDatabase } from '../storage/Database';
import type { PasswordVault } from '../vault/PasswordVault';
import {
  decryptAesGcm,
  deriveKeyFromPassphrase,
  deriveKeyFromPassphraseAsync,
  encryptAesGcm,
} from '../vault/VaultCrypto';

const SYNC_FILENAME = 'minbrowser-sync.enc.json';
const META_SYNC_CONFIG = 'sync_config_v1';
const META_SYNC_PASSPHRASE = 'sync_passphrase_sealed_v1';
const META_SYNC_WEBDAV_PASS = 'sync_webdav_pass_sealed_v1';
const WEBDAV_TIMEOUT_MS = 20_000;
const TOMBSTONE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export interface SyncVaultItem {
  origin: string;
  title: string;
  username: string;
  password: string;
  notes: string;
  updatedAt: number;
}

export interface SyncPlainPayload {
  version: 1;
  updatedAt: number;
  bookmarks: BookmarkEntry[];
  speedDial: SpeedDialItem[];
  customCosmetics: CustomCosmeticRule[];
  settings?: Partial<BrowserSettings>;
  vaultEntries?: SyncVaultItem[];
  notes?: NoteRecord[];
  /** Optional deletion tombstones (backward-compatible extension on v1 payload). */
  tombstones?: SyncTombstoneRecord[];
}

export interface EncryptedSyncEnvelope {
  format: 'minbrowser-e2ee-v1';
  kdf: 'scrypt-n16384-r8-p1';
  saltB64: string;
  ivB64: string;
  authTagB64: string;
  ciphertextB64: string;
  updatedAt: number;
}

export function encryptSyncPayload(payload: SyncPlainPayload, passphrase: string): EncryptedSyncEnvelope {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('Sync passphrase must be at least 6 characters');
  }
  const salt = randomBytes(16);
  const key = deriveKeyFromPassphrase(passphrase, salt);
  const aad = 'minbrowser-e2ee-v1';
  const enc = encryptAesGcm(JSON.stringify(payload), key, aad);
  return {
    format: 'minbrowser-e2ee-v1',
    kdf: 'scrypt-n16384-r8-p1',
    saltB64: salt.toString('base64'),
    ivB64: enc.ivB64,
    authTagB64: enc.authTagB64,
    ciphertextB64: enc.ciphertextB64,
    updatedAt: payload.updatedAt,
  };
}

export async function encryptSyncPayloadAsync(
  payload: SyncPlainPayload,
  passphrase: string,
): Promise<EncryptedSyncEnvelope> {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('Sync passphrase must be at least 6 characters');
  }
  const salt = randomBytes(16);
  const key = await deriveKeyFromPassphraseAsync(passphrase, salt);
  const enc = encryptAesGcm(JSON.stringify(payload), key, 'minbrowser-e2ee-v1');
  return {
    format: 'minbrowser-e2ee-v1',
    kdf: 'scrypt-n16384-r8-p1',
    saltB64: salt.toString('base64'),
    ivB64: enc.ivB64,
    authTagB64: enc.authTagB64,
    ciphertextB64: enc.ciphertextB64,
    updatedAt: payload.updatedAt,
  };
}

export function decryptSyncEnvelope(envelope: EncryptedSyncEnvelope, passphrase: string): SyncPlainPayload {
  if (envelope.format !== 'minbrowser-e2ee-v1') {
    throw new Error('Unsupported sync envelope format');
  }
  const salt = Buffer.from(envelope.saltB64, 'base64');
  const key = deriveKeyFromPassphrase(passphrase, salt);
  const json = decryptAesGcm(
    {
      ciphertextB64: envelope.ciphertextB64,
      ivB64: envelope.ivB64,
      authTagB64: envelope.authTagB64,
    },
    key,
    'minbrowser-e2ee-v1',
  );
  return JSON.parse(json) as SyncPlainPayload;
}

export async function decryptSyncEnvelopeAsync(
  envelope: EncryptedSyncEnvelope,
  passphrase: string,
): Promise<SyncPlainPayload> {
  if (envelope.format !== 'minbrowser-e2ee-v1') {
    throw new Error('Unsupported sync envelope format');
  }
  const salt = Buffer.from(envelope.saltB64, 'base64');
  const key = await deriveKeyFromPassphraseAsync(passphrase, salt);
  const json = decryptAesGcm(
    {
      ciphertextB64: envelope.ciphertextB64,
      ivB64: envelope.ivB64,
      authTagB64: envelope.authTagB64,
    },
    key,
    'minbrowser-e2ee-v1',
  );
  return JSON.parse(json) as SyncPlainPayload;
}

/**
 * Deterministic conflict-free merge across two devices with Tombstone deletion tracking:
 * - Newer deletions suppress older additions so deleted items never resurrect.
 * - Re-adding an item later with a timestamp newer than `deletedAt` cleanly overrides the tombstone.
 * - Backward-compatible with legacy v1 envelopes that omit `tombstones` or `notes`.
 */
export function mergeSyncPayloads(local: SyncPlainPayload, remote: SyncPlainPayload): SyncPlainPayload {
  const now = Date.now();
  const tombstoneCutoff = now - TOMBSTONE_RETENTION_MS;

  const tombMap = new Map<string, SyncTombstoneRecord>();
  for (const t of [...(remote.tombstones ?? []), ...(local.tombstones ?? [])]) {
    if (t.deletedAt < tombstoneCutoff) continue;
    const key = `${t.entityType}:${t.entityKey}`;
    const existing = tombMap.get(key);
    if (!existing || t.deletedAt > existing.deletedAt) {
      tombMap.set(key, t);
    }
  }

  const getDeletedAt = (type: SyncTombstoneRecord['entityType'], key: string): number =>
    tombMap.get(`${type}:${key}`)?.deletedAt ?? 0;

  // Bookmarks (compare by updatedAt ?? createdAt so renames/folder moves sync reliably)
  const bmMap = new Map<string, BookmarkEntry>();
  for (const b of [...remote.bookmarks, ...local.bookmarks]) {
    const bTs = b.updatedAt ?? b.createdAt;
    if (getDeletedAt('bookmark', b.url) > bTs) continue;
    const existing = bmMap.get(b.url);
    const existingTs = existing ? (existing.updatedAt ?? existing.createdAt) : -1;
    if (!existing || bTs >= existingTs) {
      bmMap.set(b.url, b);
    }
  }

  // Speed Dial (keyed by URL; compare updatedAt against tombstone so re-adding works immediately)
  const sdMap = new Map<string, SpeedDialItem>();
  for (const s of [...remote.speedDial, ...local.speedDial]) {
    const sTs = s.updatedAt ?? 0;
    const delAt = getDeletedAt('speed_dial', s.url);
    if (delAt > 0 && delAt >= sTs) continue;
    const existing = sdMap.get(s.url);
    const existingTs = existing ? (existing.updatedAt ?? 0) : -1;
    if (!existing || sTs >= existingTs) {
      sdMap.set(s.url, s);
    }
  }

  // Custom Cosmetic Rules
  const cosMap = new Map<string, CustomCosmeticRule>();
  for (const c of [...remote.customCosmetics, ...local.customCosmetics]) {
    const k = `${c.domain}|${c.selector}`;
    if (getDeletedAt('custom_cosmetic', k) > c.createdAt) continue;
    if (!cosMap.has(k)) cosMap.set(k, c);
  }

  // Vault Entries
  let mergedVault: SyncVaultItem[] | undefined;
  if (local.vaultEntries || remote.vaultEntries) {
    const vMap = new Map<string, SyncVaultItem>();
    for (const v of [...(remote.vaultEntries ?? []), ...(local.vaultEntries ?? [])]) {
      const k = `${v.origin}|${v.username}`;
      if (getDeletedAt('vault', k) > v.updatedAt) continue;
      const existing = vMap.get(k);
      if (!existing || v.updatedAt >= existing.updatedAt) {
        vMap.set(k, v);
      }
    }
    mergedVault = [...vMap.values()];
  }

  // Notes
  let mergedNotes: NoteRecord[] | undefined;
  if (local.notes || remote.notes) {
    const nMap = new Map<string, NoteRecord>();
    for (const n of [...(remote.notes ?? []), ...(local.notes ?? [])]) {
      if (getDeletedAt('note', n.id) > n.updatedAt) continue;
      const existing = nMap.get(n.id);
      if (!existing || n.updatedAt >= existing.updatedAt) {
        nMap.set(n.id, n);
      }
    }
    mergedNotes = [...nMap.values()];
  }

  return {
    version: 1,
    updatedAt: now,
    bookmarks: [...bmMap.values()],
    speedDial: [...sdMap.values()].map((s, idx) => ({ ...s, sortOrder: idx })),
    customCosmetics: [...cosMap.values()],
    settings: remote.updatedAt > local.updatedAt ? { ...local.settings, ...remote.settings } : local.settings,
    vaultEntries: mergedVault,
    notes: mergedNotes,
    tombstones: [...tombMap.values()],
  };
}

export function isValidWebdavUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol === 'https:') return true;
    // Allow unencrypted HTTP strictly for local loopback testing to prevent plaintext Basic Auth leaks
    if (u.protocol === 'http:') {
      const host = u.hostname.toLowerCase();
      return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    }
    return false;
  } catch {
    return false;
  }
}

interface StoredSyncMeta {
  mode: SyncBackendMode;
  folderPath: string;
  webdavUrl: string;
  webdavUsername: string;
  includeVault: boolean;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  lastSyncedAt: number | null;
  lastSyncSummary: string | null;
}

const DEFAULT_SYNC_META: StoredSyncMeta = {
  mode: 'disabled',
  folderPath: '',
  webdavUrl: '',
  webdavUsername: '',
  includeVault: false,
  autoSyncEnabled: false,
  autoSyncIntervalMinutes: 15,
  lastSyncedAt: null,
  lastSyncSummary: null,
};

export class E2EESyncEngine {
  private readonly db: MinDatabase;
  private readonly vault: PasswordVault;
  private readonly onSynced: (updatedSettings?: BrowserSettings) => void;
  private autoSyncTimer: NodeJS.Timeout | null = null;
  private isSyncing = false;

  constructor(
    db: MinDatabase,
    vault: PasswordVault,
    onSynced: (updatedSettings?: BrowserSettings) => void,
  ) {
    this.db = db;
    this.vault = vault;
    this.onSynced = onSynced;
    this.scheduleAutoSync();
  }

  private readMeta(): StoredSyncMeta {
    const raw = this.db.getMeta(META_SYNC_CONFIG);
    if (!raw) return { ...DEFAULT_SYNC_META };
    try {
      return { ...DEFAULT_SYNC_META, ...(JSON.parse(raw) as Partial<StoredSyncMeta>) };
    } catch {
      return { ...DEFAULT_SYNC_META };
    }
  }

  private writeMeta(meta: StoredSyncMeta): void {
    this.db.setMeta(META_SYNC_CONFIG, JSON.stringify(meta));
  }

  private scheduleAutoSync(): void {
    if (this.autoSyncTimer) {
      clearInterval(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
    const meta = this.readMeta();
    if (meta.mode !== 'disabled' && meta.autoSyncEnabled) {
      const intervalMs = Math.max(5, meta.autoSyncIntervalMinutes || 15) * 60 * 1000;
      this.autoSyncTimer = setInterval(() => {
        void this.syncNow();
      }, intervalMs);
    }
  }

  public getConfig(): SyncConfig {
    const meta = this.readMeta();
    return {
      ...meta,
      hasWebdavPassword: Boolean(this.db.getMeta(META_SYNC_WEBDAV_PASS)),
      hasPassphrase: Boolean(this.db.getMeta(META_SYNC_PASSPHRASE)),
    };
  }

  public updateConfig(patch: {
    mode?: SyncBackendMode;
    folderPath?: string;
    webdavUrl?: string;
    webdavUsername?: string;
    webdavPassword?: string;
    clearWebdavPassword?: boolean;
    passphrase?: string;
    includeVault?: boolean;
    autoSyncEnabled?: boolean;
    autoSyncIntervalMinutes?: number;
  }): SyncConfig {
    const cur = this.readMeta();
    const next: StoredSyncMeta = {
      ...cur,
      mode: patch.mode ?? cur.mode,
      folderPath: patch.folderPath !== undefined ? patch.folderPath.trim() : cur.folderPath,
      webdavUrl: patch.webdavUrl !== undefined ? patch.webdavUrl.trim() : cur.webdavUrl,
      webdavUsername: patch.webdavUsername !== undefined ? patch.webdavUsername.trim() : cur.webdavUsername,
      includeVault: patch.includeVault ?? cur.includeVault,
      autoSyncEnabled: patch.autoSyncEnabled ?? cur.autoSyncEnabled,
      autoSyncIntervalMinutes: patch.autoSyncIntervalMinutes ?? cur.autoSyncIntervalMinutes,
    };
    this.writeMeta(next);

    if (typeof patch.passphrase === 'string' && patch.passphrase.length >= 6) {
      this.db.setMeta(META_SYNC_PASSPHRASE, this.vault.sealSecret(patch.passphrase));
    }
    if (patch.clearWebdavPassword) {
      this.db.deleteMeta(META_SYNC_WEBDAV_PASS);
    } else if (typeof patch.webdavPassword === 'string' && patch.webdavPassword.length > 0) {
      this.db.setMeta(META_SYNC_WEBDAV_PASS, this.vault.sealSecret(patch.webdavPassword));
    }
    this.scheduleAutoSync();
    return this.getConfig();
  }

  public async pickLocalSyncFolder(): Promise<string | null> {
    const res = await dialog.showOpenDialog({
      title: 'Choose E2EE Sync Folder (OneDrive / Google Drive / Syncthing)',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    this.updateConfig({ folderPath: res.filePaths[0], mode: 'local-folder' });
    return res.filePaths[0];
  }

  public async testWebdavConnection(override?: {
    webdavUrl?: string;
    webdavUsername?: string;
    webdavPassword?: string;
  }): Promise<{ ok: boolean; status?: number; error?: string }> {
    const meta = this.readMeta();
    const url = (override?.webdavUrl ?? meta.webdavUrl).trim();
    if (!url) return { ok: false, error: 'Missing WebDAV URL' };
    if (!isValidWebdavUrl(url)) return { ok: false, error: 'WebDAV URL must start with http:// or https://' };

    const username = override?.webdavUsername !== undefined ? override.webdavUsername : meta.webdavUsername;
    const password =
      override?.webdavPassword ||
      this.vault.unsealSecret(this.db.getMeta(META_SYNC_WEBDAV_PASS)) ||
      '';
    const headers: Record<string, string> = username
      ? { Authorization: `Basic ${Buffer.from(`${username}:${password}`, 'utf-8').toString('base64')}` }
      : {};

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WEBDAV_TIMEOUT_MS);
    try {
      const res = await fetch(url, { method: 'HEAD', headers, signal: controller.signal });
      // 200/204 = existing file, 404 = reachable endpoint without sync file yet
      if (res.ok || res.status === 404) {
        return { ok: true, status: res.status };
      }
      return { ok: false, status: res.status, error: `HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      clearTimeout(timer);
    }
  }

  public async syncNow(): Promise<SyncRunResult> {
    const now = Date.now();
    if (this.isSyncing) {
      return {
        ok: false,
        bookmarksMerged: 0,
        speedDialMerged: 0,
        customRulesMerged: 0,
        vaultMerged: 0,
        notesMerged: 0,
        syncedAt: now,
        error: 'Sync already in progress',
        errorCode: 'unknown',
      };
    }

    const meta = this.readMeta();
    if (meta.mode === 'disabled') {
      return {
        ok: false,
        bookmarksMerged: 0,
        speedDialMerged: 0,
        customRulesMerged: 0,
        vaultMerged: 0,
        notesMerged: 0,
        syncedAt: now,
        error: 'Sync mode disabled',
        errorCode: 'disabled',
      };
    }

    const passphrase = this.vault.unsealSecret(this.db.getMeta(META_SYNC_PASSPHRASE));
    if (!passphrase || passphrase.length < 6) {
      return {
        ok: false,
        bookmarksMerged: 0,
        speedDialMerged: 0,
        customRulesMerged: 0,
        vaultMerged: 0,
        notesMerged: 0,
        syncedAt: now,
        error: 'Passphrase must be at least 6 characters',
        errorCode: 'passphrase_short',
      };
    }

    if (meta.mode === 'local-folder' && !meta.folderPath) {
      return {
        ok: false,
        bookmarksMerged: 0,
        speedDialMerged: 0,
        customRulesMerged: 0,
        vaultMerged: 0,
        notesMerged: 0,
        syncedAt: now,
        error: 'Missing local sync folder',
        errorCode: 'folder_missing',
      };
    }

    if (meta.mode === 'webdav') {
      if (!meta.webdavUrl) {
        return {
          ok: false,
          bookmarksMerged: 0,
          speedDialMerged: 0,
          customRulesMerged: 0,
          vaultMerged: 0,
          notesMerged: 0,
          syncedAt: now,
          error: 'Missing WebDAV URL',
          errorCode: 'webdav_url_missing',
        };
      }
      if (!isValidWebdavUrl(meta.webdavUrl)) {
        return {
          ok: false,
          bookmarksMerged: 0,
          speedDialMerged: 0,
          customRulesMerged: 0,
          vaultMerged: 0,
          notesMerged: 0,
          syncedAt: now,
          error: 'Invalid WebDAV URL scheme',
          errorCode: 'webdav_url_invalid',
        };
      }
    }

    this.isSyncing = true;
    try {
      const localPayload: SyncPlainPayload = {
        version: 1,
        updatedAt: now,
        bookmarks: this.db.getBookmarks(),
        speedDial: this.db.getSpeedDial(),
        customCosmetics: this.db.listCustomCosmeticRules(),
        settings: this.db.getSettings(),
        vaultEntries: meta.includeVault ? this.vault.exportPlainEntriesForE2EESync() : undefined,
        notes: this.db.listNotes(),
        tombstones: this.db.listSyncTombstones(),
      };

      const remoteEnvelope = await this.readRemoteEnvelope(meta);
      let merged = localPayload;
      let appliedSettings: BrowserSettings | undefined;
      if (remoteEnvelope) {
        let remotePayload: SyncPlainPayload;
        try {
          remotePayload = await decryptSyncEnvelopeAsync(remoteEnvelope, passphrase);
        } catch {
          return {
            ok: false,
            bookmarksMerged: 0,
            speedDialMerged: 0,
            customRulesMerged: 0,
            vaultMerged: 0,
            notesMerged: 0,
            syncedAt: now,
            error: 'Failed to decrypt remote sync file',
            errorCode: 'decrypt_failed',
          };
        }
        merged = mergeSyncPayloads(localPayload, remotePayload);
        appliedSettings = this.applyMergedLocally(merged, meta.includeVault);
      }

      const nextEnvelope = await encryptSyncPayloadAsync(merged, passphrase);
      await this.writeRemoteEnvelope(meta, nextEnvelope);

      const summary = `${merged.bookmarks.length} bookmarks · ${merged.speedDial.length} speed dial · ${merged.customCosmetics.length} rules${merged.notes ? ` · ${merged.notes.length} notes` : ''}${merged.vaultEntries ? ` · ${merged.vaultEntries.length} vault` : ''}`;
      this.writeMeta({
        ...meta,
        lastSyncedAt: now,
        lastSyncSummary: summary,
      });
      this.onSynced(appliedSettings);

      return {
        ok: true,
        bookmarksMerged: merged.bookmarks.length,
        speedDialMerged: merged.speedDial.length,
        customRulesMerged: merged.customCosmetics.length,
        vaultMerged: merged.vaultEntries?.length ?? 0,
        notesMerged: merged.notes?.length ?? 0,
        syncedAt: now,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      return {
        ok: false,
        bookmarksMerged: 0,
        speedDialMerged: 0,
        customRulesMerged: 0,
        vaultMerged: 0,
        notesMerged: 0,
        syncedAt: now,
        error: msg,
        errorCode: isTimeout ? 'webdav_timeout' : msg.includes('WebDAV') ? 'webdav_http_error' : 'unknown',
      };
    } finally {
      this.isSyncing = false;
    }
  }

  private applyMergedLocally(merged: SyncPlainPayload, includeVault: boolean): BrowserSettings | undefined {
    // 1. Persist tombstones & delete locally tombstoned entities
    for (const t of merged.tombstones ?? []) {
      this.db.recordSyncTombstone(t.entityType, t.entityKey, t.deletedAt);
    }

    const activeBmUrls = new Set(merged.bookmarks.map((b) => b.url));
    for (const existing of this.db.getBookmarks()) {
      if (!activeBmUrls.has(existing.url)) {
        this.db.deleteBookmarkByUrl(existing.url);
      }
    }
    for (const b of merged.bookmarks) {
      this.db.createBookmark({
        title: b.title,
        url: b.url,
        folder: b.folder,
        favicon: b.favicon,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt ?? b.createdAt,
      });
    }

    const activeSdUrls = new Set(merged.speedDial.map((s) => s.url));
    for (const existing of this.db.getSpeedDial()) {
      if (!activeSdUrls.has(existing.url)) {
        this.db.removeSpeedDialByUrl(existing.url);
      }
    }
    for (const sd of merged.speedDial) {
      this.db.addSpeedDial(sd);
    }

    const activeCosKeys = new Set(merged.customCosmetics.map((c) => `${c.domain}|${c.selector}`));
    for (const existing of this.db.listCustomCosmeticRules()) {
      const k = `${existing.domain}|${existing.selector}`;
      if (!activeCosKeys.has(k)) {
        this.db.deleteCustomCosmeticRuleByKey(existing.domain, existing.selector);
      }
    }
    const existingCosKeys = new Set(
      this.db.listCustomCosmeticRules().map((r) => `${r.domain}|${r.selector}`),
    );
    for (const c of merged.customCosmetics) {
      if (!existingCosKeys.has(`${c.domain}|${c.selector}`)) {
        this.db.addCustomCosmeticRule(c.domain, c.selector, c.createdAt);
      }
    }

    if (merged.notes) {
      const activeNoteIds = new Set(merged.notes.map((n) => n.id));
      for (const existing of this.db.listNotes()) {
        if (!activeNoteIds.has(existing.id)) {
          this.db.deleteNote(existing.id, false);
        }
      }
      for (const n of merged.notes) {
        this.db.upsertNoteFromSync(n);
      }
    }

    if (includeVault && merged.vaultEntries) {
      const activeVaultKeys = new Set(merged.vaultEntries.map((v) => `${v.origin}|${v.username}`));
      for (const existing of this.db.listVaultRows()) {
        const k = `${existing.origin}|${existing.username}`;
        if (!activeVaultKeys.has(k)) {
          this.db.deleteVaultRowByKey(existing.origin, existing.username);
        }
      }
      for (const v of merged.vaultEntries) {
        this.vault.saveCredential(
          {
            urlOrOrigin: v.origin,
            title: v.title,
            username: v.username,
            password: v.password,
            notes: v.notes,
            updatedAt: v.updatedAt,
          },
          { silent: true },
        );
      }
    }

    // 2. Apply synced settings to DB (preserving local-only downloadPath)
    if (merged.settings) {
      const current = this.db.getSettings();
      const nextSettings: BrowserSettings = {
        ...DEFAULT_SETTINGS,
        ...current,
        ...merged.settings,
        downloadPath: current.downloadPath,
      };
      this.db.saveSettings(nextSettings);
      return nextSettings;
    }

    return undefined;
  }

  private async readRemoteEnvelope(meta: StoredSyncMeta): Promise<EncryptedSyncEnvelope | null> {
    if (meta.mode === 'local-folder') {
      const filePath = join(meta.folderPath, SYNC_FILENAME);
      if (!existsSync(filePath)) return null;
      return JSON.parse(readFileSync(filePath, 'utf-8')) as EncryptedSyncEnvelope;
    }

    if (meta.mode === 'webdav') {
      const headers = this.buildWebdavHeaders(meta);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), WEBDAV_TIMEOUT_MS);
      try {
        const res = await fetch(meta.webdavUrl, { method: 'GET', headers, signal: controller.signal });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`WebDAV GET HTTP ${res.status}`);
        return (await res.json()) as EncryptedSyncEnvelope;
      } finally {
        clearTimeout(timer);
      }
    }

    return null;
  }

  private async writeRemoteEnvelope(meta: StoredSyncMeta, envelope: EncryptedSyncEnvelope): Promise<void> {
    const serialized = JSON.stringify(envelope, null, 2);
    if (meta.mode === 'local-folder') {
      mkdirSync(meta.folderPath, { recursive: true });
      const target = join(meta.folderPath, SYNC_FILENAME);
      const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
      writeFileSync(tmp, serialized, 'utf-8');
      try {
        // Retry briefly if OneDrive / Google Drive momentarily locks the target file on Windows
        let lastErr: unknown = null;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            renameSync(tmp, target);
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
            await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
          }
        }
        if (lastErr) throw lastErr;
      } finally {
        if (existsSync(tmp)) {
          try {
            rmSync(tmp, { force: true });
          } catch {
            // Ignore cleanup failure
          }
        }
      }
      return;
    }

    if (meta.mode === 'webdav') {
      const headers = {
        ...this.buildWebdavHeaders(meta),
        'Content-Type': 'application/json',
      };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), WEBDAV_TIMEOUT_MS);
      try {
        const res = await fetch(meta.webdavUrl, {
          method: 'PUT',
          headers,
          body: serialized,
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`WebDAV PUT HTTP ${res.status}`);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  private buildWebdavHeaders(meta: StoredSyncMeta): Record<string, string> {
    const pass = this.vault.unsealSecret(this.db.getMeta(META_SYNC_WEBDAV_PASS)) ?? '';
    if (!meta.webdavUsername) return {};
    const token = Buffer.from(`${meta.webdavUsername}:${pass}`, 'utf-8').toString('base64');
    return { Authorization: `Basic ${token}` };
  }

  public dispose(): void {
    if (this.autoSyncTimer) {
      clearInterval(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
  }
}
