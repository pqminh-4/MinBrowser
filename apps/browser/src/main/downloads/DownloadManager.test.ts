import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MinDatabase } from '../storage/Database';

const mockElectron = vi.hoisted(() => ({
  downloadsDir: '',
  openPath: vi.fn(),
  showItemInFolder: vi.fn(),
}));

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mockElectron.downloadsDir) },
  dialog: { showOpenDialog: vi.fn() },
  shell: { openPath: mockElectron.openPath, showItemInFolder: mockElectron.showItemInFolder },
}));

import { DownloadManager, sanitizeDownloadFilename } from './DownloadManager';

describe('DownloadManager', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
    vi.clearAllMocks();
  });

  it('sanitizes unsafe filenames, reserved Windows names, trailing dots, and preserves extensions', () => {
    expect(sanitizeDownloadFilename('../../evil.exe')).toBe('evil.exe');
    expect(sanitizeDownloadFilename('a<b>c:d|e?f*g.txt')).toBe('a_b_c_d_e_f_g.txt');
    expect(sanitizeDownloadFilename('..')).toBe('download');
    expect(sanitizeDownloadFilename('')).toBe('download');
    expect(sanitizeDownloadFilename('CON.txt')).toBe('_CON.txt');
    expect(sanitizeDownloadFilename('nul')).toBe('_nul');
    expect(sanitizeDownloadFilename('report... ')).toBe('report');
    const longName = `${'a'.repeat(220)}.tar.gz`;
    const sanitized = sanitizeDownloadFilename(longName);
    expect(sanitized.length).toBeLessThanOrEqual(180);
    expect(sanitized.endsWith('.gz')).toBe(true);
  });

  it('marks stale progressing/paused downloads from prior sessions as interrupted on boot', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-dl-boot-'));
    dirs.push(dir);
    mockElectron.downloadsDir = dir;

    const db = new MinDatabase(dir);
    db.upsertDownload({
      id: 'dl-stale-1',
      url: 'https://example.com/big.iso',
      filename: 'big.iso',
      savePath: join(dir, 'big.iso'),
      mimeType: 'application/octet-stream',
      receivedBytes: 500,
      totalBytes: 1000,
      speedBytesPerSec: 120,
      state: 'progressing',
      startedAt: Date.now() - 60_000,
      completedAt: null,
    });

    const mgr = new DownloadManager(db, false, () => {});
    const list = mgr.list();
    expect(list.length).toBe(1);
    expect(list[0].state).toBe('interrupted');
    expect(list[0].speedBytesPerSec).toBe(0);

    db.close();
  });

  it('does not resurrect a removed download in SQLite when Electron emits done after cancel', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-dl-race-'));
    dirs.push(dir);
    mockElectron.downloadsDir = dir;

    const db = new MinDatabase(dir);
    const mgr = new DownloadManager(db, false, () => {});

    const fakeSession = new EventEmitter();
    mgr.attachToSession(fakeSession as never);

    const fakeItemEmitter = new EventEmitter();
    const fakeItem = Object.assign(fakeItemEmitter, {
      savePath: '',
      getFilename: () => 'report.pdf',
      getURL: () => 'https://example.com/report.pdf',
      getMimeType: () => 'application/pdf',
      getTotalBytes: () => 2048,
      getReceivedBytes: () => 512,
      isPaused: () => false,
      canResume: () => false,
      getSavePath() {
        return this.savePath;
      },
      setSavePath(p: string) {
        this.savePath = p;
      },
      setSaveDialogOptions: vi.fn(),
      cancel() {
        // Electron synchronously or asynchronously emits 'done' with 'cancelled' when cancel() runs
        fakeItemEmitter.emit('done', {}, 'cancelled');
      },
    });

    fakeSession.emit('will-download', {}, fakeItem);
    const active = mgr.list();
    expect(active.length).toBe(1);
    const dlId = active[0].id;
    expect(db.getDownloads().length).toBe(1);

    // Removing the active download must cancel it AND ensure DB stays empty
    mgr.remove(dlId);
    expect(mgr.list().length).toBe(0);
    expect(db.getDownloads().length).toBe(0);

    // Disposing DownloadManager removes its session listener (P0-02 leak fix)
    expect(fakeSession.listenerCount('will-download')).toBe(1);
    mgr.dispose();
    expect(fakeSession.listenerCount('will-download')).toBe(0);

    db.close();
  });

  it('reports missing files accurately for openFile / showInFolder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-dl-missing-'));
    dirs.push(dir);
    mockElectron.downloadsDir = dir;

    const db = new MinDatabase(dir);
    const realFile = join(dir, 'ok.txt');
    writeFileSync(realFile, 'hello');

    db.upsertDownload({
      id: 'dl-ok',
      url: 'https://example.com/ok.txt',
      filename: 'ok.txt',
      savePath: realFile,
      mimeType: 'text/plain',
      receivedBytes: 5,
      totalBytes: 5,
      speedBytesPerSec: 0,
      state: 'completed',
      startedAt: Date.now(),
      completedAt: Date.now(),
    });
    db.upsertDownload({
      id: 'dl-gone',
      url: 'https://example.com/gone.txt',
      filename: 'gone.txt',
      savePath: join(dir, 'deleted.txt'),
      mimeType: 'text/plain',
      receivedBytes: 5,
      totalBytes: 5,
      speedBytesPerSec: 0,
      state: 'completed',
      startedAt: Date.now(),
      completedAt: Date.now(),
    });

    const mgr = new DownloadManager(db, false, () => {});
    expect(mgr.openFile('dl-ok')).toEqual({ ok: true });
    expect(mgr.openFile('dl-gone')).toEqual({ ok: false, missing: true });
    expect(mgr.showInFolder('dl-gone')).toEqual({ ok: false, missing: true });

    db.close();
  });
});
