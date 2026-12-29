import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  app,
  BaseWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  screen,
  session,
  type WebContents,
} from 'electron';
import {
  extractHostname,
  getDict,
  IPC,
  normalizeUserUrl,
  type AiProviderId,
  type BrowserSettings,
  type ChromeContextMenuRequest,
  type ClearBrowsingDataOptions,
  type CollectionItemRecord,
  type ExtensionPopupAnchor,
  type OverlayOpenRequest,
  type ProfileRecord,
  type SitePermissionDecision,
  type SpeedDialItem,
  type TabHoverPreviewPayload,
  type UpdateState,
  type WebPanelItem,
  type Workspace,
} from '@minbrowser/shared';
import { DownloadManager } from './downloads/DownloadManager';
import { WidevineManager } from './drm/WidevineManager';
import { ExtensionManager } from './extensions/ExtensionManager';
import type { AiQuickAction } from './features/AiSidebarManager';
import { detectChromiumProfiles, runChromiumImport } from './features/ChromeImporter';
import { translateTextBatch } from './features/PageTranslator';
import { runLocalSafetyCheck } from './features/SafetyCheck';
import { ScreenshotTool } from './features/ScreenshotTool';
import { fetchRemoteOmniboxSuggestions } from './features/SearchSuggest';
import {
  buildOmniboxContextMenu,
  buildShortcutContextMenu,
  buildTabContextMenu,
  buildTabGroupContextMenu,
  buildWebPanelContextMenu,
  buildWorkspaceContextMenu,
} from './menu/ContextMenuBuilder';
import { ContextMenuManager } from './menu/ContextMenuManager';
import { PermissionManager } from './permissions/PermissionManager';
import { parseStartupFlags, ProfileManager } from './profiles/ProfileManager';
import { registerMinProtocolHandler, registerMinSchemePrivileges } from './protocol/MinProtocol';
import { assertIpcSender, setTrustedRendererOutDir } from './security/IpcGuard';
import { ForgetfulBrowsingManager } from './shield/ForgetfulBrowsing';
import { ShieldManager } from './shield/ShieldManager';
import { MinDatabase } from './storage/Database';
import { E2EESyncEngine } from './sync/E2EESyncEngine';
import { resolveThemeCanvasHex, TabManager } from './tabs/TabManager';
import { UpdateManager } from './updater/UpdateManager';
import { PasswordVault } from './vault/PasswordVault';
import { createWindowsPwaShortcut, openStandalonePwaWindow } from './window/PwaAppWindow';
import { WindowManager } from './window/WindowManager';

registerMinSchemePrivileges();

const startupFlags = parseStartupFlags(process.argv);
const portableDir = process.env.PORTABLE_EXECUTABLE_DIR?.trim() || null;

// Preserve true root userData even when Chromium pre-consumes `--user-data-dir=` for child Profile/Guest processes,
// and keep Portable builds 100% self-contained inside `<PORTABLE_EXECUTABLE_DIR>\Data`.
const rootUserDataDir = startupFlags.rootDataDir
  ? startupFlags.rootDataDir
  : portableDir
    ? join(portableDir, 'Data')
    : app.getPath('userData');

if (startupFlags.userDataDir) {
  app.setPath('userData', startupFlags.userDataDir);
} else if (portableDir) {
  app.setPath('userData', rootUserDataDir);
}

app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('disable-features', 'MetricsReporting,OptimizationHints');

// Enforce Single Instance Lock PER userData directory (each profile runs in its own isolated OS process)
const gotSingleInstanceLock = startupFlags.appUrl ? true : app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

interface BrowserInstance {
  id: string;
  isIncognito: boolean;
  downloads: DownloadManager;
  permissions: PermissionManager;
  tabs: TabManager;
  windowManager: WindowManager;
}

let db: MinDatabase | null = null;
let shield: ShieldManager | null = null;
let extensions: ExtensionManager | null = null;
let widevine: WidevineManager | null = null;
let vault: PasswordVault | null = null;
let syncEngine: E2EESyncEngine | null = null;
let contextMenu: ContextMenuManager | null = null;
let profileManager: ProfileManager | null = null;
let normalDownloads: DownloadManager | null = null;
let normalPermissions: PermissionManager | null = null;
let sharedForgetful: ForgetfulBrowsingManager | null = null;
let updater: UpdateManager | null = null;
let webContentHandlersRegistered = false;
const screenshotTool = new ScreenshotTool();
const instances = new Map<string, BrowserInstance>();
let preloadDir = '';
let rendererOutDir = '';

function broadcastAll(): void {
  for (const inst of instances.values()) {
    inst.windowManager.layout();
    inst.windowManager.broadcastSnapshot();
  }
}

function broadcastNormalWindows(): void {
  for (const inst of instances.values()) {
    if (!inst.isIncognito) {
      inst.windowManager.broadcastSnapshot();
    }
  }
}

function broadcastUpdateState(state: UpdateState): void {
  for (const inst of instances.values()) {
    for (const view of inst.tabs.getAllInternalViews()) {
      if (!view.webContents.isDestroyed()) {
        view.webContents.send(IPC.UPDATE_STATE_CHANGED, state);
      }
    }
  }
}

function getInstanceByWebContentsId(wcId: number): BrowserInstance | null {
  for (const inst of instances.values()) {
    if (inst.tabs.ownsWebContents(wcId)) return inst;
  }
  return null;
}

function getFocusedInstance(): BrowserInstance | null {
  const focused = BaseWindow.getFocusedWindow();
  if (focused) {
    for (const inst of instances.values()) {
      if (inst.windowManager.window.id === focused.id) return inst;
    }
  }
  return instances.values().next().value ?? null;
}

function getInstanceForSender(sender: WebContents): BrowserInstance | null {
  for (const inst of instances.values()) {
    if (inst.windowManager.chromeView.webContents.id === sender.id) return inst;
    if (inst.windowManager.ownsOverlayWebContents(sender.id)) return inst;
    if (inst.tabs.ownsWebContents(sender.id)) return inst;
  }
  return getFocusedInstance();
}

function extractUrlFromArgv(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue;
    if (/^(https?:\/\/|min:\/\/)/i.test(arg)) return arg;
  }
  return null;
}

function createBrowserWindow(options: { isIncognito?: boolean; initialUrl?: string } = {}): BrowserInstance {
  const isIncognito = Boolean(options.isIncognito);
  const id = `win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const hasExistingNormalWindow = [...instances.values()].some((i) => !i.isIncognito);

  let instanceRef: BrowserInstance | null = null;
  const notifyChanged = () => instanceRef?.windowManager.broadcastSnapshot();
  const notifyLayout = () => instanceRef?.windowManager.layout();

  // Normal windows share app-wide singleton DownloadManager & PermissionManager so opening/closing
  // multiple windows never overwrites permission handlers or leaks zombie `will-download` listeners.
  const downloads = isIncognito
    ? new DownloadManager(
        db!,
        true,
        notifyChanged,
        () => instanceRef?.tabs.getSettings() ?? db!.getSettings(),
      )
    : normalDownloads!;

  const permissions = isIncognito
    ? new PermissionManager(
        db!,
        true,
        () => {
          notifyLayout();
          notifyChanged();
        },
        () => (instanceRef?.tabs.getSettings() ?? db!.getSettings()).locale,
        (wcId) => instanceRef?.tabs.setTabMediaCapture(wcId, true),
      )
    : normalPermissions!;

  const tabs = new TabManager({
    windowId: id,
    db: db!,
    shield: shield!,
    downloads,
    permissions,
    extensions: extensions!,
    widevine: widevine!,
    vault: vault!,
    contextMenu: contextMenu!,
    forgetful: isIncognito ? undefined : sharedForgetful!,
    onOpenIncognitoUrl: (url) => createBrowserWindow({ isIncognito: true, initialUrl: url }),
    onCaptureScreenshot: (mode) => {
      void (async () => {
        if (!instanceRef) return;
        const target = instanceRef.tabs.getBestCaptureTarget();
        if (!target) return;
        await screenshotTool.capture(
          target.view.webContents,
          mode,
          target.tab.title || 'MinBrowser Screenshot',
          target.tab.url || '',
        );
        instanceRef.tabs.createTab('min://screenshot', { activate: true });
      })();
    },
    isIncognito,
    isGuest: startupFlags.isGuest,
    profileId: profileManager?.getCurrentProfile().id ?? 'default',
    profileName: profileManager?.getCurrentProfile().name ?? 'Default',
    profileColor: profileManager?.getCurrentProfile().avatarColor ?? '#7DA6B8',
    onShowQrCode: () => {
      instanceRef?.windowManager.openOverlay({ kind: 'qr' });
    },
    restoreSession: !isIncognito && !startupFlags.isGuest && !hasExistingNormalWindow,
    preloadDir,
    rendererOutDir,
    onChanged: notifyChanged,
    onEcoUpdated: (payload) => instanceRef?.windowManager.broadcastEcoUpdate(payload),
    isWindowMinimized: () => Boolean(instanceRef?.windowManager.window.isMinimized()),
    getProtectedPids: () => instanceRef?.windowManager.getProtectedPids() ?? new Set([process.pid]),
    onLayoutNeeded: notifyLayout,
  });

  if (options.initialUrl) {
    tabs.navigateActive(options.initialUrl);
  }

  const windowManager = new WindowManager(id, tabs, permissions, vault!, preloadDir, rendererOutDir);

  instanceRef = {
    id,
    isIncognito,
    downloads,
    permissions,
    tabs,
    windowManager,
  };
  instances.set(id, instanceRef);

  windowManager.window.on('closed', () => {
    if (!instances.has(id)) return;
    instances.delete(id);
    vault?.clearPendingSaveForTab(id);
    windowManager.dispose();
    tabs.dispose();
    if (isIncognito) {
      downloads.dispose();
      permissions.dispose();
    }
  });

  return instanceRef;
}

function registerKeyboardShortcuts(): void {
  const sendToFocusedChrome = (channel: string) => {
    const inst = getFocusedInstance();
    if (inst && !inst.windowManager.chromeView.webContents.isDestroyed()) {
      inst.windowManager.chromeView.webContents.send(channel);
    }
  };

  const menu = Menu.buildFromTemplate([
    {
      label: 'MinBrowser',
      submenu: [
        {
          label: 'New Tab',
          accelerator: 'CmdOrCtrl+T',
          click: () => getFocusedInstance()?.tabs.createTab('min://newtab', { activate: true }),
        },
        {
          label: 'New Window',
          accelerator: 'CmdOrCtrl+N',
          click: () => createBrowserWindow({ isIncognito: false }),
        },
        {
          label: 'New Incognito Window',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => createBrowserWindow({ isIncognito: true }),
        },
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: () => {
            const inst = getFocusedInstance();
            const activeId = inst?.tabs.getSnapshot(false, false).activeTabId;
            if (inst && activeId) inst.tabs.closeTab(activeId);
          },
        },
        {
          label: 'Reopen Closed Tab',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => getFocusedInstance()?.tabs.reopenClosedTab(),
        },
        {
          label: 'Focus Address Bar',
          accelerator: 'CmdOrCtrl+L',
          click: () => {
            sendToFocusedChrome(IPC.SHORTCUT_FOCUS_OMNIBOX);
          },
        },
        {
          label: 'Command Palette',
          accelerator: 'CmdOrCtrl+K',
          click: () => {
            const inst = getFocusedInstance();
            if (!inst) return;
            if (inst.windowManager.isOverlayOpen()) inst.windowManager.closeOverlay();
            else inst.windowManager.openOverlay({ kind: 'command' });
          },
        },
        {
          label: 'Tab Search',
          accelerator: 'CmdOrCtrl+Shift+A',
          click: () => {
            const inst = getFocusedInstance();
            if (!inst) return;
            if (inst.windowManager.isOverlayOpen()) inst.windowManager.closeOverlay();
            else inst.windowManager.openOverlay({ kind: 'tab-search' });
          },
        },
        {
          label: 'Task Manager',
          accelerator: 'Shift+Escape',
          click: () => {
            const inst = getFocusedInstance();
            if (!inst) return;
            if (inst.windowManager.isOverlayOpen()) inst.windowManager.closeOverlay();
            else inst.windowManager.openOverlay({ kind: 'task-manager' });
          },
        },
        {
          label: 'Toggle AI Assistant Sidebar',
          accelerator: 'Alt+A',
          click: () => getFocusedInstance()?.tabs.toggleAiSidebar(),
        },
        {
          label: 'Find in Page',
          accelerator: 'CmdOrCtrl+F',
          click: () => {
            const inst = getFocusedInstance();
            inst?.tabs.openFind();
            sendToFocusedChrome(IPC.SHORTCUT_FIND_IN_PAGE);
          },
        },
        {
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: () => getFocusedInstance()?.tabs.reload(),
        },
        {
          label: 'Hard Reload',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => getFocusedInstance()?.tabs.hardReload(),
        },
        {
          label: 'Reload F5',
          accelerator: 'F5',
          click: () => getFocusedInstance()?.tabs.reload(),
        },
        {
          label: 'Hard Reload F5',
          accelerator: 'CmdOrCtrl+F5',
          click: () => getFocusedInstance()?.tabs.hardReload(),
        },
        {
          label: 'Back',
          accelerator: 'Alt+Left',
          click: () => getFocusedInstance()?.tabs.goBack(),
        },
        {
          label: 'Forward',
          accelerator: 'Alt+Right',
          click: () => getFocusedInstance()?.tabs.goForward(),
        },
        {
          label: 'Next Tab',
          accelerator: 'Ctrl+Tab',
          click: () => getFocusedInstance()?.tabs.activateNextTab(1),
        },
        {
          label: 'Previous Tab',
          accelerator: 'Ctrl+Shift+Tab',
          click: () => getFocusedInstance()?.tabs.activateNextTab(-1),
        },
        ...([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map((idx) => ({
          label: `Switch to Tab ${idx}`,
          accelerator: `CmdOrCtrl+${idx}`,
          click: () => getFocusedInstance()?.tabs.activateTabByIndex(idx),
        })),
        {
          label: 'Bookmark Current Page',
          accelerator: 'CmdOrCtrl+D',
          click: () => {
            getFocusedInstance()?.tabs.toggleBookmarkActive();
            for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
          },
        },
        {
          label: 'Toggle Bookmarks Bar',
          accelerator: 'CmdOrCtrl+Shift+B',
          click: () => {
            const inst = getFocusedInstance();
            if (!inst) return;
            const s = inst.tabs.getSettings();
            const next = inst.tabs.updateSettings({ showBookmarksBar: !s.showBookmarksBar });
            for (const other of instances.values()) {
              if (other !== inst) other.tabs.syncSettingsFromShared(next);
            }
          },
        },
        {
          label: 'View Page Source',
          accelerator: 'CmdOrCtrl+U',
          click: () => getFocusedInstance()?.tabs.viewPageSource(),
        },
        {
          label: 'Clear Browsing Data',
          accelerator: 'CmdOrCtrl+Shift+Delete',
          click: () => getFocusedInstance()?.tabs.createTab('min://settings#clear-data', { activate: true }),
        },
        {
          label: 'Toggle Fullscreen',
          accelerator: 'F11',
          click: () => {
            const win = getFocusedInstance()?.windowManager.window;
            if (win) win.setFullScreen(!win.isFullScreen());
          },
        },
        {
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+=',
          click: () => getFocusedInstance()?.tabs.zoomIn(),
        },
        {
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          click: () => getFocusedInstance()?.tabs.zoomOut(),
        },
        {
          label: 'Zoom Reset',
          accelerator: 'CmdOrCtrl+0',
          click: () => getFocusedInstance()?.tabs.zoomReset(),
        },
        {
          label: 'Print',
          accelerator: 'CmdOrCtrl+P',
          click: () => getFocusedInstance()?.tabs.printActive(),
        },
        {
          label: 'Toggle Sidebar',
          accelerator: 'CmdOrCtrl+B',
          click: () => {
            const inst = getFocusedInstance();
            if (!inst) return;
            const s = inst.tabs.getSettings();
            const next = inst.tabs.updateSettings({ sidebarCollapsed: !s.sidebarCollapsed });
            for (const other of instances.values()) {
              if (other !== inst) other.tabs.syncSettingsFromShared(next);
            }
          },
        },
        {
          label: 'Toggle Split View',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => getFocusedInstance()?.tabs.toggleSplitView(),
        },
        {
          label: 'Toggle Reader Mode',
          accelerator: 'Alt+R',
          click: () => getFocusedInstance()?.tabs.toggleReaderMode(),
        },
        {
          label: 'Toggle Smart Dark Mode',
          accelerator: 'Alt+D',
          click: () => void getFocusedInstance()?.tabs.toggleSmartDarkMode(),
        },
        {
          label: 'Picture-in-Picture',
          accelerator: 'Alt+P',
          click: () => void getFocusedInstance()?.tabs.togglePictureInPicture(),
        },
        {
          label: 'Capture Screenshot',
          accelerator: 'CmdOrCtrl+Shift+X',
          click: async () => {
            const inst = getFocusedInstance();
            const target = inst?.tabs.getBestCaptureTarget();
            if (!inst || !target) return;
            await screenshotTool.capture(
              target.view.webContents,
              'visible',
              target.tab.title || 'Screenshot',
              target.tab.url || '',
            );
            inst.tabs.createTab('min://screenshot', { activate: true });
          },
        },
        {
          label: 'History',
          accelerator: 'CmdOrCtrl+H',
          click: () => getFocusedInstance()?.tabs.createTab('min://history', { activate: true }),
        },
        {
          label: 'Downloads',
          accelerator: 'CmdOrCtrl+J',
          click: () => getFocusedInstance()?.tabs.createTab('min://downloads', { activate: true }),
        },
        {
          label: 'Bookmarks',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => getFocusedInstance()?.tabs.createTab('min://bookmarks', { activate: true }),
        },
        {
          label: 'Settings',
          accelerator: 'CmdOrCtrl+,',
          click: () => getFocusedInstance()?.tabs.createTab('min://settings', { activate: true }),
        },
        {
          label: 'Developer Tools',
          accelerator: 'F12',
          click: () => getFocusedInstance()?.tabs.openDevToolsForActive(),
        },
        {
          label: 'Quit',
          accelerator: 'CmdOrCtrl+Q',
          click: () => app.quit(),
        },
      ],
    },
  ]);

  Menu.setApplicationMenu(menu);
}

function escapeHtmlAttr(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function decodeHtmlEntities(raw: string): string {
  return raw.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|#39);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos' || lower === '#39') return "'";
    if (lower.startsWith('#x')) {
      const cp = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
    }
    if (lower.startsWith('#')) {
      const cp = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
    }
    return match;
  });
}

export function parseNetscapeBookmarksHtml(html: string): Array<{ title: string; url: string; folder: string }> {
  const results: Array<{ title: string; url: string; folder: string }> = [];
  let currentFolder = 'Imported';
  const tokenRe = /<H3[^>]*>([\s\S]*?)<\/H3>|<A\s+[^>]*HREF="([^"]+)"[^>]*>([\s\S]*?)<\/A>/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html)) !== null) {
    if (m[1]) {
      currentFolder = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, '')).trim() || 'Imported';
    } else if (m[2]) {
      const decodedUrl = decodeHtmlEntities(m[2]);
      const normalized = normalizeUserUrl(decodedUrl, false);
      if (normalized) {
        const title = decodeHtmlEntities((m[3] || '').replace(/<[^>]+>/g, '')).trim() || normalized;
        results.push({ title, url: normalized, folder: currentFolder });
      }
    }
  }
  return results;
}

/**
 * Registers IPC handlers required by `preload/content.cjs` in BOTH normal browser tabs
 * AND standalone PWA windows (`--app=` / `--app-b64=`), ensuring Shield, Vault autofill,
 * Translate, and telemetry channels are always active before any web page loads.
 */
function registerWebContentIpcHandlers(): void {
  if (webContentHandlersRegistered) return;
  webContentHandlersRegistered = true;

  ipcMain.on(IPC.SHIELD_GET_PAGE_INIT, (e, url: string) => {
    try {
      assertIpcSender(e, 'web', IPC.SHIELD_GET_PAGE_INIT);
      e.returnValue = shield?.getPageInitScript(url) ?? '';
    } catch {
      e.returnValue = '';
    }
  });
  ipcMain.handle(IPC.SHIELD_GET_COSMETICS, (e, url: string) => {
    assertIpcSender(e, 'web', IPC.SHIELD_GET_COSMETICS);
    return shield?.getCosmeticPayload(url) ?? { css: '', exceptions: [], generichide: true };
  });
  ipcMain.handle(
    IPC.SHIELD_GET_HIDDEN_SELECTORS,
    (e, classes: string[], ids: string[], exceptions: string[]) => {
      assertIpcSender(e, 'web', IPC.SHIELD_GET_HIDDEN_SELECTORS);
      return shield?.getGenericHiddenSelectors(classes, ids, exceptions) ?? [];
    },
  );
  ipcMain.on(IPC.CONTENT_SCROLL_SYNC, (e, scrollY: number) => {
    assertIpcSender(e, 'web', IPC.CONTENT_SCROLL_SYNC);
    getInstanceForSender(e.sender)?.tabs.updateTabScroll(e.sender.id, scrollY);
  });
  ipcMain.on(IPC.CONTENT_FORM_DIRTY, (e, isDirty: boolean) => {
    assertIpcSender(e, 'web', IPC.CONTENT_FORM_DIRTY);
    getInstanceForSender(e.sender)?.tabs.updateTabFormDirty(e.sender.id, Boolean(isDirty));
  });
  ipcMain.on(IPC.PEEK_OPEN, (e, url: string) => {
    assertIpcSender(e, 'web', IPC.PEEK_OPEN);
    getInstanceForSender(e.sender)?.tabs.openPeek(url);
  });
  ipcMain.on(IPC.READER_STATE_CHANGED, (e, active: boolean) => {
    assertIpcSender(e, 'web', IPC.READER_STATE_CHANGED);
    getInstanceForSender(e.sender)?.tabs.setReaderModeState(e.sender.id, Boolean(active));
  });
  ipcMain.on(IPC.PICKER_SAVE_SELECTOR, (e, domain: string, selector: string) => {
    assertIpcSender(e, 'web', IPC.PICKER_SAVE_SELECTOR);
    if (!db || !domain || !selector) return;
    db.addCustomCosmeticRule(domain, selector);
    broadcastAll();
  });
  ipcMain.handle(IPC.VAULT_MATCH_ORIGIN, (e) => {
    assertIpcSender(e, 'web', IPC.VAULT_MATCH_ORIGIN);
    const inst = getInstanceForSender(e.sender);
    if (!vault || inst?.isIncognito) return [];
    const trustedUrl = e.senderFrame?.url || e.sender.getURL();
    return vault.matchByPageUrl(trustedUrl);
  });
  ipcMain.handle(IPC.VAULT_AUTOFILL_REQUEST, (e, id: string) => {
    assertIpcSender(e, 'web', IPC.VAULT_AUTOFILL_REQUEST);
    const inst = getInstanceForSender(e.sender);
    if (!vault || inst?.isIncognito) return null;
    const trustedUrl = e.senderFrame?.url || e.sender.getURL();
    return vault.revealPassword(id, trustedUrl);
  });
  ipcMain.on(IPC.VAULT_CAPTURE_SUBMIT, (e, title: string, username: string, password: string) => {
    assertIpcSender(e, 'web', IPC.VAULT_CAPTURE_SUBMIT);
    const inst = getInstanceForSender(e.sender);
    if (!vault || !inst || inst.isIncognito) return;
    const trustedUrl = e.senderFrame?.url || e.sender.getURL();
    const tabId = inst.tabs.getTabIdByWebContentsId(e.sender.id) ?? undefined;
    vault.proposeSaveFromPage(trustedUrl, title, username, password, { windowId: inst.id, tabId });
  });
  ipcMain.handle(IPC.TRANSLATE_BATCH, async (e, texts: string[], targetLang: string) => {
    assertIpcSender(e, 'web', IPC.TRANSLATE_BATCH);
    if (!Array.isArray(texts)) return [];
    return translateTextBatch(texts.slice(0, 120), targetLang || 'vi');
  });
  ipcMain.on(IPC.TRANSLATE_STATE_CHANGED, (e, translated: boolean) => {
    assertIpcSender(e, 'web', IPC.TRANSLATE_STATE_CHANGED);
    getInstanceForSender(e.sender)?.tabs.setTabTranslatedState(e.sender.id, Boolean(translated));
  });
  ipcMain.on(IPC.READ_ALOUD_STATE_CHANGED, (e, active: boolean) => {
    assertIpcSender(e, 'web', IPC.READ_ALOUD_STATE_CHANGED);
    getInstanceForSender(e.sender)?.tabs.setTabReadAloudState(e.sender.id, Boolean(active));
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC.GET_SNAPSHOT, (e) => {
    assertIpcSender(e, 'privileged', IPC.GET_SNAPSHOT);
    const inst = getInstanceForSender(e.sender);
    if (!inst) return null;
    return inst.tabs.getSnapshot(
      inst.windowManager.window.isMaximized(),
      inst.windowManager.window.isFullScreen(),
    );
  });

  // Window controls
  ipcMain.handle(IPC.WIN_MINIMIZE, (e) => {
    assertIpcSender(e, 'chrome', IPC.WIN_MINIMIZE);
    getInstanceForSender(e.sender)?.windowManager.window.minimize();
  });
  ipcMain.handle(IPC.WIN_MAXIMIZE_TOGGLE, (e) => {
    assertIpcSender(e, 'chrome', IPC.WIN_MAXIMIZE_TOGGLE);
    const win = getInstanceForSender(e.sender)?.windowManager.window;
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.handle(IPC.WIN_CLOSE, (e) => {
    assertIpcSender(e, 'chrome', IPC.WIN_CLOSE);
    getInstanceForSender(e.sender)?.windowManager.window.close();
  });
  ipcMain.handle(IPC.WIN_DEVTOOLS_ACTIVE, (e) => {
    assertIpcSender(e, 'chrome', IPC.WIN_DEVTOOLS_ACTIVE);
    getInstanceForSender(e.sender)?.tabs.openDevToolsForActive();
  });
  ipcMain.handle(IPC.WIN_NEW_NORMAL, (e) => {
    assertIpcSender(e, 'privileged', IPC.WIN_NEW_NORMAL);
    createBrowserWindow({ isIncognito: false });
    return true;
  });
  ipcMain.handle(IPC.WIN_NEW_INCOGNITO, (e) => {
    assertIpcSender(e, 'privileged', IPC.WIN_NEW_INCOGNITO);
    createBrowserWindow({ isIncognito: true });
    return true;
  });

  // Tabs & Navigation
  ipcMain.handle(IPC.TAB_CREATE, (e, url?: string) => {
    assertIpcSender(e, 'privileged', IPC.TAB_CREATE);
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    return inst?.tabs.createTab(url ?? 'min://newtab', { activate: true });
  });
  ipcMain.handle(IPC.TAB_ACTIVATE, (e, tabId: string) => {
    assertIpcSender(e, 'chrome', IPC.TAB_ACTIVATE);
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    inst?.tabs.activateTab(tabId);
  });
  ipcMain.handle(IPC.TAB_CLOSE, (e, tabId: string) => {
    assertIpcSender(e, 'chrome', IPC.TAB_CLOSE);
    getInstanceForSender(e.sender)?.tabs.closeTab(tabId);
  });
  ipcMain.handle(IPC.TAB_PIN_TOGGLE, (e, tabId: string) => {
    assertIpcSender(e, 'chrome', IPC.TAB_PIN_TOGGLE);
    getInstanceForSender(e.sender)?.tabs.togglePin(tabId);
  });
  ipcMain.handle(IPC.TAB_MUTE_TOGGLE, (e, tabId: string) => {
    assertIpcSender(e, 'chrome', IPC.TAB_MUTE_TOGGLE);
    getInstanceForSender(e.sender)?.tabs.toggleMute(tabId);
  });
  ipcMain.handle(IPC.TAB_HIBERNATE, (e, tabId: string) => {
    assertIpcSender(e, 'chrome', IPC.TAB_HIBERNATE);
    getInstanceForSender(e.sender)?.tabs.hibernateTab(tabId);
  });
  ipcMain.handle(IPC.TAB_HIBERNATE_ALL_INACTIVE, (e) => {
    assertIpcSender(e, 'privileged', IPC.TAB_HIBERNATE_ALL_INACTIVE);
    return getInstanceForSender(e.sender)?.tabs.hibernateAllInactive() ?? 0;
  });
  ipcMain.handle(IPC.TAB_NAVIGATE, (e, input: string, tabId?: string) => {
    assertIpcSender(e, 'privileged', IPC.TAB_NAVIGATE);
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    if (tabId) inst?.tabs.navigateTab(tabId, input);
    else inst?.tabs.navigateActive(input);
  });
  ipcMain.handle(IPC.TAB_BACK, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_BACK);
    getInstanceForSender(e.sender)?.tabs.goBack();
  });
  ipcMain.handle(IPC.TAB_FORWARD, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_FORWARD);
    getInstanceForSender(e.sender)?.tabs.goForward();
  });
  ipcMain.handle(IPC.TAB_RELOAD, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_RELOAD);
    getInstanceForSender(e.sender)?.tabs.reload();
  });
  ipcMain.handle(IPC.TAB_STOP, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_STOP);
    getInstanceForSender(e.sender)?.tabs.stop();
  });
  ipcMain.handle(IPC.TAB_DUPLICATE, (e, tabId: string) => {
    assertIpcSender(e, 'chrome', IPC.TAB_DUPLICATE);
    getInstanceForSender(e.sender)?.tabs.duplicateTab(tabId);
  });
  ipcMain.handle(IPC.TAB_REOPEN_CLOSED, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_REOPEN_CLOSED);
    getInstanceForSender(e.sender)?.tabs.reopenClosedTab();
  });
  ipcMain.handle(IPC.TAB_REORDER, (e, tabId: string, targetTabId: string, targetGroupId?: string | null) => {
    assertIpcSender(e, 'chrome', IPC.TAB_REORDER);
    getInstanceForSender(e.sender)?.tabs.reorderTab(tabId, targetTabId, targetGroupId);
  });
  ipcMain.handle(IPC.TAB_PRINT, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_PRINT);
    getInstanceForSender(e.sender)?.tabs.printActive();
  });
  ipcMain.handle(IPC.TAB_EXPORT_PDF, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_EXPORT_PDF);
    return getInstanceForSender(e.sender)?.tabs.exportActivePdf();
  });
  ipcMain.handle(IPC.TAB_ZOOM_IN, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_ZOOM_IN);
    getInstanceForSender(e.sender)?.tabs.zoomIn();
  });
  ipcMain.handle(IPC.TAB_ZOOM_OUT, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_ZOOM_OUT);
    getInstanceForSender(e.sender)?.tabs.zoomOut();
  });
  ipcMain.handle(IPC.TAB_ZOOM_RESET, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_ZOOM_RESET);
    getInstanceForSender(e.sender)?.tabs.zoomReset();
  });

  // Tab Groups
  ipcMain.handle(IPC.TAB_GROUP_CREATE, (e, name: string, color?: string, tabId?: string) => {
    assertIpcSender(e, 'chrome', IPC.TAB_GROUP_CREATE);
    return getInstanceForSender(e.sender)?.tabs.createTabGroup(name, color, tabId);
  });
  ipcMain.handle(IPC.TAB_GROUP_UPDATE, (e, groupId: string, patch: { name?: string; color?: string }) => {
    assertIpcSender(e, 'chrome', IPC.TAB_GROUP_UPDATE);
    getInstanceForSender(e.sender)?.tabs.updateTabGroup(groupId, patch);
  });
  ipcMain.handle(IPC.TAB_GROUP_TOGGLE_COLLAPSE, (e, groupId: string) => {
    assertIpcSender(e, 'chrome', IPC.TAB_GROUP_TOGGLE_COLLAPSE);
    getInstanceForSender(e.sender)?.tabs.toggleTabGroupCollapse(groupId);
  });
  ipcMain.handle(IPC.TAB_GROUP_DELETE, (e, groupId: string) => {
    assertIpcSender(e, 'chrome', IPC.TAB_GROUP_DELETE);
    getInstanceForSender(e.sender)?.tabs.deleteTabGroup(groupId);
  });
  ipcMain.handle(IPC.TAB_SET_GROUP, (e, tabId: string, groupId: string | null) => {
    assertIpcSender(e, 'chrome', IPC.TAB_SET_GROUP);
    getInstanceForSender(e.sender)?.tabs.setTabGroup(tabId, groupId);
  });

  // Split View & Web Panels & Peek Preview
  ipcMain.handle(IPC.SPLIT_TOGGLE, (e) => {
    assertIpcSender(e, 'chrome', IPC.SPLIT_TOGGLE);
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    inst?.tabs.toggleSplitView();
  });
  ipcMain.handle(IPC.SPLIT_SET_RATIO, (e, ratio: number) => {
    assertIpcSender(e, 'chrome', IPC.SPLIT_SET_RATIO);
    getInstanceForSender(e.sender)?.tabs.setSplitRatio(ratio);
  });
  ipcMain.handle(IPC.SPLIT_SWAP, (e) => {
    assertIpcSender(e, 'chrome', IPC.SPLIT_SWAP);
    getInstanceForSender(e.sender)?.tabs.swapSplitPanes();
  });
  ipcMain.handle(IPC.WEBPANEL_TOGGLE, (e, panelId: string) => {
    assertIpcSender(e, 'chrome', IPC.WEBPANEL_TOGGLE);
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.closeOverlay();
    inst?.tabs.toggleWebPanel(panelId);
  });
  ipcMain.handle(IPC.SIDE_PANEL_CLOSE, (e) => {
    assertIpcSender(e, 'chrome', IPC.SIDE_PANEL_CLOSE);
    getInstanceForSender(e.sender)?.tabs.closeSidePanel();
  });
  ipcMain.handle(
    IPC.WEBPANEL_ADD,
    (e, payload: { title: string; url: string; icon?: WebPanelItem['icon'] }) => {
      assertIpcSender(e, 'chrome', IPC.WEBPANEL_ADD);
      const normalized = normalizeUserUrl(payload.url, true);
      if (!normalized) return null;
      const inst = getInstanceForSender(e.sender);
      const created = inst?.tabs.addWebPanel({ title: payload.title, url: normalized, icon: payload.icon }) ?? null;
      for (const other of instances.values()) {
        if (other !== inst) other.tabs.syncWebPanelsFromDb();
      }
      return created;
    },
  );
  // Peek Preview & Reader (web-policy listeners moved to registerWebContentIpcHandlers)
  ipcMain.handle(IPC.PEEK_CLOSE, (e) => {
    assertIpcSender(e, 'chrome', IPC.PEEK_CLOSE);
    getInstanceForSender(e.sender)?.tabs.closePeek();
  });
  ipcMain.handle(IPC.PEEK_PROMOTE_TO_TAB, (e) => {
    assertIpcSender(e, 'chrome', IPC.PEEK_PROMOTE_TO_TAB);
    getInstanceForSender(e.sender)?.tabs.promotePeekToTab();
  });
  ipcMain.handle(IPC.PEEK_BACK, (e) => {
    assertIpcSender(e, 'chrome', IPC.PEEK_BACK);
    getInstanceForSender(e.sender)?.tabs.peekBack();
  });
  ipcMain.handle(IPC.PEEK_RELOAD, (e) => {
    assertIpcSender(e, 'chrome', IPC.PEEK_RELOAD);
    getInstanceForSender(e.sender)?.tabs.peekReload();
  });

  // Productivity & Media
  ipcMain.handle(IPC.READER_TOGGLE, (e) => {
    assertIpcSender(e, 'chrome', IPC.READER_TOGGLE);
    getInstanceForSender(e.sender)?.tabs.toggleReaderMode();
  });
  ipcMain.handle(IPC.DARK_MODE_TOGGLE, (e) => {
    assertIpcSender(e, 'chrome', IPC.DARK_MODE_TOGGLE);
    return getInstanceForSender(e.sender)?.tabs.toggleSmartDarkMode();
  });
  ipcMain.handle(IPC.PIP_TOGGLE, (e, tabId?: string) => {
    assertIpcSender(e, 'chrome', IPC.PIP_TOGGLE);
    return getInstanceForSender(e.sender)?.tabs.togglePictureInPicture(tabId);
  });
  ipcMain.handle(IPC.MEDIA_PLAY_PAUSE, (e, tabId: string) => {
    assertIpcSender(e, 'chrome', IPC.MEDIA_PLAY_PAUSE);
    return getInstanceForSender(e.sender)?.tabs.toggleMediaPlayPause(tabId);
  });
  ipcMain.handle(IPC.MEDIA_DISMISS, (e) => {
    assertIpcSender(e, 'chrome', IPC.MEDIA_DISMISS);
    getInstanceForSender(e.sender)?.tabs.dismissMediaSummary();
  });

  ipcMain.handle(IPC.SCREENSHOT_CAPTURE, async (e, mode: 'visible' | 'fullpage' = 'visible', openTab = true) => {
    assertIpcSender(e, 'privileged', IPC.SCREENSHOT_CAPTURE);
    const inst = getInstanceForSender(e.sender);
    if (!inst) return null;
    inst.windowManager.setOverlayActive(false);
    const target = inst.tabs.getBestCaptureTarget();
    if (!target) return null;
    const payload = await screenshotTool.capture(
      target.view.webContents,
      mode,
      target.tab.title || 'MinBrowser Screenshot',
      target.tab.url || '',
    );
    if (openTab) {
      inst.tabs.createTab('min://screenshot', { activate: true });
    }
    return payload;
  });
  ipcMain.handle(IPC.SCREENSHOT_GET_LATEST, (e) => {
    assertIpcSender(e, 'internal', IPC.SCREENSHOT_GET_LATEST);
    return screenshotTool.getLatest();
  });
  ipcMain.handle(IPC.SCREENSHOT_COPY_IMAGE, (e, dataUrl: string) => {
    assertIpcSender(e, 'internal', IPC.SCREENSHOT_COPY_IMAGE);
    return screenshotTool.copyDataUrlToClipboard(dataUrl);
  });
  ipcMain.handle(
    IPC.SCREENSHOT_SAVE_IMAGE,
    (e, dataUrl: string, title: string, format: 'png' | 'jpeg' | 'webp' = 'png') => {
      assertIpcSender(e, 'internal', IPC.SCREENSHOT_SAVE_IMAGE);
      const locale = getInstanceForSender(e.sender)?.tabs.getSettings().locale ?? 'vi';
      return screenshotTool.saveDataUrlToFile(dataUrl, title, format, locale);
    },
  );

  ipcMain.handle(IPC.PICKER_START, (e) => {
    assertIpcSender(e, 'chrome', IPC.PICKER_START);
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    inst?.tabs.startElementPicker();
  });
  ipcMain.handle(IPC.PICKER_DELETE_SELECTOR, (e, id: string) => {
    assertIpcSender(e, 'privileged', IPC.PICKER_DELETE_SELECTOR);
    db?.deleteCustomCosmeticRule(id);
    broadcastAll();
    const inst = getInstanceForSender(e.sender);
    const activeUrl = inst?.tabs.getActiveView()?.webContents.getURL() ?? '';
    if (activeUrl && !activeUrl.startsWith('min://')) {
      inst?.tabs.reload();
    }
    return db?.listCustomCosmeticRules() ?? [];
  });

  // Encrypted Password Vault & Origin-Strict Autofill
  ipcMain.handle(IPC.VAULT_STATUS, (e) => {
    assertIpcSender(e, 'passwords', IPC.VAULT_STATUS);
    return vault?.getStatus() ?? { locked: false, dpapiAvailable: false };
  });
  ipcMain.handle(IPC.VAULT_LIST, (e) => {
    assertIpcSender(e, 'passwords', IPC.VAULT_LIST);
    return vault?.listSummaries() ?? [];
  });
  ipcMain.handle(
    IPC.VAULT_CREATE,
    (e, payload: { urlOrOrigin: string; title?: string; username: string; password: string; notes?: string }) => {
      assertIpcSender(e, 'passwords', IPC.VAULT_CREATE);
      return vault?.saveCredential(payload) ?? null;
    },
  );
  ipcMain.handle(
    IPC.VAULT_UPDATE,
    (
      e,
      id: string,
      patch: { urlOrOrigin?: string; title?: string; username?: string; password?: string; notes?: string },
    ) => {
      assertIpcSender(e, 'passwords', IPC.VAULT_UPDATE);
      return vault?.updateCredential(id, patch) ?? null;
    },
  );
  ipcMain.handle(IPC.VAULT_REVEAL_PASSWORD, async (e, id: string) => {
    assertIpcSender(e, 'passwords', IPC.VAULT_REVEAL_PASSWORD);
    if (!vault) return null;
    const locale = getInstanceForSender(e.sender)?.tabs.getSettings().locale ?? db?.getSettings().locale ?? 'vi';
    const verified = await vault.verifyOsUserPresence(getDict(locale).vault.authPromptReveal);
    if (!verified) return null;
    return vault.revealPassword(id)?.password ?? null;
  });
  ipcMain.handle(IPC.VAULT_COPY_PASSWORD, async (e, id: string) => {
    assertIpcSender(e, 'passwords', IPC.VAULT_COPY_PASSWORD);
    if (!vault) return { ok: false, authCanceled: false };
    const locale = getInstanceForSender(e.sender)?.tabs.getSettings().locale ?? db?.getSettings().locale ?? 'vi';
    const verified = await vault.verifyOsUserPresence(getDict(locale).vault.authPromptReveal);
    if (!verified) return { ok: false, authCanceled: true };
    const ok = vault.copyPasswordWithAutoClear(id, 30_000);
    return { ok, authCanceled: false };
  });
  ipcMain.handle(IPC.VAULT_DELETE, (e, id: string) => {
    assertIpcSender(e, 'passwords', IPC.VAULT_DELETE);
    return vault?.deleteCredential(id) ?? [];
  });
  ipcMain.handle(
    IPC.VAULT_GENERATE_PASSWORD,
    (e, lengthOrOpts?: number | { length?: number; uppercase?: boolean; digits?: boolean; symbols?: boolean }) => {
      assertIpcSender(e, 'passwords', IPC.VAULT_GENERATE_PASSWORD);
      return vault?.generatePassword(lengthOrOpts) ?? '';
    },
  );
  ipcMain.handle(IPC.VAULT_IMPORT_CHROME_CSV, (e) => {
    assertIpcSender(e, 'passwords', IPC.VAULT_IMPORT_CHROME_CSV);
    return vault?.pickAndImportChromeCsv() ?? { imported: 0 };
  });
  ipcMain.handle(IPC.VAULT_EXPORT, async (e) => {
    assertIpcSender(e, 'passwords', IPC.VAULT_EXPORT);
    if (!vault) return null;
    const locale = getInstanceForSender(e.sender)?.tabs.getSettings().locale ?? db?.getSettings().locale ?? 'vi';
    const verified = await vault.verifyOsUserPresence(getDict(locale).vault.authPromptExport);
    if (!verified) return null;
    return vault.exportVaultToFile();
  });

  ipcMain.handle(IPC.VAULT_RESPOND_SAVE_PROMPT, (e, id: string, shouldSave: boolean) => {
    assertIpcSender(e, 'chrome', IPC.VAULT_RESPOND_SAVE_PROMPT);
    vault?.respondSavePrompt(id, shouldSave);
  });

  // E2EE Sync (Local Cloud Folder / WebDAV)
  ipcMain.handle(IPC.SYNC_GET_CONFIG, (e) => {
    assertIpcSender(e, 'internal', IPC.SYNC_GET_CONFIG);
    return syncEngine?.getConfig() ?? null;
  });
  ipcMain.handle(IPC.SYNC_UPDATE_CONFIG, (e, patch) => {
    assertIpcSender(e, 'internal', IPC.SYNC_UPDATE_CONFIG);
    return syncEngine?.updateConfig(patch) ?? null;
  });
  ipcMain.handle(IPC.SYNC_PICK_FOLDER, (e) => {
    assertIpcSender(e, 'internal', IPC.SYNC_PICK_FOLDER);
    return syncEngine?.pickLocalSyncFolder() ?? null;
  });
  ipcMain.handle(IPC.SYNC_TEST_WEBDAV, (e, override) => {
    assertIpcSender(e, 'internal', IPC.SYNC_TEST_WEBDAV);
    return syncEngine?.testWebdavConnection(override) ?? { ok: false, error: 'Sync engine unavailable' };
  });
  ipcMain.handle(IPC.SYNC_RUN_NOW, async (e) => {
    assertIpcSender(e, 'internal', IPC.SYNC_RUN_NOW);
    if (!syncEngine) return null;
    const res = await syncEngine.syncNow();
    for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
    return res;
  });

  // Workspaces
  ipcMain.handle(IPC.WORKSPACE_SWITCH, (e, workspaceId: string) => {
    assertIpcSender(e, 'chrome', IPC.WORKSPACE_SWITCH);
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    inst?.tabs.switchWorkspace(workspaceId);
  });
  ipcMain.handle(
    IPC.WORKSPACE_CREATE,
    (e, input: string | { name: string; icon?: Workspace['icon']; accentColor?: string }) => {
      assertIpcSender(e, 'chrome', IPC.WORKSPACE_CREATE);
      return getInstanceForSender(e.sender)?.tabs.createWorkspace(input);
    },
  );
  ipcMain.handle(IPC.WORKSPACE_RENAME, (e, workspaceId: string, name: string) => {
    assertIpcSender(e, 'chrome', IPC.WORKSPACE_RENAME);
    getInstanceForSender(e.sender)?.tabs.renameWorkspace(workspaceId, name);
  });

  // Custom Mica Context Menu Routing
  ipcMain.on(IPC.CONTEXT_MENU_SELECT, (e, itemId: string) => {
    assertIpcSender(e, 'chrome', IPC.CONTEXT_MENU_SELECT);
    contextMenu?.handleSelect(itemId);
  });
  ipcMain.on(IPC.CONTEXT_MENU_DISMISS, (e) => {
    assertIpcSender(e, 'chrome', IPC.CONTEXT_MENU_DISMISS);
    contextMenu?.dismiss();
  });

  ipcMain.handle(IPC.CONTEXT_MENU_SHOW_CHROME, async (e, req: ChromeContextMenuRequest) => {
    assertIpcSender(e, 'privileged', IPC.CONTEXT_MENU_SHOW_CHROME);
    const inst = getInstanceForSender(e.sender);
    if (!inst || !contextMenu) return;

    const snap = inst.tabs.getSnapshot(false, false);
    const locale = snap.settings.locale;
    const cursor = screen.getCursorScreenPoint();
    const themePreset = inst.isIncognito ? 'quiet-architectural' : snap.settings.themePreset;
    const colorMode: 'dark' | 'light' = inst.isIncognito
      ? 'dark'
      : snap.settings.colorMode === 'light'
        ? 'light'
        : snap.settings.colorMode === 'system'
          ? nativeTheme.shouldUseDarkColors
            ? 'dark'
            : 'light'
          : 'dark';
    const cleanUrl = (raw: string) => shield?.stripUrl(raw) ?? raw;

    const showBuilt = (built: {
      items: import('@minbrowser/shared').ContextMenuItemDescriptor[];
      actions: Map<string, () => void>;
    }) => {
      contextMenu!.show({
        items: built.items,
        actions: built.actions,
        themePreset,
        colorMode,
        screenX: cursor.x,
        screenY: cursor.y,
      });
    };

    if (req.kind === 'tab') {
      const tab = snap.tabs.find((t) => t.id === req.tabId);
      if (!tab) return;
      const wsTabs = snap.tabs.filter((t) => t.workspaceId === tab.workspaceId && !t.isPinned);
      const tabIdx = wsTabs.findIndex((t) => t.id === tab.id);
      const built = buildTabContextMenu({
        locale,
        tab,
        isActive: tab.id === snap.activeTabId,
        workspaceTabsCount: wsTabs.length,
        hasTabsBelow: tabIdx >= 0 && tabIdx < wsTabs.length - 1,
        hasClosedTabs: inst.tabs.hasClosedTabs(),
        groups: snap.tabGroups.filter((g) => g.workspaceId === tab.workspaceId),
        workspaces: inst.isIncognito ? [] : snap.workspaces,
        cleanUrl,
        onDuplicate: () => inst.tabs.duplicateTab(tab.id),
        onTogglePin: () => inst.tabs.togglePin(tab.id),
        onHibernate: () => inst.tabs.hibernateTab(tab.id),
        onWake: () => inst.tabs.activateTab(tab.id),
        onToggleMute: () => inst.tabs.toggleMute(tab.id),
        onOpenSplitWith: () => inst.tabs.openTabInSplitView(tab.id),
        onCopyUrl: (u) => void clipboard.writeText(u),
        onSetGroup: (gid) => inst.tabs.setTabGroup(tab.id, gid),
        onCreateGroup: () => {
          const n = snap.tabGroups.filter((g) => g.workspaceId === tab.workspaceId).length + 1;
          inst.tabs.createTabGroup(locale === 'vi' ? `Nhóm ${n}` : `Group ${n}`, '#7DA6B8', tab.id);
        },
        onMoveWorkspace: (wsId) => inst.tabs.moveTabToWorkspace(tab.id, wsId),
        onClose: () => inst.tabs.closeTab(tab.id),
        onCloseOthers: () => inst.tabs.closeOtherTabs(tab.id),
        onCloseBelow: () => inst.tabs.closeTabsBelow(tab.id),
        onReopenClosed: () => inst.tabs.reopenClosedTab(),
      });
      showBuilt(built);
      return;
    }

    if (req.kind === 'workspace') {
      const ws = snap.workspaces.find((w) => w.id === req.workspaceId);
      if (!ws) return;
      showBuilt(
        buildWorkspaceContextMenu({
          locale,
          workspace: ws,
          canDelete: !inst.isIncognito && snap.workspaces.length > 1,
          onNewTab: () => inst.tabs.createTab('min://newtab', { activate: true, workspaceId: ws.id }),
          onRename: () => {
            inst.windowManager.openOverlay({
              kind: 'rename-workspace',
              promptId: ws.id,
              promptValue: ws.name,
            });
          },
          onSleepAll: () => inst.tabs.sleepTabsInWorkspace(ws.id),
          onDelete: () => inst.tabs.deleteWorkspace(ws.id),
        }),
      );
      return;
    }

    if (req.kind === 'tab-group') {
      const group = snap.tabGroups.find((g) => g.id === req.groupId);
      if (!group) return;
      showBuilt(
        buildTabGroupContextMenu({
          locale,
          group,
          onNewTab: () => inst.tabs.createTab('min://newtab', { activate: true, groupId: group.id }),
          onRename: () => {
            inst.windowManager.openOverlay({
              kind: 'rename-group',
              promptId: group.id,
              promptValue: group.name,
            });
          },
          onRecolor: (color) => inst.tabs.updateTabGroup(group.id, { color }),
          onSleepGroup: () => inst.tabs.sleepTabsInGroup(group.id),
          onUngroup: () => inst.tabs.deleteTabGroup(group.id),
          onCloseGroup: () => inst.tabs.closeTabGroupWithTabs(group.id),
        }),
      );
      return;
    }

    if (req.kind === 'bookmark') {
      showBuilt(
        buildShortcutContextMenu({
          locale,
          url: req.url,
          allowEdit: true,
          onOpenNewTab: () => inst.tabs.createTab(req.url, { activate: true }),
          onOpenIncognito: () => createBrowserWindow({ isIncognito: true, initialUrl: req.url }),
          onCopyUrl: () => void clipboard.writeText(cleanUrl(req.url)),
          onEdit: () => {
            if (e.sender.id === inst.windowManager.chromeView.webContents.id) {
              inst.windowManager.openOverlay({
                kind: 'edit-bookmark',
                promptId: req.bookmarkId,
                promptValue: JSON.stringify({ title: req.title, url: req.url }),
              });
            } else {
              e.sender.send(IPC.CONTEXT_MENU_INLINE_PROMPT, {
                kind: 'edit-bookmark',
                id: req.bookmarkId,
                title: req.title,
                url: req.url,
              });
            }
          },
          onDelete: () => {
            db?.deleteBookmark(req.bookmarkId);
            for (const w of instances.values()) w.tabs.refreshBookmarkFlags();
          },
        }),
      );
      return;
    }

    if (req.kind === 'speed-dial') {
      showBuilt(
        buildShortcutContextMenu({
          locale,
          url: req.url,
          allowEdit: true,
          onOpenNewTab: () => inst.tabs.createTab(req.url, { activate: true }),
          onOpenIncognito: () => createBrowserWindow({ isIncognito: true, initialUrl: req.url }),
          onCopyUrl: () => void clipboard.writeText(cleanUrl(req.url)),
          onEdit: () => {
            e.sender.send(IPC.CONTEXT_MENU_INLINE_PROMPT, {
              kind: 'edit-speed-dial',
              id: req.itemId,
              title: req.title,
              url: req.url,
            });
          },
          onDelete: () => {
            db?.removeSpeedDial(req.itemId);
            broadcastAll();
          },
        }),
      );
      return;
    }

    if (req.kind === 'web-panel') {
      const panel = snap.webPanels.find((p) => p.id === req.panelId);
      if (!panel) return;
      showBuilt(
        buildWebPanelContextMenu({
          locale,
          panel,
          onToggle: () => inst.tabs.toggleWebPanel(panel.id),
          onReload: () => inst.tabs.reloadWebPanel(panel.id),
          onOpenAsTab: () => inst.tabs.promoteWebPanelToTab(panel.id),
          onDelete: () => {
            inst.tabs.removeWebPanel(panel.id);
            for (const other of instances.values()) {
              if (other !== inst) other.tabs.syncWebPanelsFromDb();
            }
          },
        }),
      );
      return;
    }

    if (req.kind === 'omnibox') {
      const active = snap.tabs.find((t) => t.id === snap.activeTabId);
      const clipText = await clipboard.readText().catch(() => '');
      showBuilt(
        buildOmniboxContextMenu({
          locale,
          hasUrl: Boolean(active?.url && !active.url.startsWith('min://')),
          clipboardText: clipText,
          onCopyClean: () => {
            if (active?.url) void clipboard.writeText(cleanUrl(active.url));
          },
          onCopyRaw: () => {
            if (active?.url) void clipboard.writeText(active.url);
          },
          onPasteAndGo: () => {
            if (clipText.trim()) inst.tabs.navigateActive(clipText.trim());
          },
          onFocusEdit: () => {
            inst.windowManager.setOverlayActive(true);
            inst.windowManager.chromeView.webContents.send(IPC.SHORTCUT_FOCUS_OMNIBOX);
          },
        }),
      );
    }
  });

  // Find in Page
  ipcMain.handle(IPC.FIND_OPEN, (e) => {
    assertIpcSender(e, 'chrome', IPC.FIND_OPEN);
    getInstanceForSender(e.sender)?.tabs.openFind();
  });
  ipcMain.handle(IPC.FIND_QUERY, (e, query: string, matchCase?: boolean) => {
    assertIpcSender(e, 'chrome', IPC.FIND_QUERY);
    getInstanceForSender(e.sender)?.tabs.findQuery(query, matchCase);
  });
  ipcMain.handle(IPC.FIND_NEXT, (e) => {
    assertIpcSender(e, 'chrome', IPC.FIND_NEXT);
    getInstanceForSender(e.sender)?.tabs.findNext();
  });
  ipcMain.handle(IPC.FIND_PREV, (e) => {
    assertIpcSender(e, 'chrome', IPC.FIND_PREV);
    getInstanceForSender(e.sender)?.tabs.findPrev();
  });
  ipcMain.handle(IPC.FIND_CLOSE, (e) => {
    assertIpcSender(e, 'chrome', IPC.FIND_CLOSE);
    getInstanceForSender(e.sender)?.tabs.closeFind();
  });

  // Omnibox & Overlay
  ipcMain.handle(IPC.OMNIBOX_SUGGEST, (e, query: string) => {
    assertIpcSender(e, 'chrome', IPC.OMNIBOX_SUGGEST);
    return getInstanceForSender(e.sender)?.tabs.getOmniboxSuggestions(query) ?? [];
  });
  ipcMain.handle(IPC.OMNIBOX_SUGGEST_REMOTE, async (e, query: string) => {
    assertIpcSender(e, 'chrome', IPC.OMNIBOX_SUGGEST_REMOTE);
    const inst = getInstanceForSender(e.sender);
    if (!inst || inst.isIncognito || startupFlags.isGuest) return [];
    const settings = inst.tabs.getSettings();
    if (!settings.searchSuggestEnabled) return [];
    return fetchRemoteOmniboxSuggestions({
      windowKey: inst.id,
      query: String(query ?? ''),
      engine: settings.searchEngine,
      locale: settings.locale,
      maxItems: 8,
    });
  });
  ipcMain.handle(IPC.OVERLAY_OPEN, (e, req?: OverlayOpenRequest) => {
    assertIpcSender(e, 'chrome', IPC.OVERLAY_OPEN);
    if (req) {
      getInstanceForSender(e.sender)?.windowManager.openOverlay(req);
    }
  });
  ipcMain.handle(IPC.OVERLAY_CLOSE, (e) => {
    assertIpcSender(e, 'chrome', IPC.OVERLAY_CLOSE);
    getInstanceForSender(e.sender)?.windowManager.closeOverlay();
  });
  ipcMain.handle(IPC.TAB_HOVER_SHOW, (e, payload: TabHoverPreviewPayload) => {
    assertIpcSender(e, 'chrome', IPC.TAB_HOVER_SHOW);
    getInstanceForSender(e.sender)?.windowManager.showTabHoverPreview(payload);
  });
  ipcMain.handle(IPC.TAB_HOVER_HIDE, (e) => {
    assertIpcSender(e, 'chrome', IPC.TAB_HOVER_HIDE);
    getInstanceForSender(e.sender)?.windowManager.hideTabHoverPreview();
  });
  ipcMain.handle(IPC.TAB_HOVER_THUMBNAIL, (e, tabId: string) => {
    assertIpcSender(e, 'chrome', IPC.TAB_HOVER_THUMBNAIL);
    return getInstanceForSender(e.sender)?.tabs.getTabThumbnail(tabId) ?? null;
  });
  ipcMain.handle(IPC.SIDEBAR_HOVER_EXPAND, (e, expanded: boolean) => {
    assertIpcSender(e, 'chrome', IPC.SIDEBAR_HOVER_EXPAND);
    getInstanceForSender(e.sender)?.windowManager.setSidebarHoverExpanded(Boolean(expanded));
  });

  // Shield, Site Rules & Privacy
  ipcMain.handle(IPC.SHIELD_TOGGLE_SITE, (e, domain: string) => {
    assertIpcSender(e, 'privileged', IPC.SHIELD_TOGGLE_SITE);
    const enabled = shield?.toggleSiteShield(domain) ?? true;
    getInstanceForSender(e.sender)?.tabs.reload();
    return enabled;
  });
  ipcMain.handle(IPC.SHIELD_UPDATE_FILTERS, (e) => {
    assertIpcSender(e, 'privileged', IPC.SHIELD_UPDATE_FILTERS);
    return shield?.updateFilterLists();
  });
  ipcMain.handle(IPC.SITE_RULES_LIST, (e) => {
    assertIpcSender(e, 'internal', IPC.SITE_RULES_LIST);
    return (
      db?.getSiteRulesOverview() ?? {
        shieldOverrides: [],
        customCosmetics: [],
        siteZooms: [],
        siteDarkModes: [],
        forgetfulSites: [],
        scriptBlockedSites: [],
      }
    );
  });
  ipcMain.handle(IPC.SITE_RULES_REMOVE_SHIELD, (e, domain: string) => {
    assertIpcSender(e, 'internal', IPC.SITE_RULES_REMOVE_SHIELD);
    shield?.removeSiteOverride(domain);
    broadcastAll();
    return db?.getSiteRulesOverview();
  });
  ipcMain.handle(IPC.SITE_RULES_RESET_ZOOM, (e, domain: string) => {
    assertIpcSender(e, 'internal', IPC.SITE_RULES_RESET_ZOOM);
    db?.setSiteZoom(domain, 1.0);
    broadcastAll();
    return db?.getSiteRulesOverview();
  });
  ipcMain.handle(IPC.SITE_RULES_REMOVE_DARK, (e, domain: string) => {
    assertIpcSender(e, 'internal', IPC.SITE_RULES_REMOVE_DARK);
    db?.setSiteDarkMode(domain, false);
    broadcastAll();
    return db?.getSiteRulesOverview();
  });
  ipcMain.handle(IPC.PRIVACY_CLEAR_DATA, async (e, opts: ClearBrowsingDataOptions) => {
    assertIpcSender(e, 'internal', IPC.PRIVACY_CLEAR_DATA);
    if (opts.history) {
      db?.clearHistory();
    }
    const partitions = new Set<string>([
      'persist:ws-work',
      'persist:ws-personal',
      'persist:ws-creative',
      'persist:min-ai-assistant',
    ]);
    for (const ws of db?.getWorkspaces() ?? []) {
      partitions.add(ws.partition);
    }
    const targetSessions = [session.defaultSession, ...[...partitions].map((p) => session.fromPartition(p))];
    for (const ses of targetSessions) {
      if (opts.cache) {
        await ses.clearCache().catch(() => {});
      }
      const storages: Array<'cookies' | 'localstorage' | 'indexdb' | 'serviceworkers' | 'cachestorage'> = [];
      if (opts.cookies) storages.push('cookies');
      if (opts.storage) storages.push('localstorage', 'indexdb', 'serviceworkers', 'cachestorage');
      if (storages.length > 0) {
        await ses.clearStorageData({ storages }).catch(() => {});
      }
    }
    broadcastAll();
    return true;
  });

  // Downloads
  ipcMain.handle(IPC.DOWNLOAD_LIST, (e) => {
    assertIpcSender(e, 'privileged', IPC.DOWNLOAD_LIST);
    return getInstanceForSender(e.sender)?.downloads.list() ?? [];
  });
  ipcMain.handle(IPC.DOWNLOAD_PAUSE, (e, id: string) => {
    assertIpcSender(e, 'privileged', IPC.DOWNLOAD_PAUSE);
    getInstanceForSender(e.sender)?.downloads.pause(id);
  });
  ipcMain.handle(IPC.DOWNLOAD_RESUME, (e, id: string) => {
    assertIpcSender(e, 'privileged', IPC.DOWNLOAD_RESUME);
    getInstanceForSender(e.sender)?.downloads.resume(id);
  });
  ipcMain.handle(IPC.DOWNLOAD_CANCEL, (e, id: string) => {
    assertIpcSender(e, 'privileged', IPC.DOWNLOAD_CANCEL);
    getInstanceForSender(e.sender)?.downloads.cancel(id);
  });
  ipcMain.handle(IPC.DOWNLOAD_RETRY, (e, id: string) => {
    assertIpcSender(e, 'privileged', IPC.DOWNLOAD_RETRY);
    const inst = getInstanceForSender(e.sender);
    if (!inst) return false;
    const wc = inst.tabs.getActiveView()?.webContents ?? e.sender;
    return inst.downloads.retry(id, wc);
  });
  ipcMain.handle(IPC.DOWNLOAD_OPEN_FILE, (e, id: string) => {
    assertIpcSender(e, 'privileged', IPC.DOWNLOAD_OPEN_FILE);
    return getInstanceForSender(e.sender)?.downloads.openFile(id) ?? { ok: false, missing: true };
  });
  ipcMain.handle(IPC.DOWNLOAD_SHOW_IN_FOLDER, (e, id: string) => {
    assertIpcSender(e, 'privileged', IPC.DOWNLOAD_SHOW_IN_FOLDER);
    return getInstanceForSender(e.sender)?.downloads.showInFolder(id) ?? { ok: false, missing: true };
  });
  ipcMain.handle(IPC.DOWNLOAD_OPEN_FOLDER, (e) => {
    assertIpcSender(e, 'privileged', IPC.DOWNLOAD_OPEN_FOLDER);
    getInstanceForSender(e.sender)?.downloads.openDownloadsFolder();
  });
  ipcMain.handle(IPC.DOWNLOAD_PICK_DIR, async (e) => {
    assertIpcSender(e, 'internal', IPC.DOWNLOAD_PICK_DIR);
    const inst = getInstanceForSender(e.sender);
    const picked = await inst?.downloads.pickDownloadDir();
    if (!picked || !inst) return null;
    const next = inst.tabs.updateSettings({ downloadPath: picked });
    for (const other of instances.values()) {
      if (other !== inst) other.tabs.syncSettingsFromShared(next);
    }
    return picked;
  });
  ipcMain.handle(IPC.DOWNLOAD_REMOVE, (e, id: string) => {
    assertIpcSender(e, 'privileged', IPC.DOWNLOAD_REMOVE);
    getInstanceForSender(e.sender)?.downloads.remove(id);
  });
  ipcMain.handle(IPC.DOWNLOAD_CLEAR_COMPLETED, (e) => {
    assertIpcSender(e, 'privileged', IPC.DOWNLOAD_CLEAR_COMPLETED);
    getInstanceForSender(e.sender)?.downloads.clearCompleted();
  });

  // Bookmarks
  ipcMain.handle(IPC.BOOKMARK_LIST, (e) => {
    assertIpcSender(e, 'privileged', IPC.BOOKMARK_LIST);
    return db?.getBookmarks() ?? [];
  });
  ipcMain.handle(
    IPC.BOOKMARK_TOGGLE,
    (e, payload: { title: string; url: string; favicon: string | null; folder?: string }) => {
      assertIpcSender(e, 'privileged', IPC.BOOKMARK_TOGGLE);
      const added = db?.toggleBookmark(payload) ?? false;
      for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
      return added;
    },
  );
  ipcMain.handle(
    IPC.BOOKMARK_CREATE,
    (e, payload: { title: string; url: string; folder?: string }) => {
      assertIpcSender(e, 'privileged', IPC.BOOKMARK_CREATE);
      if (!db) return { ok: false, error: 'db_unavailable', bookmarks: [] };
      const normalized = normalizeUserUrl(payload.url, false);
      if (!normalized) {
        return { ok: false, error: 'invalid_url', bookmarks: db.getBookmarks() };
      }
      const { existed } = db.createBookmark({
        title: payload.title,
        url: normalized,
        folder: payload.folder,
      });
      for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
      return { ok: true, existed, bookmarks: db.getBookmarks() };
    },
  );
  ipcMain.handle(
    IPC.BOOKMARK_UPDATE,
    (e, id: string, patch: { title?: string; url?: string; folder?: string }) => {
      assertIpcSender(e, 'privileged', IPC.BOOKMARK_UPDATE);
      if (!db) return { ok: false, bookmarks: [] };
      let normalizedUrl = patch.url;
      if (patch.url !== undefined) {
        const norm = normalizeUserUrl(patch.url, false);
        if (!norm) return { ok: false, error: 'invalid_url', bookmarks: db.getBookmarks() };
        normalizedUrl = norm;
      }
      db.updateBookmark(id, { ...patch, url: normalizedUrl });
      for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
      return { ok: true, bookmarks: db.getBookmarks() };
    },
  );
  ipcMain.handle(IPC.BOOKMARK_RENAME_FOLDER, (e, oldName: string, newName: string) => {
    assertIpcSender(e, 'internal', IPC.BOOKMARK_RENAME_FOLDER);
    db?.renameBookmarkFolder(oldName, newName);
    for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
    return db?.getBookmarks() ?? [];
  });
  ipcMain.handle(IPC.BOOKMARK_DELETE, (e, id: string) => {
    assertIpcSender(e, 'privileged', IPC.BOOKMARK_DELETE);
    db?.deleteBookmark(id);
    for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
    return db?.getBookmarks() ?? [];
  });
  ipcMain.handle(IPC.BOOKMARK_EXPORT, async (e) => {
    assertIpcSender(e, 'internal', IPC.BOOKMARK_EXPORT);
    if (!db) return null;
    const list = db.getBookmarks();
    const res = await dialog.showSaveDialog({
      title: 'Export Bookmarks',
      defaultPath: join(app.getPath('documents'), `minbrowser-bookmarks-${Date.now()}.html`),
      filters: [
        { name: 'Netscape Bookmarks HTML', extensions: ['html'] },
        { name: 'JSON', extensions: ['json'] },
      ],
    });
    if (res.canceled || !res.filePath) return null;
    try {
      if (res.filePath.toLowerCase().endsWith('.json')) {
        writeFileSync(res.filePath, JSON.stringify(list, null, 2), 'utf-8');
      } else {
        const byFolder = new Map<string, typeof list>();
        for (const bm of list) {
          const arr = byFolder.get(bm.folder) ?? [];
          arr.push(bm);
          byFolder.set(bm.folder, arr);
        }
        const lines = [
          '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
          '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
          '<TITLE>MinBrowser Bookmarks</TITLE>',
          '<H1>MinBrowser Bookmarks</H1>',
          '<DL><p>',
        ];
        for (const [folder, items] of byFolder.entries()) {
          lines.push(`  <DT><H3>${escapeHtmlAttr(folder)}</H3>`);
          lines.push('  <DL><p>');
          for (const it of items) {
            lines.push(
              `    <DT><A HREF="${escapeHtmlAttr(it.url)}" ADD_DATE="${Math.floor(it.createdAt / 1000)}">${escapeHtmlAttr(it.title)}</A>`,
            );
          }
          lines.push('  </DL><p>');
        }
        lines.push('</DL><p>');
        writeFileSync(res.filePath, lines.join('\n'), 'utf-8');
      }
      return res.filePath;
    } catch (err) {
      console.warn('[Bookmarks] Failed to export file:', err);
      return null;
    }
  });
  ipcMain.handle(IPC.BOOKMARK_IMPORT_FILE, async (e) => {
    assertIpcSender(e, 'internal', IPC.BOOKMARK_IMPORT_FILE);
    if (!db) return { imported: 0, bookmarks: [] };
    const res = await dialog.showOpenDialog({
      title: 'Import Bookmarks (HTML / JSON)',
      filters: [{ name: 'Bookmarks', extensions: ['html', 'htm', 'json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) {
      return { imported: 0, bookmarks: db.getBookmarks() };
    }
    try {
      const raw = readFileSync(res.filePaths[0], 'utf-8');
      let parsed: Array<{ title: string; url: string; folder: string }> = [];
      if (res.filePaths[0].toLowerCase().endsWith('.json')) {
        try {
          const arr = JSON.parse(raw) as Array<{ title?: string; url?: string; folder?: string }>;
          if (Array.isArray(arr)) {
            for (const it of arr) {
              const norm = it.url ? normalizeUserUrl(it.url, false) : null;
              if (norm) parsed.push({ title: it.title || norm, url: norm, folder: it.folder || 'Imported' });
            }
          }
        } catch {
          parsed = [];
        }
      } else {
        parsed = parseNetscapeBookmarksHtml(raw);
      }
      const imported = db.bulkImportBookmarks(parsed);
      for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
      return { imported, bookmarks: db.getBookmarks() };
    } catch (err) {
      console.warn('[Bookmarks] Failed to import file:', err);
      return { imported: 0, bookmarks: db.getBookmarks() };
    }
  });

  // Extensions
  ipcMain.handle(IPC.EXTENSION_LIST, (e) => {
    assertIpcSender(e, 'privileged', IPC.EXTENSION_LIST);
    const inst = getInstanceForSender(e.sender);
    return extensions?.list(Boolean(inst?.isIncognito)) ?? [];
  });
  ipcMain.handle(IPC.EXTENSION_INSTALL_UNPACKED, (e) => {
    assertIpcSender(e, 'internal', IPC.EXTENSION_INSTALL_UNPACKED);
    return extensions?.pickAndInstallUnpacked();
  });
  ipcMain.handle(IPC.EXTENSION_INSTALL_CRX, (e) => {
    assertIpcSender(e, 'internal', IPC.EXTENSION_INSTALL_CRX);
    return extensions?.pickAndInstallCrx();
  });
  ipcMain.handle(IPC.EXTENSION_TOGGLE, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.EXTENSION_TOGGLE);
    return extensions?.toggle(id);
  });
  ipcMain.handle(
    IPC.EXTENSION_UPDATE_FLAGS,
    (e, id: string, patch: { allowFileAccess?: boolean; allowInIncognito?: boolean }) => {
      assertIpcSender(e, 'internal', IPC.EXTENSION_UPDATE_FLAGS);
      return extensions?.updateFlags(id, patch);
    },
  );
  ipcMain.handle(IPC.EXTENSION_RELOAD, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.EXTENSION_RELOAD);
    return extensions?.reload(id);
  });
  ipcMain.handle(IPC.EXTENSION_REMOVE, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.EXTENSION_REMOVE);
    extensions?.remove(id);
    const inst = getInstanceForSender(e.sender);
    return extensions?.list(Boolean(inst?.isIncognito)) ?? [];
  });
  ipcMain.handle(IPC.EXTENSION_OPEN_POPUP, (e, id: string, anchor?: ExtensionPopupAnchor) => {
    assertIpcSender(e, 'privileged', IPC.EXTENSION_OPEN_POPUP);
    const inst = getInstanceForSender(e.sender);
    if (!inst || !extensions) return false;
    return extensions.openPopup(id, inst.tabs.getActiveWorkspacePartition(), {
      parentWindow: inst.windowManager.window,
      anchor,
      onOpenUrl: (url) => inst.tabs.createTab(url, { activate: true }),
    });
  });
  ipcMain.handle(IPC.EXTENSION_OPEN_OPTIONS, (e, id: string) => {
    assertIpcSender(e, 'privileged', IPC.EXTENSION_OPEN_OPTIONS);
    const inst = getInstanceForSender(e.sender);
    if (!inst || !extensions) return false;
    return extensions.openOptions(id, inst.tabs.getActiveWorkspacePartition(), (url) => {
      inst.tabs.createTab(url, { activate: true });
    });
  });
  ipcMain.handle(IPC.EXTENSION_OPEN_FOLDER, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.EXTENSION_OPEN_FOLDER);
    return extensions?.openFolder(id) ?? false;
  });

  // Notes (SQLite Multi-Note Store)
  ipcMain.handle(IPC.NOTES_LIST, (e) => {
    assertIpcSender(e, 'internal', IPC.NOTES_LIST);
    return db?.listNotes() ?? [];
  });
  ipcMain.handle(IPC.NOTES_CREATE, (e, title?: string, content?: string) => {
    assertIpcSender(e, 'internal', IPC.NOTES_CREATE);
    const inst = getInstanceForSender(e.sender);
    if (!db || inst?.isIncognito) return null;
    const note = db.createNote(title ?? '', content ?? '');
    broadcastAll();
    return note;
  });
  ipcMain.handle(IPC.NOTES_UPDATE, (e, id: string, patch: { title?: string; content?: string }) => {
    assertIpcSender(e, 'internal', IPC.NOTES_UPDATE);
    const inst = getInstanceForSender(e.sender);
    if (!db || inst?.isIncognito) return null;
    const note = db.updateNote(id, patch);
    broadcastAll();
    return note;
  });
  ipcMain.handle(IPC.NOTES_DELETE, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.NOTES_DELETE);
    const inst = getInstanceForSender(e.sender);
    if (!db || inst?.isIncognito) return [];
    db.deleteNote(id);
    broadcastAll();
    return db.listNotes();
  });
  ipcMain.handle(IPC.NOTES_EXPORT, async (e, title: string, content: string) => {
    assertIpcSender(e, 'internal', IPC.NOTES_EXPORT);
    const safeName = (title || 'min-note').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 60);
    const res = await dialog.showSaveDialog({
      title: 'Export Note',
      defaultPath: join(app.getPath('documents'), `${safeName}.md`),
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: 'Plain Text', extensions: ['txt'] },
      ],
    });
    if (res.canceled || !res.filePath) return null;
    try {
      writeFileSync(res.filePath, content, 'utf-8');
      return res.filePath;
    } catch (err) {
      console.warn('[Notes] Failed to export file:', err);
      return null;
    }
  });
  ipcMain.handle(IPC.NOTES_MIGRATE_LEGACY, (e, legacyText: string) => {
    assertIpcSender(e, 'internal', IPC.NOTES_MIGRATE_LEGACY);
    const inst = getInstanceForSender(e.sender);
    if (!db || inst?.isIncognito || !legacyText.trim()) return db?.listNotes() ?? [];
    if (db.listNotes().length === 0) {
      db.createNote('Scratchpad', legacyText);
      broadcastAll();
    }
    return db.listNotes();
  });

  // Permissions
  ipcMain.handle(
    IPC.PERMISSION_RESPOND,
    (e, id: string, decision: SitePermissionDecision, remember: boolean) => {
      assertIpcSender(e, 'chrome', IPC.PERMISSION_RESPOND);
      getInstanceForSender(e.sender)?.permissions.respond(id, decision, remember);
    },
  );
  ipcMain.handle(IPC.PERMISSION_LIST, (e) => {
    assertIpcSender(e, 'internal', IPC.PERMISSION_LIST);
    return db?.listSitePermissions() ?? [];
  });
  ipcMain.handle(IPC.PERMISSION_REVOKE, (e, domain: string, permission: string) => {
    assertIpcSender(e, 'internal', IPC.PERMISSION_REVOKE);
    const next = getInstanceForSender(e.sender)?.permissions.revokeRule(domain, permission);
    broadcastAll();
    return next ?? [];
  });

  // Browser Data Importer (Chrome / Edge / Brave multi-profile)
  ipcMain.handle(IPC.IMPORTER_DETECT, (e) => {
    assertIpcSender(e, 'internal', IPC.IMPORTER_DETECT);
    return detectChromiumProfiles();
  });
  ipcMain.handle(IPC.IMPORTER_RUN, (e, browserOrProfileId: string) => {
    assertIpcSender(e, 'internal', IPC.IMPORTER_RUN);
    if (!db) return { browser: 'chrome' as const, bookmarksImported: 0, historyImported: 0 };
    const result = runChromiumImport(db, browserOrProfileId);
    for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
    return result;
  });

  // Settings & Local Data
  ipcMain.handle(IPC.SETTINGS_UPDATE, (e, patch: Partial<BrowserSettings>) => {
    assertIpcSender(e, 'privileged', IPC.SETTINGS_UPDATE);
    const inst = getInstanceForSender(e.sender);
    if (!inst) return null;
    const prev = inst.tabs.getSettings();
    const next = inst.tabs.updateSettings(patch);
    for (const other of instances.values()) {
      if (other !== inst) other.tabs.syncSettingsFromShared(next);
      other.windowManager.applyThemeMaterial(next);
    }
    if (
      prev.shieldBlockCookies !== next.shieldBlockCookies ||
      prev.shieldYoutubeScriptlets !== next.shieldYoutubeScriptlets
    ) {
      shield?.onFilterSettingsChanged();
    }
    return next;
  });

  ipcMain.handle(IPC.SETTINGS_RESET, (e) => {
    assertIpcSender(e, 'internal', IPC.SETTINGS_RESET);
    if (!db) return null;
    const fresh = db.resetSettings();
    for (const inst of instances.values()) {
      inst.tabs.syncSettingsFromShared(fresh);
      inst.windowManager.applyThemeMaterial(fresh);
    }
    return fresh;
  });

  ipcMain.handle(IPC.SPEED_DIAL_LIST, (e) => {
    assertIpcSender(e, 'internal', IPC.SPEED_DIAL_LIST);
    return db?.getSpeedDial() ?? [];
  });
  ipcMain.handle(IPC.SPEED_DIAL_ADD, (e, payload: { title: string; url: string }) => {
    assertIpcSender(e, 'internal', IPC.SPEED_DIAL_ADD);
    if (!db) return { ok: false, items: [] };
    const normalizedUrl = normalizeUserUrl(payload.url, false);
    if (!normalizedUrl) return { ok: false, error: 'invalid_url', items: db.getSpeedDial() };
    const item: SpeedDialItem = {
      id: `sd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: payload.title.trim() || extractHostname(normalizedUrl),
      url: normalizedUrl,
      domain: extractHostname(normalizedUrl),
      sortOrder: db.getSpeedDial().length,
    };
    db.addSpeedDial(item);
    broadcastAll();
    return { ok: true, items: db.getSpeedDial() };
  });
  ipcMain.handle(IPC.SPEED_DIAL_REMOVE, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.SPEED_DIAL_REMOVE);
    db?.removeSpeedDial(id);
    broadcastAll();
    return db?.getSpeedDial() ?? [];
  });
  ipcMain.handle(IPC.SPEED_DIAL_UPDATE, (e, payload: { id: string; title: string; url: string }) => {
    assertIpcSender(e, 'internal', IPC.SPEED_DIAL_UPDATE);
    if (!db) return { ok: false, items: [] };
    const normalizedUrl = normalizeUserUrl(payload.url, false);
    if (!normalizedUrl) return { ok: false, error: 'invalid_url', items: db.getSpeedDial() };
    db.updateSpeedDial(
      payload.id,
      payload.title.trim() || extractHostname(normalizedUrl),
      normalizedUrl,
      extractHostname(normalizedUrl),
    );
    broadcastAll();
    return { ok: true, items: db.getSpeedDial() };
  });
  ipcMain.handle(IPC.SPEED_DIAL_REORDER, (e, orderedIds: string[]) => {
    assertIpcSender(e, 'internal', IPC.SPEED_DIAL_REORDER);
    if (!db) return [];
    const items = db.reorderSpeedDial(orderedIds);
    broadcastAll();
    return items;
  });

  ipcMain.handle(IPC.HISTORY_QUERY, (e, query: string, limit?: number, offset?: number) => {
    assertIpcSender(e, 'internal', IPC.HISTORY_QUERY);
    return db?.queryHistory(query ?? '', limit ?? 100, offset ?? 0) ?? [];
  });
  ipcMain.handle(IPC.HISTORY_DELETE, (e, id: number) => {
    assertIpcSender(e, 'internal', IPC.HISTORY_DELETE);
    db?.deleteHistoryEntry(id);
    return true;
  });
  ipcMain.handle(IPC.HISTORY_CLEAR_RANGE, (e, sinceMs: number) => {
    assertIpcSender(e, 'internal', IPC.HISTORY_CLEAR_RANGE);
    db?.clearHistorySince(sinceMs);
    return [];
  });
  ipcMain.handle(IPC.HISTORY_CLEAR, (e) => {
    assertIpcSender(e, 'internal', IPC.HISTORY_CLEAR);
    db?.clearHistory();
    return [];
  });

  // Content preload handlers are registered early via registerWebContentIpcHandlers()

  // Brave Custom Filter Lists & Manual Rules
  ipcMain.handle(IPC.SHIELD_CUSTOM_LISTS_GET, (e) => {
    assertIpcSender(e, 'internal', IPC.SHIELD_CUSTOM_LISTS_GET);
    return db?.listCustomFilterLists() ?? [];
  });
  ipcMain.handle(IPC.SHIELD_CUSTOM_LISTS_ADD, (e, payload: { name: string; url: string }) => {
    assertIpcSender(e, 'internal', IPC.SHIELD_CUSTOM_LISTS_ADD);
    if (!db) return [];
    const normalized = normalizeUserUrl(payload.url, false);
    if (!normalized) return db.listCustomFilterLists();
    db.addCustomFilterList(payload.name, normalized);
    void shield?.updateFilterLists();
    return db.listCustomFilterLists();
  });
  ipcMain.handle(IPC.SHIELD_CUSTOM_LISTS_TOGGLE, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.SHIELD_CUSTOM_LISTS_TOGGLE);
    if (!db) return [];
    const next = db.toggleCustomFilterList(id);
    void shield?.updateFilterLists();
    return next;
  });
  ipcMain.handle(IPC.SHIELD_CUSTOM_LISTS_REMOVE, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.SHIELD_CUSTOM_LISTS_REMOVE);
    if (!db) return [];
    const next = db.removeCustomFilterList(id);
    void shield?.updateFilterLists();
    return next;
  });
  ipcMain.handle(IPC.SHIELD_CUSTOM_RULES_GET, (e) => {
    assertIpcSender(e, 'internal', IPC.SHIELD_CUSTOM_RULES_GET);
    return db?.listCustomNetworkRules() ?? [];
  });
  ipcMain.handle(IPC.SHIELD_CUSTOM_RULES_ADD, (e, rule: string) => {
    assertIpcSender(e, 'internal', IPC.SHIELD_CUSTOM_RULES_ADD);
    if (!db) return [];
    db.addCustomNetworkRule(rule);
    void shield?.recompileFromCacheAndCustomRules();
    return db.listCustomNetworkRules();
  });
  ipcMain.handle(IPC.SHIELD_CUSTOM_RULES_REMOVE, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.SHIELD_CUSTOM_RULES_REMOVE);
    if (!db) return [];
    const next = db.removeCustomNetworkRule(id);
    void shield?.recompileFromCacheAndCustomRules();
    return next;
  });

  // Chrome Site Info Popover
  ipcMain.handle(IPC.SITE_INFO_GET, async (e) => {
    assertIpcSender(e, 'chrome', IPC.SITE_INFO_GET);
    return (await getInstanceForSender(e.sender)?.tabs.getActiveSiteInfo()) ?? null;
  });
  ipcMain.handle(IPC.SITE_INFO_CLEAR_COOKIES, async (e) => {
    assertIpcSender(e, 'chrome', IPC.SITE_INFO_CLEAR_COOKIES);
    return (await getInstanceForSender(e.sender)?.tabs.clearActiveSiteData()) ?? false;
  });
  ipcMain.handle(
    IPC.SITE_INFO_SET_PERMISSION,
    (e, domain: string, permission: string, decision: SitePermissionDecision | 'ask') => {
      assertIpcSender(e, 'chrome', IPC.SITE_INFO_SET_PERMISSION);
      getInstanceForSender(e.sender)?.permissions.setRule(domain, permission, decision);
      broadcastAll();
      return true;
    },
  );
  ipcMain.handle(IPC.SITE_INFO_TOGGLE_FORGETFUL, (e, domain?: string) => {
    assertIpcSender(e, 'privileged', IPC.SITE_INFO_TOGGLE_FORGETFUL);
    if (domain && db) {
      const next = !db.getSiteForgetful(domain);
      db.setSiteForgetful(domain, next);
      broadcastAll();
      return next;
    }
    return getInstanceForSender(e.sender)?.tabs.toggleActiveSiteForgetful() ?? false;
  });
  ipcMain.handle(IPC.SITE_INFO_TOGGLE_SCRIPTS, (e, domain?: string) => {
    assertIpcSender(e, 'privileged', IPC.SITE_INFO_TOGGLE_SCRIPTS);
    if (domain && shield) {
      const next = !shield.isScriptsBlockedForDomain(domain);
      shield.setSiteBlockScripts(domain, next);
      broadcastAll();
      return next;
    }
    return getInstanceForSender(e.sender)?.tabs.toggleActiveSiteScripts() ?? false;
  });

  // Page Translation & Read Aloud (web-policy batch/state listeners live in registerWebContentIpcHandlers)
  ipcMain.handle(IPC.TRANSLATE_TOGGLE_PAGE, (e) => {
    assertIpcSender(e, 'chrome', IPC.TRANSLATE_TOGGLE_PAGE);
    getInstanceForSender(e.sender)?.tabs.togglePageTranslate();
  });
  ipcMain.handle(IPC.READ_ALOUD_TOGGLE, (e) => {
    assertIpcSender(e, 'chrome', IPC.READ_ALOUD_TOGGLE);
    getInstanceForSender(e.sender)?.tabs.toggleReadAloud();
  });

  // Collections (Edge)
  ipcMain.handle(IPC.COLLECTION_LIST, (e) => {
    assertIpcSender(e, 'chrome', IPC.COLLECTION_LIST);
    return db?.listCollections() ?? [];
  });
  ipcMain.handle(IPC.COLLECTION_CREATE, (e, name: string, color?: string) => {
    assertIpcSender(e, 'chrome', IPC.COLLECTION_CREATE);
    if (!db) return [];
    db.createCollection(name, color);
    broadcastAll();
    return db.listCollections();
  });
  ipcMain.handle(IPC.COLLECTION_DELETE, (e, id: string) => {
    assertIpcSender(e, 'chrome', IPC.COLLECTION_DELETE);
    if (!db) return [];
    db.deleteCollection(id);
    broadcastAll();
    return db.listCollections();
  });
  ipcMain.handle(IPC.COLLECTION_ITEMS_LIST, (e, collectionId: string) => {
    assertIpcSender(e, 'chrome', IPC.COLLECTION_ITEMS_LIST);
    return db?.listCollectionItems(collectionId) ?? [];
  });
  ipcMain.handle(
    IPC.COLLECTION_ITEM_ADD,
    (
      e,
      payload: {
        collectionId: string;
        kind: CollectionItemRecord['kind'];
        title: string;
        url?: string | null;
        textContent?: string;
        note?: string;
      },
    ) => {
      assertIpcSender(e, 'chrome', IPC.COLLECTION_ITEM_ADD);
      if (!db) return [];
      db.addCollectionItem(payload);
      broadcastAll();
      return db.listCollectionItems(payload.collectionId);
    },
  );
  ipcMain.handle(IPC.COLLECTION_ITEM_DELETE, (e, collectionId: string, itemId: string) => {
    assertIpcSender(e, 'chrome', IPC.COLLECTION_ITEM_DELETE);
    if (!db) return [];
    db.deleteCollectionItem(itemId);
    broadcastAll();
    return db.listCollectionItems(collectionId);
  });
  ipcMain.handle(IPC.COLLECTION_OPEN_ALL, (e, collectionId: string) => {
    assertIpcSender(e, 'chrome', IPC.COLLECTION_OPEN_ALL);
    getInstanceForSender(e.sender)?.tabs.openCollectionAsTabGroup(collectionId);
  });
  ipcMain.handle(IPC.COLLECTION_EXPORT, async (e, collectionId: string) => {
    assertIpcSender(e, 'chrome', IPC.COLLECTION_EXPORT);
    if (!db) return null;
    const col = db.listCollections().find((c) => c.id === collectionId);
    if (!col) return null;
    const items = db.listCollectionItems(collectionId);
    const lines = [`# ${col.name}`, ''];
    for (const it of items) {
      if (it.kind === 'page' && it.url) {
        lines.push(`- [${it.title}](${it.url})`);
      } else if (it.kind === 'text') {
        lines.push(`> ${it.textContent}\n  — *${it.title}*${it.url ? ` (${it.url})` : ''}`);
      } else {
        lines.push(`- **${it.title}**: ${it.note || it.textContent}`);
      }
    }
    const safeName = col.name.replace(/[<>:"/\\|?*]+/g, '_').slice(0, 50) || 'collection';
    const res = await dialog.showSaveDialog({
      title: 'Export Collection',
      defaultPath: join(app.getPath('documents'), `${safeName}.md`),
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (res.canceled || !res.filePath) return null;
    try {
      writeFileSync(res.filePath, lines.join('\n'), 'utf-8');
      return res.filePath;
    } catch (err) {
      console.warn('[Collections] Failed to export file:', err);
      return null;
    }
  });

  // Reading List (Chrome / Edge)
  ipcMain.handle(IPC.READING_LIST_GET, (e) => {
    assertIpcSender(e, 'chrome', IPC.READING_LIST_GET);
    return db?.listReadingList() ?? [];
  });
  ipcMain.handle(IPC.READING_LIST_ADD, (e, payload: { url: string; title: string; favicon?: string | null }) => {
    assertIpcSender(e, 'chrome', IPC.READING_LIST_ADD);
    if (!db || !payload.url.startsWith('http')) return db?.listReadingList() ?? [];
    db.addReadingListItem({
      url: payload.url,
      title: payload.title,
      domain: extractHostname(payload.url),
      favicon: payload.favicon ?? null,
    });
    broadcastAll();
    return db.listReadingList();
  });
  ipcMain.handle(IPC.READING_LIST_TOGGLE_READ, (e, id: string, isRead: boolean) => {
    assertIpcSender(e, 'chrome', IPC.READING_LIST_TOGGLE_READ);
    if (!db) return [];
    const list = db.setReadingListRead(id, isRead);
    broadcastAll();
    return list;
  });
  ipcMain.handle(IPC.READING_LIST_REMOVE, (e, id: string) => {
    assertIpcSender(e, 'chrome', IPC.READING_LIST_REMOVE);
    if (!db) return [];
    const list = db.removeReadingListItem(id);
    broadcastAll();
    return list;
  });

  // Custom Site Search Engines
  ipcMain.handle(IPC.SITE_SEARCH_LIST, (e) => {
    assertIpcSender(e, 'internal', IPC.SITE_SEARCH_LIST);
    return db?.listSiteSearchEngines() ?? [];
  });
  ipcMain.handle(IPC.SITE_SEARCH_ADD, (e, payload: { name: string; keyword: string; urlTemplate: string }) => {
    assertIpcSender(e, 'internal', IPC.SITE_SEARCH_ADD);
    if (!db) return [];
    db.addSiteSearchEngine(payload);
    return db.listSiteSearchEngines();
  });
  ipcMain.handle(IPC.SITE_SEARCH_REMOVE, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.SITE_SEARCH_REMOVE);
    return db?.removeSiteSearchEngine(id) ?? [];
  });

  // Chrome Task Manager & Local Safety Check
  ipcMain.handle(IPC.TASK_MANAGER_LIST, (e) => {
    assertIpcSender(e, 'chrome', IPC.TASK_MANAGER_LIST);
    return getInstanceForSender(e.sender)?.tabs.getTaskManagerRows() ?? [];
  });
  ipcMain.handle(IPC.TASK_MANAGER_KILL, (e, pid: number, tabId: string | null) => {
    assertIpcSender(e, 'chrome', IPC.TASK_MANAGER_KILL);
    return getInstanceForSender(e.sender)?.tabs.killTaskProcess(pid, tabId) ?? false;
  });
  ipcMain.handle(IPC.SAFETY_CHECK_RUN, (e) => {
    assertIpcSender(e, 'internal', IPC.SAFETY_CHECK_RUN);
    if (!db || !vault || !extensions) return null;
    const settings = db.getSettings();
    const vaultRows = db.listVaultRows();
    const decryptedVault: Array<{ id: string; origin: string; username: string; password: string }> = [];
    for (const row of vaultRows) {
      const revealed = vault.revealPassword(row.id, undefined, false);
      if (revealed) {
        decryptedVault.push({
          id: row.id,
          origin: row.origin,
          username: row.username,
          password: revealed.password,
        });
      }
    }
    return runLocalSafetyCheck({
      vaultEntries: decryptedVault,
      extensions: extensions.list(false),
      settings,
      locale: settings.locale,
    });
  });

  // Standalone PWA App Mode
  ipcMain.handle(IPC.PWA_INSTALL_CURRENT, (e, createShortcut = true) => {
    assertIpcSender(e, 'chrome', IPC.PWA_INSTALL_CURRENT);
    const inst = getInstanceForSender(e.sender);
    const snap = inst?.tabs.getSnapshot(false, false);
    const active = snap?.tabs.find((t) => t.id === snap.activeTabId);
    if (!inst || !db || !active || !active.url.startsWith('http')) return null;
    const appRec = db.saveInstalledApp({
      name: active.title || extractHostname(active.url),
      url: active.url,
      domain: extractHostname(active.url),
      favicon: active.favicon,
    });
    if (createShortcut) {
      createWindowsPwaShortcut(appRec.name, appRec.url);
    }
    openStandalonePwaWindow({
      url: appRec.url,
      title: appRec.name,
      shield,
      permissions: inst.permissions,
      preloadDir,
    });
    return appRec;
  });
  ipcMain.handle(IPC.PWA_LIST, (e) => {
    assertIpcSender(e, 'internal', IPC.PWA_LIST);
    return db?.listInstalledApps() ?? [];
  });
  ipcMain.handle(IPC.PWA_LAUNCH, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.PWA_LAUNCH);
    const appRec = db?.listInstalledApps().find((a) => a.id === id);
    const inst = getInstanceForSender(e.sender);
    if (!appRec) return false;
    openStandalonePwaWindow({
      url: appRec.url,
      title: appRec.name,
      shield,
      permissions: inst?.permissions ?? null,
      preloadDir,
    });
    return true;
  });
  ipcMain.handle(IPC.PWA_REMOVE, (e, id: string) => {
    assertIpcSender(e, 'internal', IPC.PWA_REMOVE);
    return db?.removeInstalledApp(id) ?? [];
  });

  // Clipboard text write from Chrome overlays (Smart Omnibox answers, QR URL, etc.)
  ipcMain.handle(IPC.CLIPBOARD_WRITE_TEXT, (e, text: string) => {
    assertIpcSender(e, 'privileged', IPC.CLIPBOARD_WRITE_TEXT);
    clipboard.writeText(String(text ?? ''));
    return true;
  });

  // Multi-Profile & Guest Mode (Separate OS Processes via --user-data-dir)
  ipcMain.handle(IPC.PROFILE_LIST, (e) => {
    assertIpcSender(e, 'chrome', IPC.PROFILE_LIST);
    return profileManager?.listProfiles() ?? [];
  });
  ipcMain.handle(
    IPC.PROFILE_CREATE,
    (e, payload: { name: string; avatarColor?: string; avatarIcon?: ProfileRecord['avatarIcon']; launch?: boolean }) => {
      assertIpcSender(e, 'chrome', IPC.PROFILE_CREATE);
      if (!profileManager) return null;
      const created = profileManager.createProfile(payload);
      if (payload.launch !== false) {
        profileManager.launchProfileProcess(created.id, process.execPath, app.getAppPath(), app.isPackaged);
      }
      return created;
    },
  );
  ipcMain.handle(
    IPC.PROFILE_UPDATE,
    (e, id: string, patch: { name?: string; avatarColor?: string; avatarIcon?: ProfileRecord['avatarIcon'] }) => {
      assertIpcSender(e, 'chrome', IPC.PROFILE_UPDATE);
      const updated = profileManager?.updateProfile(id, patch) ?? null;
      if (updated) {
        for (const inst of instances.values()) {
          if (inst.tabs.profileId === updated.id) {
            inst.tabs.updateProfileIdentity(updated.name, updated.avatarColor);
          }
        }
        broadcastAll();
      }
      return updated;
    },
  );
  ipcMain.handle(IPC.PROFILE_DELETE, (e, id: string) => {
    assertIpcSender(e, 'chrome', IPC.PROFILE_DELETE);
    return profileManager?.deleteProfile(id) ?? false;
  });
  ipcMain.handle(IPC.PROFILE_LAUNCH, (e, id: string) => {
    assertIpcSender(e, 'chrome', IPC.PROFILE_LAUNCH);
    return profileManager?.launchProfileProcess(id, process.execPath, app.getAppPath(), app.isPackaged) ?? false;
  });
  ipcMain.handle(IPC.PROFILE_LAUNCH_GUEST, (e) => {
    assertIpcSender(e, 'chrome', IPC.PROFILE_LAUNCH_GUEST);
    return profileManager?.launchGuestProcess(process.execPath, app.getAppPath(), app.isPackaged) ?? false;
  });

  // Web-Authenticated AI Assistant Sidebar (Gemini / ChatGPT / Claude)
  ipcMain.handle(IPC.AI_SIDEBAR_TOGGLE, (e, forceOpen?: boolean) => {
    assertIpcSender(e, 'chrome', IPC.AI_SIDEBAR_TOGGLE);
    getInstanceForSender(e.sender)?.tabs.toggleAiSidebar(forceOpen);
    return true;
  });
  ipcMain.handle(IPC.AI_SIDEBAR_SET_PROVIDER, (e, provider: AiProviderId) => {
    assertIpcSender(e, 'chrome', IPC.AI_SIDEBAR_SET_PROVIDER);
    getInstanceForSender(e.sender)?.tabs.setAiProvider(provider);
    return true;
  });
  ipcMain.handle(IPC.AI_SIDEBAR_ACTION, async (e, action: AiQuickAction) => {
    assertIpcSender(e, 'chrome', IPC.AI_SIDEBAR_ACTION);
    return (await getInstanceForSender(e.sender)?.tabs.runAiPageAction(action)) ?? {
      injected: false,
      copiedToClipboard: false,
    };
  });
  ipcMain.handle(IPC.AI_SIDEBAR_RELOAD, (e) => {
    assertIpcSender(e, 'chrome', IPC.AI_SIDEBAR_RELOAD);
    getInstanceForSender(e.sender)?.tabs.reloadAiSidebar();
  });
  ipcMain.handle(IPC.AI_SIDEBAR_PROMOTE, (e) => {
    assertIpcSender(e, 'chrome', IPC.AI_SIDEBAR_PROMOTE);
    getInstanceForSender(e.sender)?.tabs.promoteAiSidebarToTab();
  });

  // Ed25519 OTA Auto-Updater
  ipcMain.handle(IPC.UPDATE_GET_STATE, (e) => {
    assertIpcSender(e, 'internal', IPC.UPDATE_GET_STATE);
    return updater?.getState() ?? null;
  });
  ipcMain.handle(IPC.UPDATE_CHECK, async (e) => {
    assertIpcSender(e, 'internal', IPC.UPDATE_CHECK);
    return (await updater?.checkForUpdates()) ?? null;
  });
  ipcMain.handle(IPC.UPDATE_DOWNLOAD, async (e) => {
    assertIpcSender(e, 'internal', IPC.UPDATE_DOWNLOAD);
    return (await updater?.downloadUpdate()) ?? null;
  });
  ipcMain.handle(IPC.UPDATE_INSTALL_NOW, (e) => {
    assertIpcSender(e, 'internal', IPC.UPDATE_INSTALL_NOW);
    return updater?.installDownloadedUpdate() ?? false;
  });
}

if (gotSingleInstanceLock) {
  app.on('second-instance', (_event, argv) => {
    const target = getFocusedInstance();
    const url = extractUrlFromArgv(argv);
    if (target) {
      if (target.windowManager.window.isMinimized()) {
        target.windowManager.window.restore();
      }
      target.windowManager.window.focus();
      if (url) {
        target.tabs.createTab(url, { activate: true });
      }
    } else if (db) {
      createBrowserWindow({ isIncognito: false, initialUrl: url ?? undefined });
    }
  });

  app.whenReady().then(async () => {
    const dataDir = app.getPath('userData');
    preloadDir = join(__dirname, '../preload');
    rendererOutDir = join(__dirname, '../renderer');
    setTrustedRendererOutDir(rendererOutDir);

    profileManager = new ProfileManager(rootUserDataDir, startupFlags.profileId, startupFlags.isGuest);

    registerMinProtocolHandler(rendererOutDir);

    widevine = new WidevineManager();
    await widevine.initialize();

    db = new MinDatabase(dataDir);
    console.log(`[MinBrowser] Storage ready (${db.backend}) · Widevine: ${widevine.getStatus().statusText}`);

    shield = new ShieldManager(
      dataDir,
      db,
      () => getFocusedInstance()?.tabs.getSettings() ?? db!.getSettings(),
      broadcastAll,
    );
    vault = new PasswordVault(db, broadcastAll);

    // Register web-content IPC handlers BEFORE standalone PWA branch so `--app=` has full Shield/Vault/Translate support
    registerWebContentIpcHandlers();

    // Standalone PWA App Window launch (`--app-b64=...` or `--app=https://...`)
    if (startupFlags.appUrl) {
      const settings = db.getSettings();
      const pwaPermissions = new PermissionManager(
        db,
        false,
        () => {},
        () => db!.getSettings().locale,
        undefined,
        { fallbackDialogMode: true },
      );
      openStandalonePwaWindow({
        url: startupFlags.appUrl,
        backgroundColor: resolveThemeCanvasHex(settings, false),
        shield,
        permissions: pwaPermissions,
        preloadDir,
      });
      return;
    }

    normalDownloads = new DownloadManager(
      db,
      false,
      broadcastNormalWindows,
      () => getFocusedInstance()?.tabs.getSettings() ?? db!.getSettings(),
    );
    normalPermissions = new PermissionManager(
      db,
      false,
      (wcId) => {
        if (typeof wcId === 'number') {
          const owner = getInstanceByWebContentsId(wcId);
          if (owner) {
            owner.windowManager.layout();
            owner.windowManager.broadcastSnapshot();
            return;
          }
        }
        broadcastAll();
      },
      () => (getFocusedInstance()?.tabs.getSettings() ?? db!.getSettings()).locale,
      (wcId) => getInstanceByWebContentsId(wcId)?.tabs.setTabMediaCapture(wcId, true),
    );
    sharedForgetful = new ForgetfulBrowsingManager({
      isForgetfulDomain: (domain) => shield?.isForgetfulForDomain(domain) ?? false,
      clearOriginStorage: async (ses, origin) => {
        await ses.clearStorageData({
          origin,
          storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'],
        });
      },
    });

    extensions = new ExtensionManager(dataDir, db, broadcastAll);
    syncEngine = new E2EESyncEngine(db, vault, (updatedSettings) => {
      if (updatedSettings) {
        for (const inst of instances.values()) {
          inst.tabs.syncSettingsFromShared(updatedSettings);
          inst.windowManager.applyThemeMaterial(updatedSettings);
        }
      }
      broadcastAll();
    });
    contextMenu = new ContextMenuManager(preloadDir, rendererOutDir);
    updater = new UpdateManager({
      dataDir,
      isPortable: Boolean(portableDir),
      onStateChanged: broadcastUpdateState,
    });
    updater.scheduleBackgroundCheck(30_000);

    nativeTheme.on('updated', () => {
      for (const inst of instances.values()) {
        inst.windowManager.applyThemeMaterial(inst.tabs.getSettings());
        inst.windowManager.broadcastSnapshot();
      }
    });

    registerIpcHandlers();
    registerKeyboardShortcuts();
    const initialUrl = startupFlags.initialUrl ?? extractUrlFromArgv(process.argv);
    createBrowserWindow({ isIncognito: false, initialUrl: initialUrl ?? undefined });
  });

  app.on('before-quit', () => {
    updater?.dispose();
    extensions?.closePopup();
    syncEngine?.dispose();
    contextMenu?.dispose();
    vault?.dispose();

    const activeInstances = [...instances.values()];
    instances.clear();
    for (const inst of activeInstances) {
      inst.windowManager.dispose();
      inst.tabs.dispose();
      if (inst.isIncognito) {
        inst.downloads.dispose();
        inst.permissions.dispose();
      }
    }

    normalDownloads?.dispose();
    normalPermissions?.dispose();
    sharedForgetful?.dispose();
    shield?.dispose();
  });

  app.on('will-quit', () => {
    // Close SQLite strictly AFTER all BaseWindow `closed` events have settled (fixes Ctrl+Q crash)
    db?.close();

    // Wipe temporary Guest Mode profile directory completely on exit
    if (startupFlags.isGuest && startupFlags.userDataDir) {
      try {
        rmSync(startupFlags.userDataDir, { recursive: true, force: true });
      } catch {
        // Ignore locked files on OS teardown
      }
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
