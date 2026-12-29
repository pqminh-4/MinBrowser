import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MinDatabase } from '../storage/Database';

const mockSafeStorage = vi.hoisted(() => ({
  available: true,
  isEncryptionAvailable: vi.fn(() => mockSafeStorage.available),
  encryptString: vi.fn((text: string) => Buffer.from(`dpapi::${text}`, 'utf-8')),
  decryptString: vi.fn((buf: Buffer) => {
    const str = buf.toString('utf-8');
    if (!str.startsWith('dpapi::')) throw new Error('Bad DPAPI blob');
    return str.slice(7);
  }),
}));

const mockClipboard = vi.hoisted(() => ({
  text: '',
  writeText: vi.fn(async (t: string) => {
    mockClipboard.text = t;
  }),
  readText: vi.fn(async () => mockClipboard.text),
  clear: vi.fn(() => {
    mockClipboard.text = '';
  }),
}));

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => tmpdir()) },
  clipboard: mockClipboard,
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  safeStorage: mockSafeStorage,
}));

import { PasswordVault, VaultLockedError } from './PasswordVault';

describe('PasswordVault (DPAPI fail-safe, AAD origin binding & CRUD)', () => {
  const dirs: string[] = [];

  beforeEach(() => {
    mockSafeStorage.available = true;
    vi.clearAllMocks();
  });

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('refuses to overwrite existing DPAPI master key when DPAPI becomes unavailable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-vault-'));
    dirs.push(dir);
    const db = new MinDatabase(dir);

    const vault1 = new PasswordVault(db, () => {});
    const saved = vault1.saveCredential({
      urlOrOrigin: 'https://github.com/login',
      username: 'alice',
      password: 'SuperSecretPassword!123',
      notes: 'initial',
    });
    expect(saved).not.toBeNull();
    const originalMasterMeta = db.getMeta('vault_master_key_v1');
    expect(originalMasterMeta).toContain('"mode":"dpapi"');

    // Simulate OS reboot / locked keychain where DPAPI is temporarily unavailable
    mockSafeStorage.available = false;
    const vault2 = new PasswordVault(db, () => {});
    const status = vault2.getStatus();
    expect(status.locked).toBe(true);
    expect(status.dpapiAvailable).toBe(false);

    // Attempting to save must throw VaultLockedError and preserve the stored DPAPI key untouched
    expect(() =>
      vault2.saveCredential({
        urlOrOrigin: 'https://linear.app',
        username: 'bob',
        password: 'AnotherPassword!1',
      }),
    ).toThrow(VaultLockedError);
    expect(db.getMeta('vault_master_key_v1')).toBe(originalMasterMeta);

    // When DPAPI becomes available again, existing credentials decrypt normally
    mockSafeStorage.available = true;
    const vault3 = new PasswordVault(db, () => {});
    expect(vault3.getStatus().locked).toBe(false);
    const revealed = vault3.revealPassword(saved!.id, 'https://github.com/settings', false);
    expect(revealed).toEqual({ username: 'alice', password: 'SuperSecretPassword!123' });

    db.close();
  });

  it('enforces exact origin matching on reveal and respects touchUsed flag', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-vault-orig-'));
    dirs.push(dir);
    const db = new MinDatabase(dir);
    const vault = new PasswordVault(db, () => {});

    const saved = vault.saveCredential({
      urlOrOrigin: 'https://github.com/login',
      username: 'alice',
      password: 'SecretValue#1',
    })!;

    // Wrong origin must be rejected
    expect(vault.revealPassword(saved.id, 'https://evil-github.com/login')).toBeNull();
    // Same origin with touchUsed=false must NOT update lastUsedAt
    expect(vault.revealPassword(saved.id, 'https://github.com/session', false)?.password).toBe('SecretValue#1');
    expect(db.getVaultRowById(saved.id)?.lastUsedAt).toBeNull();
    // With touchUsed=true, lastUsedAt is updated
    expect(vault.revealPassword(saved.id, 'https://github.com/session', true)?.password).toBe('SecretValue#1');
    expect(db.getVaultRowById(saved.id)?.lastUsedAt).not.toBeNull();

    db.close();
  });

  it('updates credentials cleanly and records sync tombstones on delete or identity change', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-vault-crud-'));
    dirs.push(dir);
    const db = new MinDatabase(dir);
    const vault = new PasswordVault(db, () => {});

    const saved = vault.saveCredential({
      urlOrOrigin: 'https://example.com',
      title: 'Example',
      username: 'olduser',
      password: 'OldPassword!1',
      notes: 'v1',
    })!;

    // Update notes & username without overwriting password
    const updated = vault.updateCredential(saved.id, {
      username: 'newuser',
      notes: 'v2 updated',
    });
    expect(updated?.username).toBe('newuser');
    expect(updated?.notes).toBe('v2 updated');
    expect(vault.revealPassword(updated!.id, 'https://example.com', false)?.password).toBe('OldPassword!1');
    // Old identity should have a tombstone
    const tombstones = db.listSyncTombstones();
    expect(tombstones.some((t) => t.entityType === 'vault' && t.entityKey === 'https://example.com|olduser')).toBe(
      true,
    );

    // Delete records tombstone for new identity too
    vault.deleteCredential(updated!.id);
    expect(vault.listSummaries().length).toBe(0);
    expect(
      db.listSyncTombstones().some((t) => t.entityType === 'vault' && t.entityKey === 'https://example.com|newuser'),
    ).toBe(true);

    // Save-password prompt is strictly scoped to (windowId, activeTabId)
    vault.proposeSaveFromPage('https://login.example.com', 'Login', 'alice', 'NewPass!987', {
      windowId: 'win-1',
      tabId: 'tab-A',
    });
    expect(vault.getPendingSavePrompt('win-1', 'tab-A')?.domain).toBe('login.example.com');
    expect(vault.getPendingSavePrompt('win-1', 'tab-B')).toBeNull();
    expect(vault.getPendingSavePrompt('win-2', 'tab-A')).toBeNull();
    vault.clearPendingSaveForTab('win-1', 'tab-A');
    expect(vault.getPendingSavePrompt('win-1', 'tab-A')).toBeNull();

    db.close();
  });

  it('refuses plaintext raw master key fallback, auto-migrates legacy raw key to DPAPI, and auto-clears copied passwords (P1-09)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-vault-hardened-'));
    dirs.push(dir);
    const db = new MinDatabase(dir);

    // 1. Fresh DB with DPAPI unavailable must refuse creating plaintext raw key
    mockSafeStorage.available = false;
    const lockedVault = new PasswordVault(db, () => {});
    expect(() =>
      lockedVault.saveCredential({
        urlOrOrigin: 'https://bank.example',
        username: 'user',
        password: 'Secret!Password1',
      }),
    ).toThrow(VaultLockedError);
    expect(db.getMeta('vault_master_key_v1')).toBeNull();

    // 2. Legacy raw key auto-migrates to DPAPI when DPAPI is available
    const legacyRawKeyHex = Buffer.alloc(32, 7).toString('hex');
    db.setMeta('vault_master_key_v1', JSON.stringify({ mode: 'raw', payload: legacyRawKeyHex }));
    mockSafeStorage.available = true;
    const vault = new PasswordVault(db, () => {});
    const saved = vault.saveCredential({
      urlOrOrigin: 'https://secure.example',
      username: 'alice',
      password: 'TopSecret!2026',
    })!;
    expect(db.getMeta('vault_master_key_v1')).toContain('"mode":"dpapi"');

    // 3. Main-process copy with auto-clear clears clipboard once timeout fires
    vi.useFakeTimers();
    try {
      expect(vault.copyPasswordWithAutoClear(saved.id, 500)).toBe(true);
      expect(mockClipboard.text).toBe('TopSecret!2026');
      await vi.advanceTimersByTimeAsync(600);
      expect(mockClipboard.text).toBe('');
    } finally {
      vi.useRealTimers();
      vault.dispose();
    }

    db.close();
  });
});
