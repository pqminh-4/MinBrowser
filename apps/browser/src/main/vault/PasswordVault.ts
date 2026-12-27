import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dialog, safeStorage } from 'electron';
import {
  extractHostname,
  type PendingSaveCredential,
  type VaultEntrySummary,
} from '@minbrowser/shared';
import type { MinDatabase, StoredVaultRow } from '../storage/Database';
import {
  decryptAesGcm,
  encryptAesGcm,
  generateStrongPassword,
  normalizeOrigin,
  parseChromePasswordsCsv,
} from './VaultCrypto';

const META_MASTER_KEY = 'vault_master_key_v1';

export class PasswordVault {
  private readonly db: MinDatabase;
  private readonly onChanged: () => void;
  private masterKey: Buffer | null = null;
  private pendingSave: PendingSaveCredential | null = null;

  constructor(db: MinDatabase, onChanged: () => void) {
    this.db = db;
    this.onChanged = onChanged;
  }

  private getOrCreateMasterKey(): Buffer {
    if (this.masterKey) return this.masterKey;

    const stored = this.db.getMeta(META_MASTER_KEY);
    const useDpapi = safeStorage.isEncryptionAvailable();

    if (stored) {
      const parsed = JSON.parse(stored) as { mode: 'dpapi' | 'raw'; payload: string };
      if (parsed.mode === 'dpapi' && useDpapi) {
        const hex = safeStorage.decryptString(Buffer.from(parsed.payload, 'base64'));
        this.masterKey = Buffer.from(hex, 'hex');
        return this.masterKey;
      }
      if (parsed.mode === 'raw') {
        this.masterKey = Buffer.from(parsed.payload, 'hex');
        return this.masterKey;
      }
    }

    const freshKey = randomBytes(32);
    const hex = freshKey.toString('hex');
    if (useDpapi) {
      const sealed = safeStorage.encryptString(hex).toString('base64');
      this.db.setMeta(META_MASTER_KEY, JSON.stringify({ mode: 'dpapi', payload: sealed }));
    } else {
      this.db.setMeta(META_MASTER_KEY, JSON.stringify({ mode: 'raw', payload: hex }));
    }
    this.masterKey = freshKey;
    return freshKey;
  }

  public sealSecret(plaintext: string): string {
    if (safeStorage.isEncryptionAvailable()) {
      return `dpapi:${safeStorage.encryptString(plaintext).toString('base64')}`;
    }
    const blob = encryptAesGcm(plaintext, this.getOrCreateMasterKey(), 'min:secret');
    return `gcm:${JSON.stringify(blob)}`;
  }

  public unsealSecret(sealed: string | null): string | null {
    if (!sealed) return null;
    try {
      if (sealed.startsWith('dpapi:') && safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(sealed.slice(6), 'base64'));
      }
      if (sealed.startsWith('gcm:')) {
        const blob = JSON.parse(sealed.slice(4)) as { ciphertextB64: string; ivB64: string; authTagB64: string };
        return decryptAesGcm(blob, this.getOrCreateMasterKey(), 'min:secret');
      }
    } catch {
      return null;
    }
    return null;
  }

  public listSummaries(): VaultEntrySummary[] {
    return this.db.listVaultRows().map(toSummary);
  }

  public matchByPageUrl(pageUrl: string): VaultEntrySummary[] {
    const origin = normalizeOrigin(pageUrl);
    if (!origin) return [];
    return this.db.listVaultRows(origin).map(toSummary);
  }

  public saveCredential(input: {
    urlOrOrigin: string;
    title?: string;
    username: string;
    password: string;
    notes?: string;
  }): VaultEntrySummary | null {
    const origin = normalizeOrigin(input.urlOrOrigin);
    if (!origin || !input.password) return null;

    const username = input.username.trim();
    const key = this.getOrCreateMasterKey();
    const aad = `${origin}|${username}`;
    const enc = encryptAesGcm(input.password, key, aad);
    const now = Date.now();

    const row: StoredVaultRow = {
      id: `vault-${now}-${Math.random().toString(36).slice(2, 6)}`,
      origin,
      title: input.title?.trim() || extractHostname(origin),
      username,
      passwordEnc: enc.ciphertextB64,
      iv: enc.ivB64,
      authTag: enc.authTagB64,
      notes: input.notes?.trim() ?? '',
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null,
    };

    this.db.upsertVaultRow(row);
    this.onChanged();
    return toSummary(row);
  }

  public revealPassword(id: string, expectedOrigin?: string): { username: string; password: string } | null {
    const row = this.db.getVaultRowById(id);
    if (!row) return null;

    // Enforce exact origin match when called from web Autofill
    if (expectedOrigin) {
      const normalized = normalizeOrigin(expectedOrigin);
      if (!normalized || normalized !== row.origin) {
        return null;
      }
    }

    const key = this.getOrCreateMasterKey();
    const aad = `${row.origin}|${row.username}`;
    const password = decryptAesGcm(
      { ciphertextB64: row.passwordEnc, ivB64: row.iv, authTagB64: row.authTag },
      key,
      aad,
    );
    this.db.touchVaultRowUsed(row.id);
    return { username: row.username, password };
  }

  public deleteCredential(id: string): VaultEntrySummary[] {
    this.db.deleteVaultRow(id);
    this.onChanged();
    return this.listSummaries();
  }

  public generatePassword(length = 20): string {
    return generateStrongPassword(length);
  }

  public async pickAndImportChromeCsv(): Promise<{ imported: number }> {
    const res = await dialog.showOpenDialog({
      title: 'Chọn tệp mật khẩu xuất từ Chrome / Edge (.csv)',
      filters: [{ name: 'CSV Files', extensions: ['csv'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return { imported: 0 };

    const csvText = readFileSync(res.filePaths[0], 'utf-8');
    const parsed = parseChromePasswordsCsv(csvText);
    let imported = 0;
    for (const item of parsed) {
      if (
        this.saveCredential({
          urlOrOrigin: item.origin,
          title: item.title,
          username: item.username,
          password: item.password,
          notes: item.notes,
        })
      ) {
        imported += 1;
      }
    }
    return { imported };
  }

  // Export decrypted entries ONLY for E2EE Sync re-encryption under Sync Passphrase
  public exportPlainEntriesForE2EESync(): Array<{
    origin: string;
    title: string;
    username: string;
    password: string;
    notes: string;
    updatedAt: number;
  }> {
    const rows = this.db.listVaultRows();
    const out: Array<{
      origin: string;
      title: string;
      username: string;
      password: string;
      notes: string;
      updatedAt: number;
    }> = [];
    for (const row of rows) {
      const revealed = this.revealPassword(row.id);
      if (revealed) {
        out.push({
          origin: row.origin,
          title: row.title,
          username: row.username,
          password: revealed.password,
          notes: row.notes,
          updatedAt: row.updatedAt,
        });
      }
    }
    return out;
  }

  // ---------------- Interactive Save Password Banner State ----------------
  public proposeSaveFromPage(pageUrl: string, title: string, username: string, password: string): void {
    const origin = normalizeOrigin(pageUrl);
    if (!origin || !password || !username.trim()) return;

    // Skip prompt if exact origin+username+password is already saved
    const existing = this.db.listVaultRows(origin).find((r) => r.username === username.trim());
    if (existing) {
      const revealed = this.revealPassword(existing.id);
      if (revealed?.password === password) return;
    }

    this.pendingSave = {
      id: `save-${Date.now()}`,
      origin,
      domain: extractHostname(origin),
      title: title || extractHostname(origin),
      username: username.trim(),
      password,
    };
    this.onChanged();
  }

  public getPendingSavePrompt(): Omit<PendingSaveCredential, 'password'> | null {
    if (!this.pendingSave) return null;
    const { password: _hidden, ...safe } = this.pendingSave;
    return safe;
  }

  public respondSavePrompt(id: string, shouldSave: boolean): void {
    if (!this.pendingSave || this.pendingSave.id !== id) return;
    const pending = this.pendingSave;
    this.pendingSave = null;
    if (shouldSave) {
      this.saveCredential({
        urlOrOrigin: pending.origin,
        title: pending.title,
        username: pending.username,
        password: pending.password,
      });
    } else {
      this.onChanged();
    }
  }
}

function toSummary(row: StoredVaultRow): VaultEntrySummary {
  return {
    id: row.id,
    origin: row.origin,
    title: row.title,
    username: row.username,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    lastUsedAt: row.lastUsedAt,
  };
}
