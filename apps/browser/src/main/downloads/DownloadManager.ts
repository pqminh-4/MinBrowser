import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, shell, type DownloadItem, type Session } from 'electron';
import type { DownloadItemRecord } from '@minbrowser/shared';
import type { MinDatabase } from '../storage/Database';

interface LiveDownloadEntry {
  item: DownloadItem;
  record: DownloadItemRecord;
  lastBytes: number;
  lastSampleAt: number;
}

export class DownloadManager {
  private readonly db: MinDatabase;
  private readonly onChanged: () => void;
  private attachedSessions = new WeakSet<Session>();
  private liveDownloads = new Map<string, LiveDownloadEntry>();
  private records: DownloadItemRecord[] = [];
  private isIncognito: boolean;

  constructor(db: MinDatabase, isIncognito: boolean, onChanged: () => void) {
    this.db = db;
    this.isIncognito = isIncognito;
    this.onChanged = onChanged;
    this.records = isIncognito ? [] : db.getDownloads(100);
  }

  public list(): DownloadItemRecord[] {
    return this.records.slice(0, 100);
  }

  public getActiveCount(): number {
    return this.records.filter((r) => r.state === 'progressing' || r.state === 'paused').length;
  }

  public attachToSession(ses: Session): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);

    ses.on('will-download', (_event, item) => {
      const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const filename = item.getFilename() || 'download';
      const downloadsDir = app.getPath('downloads');
      const targetPath = join(downloadsDir, filename);

      // Avoid silently clobbering existing files by suffixing cleanly if needed
      let uniquePath = targetPath;
      let suffix = 1;
      while (existsSync(uniquePath) && suffix < 100) {
        const dotIdx = filename.lastIndexOf('.');
        const base = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
        const ext = dotIdx > 0 ? filename.slice(dotIdx) : '';
        uniquePath = join(downloadsDir, `${base} (${suffix++})${ext}`);
      }
      item.setSavePath(uniquePath);

      const now = Date.now();
      const record: DownloadItemRecord = {
        id,
        url: item.getURL(),
        filename: uniquePath.split(/[\\/]/).pop() || filename,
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
        record.receivedBytes = item.getReceivedBytes();
        record.totalBytes = item.getTotalBytes();
        record.speedBytesPerSec = 0;
        record.completedAt = Date.now();
        record.state =
          state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';

        this.liveDownloads.delete(id);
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
    this.onChanged();
  }

  public resume(id: string): void {
    const entry = this.liveDownloads.get(id);
    if (!entry || !entry.item.canResume()) return;
    entry.item.resume();
    entry.record.state = 'progressing';
    this.onChanged();
  }

  public cancel(id: string): void {
    const entry = this.liveDownloads.get(id);
    if (!entry) return;
    entry.item.cancel();
  }

  public openFile(id: string): void {
    const rec = this.records.find((r) => r.id === id);
    if (rec && existsSync(rec.savePath)) {
      void shell.openPath(rec.savePath);
    }
  }

  public showInFolder(id: string): void {
    const rec = this.records.find((r) => r.id === id);
    if (rec && existsSync(rec.savePath)) {
      shell.showItemInFolder(rec.savePath);
    }
  }

  public remove(id: string): void {
    this.cancel(id);
    this.records = this.records.filter((r) => r.id !== id);
    if (!this.isIncognito) this.db.removeDownload(id);
    this.onChanged();
  }

  public clearCompleted(): void {
    this.records = this.records.filter((r) => r.state === 'progressing' || r.state === 'paused');
    if (!this.isIncognito) this.db.clearCompletedDownloads();
    this.onChanged();
  }
}
