import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { extname, join } from 'node:path';
import { BrowserWindow, dialog, session, type Session } from 'electron';
import type { ExtensionRecord } from '@minbrowser/shared';
import type { MinDatabase } from '../storage/Database';
import { unpackCrxFile } from './CrxUnpacker';

interface RawManifest {
  name?: string;
  version?: string;
  description?: string;
  icons?: Record<string, string>;
  action?: { default_popup?: string; default_icon?: string | Record<string, string> };
  browser_action?: { default_popup?: string; default_icon?: string | Record<string, string> };
  options_page?: string;
  options_ui?: { page?: string };
}

function readIconAsDataUrl(extDir: string, manifest: RawManifest): string | null {
  const candidates: string[] = [];
  const collect = (obj?: string | Record<string, string>) => {
    if (!obj) return;
    if (typeof obj === 'string') {
      candidates.push(obj);
    } else {
      for (const size of ['48', '32', '64', '128', '16']) {
        if (obj[size]) candidates.push(obj[size]);
      }
      candidates.push(...Object.values(obj));
    }
  };

  collect(manifest.action?.default_icon);
  collect(manifest.browser_action?.default_icon);
  collect(manifest.icons);

  for (const rel of candidates) {
    const full = join(extDir, rel);
    if (!existsSync(full)) continue;
    try {
      const ext = extname(full).toLowerCase();
      const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
      const b64 = readFileSync(full).toString('base64');
      return `data:${mime};base64,${b64}`;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export class ExtensionManager {
  private readonly db: MinDatabase;
  private readonly storageDir: string;
  private readonly onChanged: () => void;

  private records = new Map<string, ExtensionRecord>();
  private attachedSessions = new Set<Session>();
  // Maps our record.id -> Map<Session, electronExtensionId>
  private loadedIds = new Map<string, Map<Session, string>>();
  private popupWindow: BrowserWindow | null = null;

  constructor(dataDir: string, db: MinDatabase, onChanged: () => void) {
    this.db = db;
    this.storageDir = join(dataDir, 'extensions');
    this.onChanged = onChanged;
    mkdirSync(this.storageDir, { recursive: true });

    for (const rec of db.getExtensions()) {
      if (existsSync(join(rec.path, 'manifest.json'))) {
        this.records.set(rec.id, rec);
      }
    }
  }

  public list(): ExtensionRecord[] {
    return [...this.records.values()].sort((a, b) => b.installedAt - a.installedAt);
  }

  public async attachToSession(ses: Session): Promise<void> {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);

    for (const rec of this.records.values()) {
      if (rec.enabled) {
        await this.loadIntoSession(rec, ses);
      }
    }
  }

  private async loadIntoSession(rec: ExtensionRecord, ses: Session): Promise<void> {
    if (!existsSync(join(rec.path, 'manifest.json'))) return;
    try {
      const loaded = await ses.extensions.loadExtension(rec.path, { allowFileAccess: true });
      rec.electronId = loaded.id;
      let perSession = this.loadedIds.get(rec.id);
      if (!perSession) {
        perSession = new Map();
        this.loadedIds.set(rec.id, perSession);
      }
      perSession.set(ses, loaded.id);
    } catch (err) {
      console.warn(`[Extensions] Failed to load "${rec.name}" from ${rec.path}:`, err);
    }
  }

  private unloadFromAllSessions(recId: string): void {
    const perSession = this.loadedIds.get(recId);
    if (!perSession) return;
    for (const [ses, electronId] of perSession.entries()) {
      try {
        ses.extensions.removeExtension(electronId);
      } catch {
        // Ignore if session already unloaded
      }
    }
    perSession.clear();
    this.loadedIds.delete(recId);
  }

  private parseManifestRecord(dirPath: string, source: 'unpacked' | 'crx'): ExtensionRecord {
    const manifestPath = join(dirPath, 'manifest.json');
    if (!existsSync(manifestPath)) {
      throw new Error('Thư mục không chứa tệp manifest.json hợp lệ');
    }
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as RawManifest;
    const name = manifest.name && !manifest.name.startsWith('__MSG_') ? manifest.name : dirPath.split(/[\\/]/).pop() || 'Extension';
    const description = manifest.description && !manifest.description.startsWith('__MSG_') ? manifest.description : '';
    const popupPath = manifest.action?.default_popup ?? manifest.browser_action?.default_popup ?? null;
    const optionsPage = manifest.options_page ?? manifest.options_ui?.page ?? null;

    return {
      id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      electronId: null,
      name,
      version: manifest.version ?? '1.0.0',
      description,
      path: dirPath,
      enabled: true,
      iconDataUrl: readIconAsDataUrl(dirPath, manifest),
      popupPath,
      optionsPage,
      source,
      installedAt: Date.now(),
    };
  }

  public async installUnpackedFromPath(dirPath: string): Promise<ExtensionRecord> {
    const rec = this.parseManifestRecord(dirPath, 'unpacked');
    this.records.set(rec.id, rec);
    this.db.upsertExtension(rec);

    for (const ses of this.attachedSessions) {
      await this.loadIntoSession(rec, ses);
    }
    this.onChanged();
    return rec;
  }

  public async installCrxFromPath(crxPath: string): Promise<ExtensionRecord> {
    const destDir = join(this.storageDir, `crx-${Date.now()}`);
    unpackCrxFile(crxPath, destDir);
    const rec = this.parseManifestRecord(destDir, 'crx');
    this.records.set(rec.id, rec);
    this.db.upsertExtension(rec);

    for (const ses of this.attachedSessions) {
      await this.loadIntoSession(rec, ses);
    }
    this.onChanged();
    return rec;
  }

  public async pickAndInstallUnpacked(): Promise<ExtensionRecord | null> {
    const res = await dialog.showOpenDialog({
      title: 'Chọn thư mục Chrome Extension (Unpacked)',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return this.installUnpackedFromPath(res.filePaths[0]);
  }

  public async pickAndInstallCrx(): Promise<ExtensionRecord | null> {
    const res = await dialog.showOpenDialog({
      title: 'Chọn tệp Chrome Extension (.crx hoặc .zip)',
      filters: [{ name: 'Chrome Extension', extensions: ['crx', 'zip'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return this.installCrxFromPath(res.filePaths[0]);
  }

  public async toggle(id: string): Promise<ExtensionRecord | null> {
    const rec = this.records.get(id);
    if (!rec) return null;
    rec.enabled = !rec.enabled;
    this.db.upsertExtension(rec);

    if (rec.enabled) {
      for (const ses of this.attachedSessions) {
        await this.loadIntoSession(rec, ses);
      }
    } else {
      this.unloadFromAllSessions(rec.id);
      rec.electronId = null;
    }

    this.onChanged();
    return rec;
  }

  public remove(id: string): void {
    const rec = this.records.get(id);
    if (!rec) return;
    this.unloadFromAllSessions(id);
    this.records.delete(id);
    this.db.removeExtension(id);

    // Clean up extracted CRX files we own
    if (rec.source === 'crx' && rec.path.startsWith(this.storageDir)) {
      try {
        rmSync(rec.path, { recursive: true, force: true });
      } catch {
        // Ignore locked files
      }
    }
    this.onChanged();
  }

  public openPopup(id: string, partition: string): boolean {
    const rec = this.records.get(id);
    if (!rec || !rec.enabled) return false;
    const ses = session.fromPartition(partition);
    const electronId = this.loadedIds.get(id)?.get(ses) ?? rec.electronId;
    const relPage = rec.popupPath ?? rec.optionsPage;
    if (!electronId || !relPage) return false;

    const cleanRel = relPage.replace(/^\/+/, '');
    const popupUrl = `chrome-extension://${electronId}/${cleanRel}`;

    if (this.popupWindow && !this.popupWindow.isDestroyed()) {
      this.popupWindow.close();
    }

    this.popupWindow = new BrowserWindow({
      width: 400,
      height: 540,
      title: rec.name,
      autoHideMenuBar: true,
      backgroundColor: '#182028',
      webPreferences: {
        partition,
        contextIsolation: true,
        sandbox: true,
      },
    });
    void this.popupWindow.loadURL(popupUrl);
    this.popupWindow.on('closed', () => {
      this.popupWindow = null;
    });
    return true;
  }
}
