import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, clipboard, dialog, screen, session, WebContentsView } from 'electron';
import {
  DEFAULT_WEB_PANELS,
  extractHostname,
  resolveOmniboxInput,
  type BrowserSettings,
  type BrowserSnapshot,
  type EcoStats,
  type FindInPageState,
  type MediaSummary,
  type OmniboxSuggestion,
  type PeekPreviewState,
  type TabGroup,
  type TabState,
  type WebPanelItem,
  type Workspace,
} from '@minbrowser/shared';
import type { DownloadManager } from '../downloads/DownloadManager';
import type { WidevineManager } from '../drm/WidevineManager';
import type { ExtensionManager } from '../extensions/ExtensionManager';
import { buildToggleSmartDarkScript } from '../features/SmartDarkMode';
import { buildWebPageContextMenu } from '../menu/ContextMenuBuilder';
import type { ContextMenuManager } from '../menu/ContextMenuManager';
import type { PermissionManager } from '../permissions/PermissionManager';
import { attachMinProtocolToSession } from '../protocol/MinProtocol';
import type { ShieldManager } from '../shield/ShieldManager';
import type { MinDatabase, PersistedSessionTab } from '../storage/Database';
import type { PasswordVault } from '../vault/PasswordVault';
import { computeEcoStats, selectTabsToHibernate } from './AdaptiveEcoEngine';

interface LiveViewRecord {
  view: WebContentsView;
  isInternal: boolean;
}

const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0];

export interface TabManagerDeps {
  db: MinDatabase;
  shield: ShieldManager;
  downloads: DownloadManager;
  permissions: PermissionManager;
  extensions: ExtensionManager;
  widevine: WidevineManager;
  vault: PasswordVault;
  contextMenu: ContextMenuManager;
  onOpenIncognitoUrl: (url: string) => void;
  onCaptureScreenshot: (mode: 'visible' | 'fullpage') => void;
  isIncognito: boolean;
  preloadDir: string;
  rendererOutDir: string;
  onChanged: () => void;
  onLayoutNeeded: () => void;
}

export class TabManager {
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
  public readonly isIncognito: boolean;
  private readonly incognitoPartition: string;
  private readonly preloadDir: string;
  private readonly rendererOutDir: string;
  private readonly onChanged: () => void;
  private readonly onLayoutNeeded: () => void;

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
  private closedStack: Array<{ url: string; title: string; workspaceId: string }> = [];

  private ecoStats: EcoStats = {
    totalMemoryMB: 0,
    shellMemoryMB: 0,
    activeRendererCount: 0,
    hibernatedTabCount: 0,
    estimatedSavedMB: 0,
  };

  private ecoCheckInterval: NodeJS.Timeout | null = null;
  private metricsInterval: NodeJS.Timeout | null = null;
  private persistTimer: NodeJS.Timeout | null = null;

  constructor(deps: TabManagerDeps) {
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
    this.isIncognito = deps.isIncognito;
    this.incognitoPartition = `incognito-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.preloadDir = deps.preloadDir;
    this.rendererOutDir = deps.rendererOutDir;
    this.onChanged = deps.onChanged;
    this.onLayoutNeeded = deps.onLayoutNeeded;

    this.settings = this.db.getSettings();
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

  public syncSettingsFromShared(next: BrowserSettings): void {
    this.settings = next;
    this.onLayoutNeeded();
    this.onChanged();
  }

  public updateSettings(patch: Partial<BrowserSettings>): BrowserSettings {
    this.settings = { ...this.settings, ...patch };
    this.db.saveSettings(this.settings);
    this.onLayoutNeeded();
    this.onChanged();
    return this.settings;
  }

  public getFindState(): FindInPageState {
    return this.findState;
  }

  public getActiveWorkspacePartition(): string {
    return this.getWorkspacePartition(this.activeWorkspaceId);
  }

  private restorePreviousSessionOrBootstrap(): void {
    if (!this.isIncognito) {
      const saved = this.db.getSession();
      if (saved && saved.tabs.length > 0) {
        if (this.workspaces.some((w) => w.id === saved.activeWorkspaceId)) {
          this.activeWorkspaceId = saved.activeWorkspaceId;
        }

        const now = Date.now();
        for (const st of saved.tabs) {
          const isActive = st.id === saved.activeTabId;
          const shouldStartHibernated = !isActive && !st.url.startsWith('min://');
          const domain = extractHostname(st.url);
          const tab: TabState = {
            id: st.id,
            workspaceId: st.workspaceId,
            groupId: st.groupId ?? null,
            url: st.url,
            title: st.title || domain || 'Tab mới',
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
          if (!shouldStartHibernated && isActive) {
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
    const partition = isInternal ? 'persist:min-internal' : this.getWorkspacePartition(workspaceId);
    const preloadPath = join(this.preloadDir, isInternal ? 'internal.cjs' : 'content.cjs');

    const ses = session.fromPartition(partition);
    attachMinProtocolToSession(ses, this.rendererOutDir);
    if (!isInternal) {
      this.shield.attachToSession(ses);
      this.downloads.attachToSession(ses);
      this.permissions.attachToSession(ses);
      if (!this.isIncognito) {
        void this.extensions.attachToSession(ses);
      }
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

    view.setBackgroundColor('#151A20');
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
      tab.canGoBack = wc.navigationHistory.canGoBack();
      tab.canGoForward = wc.navigationHistory.canGoForward();
      this.onChanged();
    });

    wc.on('did-navigate', (_e, url) => {
      const tab = getTab();
      if (!tab) return;
      const domain = extractHostname(url);
      tab.url = url;
      tab.canGoBack = wc.navigationHistory.canGoBack();
      tab.canGoForward = wc.navigationHistory.canGoForward();
      tab.hasFormDirty = false;
      tab.isBookmarked = this.db.isBookmarked(url);
      tab.isReaderMode = false;
      tab.isDarkMode = this.db.getSiteDarkMode(domain);
      tab.isShieldEnabled = this.shield.isEnabledForDomain(domain);
      tab.zoomFactor = this.db.getSiteZoom(domain);
      wc.setZoomFactor(tab.zoomFactor);

      this.shield.resetTabStats(tabId);
      if (!url.startsWith('min://')) {
        this.shield.registerWebContents(wc.id, tabId, url);
        if (!this.isIncognito) {
          this.db.recordVisit(url, tab.title, tab.favicon);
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
      tab.canGoBack = wc.navigationHistory.canGoBack();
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
        this.db.recordVisit(tab.url, title, tab.favicon);
      }
      this.schedulePersist();
      this.onChanged();
    });

    wc.on('page-favicon-updated', (_e, favicons) => {
      const tab = getTab();
      if (!tab || !favicons.length) return;
      tab.favicon = favicons[0];
      if (!tab.url.startsWith('min://') && !this.isIncognito) {
        this.db.recordVisit(tab.url, tab.title, tab.favicon);
      }
      this.onChanged();
    });

    wc.on('media-started-playing', () => {
      const tab = getTab();
      if (!tab) return;
      tab.isAudioPlaying = true;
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
        if (tab.scrollY > 0) {
          const y = Math.round(tab.scrollY);
          void wc.executeJavaScript(`window.scrollTo(0, ${y});`).catch(() => {});
        }
      }
    });

    // Custom Mica Context Menu for Web Pages (zero OS mismatch, full context intelligence)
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
          canGoBack: wc.navigationHistory.canGoBack(),
          canGoForward: wc.navigationHistory.canGoForward(),
          isBookmarked: Boolean(tab?.isBookmarked),
          isReaderMode: Boolean(tab?.isReaderMode),
          isDarkMode: Boolean(tab?.isDarkMode),
          cleanUrl: (raw) => this.shield.stripUrl(raw) ?? raw,
          onReplaceMisspelling: (word) => wc.replaceMisspelling(word),
          onAddToDictionary: (word) => wc.session.addWordToSpellCheckerDictionary(word),
          onOpenNewTab: (url, activate) => this.createTab(url, { activate }),
          onOpenPeek: (url) => this.openPeek(url),
          onOpenSplitView: (url) => this.openUrlInSplitView(url),
          onOpenIncognito: (url) => this.onOpenIncognitoUrl(url),
          onCopyText: (text) => void clipboard.writeText(text),
          onCopyImage: () => wc.copyImageAt(params.x, params.y),
          onSaveImage: (url) => wc.downloadURL(url),
          onVideoPip: () => void this.togglePictureInPicture(tabId),
          onCut: () => wc.cut(),
          onCopy: () => wc.copy(),
          onPaste: () => wc.paste(),
          onSelectAll: () => wc.selectAll(),
          onBack: () => wc.navigationHistory.goBack(),
          onForward: () => wc.navigationHistory.goForward(),
          onReload: () => wc.reload(),
          onToggleBookmark: () => {
            if (!tab || tab.url.startsWith('min://')) return;
            this.db.toggleBookmark({ title: tab.title, url: tab.url, favicon: tab.favicon });
            this.refreshBookmarkFlags();
          },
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
        colorMode: this.isIncognito ? 'dark' : this.settings.colorMode === 'light' ? 'light' : 'dark',
        screenX: cursor.x,
        screenY: cursor.y,
      });
    });

    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (url && (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('min://'))) {
        const activate = disposition !== 'background-tab';
        this.createTab(url, { activate });
      }
      return { action: 'deny' };
    });
  }

  private destroyLiveView(tabId: string): void {
    const rec = this.liveViews.get(tabId);
    if (!rec) return;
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
    }

    this.activeWorkspaceId = tab.workspaceId;
    this.activeTabId = tab.id;
    tab.lastActiveAt = Date.now();

    if (tab.isHibernated || !this.liveViews.has(tab.id)) {
      tab.isHibernated = false;
      tab.hibernatedAt = null;
      this.hibernatedSavedKB.delete(tab.id);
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
    const idx = this.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;

    const [removed] = this.tabs.splice(idx, 1);
    if (!removed.url.startsWith('min://')) {
      this.closedStack.push({
        url: removed.url,
        title: removed.title,
        workspaceId: removed.workspaceId,
      });
      if (this.closedStack.length > 25) this.closedStack.shift();
    }

    this.destroyLiveView(tabId);
    this.shield.removeTabStats(tabId);
    this.hibernatedSavedKB.delete(tabId);

    if (this.splitTabId === tabId) {
      this.splitTabId = null;
    }

    if (this.activeTabId === tabId) {
      const wsTabs = this.tabs.filter((t) => t.workspaceId === this.activeWorkspaceId);
      const next = wsTabs[Math.max(0, Math.min(idx - 1, wsTabs.length - 1))] ?? this.tabs[0];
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

    const targetUrl = resolveOmniboxInput(rawInput, this.settings.searchEngine).url;
    const targetIsInternal = targetUrl.startsWith('min://');
    const currentRecord = this.liveViews.get(tab.id);
    const domain = extractHostname(targetUrl);

    tab.url = targetUrl;
    tab.isHibernated = false;
    tab.hibernatedAt = null;
    tab.scrollY = 0;
    tab.hasFormDirty = false;
    tab.lastActiveAt = Date.now();
    tab.isBookmarked = this.db.isBookmarked(targetUrl);
    tab.isReaderMode = false;
    tab.isDarkMode = this.db.getSiteDarkMode(domain);
    tab.zoomFactor = this.db.getSiteZoom(domain);
    tab.isShieldEnabled = this.shield.isEnabledForDomain(domain);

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
    if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  }

  public goForward(tabId = this.activeTabId): void {
    if (!tabId) return;
    const wc = this.liveViews.get(tabId)?.view.webContents;
    if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  }

  public reload(tabId = this.activeTabId): void {
    if (!tabId) return;
    this.liveViews.get(tabId)?.view.webContents.reload();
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

    const pdfBuf = await view.webContents.printToPDF({ printBackground: true });
    writeFileSync(res.filePath, pdfBuf);
    return res.filePath;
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
    await view.webContents.savePage(res.filePath, 'HTMLComplete');
    return res.filePath;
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
    // Recreate live view under the destination workspace cookie partition if live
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

  public sleepTabsInGroup(groupId: string): void {
    for (const t of this.tabs) {
      if (t.groupId === groupId && !t.isHibernated && t.id !== this.activeTabId && t.id !== this.splitTabId) {
        this.hibernateTab(t.id);
      }
    }
  }

  public sleepTabsInWorkspace(workspaceId: string): void {
    for (const t of this.tabs) {
      if (t.workspaceId === workspaceId && !t.isHibernated && t.id !== this.activeTabId && t.id !== this.splitTabId) {
        this.hibernateTab(t.id);
      }
    }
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

    for (const t of this.tabs) {
      if (t.workspaceId === workspaceId) {
        t.workspaceId = fallback.id;
        t.groupId = null;
      }
    }
    this.workspaces = this.workspaces.filter((w) => w.id !== workspaceId);
    this.db.deleteWorkspace(workspaceId);
    if (this.activeWorkspaceId === workspaceId) {
      this.switchWorkspace(fallback.id);
    } else {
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
      name: name.trim() || 'Nhóm mới',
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
      if (
        !tab.isHibernated &&
        tab.id !== this.activeTabId &&
        tab.id !== this.splitTabId &&
        !tab.url.startsWith('min://') &&
        !(this.settings.ecoProtectAudio && tab.isAudioPlaying)
      ) {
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
    tab.isReaderMode = !tab.isReaderMode;
    view.webContents.send('min:reader-toggle');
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

  public startElementPicker(): void {
    const view = this.getActiveView();
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!view || !tab || tab.url.startsWith('min://')) return;
    view.webContents.send('min:picker-start');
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

    this.activeWebPanelId = panelId;
    if (!this.webPanelViews.has(panelId)) {
      const rec = this.createWebContentsView(panel.url, this.activeWorkspaceId);
      void rec.view.webContents.loadURL(panel.url).catch(() => {});
      this.webPanelViews.set(panelId, rec.view);
    }

    this.onLayoutNeeded();
    this.onChanged();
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

  public createWorkspace(name: string): Workspace {
    const clean = name.trim() || 'Workspace mới';
    const id = `ws-${Date.now()}`;
    const ws: Workspace = {
      id,
      name: clean,
      icon: 'globe',
      accentColor: '#7DA6B8',
      partition: `persist:${id}`,
      sortOrder: this.workspaces.length,
    };
    this.workspaces.push(ws);
    if (!this.isIncognito) this.db.addWorkspace(ws);
    this.switchWorkspace(ws.id);
    return ws;
  }

  public getActiveView(): WebContentsView | null {
    return this.activeTabId ? (this.liveViews.get(this.activeTabId)?.view ?? null) : null;
  }

  public getSplitView(): WebContentsView | null {
    return this.splitTabId ? (this.liveViews.get(this.splitTabId)?.view ?? null) : null;
  }

  public getActiveWebPanelView(): WebContentsView | null {
    return this.activeWebPanelId ? (this.webPanelViews.get(this.activeWebPanelId) ?? null) : null;
  }

  public ownsWebContents(webContentsId: number): boolean {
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
      const resolved = resolveOmniboxInput(q, this.settings.searchEngine);
      suggestions.unshift({
        id: 'primary-action',
        kind: resolved.kind,
        title:
          resolved.kind === 'bang' ? `${resolved.bangName}: ${q.slice(q.indexOf(' ') + 1)}` : q,
        subtitle:
          resolved.kind === 'url'
            ? resolved.url
            : resolved.kind === 'bang'
              ? `Tìm nhanh trên ${resolved.bangName}`
              : this.settings.locale === 'vi'
                ? `Tìm kiếm với ${this.settings.searchEngine}`
                : `Search with ${this.settings.searchEngine}`,
        url: resolved.url,
      });
    }

    return suggestions.slice(0, 8);
  }

  public getSnapshot(isMaximized: boolean, isFullscreen: boolean): BrowserSnapshot {
    const activeTab = this.tabs.find((t) => t.id === this.activeTabId) ?? null;
    const playingTab = this.tabs.find((t) => t.isAudioPlaying) ?? null;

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
    }));

    return {
      isIncognito: this.isIncognito,
      workspaces: this.workspaces,
      activeWorkspaceId: this.activeWorkspaceId,
      tabGroups: this.tabGroups,
      tabs: enrichedTabs,
      activeTabId: this.activeTabId,
      splitTabId: this.splitTabId,
      splitRatio: this.splitRatio,
      peek: this.peekState,
      activeWebPanelId: this.activeWebPanelId,
      webPanels: this.webPanels,
      settings: this.settings,
      shield: this.shield.getStats(this.activeTabId, activeTab?.url ?? 'min://newtab'),
      eco: this.ecoStats,
      media,
      downloads: this.downloads.list().slice(0, 20),
      activeDownloadsCount: this.downloads.getActiveCount(),
      extensions: this.isIncognito ? [] : this.extensions.list(),
      pendingPermission: this.permissions.getPending(),
      pendingSaveCredential: this.isIncognito ? null : this.vault.getPendingSavePrompt(),
      findState: this.findState,
      widevine: this.widevine.getStatus(),
      bookmarksBarItems: this.settings.showBookmarksBar ? this.db.getBookmarks().slice(0, 14) : [],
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

    setTimeout(() => this.sampleMemoryMetrics(), 1500);
  }

  private sampleMemoryMetrics(): void {
    try {
      const appMetrics = app.getAppMetrics();
      const pidToTabId = new Map<number, string>();
      for (const [tabId, rec] of this.liveViews.entries()) {
        if (!rec.view.webContents.isDestroyed()) {
          const pid = rec.view.webContents.getOSProcessId();
          if (pid) pidToTabId.set(pid, tabId);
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

      this.ecoStats = stats;
      for (const tab of this.tabs) {
        tab.memoryKB = tab.isHibernated ? 0 : (tabMemoryKB.get(tab.id) ?? tab.memoryKB);
      }
      this.onChanged();
    } catch {
      // Ignore transient shutdown errors
    }
  }

  private schedulePersist(): void {
    if (this.isIncognito) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistNow();
    }, 800);
  }

  public persistNow(): void {
    if (this.isIncognito) return;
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
    this.closePeek();
    if (this.ecoCheckInterval) clearInterval(this.ecoCheckInterval);
    if (this.metricsInterval) clearInterval(this.metricsInterval);
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistNow();
    for (const tabId of [...this.liveViews.keys()]) {
      this.destroyLiveView(tabId);
    }
    for (const view of this.webPanelViews.values()) {
      try {
        if (!view.webContents.isDestroyed()) view.webContents.close();
      } catch {
        // Ignore
      }
    }
    this.webPanelViews.clear();
  }
}
