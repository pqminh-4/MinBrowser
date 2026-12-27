import { describe, expect, it } from 'vitest';
import {
  decryptSyncEnvelope,
  encryptSyncPayload,
  mergeSyncPayloads,
  type SyncPlainPayload,
} from './E2EESyncEngine';

describe('E2EESyncEngine crypto & conflict-free merge', () => {
  it('encrypts and decrypts E2EE payload with scrypt + AES-256-GCM and rejects wrong passphrase', () => {
    const payload: SyncPlainPayload = {
      version: 1,
      updatedAt: 1700000000000,
      bookmarks: [
        { id: 'b1', title: 'GitHub', url: 'https://github.com', folder: 'Dev', favicon: null, createdAt: 10 },
      ],
      speedDial: [{ id: 's1', title: 'Linear', url: 'https://linear.app', domain: 'linear.app', sortOrder: 0 }],
      customCosmetics: [{ id: 'c1', domain: 'vnexpress.net', selector: '.ads', createdAt: 10 }],
    };

    const envelope = encryptSyncPayload(payload, 'my-strong-sync-passphrase');
    expect(envelope.format).toBe('minbrowser-e2ee-v1');
    expect(envelope.ciphertextB64).not.toContain('github.com');

    const decrypted = decryptSyncEnvelope(envelope, 'my-strong-sync-passphrase');
    expect(decrypted.bookmarks[0].url).toBe('https://github.com');
    expect(decrypted.customCosmetics[0].selector).toBe('.ads');

    expect(() => decryptSyncEnvelope(envelope, 'wrong-passphrase')).toThrow();
  });

  it('merges additions from two devices without losing data and keeps newer vault credentials', () => {
    const deviceA: SyncPlainPayload = {
      version: 1,
      updatedAt: 100,
      bookmarks: [
        { id: 'b1', title: 'GitHub', url: 'https://github.com', folder: 'Dev', favicon: null, createdAt: 50 },
      ],
      speedDial: [{ id: 's1', title: 'GitHub', url: 'https://github.com', domain: 'github.com', sortOrder: 0 }],
      customCosmetics: [{ id: 'c1', domain: 'site.a', selector: '.banner', createdAt: 10 }],
      vaultEntries: [
        { origin: 'https://github.com', title: 'GitHub', username: 'alice', password: 'old', notes: '', updatedAt: 50 },
      ],
    };

    const deviceB: SyncPlainPayload = {
      version: 1,
      updatedAt: 200,
      bookmarks: [
        { id: 'b2', title: 'Notion', url: 'https://notion.so', folder: 'Work', favicon: null, createdAt: 80 },
      ],
      speedDial: [{ id: 's2', title: 'Notion', url: 'https://notion.so', domain: 'notion.so', sortOrder: 0 }],
      customCosmetics: [{ id: 'c2', domain: 'site.b', selector: '#popup', createdAt: 20 }],
      vaultEntries: [
        { origin: 'https://github.com', title: 'GitHub', username: 'alice', password: 'new-rotated-pass', notes: '', updatedAt: 150 },
      ],
    };

    const merged = mergeSyncPayloads(deviceA, deviceB);
    expect(merged.bookmarks.map((b) => b.url).sort()).toEqual(['https://github.com', 'https://notion.so']);
    expect(merged.speedDial.length).toBe(2);
    expect(merged.customCosmetics.length).toBe(2);
    expect(merged.vaultEntries?.[0].password).toBe('new-rotated-pass');
  });
});
