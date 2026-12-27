import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dialog } from 'electron';
import type {
  BookmarkEntry,
  BrowserSettings,
  CustomCosmeticRule,
  SpeedDialItem,
  SyncBackendMode,
  SyncConfig,
  SyncRunResult,
} from '@minbrowser/shared';
import type { MinDatabase } from '../storage/Database';
import type { PasswordVault } from '../vault/PasswordVault';
import { decryptAesGcm, deriveKeyFromPassphrase, encryptAesGcm } from '../vault/VaultCrypto';

const SYNC_FILENAME = 'minbrowser-sync.enc.json';
const META_SYNC_CONFIG = 'sync_config_v1';
const META_SYNC_PASSPHRASE = 'sync_passphrase_sealed_v1';
const META_SYNC_WEBDAV_PASS = 'sync_webdav_pass_sealed_v1';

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

/**
 * Deterministic conflict-free union merge across two devices:
 * keeps newest title/folder/password per unique key so neither device loses additions.
 */
export function mergeSyncPayloads(local: SyncPlainPayload, remote: SyncPlainPayload): SyncPlainPayload {
  const bmMap = new Map<string, BookmarkEntry>();
  for (const b of [...remote.bookmarks, ...local.bookmarks]) {
    const existing = bmMap.get(b.url);
    if (!existing || b.createdAt >= existing.createdAt) {
      bmMap.set(b.url, b);
    }
  }

  const sdMap = new Map<string, SpeedDialItem>();
  for (const s of [...remote.speedDial, ...local.speedDial]) {
    if (!sdMap.has(s.url)) sdMap.set(s.url, s);
  }

  const cosMap = new Map<string, CustomCosmeticRule>();
  for (const c of [...remote.customCosmetics, ...local.customCosmetics]) {
    const key = `${c.domain}|${c.selector}`;
    if (!cosMap.has(key)) cosMap.set(key, c);
  }

  let mergedVault: SyncVaultItem[] | undefined;
  if (local.vaultEntries || remote.vaultEntries) {
    const vMap = new Map<string, SyncVaultItem>();
    for (const v of [...(remote.vaultEntries ?? []), ...(local.vaultEntries ?? [])]) {
      const key = `${v.origin}|${v.username}`;
      const existing = vMap.get(key);
      if (!existing || v.updatedAt >= existing.updatedAt) {
        vMap.set(key, v);
      }
    }
    mergedVault = [...vMap.values()];
  }

  return {
    version: 1,
    updatedAt: Date.now(),
    bookmarks: [...bmMap.values()],
    speedDial: [...sdMap.values()].map((s, idx) => ({ ...s, sortOrder: idx })),
    customCosmetics: [...cosMap.values()],
    settings: remote.updatedAt > local.updatedAt ? { ...local.settings, ...remote.settings } : local.settings,
    vaultEntries: mergedVault,
  };
}

interface StoredSyncMeta {
  mode: SyncBackendMode;
  folderPath: string;
  webdavUrl: string;
  webdavUsername: string;
  includeVault: boolean;
  lastSyncedAt: number | null;
  lastSyncSummary: string | null;
}

const DEFAULT_SYNC_META: StoredSyncMeta = {
  mode: 'disabled',
  folderPath: '',
  webdavUrl: '',
  webdavUsername: '',
  includeVault: false,
  lastSyncedAt: null,
  lastSyncSummary: null,
};

export class E2EESyncEngine {
  private readonly db: MinDatabase;
  private readonly vault: PasswordVault;
  private readonly onSynced: () => void;

  constructor(db: MinDatabase, vault: PasswordVault, onSynced: () => void) {
    this.db = db;
    this.vault = vault;
    this.onSynced = onSynced;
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
    passphrase?: string;
    includeVault?: boolean;
  }): SyncConfig {
    const cur = this.readMeta();
    const next: StoredSyncMeta = {
      ...cur,
      mode: patch.mode ?? cur.mode,
      folderPath: patch.folderPath ?? cur.folderPath,
      webdavUrl: patch.webdavUrl ?? cur.webdavUrl,
      webdavUsername: patch.webdavUsername ?? cur.webdavUsername,
      includeVault: patch.includeVault ?? cur.includeVault,
    };
    this.writeMeta(next);

    if (typeof patch.passphrase === 'string' && patch.passphrase.length > 0) {
      this.db.setMeta(META_SYNC_PASSPHRASE, this.vault.sealSecret(patch.passphrase));
    }
    if (typeof patch.webdavPassword === 'string' && patch.webdavPassword.length > 0) {
      this.db.setMeta(META_SYNC_WEBDAV_PASS, this.vault.sealSecret(patch.webdavPassword));
    }
    return this.getConfig();
  }

  public async pickLocalSyncFolder(): Promise<string | null> {
    const res = await dialog.showOpenDialog({
      title: 'Chọn thư mục đồng bộ E2EE (OneDrive / Google Drive / Syncthing)',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    this.updateConfig({ folderPath: res.filePaths[0], mode: 'local-folder' });
    return res.filePaths[0];
  }

  public async syncNow(): Promise<SyncRunResult> {
    const meta = this.readMeta();
    const now = Date.now();
    if (meta.mode === 'disabled') {
      return {
        ok: false,
        bookmarksMerged: 0,
        speedDialMerged: 0,
        customRulesMerged: 0,
        vaultMerged: 0,
        syncedAt: now,
        error: 'Chưa bật chế độ đồng bộ',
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
        syncedAt: now,
        error: 'Vui lòng nhập Sync Passphrase (tối thiểu 6 ký tự)',
      };
    }

    try {
      const localPayload: SyncPlainPayload = {
        version: 1,
        updatedAt: now,
        bookmarks: this.db.getBookmarks(),
        speedDial: this.db.getSpeedDial(),
        customCosmetics: this.db.listCustomCosmeticRules(),
        settings: this.db.getSettings(),
        vaultEntries: meta.includeVault ? this.vault.exportPlainEntriesForE2EESync() : undefined,
      };

      const remoteEnvelope = await this.readRemoteEnvelope(meta);
      let merged = localPayload;
      if (remoteEnvelope) {
        const remotePayload = decryptSyncEnvelope(remoteEnvelope, passphrase);
        merged = mergeSyncPayloads(localPayload, remotePayload);
        this.applyMergedLocally(merged, meta.includeVault);
      }

      const nextEnvelope = encryptSyncPayload(merged, passphrase);
      await this.writeRemoteEnvelope(meta, nextEnvelope);

      const summary = `${merged.bookmarks.length} bookmarks · ${merged.speedDial.length} speed dial · ${merged.customCosmetics.length} shield rules${merged.vaultEntries ? ` · ${merged.vaultEntries.length} vault` : ''}`;
      this.writeMeta({
        ...meta,
        lastSyncedAt: now,
        lastSyncSummary: summary,
      });
      this.onSynced();

      return {
        ok: true,
        bookmarksMerged: merged.bookmarks.length,
        speedDialMerged: merged.speedDial.length,
        customRulesMerged: merged.customCosmetics.length,
        vaultMerged: merged.vaultEntries?.length ?? 0,
        syncedAt: now,
      };
    } catch (err) {
      return {
        ok: false,
        bookmarksMerged: 0,
        speedDialMerged: 0,
        customRulesMerged: 0,
        vaultMerged: 0,
        syncedAt: now,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private applyMergedLocally(merged: SyncPlainPayload, includeVault: boolean): void {
    this.db.bulkImportBookmarks(
      merged.bookmarks.map((b) => ({ title: b.title, url: b.url, folder: b.folder })),
    );
    for (const sd of merged.speedDial) {
      this.db.addSpeedDial(sd);
    }
    const existingRules = new Set(
      this.db.listCustomCosmeticRules().map((r) => `${r.domain}|${r.selector}`),
    );
    for (const c of merged.customCosmetics) {
      if (!existingRules.has(`${c.domain}|${c.selector}`)) {
        this.db.addCustomCosmeticRule(c.domain, c.selector);
      }
    }
    if (includeVault && merged.vaultEntries) {
      for (const v of merged.vaultEntries) {
        this.vault.saveCredential({
          urlOrOrigin: v.origin,
          title: v.title,
          username: v.username,
          password: v.password,
          notes: v.notes,
        });
      }
    }
  }

  private async readRemoteEnvelope(meta: StoredSyncMeta): Promise<EncryptedSyncEnvelope | null> {
    if (meta.mode === 'local-folder') {
      if (!meta.folderPath) throw new Error('Chưa chọn thư mục đồng bộ');
      const filePath = join(meta.folderPath, SYNC_FILENAME);
      if (!existsSync(filePath)) return null;
      return JSON.parse(readFileSync(filePath, 'utf-8')) as EncryptedSyncEnvelope;
    }

    if (meta.mode === 'webdav') {
      if (!meta.webdavUrl) throw new Error('Chưa nhập địa chỉ WebDAV');
      const headers = this.buildWebdavHeaders(meta);
      const res = await fetch(meta.webdavUrl, { method: 'GET', headers });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`WebDAV GET thất bại: HTTP ${res.status}`);
      return (await res.json()) as EncryptedSyncEnvelope;
    }

    return null;
  }

  private async writeRemoteEnvelope(meta: StoredSyncMeta, envelope: EncryptedSyncEnvelope): Promise<void> {
    const serialized = JSON.stringify(envelope, null, 2);
    if (meta.mode === 'local-folder') {
      mkdirSync(meta.folderPath, { recursive: true });
      writeFileSync(join(meta.folderPath, SYNC_FILENAME), serialized, 'utf-8');
      return;
    }

    if (meta.mode === 'webdav') {
      const headers = {
        ...this.buildWebdavHeaders(meta),
        'Content-Type': 'application/json',
      };
      const res = await fetch(meta.webdavUrl, { method: 'PUT', headers, body: serialized });
      if (!res.ok) throw new Error(`WebDAV PUT thất bại: HTTP ${res.status}`);
    }
  }

  private buildWebdavHeaders(meta: StoredSyncMeta): Record<string, string> {
    const pass = this.vault.unsealSecret(this.db.getMeta(META_SYNC_WEBDAV_PASS)) ?? '';
    if (!meta.webdavUsername) return {};
    const token = Buffer.from(`${meta.webdavUsername}:${pass}`, 'utf-8').toString('base64');
    return { Authorization: `Basic ${token}` };
  }
}
