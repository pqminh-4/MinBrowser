import { existsSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { app, dialog, shell, type DownloadItem, type Session, type WebContents } from 'electron';
import type { BrowserSettings, DownloadActionResult, DownloadItemRecord } from '@minbrowser/shared';
import type { MinDatabase } from '../storage/Database';

interface LiveDownloadEntry {
  item: DownloadItem;
  record: DownloadItemRecord;
  lastBytes: number;
  lastSampleAt: number;
}

export function sanitizeDownloadFilename(rawName: string): string {
  const base = basename(rawName || 'download')
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, '_')
    .trim();
  if (!base || base === '.' || base === '..') return 'download';
  return base.slice(0, 180);
}

export class DownloadManager {
  private readonly db: MinDatabase;
  private readonly onChanged: () => void;
  private readonly getSettings: () => BrowserSettings;
  private attachedSessions = new WeakSet<Session>();
  private liveDownloads = new Map<string, LiveDownloadEntry>();
  private removedIds = new Set<string>();
  private records: DownloadItemRecord[] = [];
  private isIncognito: boolean;

  constructor(
    db: MinDatabase,
    isIncognito: boolean,
    onChanged: () => void,
    getSettings?: () => BrowserSettings,
  ) {
    this.db = db;
    this.isIncognito = isIncognito;
    this.onChanged = onChanged;
    this.getSettings = getSettings ?? (() => db.getSettings());
    if (!isIncognito) {
      db.markStaleDownloadsInterrupted();
      this.records = db.getDownloads(100);
    } else {
      this.records = [];
    }
  }

  public list(): DownloadItemRecord[] {
    return this.records.slice(0, 100).map((r) => ({
      ...r,
      fileExists: r.state === 'completed' ? existsSync(r.savePath) : undefined,
    }));
  }

  public getActiveCount(): number {
    return this.records.filter((r) => r.state === 'progressing' || r.state === 'paused').length;
  }

  public getDownloadDir(): string {
    const configured = this.getSettings().downloadPath?.trim();
    if (configured && existsSync(configured)) return configured;
    return app.getPath('downloads');
  }

  public openDownloadsFolder(): void {
    const dir = this.getDownloadDir();
    if (existsSync(dir)) {
      void shell.openPath(dir);
    }
  }

  public async pickDownloadDir(): Promise<string | null> {
    const res = await dialog.showOpenDialog({
      title: 'Choose Default Downloads Folder',
      defaultPath: this.getDownloadDir(),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return res.filePaths[0];
  }

  private resolveUniqueSavePath(downloadsDir: string, filename: string): string {
    mkdirSync(downloadsDir, { recursive: true });
    let uniquePath = join(downloadsDir, filename);
    if (!existsSync(uniquePath)) return uniquePath;

    const dotIdx = filename.lastIndexOf('.');
    const base = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
    const ext = dotIdx > 0 ? filename.slice(dotIdx) : '';

    for (let suffix = 1; suffix <= 999; suffix++) {
      uniquePath = join(downloadsDir, `${base} (${suffix})${ext}`);
      if (!existsSync(uniquePath)) return uniquePath;
    }
    return join(downloadsDir, `${base}-${Date.now()}${ext}`);
  }

  public attachToSession(ses: Session): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);

    ses.on('will-download', (_event, item) => {
      const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const filename = sanitizeDownloadFilename(item.getFilename());
      const settings = this.getSettings();
      const downloadsDir = this.getDownloadDir();

      let uniquePath = this.resolveUniqueSavePath(downloadsDir, filename);
      if (settings.downloadAskWhereToSave) {
        const chosen = dialog.showSaveDialogSync({
          defaultPath: uniquePath,
        });
        if (!chosen) {
          item.cancel();
          return;
        }
        uniquePath = chosen;
      }
      item.setSavePath(uniquePath);

      const now = Date.now();
      const record: DownloadItemRecord = {
        id,
        url: item.getURL(),
        filename: basename(uniquePath) || filename,
        savePath: uniquePath,
        mimeType: item.getMimeType() || '',
        receivedBytes: 0,
        totalBytes: item.getTotalBytes(),
        speedBytesPerSec: 0,
        state: 'progressing',
        startedAt: now,
        completedAt: null,
      };

      const entry: LiveDownloadEntry = {
        item,
        record,
        lastBytes: 0,
        lastSampleAt: now,
      };

      this.liveDownloads.set(id, entry);
      this.records.unshift(record);
      if (!this.isIncognito) this.db.upsertDownload(record);
      this.onChanged();

      item.on('updated', (_e, state) => {
        if (this.removedIds.has(id)) return;
        const t = Date.now();
        const received = item.getReceivedBytes();
        const dt = Math.max(0.25, (t - entry.lastSampleAt) / 1000);
        const speed = Math.max(0, Math.round((received - entry.lastBytes) / dt));

        entry.lastBytes = received;
        entry.lastSampleAt = t;

        record.receivedBytes = received;
        record.totalBytes = item.getTotalBytes();
        record.speedBytesPerSec = item.isPaused() ? 0 : speed;
        record.state = item.isPaused() ? 'paused' : state === 'interrupted' ? 'interrupted' : 'progressing';

        if (!this.isIncognito) this.db.upsertDownload(record);
        this.onChanged();
      });

      item.once('done', (_e, state) => {
        this.liveDownloads.delete(id);
        if (this.removedIds.has(id)) {
          this.removedIds.delete(id);
          return;
        }

        record.receivedBytes = item.getReceivedBytes();
        record.totalBytes = item.getTotalBytes();
        record.speedBytesPerSec = 0;
        record.completedAt = Date.now();
        record.state =
          state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';

        if (!this.isIncognito) this.db.upsertDownload(record);
        this.onChanged();
      });
    });
  }

  public pause(id: string): void {
    const entry = this.liveDownloads.get(id);
    if (!entry || entry.item.isPaused()) return;
    entry.item.pause();
    entry.record.state = 'paused';
    entry.record.speedBytesPerSec = 0;
    if (!this.isIncognito) this.db.upsertDownload(entry.record);
    this.onChanged();
  }

  public resume(id: string): void {
    const entry = this.liveDownloads.get(id);
    if (!entry || !entry.item.canResume()) return;
    entry.item.resume();
    entry.record.state = 'progressing';
    if (!this.isIncognito) this.db.upsertDownload(entry.record);
    this.onChanged();
  }

  public cancel(id: string): void {
    const entry = this.liveDownloads.get(id);
    if (!entry) return;
    entry.item.cancel();
  }

  public retry(id: string, webContents: WebContents | null): boolean {
    const rec = this.records.find((r) => r.id === id);
    if (!rec || !rec.url || !webContents || webContents.isDestroyed()) return false;
    if (!rec.url.startsWith('http://') && !rec.url.startsWith('https://')) return false;
    webContents.downloadURL(rec.url);
    return true;
  }

  public openFile(id: string): DownloadActionResult {
    const rec = this.records.find((r) => r.id === id);
    if (!rec) return { ok: false, missing: true };
    if (!existsSync(rec.savePath)) return { ok: false, missing: true };
    void shell.openPath(rec.savePath);
    return { ok: true };
  }

  public showInFolder(id: string): DownloadActionResult {
    const rec = this.records.find((r) => r.id === id);
    if (!rec) return { ok: false, missing: true };
    if (!existsSync(rec.savePath)) return { ok: false, missing: true };
    shell.showItemInFolder(rec.savePath);
    return { ok: true };
  }

  public remove(id: string): void {
    // Mark removed BEFORE canceling so the `done` handler never resurrects this row in SQLite
    this.removedIds.add(id);
    this.cancel(id);
    this.liveDownloads.delete(id);
    this.records = this.records.filter((r) => r.id !== id);
    if (!this.isIncognito) this.db.removeDownload(id);
    this.onChanged();
  }

  public clearCompleted(): void {
    this.records = this.records.filter((r) => r.state === 'progressing' || r.state === 'paused');
    if (!this.isIncognito) this.db.clearCompletedDownloads();
    this.onChanged();
  }

  public dispose(): void {
    for (const entry of this.liveDownloads.values()) {
      try {
        entry.item.cancel();
      } catch {
        // Ignore
      }
    }
    this.liveDownloads.clear();
  }
}
