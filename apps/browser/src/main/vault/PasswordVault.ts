import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, clipboard, dialog, safeStorage } from 'electron';
import {
  extractHostname,
  type PendingSaveCredential,
  type VaultEntrySummary,
  type VaultStatus,
} from '@minbrowser/shared';
import type { MinDatabase, StoredVaultRow } from '../storage/Database';
import {
  decryptAesGcm,
  encryptAesGcm,
  generateStrongPassword,
  normalizeOrigin,
  parseChromePasswordsCsv,
  type PasswordGeneratorOptions,
} from './VaultCrypto';

const META_MASTER_KEY = 'vault_master_key_v1';

export class VaultLockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultLockedError';
  }
}

const OS_AUTH_GRACE_MS = 60_000;

export class PasswordVault {
  private readonly db: MinDatabase;
  private readonly onChanged: () => void;
  private masterKey: Buffer | null = null;
  private pendingSaves = new Map<string, PendingSaveCredential>();
  private clipboardClearTimer: NodeJS.Timeout | null = null;
  private lastCopiedSecret: string | null = null;
  private lastOsVerifiedAt = 0;

  constructor(db: MinDatabase, onChanged: () => void) {
    this.db = db;
    this.onChanged = onChanged;
  }

  public getStatus(): VaultStatus {
    const dpapiAvailable = safeStorage.isEncryptionAvailable();
    const stored = this.db.getMeta(META_MASTER_KEY);
    if (!dpapiAvailable) {
      return {
        locked: true,
        dpapiAvailable: false,
        error: 'Windows DPAPI unavailable — vault locked to protect credentials.',
      };
    }
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as { mode: 'dpapi' | 'raw'; payload: string };
        if (parsed.mode !== 'dpapi' && parsed.mode !== 'raw') {
          return {
            locked: true,
            dpapiAvailable,
            error: 'Unsupported vault master key mode.',
          };
        }
      } catch {
        return {
          locked: true,
          dpapiAvailable,
          error: 'Corrupt vault master key metadata.',
        };
      }
    }
    return { locked: false, dpapiAvailable };
  }

  private getOrCreateMasterKey(): Buffer {
    if (this.masterKey) return this.masterKey;

    const stored = this.db.getMeta(META_MASTER_KEY);
    const useDpapi = safeStorage.isEncryptionAvailable();

    if (stored) {
      let parsed: { mode: 'dpapi' | 'raw'; payload: string };
      try {
        parsed = JSON.parse(stored) as { mode: 'dpapi' | 'raw'; payload: string };
      } catch {
        throw new VaultLockedError('Corrupt vault master key metadata — refusing to overwrite.');
      }

      if (parsed.mode === 'dpapi') {
        if (!useDpapi) {
          throw new VaultLockedError(
            'DPAPI encryption is temporarily unavailable; refusing to overwrite existing vault master key.',
          );
        }
        const hex = safeStorage.decryptString(Buffer.from(parsed.payload, 'base64'));
        this.masterKey = Buffer.from(hex, 'hex');
        return this.masterKey;
      }

      if (parsed.mode === 'raw') {
        if (!useDpapi) {
          throw new VaultLockedError('Windows DPAPI unavailable; refusing to operate vault in plaintext mode.');
        }
        // Automatically migrate any legacy raw master key into DPAPI sealed storage
        const keyBuf = Buffer.from(parsed.payload, 'hex');
        const sealed = safeStorage.encryptString(keyBuf.toString('hex')).toString('base64');
        this.db.setMeta(META_MASTER_KEY, JSON.stringify({ mode: 'dpapi', payload: sealed }));
        this.masterKey = keyBuf;
        return this.masterKey;
      }

      throw new VaultLockedError(`Unsupported vault key mode: ${String((parsed as { mode?: unknown }).mode)}`);
    }

    if (!useDpapi) {
      throw new VaultLockedError(
        'Windows DPAPI encryption is unavailable; refusing to create an unencrypted vault master key.',
      );
    }

    const freshKey = randomBytes(32);
    const hex = freshKey.toString('hex');
    const sealed = safeStorage.encryptString(hex).toString('base64');
    this.db.setMeta(META_MASTER_KEY, JSON.stringify({ mode: 'dpapi', payload: sealed }));
    this.masterKey = freshKey;
    return freshKey;
  }

  /**
   * Requests native Windows Hello / PIN verification via WinRT UserConsentVerifier.
   * Gracefully falls back to allowed if Windows Hello / PIN is not configured on the machine,
   * and caches verification for 60 seconds to prevent repetitive prompts.
   */
  public async verifyOsUserPresence(reason: string): Promise<boolean> {
    if (!this.db.getSettings().vaultRequireOsAuth) return true;
    if (Date.now() - this.lastOsVerifiedAt < OS_AUTH_GRACE_MS) return true;
    if (process.platform !== 'win32') return true;

    const safeReason = reason.replace(/['"`$\r\n]/g, ' ').slice(0, 140) || 'MinBrowser Password Vault';
    const psScript = [
      'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
      '$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq "IAsyncOperation`1" })[0]',
      'Function Await($WinRtTask, $ResultType) { $asTask = $asTaskGeneric.MakeGenericMethod($ResultType); $netTask = $asTask.Invoke($null, @($WinRtTask)); $netTask.Wait(-1) | Out-Null; $netTask.Result }',
      '[Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime] | Out-Null',
      '$avail = Await ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])',
      'if ($avail -ne "Available") { Write-Output "UNAVAILABLE"; exit 0 }',
      `$res = Await ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync('${safeReason}')) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])`,
      'Write-Output $res.ToString()',
    ].join('; ');

    return new Promise<boolean>((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-STA', '-Command', psScript],
        { timeout: 60_000, windowsHide: true },
        (err, stdout) => {
          if (err) {
            // If WinRT verification is unavailable in this environment, do not permanently lock user out
            resolve(true);
            return;
          }
          const out = (stdout || '').trim();
          if (out === 'Verified' || out === 'UNAVAILABLE') {
            this.lastOsVerifiedAt = Date.now();
            resolve(true);
          } else {
            resolve(false);
          }
        },
      );
    });
  }

  /**
   * Copies a vault password directly in the Electron Main Process and reliably auto-clears
   * the clipboard after `clearAfterMs` (default 30s), even when the user switches tabs or closes min://passwords.
   */
  public copyPasswordWithAutoClear(id: string, clearAfterMs = 30_000): boolean {
    const revealed = this.revealPassword(id, undefined, true);
    if (!revealed?.password) return false;
    const secret = revealed.password;
    void Promise.resolve(clipboard.writeText(secret)).catch(() => {});
    this.lastCopiedSecret = secret;
    if (this.clipboardClearTimer) {
      clearTimeout(this.clipboardClearTimer);
      this.clipboardClearTimer = null;
    }
    this.clipboardClearTimer = setTimeout(() => {
      this.clipboardClearTimer = null;
      void Promise.resolve(clipboard.readText())
        .then((current) => {
          if (current === secret) {
            clipboard.clear();
          }
        })
        .catch(() => {
          // Ignore clipboard access error on teardown
        });
      if (this.lastCopiedSecret === secret) {
        this.lastCopiedSecret = null;
      }
    }, clearAfterMs);
    return true;
  }

  public dispose(): void {
    if (this.clipboardClearTimer) {
      clearTimeout(this.clipboardClearTimer);
      this.clipboardClearTimer = null;
    }
    if (this.lastCopiedSecret) {
      const secret = this.lastCopiedSecret;
      this.lastCopiedSecret = null;
      void Promise.resolve(clipboard.readText())
        .then((current) => {
          if (current === secret) {
            clipboard.clear();
          }
        })
        .catch(() => {
          // Ignore
        });
    }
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
      if (sealed.startsWith('dpapi:')) {
        if (!safeStorage.isEncryptionAvailable()) return null;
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

  public saveCredential(
    input: {
      urlOrOrigin: string;
      title?: string;
      username: string;
      password: string;
      notes?: string;
      updatedAt?: number;
    },
    options?: { silent?: boolean },
  ): VaultEntrySummary | null {
    const origin = normalizeOrigin(input.urlOrOrigin);
    if (!origin || !input.password) return null;

    const username = input.username.trim();
    const key = this.getOrCreateMasterKey();
    const aad = `${origin}|${username}`;
    const enc = encryptAesGcm(input.password, key, aad);
    const now = input.updatedAt ?? Date.now();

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
    this.db.clearSyncTombstone('vault', `${origin}|${username}`);
    if (!options?.silent) this.onChanged();
    return toSummary(row);
  }

  public updateCredential(
    id: string,
    patch: { urlOrOrigin?: string; title?: string; username?: string; password?: string; notes?: string },
  ): VaultEntrySummary | null {
    const existing = this.db.getVaultRowById(id);
    if (!existing) return null;

    const nextOrigin = patch.urlOrOrigin ? normalizeOrigin(patch.urlOrOrigin) : existing.origin;
    if (!nextOrigin) return null;

    const nextUsername = patch.username !== undefined ? patch.username.trim() : existing.username;
    const nextTitle = patch.title !== undefined ? (patch.title.trim() || extractHostname(nextOrigin)) : existing.title;
    const nextNotes = patch.notes !== undefined ? patch.notes.trim() : existing.notes;

    let nextPassword = patch.password;
    if (!nextPassword) {
      const revealed = this.revealPassword(id, undefined, false);
      if (!revealed) return null;
      nextPassword = revealed.password;
    }

    const key = this.getOrCreateMasterKey();
    const aad = `${nextOrigin}|${nextUsername}`;
    const enc = encryptAesGcm(nextPassword, key, aad);
    const now = Date.now();

    const updated: StoredVaultRow = {
      ...existing,
      origin: nextOrigin,
      title: nextTitle,
      username: nextUsername,
      passwordEnc: enc.ciphertextB64,
      iv: enc.ivB64,
      authTag: enc.authTagB64,
      notes: nextNotes,
      updatedAt: now,
    };

    // If (origin, username) changed, record tombstone for old key and update row cleanly
    if (existing.origin !== nextOrigin || existing.username !== nextUsername) {
      this.db.recordSyncTombstone('vault', `${existing.origin}|${existing.username}`);
      this.db.deleteVaultRow(id);
      this.db.upsertVaultRow(updated);
    } else {
      this.db.updateVaultRowById(updated);
    }
    this.db.clearSyncTombstone('vault', `${nextOrigin}|${nextUsername}`);
    this.onChanged();
    return toSummary(updated);
  }

  public revealPassword(
    id: string,
    expectedOrigin?: string,
    touchUsed = true,
  ): { username: string; password: string } | null {
    const row = this.db.getVaultRowById(id);
    if (!row) return null;

    // Enforce exact origin match when called from web Autofill
    if (expectedOrigin) {
      const normalized = normalizeOrigin(expectedOrigin);
      if (!normalized || normalized !== row.origin) {
        return null;
      }
    }

    try {
      const key = this.getOrCreateMasterKey();
      const aad = `${row.origin}|${row.username}`;
      const password = decryptAesGcm(
        { ciphertextB64: row.passwordEnc, ivB64: row.iv, authTagB64: row.authTag },
        key,
        aad,
      );
      if (touchUsed) {
        this.db.touchVaultRowUsed(row.id);
      }
      return { username: row.username, password };
    } catch (err) {
      console.warn(`[Vault] Failed to decrypt credential ${id}:`, err);
      return null;
    }
  }

  public deleteCredential(id: string, options?: { silent?: boolean; recordTombstone?: boolean }): VaultEntrySummary[] {
    const row = this.db.getVaultRowById(id);
    if (row && options?.recordTombstone !== false) {
      this.db.recordSyncTombstone('vault', `${row.origin}|${row.username}`);
    }
    this.db.deleteVaultRow(id);
    if (!options?.silent) this.onChanged();
    return this.listSummaries();
  }

  public generatePassword(lengthOrOpts: number | PasswordGeneratorOptions = 20): string {
    return generateStrongPassword(lengthOrOpts);
  }

  public async pickAndImportChromeCsv(): Promise<{ imported: number; error?: string }> {
    const res = await dialog.showOpenDialog({
      title: 'Import Passwords CSV (Chrome / Edge / Brave)',
      filters: [{ name: 'CSV Files', extensions: ['csv'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return { imported: 0 };

    try {
      const csvText = readFileSync(res.filePaths[0], 'utf-8');
      const parsed = parseChromePasswordsCsv(csvText);
      let imported = 0;
      for (const item of parsed) {
        if (
          this.saveCredential(
            {
              urlOrOrigin: item.origin,
              title: item.title,
              username: item.username,
              password: item.password,
              notes: item.notes,
            },
            { silent: true },
          )
        ) {
          imported += 1;
        }
      }
      if (imported > 0) this.onChanged();
      return { imported };
    } catch (err) {
      return { imported: 0, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async exportVaultToFile(): Promise<string | null> {
    const entries = this.exportPlainEntriesForE2EESync();
    const res = await dialog.showSaveDialog({
      title: 'Export Password Vault Backup',
      defaultPath: join(app.getPath('documents'), `minbrowser-vault-${Date.now()}.csv`),
      filters: [
        { name: 'CSV (Chrome Compatible)', extensions: ['csv'] },
        { name: 'JSON Backup', extensions: ['json'] },
      ],
    });
    if (res.canceled || !res.filePath) return null;

    try {
      if (res.filePath.toLowerCase().endsWith('.json')) {
        writeFileSync(res.filePath, JSON.stringify({ exportedAt: Date.now(), entries }, null, 2), 'utf-8');
      } else {
        const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
        const lines = ['name,url,username,password,note'];
        for (const e of entries) {
          lines.push([esc(e.title), esc(e.origin), esc(e.username), esc(e.password), esc(e.notes)].join(','));
        }
        writeFileSync(res.filePath, lines.join('\r\n'), 'utf-8');
      }
      return res.filePath;
    } catch (err) {
      console.warn('[Vault] Failed to write export file:', err);
      return null;
    }
  }

  // Export decrypted entries ONLY for E2EE Sync re-encryption under Sync Passphrase or explicit user export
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
      const revealed = this.revealPassword(row.id, undefined, false);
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
  public proposeSaveFromPage(
    pageUrl: string,
    title: string,
    username: string,
    password: string,
    scope?: { windowId?: string; tabId?: string },
  ): void {
    const origin = normalizeOrigin(pageUrl);
    if (!origin || !password || !username.trim()) return;

    // Skip prompt if exact origin+username+password is already saved
    const existing = this.db.listVaultRows(origin).find((r) => r.username === username.trim());
    if (existing) {
      const revealed = this.revealPassword(existing.id, undefined, false);
      if (revealed?.password === password) return;
    }

    const slotKey = scope?.windowId || '__default__';
    this.pendingSaves.set(slotKey, {
      id: `save-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      origin,
      domain: extractHostname(origin),
      title: title || extractHostname(origin),
      username: username.trim(),
      password,
      windowId: scope?.windowId,
      tabId: scope?.tabId,
    });
    this.onChanged();
  }

  public clearPendingSaveForTab(windowId: string, tabId?: string): void {
    const slot = this.pendingSaves.get(windowId);
    if (!slot) return;
    if (!tabId || slot.tabId === tabId) {
      this.pendingSaves.delete(windowId);
      this.onChanged();
    }
  }

  public getPendingSavePrompt(
    windowId?: string,
    activeTabId?: string | null,
  ): Omit<PendingSaveCredential, 'password'> | null {
    const pending = windowId
      ? (this.pendingSaves.get(windowId) ?? this.pendingSaves.get('__default__') ?? null)
      : (this.pendingSaves.values().next().value ?? null);
    if (!pending) return null;
    if (windowId && pending.windowId && pending.windowId !== windowId) {
      return null;
    }
    if (activeTabId !== undefined && pending.tabId && pending.tabId !== activeTabId) {
      return null;
    }
    const { password: _hidden, ...safe } = pending;
    return safe;
  }

  public respondSavePrompt(id: string, shouldSave: boolean): void {
    let foundKey: string | null = null;
    let pending: PendingSaveCredential | null = null;
    for (const [k, v] of this.pendingSaves.entries()) {
      if (v.id === id) {
        foundKey = k;
        pending = v;
        break;
      }
    }
    if (!foundKey || !pending) return;
    this.pendingSaves.delete(foundKey);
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
