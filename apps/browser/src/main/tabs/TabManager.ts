import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, clipboard, dialog, nativeTheme, screen, session, WebContentsView } from 'electron';
import {
  DEFAULT_WEB_PANELS,
  evaluateOmniboxSmartQuery,
  extractHostname,
  IPC,
  resolveOmniboxInput,
  SEARCH_ENGINES,
  type AiProviderId,
  type BrowserSettings,
  type BrowserSnapshot,
  type EcoStats,
  type EcoUpdatePayload,
  type FindInPageState,
  type Locale,
  type MediaSummary,
  type OmniboxSuggestion,
  type PeekPreviewState,
  type RecentlyClosedTabItem,
  type SiteInfoSnapshot,
  type TabGroup,
  type TabState,
  type TaskManagerRow,
  type ThemePreset,
  type WebPanelItem,
  type Workspace,
} from '@minbrowser/shared';
import type { DownloadManager } from '../downloads/DownloadManager';
import type { WidevineManager } from '../drm/WidevineManager';
import type { ExtensionManager } from '../extensions/ExtensionManager';
import { AiSidebarManager, type AiQuickAction } from '../features/AiSidebarManager';
import { translateSingleText } from '../features/PageTranslator';
import { buildToggleSmartDarkScript } from '../features/SmartDarkMode';
import { buildWebPageContextMenu } from '../menu/ContextMenuBuilder';
import type { ContextMenuManager } from '../menu/ContextMenuManager';
import type { PermissionManager } from '../permissions/PermissionManager';
import { attachMinProtocolToSession } from '../protocol/MinProtocol';
import { ForgetfulBrowsingManager } from '../shield/ForgetfulBrowsing';
import type { ShieldManager } from '../shield/ShieldManager';
import type { MinDatabase, PersistedSessionTab } from '../storage/Database';
import type { PasswordVault } from '../vault/PasswordVault';
import { computeEcoStats, selectTabsToHibernate } from './AdaptiveEcoEngine';

interface LiveViewRecord {
  view: WebContentsView;
  isInternal: boolean;
}

const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0];

const THEME_CANVAS_COLORS: Record<ThemePreset, { dark: string; light: string }> = {
  'adaptive-mica': { dark: '#1a2130', light: '#f9fbff' },
  'quiet-architectural': { dark: '#172122', light: '#f9fdfb' },
  'warm-editorial': { dark: '#211c18', light: '#fdfaf5' },
  'swiss-industrial': { dark: '#1f1f1d', light: '#ffffff' },
};

export function resolveThemeCanvasHex(settings: BrowserSettings, isIncognito = false): string {
  if (isIncognito) return '#101215';
  const isLight =
    settings.colorMode === 'light' ||
    (settings.colorMode === 'system' && !nativeTheme.shouldUseDarkColors);
  const pair = THEME_CANVAS_COLORS[settings.themePreset] ?? THEME_CANVAS_COLORS['adaptive-mica'];
  return isLight ? pair.light : pair.dark;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildErrorPageDataUrl(
  failedUrl: string,
  errorCode: number | string,
  errorDescription: string,
  locale: Locale,
  colorMode: 'dark' | 'light' = 'dark',
): string {
  const isVi = locale === 'vi';
  const isCrash = errorCode === 'CRASH';
  const title = isCrash
    ? isVi
      ? 'Tab này gặp sự cố ngoài ý muốn'
      : 'This tab ran into a problem'
    : isVi
      ? 'Không thể tải trang này'
      : 'This page could not be loaded';
  const retryText = isVi ? 'Thử tải lại' : 'Retry';
  const backText = isVi ? 'Quay lại' : 'Go Back';
  const waybackText = isVi ? 'Xem bản lưu Wayback Machine' : 'Check Wayback Machine';
  const safeUrl = escapeHtml(failedUrl);
  const safeDesc = escapeHtml(errorDescription || 'ERR_FAILED');
  const waybackUrl = escapeHtml(`https://web.archive.org/web/*/${failedUrl}`);
  const isLight = colorMode === 'light';
  const bg = isLight ? '#f9fbff' : '#1a2130';
  const cardBg = isLight ? '#ffffff' : '#252e42';
  const cardBorder = isLight ? 'rgba(30,58,110,0.14)' : 'rgba(186,208,245,0.14)';
  const fg = isLight ? '#141c2c' : '#f1f5fc';
  const muted = isLight ? '#4e5d75' : '#aebbd0';
  const codeBg = isLight ? 'rgba(30,58,110,0.06)' : 'rgba(255,255,255,0.07)';
  const codeFg = isLight ? '#b05318' : '#f5b942';
  const btnBg = isLight ? '#2563eb' : 'rgba(91,156,246,0.22)';
  const btnFg = isLight ? '#ffffff' : '#f1f5fc';
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${title}</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:${bg};color:${fg};font-family:'Segoe UI Variable Text',system-ui,sans-serif;padding:24px;}
  .card{max-width:560px;width:100%;padding:28px;border-radius:12px;background:${cardBg};border:1px solid ${cardBorder};}
  h1{margin:0 0 10px;font-size:20px;font-weight:600;line-height:1.32;}
  p{margin:0 0 14px;color:${muted};font-size:13.5px;line-height:1.5;word-break:break-word;}
  code{display:inline-block;padding:3px 8px;border-radius:6px;background:${codeBg};color:${codeFg};font-family:Consolas,monospace;font-size:12px;margin-bottom:18px;}
  .row{display:flex;gap:10px;flex-wrap:wrap;}
  a,button{height:34px;padding:0 14px;border-radius:8px;border:1px solid rgba(91,156,246,0.45);background:${btnBg};color:${btnFg};font:500 13px inherit;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;}
  a.sec,button.sec{border-color:${cardBorder};background:transparent;color:${muted};}
</style></head><body><div class="card">
  <h1>${title}</h1>
  <p>${safeUrl}</p>
  <code>${safeDesc} (${escapeHtml(String(errorCode))})</code>
  <div class="row">
    <a href="${safeUrl}">${retryText}</a>
    <a class="sec" href="${waybackUrl}">${waybackText}</a>
    <button class="sec" onclick="history.back()">${backText}</button>
  </div>
</div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

export interface TabManagerDeps {
  windowId: string;
  db: MinDatabase;
  shield: ShieldManager;
  downloads: DownloadManager;
  permissions: PermissionManager;
  extensions: ExtensionManager;
  widevine: WidevineManager;
  vault: PasswordVault;
  contextMenu: ContextMenuManager;
  forgetful?: ForgetfulBrowsingManager;
  onOpenIncognitoUrl: (url: string) => void;
  onCaptureScreenshot: (mode: 'visible' | 'fullpage') => void;
  onShowQrCode?: () => void;
  isIncognito: boolean;
  isGuest?: boolean;
  profileId?: string;
  profileName?: string;
  profileColor?: string;
  restoreSession?: boolean;
  preloadDir: string;
  rendererOutDir: string;
  onChanged: () => void;
  onEcoUpdated?: (payload: EcoUpdatePayload) => void;
  isWindowMinimized?: () => boolean;
  getProtectedPids?: () => Set<number>;
  onLayoutNeeded: () => void;
}

export class TabManager {
  public readonly windowId: string;
  private readonly db: MinDatabase;
  private readonly shield: ShieldManager;
  private readonly downloads: DownloadManager;
  private readonly permissions: PermissionManager;
  private readonly extensions: ExtensionManager;
  private readonly widevine: WidevineManager;
  private readonly vault: PasswordVault;
  private readonly contextMenu: ContextMenuManager;
  private readonly onOpenIncognitoUrl: (url: string) => void;
  private readonly onCaptureScreenshot: (mode: 'visible' | 'fullpage') => void;
  private readonly onShowQrCode?: () => void;
  public readonly isIncognito: boolean;
  public readonly isGuest: boolean;
  public readonly profileId: string;
  public profileName: string;
  public profileColor: string;
  private readonly restoreSessionEnabled: boolean;
  private readonly incognitoPartition: string;
  private readonly preloadDir: string;
  private readonly rendererOutDir: string;
  private readonly onChanged: () => void;
  private readonly onEcoUpdated?: (payload: EcoUpdatePayload) => void;
  private readonly isWindowMinimized?: () => boolean;
  private readonly getProtectedPids?: () => Set<number>;
  private readonly onLayoutNeeded: () => void;
  private readonly forgetful: ForgetfulBrowsingManager;
  private readonly ownsForgetful: boolean;
  private readonly aiSidebar: AiSidebarManager;
  private tabThumbnails = new Map<string, string>();
  private tabCerts = new Map<string, { issuer: string | null; validTo: number | null }>();
  private hostCerts = new Map<string, { issuer: string | null; validTo: number | null }>();
  private certHookedSessions = new WeakSet<Electron.Session>();
  private faviconFetching = new Set<string>();
  private disposed = false;

  private settings: BrowserSettings;
  private workspaces: Workspace[];
  private activeWorkspaceId: string;
  private tabGroups: TabGroup[] = [];
  private tabs: TabState[] = [];
  private activeTabId: string | null = null;
  private splitTabId: string | null = null;
  private splitRatio = 0.5;
  private activeWebPanelId: string | null = null;
  private webPanels: WebPanelItem[] = [...DEFAULT_WEB_PANELS];

  private peekView: WebContentsView | null = null;
  private peekState: PeekPreviewState = { open: false, url: '', title: '', isLoading: false };

  private findState: FindInPageState = {
    open: false,
    query: '',
    activeMatchOrdinal: 0,
    matches: 0,
    matchCase: false,
  };

  private liveViews = new Map<string, LiveViewRecord>();
  private webPanelViews = new Map<string, WebContentsView>();
  private hibernatedSavedKB = new Map<string, number>();
  private restoringScrollTabs = new Set<string>();
  private virtualBackToNewTab = new Set<string>();
  private lastMediaTabId: string | null = null;
  private closedStack: RecentlyClosedTabItem[] = [];

  private ecoStats: EcoStats = {
    totalMemoryMB: 0,
    shellMemoryMB: 0,
    activeRendererCount: 0,
    hibernatedTabCount: 0,
    estimatedSavedMB: 0,
  };

  private ecoCheckInterval: NodeJS.Timeout | null = null;
  private metricsInterval: NodeJS.Timeout | null = null;
  private initialMetricsTimer: NodeJS.Timeout | null = null;
  private persistTimer: NodeJS.Timeout | null = null;

  constructor(deps: TabManagerDeps) {
    this.windowId = deps.windowId;
    this.db = deps.db;
    this.shield = deps.shield;
    this.downloads = deps.downloads;
    this.permissions = deps.permissions;
    this.extensions = deps.extensions;
    this.widevine = deps.widevine;
    this.vault = deps.vault;
    this.contextMenu = deps.contextMenu;
    this.onOpenIncognitoUrl = deps.onOpenIncognitoUrl;
    this.onCaptureScreenshot = deps.onCaptureScreenshot;
    this.onShowQrCode = deps.onShowQrCode;
    this.isIncognito = deps.isIncognito;
    this.isGuest = Boolean(deps.isGuest);
    this.profileId = deps.profileId ?? 'default';
    this.profileName = deps.profileName ?? 'Default';
    this.profileColor = deps.profileColor ?? '#7DA6B8';
    this.restoreSessionEnabled = deps.restoreSession !== false && !deps.isIncognito && !this.isGuest;
    this.incognitoPartition = `incognito-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.preloadDir = deps.preloadDir;
    this.rendererOutDir = deps.rendererOutDir;
    this.onChanged = deps.onChanged;
    this.onEcoUpdated = deps.onEcoUpdated;
    this.isWindowMinimized = deps.isWindowMinimized;
    this.getProtectedPids = deps.getProtectedPids;
    this.onLayoutNeeded = deps.onLayoutNeeded;

    if (deps.forgetful) {
      this.forgetful = deps.forgetful;
      this.ownsForgetful = false;
    } else {
      this.ownsForgetful = true;
      this.forgetful = new ForgetfulBrowsingManager({
        isForgetfulDomain: (domain) => this.shield.isForgetfulForDomain(domain),
        clearOriginStorage: async (ses, origin) => {
          await ses.clearStorageData({
            origin,
            storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'],
          });
        },
      });
    }

    this.settings = this.db.getSettings();

    this.aiSidebar = new AiSidebarManager({
      preloadDir: this.preloadDir,
      partition: this.isIncognito || this.isGuest ? this.incognitoPartition : 'persist:min-ai-assistant',
      getBackgroundColor: () => resolveThemeCanvasHex(this.settings, this.isIncognito),
      shield: this.shield,
      permissions: this.permissions,
      attachPopupsAndMenu: (wc) => this.attachSharedContextMenuAndPopups(wc, {}),
      onChanged: this.onChanged,
      onLayoutNeeded: this.onLayoutNeeded,
    });

    this.webPanels = this.db.getWebPanels();
    this.workspaces = this.isIncognito
      ? [
          {
            id: 'ws-incognito',
            name: this.settings.locale === 'vi' ? 'Ẩn danh' : 'Incognito',
            icon: 'globe',
            accentColor: '#8E99A8',
            partition: this.incognitoPartition,
            sortOrder: 0,
          },
        ]
      : this.db.getWorkspaces();
    this.activeWorkspaceId = this.workspaces[0]?.id ?? 'ws-work';
    this.tabGroups = this.isIncognito ? [] : this.db.getTabGroups();

    this.restorePreviousSessionOrBootstrap();
    this.startEcoWatchdogs();
  }

  public getSettings(): BrowserSettings {
    return this.settings;
  }

  public updateProfileIdentity(name: string, color: string): void {
    if (name.trim()) this.profileName = name.trim();
    if (color) this.profileColor = color;
    this.onChanged();
  }

  public syncSettingsFromShared(next: BrowserSettings): void {
    const prevFp = this.settings.shieldFingerprintLevel;
    const prevSpell = JSON.stringify(this.settings.spellcheckLanguages);
    this.settings = next;
    if (prevFp !== next.shieldFingerprintLevel) {
      this.applyWebRtcPolicyToAllViews();
    }
    if (prevSpell !== JSON.stringify(next.spellcheckLanguages)) {
      this.applySpellcheckToAllSessions();
    }
    this.onLayoutNeeded();
    this.onChanged();
  }

  public syncWebPanelsFromDb(): void {
    this.webPanels = this.db.getWebPanels();
    if (this.activeWebPanelId && !this.webPanels.some((p) => p.id === this.activeWebPanelId)) {
      this.activeWebPanelId = null;
      this.onLayoutNeeded();
    }
    this.onChanged();
  }

  public updateSettings(patch: Partial<BrowserSettings>): BrowserSettings {
    const prevFp = this.settings.shieldFingerprintLevel;
    const prevSpell = JSON.stringify(this.settings.spellcheckLanguages);
    this.settings = { ...this.settings, ...patch };
    this.db.saveSettings(this.settings);
    if (prevFp !== this.settings.shieldFingerprintLevel) {
      this.applyWebRtcPolicyToAllViews();
    }
    if (prevSpell !== JSON.stringify(this.settings.spellcheckLanguages)) {
      this.applySpellcheckToAllSessions();
    }
    this.onLayoutNeeded();
    this.onChanged();
    return this.settings;
  }

  private applyWebRtcPolicy(wc: Electron.WebContents): void {
    if (wc.isDestroyed()) return;
    try {
      const policy =
        this.settings.shieldEnabled && this.settings.shieldFingerprintLevel === 'strict'
          ? 'disable_non_proxied_udp'
          : 'default';
      wc.setWebRTCIPHandlingPolicy(policy);
    } catch {
      // Ignore on unsupported Electron builds
    }
  }

  private applyWebRtcPolicyToAllViews(): void {
    for (const rec of this.liveViews.values()) {
      if (!rec.isInternal) this.applyWebRtcPolicy(rec.view.webContents);
    }
  }

  private applySpellcheckLanguages(ses: Electron.Session): void {
    try {
      const langs =
        Array.isArray(this.settings.spellcheckLanguages) && this.settings.spellcheckLanguages.length > 0
          ? this.settings.spellcheckLanguages
          : ['vi', 'en-US'];
      if (typeof ses.setSpellCheckerLanguages === 'function') {
        const available = new Set(ses.availableSpellCheckerLanguages ?? []);
        const filtered = available.size > 0 ? langs.filter((l) => available.has(l)) : langs;
        if (filtered.length > 0) ses.setSpellCheckerLanguages(filtered);
      }
    } catch {
      // Ignore unsupported locale errors
    }
  }

  private applySpellcheckToAllSessions(): void {
    const parts = new Set<string>(this.workspaces.map((w) => w.partition));
    for (const p of parts) {
      this.applySpellcheckLanguages(session.fromPartition(p));
    }
  }

  private attachCertCapture(ses: Electron.Session): void {
    if (this.certHookedSessions.has(ses)) return;
    this.certHookedSessions.add(ses);
    try {
      ses.setCertificateVerifyProc((req, callback) => {
        if (req.hostname && req.certificate) {
          const issuer = req.certificate.issuerName || req.certificate.issuer?.commonName || null;
          const validTo =
            typeof req.certificate.validExpiry === 'number' && req.certificate.validExpiry > 0
              ? req.certificate.validExpiry * 1000
              : null;
          this.hostCerts.set(req.hostname.toLowerCase(), { issuer, validTo });
          // Bound cache cleanly
          if (this.hostCerts.size > 400) {
            const first = this.hostCerts.keys().next().value;
            if (first) this.hostCerts.delete(first);
          }
        }
        // Always delegate actual trust verification to Chromium's built-in root store (-3)
        callback(-3);
      });
    } catch {
      // Ignore if session already disposed
    }
  }

  private async cacheDomainFavicon(domain: string, faviconUrl: string): Promise<void> {
    if (!domain || this.isIncognito || this.isGuest) return;
    const cleanDomain = domain.toLowerCase();
    if (!faviconUrl || this.faviconFetching.has(cleanDomain)) return;
    if (faviconUrl.startsWith('data:image/')) {
      if (faviconUrl.length <= 90_000) this.db.setDomainFavicon(cleanDomain, faviconUrl);
      return;
    }
    if (!faviconUrl.startsWith('http://') && !faviconUrl.startsWith('https://')) return;
    if (this.db.getDomainFavicon(cleanDomain)) return;

    this.faviconFetching.add(cleanDomain);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(faviconUrl, { signal: controller.signal });
      if (!res.ok) return;
      const contentType = (res.headers.get('content-type') || 'image/png').split(';')[0].trim().toLowerCase();
      if (!contentType.startsWith('image/')) return;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 64 * 1024) return;
      const dataUrl = `data:${contentType};base64,${buf.toString('base64')}`;
      this.db.setDomainFavicon(cleanDomain, dataUrl);
    } catch {
      // Ignore transient network errors
    } finally {
      clearTimeout(timer);
      this.faviconFetching.delete(cleanDomain);
    }
  }

  public getFindState(): FindInPageState {
    return this.findState;
  }

  public getActiveWorkspacePartition(): string {
    return this.getWorkspacePartition(this.activeWorkspaceId);
  }

  public getAllInternalViews(): WebContentsView[] {
    const out: WebContentsView[] = [];
    for (const rec of this.liveViews.values()) {
      if (rec.isInternal && !rec.view.webContents.isDestroyed()) {
        out.push(rec.view);
      }
    }
    for (const view of this.webPanelViews.values()) {
      if (!view.webContents.isDestroyed() && view.webContents.getURL().startsWith('min://')) {
        out.push(view);
      }
    }
    return out;
  }

  private resolveColorMode(): 'dark' | 'light' {
    if (this.isIncognito) return 'dark';
    if (this.settings.colorMode === 'light') return 'light';
    if (this.settings.colorMode === 'system') {
      return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    }
    return 'dark';
  }

  private restorePreviousSessionOrBootstrap(): void {
    if (this.restoreSessionEnabled) {
      const saved = this.db.getSession();
      if (saved && saved.tabs.length > 0) {
        if (this.workspaces.some((w) => w.id === saved.activeWorkspaceId)) {
          this.activeWorkspaceId = saved.activeWorkspaceId;
        }

        const now = Date.now();
        for (const st of saved.tabs) {
          const isActive = st.id === saved.activeTabId;
          // Non-active restored tabs start hibernated (including min:// tabs) so activeRendererCount is accurate
          const shouldStartHibernated = !isActive;
          const domain = extractHostname(st.url);
          const tab: TabState = {
            id: st.id,
            workspaceId: this.workspaces.some((w) => w.id === st.workspaceId)
              ? st.workspaceId
              : this.activeWorkspaceId,
            groupId: st.groupId && this.tabGroups.some((g) => g.id === st.groupId) ? st.groupId : null,
            url: st.url,
            title: st.title || domain || (this.settings.locale === 'vi' ? 'Tab mới' : 'New Tab'),
            favicon: st.favicon,
            isPinned: st.isPinned,
            isLoading: false,
            canGoBack: false,
            canGoForward: false,
            isAudioPlaying: false,
            isMuted: false,
            isHibernated: shouldStartHibernated,
            hibernatedAt: shouldStartHibernated ? now : null,
            lastActiveAt: now,
            scrollY: st.scrollY || 0,
            memoryKB: 0,
            zoomFactor: this.db.getSiteZoom(domain),
            isBookmarked: this.db.isBookmarked(st.url),
            isReaderMode: false,
            isDarkMode: this.db.getSiteDarkMode(domain),
            shieldBlockedCount: 0,
            isShieldEnabled: this.shield.isEnabledForDomain(domain),
          };
          this.tabs.push(tab);
          if (isActive) {
            if (tab.scrollY > 0) this.restoringScrollTabs.add(tab.id);
            this.mountLiveView(tab);
          }
        }

        const targetActive =
          this.tabs.find((t) => t.id === saved.activeTabId) ??
          this.tabs.find((t) => t.workspaceId === this.activeWorkspaceId) ??
          this.tabs[0];

        if (targetActive) {
          this.activeTabId = targetActive.id;
          this.activeWorkspaceId = targetActive.workspaceId;
          if (!this.liveViews.has(targetActive.id)) {
            targetActive.isHibernated = false;
            targetActive.hibernatedAt = null;
            if (targetActive.scrollY > 0) this.restoringScrollTabs.add(targetActive.id);
            this.mountLiveView(targetActive);
          }
        }
        return;
      }
    }

    this.createTab('min://newtab', { activate: true });
  }

  private getWorkspacePartition(workspaceId: string): string {
    if (this.isIncognito) return this.incognitoPartition;
    return this.workspaces.find((w) => w.id === workspaceId)?.partition ?? 'persist:ws-work';
  }

  private createWebContentsView(url: string, workspaceId: string): LiveViewRecord {
    const isInternal = url.startsWith('min://');
    // Keep Incognito internal pages isolated in the incognito partition (still with min:// protocol)
    const partition = isInternal
      ? this.isIncognito
        ? this.incognitoPartition
        : 'persist:min-internal'
      : this.getWorkspacePartition(workspaceId);
    const preloadPath = join(this.preloadDir, isInternal ? 'internal.cjs' : 'content.cjs');

    const ses = session.fromPartition(partition);
    attachMinProtocolToSession(ses, this.rendererOutDir);
    if (!isInternal) {
      this.shield.attachToSession(ses);
      this.downloads.attachToSession(ses);
      this.permissions.attachToSession(ses);
      this.attachCertCapture(ses);
      this.applySpellcheckLanguages(ses);
      void this.extensions.attachToSession(ses, this.isIncognito);
    }

    const view = new WebContentsView({
      webPreferences: {
        partition,
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: true,
        spellcheck: true,
      },
    });

    if (!isInternal) {
      this.applyWebRtcPolicy(view.webContents);
    }
    view.setBackgroundColor(resolveThemeCanvasHex(this.settings, this.isIncognito));
    return { view, isInternal };
  }

  private mountLiveView(tab: TabState): WebContentsView {
    const existing = this.liveViews.get(tab.id);
    if (existing) {
      return existing.view;
    }

    const record = this.createWebContentsView(tab.url, tab.workspaceId);
    const { view } = record;
    this.liveViews.set(tab.id, record);
    this.wireWebContentsEvents(tab.id, view);

    if (!record.isInternal) {
      this.shield.registerWebContents(view.webContents.id, tab.id, tab.url);
    }

    void view.webContents.loadURL(tab.url).catch(() => {});
    return view;
  }

  private attachSharedContextMenuAndPopups(
    wc: Electron.WebContents,
    options: { tabId?: string; isPeek?: boolean },
  ): void {
    const getTab = () => (options.tabId ? this.tabs.find((t) => t.id === options.tabId) : undefined);

    wc.on('context-menu', (_e, params) => {
      const tab = getTab();
      const cursor = screen.getCursorScreenPoint();
      const built = buildWebPageContextMenu(
        {
          x: params.x,
          y: params.y,
          linkURL: params.linkURL,
          srcURL: params.srcURL,
          mediaType: params.mediaType,
          selectionText: params.selectionText,
          isEditable: params.isEditable,
          misspelledWord: params.misspelledWord,
          dictionarySuggestions: params.dictionarySuggestions ?? [],
          pageURL: params.pageURL || wc.getURL(),
        },
        {
          locale: this.settings.locale,
          searchEngine: this.settings.searchEngine,
          canGoBack: wc.navigationHistory.canGoBack(),
          canGoForward: wc.navigationHistory.canGoForward(),
          isBookmarked: Boolean(tab?.isBookmarked),
          isReaderMode: Boolean(tab?.isReaderMode),
          isDarkMode: Boolean(tab?.isDarkMode),
          cleanUrl: (raw) => this.shield.stripUrl(raw) ?? raw,
          onReplaceMisspelling: (word) => wc.replaceMisspelling(word),
          onAddToDictionary: (word) => wc.session.addWordToSpellCheckerDictionary(word),
          onOpenNewTab: (url, activate) => {
            if (options.isPeek) this.closePeek();
            this.createTab(url, { activate });
          },
          onOpenPeek: (url) => this.openPeek(url),
          onOpenSplitView: (url) => {
            if (options.isPeek) this.closePeek();
            this.openUrlInSplitView(url);
          },
          onOpenIncognito: (url) => this.onOpenIncognitoUrl(url),
          onCopyText: (text) => void clipboard.writeText(text),
          onCopyImage: () => wc.copyImageAt(params.x, params.y),
          onSaveImage: (url) => wc.downloadURL(url),
          onVideoPip: () => void this.togglePictureInPicture(options.tabId),
          onCut: () => wc.cut(),
          onCopy: () => wc.copy(),
          onPaste: () => wc.paste(),
          onSelectAll: () => wc.selectAll(),
          onBack: () => wc.navigationHistory.goBack(),
          onForward: () => wc.navigationHistory.goForward(),
          onReload: () => wc.reload(),
          onToggleBookmark: () => {
            const url = wc.getURL();
            if (!url || url.startsWith('min://')) return;
            this.db.toggleBookmark({
              title: tab?.title || wc.getTitle() || url,
              url,
              favicon: tab?.favicon ?? null,
            });
            this.refreshBookmarkFlags();
          },
          onAddToReadingList: () => {
            const url = wc.getURL();
            if (!url || url.startsWith('min://')) return;
            this.db.addReadingListItem({
              url,
              title: tab?.title || wc.getTitle() || url,
              domain: extractHostname(url),
              favicon: tab?.favicon ?? null,
            });
            this.onChanged();
          },
          onSaveToCollections: (selectionText) => {
            const url = wc.getURL();
            if (!url || url.startsWith('min://')) return;
            const cols = this.db.listCollections();
            const targetCol = cols[0] ?? this.db.createCollection(this.settings.locale === 'vi' ? 'Bộ sưu tập nhanh' : 'Quick Collection');
            this.db.addCollectionItem({
              collectionId: targetCol.id,
              kind: selectionText ? 'text' : 'page',
              title: tab?.title || wc.getTitle() || url,
              url,
              textContent: selectionText ?? '',
            });
            this.onChanged();
          },
          onAskAiSelection: (selectionText) => {
            this.activeWebPanelId = null;
            void this.runAiPageAction('explain-selection', selectionText);
          },
          onTranslateSelection: (selectionText) => {
            void this.translateSelectionOnWebContents(wc, selectionText);
          },
          onToggleTranslatePage: () => this.togglePageTranslate(),
          onToggleReadAloud: () => this.toggleReadAloud(),
          onShowQrCode: () => this.onShowQrCode?.(),
          onBlockElement: () => this.startElementPicker(),
          onToggleReader: () => this.toggleReaderMode(),
          onToggleSmartDark: () => void this.toggleSmartDarkMode(),
          onScreenshot: (mode) => this.onCaptureScreenshot(mode),
          onPrint: () => this.printActive(),
          onExportPdf: () => void this.exportActivePdf(),
          onSaveHtml: () => void this.saveActivePageHtml(),
          onViewSource: () => this.createTab(`view-source:${wc.getURL()}`, { activate: true }),
          onInspect: () => wc.inspectElement(params.x, params.y),
        },
      );

      this.contextMenu.show({
        items: built.items,
        actions: built.actions,
        themePreset: this.isIncognito ? 'quiet-architectural' : this.settings.themePreset,
        colorMode: this.resolveColorMode(),
        screenX: cursor.x,
        screenY: cursor.y,
      });
    });

    // Preserve OAuth / SSO window.opener popups while opening standard _blank links in tabs
    wc.setWindowOpenHandler(({ url, disposition, features }) => {
      const hasPopupFeatures =
        Boolean(features && /(width=|height=|popup|toolbar=0|menubar=0)/i.test(features)) ||
        disposition === 'new-window';
      const isOAuthHost =
        /accounts\.google\.com|login\.microsoftonline\.com|github\.com\/login|appleid\.apple\.com|facebook\.com\/.*oauth|discord\.com\/oauth2|auth0\.com/i.test(
          url,
        );

      if (hasPopupFeatures || isOAuthHost || url === '' || url === 'about:blank') {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 540,
            height: 680,
            autoHideMenuBar: true,
            backgroundColor: resolveThemeCanvasHex(this.settings, this.isIncognito),
            webPreferences: {
              session: wc.session,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        };
      }

      if (url && (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('min://'))) {
        const activate = disposition !== 'background-tab';
        if (options.isPeek) this.closePeek();
        this.createTab(url, { activate });
      }
      return { action: 'deny' };
    });

    // Inject adblock/YouTube scriptlets in main world so Trusted Types / CSP never block them
    wc.on('dom-ready', () => {
      const currentUrl = wc.getURL();
      if (!currentUrl.startsWith('http://') && !currentUrl.startsWith('https://')) return;
      const scriptlet = this.shield.getScriptletForUrl(currentUrl);
      if (scriptlet) {
        void wc.executeJavaScript(scriptlet, true).catch(() => {});
      }
    });
  }

  private wireWebContentsEvents(tabId: string, view: WebContentsView): void {
    const wc = view.webContents;
    const getTab = () => this.tabs.find((t) => t.id === tabId);

    wc.on('did-start-loading', () => {
      const tab = getTab();
      if (!tab) return;
      tab.isLoading = true;
      this.onChanged();
    });

    wc.on('did-stop-loading', () => {
      const tab = getTab();
      if (!tab) return;
      tab.isLoading = false;
      tab.canGoBack = wc.navigationHistory.canGoBack() || this.virtualBackToNewTab.has(tabId);
      tab.canGoForward = wc.navigationHistory.canGoForward();
      this.onChanged();
    });

    wc.on('did-start-navigation', (_e, url, isInPlace, isMainFrame) => {
      if (!isMainFrame || isInPlace) return;
      this.permissions.clearForNavigation(wc.id, url);
      this.vault.clearPendingSaveForTab(this.windowId, tabId);
      if (tabId === this.activeTabId) {
        if (this.findState.open) this.closeFind();
        this.onLayoutNeeded();
      }
    });

    wc.on('did-navigate', (_e, url, httpResponseCode) => {
      const tab = getTab();
      if (!tab) return;
      if (url.startsWith('data:text/html;charset=utf-8,')) {
        // Inline error page; clear stale prompts and keep displayed URL intact
        this.permissions.clearForWebContents(wc.id);
        this.vault.clearPendingSaveForTab(this.windowId, tabId);
        tab.isLoading = false;
        this.onLayoutNeeded();
        this.onChanged();
        return;
      }

      this.permissions.clearForNavigation(wc.id, url);
      if (tabId === this.activeTabId && this.findState.open) {
        this.closeFind();
      }

      const domain = extractHostname(url);
      tab.url = url;
      tab.canGoBack = wc.navigationHistory.canGoBack() || this.virtualBackToNewTab.has(tabId);
      tab.canGoForward = wc.navigationHistory.canGoForward();
      tab.hasFormDirty = false;
      tab.hasActiveMediaCapture = false;
      tab.isBookmarked = this.db.isBookmarked(url);
      tab.isReaderMode = false;
      tab.isDarkMode = this.db.getSiteDarkMode(domain);
      tab.isShieldEnabled = this.shield.isEnabledForDomain(domain);
      tab.zoomFactor = this.db.getSiteZoom(domain);
      wc.setZoomFactor(tab.zoomFactor);

      // Reset scroll position on normal navigations; preserve only when waking from hibernation/restore
      if (!this.restoringScrollTabs.has(tabId)) {
        tab.scrollY = 0;
      }

      this.vault.clearPendingSaveForTab(this.windowId, tabId);
      this.shield.resetTabStats(tabId);
      tab.isTranslated = false;
      tab.isReadAloudActive = false;
      tab.httpStatusCode = typeof httpResponseCode === 'number' && httpResponseCode >= 400 ? httpResponseCode : null;
      if (!url.startsWith('min://')) {
        this.shield.registerWebContents(wc.id, tabId, url);
        if (wc.session) {
          this.forgetful.trackTabNavigation(
            `${this.windowId}:${tabId}`,
            wc.session,
            url,
            this.getWorkspacePartition(tab.workspaceId),
          );
        }
        if (!this.isIncognito && !this.isGuest) {
          this.db.recordVisit(url, domain || url, null);
        }
      }
      this.schedulePersist();
      this.onChanged();
    });

    wc.on('did-navigate-in-page', (_e, url) => {
      const tab = getTab();
      if (!tab) return;
      tab.url = url;
      tab.isBookmarked = this.db.isBookmarked(url);
      tab.canGoBack = wc.navigationHistory.canGoBack() || this.virtualBackToNewTab.has(tabId);
      tab.canGoForward = wc.navigationHistory.canGoForward();
      this.shield.registerWebContents(wc.id, tabId, url);
      this.schedulePersist();
      this.onChanged();
    });

    wc.on('page-title-updated', (_e, title) => {
      const tab = getTab();
      if (!tab) return;
      tab.title = title;
      if (!tab.url.startsWith('min://') && !this.isIncognito) {
        this.db.updateHistoryMetadata(tab.url, title, undefined);
      }
      this.schedulePersist();
      this.onChanged();
    });

    wc.on('page-favicon-updated', (_e, favicons) => {
      const tab = getTab();
      if (!tab || !favicons.length) return;
      tab.favicon = favicons[0];
      if (!tab.url.startsWith('min://') && !this.isIncognito && !this.isGuest) {
        this.db.updateHistoryMetadata(tab.url, undefined, tab.favicon);
        const domain = extractHostname(tab.url);
        if (domain) void this.cacheDomainFavicon(domain, favicons[0]);
      }
      this.onChanged();
    });

    wc.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
      // -3 = ERR_ABORTED (user cancelled or redirect)
      if (!isMainFrame || errorCode === -3) return;
      if (!validatedURL || validatedURL.startsWith('data:') || validatedURL.startsWith('min://')) return;

      // Auto-fallback to HTTP if this failure followed an HTTPS-Only upgrade
      const httpFallback = this.shield.tryHttpsUpgradeFallback(validatedURL);
      if (httpFallback) {
        void wc.loadURL(httpFallback).catch(() => {});
        return;
      }

      const tab = getTab();
      if (tab) {
        tab.isLoading = false;
        tab.url = validatedURL;
      }
      const errPage = buildErrorPageDataUrl(
        validatedURL,
        errorCode,
        errorDescription,
        this.settings.locale,
        this.resolveColorMode(),
      );
      void wc.loadURL(errPage).catch(() => {});
      this.onChanged();
    });

    wc.on('certificate-error', (_e, url, error, _cert, _cb, isMainFrame) => {
      if (!isMainFrame) return;
      const httpFallback = this.shield.tryHttpsUpgradeFallback(url);
      if (httpFallback) {
        void wc.loadURL(httpFallback).catch(() => {});
        return;
      }
      const errPage = buildErrorPageDataUrl(
        url,
        -200,
        error || 'ERR_CERT_AUTHORITY_INVALID',
        this.settings.locale,
        this.resolveColorMode(),
      );
      void wc.loadURL(errPage).catch(() => {});
    });

    wc.on('render-process-gone', (_e, details) => {
      if (details.reason === 'clean-exit') return;
      const tab = getTab();
      if (!tab) return;
      tab.isLoading = false;
      tab.isAudioPlaying = false;
      this.permissions.clearForWebContents(wc.id);
      if (!wc.isDestroyed()) {
        const errPage = buildErrorPageDataUrl(
          tab.url,
          'CRASH',
          details.reason || 'crashed',
          this.settings.locale,
          this.resolveColorMode(),
        );
        void wc.loadURL(errPage).catch(() => {});
      }
      this.onChanged();
    });

    wc.on('media-started-playing', () => {
      const tab = getTab();
      if (!tab) return;
      tab.isAudioPlaying = true;
      this.lastMediaTabId = tab.id;
      this.onChanged();
    });

    wc.on('media-paused', () => {
      const tab = getTab();
      if (!tab) return;
      tab.isAudioPlaying = false;
      this.onChanged();
    });

    wc.on('found-in-page', (_e, result) => {
      if (this.activeTabId !== tabId) return;
      this.findState = {
        ...this.findState,
        activeMatchOrdinal: result.activeMatchOrdinal,
        matches: result.matches,
      };
      this.onChanged();
    });

    wc.on('did-finish-load', () => {
      const tab = getTab();
      if (!tab) return;
      if (!tab.url.startsWith('min://')) {
        const domain = extractHostname(tab.url);
        const z = this.db.getSiteZoom(domain);
        tab.zoomFactor = z;
        wc.setZoomFactor(z);
        if (this.db.getSiteDarkMode(domain)) {
          tab.isDarkMode = true;
          void wc.executeJavaScript(buildToggleSmartDarkScript(true)).catch(() => {});
        }
        if (this.restoringScrollTabs.has(tabId)) {
          this.restoringScrollTabs.delete(tabId);
          if (tab.scrollY > 0) {
            const y = Math.round(tab.scrollY);
            void wc.executeJavaScript(`window.scrollTo(0, ${y});`).catch(() => {});
          }
        }
      }
    });

    this.attachSharedContextMenuAndPopups(wc, { tabId });
  }

  private destroyLiveView(tabId: string): void {
    const rec = this.liveViews.get(tabId);
    if (!rec) return;
    this.permissions.clearForWebContents(rec.view.webContents.id);
    this.shield.unregisterWebContents(rec.view.webContents.id);
    this.liveViews.delete(tabId);
    try {
      if (!rec.view.webContents.isDestroyed()) {
        rec.view.webContents.close();
      }
    } catch {
      // Ignore
    }
  }

  public createTab(
    rawInput = 'min://newtab',
    options: { activate?: boolean; workspaceId?: string; isPinned?: boolean; groupId?: string | null } = {},
  ): TabState {
    const resolved = resolveOmniboxInput(rawInput, this.settings.searchEngine).url;
    const workspaceId = options.workspaceId ?? this.activeWorkspaceId;
    const domain = extractHostname(resolved);
    const now = Date.now();
    const id = `tab-${now}-${Math.random().toString(36).slice(2, 7)}`;

    const tab: TabState = {
      id,
      workspaceId,
      groupId: options.groupId ?? null,
      url: resolved,
      title: resolved === 'min://newtab' ? (this.settings.locale === 'vi' ? 'Tab mới' : 'New Tab') : domain,
      favicon: null,
      isPinned: Boolean(options.isPinned),
      isLoading: !resolved.startsWith('min://'),
      canGoBack: false,
      canGoForward: false,
      isAudioPlaying: false,
      isMuted: false,
      isHibernated: false,
      hibernatedAt: null,
      lastActiveAt: now,
      scrollY: 0,
      memoryKB: 0,
      zoomFactor: this.db.getSiteZoom(domain),
      isBookmarked: this.db.isBookmarked(resolved),
      isReaderMode: false,
      isDarkMode: this.db.getSiteDarkMode(domain),
      shieldBlockedCount: 0,
      isShieldEnabled: this.shield.isEnabledForDomain(domain),
    };

    this.tabs.push(tab);
    this.mountLiveView(tab);

    if (options.activate !== false) {
      this.activeWorkspaceId = workspaceId;
      this.activeTabId = tab.id;
    }

    this.schedulePersist();
    this.onLayoutNeeded();
    this.onChanged();
    return tab;
  }

  public activateTab(tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;

    if (this.findState.open) {
      this.closeFind();
    }

    const prev = this.tabs.find((t) => t.id === this.activeTabId);
    if (prev && prev.id !== tab.id) {
      prev.lastActiveAt = Date.now();
      void this.captureThumbnailForTab(prev.id);
    }

    this.activeWorkspaceId = tab.workspaceId;
    this.activeTabId = tab.id;
    tab.lastActiveAt = Date.now();

    if (tab.isHibernated || !this.liveViews.has(tab.id)) {
      tab.isHibernated = false;
      tab.hibernatedAt = null;
      this.hibernatedSavedKB.delete(tab.id);
      if (tab.scrollY > 0) this.restoringScrollTabs.add(tab.id);
      this.mountLiveView(tab);
    }

    if (this.splitTabId === tab.id) {
      this.splitTabId = null;
    }

    this.schedulePersist();
    this.onLayoutNeeded();
    this.onChanged();
  }

  public closeTab(tabId: string): void {
    const target = this.tabs.find((t) => t.id === tabId);
    if (!target) return;

    // Compute neighbor index strictly within target's workspace
    const wsBefore = this.tabs.filter((t) => t.workspaceId === target.workspaceId);
    const wsIdx = wsBefore.findIndex((t) => t.id === tabId);

    const globalIdx = this.tabs.findIndex((t) => t.id === tabId);
    const [removed] = this.tabs.splice(globalIdx, 1);

    if (!removed.url.startsWith('min://')) {
      this.closedStack.push({
        url: removed.url,
        title: removed.title,
        workspaceId: removed.workspaceId,
        closedAt: Date.now(),
      });
      if (this.closedStack.length > 25) this.closedStack.shift();
    }

    this.forgetful.onTabClosed(`${this.windowId}:${tabId}`);
    this.tabThumbnails.delete(tabId);
    this.tabCerts.delete(tabId);
    this.destroyLiveView(tabId);
    this.shield.removeTabStats(tabId);
    this.hibernatedSavedKB.delete(tabId);
    this.virtualBackToNewTab.delete(tabId);
    this.restoringScrollTabs.delete(tabId);
    this.vault.clearPendingSaveForTab(this.windowId, tabId);
    if (this.lastMediaTabId === tabId) this.lastMediaTabId = null;

    if (this.splitTabId === tabId) {
      this.splitTabId = null;
    }

    if (this.activeTabId === tabId) {
      const wsTabs = this.tabs.filter((t) => t.workspaceId === this.activeWorkspaceId);
      const next =
        wsTabs[Math.max(0, Math.min(wsIdx, wsTabs.length - 1))] ??
        wsTabs[Math.max(0, wsIdx - 1)] ??
        this.tabs[0];
      if (next) {
        this.activateTab(next.id);
      } else {
        this.createTab('min://newtab', { activate: true, workspaceId: this.activeWorkspaceId });
        return;
      }
    }

    this.schedulePersist();
    this.onLayoutNeeded();
    this.onChanged();
  }

  public reorderTab(tabId: string, targetTabId: string, targetGroupId?: string | null): void {
    if (tabId === targetTabId) return;
    const fromIdx = this.tabs.findIndex((t) => t.id === tabId);
    const toIdx = this.tabs.findIndex((t) => t.id === targetTabId);
    if (fromIdx === -1 || toIdx === -1) return;

    const [moved] = this.tabs.splice(fromIdx, 1);
    const insertIdx = this.tabs.findIndex((t) => t.id === targetTabId);
    if (insertIdx === -1) {
      this.tabs.push(moved);
    } else {
      this.tabs.splice(fromIdx < toIdx ? insertIdx + 1 : insertIdx, 0, moved);
    }

    if (targetGroupId !== undefined && !moved.isPinned) {
      moved.groupId = targetGroupId;
    }

    this.schedulePersist();
    this.onChanged();
  }

  public reopenClosedTab(): void {
    const last = this.closedStack.pop();
    if (!last) return;
    this.createTab(last.url, { activate: true, workspaceId: last.workspaceId });
  }

  public duplicateTab(tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    this.createTab(tab.url, { activate: true, workspaceId: tab.workspaceId, groupId: tab.groupId });
  }

  public navigateTab(tabId: string, rawInput: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;

    const prevWasNewTab = tab.url === 'min://newtab' || tab.url === 'min://newtab/';
    const targetUrl = resolveOmniboxInput(
      rawInput,
      this.settings.searchEngine,
      this.db.listSiteSearchEngines(),
    ).url;
    const targetIsInternal = targetUrl.startsWith('min://');
    const currentRecord = this.liveViews.get(tab.id);
    if (currentRecord && !currentRecord.view.webContents.isDestroyed()) {
      this.permissions.clearForNavigation(currentRecord.view.webContents.id, targetUrl, true);
    }
    this.vault.clearPendingSaveForTab(this.windowId, tab.id);
    const domain = extractHostname(targetUrl);

    if (prevWasNewTab && !targetIsInternal) {
      this.virtualBackToNewTab.add(tab.id);
    } else if (targetIsInternal) {
      this.virtualBackToNewTab.delete(tab.id);
    }

    tab.url = targetUrl;
    tab.isHibernated = false;
    tab.hibernatedAt = null;
    tab.scrollY = 0;
    tab.hasFormDirty = false;
    tab.hasActiveMediaCapture = false;
    tab.lastActiveAt = Date.now();
    tab.isBookmarked = this.db.isBookmarked(targetUrl);
    tab.isReaderMode = false;
    tab.isDarkMode = this.db.getSiteDarkMode(domain);
    tab.zoomFactor = this.db.getSiteZoom(domain);
    tab.isShieldEnabled = this.shield.isEnabledForDomain(domain);
    tab.canGoBack = this.virtualBackToNewTab.has(tab.id);

    if (!currentRecord || currentRecord.isInternal !== targetIsInternal) {
      this.destroyLiveView(tab.id);
      this.mountLiveView(tab);
      this.onLayoutNeeded();
    } else {
      void currentRecord.view.webContents.loadURL(targetUrl).catch(() => {});
    }

    this.schedulePersist();
    this.onChanged();
  }

  public navigateActive(rawInput: string): void {
    if (!this.activeTabId) {
      this.createTab(rawInput, { activate: true });
      return;
    }
    this.navigateTab(this.activeTabId, rawInput);
  }

  public goBack(tabId = this.activeTabId): void {
    if (!tabId) return;
    const wc = this.liveViews.get(tabId)?.view.webContents;
    if (wc?.navigationHistory.canGoBack()) {
      wc.navigationHistory.goBack();
    } else if (this.virtualBackToNewTab.has(tabId)) {
      this.virtualBackToNewTab.delete(tabId);
      this.navigateTab(tabId, 'min://newtab');
    }
  }

  public goForward(tabId = this.activeTabId): void {
    if (!tabId) return;
    const wc = this.liveViews.get(tabId)?.view.webContents;
    if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  }

  public reload(tabId = this.activeTabId): void {
    if (!tabId) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    const wc = this.liveViews.get(tabId)?.view.webContents;
    if (!wc) return;
    // If showing an inline error page, reload the original URL instead of the data: page
    if (tab && wc.getURL().startsWith('data:text/html;charset=utf-8,')) {
      void wc.loadURL(tab.url).catch(() => {});
    } else {
      wc.reload();
    }
  }

  public hardReload(tabId = this.activeTabId): void {
    if (!tabId) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    const wc = this.liveViews.get(tabId)?.view.webContents;
    if (!wc) return;
    if (tab && wc.getURL().startsWith('data:text/html;charset=utf-8,')) {
      void wc.loadURL(tab.url).catch(() => {});
    } else {
      wc.reloadIgnoringCache();
    }
  }

  public activateNextTab(delta: 1 | -1): void {
    const wsTabs = this.tabs.filter((t) => t.workspaceId === this.activeWorkspaceId);
    if (wsTabs.length <= 1) return;
    const curIdx = wsTabs.findIndex((t) => t.id === this.activeTabId);
    const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + wsTabs.length) % wsTabs.length;
    this.activateTab(wsTabs[nextIdx].id);
  }

  public activateTabByIndex(index1Based: number): void {
    const wsTabs = this.tabs.filter((t) => t.workspaceId === this.activeWorkspaceId);
    if (wsTabs.length === 0) return;
    const target = index1Based === 9 ? wsTabs[wsTabs.length - 1] : wsTabs[index1Based - 1];
    if (target) this.activateTab(target.id);
  }

  public viewPageSource(): void {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!tab || !tab.url || tab.url.startsWith('min://') || tab.url.startsWith('view-source:')) return;
    this.createTab(`view-source:${tab.url}`, { activate: true });
  }

  public stop(tabId = this.activeTabId): void {
    if (!tabId) return;
    this.liveViews.get(tabId)?.view.webContents.stop();
  }

  public togglePin(tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    tab.isPinned = !tab.isPinned;
    if (tab.isPinned) tab.groupId = null;
    this.schedulePersist();
    this.onChanged();
  }

  public toggleMute(tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    tab.isMuted = !tab.isMuted;
    this.liveViews.get(tabId)?.view.webContents.setAudioMuted(tab.isMuted);
    this.onChanged();
  }

  // ---------------- Zoom ----------------
  private applyZoom(tab: TabState, nextFactor: number): void {
    const clamped = Math.max(0.5, Math.min(3.0, Math.round(nextFactor * 100) / 100));
    tab.zoomFactor = clamped;
    const domain = extractHostname(tab.url);
    if (!this.isIncognito && !tab.url.startsWith('min://')) {
      this.db.setSiteZoom(domain, clamped);
    }
    this.liveViews.get(tab.id)?.view.webContents.setZoomFactor(clamped);
    this.onChanged();
  }

  public zoomIn(): void {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!tab) return;
    const next = ZOOM_STEPS.find((s) => s > tab.zoomFactor + 0.01) ?? 3.0;
    this.applyZoom(tab, next);
  }

  public zoomOut(): void {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!tab) return;
    const prev = [...ZOOM_STEPS].reverse().find((s) => s < tab.zoomFactor - 0.01) ?? 0.5;
    this.applyZoom(tab, prev);
  }

  public zoomReset(): void {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!tab) return;
    this.applyZoom(tab, 1.0);
  }

  // ---------------- Print & Export PDF ----------------
  public printActive(): void {
    const view = this.getActiveView();
    if (!view || view.webContents.isDestroyed()) return;
    view.webContents.print({ silent: false, printBackground: true });
  }

  public async exportActivePdf(): Promise<string | null> {
    const view = this.getActiveView();
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!view || !tab || view.webContents.isDestroyed()) return null;

    const safeName = (tab.title || 'minbrowser-page').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 60);
    const res = await dialog.showSaveDialog({
      title: this.settings.locale === 'vi' ? 'Xuất trang thành PDF' : 'Export Page as PDF',
      defaultPath: join(app.getPath('downloads'), `${safeName}.pdf`),
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    });
    if (res.canceled || !res.filePath) return null;

    try {
      const pdfBuf = await view.webContents.printToPDF({ printBackground: true });
      writeFileSync(res.filePath, pdfBuf);
      return res.filePath;
    } catch (err) {
      console.warn('[TabManager] Export PDF failed:', err);
      return null;
    }
  }

  public async saveActivePageHtml(): Promise<string | null> {
    const view = this.getActiveView();
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!view || !tab || view.webContents.isDestroyed()) return null;

    const safeName = (tab.title || 'minbrowser-page').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 60);
    const res = await dialog.showSaveDialog({
      title: this.settings.locale === 'vi' ? 'Lưu trang web (HTML)' : 'Save Page As HTML',
      defaultPath: join(app.getPath('downloads'), `${safeName}.html`),
      filters: [{ name: 'HTML Complete', extensions: ['html'] }],
    });
    if (res.canceled || !res.filePath) return null;
    try {
      await view.webContents.savePage(res.filePath, 'HTMLComplete');
      return res.filePath;
    } catch (err) {
      console.warn('[TabManager] Save HTML failed:', err);
      return null;
    }
  }

  public hasClosedTabs(): boolean {
    return this.closedStack.length > 0;
  }

  public closeOtherTabs(keepTabId: string): void {
    const target = this.tabs.find((t) => t.id === keepTabId);
    if (!target) return;
    const toClose = this.tabs
      .filter((t) => t.workspaceId === target.workspaceId && t.id !== keepTabId && !t.isPinned)
      .map((t) => t.id);
    for (const id of toClose) this.closeTab(id);
  }

  public closeTabsBelow(tabId: string): void {
    const target = this.tabs.find((t) => t.id === tabId);
    if (!target) return;
    const wsTabs = this.tabs.filter((t) => t.workspaceId === target.workspaceId && !t.isPinned);
    const idx = wsTabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    const toClose = wsTabs.slice(idx + 1).map((t) => t.id);
    for (const id of toClose) this.closeTab(id);
  }

  public moveTabToWorkspace(tabId: string, workspaceId: string): void {
    if (this.isIncognito || !this.workspaces.some((w) => w.id === workspaceId)) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || tab.workspaceId === workspaceId) return;

    tab.workspaceId = workspaceId;
    tab.groupId = null;
    if (this.liveViews.has(tab.id)) {
      this.destroyLiveView(tab.id);
      if (this.activeTabId === tab.id) {
        this.activeWorkspaceId = workspaceId;
        this.mountLiveView(tab);
      } else {
        tab.isHibernated = true;
        tab.hibernatedAt = Date.now();
      }
    }
    this.schedulePersist();
    this.onLayoutNeeded();
    this.onChanged();
  }

  public openTabInSplitView(tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || tab.id === this.activeTabId) return;
    if (tab.isHibernated || !this.liveViews.has(tab.id)) {
      tab.isHibernated = false;
      tab.hibernatedAt = null;
      this.mountLiveView(tab);
    }
    this.splitTabId = tab.id;
    this.onLayoutNeeded();
    this.onChanged();
  }

  public openUrlInSplitView(url: string): void {
    const created = this.createTab(url, { activate: false });
    this.splitTabId = created.id;
    this.onLayoutNeeded();
    this.onChanged();
  }

  public updateTabGroup(groupId: string, patch: { name?: string; color?: string }): void {
    const group = this.tabGroups.find((g) => g.id === groupId);
    if (!group) return;
    if (typeof patch.name === 'string' && patch.name.trim()) group.name = patch.name.trim();
    if (typeof patch.color === 'string' && patch.color.trim()) group.color = patch.color.trim();
    if (!this.isIncognito) this.db.saveTabGroup(group);
    this.onChanged();
  }

  public closeTabGroupWithTabs(groupId: string): void {
    const ids = this.tabs.filter((t) => t.groupId === groupId).map((t) => t.id);
    for (const id of ids) this.closeTab(id);
    this.deleteTabGroup(groupId);
  }

  private isEligibleForManualSleep(tab: TabState): boolean {
    if (tab.isHibernated) return false;
    if (tab.id === this.activeTabId || tab.id === this.splitTabId) return false;
    if (tab.url.startsWith('min://')) return false;
    if (this.settings.ecoProtectPinned && tab.isPinned) return false;
    if (this.settings.ecoProtectAudio && tab.isAudioPlaying) return false;
    if (tab.hasFormDirty || tab.hasActiveMediaCapture) return false;
    return true;
  }

  public sleepTabsInGroup(groupId: string): number {
    let count = 0;
    for (const t of this.tabs) {
      if (t.groupId === groupId && this.isEligibleForManualSleep(t)) {
        if (this.hibernateTab(t.id)) count += 1;
      }
    }
    return count;
  }

  public sleepTabsInWorkspace(workspaceId: string): number {
    let count = 0;
    for (const t of this.tabs) {
      if (t.workspaceId === workspaceId && this.isEligibleForManualSleep(t)) {
        if (this.hibernateTab(t.id)) count += 1;
      }
    }
    return count;
  }

  public renameWorkspace(workspaceId: string, name: string): void {
    const ws = this.workspaces.find((w) => w.id === workspaceId);
    const clean = name.trim();
    if (!ws || !clean) return;
    ws.name = clean;
    if (!this.isIncognito) this.db.renameWorkspace(workspaceId, clean);
    this.onChanged();
  }

  public deleteWorkspace(workspaceId: string): void {
    if (this.isIncognito || this.workspaces.length <= 1) return;
    const fallback = this.workspaces.find((w) => w.id !== workspaceId);
    if (!fallback) return;

    // Remove orphaned tabGroups from memory (DB deleteWorkspace cleans SQLite too)
    this.tabGroups = this.tabGroups.filter((g) => g.workspaceId !== workspaceId);

    for (const t of this.tabs) {
      if (t.workspaceId === workspaceId) {
        t.workspaceId = fallback.id;
        t.groupId = null;
        if (this.liveViews.has(t.id)) {
          this.destroyLiveView(t.id);
          if (this.activeTabId === t.id) {
            this.mountLiveView(t);
          } else {
            t.isHibernated = true;
            t.hibernatedAt = Date.now();
          }
        }
      }
    }

    const removedWs = this.workspaces.find((w) => w.id === workspaceId);
    this.workspaces = this.workspaces.filter((w) => w.id !== workspaceId);
    this.db.deleteWorkspace(workspaceId);
    if (removedWs?.partition && removedWs.partition.startsWith('persist:ws-')) {
      const wsSes = session.fromPartition(removedWs.partition);
      void wsSes
        .clearCache()
        .then(() =>
          wsSes.clearStorageData({
            storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'],
          }),
        )
        .catch(() => {});
    }
    this.schedulePersist();
    if (this.activeWorkspaceId === workspaceId) {
      this.switchWorkspace(fallback.id);
    } else {
      this.onLayoutNeeded();
      this.onChanged();
    }
  }

  public reloadWebPanel(panelId: string): void {
    this.webPanelViews.get(panelId)?.webContents.reload();
  }

  public promoteWebPanelToTab(panelId: string): void {
    const panel = this.webPanels.find((p) => p.id === panelId);
    const liveUrl = this.webPanelViews.get(panelId)?.webContents.getURL();
    const targetUrl = liveUrl || panel?.url;
    if (this.activeWebPanelId === panelId) {
      this.activeWebPanelId = null;
    }
    if (targetUrl) {
      this.createTab(targetUrl, { activate: true });
    }
  }

  public addWebPanel(item: { title: string; url: string; icon?: WebPanelItem['icon'] }): WebPanelItem {
    const panel: WebPanelItem = {
      id: `panel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: item.title.trim() || extractHostname(item.url),
      url: item.url,
      icon: item.icon ?? 'globe',
      sortOrder: this.webPanels.length,
    };
    this.db.addWebPanel(panel);
    this.webPanels = this.db.getWebPanels();
    this.onChanged();
    return panel;
  }

  public updateWebPanel(id: string, patch: { title?: string; url?: string; icon?: WebPanelItem['icon'] }): void {
    this.db.updateWebPanel(id, patch);
    this.webPanels = this.db.getWebPanels();
    if (patch.url && this.webPanelViews.has(id)) {
      void this.webPanelViews.get(id)!.webContents.loadURL(patch.url).catch(() => {});
    }
    this.onChanged();
  }

  public removeWebPanel(id: string): void {
    const view = this.webPanelViews.get(id);
    if (view) {
      this.shield.unregisterWebContents(view.webContents.id);
      try {
        if (!view.webContents.isDestroyed()) view.webContents.close();
      } catch {
        // Ignore
      }
      this.webPanelViews.delete(id);
    }
    if (this.activeWebPanelId === id) {
      this.activeWebPanelId = null;
    }
    this.db.removeWebPanel(id);
    this.webPanels = this.db.getWebPanels();
    this.onLayoutNeeded();
    this.onChanged();
  }

  // ---------------- Find in Page ----------------
  public openFind(): void {
    this.findState = { ...this.findState, open: true };
    this.onLayoutNeeded();
    this.onChanged();
  }

  public findQuery(query: string, matchCase = this.findState.matchCase): void {
    this.findState = { ...this.findState, open: true, query, matchCase };
    const wc = this.getActiveView()?.webContents;
    if (!wc || wc.isDestroyed()) {
      this.onChanged();
      return;
    }
    if (!query.trim()) {
      wc.stopFindInPage('clearSelection');
      this.findState = { ...this.findState, activeMatchOrdinal: 0, matches: 0 };
      this.onChanged();
      return;
    }
    wc.findInPage(query, { matchCase, forward: true, findNext: false });
    this.onChanged();
  }

  public findNext(): void {
    const wc = this.getActiveView()?.webContents;
    if (!wc || !this.findState.query.trim()) return;
    wc.findInPage(this.findState.query, {
      matchCase: this.findState.matchCase,
      forward: true,
      findNext: true,
    });
  }

  public findPrev(): void {
    const wc = this.getActiveView()?.webContents;
    if (!wc || !this.findState.query.trim()) return;
    wc.findInPage(this.findState.query, {
      matchCase: this.findState.matchCase,
      forward: false,
      findNext: true,
    });
  }

  public closeFind(): void {
    if (!this.findState.open) return;
    const wc = this.getActiveView()?.webContents;
    if (wc && !wc.isDestroyed()) {
      wc.stopFindInPage('clearSelection');
    }
    this.findState = {
      open: false,
      query: '',
      activeMatchOrdinal: 0,
      matches: 0,
      matchCase: this.findState.matchCase,
    };
    this.onLayoutNeeded();
    this.onChanged();
  }

  // ---------------- Tab Groups ----------------
  public createTabGroup(name: string, color = '#7DA6B8', initialTabId?: string): TabGroup {
    const group: TabGroup = {
      id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      workspaceId: this.activeWorkspaceId,
      name: name.trim() || (this.settings.locale === 'vi' ? 'Nhóm mới' : 'New Group'),
      color,
      collapsed: false,
    };
    this.tabGroups.push(group);
    if (!this.isIncognito) this.db.saveTabGroup(group);

    const targetTabId = initialTabId ?? this.activeTabId;
    if (targetTabId) {
      const tab = this.tabs.find((t) => t.id === targetTabId && !t.isPinned);
      if (tab) tab.groupId = group.id;
    }

    this.schedulePersist();
    this.onChanged();
    return group;
  }

  public toggleTabGroupCollapse(groupId: string): void {
    const group = this.tabGroups.find((g) => g.id === groupId);
    if (!group) return;
    group.collapsed = !group.collapsed;
    if (!this.isIncognito) this.db.saveTabGroup(group);
    this.onChanged();
  }

  public deleteTabGroup(groupId: string): void {
    this.tabGroups = this.tabGroups.filter((g) => g.id !== groupId);
    for (const t of this.tabs) {
      if (t.groupId === groupId) t.groupId = null;
    }
    if (!this.isIncognito) this.db.deleteTabGroup(groupId);
    this.schedulePersist();
    this.onChanged();
  }

  public setTabGroup(tabId: string, groupId: string | null): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    tab.groupId = groupId;
    this.schedulePersist();
    this.onChanged();
  }

  public refreshBookmarkFlags(): void {
    for (const tab of this.tabs) {
      tab.isBookmarked = this.db.isBookmarked(tab.url);
    }
    this.onChanged();
  }

  public toggleBookmarkActive(): boolean {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!tab || !tab.url || tab.url.startsWith('min://')) return false;
    const added = this.db.toggleBookmark({
      title: tab.title || tab.url,
      url: tab.url,
      favicon: tab.favicon ?? null,
    });
    this.refreshBookmarkFlags();
    return added;
  }

  // ---------------- Hibernation, Split View, Web Panels, Workspaces ----------------
  public hibernateTab(tabId: string): boolean {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || tab.isHibernated || tab.id === this.activeTabId || tab.id === this.splitTabId) {
      return false;
    }
    if (tab.url.startsWith('min://')) return false;

    const measuredKB = tab.memoryKB > 0 ? tab.memoryKB : 105 * 1024;
    this.hibernatedSavedKB.set(tab.id, measuredKB);
    this.destroyLiveView(tab.id);

    tab.isHibernated = true;
    tab.hibernatedAt = Date.now();
    tab.isLoading = false;
    tab.isAudioPlaying = false;
    tab.memoryKB = 0;

    this.onLayoutNeeded();
    this.onChanged();
    return true;
  }

  public hibernateAllInactive(): number {
    let count = 0;
    for (const tab of this.tabs) {
      if (this.isEligibleForManualSleep(tab)) {
        if (this.hibernateTab(tab.id)) count += 1;
      }
    }
    this.sampleMemoryMetrics();
    return count;
  }

  public toggleSplitView(): void {
    if (this.splitTabId) {
      this.splitTabId = null;
      this.onLayoutNeeded();
      this.onChanged();
      return;
    }

    const candidate = this.tabs.find(
      (t) => t.workspaceId === this.activeWorkspaceId && t.id !== this.activeTabId,
    );
    if (candidate) {
      if (candidate.isHibernated || !this.liveViews.has(candidate.id)) {
        candidate.isHibernated = false;
        candidate.hibernatedAt = null;
        this.mountLiveView(candidate);
      }
      this.splitTabId = candidate.id;
    } else {
      const created = this.createTab('min://newtab', { activate: false });
      this.splitTabId = created.id;
    }

    this.onLayoutNeeded();
    this.onChanged();
  }

  public getSplitRatio(): number {
    return this.splitRatio;
  }

  public setSplitRatio(ratio: number): void {
    this.splitRatio = Math.max(0.25, Math.min(0.75, ratio));
    this.onLayoutNeeded();
    this.onChanged();
  }

  public swapSplitPanes(): void {
    if (!this.activeTabId || !this.splitTabId) return;
    const prevActive = this.activeTabId;
    this.activeTabId = this.splitTabId;
    this.splitTabId = prevActive;
    this.onLayoutNeeded();
    this.onChanged();
  }

  // ---------------- Peek Preview (Little Arc Floating Preview) ----------------
  public getPeekView(): WebContentsView | null {
    return this.peekView;
  }

  public openPeek(url: string): void {
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) return;

    if (this.peekView) {
      this.shield.unregisterWebContents(this.peekView.webContents.id);
      try {
        if (!this.peekView.webContents.isDestroyed()) this.peekView.webContents.close();
      } catch {
        // Ignore
      }
      this.peekView = null;
    }

    const rec = this.createWebContentsView(url, this.activeWorkspaceId);
    this.peekView = rec.view;
    this.peekState = {
      open: true,
      url,
      title: extractHostname(url),
      isLoading: true,
    };

    const wc = rec.view.webContents;
    this.shield.registerWebContents(wc.id, `peek-${this.windowId}`, url);
    this.attachSharedContextMenuAndPopups(wc, { isPeek: true });

    // Allow Esc even when focus is inside the Peek WebContentsView
    wc.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        this.closePeek();
      }
    });

    wc.on('did-start-loading', () => {
      this.peekState = { ...this.peekState, isLoading: true };
      this.onChanged();
    });
    wc.on('did-stop-loading', () => {
      this.peekState = { ...this.peekState, isLoading: false };
      this.onChanged();
    });
    wc.on('did-navigate', (_e, nextUrl) => {
      this.peekState = { ...this.peekState, url: nextUrl };
      this.shield.registerWebContents(wc.id, `peek-${this.windowId}`, nextUrl);
      this.onChanged();
    });
    wc.on('page-title-updated', (_e, title) => {
      this.peekState = { ...this.peekState, title };
      this.onChanged();
    });

    void wc.loadURL(url).catch(() => {});
    this.onLayoutNeeded();
    this.onChanged();
  }

  public closePeek(): void {
    if (!this.peekView && !this.peekState.open) return;
    if (this.peekView) {
      this.shield.unregisterWebContents(this.peekView.webContents.id);
      try {
        if (!this.peekView.webContents.isDestroyed()) this.peekView.webContents.close();
      } catch {
        // Ignore
      }
      this.peekView = null;
    }
    this.peekState = { open: false, url: '', title: '', isLoading: false };
    this.onLayoutNeeded();
    this.onChanged();
  }

  public promotePeekToTab(): void {
    const url = this.peekState.url;
    this.closePeek();
    if (url) {
      this.createTab(url, { activate: true });
    }
  }

  public peekBack(): void {
    if (this.peekView?.webContents.navigationHistory.canGoBack()) {
      this.peekView.webContents.navigationHistory.goBack();
    }
  }

  public peekReload(): void {
    this.peekView?.webContents.reload();
  }

  // ---------------- Reader Mode, Smart Dark Mode, PiP, Media, Picker ----------------
  public toggleReaderMode(): void {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    const view = this.getActiveView();
    if (!tab || !view || tab.url.startsWith('min://')) return;
    view.webContents.send(IPC.READER_TOGGLE, this.settings.locale);
  }

  public setReaderModeState(webContentsId: number, active: boolean): void {
    const tabId = this.getTabIdByWebContentsId(webContentsId);
    if (!tabId) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || tab.isReaderMode === active) return;
    tab.isReaderMode = active;
    this.onChanged();
  }

  public async toggleSmartDarkMode(): Promise<boolean> {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    const view = this.getActiveView();
    if (!tab || !view || tab.url.startsWith('min://')) return false;

    const next = !tab.isDarkMode;
    tab.isDarkMode = next;
    const domain = extractHostname(tab.url);
    if (!this.isIncognito) {
      this.db.setSiteDarkMode(domain, next);
    }
    try {
      await view.webContents.executeJavaScript(buildToggleSmartDarkScript(next));
    } catch {
      // Ignore
    }
    this.onChanged();
    return next;
  }

  public async togglePictureInPicture(targetTabId?: string): Promise<boolean> {
    const preferredId =
      targetTabId ??
      this.tabs.find((t) => t.id === this.activeTabId)?.id ??
      this.tabs.find((t) => t.isAudioPlaying)?.id;
    if (!preferredId) return false;
    const wc = this.liveViews.get(preferredId)?.view.webContents;
    if (!wc || wc.isDestroyed()) return false;

    try {
      const ok = await wc.executeJavaScript(`(async () => {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
          return false;
        }
        const videos = [...document.querySelectorAll('video')].filter(v => v.readyState >= 2 && v.videoWidth > 0);
        if (!videos.length) return false;
        videos.sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight));
        const target = videos.find(v => !v.paused) || videos[0];
        target.removeAttribute('disablePictureInPicture');
        await target.requestPictureInPicture();
        return true;
      })();`);
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  public async toggleMediaPlayPause(tabId: string): Promise<void> {
    const wc = this.liveViews.get(tabId)?.view.webContents;
    if (!wc || wc.isDestroyed()) return;
    try {
      await wc.executeJavaScript(`(() => {
        const media = [...document.querySelectorAll('video, audio')];
        const playing = media.find(m => !m.paused);
        if (playing) { playing.pause(); return; }
        if (media[0]) media[0].play().catch(() => {});
      })();`);
    } catch {
      // Ignore
    }
  }

  public dismissMediaSummary(): void {
    this.lastMediaTabId = null;
    this.onChanged();
  }

  public startElementPicker(): void {
    const view = this.getActiveView();
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!view || !tab || tab.url.startsWith('min://')) return;
    view.webContents.send(IPC.PICKER_START, this.settings.locale);
  }

  public toggleWebPanel(panelId: string): void {
    if (this.activeWebPanelId === panelId) {
      this.activeWebPanelId = null;
      this.onLayoutNeeded();
      this.onChanged();
      return;
    }

    const panel = this.webPanels.find((p) => p.id === panelId);
    if (!panel) return;

    // Close AI Sidebar if open so right-side slot is clean
    if (this.aiSidebar.getState().open) {
      this.aiSidebar.toggle(false);
    }
    this.activeWebPanelId = panelId;
    if (!this.webPanelViews.has(panelId)) {
      const rec = this.createWebContentsView(panel.url, this.activeWorkspaceId);
      if (!rec.isInternal) {
        this.shield.registerWebContents(rec.view.webContents.id, `panel-${panelId}`, panel.url);
        this.attachSharedContextMenuAndPopups(rec.view.webContents, {});
      }
      void rec.view.webContents.loadURL(panel.url).catch(() => {});
      this.webPanelViews.set(panelId, rec.view);
    }

    this.onLayoutNeeded();
    this.onChanged();
  }

  public closeSidePanel(): void {
    let changed = false;
    if (this.activeWebPanelId !== null) {
      this.activeWebPanelId = null;
      changed = true;
    }
    if (this.aiSidebar.getState().open) {
      this.aiSidebar.toggle(false);
      changed = true;
    }
    if (changed) {
      this.onLayoutNeeded();
      this.onChanged();
    }
  }

  public switchWorkspace(workspaceId: string): void {
    if (this.isIncognito || !this.workspaces.some((w) => w.id === workspaceId)) return;
    if (this.activeWorkspaceId === workspaceId) return;

    this.activeWorkspaceId = workspaceId;
    this.splitTabId = null;
    const wsTabs = this.tabs.filter((t) => t.workspaceId === workspaceId);
    if (wsTabs.length > 0) {
      const mostRecent = [...wsTabs].sort((a, b) => b.lastActiveAt - a.lastActiveAt)[0];
      this.activateTab(mostRecent.id);
    } else {
      this.createTab('min://newtab', { activate: true, workspaceId });
    }
  }

  public createWorkspace(
    nameOrInput: string | { name: string; icon?: Workspace['icon']; accentColor?: string },
  ): Workspace {
    const rawName = typeof nameOrInput === 'string' ? nameOrInput : nameOrInput.name;
    const icon = typeof nameOrInput === 'string' ? 'globe' : (nameOrInput.icon ?? 'globe');
    const accentColor =
      typeof nameOrInput === 'string' ? '#7DA6B8' : (nameOrInput.accentColor ?? '#7DA6B8');
    const clean = rawName.trim() || (this.settings.locale === 'vi' ? 'Workspace mới' : 'New Workspace');
    const id = `ws-${Date.now()}`;
    const ws: Workspace = {
      id,
      name: clean,
      icon,
      accentColor,
      partition: `persist:${id}`,
      sortOrder: this.workspaces.length,
    };
    this.workspaces.push(ws);
    if (!this.isIncognito) this.db.addWorkspace(ws);
    this.switchWorkspace(ws.id);
    return ws;
  }

  public getActiveTabId(): string | null {
    return this.activeTabId;
  }

  public getActiveView(): WebContentsView | null {
    return this.activeTabId ? (this.liveViews.get(this.activeTabId)?.view ?? null) : null;
  }

  /**
   * Returns the active web view if it's a public page, or the most recently active non-internal web view
   * (useful when triggering a screenshot directly from `min://screenshot`).
   */
  public getBestCaptureTarget(): { view: WebContentsView; tab: TabState } | null {
    const activeTab = this.tabs.find((t) => t.id === this.activeTabId);
    if (activeTab && !activeTab.url.startsWith('min://')) {
      const v = this.liveViews.get(activeTab.id)?.view;
      if (v) return { view: v, tab: activeTab };
    }
    const candidates = this.tabs
      .filter((t) => !t.url.startsWith('min://') && this.liveViews.has(t.id))
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt);
    if (candidates[0]) {
      const v = this.liveViews.get(candidates[0].id)?.view;
      if (v) return { view: v, tab: candidates[0] };
    }
    const fallbackView = this.getActiveView();
    if (fallbackView && activeTab) return { view: fallbackView, tab: activeTab };
    return null;
  }

  public getSplitView(): WebContentsView | null {
    return this.splitTabId ? (this.liveViews.get(this.splitTabId)?.view ?? null) : null;
  }

  public getActiveWebPanelView(): WebContentsView | null {
    return this.activeWebPanelId ? (this.webPanelViews.get(this.activeWebPanelId) ?? null) : null;
  }

  public getAiSidebarView(): WebContentsView | null {
    return this.aiSidebar.getActiveView();
  }

  public toggleAiSidebar(forceOpen?: boolean): void {
    const nextOpen = forceOpen !== undefined ? forceOpen : !this.aiSidebar.getState().open;
    if (nextOpen) {
      this.activeWebPanelId = null;
    }
    this.aiSidebar.toggle(nextOpen);
  }

  public setAiProvider(provider: AiProviderId): void {
    this.activeWebPanelId = null;
    this.aiSidebar.setProvider(provider);
  }

  public reloadAiSidebar(): void {
    this.aiSidebar.reload();
  }

  public promoteAiSidebarToTab(): void {
    const url = this.aiSidebar.getCurrentUrl();
    this.aiSidebar.toggle(false);
    this.createTab(url, { activate: true });
  }

  public async runAiPageAction(
    action: AiQuickAction,
    explicitSelection?: string,
  ): Promise<{ injected: boolean; copiedToClipboard: boolean }> {
    this.activeWebPanelId = null;
    const target = this.getBestCaptureTarget();
    return this.aiSidebar.runPageAction(
      action,
      target?.view.webContents ?? null,
      this.settings.locale,
      explicitSelection,
    );
  }

  // ---------------- Translate, Read Aloud, Site Info, Task Manager, Collections ----------------
  public togglePageTranslate(): void {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    const view = this.getActiveView();
    if (!tab || !view || tab.url.startsWith('min://')) return;
    view.webContents.send(IPC.TRANSLATE_TOGGLE_PAGE, {
      targetLang: this.settings.translateTargetLang || this.settings.locale || 'vi',
      locale: this.settings.locale,
    });
  }

  public setTabTranslatedState(webContentsId: number, translated: boolean): void {
    const tabId = this.getTabIdByWebContentsId(webContentsId);
    if (!tabId) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || Boolean(tab.isTranslated) === translated) return;
    tab.isTranslated = translated;
    this.onChanged();
  }

  public async translateSelectionOnWebContents(wc: Electron.WebContents, text: string): Promise<void> {
    if (wc.isDestroyed() || !text.trim()) return;
    const targetLang = this.settings.translateTargetLang || this.settings.locale || 'vi';
    try {
      const translated = await translateSingleText(text, targetLang);
      if (!wc.isDestroyed()) {
        wc.send(IPC.TRANSLATE_SELECTION, {
          original: text.slice(0, 600),
          translated,
          locale: this.settings.locale,
        });
      }
    } catch {
      // Ignore transient network failure
    }
  }

  public toggleReadAloud(): void {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    const view = this.getActiveView();
    if (!tab || !view || tab.url.startsWith('min://')) return;
    view.webContents.send(IPC.READ_ALOUD_TOGGLE, {
      locale: this.settings.locale,
    });
  }

  public setTabReadAloudState(webContentsId: number, active: boolean): void {
    const tabId = this.getTabIdByWebContentsId(webContentsId);
    if (!tabId) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || Boolean(tab.isReadAloudActive) === active) return;
    tab.isReadAloudActive = active;
    this.onChanged();
  }

  public openCollectionAsTabGroup(collectionId: string): void {
    const col = this.db.listCollections().find((c) => c.id === collectionId);
    const items = this.db.listCollectionItems(collectionId).filter((it) => it.url && it.url.startsWith('http'));
    if (!col || items.length === 0) return;
    const firstTab = this.createTab(items[0].url!, { activate: true });
    const group = this.createTabGroup(col.name, col.color, firstTab.id);
    for (const item of items.slice(1, 20)) {
      this.createTab(item.url!, { activate: false, groupId: group.id });
    }
  }

  public async getActiveSiteInfo(): Promise<SiteInfoSnapshot | null> {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!tab) return null;
    const url = tab.url;
    const isInternal = url.startsWith('min://') || url.startsWith('about:');
    let protocol = 'min:';
    let origin = '';
    try {
      const u = new URL(url);
      protocol = u.protocol;
      origin = u.origin;
    } catch {
      // Ignore
    }
    const domain = extractHostname(url);
    const isSecure = protocol === 'https:' || isInternal;
    let cookieCount = 0;

    const view = this.getActiveView();
    if (!isInternal && view && !view.webContents.isDestroyed() && domain) {
      try {
        const cookies = await view.webContents.session.cookies.get({ domain });
        cookieCount = cookies.length;
      } catch {
        cookieCount = 0;
      }
    }

    let hostForCert = '';
    try {
      hostForCert = new URL(url).hostname.toLowerCase();
    } catch {
      hostForCert = domain.toLowerCase();
    }
    const cert = this.tabCerts.get(tab.id) ?? this.hostCerts.get(hostForCert) ?? this.hostCerts.get(domain.toLowerCase());
    return {
      url,
      domain,
      origin,
      protocol,
      isSecure,
      isInternal,
      certificateIssuer: cert?.issuer ?? null,
      certificateValidTo: cert?.validTo ?? null,
      cookieCount,
      permissions: isInternal ? [] : this.permissions.getDomainPermissionsSummary(domain),
      isForgetful: isInternal ? false : this.db.getSiteForgetful(domain),
      isScriptsBlocked: isInternal ? false : this.db.getSiteBlockScripts(domain),
      isShieldEnabled: tab.isShieldEnabled,
      zoomFactor: tab.zoomFactor,
      isDarkMode: tab.isDarkMode,
    };
  }

  public async clearActiveSiteData(): Promise<boolean> {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    const view = this.getActiveView();
    if (!tab || !view || view.webContents.isDestroyed() || tab.url.startsWith('min://')) return false;
    try {
      const origin = new URL(tab.url).origin;
      await view.webContents.session.clearStorageData({
        origin,
        storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'],
      });
      return true;
    } catch {
      return false;
    }
  }

  public toggleActiveSiteForgetful(): boolean {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!tab || tab.url.startsWith('min://')) return false;
    const domain = extractHostname(tab.url);
    const next = !this.db.getSiteForgetful(domain);
    this.db.setSiteForgetful(domain, next);
    this.onChanged();
    return next;
  }

  public toggleActiveSiteScripts(): boolean {
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!tab || tab.url.startsWith('min://')) return false;
    const domain = extractHostname(tab.url);
    const next = !this.shield.isScriptsBlockedForDomain(domain);
    this.shield.setSiteBlockScripts(domain, next);
    this.reload(tab.id);
    this.onChanged();
    return next;
  }

  public getTaskManagerRows(): TaskManagerRow[] {
    const metrics = app.getAppMetrics();
    const protectedPids = this.getProtectedPids?.() ?? new Set<number>([process.pid]);
    const pidToTabs = new Map<number, TabState[]>();
    for (const [tabId, rec] of this.liveViews.entries()) {
      if (rec.view.webContents.isDestroyed()) continue;
      const pid = rec.view.webContents.getOSProcessId();
      const tab = this.tabs.find((t) => t.id === tabId);
      if (pid && tab) {
        const list = pidToTabs.get(pid) ?? [];
        list.push(tab);
        pidToTabs.set(pid, list);
      }
    }

    const rows: TaskManagerRow[] = [];
    for (const m of metrics) {
      const memKB =
        typeof m.memory?.privateBytes === 'number' && m.memory.privateBytes > 0
          ? m.memory.privateBytes
          : (m.memory?.workingSetSize ?? 0);
      const memMB = Math.round(memKB / 1024);
      const cpuPercent = Math.round((m.cpu?.percentCPUUsage ?? 0) * 10) / 10;
      const matchedTabs = pidToTabs.get(m.pid);
      const isProtected = protectedPids.has(m.pid) || m.type === 'Browser';

      if (matchedTabs && matchedTabs.length > 0) {
        const perTabMB = Math.round(memMB / matchedTabs.length);
        for (const t of matchedTabs) {
          rows.push({
            pid: m.pid,
            type: 'Tab',
            title: t.title || extractHostname(t.url),
            url: t.url,
            tabId: t.id,
            cpuPercent,
            memoryMB: perTabMB,
            protected: false,
          });
        }
      } else {
        rows.push({
          pid: m.pid,
          type: m.type,
          title:
            m.type === 'Browser'
              ? 'MinBrowser Main'
              : isProtected
                ? 'MinBrowser UI Shell'
                : `${m.type} Process`,
          url: '',
          tabId: null,
          cpuPercent,
          memoryMB: memMB,
          protected: isProtected,
        });
      }
    }

    return rows.sort((a, b) => b.memoryMB - a.memoryMB);
  }

  public killTaskProcess(pid: number, tabId: string | null): boolean {
    const protectedPids = this.getProtectedPids?.() ?? new Set<number>([process.pid]);
    if (tabId) {
      const rec = this.liveViews.get(tabId);
      if (rec && !rec.view.webContents.isDestroyed()) {
        try {
          rec.view.webContents.forcefullyCrashRenderer();
          this.hibernateTab(tabId);
          return true;
        } catch {
          return false;
        }
      }
    }
    if (protectedPids.has(pid)) return false;
    try {
      process.kill(pid);
      return true;
    } catch {
      return false;
    }
  }

  public getTabThumbnail(tabId: string): string | null {
    return this.tabThumbnails.get(tabId) ?? null;
  }

  private async captureThumbnailForTab(tabId: string): Promise<void> {
    const rec = this.liveViews.get(tabId);
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!rec || !tab || tab.url.startsWith('min://') || rec.view.webContents.isDestroyed()) return;
    try {
      const img = await rec.view.webContents.capturePage();
      if (img.isEmpty()) return;
      const resized = img.resize({ width: 260, quality: 'good' });
      const dataUrl = `data:image/jpeg;base64,${resized.toJPEG(62).toString('base64')}`;
      this.tabThumbnails.delete(tabId);
      this.tabThumbnails.set(tabId, dataUrl);
      // Bound LRU cache strictly to 20 tabs (~200KB RAM total)
      while (this.tabThumbnails.size > 20) {
        const oldest = this.tabThumbnails.keys().next().value;
        if (oldest) this.tabThumbnails.delete(oldest);
      }
    } catch {
      // Ignore transient capture errors
    }
  }

  public ownsWebContents(webContentsId: number): boolean {
    if (this.aiSidebar.ownsWebContents(webContentsId)) return true;
    if (this.peekView && !this.peekView.webContents.isDestroyed() && this.peekView.webContents.id === webContentsId) {
      return true;
    }
    for (const rec of this.liveViews.values()) {
      if (rec.view.webContents.id === webContentsId) return true;
    }
    for (const v of this.webPanelViews.values()) {
      if (v.webContents.id === webContentsId) return true;
    }
    return false;
  }

  public getTabIdByWebContentsId(webContentsId: number): string | null {
    for (const [tabId, rec] of this.liveViews.entries()) {
      if (rec.view.webContents.id === webContentsId) return tabId;
    }
    return null;
  }

  public updateTabScroll(webContentsId: number, scrollY: number): void {
    const tabId = this.getTabIdByWebContentsId(webContentsId);
    if (!tabId) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    if (tab) tab.scrollY = scrollY;
  }

  public updateTabFormDirty(webContentsId: number, isDirty: boolean): void {
    const tabId = this.getTabIdByWebContentsId(webContentsId);
    if (!tabId) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    if (tab) tab.hasFormDirty = isDirty;
  }

  public setTabMediaCapture(webContentsId: number, active: boolean): void {
    const tabId = this.getTabIdByWebContentsId(webContentsId);
    if (!tabId) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    if (tab) tab.hasActiveMediaCapture = active;
  }

  public openDevToolsForActive(): void {
    const view = this.getActiveView();
    if (!view) return;
    if (view.webContents.isDevToolsOpened()) {
      view.webContents.closeDevTools();
    } else {
      view.webContents.openDevTools({ mode: 'detach' });
    }
  }

  public getOmniboxSuggestions(query: string): OmniboxSuggestion[] {
    const q = query.trim();
    const qLower = q.toLowerCase();
    const suggestions: OmniboxSuggestion[] = [];

    if (q) {
      for (const tab of this.tabs) {
        if (tab.title.toLowerCase().includes(qLower) || tab.url.toLowerCase().includes(qLower)) {
          suggestions.push({
            id: `tab:${tab.id}`,
            kind: 'tab',
            title: tab.title,
            subtitle: extractHostname(tab.url),
            url: tab.url,
            tabId: tab.id,
            badge: tab.isHibernated
              ? this.settings.locale === 'vi'
                ? 'Ngủ đông'
                : 'Sleeping'
              : this.settings.locale === 'vi'
                ? 'Đang mở'
                : 'Switch tab',
          });
          if (suggestions.length >= 3) break;
        }
      }
    }

    const bookmarks = this.db.getBookmarks();
    for (const bm of bookmarks) {
      if (!q || bm.title.toLowerCase().includes(qLower) || bm.url.toLowerCase().includes(qLower)) {
        suggestions.push({
          id: `bm:${bm.id}`,
          kind: 'bookmark',
          title: bm.title,
          subtitle: extractHostname(bm.url),
          url: bm.url,
        });
        if (suggestions.length >= 6) break;
      }
    }

    const history = this.db.queryHistory(q, 6);
    const seenUrls = new Set(suggestions.map((s) => s.url));
    for (const h of history) {
      if (seenUrls.has(h.url)) continue;
      seenUrls.add(h.url);
      suggestions.push({
        id: `hist:${h.id}`,
        kind: 'history',
        title: h.title,
        subtitle: extractHostname(h.url),
        url: h.url,
      });
    }

    if (q) {
      const resolved = resolveOmniboxInput(q, this.settings.searchEngine, this.db.listSiteSearchEngines());
      suggestions.unshift({
        id: 'primary-action',
        kind: resolved.kind,
        title:
          resolved.kind === 'bang' ? `${resolved.bangName}: ${q.slice(q.indexOf(' ') + 1)}` : q,
        subtitle:
          resolved.kind === 'url'
            ? resolved.url
            : resolved.kind === 'bang'
              ? this.settings.locale === 'vi'
                ? `Tìm nhanh trên ${resolved.bangName}`
                : `Quick search on ${resolved.bangName}`
              : this.settings.locale === 'vi'
                ? `Tìm kiếm trên ${SEARCH_ENGINES[this.settings.searchEngine]?.name ?? 'Google'}`
                : `Search on ${SEARCH_ENGINES[this.settings.searchEngine]?.name ?? 'Google'}`,
        url: resolved.url,
      });

      const smart = evaluateOmniboxSmartQuery(q);
      if (smart) {
        suggestions.unshift({
          id: 'smart-eval',
          kind: smart.kind,
          title: smart.title,
          subtitle: smart.subtitle,
          url: '',
          swatchColor: smart.swatchColor,
          copyValue: smart.copyValue,
          badge: this.settings.locale === 'vi' ? 'Sao chép' : 'Copy',
        });
      }
    }

    return suggestions.slice(0, 8);
  }

  public getSnapshot(isMaximized: boolean, isFullscreen: boolean): BrowserSnapshot {
    const activeTab = this.tabs.find((t) => t.id === this.activeTabId) ?? null;
    const playingTab =
      this.tabs.find((t) => t.isAudioPlaying) ??
      (this.lastMediaTabId ? this.tabs.find((t) => t.id === this.lastMediaTabId && !t.isHibernated) : null) ??
      null;

    const media: MediaSummary | null = playingTab
      ? {
          tabId: playingTab.id,
          title: playingTab.title,
          domain: extractHostname(playingTab.url),
          favicon: playingTab.favicon,
          isPlaying: playingTab.isAudioPlaying,
          isMuted: playingTab.isMuted,
        }
      : null;

    const enrichedTabs = this.tabs.map((t) => ({
      ...t,
      shieldBlockedCount: this.shield.getTabBlockedCount(t.id),
      isShieldEnabled: this.shield.isEnabledForDomain(extractHostname(t.url)),
      hasThumbnail: this.tabThumbnails.has(t.id),
      thumbnailDataUrl: null,
    }));

    const activeView = this.getActiveView();
    const activeWcId = activeView && !activeView.webContents.isDestroyed() ? activeView.webContents.id : null;

    return {
      isIncognito: this.isIncognito,
      isGuest: this.isGuest,
      profileId: this.profileId,
      profileName: this.profileName,
      profileColor: this.profileColor,
      appVersion: app.getVersion(),
      workspaces: this.workspaces,
      activeWorkspaceId: this.activeWorkspaceId,
      tabGroups: this.tabGroups,
      tabs: enrichedTabs,
      activeTabId: this.activeTabId,
      splitTabId: this.splitTabId,
      splitRatio: this.splitRatio,
      peek: this.peekState,
      aiSidebar: this.aiSidebar.getState(),
      activeWebPanelId: this.activeWebPanelId,
      webPanels: this.webPanels,
      settings: this.settings,
      shield: this.shield.getStats(this.activeTabId, activeTab?.url ?? 'min://newtab'),
      eco: this.ecoStats,
      media,
      downloads: this.downloads.list().slice(0, 20),
      activeDownloadsCount: this.downloads.getActiveCount(),
      extensions: this.extensions.list(this.isIncognito),
      pendingPermission: this.permissions.getPendingForWebContents(activeWcId),
      pendingSaveCredential: this.isIncognito ? null : this.vault.getPendingSavePrompt(this.windowId, this.activeTabId),
      findState: this.findState,
      widevine: this.widevine.getStatus(),
      bookmarksBarItems: this.settings.showBookmarksBar ? this.db.getBookmarks().slice(0, 14) : [],
      readingListUnreadCount: this.db.getReadingListUnreadCount(),
      collectionsCount: this.db.listCollections().length,
      recentlyClosedTabs: [...this.closedStack].reverse().slice(0, 10),
      isMaximized,
      isFullscreen,
    };
  }

  private startEcoWatchdogs(): void {
    this.ecoCheckInterval = setInterval(() => {
      const candidates = selectTabsToHibernate({
        tabs: this.tabs,
        activeTabId: this.activeTabId,
        splitTabId: this.splitTabId,
        settings: this.settings,
        now: Date.now(),
      });
      for (const tab of candidates) {
        this.hibernateTab(tab.id);
      }
    }, 30_000);

    this.metricsInterval = setInterval(() => {
      this.sampleMemoryMetrics();
    }, 5_000);

    this.initialMetricsTimer = setTimeout(() => {
      this.initialMetricsTimer = null;
      this.sampleMemoryMetrics();
    }, 1500);
  }

  private sampleMemoryMetrics(): void {
    if (this.disposed || this.isWindowMinimized?.()) return;
    try {
      const appMetrics = app.getAppMetrics();
      const pidToTabIds = new Map<number, string[]>();
      const pidToTabId = new Map<number, string>();
      for (const [tabId, rec] of this.liveViews.entries()) {
        if (!rec.view.webContents.isDestroyed()) {
          const pid = rec.view.webContents.getOSProcessId();
          if (pid) {
            pidToTabId.set(pid, tabId);
            const list = pidToTabIds.get(pid) ?? [];
            list.push(tabId);
            pidToTabIds.set(pid, list);
          }
        }
      }

      const samples = appMetrics.map((m) => ({
        pid: m.pid,
        type: m.type,
        workingSetSizeKB:
          typeof m.memory?.privateBytes === 'number' && m.memory.privateBytes > 0
            ? m.memory.privateBytes
            : (m.memory?.workingSetSize ?? 0),
      }));

      const { stats, tabMemoryKB } = computeEcoStats(
        samples,
        this.tabs,
        pidToTabId,
        this.hibernatedSavedKB,
      );

      // Divide shared renderer PID memory evenly across tabs sharing that PID
      const sampleByPid = new Map(samples.map((s) => [s.pid, s.workingSetSizeKB]));
      for (const [pid, ids] of pidToTabIds.entries()) {
        if (ids.length > 1) {
          const sharedPerTab = Math.round((sampleByPid.get(pid) ?? 0) / ids.length);
          for (const id of ids) tabMemoryKB.set(id, sharedPerTab);
        }
      }

      this.ecoStats = stats;
      const tabMemRecord: Record<string, number> = {};
      for (const tab of this.tabs) {
        tab.memoryKB = tab.isHibernated ? 0 : (tabMemoryKB.get(tab.id) ?? tab.memoryKB);
        tabMemRecord[tab.id] = tab.memoryKB;
      }

      if (this.onEcoUpdated) {
        this.onEcoUpdated({ eco: stats, tabMemoryKB: tabMemRecord });
      } else {
        this.onChanged();
      }
    } catch {
      // Ignore transient shutdown errors
    }
  }

  private schedulePersist(): void {
    if (!this.restoreSessionEnabled) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistNow();
    }, 800);
  }

  public persistNow(): void {
    if (!this.restoreSessionEnabled) return;
    const persistedTabs: PersistedSessionTab[] = this.tabs.map((t, index) => ({
      id: t.id,
      workspaceId: t.workspaceId,
      groupId: t.groupId,
      url: t.url,
      title: t.title,
      favicon: t.favicon,
      isPinned: t.isPinned,
      scrollY: t.scrollY,
      sortOrder: index,
    }));

    this.db.saveSession({
      activeWorkspaceId: this.activeWorkspaceId,
      activeTabId: this.activeTabId,
      tabs: persistedTabs,
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.closePeek();
    if (this.ownsForgetful) {
      this.forgetful.dispose();
    } else {
      for (const t of this.tabs) {
        this.forgetful.onTabClosed(`${this.windowId}:${t.id}`);
      }
    }
    this.aiSidebar.dispose();
    if (this.ecoCheckInterval) clearInterval(this.ecoCheckInterval);
    if (this.metricsInterval) clearInterval(this.metricsInterval);
    if (this.initialMetricsTimer) clearTimeout(this.initialMetricsTimer);
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistNow();
    for (const tabId of [...this.liveViews.keys()]) {
      this.destroyLiveView(tabId);
    }
    for (const view of this.webPanelViews.values()) {
      this.shield.unregisterWebContents(view.webContents.id);
      try {
        if (!view.webContents.isDestroyed()) view.webContents.close();
      } catch {
        // Ignore
      }
    }
    this.webPanelViews.clear();
    if (this.isIncognito) {
      this.extensions.detachSession(session.fromPartition(this.incognitoPartition));
    }
  }
}

export type { BrowserWindow };
