import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BaseWindow, nativeImage, nativeTheme, WebContentsView } from 'electron';
import { IPC, type BrowserSettings, type ThemePreset } from '@minbrowser/shared';
import type { PermissionManager } from '../permissions/PermissionManager';
import type { TabManager } from '../tabs/TabManager';
import type { PasswordVault } from '../vault/PasswordVault';

const THEME_BG_COLORS: Record<ThemePreset, { dark: string; light: string }> = {
  'adaptive-mica': { dark: '#182028', light: '#EBF0F4' },
  'quiet-architectural': { dark: '#111214', light: '#F4F4F5' },
  'warm-editorial': { dark: '#161412', light: '#F5F1EB' },
  'swiss-industrial': { dark: '#181818', light: '#EFEFED' },
};

function resolveWindowIconPath(): string | undefined {
  const candidates = [
    join(__dirname, '../../build/icon.ico'),
    join(__dirname, '../../../build/icon.ico'),
    join(process.cwd(), 'apps/browser/build/icon.ico'),
    join(process.cwd(), 'build/icon.ico'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

export class WindowManager {
  public readonly windowId: string;
  public readonly window: BaseWindow;
  public readonly chromeView: WebContentsView;

  private readonly tabManager: TabManager;
  private readonly permissions: PermissionManager;
  private readonly vault: PasswordVault;
  private overlayActive = false;
  private currentMountedContentViews = new Set<WebContentsView>();
  private broadcastTimer: NodeJS.Timeout | null = null;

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
    const settings = tabManager.getSettings();
    const bgHex = tabManager.isIncognito ? '#12161B' : this.resolveWindowBg(settings);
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
      this.layout();
      this.broadcastSnapshot();
    });
    this.window.on('leave-full-screen', () => {
      this.layout();
      this.broadcastSnapshot();
    });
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
    const bgHex = this.tabManager.isIncognito ? '#12161B' : this.resolveWindowBg(settings);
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

  public setOverlayActive(active: boolean): void {
    if (this.overlayActive === active) return;
    this.overlayActive = active;
    this.layout();
    if (active) {
      if (!this.chromeView.webContents.isDestroyed()) {
        this.chromeView.webContents.focus();
      }
    } else {
      const activeView = this.tabManager.getActiveView();
      if (activeView && !activeView.webContents.isDestroyed()) {
        activeView.webContents.focus();
      }
    }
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
    if (!this.overlayActive) {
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

    const radius = settings.themePreset === 'swiss-industrial' ? 5 : 10;

    const mountAndPosition = (view: WebContentsView, rect: Electron.Rectangle, customRadius = radius) => {
      if (!this.currentMountedContentViews.has(view)) {
        this.window.contentView.addChildView(view);
        this.currentMountedContentViews.add(view);
      }
      view.setBounds(rect);
      if (typeof (view as unknown as { setBorderRadius?: (r: number) => void }).setBorderRadius === 'function') {
        (view as unknown as { setBorderRadius: (r: number) => void }).setBorderRadius(customRadius);
      }
    };

    if (this.overlayActive) return;

    // True edge-to-edge Fullscreen for HTML5 video & F11
    if (isFullscreen && activeView) {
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

    const leftSidebarW =
      settings.layoutMode === 'horizontal'
        ? 8
        : settings.sidebarCollapsed || settings.sidebarAutoHide
          ? 64
          : Math.max(196, Math.min(320, settings.sidebarWidth));
    const rightRailW = 42;
    const bottomPad = 8;
    const gap = 8;

    const rightPanelView = aiSidebarView ?? webPanelView;
    const panelW = rightPanelView
      ? Math.min(aiSidebarView ? 440 : 390, Math.floor(width * (aiSidebarView ? 0.34 : 0.32)))
      : 0;
    const viewportX = leftSidebarW;
    const viewportY = topBarH + bookmarksBarH + findBarH + permBarH + saveCredBarH;
    const viewportW = Math.max(240, width - leftSidebarW - rightRailW - (panelW > 0 ? panelW + gap : 0));
    const viewportH = Math.max(160, height - viewportY - bottomPad);

    if (peekView) {
      // Centered floating Peek Preview below its 44px header rendered inside chromeView
      const peekW = Math.min(1040, Math.max(520, Math.floor(width * 0.78)));
      const peekH = Math.min(720, Math.max(380, Math.floor(height * 0.78)));
      const peekX = Math.floor((width - peekW) / 2);
      const peekTopBarH = 44;
      const peekY = Math.floor((height - (peekH + peekTopBarH)) / 2) + peekTopBarH;
      mountAndPosition(peekView, { x: peekX, y: peekY, width: peekW, height: peekH }, 10);
      return;
    }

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
      const aiHeaderH = 76;
      mountAndPosition(aiSidebarView, {
        x: viewportX + viewportW + gap,
        y: viewportY + aiHeaderH,
        width: panelW,
        height: Math.max(120, viewportH - aiHeaderH),
      });
    } else if (webPanelView && panelW > 0) {
      mountAndPosition(webPanelView, {
        x: viewportX + viewportW + gap,
        y: viewportY,
        width: panelW,
        height: viewportH,
      });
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

      // Push live updates to ALL internal `min://` views (active tab, split pane, and web panels like min://notes)
      for (const view of this.tabManager.getAllInternalViews()) {
        if (!view.webContents.isDestroyed()) {
          view.webContents.send(IPC.STATE_UPDATED, snapshot);
        }
      }
    }, 16);
  }

  public dispose(): void {
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
    }
    this.currentMountedContentViews.clear();
  }
}
