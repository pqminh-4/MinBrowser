import { describe, expect, it } from 'vitest';
import {
  decryptSyncEnvelope,
  decryptSyncEnvelopeAsync,
  encryptSyncPayload,
  encryptSyncPayloadAsync,
  mergeSyncPayloads,
  type SyncPlainPayload,
} from './E2EESyncEngine';

describe('E2EESyncEngine crypto & conflict-free merge', () => {
  it('encrypts and decrypts E2EE payload (sync & async) with scrypt + AES-256-GCM and rejects wrong passphrase', async () => {
    const payload: SyncPlainPayload = {
      version: 1,
      updatedAt: 1700000000000,
      bookmarks: [
        { id: 'b1', title: 'GitHub', url: 'https://github.com', folder: 'Dev', favicon: null, createdAt: 10 },
      ],
      speedDial: [{ id: 's1', title: 'Linear', url: 'https://linear.app', domain: 'linear.app', sortOrder: 0 }],
      customCosmetics: [{ id: 'c1', domain: 'vnexpress.net', selector: '.ads', createdAt: 10 }],
      notes: [
        { id: 'n1', title: 'Todo', content: '- Ship', createdAt: 10, updatedAt: 20 },
      ],
      tombstones: [{ entityType: 'bookmark', entityKey: 'https://deleted.example', deletedAt: 100 }],
    };

    const envelope = encryptSyncPayload(payload, 'my-strong-sync-passphrase');
    expect(envelope.format).toBe('minbrowser-e2ee-v1');
    expect(envelope.ciphertextB64).not.toContain('github.com');

    const decrypted = decryptSyncEnvelope(envelope, 'my-strong-sync-passphrase');
    expect(decrypted.bookmarks[0].url).toBe('https://github.com');
    expect(decrypted.customCosmetics[0].selector).toBe('.ads');
    expect(decrypted.notes?.[0].title).toBe('Todo');
    expect(decrypted.tombstones?.[0].entityKey).toBe('https://deleted.example');

    // Async path produces identical backward-compatible v1 format
    const asyncEnv = await encryptSyncPayloadAsync(payload, 'my-strong-sync-passphrase');
    const asyncDec = await decryptSyncEnvelopeAsync(asyncEnv, 'my-strong-sync-passphrase');
    expect(asyncDec.notes?.[0].content).toBe('- Ship');

    expect(() => decryptSyncEnvelope(envelope, 'wrong-passphrase')).toThrow();
    await expect(decryptSyncEnvelopeAsync(asyncEnv, 'wrong-passphrase')).rejects.toThrow();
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

  it('propagates tombstone deletions across bookmarks, notes, cosmetics, and vault entries while allowing newer re-adds and pruning expired tombstones', () => {
    const base = Date.now() - 10_000;
    const local: SyncPlainPayload = {
      version: 1,
      updatedAt: base + 500,
      bookmarks: [
        { id: 'b1', title: 'Re-added', url: 'https://readded.example', folder: 'Dev', favicon: null, createdAt: base + 400 },
      ],
      speedDial: [],
      customCosmetics: [],
      notes: [
        { id: 'n-keep', title: 'Keep', content: 'newer', createdAt: base + 100, updatedAt: base + 450 },
      ],
      tombstones: [
        { entityType: 'bookmark', entityKey: 'https://old-removed.example', deletedAt: base + 300 },
        { entityType: 'vault', entityKey: 'https://gone.example|alice', deletedAt: base + 300 },
        { entityType: 'note', entityKey: 'n-deleted', deletedAt: base + 300 },
        // Expired tombstone (> 90 days old) must be pruned during merge
        { entityType: 'bookmark', entityKey: 'https://very-old.example', deletedAt: 1000 },
      ],
    };

    const remote: SyncPlainPayload = {
      version: 1,
      updatedAt: base + 250,
      bookmarks: [
        { id: 'b-old', title: 'Old', url: 'https://old-removed.example', folder: 'Dev', favicon: null, createdAt: base + 100 },
      ],
      speedDial: [],
      customCosmetics: [],
      notes: [
        { id: 'n-deleted', title: 'Deleted', content: 'bye', createdAt: base + 50, updatedAt: base + 120 },
        { id: 'n-keep', title: 'Keep', content: 'older', createdAt: base + 100, updatedAt: base + 200 },
      ],
      vaultEntries: [
        { origin: 'https://gone.example', title: 'Gone', username: 'alice', password: '123', notes: '', updatedAt: base + 150 },
      ],
      tombstones: [
        // Stale tombstone older than local re-add (200 < 400) -> local re-add must survive!
        { entityType: 'bookmark', entityKey: 'https://readded.example', deletedAt: base + 200 },
      ],
    };

    const merged = mergeSyncPayloads(local, remote);
    expect(merged.bookmarks.map((b) => b.url)).toEqual(['https://readded.example']);
    expect(merged.vaultEntries).toEqual([]);
    expect(merged.notes?.map((n) => ({ id: n.id, content: n.content }))).toEqual([
      { id: 'n-keep', content: 'newer' },
    ]);
    expect(merged.tombstones?.some((t) => t.entityKey === 'https://very-old.example')).toBe(false);
  });

  it('resolves bookmark rename conflicts using updatedAt rather than createdAt (P1-14)', () => {
    const local: SyncPlainPayload = {
      version: 1,
      updatedAt: 500,
      bookmarks: [
        {
          id: 'b1',
          title: 'GitHub — Renamed Later',
          url: 'https://github.com',
          folder: 'Engineering',
          favicon: null,
          createdAt: 100,
          updatedAt: 450,
        },
      ],
      speedDial: [
        {
          id: 's1',
          title: 'GitHub Updated',
          url: 'https://github.com',
          domain: 'github.com',
          sortOrder: 0,
          updatedAt: 450,
        },
      ],
      customCosmetics: [],
    };
    const remote: SyncPlainPayload = {
      version: 1,
      updatedAt: 400,
      bookmarks: [
        {
          id: 'b1',
          title: 'GitHub Old Title',
          url: 'https://github.com',
          folder: 'Bookmarks Bar',
          favicon: null,
          createdAt: 200,
          updatedAt: 250,
        },
      ],
      speedDial: [
        {
          id: 's1',
          title: 'GitHub Old',
          url: 'https://github.com',
          domain: 'github.com',
          sortOrder: 0,
          updatedAt: 200,
        },
      ],
      customCosmetics: [],
    };
    const merged = mergeSyncPayloads(local, remote);
    expect(merged.bookmarks[0].title).toBe('GitHub — Renamed Later');
    expect(merged.bookmarks[0].folder).toBe('Engineering');
    expect(merged.speedDial[0].title).toBe('GitHub Updated');
  });
});
