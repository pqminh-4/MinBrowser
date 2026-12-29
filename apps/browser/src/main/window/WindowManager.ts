import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BaseWindow, nativeImage, nativeTheme, WebContentsView } from 'electron';
import {
  IPC,
  type BrowserSettings,
  type EcoUpdatePayload,
  type OverlayOpenRequest,
  type TabHoverPreviewPayload,
  type ThemePreset,
} from '@minbrowser/shared';
import type { PermissionManager } from '../permissions/PermissionManager';
import {
  registerTrustedChromeWebContents,
  unregisterTrustedChromeWebContents,
} from '../security/IpcGuard';
import type { TabManager } from '../tabs/TabManager';
import type { PasswordVault } from '../vault/PasswordVault';

const THEME_BG_COLORS: Record<ThemePreset, { dark: string; light: string }> = {
  'adaptive-mica': { dark: '#1D2434', light: '#EEF3FB' },
  'quiet-architectural': { dark: '#1B2627', light: '#EFF6F3' },
  'warm-editorial': { dark: '#26201C', light: '#F6EFE6' },
  'swiss-industrial': { dark: '#242422', light: '#F1F1ED' },
};

function resolveWindowIconPath(): string | undefined {
  const candidates = [
    process.resourcesPath ? join(process.resourcesPath, 'icon.ico') : '',
    join(__dirname, '../../build/icon.ico'),
    join(__dirname, '../../../build/icon.ico'),
    join(process.cwd(), 'apps/browser/build/icon.ico'),
    join(process.cwd(), 'build/icon.ico'),
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

export class WindowManager {
  public readonly windowId: string;
  public readonly window: BaseWindow;
  public readonly chromeView: WebContentsView;
  public overlayView: WebContentsView | null = null;

  private readonly tabManager: TabManager;
  private readonly permissions: PermissionManager;
  private readonly vault: PasswordVault;
  private readonly preloadDir: string;
  private readonly rendererOutDir: string;

  private overlayLoaded = false;
  private overlayMounted = false;
  private activeOverlayRequest: OverlayOpenRequest | null = null;
  private activeHoverPayload: TabHoverPreviewPayload | null = null;
  private sidebarHoverExpanded = false;
  private currentMountedContentViews = new Set<WebContentsView>();
  private broadcastTimer: NodeJS.Timeout | null = null;
  private disposed = false;
  private readonly chromeWcId: number;
  private overlayWcId: number | null = null;

  constructor(
    windowId: string,
    tabManager: TabManager,
    permissions: PermissionManager,
    vault: PasswordVault,
    preloadDir: string,
    rendererOutDir: string,
  ) {
    this.windowId = windowId;
    this.tabManager = tabManager;
    this.permissions = permissions;
    this.vault = vault;
    this.preloadDir = preloadDir;
    this.rendererOutDir = rendererOutDir;

    const settings = tabManager.getSettings();
    const bgHex = tabManager.isIncognito ? '#101215' : this.resolveWindowBg(settings);
    const iconPath = resolveWindowIconPath();

    const winOptions: Electron.BaseWindowConstructorOptions = {
      width: 1420,
      height: 880,
      minWidth: 920,
      minHeight: 600,
      frame: false,
      backgroundColor: bgHex,
      icon: iconPath ? nativeImage.createFromPath(iconPath) : undefined,
      show: false,
    };

    if (
      process.platform === 'win32' &&
      !tabManager.isIncognito &&
      settings.themePreset === 'adaptive-mica'
    ) {
      (winOptions as Record<string, unknown>).backgroundMaterial = 'mica';
    }

    this.window = new BaseWindow(winOptions);

    this.chromeView = new WebContentsView({
      webPreferences: {
        preload: join(preloadDir, 'chrome.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    this.chromeView.setBackgroundColor('#00000000');
    this.chromeWcId = this.chromeView.webContents.id;
    registerTrustedChromeWebContents(this.chromeWcId);
    this.window.contentView.addChildView(this.chromeView);

    const devServerUrl = process.env.ELECTRON_RENDERER_URL;
    if (devServerUrl) {
      void this.chromeView.webContents.loadURL(`${devServerUrl}/chrome.html`);
    } else {
      void this.chromeView.webContents.loadFile(join(rendererOutDir, 'chrome.html'));
    }

    this.chromeView.webContents.once('did-finish-load', () => {
      this.layout();
      this.broadcastSnapshot();
      this.window.show();
      const activeView = this.tabManager.getActiveView();
      if (activeView && !activeView.webContents.isDestroyed()) {
        activeView.webContents.focus();
      }
      // Note: overlayView is created lazily on first openOverlay() / showTabHoverPreview()
      // to save ~35 MB Private RAM and 1 renderer process at startup.
    });

    this.window.on('resize', () => this.layout());
    this.window.on('maximize', () => {
      this.layout();
      this.broadcastSnapshot();
    });
    this.window.on('unmaximize', () => {
      this.layout();
      this.broadcastSnapshot();
    });
    this.window.on('enter-full-screen', () => {
      this.closeOverlay();
      this.layout();
      this.broadcastSnapshot();
    });
    this.window.on('leave-full-screen', () => {
      this.layout();
      this.broadcastSnapshot();
    });
  }

  private ensureOverlayView(): WebContentsView {
    if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
      return this.overlayView;
    }

    this.overlayLoaded = false;
    this.overlayMounted = false;

    const view = new WebContentsView({
      webPreferences: {
        preload: join(this.preloadDir, 'chrome.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    view.setBackgroundColor('#00000000');
    this.overlayWcId = view.webContents.id;
    registerTrustedChromeWebContents(this.overlayWcId);
    const initBounds = this.window.getContentBounds();
    view.setBounds({ x: 0, y: 0, width: Math.max(1, initBounds.width), height: Math.max(1, initBounds.height) });

    const devServerUrl = process.env.ELECTRON_RENDERER_URL;
    if (devServerUrl) {
      void view.webContents.loadURL(`${devServerUrl}/overlay.html`);
    } else {
      void view.webContents.loadFile(join(this.rendererOutDir, 'overlay.html'));
    }

    view.webContents.once('did-finish-load', () => {
      this.overlayLoaded = true;
      if (this.window.isDestroyed() || view.webContents.isDestroyed()) return;

      const snapshot = this.tabManager.getSnapshot(
        this.window.isMaximized(),
        this.window.isFullScreen(),
      );
      view.webContents.send(IPC.STATE_UPDATED, snapshot);

      if (this.activeOverlayRequest) {
        view.webContents.send(IPC.OVERLAY_RENDER, this.activeOverlayRequest);
        this.layout();
        view.webContents.focus();
      } else if (this.activeHoverPayload) {
        view.webContents.send(IPC.TAB_HOVER_SHOW, this.activeHoverPayload);
        this.layout();
      }
    });

    this.overlayView = view;
    return view;
  }

  public ownsOverlayWebContents(wcId: number): boolean {
    return Boolean(
      this.overlayView &&
        !this.overlayView.webContents.isDestroyed() &&
        this.overlayView.webContents.id === wcId,
    );
  }

  public openOverlay(req: OverlayOpenRequest): void {
    if (this.window.isDestroyed()) return;
    this.activeHoverPayload = null;
    this.activeOverlayRequest = req;

    const ov = this.ensureOverlayView();
    // Mount & size overlayView BEFORE emitting OVERLAY_RENDER so window.innerWidth/innerHeight are exact
    this.layout();

    if (this.overlayLoaded && !ov.webContents.isDestroyed()) {
      ov.webContents.send(IPC.TAB_HOVER_HIDE);
      ov.webContents.send(IPC.OVERLAY_RENDER, req);
      ov.webContents.focus();
    }

    if (!this.chromeView.webContents.isDestroyed()) {
      this.chromeView.webContents.send(IPC.OVERLAY_RENDER, req);
    }
  }

  public closeOverlay(): void {
    const hadOverlay = Boolean(this.activeOverlayRequest);
    const hadHover = Boolean(this.activeHoverPayload);
    if (!hadOverlay && !hadHover && !this.overlayMounted) return;

    this.activeOverlayRequest = null;
    this.activeHoverPayload = null;

    if (this.overlayLoaded && this.overlayView && !this.overlayView.webContents.isDestroyed()) {
      this.overlayView.webContents.send(IPC.OVERLAY_RENDER, null);
      this.overlayView.webContents.send(IPC.TAB_HOVER_HIDE);
    }

    if (!this.chromeView.webContents.isDestroyed()) {
      this.chromeView.webContents.send(IPC.OVERLAY_CLOSED_NOTIFY);
    }

    this.layout();

    if (hadOverlay) {
      const activeView = this.tabManager.getActiveView();
      if (activeView && !activeView.webContents.isDestroyed()) {
        activeView.webContents.focus();
      }
    }
  }

  public showTabHoverPreview(payload: TabHoverPreviewPayload): void {
    if (this.window.isDestroyed() || this.activeOverlayRequest) return;
    // Fetch thumbnail directly in Main Process so periodic BrowserSnapshots never carry base64 JPEGs
    const enrichedPayload: TabHoverPreviewPayload = {
      ...payload,
      thumbnailDataUrl: payload.thumbnailDataUrl ?? this.tabManager.getTabThumbnail(payload.tabId),
    };
    this.activeHoverPayload = enrichedPayload;
    const ov = this.ensureOverlayView();
    if (this.overlayLoaded && !ov.webContents.isDestroyed()) {
      ov.webContents.send(IPC.TAB_HOVER_SHOW, enrichedPayload);
    }
    this.layout();
  }

  public setSidebarHoverExpanded(expanded: boolean): void {
    if (this.sidebarHoverExpanded === expanded) return;
    this.sidebarHoverExpanded = expanded;
    this.layout();
  }

  public getProtectedPids(): Set<number> {
    const pids = new Set<number>([process.pid]);
    try {
      if (!this.chromeView.webContents.isDestroyed()) {
        const pid = this.chromeView.webContents.getOSProcessId();
        if (pid) pids.add(pid);
      }
      if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
        const pid = this.overlayView.webContents.getOSProcessId();
        if (pid) pids.add(pid);
      }
    } catch {
      // Ignore during shutdown
    }
    return pids;
  }

  public broadcastEcoUpdate(payload: EcoUpdatePayload): void {
    if (this.disposed || this.window.isDestroyed()) return;
    if (!this.chromeView.webContents.isDestroyed()) {
      this.chromeView.webContents.send(IPC.ECO_UPDATED, payload);
    }
    if (this.overlayLoaded && this.overlayMounted && this.overlayView && !this.overlayView.webContents.isDestroyed()) {
      this.overlayView.webContents.send(IPC.ECO_UPDATED, payload);
    }
  }

  public hideTabHoverPreview(): void {
    if (!this.activeHoverPayload) return;
    this.activeHoverPayload = null;
    if (this.overlayLoaded && this.overlayView && !this.overlayView.webContents.isDestroyed()) {
      this.overlayView.webContents.send(IPC.TAB_HOVER_HIDE);
    }
    this.layout();
  }

  public isOverlayOpen(): boolean {
    return this.activeOverlayRequest !== null;
  }

  public setOverlayActive(active: boolean): void {
    if (!active) {
      this.closeOverlay();
    }
  }

  private resolveWindowBg(settings: BrowserSettings): string {
    const pair = THEME_BG_COLORS[settings.themePreset] ?? THEME_BG_COLORS['adaptive-mica'];
    const isLight =
      settings.colorMode === 'light' ||
      (settings.colorMode === 'system' && !nativeTheme.shouldUseDarkColors);
    return isLight ? pair.light : pair.dark;
  }

  public applyThemeMaterial(settings: BrowserSettings): void {
    if (this.window.isDestroyed()) return;
    const bgHex = this.tabManager.isIncognito ? '#101215' : this.resolveWindowBg(settings);
    try {
      this.window.setBackgroundColor(bgHex);
      if (
        process.platform === 'win32' &&
        !this.tabManager.isIncognito &&
        typeof (this.window as unknown as { setBackgroundMaterial?: (m: string) => void }).setBackgroundMaterial === 'function'
      ) {
        const mat = settings.themePreset === 'adaptive-mica' ? 'mica' : 'none';
        (this.window as unknown as { setBackgroundMaterial: (m: string) => void }).setBackgroundMaterial(mat);
      }
    } catch {
      // Ignore on unsupported builds
    }
  }

  private unmountOverlayView(): void {
    if (this.overlayMounted && this.overlayView) {
      try {
        this.window.contentView.removeChildView(this.overlayView);
      } catch {
        // Ignore
      }
      this.overlayMounted = false;
    }
  }

  private mountOverlayOnTop(rect: Electron.Rectangle): void {
    if (!this.overlayView || this.overlayView.webContents.isDestroyed()) return;
    // Always re-add last to guarantee overlayView paints strictly above all content WebContentsViews
    if (this.overlayMounted) {
      try {
        this.window.contentView.removeChildView(this.overlayView);
      } catch {
        // Ignore
      }
    }
    this.window.contentView.addChildView(this.overlayView);
    this.overlayMounted = true;
    this.overlayView.setBounds(rect);
  }

  public layout(): void {
    if (this.window.isDestroyed()) return;

    const bounds = this.window.getContentBounds();
    const width = bounds.width;
    const height = bounds.height;
    const settings = this.tabManager.getSettings();
    const isFullscreen = this.window.isFullScreen();

    this.chromeView.setBounds({ x: 0, y: 0, width, height });

    const activeView = this.tabManager.getActiveView();
    const splitView = this.tabManager.getSplitView();
    const webPanelView = this.tabManager.getActiveWebPanelView();
    const aiSidebarView = this.tabManager.getAiSidebarView();
    const peekView = this.tabManager.getPeekView();

    const visibleViews = new Set<WebContentsView>();
    if (isFullscreen && activeView) {
      visibleViews.add(activeView);
    } else if (peekView) {
      visibleViews.add(peekView);
    } else {
      if (activeView) visibleViews.add(activeView);
      if (splitView) visibleViews.add(splitView);
      if (aiSidebarView) {
        visibleViews.add(aiSidebarView);
      } else if (webPanelView) {
        visibleViews.add(webPanelView);
      }
    }

    for (const mounted of [...this.currentMountedContentViews]) {
      if (!visibleViews.has(mounted)) {
        try {
          this.window.contentView.removeChildView(mounted);
        } catch {
          // Ignore
        }
        this.currentMountedContentViews.delete(mounted);
      }
    }

    const radius = settings.themePreset === 'swiss-industrial' ? 6 : 10;
    let newlyMountedContent = false;

    const mountAndPosition = (view: WebContentsView, rect: Electron.Rectangle, customRadius = radius) => {
      if (!this.currentMountedContentViews.has(view)) {
        this.window.contentView.addChildView(view);
        this.currentMountedContentViews.add(view);
        newlyMountedContent = true;
      }
      view.setBounds(rect);
      if (typeof (view as unknown as { setBorderRadius?: (r: number) => void }).setBorderRadius === 'function') {
        (view as unknown as { setBorderRadius: (r: number) => void }).setBorderRadius(customRadius);
      }
    };

    // True edge-to-edge Fullscreen for HTML5 video & F11
    if (isFullscreen && activeView) {
      this.unmountOverlayView();
      mountAndPosition(activeView, { x: 0, y: 0, width, height }, 0);
      return;
    }

    const activeWcId = activeView && !activeView.webContents.isDestroyed() ? activeView.webContents.id : null;
    const activeTabId = this.tabManager.getActiveTabId();
    const topBarH = settings.layoutMode === 'horizontal' ? 80 : 44;
    const bookmarksBarH = settings.showBookmarksBar ? 30 : 0;
    const findBarH = this.tabManager.getFindState().open ? 42 : 0;
    const permBarH = this.permissions.getPendingForWebContents(activeWcId) ? 42 : 0;
    const saveCredBarH =
      !this.tabManager.isIncognito && this.vault.getPendingSavePrompt(this.windowId, activeTabId) ? 42 : 0;

    const isSidebarNarrow =
      settings.sidebarCollapsed || (settings.sidebarAutoHide && !this.sidebarHoverExpanded);
    const desiredLeftSidebarW =
      settings.layoutMode === 'horizontal'
        ? 8
        : isSidebarNarrow
          ? 60
          : Math.max(204, Math.min(320, settings.sidebarWidth));
    const rightRailW = settings.showWebPanelRail ? 38 : 0;
    const rightEdgePad = settings.showWebPanelRail ? 0 : 8;
    const bottomPad = 8;
    const gap = 8;

    const rightPanelView = aiSidebarView ?? webPanelView;
    const desiredPanelW = rightPanelView
      ? Math.min(aiSidebarView ? 440 : 400, Math.floor(width * (aiSidebarView ? 0.34 : 0.32)))
      : 0;

    // Prevent horizontal overflow at minWidth (920px) when Sidebar + Side Panel are both open
    const minViewportW = 240;
    const availableAfterChrome = Math.max(minViewportW, width - rightRailW - rightEdgePad);
    const leftSidebarW = desiredLeftSidebarW;
    let panelW = desiredPanelW;
    if (panelW > 0 && leftSidebarW + minViewportW + gap + panelW > availableAfterChrome) {
      panelW = Math.max(220, availableAfterChrome - leftSidebarW - minViewportW - gap);
      if (leftSidebarW + minViewportW + gap + panelW > availableAfterChrome) {
        panelW = Math.max(180, availableAfterChrome - leftSidebarW - minViewportW - gap);
      }
    }

    const viewportX = leftSidebarW;
    const viewportY = topBarH + bookmarksBarH + findBarH + permBarH + saveCredBarH;
    const viewportW = Math.max(
      minViewportW,
      width - leftSidebarW - rightRailW - rightEdgePad - (panelW > 0 ? panelW + gap : 0),
    );
    const viewportH = Math.max(160, height - viewportY - bottomPad);

    // Side Panel (.sidepanel-shell) starts directly under topBarH, NOT below bookmarks/find/permission strips
    const sidePanelTopY = topBarH;
    const sidePanelTotalH = Math.max(160, height - sidePanelTopY - bottomPad);

    if (peekView) {
      const peekW = Math.min(1040, Math.max(520, Math.floor(width * 0.78)));
      const peekH = Math.min(720, Math.max(380, Math.floor(height * 0.78)));
      const peekX = Math.floor((width - peekW) / 2);
      const peekTopBarH = 44;
      const peekY = Math.floor((height - (peekH + peekTopBarH)) / 2) + peekTopBarH;
      mountAndPosition(peekView, { x: peekX, y: peekY, width: peekW, height: peekH }, 10);
    } else {
      if (activeView && splitView) {
        const dividerGap = 12;
        const ratio = this.tabManager.getSplitRatio();
        const leftW = Math.floor((viewportW - dividerGap) * ratio);
        const rightW = viewportW - dividerGap - leftW;
        mountAndPosition(activeView, { x: viewportX, y: viewportY, width: leftW, height: viewportH });
        mountAndPosition(splitView, {
          x: viewportX + leftW + dividerGap,
          y: viewportY,
          width: rightW,
          height: viewportH,
        });
      } else if (activeView) {
        mountAndPosition(activeView, { x: viewportX, y: viewportY, width: viewportW, height: viewportH });
      }

      if (aiSidebarView && panelW > 0) {
        const aiHeaderH = 82;
        mountAndPosition(aiSidebarView, {
          x: viewportX + viewportW + gap,
          y: sidePanelTopY + aiHeaderH,
          width: panelW,
          height: Math.max(120, sidePanelTotalH - aiHeaderH),
        });
      } else if (webPanelView && panelW > 0) {
        const panelHeaderH = 42;
        mountAndPosition(webPanelView, {
          x: viewportX + viewportW + gap,
          y: sidePanelTopY + panelHeaderH,
          width: panelW,
          height: Math.max(120, sidePanelTotalH - panelHeaderH),
        });
      }
    }

    // Top-Layer Transparent Overlay Management (keeps live webpage fully visible underneath!)
    if (this.activeOverlayRequest) {
      if (newlyMountedContent || !this.overlayMounted) {
        this.mountOverlayOnTop({ x: 0, y: 0, width, height });
      } else if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
        this.overlayView.setBounds({ x: 0, y: 0, width, height });
      }
    } else if (this.activeHoverPayload) {
      const cardW = 264;
      const cardH = this.activeHoverPayload.thumbnailDataUrl ? 212 : 84;
      const pad = 12;
      const clampedX = Math.max(pad, Math.min(width - cardW - pad, Math.round(this.activeHoverPayload.x)));
      const clampedY = Math.max(44, Math.min(height - cardH - pad, Math.round(this.activeHoverPayload.y)));
      const hoverRect = { x: clampedX, y: clampedY, width: cardW, height: cardH };
      if (newlyMountedContent || !this.overlayMounted) {
        this.mountOverlayOnTop(hoverRect);
      } else if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
        this.overlayView.setBounds(hoverRect);
      }
    } else {
      this.unmountOverlayView();
    }
  }

  public broadcastSnapshot(): void {
    if (this.broadcastTimer) return;
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = null;
      if (this.window.isDestroyed() || this.chromeView.webContents.isDestroyed()) return;

      const snapshot = this.tabManager.getSnapshot(
        this.window.isMaximized(),
        this.window.isFullScreen(),
      );

      this.chromeView.webContents.send(IPC.STATE_UPDATED, snapshot);

      if (this.overlayLoaded && this.overlayView && !this.overlayView.webContents.isDestroyed()) {
        this.overlayView.webContents.send(IPC.STATE_UPDATED, snapshot);
      }

      // Push live updates to ALL internal `min://` views (active tab, split pane, and web panels like min://notes)
      for (const view of this.tabManager.getAllInternalViews()) {
        if (!view.webContents.isDestroyed()) {
          view.webContents.send(IPC.STATE_UPDATED, snapshot);
        }
      }
    }, 16);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    unregisterTrustedChromeWebContents(this.chromeWcId);
    if (this.overlayWcId !== null) {
      unregisterTrustedChromeWebContents(this.overlayWcId);
      this.overlayWcId = null;
    }
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
    }
    this.unmountOverlayView();
    if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
      try {
        this.overlayView.webContents.close();
      } catch {
        // Ignore
      }
    }
    this.overlayView = null;
    this.currentMountedContentViews.clear();
  }
}
