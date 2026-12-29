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

const WINDOWS_RESERVED_BASENAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function sanitizeDownloadFilename(rawName: string): string {
  const cleaned = basename(rawName || 'download')
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();

  if (!cleaned || cleaned === '.' || cleaned === '..') return 'download';

  const lastDot = cleaned.lastIndexOf('.');
  const hasExt = lastDot > 0 && cleaned.length - lastDot <= 24;
  let stem = hasExt ? cleaned.slice(0, lastDot).replace(/[. ]+$/g, '') : cleaned;
  const ext = hasExt ? cleaned.slice(lastDot) : '';

  if (!stem || stem === '.' || stem === '..') stem = 'download';
  if (WINDOWS_RESERVED_BASENAME_RE.test(stem)) {
    stem = `_${stem}`;
  }

  const maxStemLen = Math.max(16, 180 - ext.length);
  if (stem.length > maxStemLen) {
    stem = stem.slice(0, maxStemLen).replace(/[. ]+$/g, '') || 'download';
  }

  return `${stem}${ext}`;
}

export class DownloadManager {
  private readonly db: MinDatabase;
  private readonly onChanged: () => void;
  private readonly getSettings: () => BrowserSettings;
  private sessionHandlers = new Map<Session, (event: Electron.Event, item: DownloadItem, wc: WebContents) => void>();
  private liveDownloads = new Map<string, LiveDownloadEntry>();
  private removedIds = new Set<string>();
  private records: DownloadItemRecord[] = [];
  private isIncognito: boolean;
  private disposed = false;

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
    let targetDir = downloadsDir;
    try {
      mkdirSync(targetDir, { recursive: true });
    } catch {
      targetDir = app.getPath('downloads');
      try {
        mkdirSync(targetDir, { recursive: true });
      } catch {
        // Ignore if directory cannot be created
      }
    }
    let uniquePath = join(targetDir, filename);
    if (!existsSync(uniquePath)) return uniquePath;

    const dotIdx = filename.lastIndexOf('.');
    const base = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
    const ext = dotIdx > 0 ? filename.slice(dotIdx) : '';

    for (let suffix = 1; suffix <= 999; suffix++) {
      uniquePath = join(targetDir, `${base} (${suffix})${ext}`);
      if (!existsSync(uniquePath)) return uniquePath;
    }
    return join(targetDir, `${base}-${Date.now()}${ext}`);
  }

  public attachToSession(ses: Session): void {
    if (this.disposed || this.sessionHandlers.has(ses)) return;

    const handler = (_event: Electron.Event, item: DownloadItem) => {
      if (this.disposed) return;
      const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const filename = sanitizeDownloadFilename(item.getFilename());
      const settings = this.getSettings();
      const downloadsDir = this.getDownloadDir();

      const uniquePath = this.resolveUniqueSavePath(downloadsDir, filename);
      if (settings.downloadAskWhereToSave) {
        // Non-blocking native Save As dialog so Main Process & all windows stay responsive
        item.setSaveDialogOptions({
          defaultPath: uniquePath,
        });
      } else {
        item.setSavePath(uniquePath);
      }

      const now = Date.now();
      const initialPath = item.getSavePath() || uniquePath;
      const record: DownloadItemRecord = {
        id,
        url: item.getURL(),
        filename: basename(initialPath) || filename,
        savePath: initialPath,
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

        const actualPath = item.getSavePath();
        if (actualPath) {
          record.savePath = actualPath;
          record.filename = basename(actualPath) || record.filename;
        }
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

        const actualPath = item.getSavePath();
        if (actualPath) {
          record.savePath = actualPath;
          record.filename = basename(actualPath) || record.filename;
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
    };

    this.sessionHandlers.set(ses, handler);
    ses.on('will-download', handler);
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
    if (this.disposed) return;
    this.disposed = true;
    for (const [ses, handler] of this.sessionHandlers.entries()) {
      try {
        ses.off('will-download', handler);
      } catch {
        // Ignore already-destroyed sessions
      }
    }
    this.sessionHandlers.clear();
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
