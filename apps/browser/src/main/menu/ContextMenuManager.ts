import { join } from 'node:path';
import { BrowserWindow, screen } from 'electron';
import {
  IPC,
  type ContextMenuItemDescriptor,
  type ContextMenuRenderPayload,
  type ThemePreset,
} from '@minbrowser/shared';
import {
  registerTrustedChromeWebContents,
  unregisterTrustedChromeWebContents,
} from '../security/IpcGuard';

const MAIN_COL_W = 284;
const SUB_COL_W = 236;
const ITEM_H = 31;
const SEP_H = 9;
const HEADER_H = 24;
const PAD = 14;

function estimateColumnHeight(items: ContextMenuItemDescriptor[]): number {
  let h = 12;
  for (const it of items) {
    if (it.type === 'separator') h += SEP_H;
    else if (it.type === 'header') h += HEADER_H;
    else h += ITEM_H;
  }
  return Math.max(44, h);
}

export interface ShowContextMenuOptions {
  items: ContextMenuItemDescriptor[];
  actions: Map<string, () => void>;
  themePreset: ThemePreset;
  colorMode: 'dark' | 'light';
  screenX: number;
  screenY: number;
}

/**
 * Lazy-initialized, single reused transparent popup BrowserWindow rendering
 * MinBrowser's Custom Mica Context Menu across both WebContentsViews and Chrome UI.
 * Consumes 0 MB RAM until first right-click and avoids z-index/overflow clipping.
 */
export class ContextMenuManager {
  private readonly preloadDir: string;
  private readonly rendererOutDir: string;
  private popupWin: BrowserWindow | null = null;
  private isLoaded = false;
  private pendingRender: ContextMenuRenderPayload | null = null;
  private activeActions = new Map<string, () => void>();
  private lastOpenedAt = 0;

  constructor(preloadDir: string, rendererOutDir: string) {
    this.preloadDir = preloadDir;
    this.rendererOutDir = rendererOutDir;
  }

  private ensureWindow(): BrowserWindow {
    if (this.popupWin && !this.popupWin.isDestroyed()) {
      return this.popupWin;
    }

    this.isLoaded = false;
    const win = new BrowserWindow({
      width: 280,
      height: 200,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: join(this.preloadDir, 'contextmenu.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    win.setAlwaysOnTop(true, 'pop-up-menu');
    const menuWcId = win.webContents.id;
    registerTrustedChromeWebContents(menuWcId);

    const devServerUrl = process.env.ELECTRON_RENDERER_URL;
    if (devServerUrl) {
      void win.loadURL(`${devServerUrl}/contextmenu.html`);
    } else {
      void win.loadFile(join(this.rendererOutDir, 'contextmenu.html'));
    }

    win.webContents.once('did-finish-load', () => {
      this.isLoaded = true;
      if (this.pendingRender && !win.isDestroyed()) {
        const payload = this.pendingRender;
        this.pendingRender = null;
        win.webContents.send(IPC.CONTEXT_MENU_RENDER, payload);
        win.show();
        win.focus();
      }
    });

    win.on('blur', () => {
      // Ignore immediate blur glitch right as window is showing
      if (Date.now() - this.lastOpenedAt < 120) return;
      this.dismiss();
    });

    win.on('closed', () => {
      unregisterTrustedChromeWebContents(menuWcId);
      this.popupWin = null;
      this.isLoaded = false;
    });

    this.popupWin = win;
    return win;
  }

  public show(opts: ShowContextMenuOptions): void {
    if (!opts.items.length) return;

    const win = this.ensureWindow();
    this.activeActions = opts.actions;
    this.lastOpenedAt = Date.now();

    const hasSubmenu = opts.items.some((i) => i.submenu && i.submenu.length > 0);
    const mainH = estimateColumnHeight(opts.items);
    const maxSubH = opts.items.reduce(
      (max, it) => (it.submenu ? Math.max(max, estimateColumnHeight(it.submenu)) : max),
      0,
    );

    const display = screen.getDisplayNearestPoint({
      x: Math.round(opts.screenX),
      y: Math.round(opts.screenY),
    });
    const wa = display.workArea;

    const totalH = Math.min(wa.height - 16, Math.max(mainH, maxSubH) + PAD * 2 + 24);
    const totalW = hasSubmenu ? MAIN_COL_W + SUB_COL_W + PAD * 2 + 8 : MAIN_COL_W + PAD * 2;

    // Place main menu column cleanly at cursor while clamping to display workArea
    let menuScreenX = Math.round(opts.screenX);
    let menuScreenY = Math.round(opts.screenY);

    if (menuScreenX + MAIN_COL_W + PAD > wa.x + wa.width) {
      menuScreenX = Math.max(wa.x + PAD, menuScreenX - MAIN_COL_W);
    }
    if (menuScreenY + mainH + PAD > wa.y + wa.height) {
      menuScreenY = Math.max(wa.y + PAD, wa.y + wa.height - mainH - PAD);
    }

    const submenuSide: 'right' | 'left' =
      hasSubmenu && menuScreenX + MAIN_COL_W + SUB_COL_W + PAD > wa.x + wa.width ? 'left' : 'right';

    const winX = submenuSide === 'left' && hasSubmenu ? menuScreenX - SUB_COL_W - PAD - 6 : menuScreenX - PAD;
    const winY = Math.max(wa.y, Math.min(menuScreenY - PAD, wa.y + wa.height - totalH));

    const anchorX = Math.max(PAD, menuScreenX - winX);
    const anchorY = Math.max(PAD, menuScreenY - winY);

    win.setBounds({ x: Math.round(winX), y: Math.round(winY), width: Math.round(totalW), height: Math.round(totalH) });

    const payload: ContextMenuRenderPayload = {
      items: opts.items,
      themePreset: opts.themePreset,
      colorMode: opts.colorMode,
      anchorX: Math.round(anchorX),
      anchorY: Math.round(anchorY),
      submenuSide,
    };

    if (this.isLoaded) {
      win.webContents.send(IPC.CONTEXT_MENU_RENDER, payload);
      win.show();
      win.focus();
    } else {
      this.pendingRender = payload;
    }
  }

  public handleSelect(itemId: string): void {
    const fn = this.activeActions.get(itemId);
    this.dismiss();
    if (fn) {
      try {
        fn();
      } catch (err) {
        console.warn('[ContextMenu] Action execution failed:', err);
      }
    }
  }

  public dismiss(): void {
    this.activeActions.clear();
    if (this.popupWin && !this.popupWin.isDestroyed() && this.popupWin.isVisible()) {
      this.popupWin.hide();
    }
  }

  public dispose(): void {
    this.activeActions.clear();
    if (this.popupWin && !this.popupWin.isDestroyed()) {
      this.popupWin.destroy();
    }
    this.popupWin = null;
  }
}
