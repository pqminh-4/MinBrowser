import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { extname, isAbsolute, join, resolve, sep } from 'node:path';
import {
  BrowserWindow,
  dialog,
  screen,
  session,
  shell,
  type BaseWindow,
  type Rectangle,
  type Session,
} from 'electron';
import type { ExtensionPopupAnchor, ExtensionRecord } from '@minbrowser/shared';
import type { MinDatabase } from '../storage/Database';
import { unpackCrxFile } from './CrxUnpacker';

const MIN_POPUP_W = 300;
const MAX_POPUP_W = 800;
const MIN_POPUP_H = 180;
const MAX_POPUP_H = 600;
const DEFAULT_POPUP_W = 380;
const DEFAULT_POPUP_H = 480;

/**
 * Computes screen bounds for an extension dropdown anchored directly below the clicked toolbar button,
 * right-aligned to the icon and strictly clamped inside the display's `workArea`.
 */
export function computeAnchoredPopupBounds(
  anchorScreen: Rectangle,
  popupWidth: number,
  popupHeight: number,
  workArea: Rectangle,
): Rectangle {
  const w = Math.max(MIN_POPUP_W, Math.min(MAX_POPUP_W, Math.round(popupWidth)));
  const h = Math.max(MIN_POPUP_H, Math.min(MAX_POPUP_H, Math.round(popupHeight)));
  const margin = 8;

  // Prefer right-aligned below the extension icon (standard Chrome/Edge toolbar behavior)
  let x = Math.round(anchorScreen.x + anchorScreen.width - w);
  let y = Math.round(anchorScreen.y + anchorScreen.height + 6);

  if (x < workArea.x + margin) x = workArea.x + margin;
  if (x + w > workArea.x + workArea.width - margin) {
    x = Math.max(workArea.x + margin, workArea.x + workArea.width - w - margin);
  }
  if (y + h > workArea.y + workArea.height - margin) {
    // Flip above anchor if there's not enough room below, else clamp inside workArea
    const aboveY = Math.round(anchorScreen.y - h - 6);
    y = aboveY >= workArea.y + margin ? aboveY : Math.max(workArea.y + margin, workArea.y + workArea.height - h - margin);
  }

  return { x, y, width: w, height: h };
}

interface RawManifest {
  manifest_version?: number;
  name?: string;
  version?: string;
  description?: string;
  default_locale?: string;
  permissions?: string[];
  host_permissions?: string[];
  icons?: Record<string, string>;
  action?: { default_popup?: string; default_icon?: string | Record<string, string> };
  browser_action?: { default_popup?: string; default_icon?: string | Record<string, string> };
  options_page?: string;
  options_ui?: { page?: string };
}

/**
 * Resolves an extension asset path (such as an icon) strictly within `extDir`.
 * Returns null if the relative path escapes `extDir`.
 */
export function resolveExtensionAssetPath(extDir: string, relPath: string): string | null {
  if (!relPath || relPath.includes('\0')) return null;
  const cleaned = relPath.replace(/^([/\\])+/, '');
  if (!cleaned || isAbsolute(cleaned) || /^[a-zA-Z]:/.test(cleaned)) return null;

  const rootAbs = resolve(extDir);
  const full = resolve(rootAbs, cleaned);
  if (!full.startsWith(rootAbs + sep)) return null;
  return full;
}

/**
 * Resolves Chrome extension `__MSG_<key>__` placeholders from `_locales/<locale>/messages.json`.
 */
export function resolveManifestI18nString(
  extDir: string,
  value: string | undefined,
  defaultLocale?: string,
): string {
  if (!value) return '';
  const match = /^__MSG_([A-Za-z0-9_@]+)__$/.exec(value.trim());
  if (!match) return value;

  const key = match[1];
  const localesDir = join(extDir, '_locales');
  if (!existsSync(localesDir)) return '';

  const candidates: string[] = [];
  if (defaultLocale) candidates.push(defaultLocale);
  candidates.push('en', 'en_US', 'vi');
  try {
    for (const dir of readdirSync(localesDir)) {
      if (!candidates.includes(dir)) candidates.push(dir);
    }
  } catch {
    // Ignore
  }

  for (const loc of candidates) {
    const msgPath = resolveExtensionAssetPath(extDir, `_locales/${loc}/messages.json`);
    if (!msgPath || !existsSync(msgPath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(msgPath, 'utf-8')) as Record<string, { message?: string }>;
      const direct = parsed[key]?.message;
      if (direct) return direct;
      const lowerKey = key.toLowerCase();
      for (const [k, v] of Object.entries(parsed)) {
        if (k.toLowerCase() === lowerKey && v?.message) return v.message;
      }
    } catch {
      // Try next locale
    }
  }

  return '';
}

export function readIconAsDataUrl(extDir: string, manifest: RawManifest): string | null {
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
    const full = resolveExtensionAssetPath(extDir, rel);
    if (!full || !existsSync(full)) continue;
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
  private attachedSessions = new Map<Session, boolean>(); // session -> isIncognito
  // Maps our record.id -> Map<Session, electronExtensionId>
  private loadedIds = new Map<string, Map<Session, string>>();
  private popupWindow: BrowserWindow | null = null;
  private activePopupExtId: string | null = null;
  private lastPopupOpenedAt = 0;
  private popupParentCleanup: (() => void) | null = null;
  private pendingOps = new Set<string>();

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

  public list(forIncognito = false): ExtensionRecord[] {
    const all = [...this.records.values()].sort((a, b) => b.installedAt - a.installedAt);
    return forIncognito ? all.filter((e) => e.allowInIncognito) : all;
  }

  public async attachToSession(ses: Session, isIncognito = false): Promise<void> {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.set(ses, isIncognito);

    for (const rec of this.records.values()) {
      if (rec.enabled && (!isIncognito || rec.allowInIncognito)) {
        await this.loadIntoSession(rec, ses);
      }
    }
  }

  public detachSession(ses: Session): void {
    if (!this.attachedSessions.has(ses)) return;
    this.attachedSessions.delete(ses);
    for (const perSession of this.loadedIds.values()) {
      const electronId = perSession.get(ses);
      if (electronId) {
        try {
          ses.extensions.removeExtension(electronId);
        } catch {
          // Ignore if session already disposed
        }
        perSession.delete(ses);
      }
    }
  }

  private async loadIntoSession(rec: ExtensionRecord, ses: Session): Promise<void> {
    if (!existsSync(join(rec.path, 'manifest.json'))) return;
    try {
      const loaded = await ses.extensions.loadExtension(rec.path, {
        allowFileAccess: Boolean(rec.allowFileAccess),
      });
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

  private parseManifestRecord(
    dirPath: string,
    source: 'unpacked' | 'crx',
    existing?: Partial<ExtensionRecord>,
  ): ExtensionRecord {
    const manifestPath = join(dirPath, 'manifest.json');
    if (!existsSync(manifestPath)) {
      throw new Error('Invalid extension folder: manifest.json not found');
    }
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as RawManifest;
    const resolvedName = resolveManifestI18nString(dirPath, manifest.name, manifest.default_locale);
    const name = resolvedName || dirPath.split(/[\\/]/).pop() || 'Extension';
    const description = resolveManifestI18nString(dirPath, manifest.description, manifest.default_locale);
    const popupPath = manifest.action?.default_popup ?? manifest.browser_action?.default_popup ?? null;
    const optionsPage = manifest.options_page ?? manifest.options_ui?.page ?? null;

    return {
      id: existing?.id ?? `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      electronId: existing?.electronId ?? null,
      name,
      version: manifest.version ?? '1.0.0',
      description,
      path: dirPath,
      enabled: existing?.enabled ?? true,
      allowFileAccess: existing?.allowFileAccess ?? false,
      allowInIncognito: existing?.allowInIncognito ?? false,
      manifestVersion: Number(manifest.manifest_version) || 2,
      permissions: Array.isArray(manifest.permissions) ? manifest.permissions.map(String) : [],
      hostPermissions: Array.isArray(manifest.host_permissions) ? manifest.host_permissions.map(String) : [],
      iconDataUrl: readIconAsDataUrl(dirPath, manifest),
      popupPath,
      optionsPage,
      source,
      installedAt: existing?.installedAt ?? Date.now(),
    };
  }

  private async syncExtensionAcrossSessions(rec: ExtensionRecord): Promise<void> {
    this.unloadFromAllSessions(rec.id);
    rec.electronId = null;
    if (!rec.enabled) return;

    for (const [ses, isIncognito] of this.attachedSessions.entries()) {
      if (!isIncognito || rec.allowInIncognito) {
        await this.loadIntoSession(rec, ses);
      }
    }
  }

  public async installUnpackedFromPath(dirPath: string): Promise<ExtensionRecord> {
    const normalizedPath = resolve(dirPath);
    const existing = [...this.records.values()].find((r) => resolve(r.path) === normalizedPath);
    if (existing) {
      throw new Error(`Extension already installed from: ${normalizedPath}`);
    }

    const rec = this.parseManifestRecord(normalizedPath, 'unpacked');
    // Persist to DB BEFORE mutating in-memory map so UNIQUE constraint errors leave memory clean
    this.db.upsertExtension(rec);
    this.records.set(rec.id, rec);

    await this.syncExtensionAcrossSessions(rec);
    this.onChanged();
    return rec;
  }

  public async installCrxFromPath(crxPath: string): Promise<ExtensionRecord> {
    const destDir = join(this.storageDir, `crx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    try {
      unpackCrxFile(crxPath, destDir);
      const rec = this.parseManifestRecord(destDir, 'crx');
      this.db.upsertExtension(rec);
      this.records.set(rec.id, rec);

      await this.syncExtensionAcrossSessions(rec);
      this.onChanged();
      return rec;
    } catch (err) {
      try {
        rmSync(destDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup failure
      }
      throw err;
    }
  }

  public async pickAndInstallUnpacked(): Promise<ExtensionRecord | null> {
    const res = await dialog.showOpenDialog({
      title: 'Select Chrome Extension Folder (Unpacked)',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return this.installUnpackedFromPath(res.filePaths[0]);
  }

  public async pickAndInstallCrx(): Promise<ExtensionRecord | null> {
    const res = await dialog.showOpenDialog({
      title: 'Select Chrome Extension Package (.crx / .zip)',
      filters: [{ name: 'Chrome Extension', extensions: ['crx', 'zip'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return this.installCrxFromPath(res.filePaths[0]);
  }

  public async toggle(id: string): Promise<ExtensionRecord | null> {
    if (this.pendingOps.has(id)) return this.records.get(id) ?? null;
    const rec = this.records.get(id);
    if (!rec) return null;

    this.pendingOps.add(id);
    try {
      rec.enabled = !rec.enabled;
      this.db.upsertExtension(rec);
      await this.syncExtensionAcrossSessions(rec);
      this.onChanged();
      return rec;
    } finally {
      this.pendingOps.delete(id);
    }
  }

  public async updateFlags(
    id: string,
    patch: { allowFileAccess?: boolean; allowInIncognito?: boolean },
  ): Promise<ExtensionRecord | null> {
    if (this.pendingOps.has(id)) return this.records.get(id) ?? null;
    const rec = this.records.get(id);
    if (!rec) return null;

    this.pendingOps.add(id);
    try {
      if (typeof patch.allowFileAccess === 'boolean') rec.allowFileAccess = patch.allowFileAccess;
      if (typeof patch.allowInIncognito === 'boolean') rec.allowInIncognito = patch.allowInIncognito;
      this.db.upsertExtension(rec);
      await this.syncExtensionAcrossSessions(rec);
      this.onChanged();
      return rec;
    } finally {
      this.pendingOps.delete(id);
    }
  }

  public async reload(id: string): Promise<ExtensionRecord | null> {
    if (this.pendingOps.has(id)) return this.records.get(id) ?? null;
    const rec = this.records.get(id);
    if (!rec || !existsSync(join(rec.path, 'manifest.json'))) return null;

    this.pendingOps.add(id);
    try {
      const refreshed = this.parseManifestRecord(rec.path, rec.source, rec);
      this.db.upsertExtension(refreshed);
      this.records.set(refreshed.id, refreshed);
      await this.syncExtensionAcrossSessions(refreshed);
      this.onChanged();
      return refreshed;
    } finally {
      this.pendingOps.delete(id);
    }
  }

  public remove(id: string): void {
    const rec = this.records.get(id);
    if (!rec) return;
    this.unloadFromAllSessions(id);
    this.records.delete(id);
    this.db.removeExtension(id);

    // Clean up extracted CRX files we own
    const rootAbs = resolve(this.storageDir);
    const recAbs = resolve(rec.path);
    if (rec.source === 'crx' && recAbs.startsWith(rootAbs + sep)) {
      try {
        rmSync(recAbs, { recursive: true, force: true });
      } catch {
        // Ignore locked files
      }
    }
    this.onChanged();
  }

  public openFolder(id: string): boolean {
    const rec = this.records.get(id);
    if (!rec || !existsSync(rec.path)) return false;
    void shell.openPath(rec.path);
    return true;
  }

  public closePopup(): void {
    if (this.popupParentCleanup) {
      this.popupParentCleanup();
      this.popupParentCleanup = null;
    }
    this.activePopupExtId = null;
    if (this.popupWindow && !this.popupWindow.isDestroyed()) {
      this.popupWindow.close();
    }
    this.popupWindow = null;
  }

  public openPopup(
    id: string,
    partition: string,
    options?: {
      parentWindow?: BaseWindow;
      anchor?: ExtensionPopupAnchor;
      onOpenUrl?: (url: string) => void;
    },
  ): boolean {
    // Toggle behavior: clicking the currently open extension icon closes the dropdown
    if (this.activePopupExtId === id && this.popupWindow && !this.popupWindow.isDestroyed()) {
      this.closePopup();
      return false;
    }

    const rec = this.records.get(id);
    if (!rec || !rec.enabled) return false;
    const ses = session.fromPartition(partition);
    const electronId = this.loadedIds.get(id)?.get(ses) ?? rec.electronId;
    const relPage = rec.popupPath ?? rec.optionsPage;
    if (!electronId || !relPage) return false;

    const cleanRel = relPage.replace(/^\/+/, '');
    const targetUrl = `chrome-extension://${electronId}/${cleanRel}`;

    this.closePopup();

    const parentWin = options?.parentWindow && !options.parentWindow.isDestroyed() ? options.parentWindow : undefined;
    let anchorScreen: Rectangle;
    if (parentWin && options?.anchor) {
      const cb = parentWin.getContentBounds();
      anchorScreen = {
        x: Math.round(cb.x + options.anchor.x),
        y: Math.round(cb.y + options.anchor.y),
        width: Math.max(1, Math.round(options.anchor.width)),
        height: Math.max(1, Math.round(options.anchor.height)),
      };
    } else if (parentWin) {
      const cb = parentWin.getContentBounds();
      anchorScreen = { x: cb.x + cb.width - 140, y: cb.y + 44, width: 28, height: 28 };
    } else {
      const cur = screen.getCursorScreenPoint();
      anchorScreen = { x: cur.x - 14, y: cur.y, width: 28, height: 28 };
    }

    const display = screen.getDisplayNearestPoint({ x: anchorScreen.x, y: anchorScreen.y });
    const initialBounds = computeAnchoredPopupBounds(
      anchorScreen,
      DEFAULT_POPUP_W,
      DEFAULT_POPUP_H,
      display.workArea,
    );

    const popup = new BrowserWindow({
      ...initialBounds,
      parent: parentWin,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: true,
      roundedCorners: true,
      show: false,
      backgroundColor: '#182028',
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    this.popupWindow = popup;
    this.activePopupExtId = id;
    this.lastPopupOpenedAt = Date.now();

    // Open links clicked inside the extension popup as tabs in the parent browser window
    popup.webContents.setWindowOpenHandler(({ url }) => {
      if (url && (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('chrome-extension://'))) {
        options?.onOpenUrl?.(url);
        this.closePopup();
      }
      return { action: 'deny' };
    });

    // Close smoothly on Escape key inside extension popup
    popup.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        this.closePopup();
      }
    });

    // Measure true extension DOM size and snap smoothly below icon before revealing
    const fitToContent = async () => {
      if (popup.isDestroyed() || popup.webContents.isDestroyed()) return;
      try {
        const dims = (await popup.webContents.executeJavaScript(`(() => {
          const doc = document.documentElement;
          const body = document.body;
          const w = Math.max(
            body ? body.scrollWidth : 0,
            body ? body.offsetWidth : 0,
            doc ? doc.scrollWidth : 0,
          );
          const h = Math.max(
            body ? body.scrollHeight : 0,
            body ? body.offsetHeight : 0,
            doc ? doc.scrollHeight : 0,
          );
          return { w, h };
        })()`)) as { w: number; h: number };

        if (!popup.isDestroyed() && dims && dims.w > 40 && dims.h > 40) {
          const nextBounds = computeAnchoredPopupBounds(
            anchorScreen,
            Math.max(MIN_POPUP_W, dims.w + 2),
            Math.max(MIN_POPUP_H, dims.h + 2),
            display.workArea,
          );
          popup.setBounds(nextBounds);
        }
      } catch {
        // Keep initial bounds if page script inspection is blocked
      }
    };

    popup.webContents.once('did-finish-load', () => {
      void (async () => {
        await fitToContent();
        if (!popup.isDestroyed()) {
          this.lastPopupOpenedAt = Date.now();
          popup.show();
          popup.focus();
          // Re-measure briefly after async React/Vue hydration inside extension popups
          setTimeout(() => void fitToContent(), 180);
        }
      })();
    });

    popup.on('blur', () => {
      if (Date.now() - this.lastPopupOpenedAt < 180) return;
      this.closePopup();
    });

    if (parentWin) {
      const dismissOnParentChange = () => this.closePopup();
      parentWin.on('move', dismissOnParentChange);
      parentWin.on('resize', dismissOnParentChange);
      parentWin.on('minimize', dismissOnParentChange);
      this.popupParentCleanup = () => {
        if (!parentWin.isDestroyed()) {
          parentWin.removeListener('move', dismissOnParentChange);
          parentWin.removeListener('resize', dismissOnParentChange);
          parentWin.removeListener('minimize', dismissOnParentChange);
        }
      };
    }

    popup.on('closed', () => {
      if (this.popupParentCleanup) {
        this.popupParentCleanup();
        this.popupParentCleanup = null;
      }
      if (this.popupWindow === popup) {
        this.popupWindow = null;
        this.activePopupExtId = null;
      }
    });

    void popup.loadURL(targetUrl).catch(() => {
      this.closePopup();
    });
    return true;
  }

  public openOptions(id: string, partition: string, onOpenTab?: (url: string) => void): boolean {
    const rec = this.records.get(id);
    if (!rec || !rec.enabled) return false;
    const ses = session.fromPartition(partition);
    const electronId = this.loadedIds.get(id)?.get(ses) ?? rec.electronId;
    if (!electronId || !rec.optionsPage) return false;

    const cleanRel = rec.optionsPage.replace(/^\/+/, '');
    const targetUrl = `chrome-extension://${electronId}/${cleanRel}`;

    if (onOpenTab) {
      onOpenTab(targetUrl);
      return true;
    }

    const win = new BrowserWindow({
      width: 800,
      height: 620,
      title: `${rec.name} — Options`,
      autoHideMenuBar: true,
      backgroundColor: '#182028',
      webPreferences: { partition, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    void win.loadURL(targetUrl);
    return true;
  }
}
