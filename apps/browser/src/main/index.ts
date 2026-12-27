import { join } from 'node:path';
import { app, BaseWindow, clipboard, ipcMain, Menu, screen, type WebContents } from 'electron';
import {
  extractHostname,
  IPC,
  type BrowserSettings,
  type ChromeContextMenuRequest,
  type SitePermissionDecision,
  type SpeedDialItem,
} from '@minbrowser/shared';
import { DownloadManager } from './downloads/DownloadManager';
import { WidevineManager } from './drm/WidevineManager';
import { ExtensionManager } from './extensions/ExtensionManager';
import { detectChromiumProfiles, runChromiumImport } from './features/ChromeImporter';
import { ScreenshotTool } from './features/ScreenshotTool';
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
import { registerMinProtocolHandler, registerMinSchemePrivileges } from './protocol/MinProtocol';
import { ShieldManager } from './shield/ShieldManager';
import { MinDatabase } from './storage/Database';
import { E2EESyncEngine } from './sync/E2EESyncEngine';
import { TabManager } from './tabs/TabManager';
import { PasswordVault } from './vault/PasswordVault';
import { WindowManager } from './window/WindowManager';

registerMinSchemePrivileges();

app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('disable-background-timer-throttling', 'false');
app.commandLine.appendSwitch('disable-features', 'MetricsReporting,OptimizationHints');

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
    if (inst.tabs.ownsWebContents(sender.id)) return inst;
  }
  return getFocusedInstance();
}

function createBrowserWindow(options: { isIncognito?: boolean; initialUrl?: string } = {}): BrowserInstance {
  const isIncognito = Boolean(options.isIncognito);
  const id = `win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  let instanceRef: BrowserInstance | null = null;
  const notifyChanged = () => instanceRef?.windowManager.broadcastSnapshot();
  const notifyLayout = () => instanceRef?.windowManager.layout();

  const downloads = new DownloadManager(db!, isIncognito, notifyChanged);
  const permissions = new PermissionManager(db!, isIncognito, () => {
    notifyLayout();
    notifyChanged();
  });

  const tabs = new TabManager({
    db: db!,
    shield: shield!,
    downloads,
    permissions,
    extensions: extensions!,
    widevine: widevine!,
    vault: vault!,
    contextMenu: contextMenu!,
    onOpenIncognitoUrl: (url) => createBrowserWindow({ isIncognito: true, initialUrl: url }),
    onCaptureScreenshot: (mode) => {
      void (async () => {
        if (!instanceRef) return;
        const view = instanceRef.tabs.getActiveView();
        if (!view) return;
        const snap = instanceRef.tabs.getSnapshot(false, false);
        const active = snap.tabs.find((t) => t.id === snap.activeTabId);
        await screenshotTool.capture(
          view.webContents,
          mode,
          active?.title ?? 'MinBrowser Screenshot',
          active?.url ?? '',
        );
        instanceRef.tabs.createTab('min://screenshot', { activate: true });
      })();
    },
    isIncognito,
    preloadDir,
    rendererOutDir,
    onChanged: notifyChanged,
    onLayoutNeeded: notifyLayout,
  });

  if (options.initialUrl) {
    tabs.navigateActive(options.initialUrl);
  }

  const windowManager = new WindowManager(tabs, permissions, vault!, preloadDir, rendererOutDir);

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
    tabs.dispose();
    permissions.dispose();
    instances.delete(id);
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
            const inst = getFocusedInstance();
            inst?.windowManager.setOverlayActive(true);
            sendToFocusedChrome(IPC.SHORTCUT_FOCUS_OMNIBOX);
          },
        },
        {
          label: 'Command Palette',
          accelerator: 'CmdOrCtrl+K',
          click: () => sendToFocusedChrome(IPC.SHORTCUT_TOGGLE_COMMAND_PALETTE),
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
          label: 'Reload F5',
          accelerator: 'F5',
          click: () => getFocusedInstance()?.tabs.reload(),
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
            const view = inst?.tabs.getActiveView();
            const activeTab = inst?.tabs.getSnapshot(false, false).tabs.find((t) => t.id === inst.tabs.getSnapshot(false, false).activeTabId);
            if (!inst || !view) return;
            await screenshotTool.capture(view.webContents, 'visible', activeTab?.title ?? 'Screenshot', activeTab?.url ?? '');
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

function registerIpcHandlers(): void {
  ipcMain.handle(IPC.GET_SNAPSHOT, (e) => {
    const inst = getInstanceForSender(e.sender);
    if (!inst) return null;
    return inst.tabs.getSnapshot(
      inst.windowManager.window.isMaximized(),
      inst.windowManager.window.isFullScreen(),
    );
  });

  // Window controls
  ipcMain.handle(IPC.WIN_MINIMIZE, (e) => getInstanceForSender(e.sender)?.windowManager.window.minimize());
  ipcMain.handle(IPC.WIN_MAXIMIZE_TOGGLE, (e) => {
    const win = getInstanceForSender(e.sender)?.windowManager.window;
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.handle(IPC.WIN_CLOSE, (e) => getInstanceForSender(e.sender)?.windowManager.window.close());
  ipcMain.handle(IPC.WIN_DEVTOOLS_ACTIVE, (e) => getInstanceForSender(e.sender)?.tabs.openDevToolsForActive());
  ipcMain.handle(IPC.WIN_NEW_INCOGNITO, () => {
    createBrowserWindow({ isIncognito: true });
    return true;
  });

  // Tabs & Navigation
  ipcMain.handle(IPC.TAB_CREATE, (e, url?: string) => {
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    return inst?.tabs.createTab(url ?? 'min://newtab', { activate: true });
  });
  ipcMain.handle(IPC.TAB_ACTIVATE, (e, tabId: string) => {
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    inst?.tabs.activateTab(tabId);
  });
  ipcMain.handle(IPC.TAB_CLOSE, (e, tabId: string) => getInstanceForSender(e.sender)?.tabs.closeTab(tabId));
  ipcMain.handle(IPC.TAB_PIN_TOGGLE, (e, tabId: string) => getInstanceForSender(e.sender)?.tabs.togglePin(tabId));
  ipcMain.handle(IPC.TAB_MUTE_TOGGLE, (e, tabId: string) => getInstanceForSender(e.sender)?.tabs.toggleMute(tabId));
  ipcMain.handle(IPC.TAB_HIBERNATE, (e, tabId: string) => getInstanceForSender(e.sender)?.tabs.hibernateTab(tabId));
  ipcMain.handle(IPC.TAB_HIBERNATE_ALL_INACTIVE, (e) => getInstanceForSender(e.sender)?.tabs.hibernateAllInactive() ?? 0);
  ipcMain.handle(IPC.TAB_NAVIGATE, (e, input: string, tabId?: string) => {
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    if (tabId) inst?.tabs.navigateTab(tabId, input);
    else inst?.tabs.navigateActive(input);
  });
  ipcMain.handle(IPC.TAB_BACK, (e) => getInstanceForSender(e.sender)?.tabs.goBack());
  ipcMain.handle(IPC.TAB_FORWARD, (e) => getInstanceForSender(e.sender)?.tabs.goForward());
  ipcMain.handle(IPC.TAB_RELOAD, (e) => getInstanceForSender(e.sender)?.tabs.reload());
  ipcMain.handle(IPC.TAB_STOP, (e) => getInstanceForSender(e.sender)?.tabs.stop());
  ipcMain.handle(IPC.TAB_DUPLICATE, (e, tabId: string) => getInstanceForSender(e.sender)?.tabs.duplicateTab(tabId));
  ipcMain.handle(IPC.TAB_REOPEN_CLOSED, (e) => getInstanceForSender(e.sender)?.tabs.reopenClosedTab());
  ipcMain.handle(IPC.TAB_PRINT, (e) => getInstanceForSender(e.sender)?.tabs.printActive());
  ipcMain.handle(IPC.TAB_EXPORT_PDF, (e) => getInstanceForSender(e.sender)?.tabs.exportActivePdf());
  ipcMain.handle(IPC.TAB_ZOOM_IN, (e) => getInstanceForSender(e.sender)?.tabs.zoomIn());
  ipcMain.handle(IPC.TAB_ZOOM_OUT, (e) => getInstanceForSender(e.sender)?.tabs.zoomOut());
  ipcMain.handle(IPC.TAB_ZOOM_RESET, (e) => getInstanceForSender(e.sender)?.tabs.zoomReset());

  // Tab Groups
  ipcMain.handle(IPC.TAB_GROUP_CREATE, (e, name: string, color?: string, tabId?: string) =>
    getInstanceForSender(e.sender)?.tabs.createTabGroup(name, color, tabId),
  );
  ipcMain.handle(IPC.TAB_GROUP_TOGGLE_COLLAPSE, (e, groupId: string) =>
    getInstanceForSender(e.sender)?.tabs.toggleTabGroupCollapse(groupId),
  );
  ipcMain.handle(IPC.TAB_GROUP_DELETE, (e, groupId: string) =>
    getInstanceForSender(e.sender)?.tabs.deleteTabGroup(groupId),
  );
  ipcMain.handle(IPC.TAB_SET_GROUP, (e, tabId: string, groupId: string | null) =>
    getInstanceForSender(e.sender)?.tabs.setTabGroup(tabId, groupId),
  );

  // Split View & Web Panels & Peek Preview
  ipcMain.handle(IPC.SPLIT_TOGGLE, (e) => {
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    inst?.tabs.toggleSplitView();
  });
  ipcMain.handle(IPC.SPLIT_SET_RATIO, (e, ratio: number) =>
    getInstanceForSender(e.sender)?.tabs.setSplitRatio(ratio),
  );
  ipcMain.handle(IPC.SPLIT_SWAP, (e) => getInstanceForSender(e.sender)?.tabs.swapSplitPanes());
  ipcMain.handle(IPC.WEBPANEL_TOGGLE, (e, panelId: string) => {
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    inst?.tabs.toggleWebPanel(panelId);
  });

  ipcMain.handle(IPC.PEEK_OPEN, (e, url: string) => getInstanceForSender(e.sender)?.tabs.openPeek(url));
  ipcMain.on(IPC.PEEK_OPEN, (e, url: string) => getInstanceForSender(e.sender)?.tabs.openPeek(url));
  ipcMain.handle(IPC.PEEK_CLOSE, (e) => getInstanceForSender(e.sender)?.tabs.closePeek());
  ipcMain.handle(IPC.PEEK_PROMOTE_TO_TAB, (e) => getInstanceForSender(e.sender)?.tabs.promotePeekToTab());
  ipcMain.handle(IPC.PEEK_BACK, (e) => getInstanceForSender(e.sender)?.tabs.peekBack());
  ipcMain.handle(IPC.PEEK_RELOAD, (e) => getInstanceForSender(e.sender)?.tabs.peekReload());

  // Phase 3: Reader Mode, Smart Dark Mode, PiP, Media, Screenshot & Visual Element Picker
  ipcMain.handle(IPC.READER_TOGGLE, (e) => getInstanceForSender(e.sender)?.tabs.toggleReaderMode());
  ipcMain.handle(IPC.DARK_MODE_TOGGLE, (e) => getInstanceForSender(e.sender)?.tabs.toggleSmartDarkMode());
  ipcMain.handle(IPC.PIP_TOGGLE, (e, tabId?: string) =>
    getInstanceForSender(e.sender)?.tabs.togglePictureInPicture(tabId),
  );
  ipcMain.handle(IPC.MEDIA_PLAY_PAUSE, (e, tabId: string) =>
    getInstanceForSender(e.sender)?.tabs.toggleMediaPlayPause(tabId),
  );

  ipcMain.handle(IPC.SCREENSHOT_CAPTURE, async (e, mode: 'visible' | 'fullpage' = 'visible') => {
    const inst = getInstanceForSender(e.sender);
    if (!inst) return null;
    inst.windowManager.setOverlayActive(false);
    const view = inst.tabs.getActiveView();
    if (!view) return null;
    const snap = inst.tabs.getSnapshot(false, false);
    const activeTab = snap.tabs.find((t) => t.id === snap.activeTabId);
    const payload = await screenshotTool.capture(
      view.webContents,
      mode,
      activeTab?.title ?? 'MinBrowser Screenshot',
      activeTab?.url ?? '',
    );
    inst.tabs.createTab('min://screenshot', { activate: true });
    return payload;
  });
  ipcMain.handle(IPC.SCREENSHOT_GET_LATEST, () => screenshotTool.getLatest());
  ipcMain.handle(IPC.SCREENSHOT_COPY_IMAGE, (_e, dataUrl: string) =>
    screenshotTool.copyDataUrlToClipboard(dataUrl),
  );
  ipcMain.handle(IPC.SCREENSHOT_SAVE_IMAGE, (_e, dataUrl: string, title: string) =>
    screenshotTool.saveDataUrlToFile(dataUrl, title),
  );

  ipcMain.handle(IPC.PICKER_START, (e) => {
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    inst?.tabs.startElementPicker();
  });
  ipcMain.on(IPC.PICKER_SAVE_SELECTOR, (_e, domain: string, selector: string) => {
    if (!db || !domain || !selector) return;
    db.addCustomCosmeticRule(domain, selector);
    broadcastAll();
  });
  ipcMain.handle(IPC.PICKER_LIST_SELECTORS, (_e, domain?: string) =>
    db?.listCustomCosmeticRules(domain) ?? [],
  );
  ipcMain.handle(IPC.PICKER_DELETE_SELECTOR, (e, id: string) => {
    db?.deleteCustomCosmeticRule(id);
    broadcastAll();
    getInstanceForSender(e.sender)?.tabs.reload();
    return db?.listCustomCosmeticRules() ?? [];
  });

  // Phase 4: Encrypted Password Vault & Origin-Strict Autofill
  ipcMain.handle(IPC.VAULT_LIST, () => vault?.listSummaries() ?? []);
  ipcMain.handle(
    IPC.VAULT_CREATE,
    (_e, payload: { urlOrOrigin: string; title?: string; username: string; password: string; notes?: string }) =>
      vault?.saveCredential(payload) ?? null,
  );
  ipcMain.handle(IPC.VAULT_REVEAL_PASSWORD, (_e, id: string) => vault?.revealPassword(id)?.password ?? null);
  ipcMain.handle(IPC.VAULT_DELETE, (_e, id: string) => vault?.deleteCredential(id) ?? []);
  ipcMain.handle(IPC.VAULT_GENERATE_PASSWORD, (_e, length?: number) => vault?.generatePassword(length) ?? '');
  ipcMain.handle(IPC.VAULT_IMPORT_CHROME_CSV, () => vault?.pickAndImportChromeCsv() ?? { imported: 0 });

  // Verified strictly against Electron's trusted senderFrame.url (page scripts cannot spoof origins)
  ipcMain.handle(IPC.VAULT_MATCH_ORIGIN, (e) => {
    const inst = getInstanceForSender(e.sender);
    if (!vault || inst?.isIncognito) return [];
    const trustedUrl = e.senderFrame?.url || e.sender.getURL();
    return vault.matchByPageUrl(trustedUrl);
  });
  ipcMain.handle(IPC.VAULT_AUTOFILL_REQUEST, (e, id: string) => {
    const inst = getInstanceForSender(e.sender);
    if (!vault || inst?.isIncognito) return null;
    const trustedUrl = e.senderFrame?.url || e.sender.getURL();
    return vault.revealPassword(id, trustedUrl);
  });
  ipcMain.on(IPC.VAULT_CAPTURE_SUBMIT, (e, title: string, username: string, password: string) => {
    const inst = getInstanceForSender(e.sender);
    if (!vault || inst?.isIncognito) return;
    const trustedUrl = e.senderFrame?.url || e.sender.getURL();
    vault.proposeSaveFromPage(trustedUrl, title, username, password);
  });
  ipcMain.handle(IPC.VAULT_RESPOND_SAVE_PROMPT, (_e, id: string, shouldSave: boolean) => {
    vault?.respondSavePrompt(id, shouldSave);
  });

  // Phase 4: E2EE Sync (Local Cloud Folder / WebDAV)
  ipcMain.handle(IPC.SYNC_GET_CONFIG, () => syncEngine?.getConfig() ?? null);
  ipcMain.handle(IPC.SYNC_UPDATE_CONFIG, (_e, patch) => syncEngine?.updateConfig(patch) ?? null);
  ipcMain.handle(IPC.SYNC_PICK_FOLDER, () => syncEngine?.pickLocalSyncFolder() ?? null);
  ipcMain.handle(IPC.SYNC_RUN_NOW, async () => {
    if (!syncEngine) return null;
    const res = await syncEngine.syncNow();
    for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
    return res;
  });

  // Workspaces & Tab Group Updates
  ipcMain.handle(IPC.WORKSPACE_SWITCH, (e, workspaceId: string) => {
    const inst = getInstanceForSender(e.sender);
    inst?.windowManager.setOverlayActive(false);
    inst?.tabs.switchWorkspace(workspaceId);
  });
  ipcMain.handle(IPC.WORKSPACE_CREATE, (e, name: string) => getInstanceForSender(e.sender)?.tabs.createWorkspace(name));
  ipcMain.handle(IPC.WORKSPACE_RENAME, (e, workspaceId: string, name: string) =>
    getInstanceForSender(e.sender)?.tabs.renameWorkspace(workspaceId, name),
  );
  ipcMain.handle(IPC.WORKSPACE_DELETE, (e, workspaceId: string) =>
    getInstanceForSender(e.sender)?.tabs.deleteWorkspace(workspaceId),
  );
  ipcMain.handle(IPC.TAB_GROUP_UPDATE, (e, groupId: string, patch: { name?: string; color?: string }) =>
    getInstanceForSender(e.sender)?.tabs.updateTabGroup(groupId, patch),
  );
  ipcMain.handle(IPC.TAB_MOVE_WORKSPACE, (e, tabId: string, workspaceId: string) =>
    getInstanceForSender(e.sender)?.tabs.moveTabToWorkspace(tabId, workspaceId),
  );
  ipcMain.handle(IPC.TAB_CLOSE_OTHERS, (e, tabId: string) =>
    getInstanceForSender(e.sender)?.tabs.closeOtherTabs(tabId),
  );
  ipcMain.handle(IPC.TAB_CLOSE_BELOW, (e, tabId: string) =>
    getInstanceForSender(e.sender)?.tabs.closeTabsBelow(tabId),
  );

  // Custom Mica Context Menu Routing
  ipcMain.on(IPC.CONTEXT_MENU_SELECT, (_e, itemId: string) => contextMenu?.handleSelect(itemId));
  ipcMain.on(IPC.CONTEXT_MENU_DISMISS, () => contextMenu?.dismiss());

  ipcMain.handle(IPC.CONTEXT_MENU_SHOW_CHROME, async (e, req: ChromeContextMenuRequest) => {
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
        : 'dark';
    const cleanUrl = (raw: string) => shield?.stripUrl(raw) ?? raw;

    const showBuilt = (built: { items: import('@minbrowser/shared').ContextMenuItemDescriptor[]; actions: Map<string, () => void> }) => {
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
            inst.windowManager.setOverlayActive(true);
            inst.windowManager.chromeView.webContents.send(IPC.CONTEXT_MENU_INLINE_PROMPT, {
              kind: 'rename-workspace',
              id: ws.id,
              currentValue: ws.name,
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
            inst.windowManager.setOverlayActive(true);
            inst.windowManager.chromeView.webContents.send(IPC.CONTEXT_MENU_INLINE_PROMPT, {
              kind: 'rename-group',
              id: group.id,
              currentValue: group.name,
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
          allowEdit: false,
          onOpenNewTab: () => inst.tabs.createTab(req.url, { activate: true }),
          onOpenIncognito: () => createBrowserWindow({ isIncognito: true, initialUrl: req.url }),
          onCopyUrl: () => void clipboard.writeText(cleanUrl(req.url)),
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
          onPasteAndGo: () => {
            if (clipText.trim()) inst.tabs.navigateActive(clipText.trim());
          },
        }),
      );
    }
  });

  // Find in Page
  ipcMain.handle(IPC.FIND_OPEN, (e) => getInstanceForSender(e.sender)?.tabs.openFind());
  ipcMain.handle(IPC.FIND_QUERY, (e, query: string, matchCase?: boolean) =>
    getInstanceForSender(e.sender)?.tabs.findQuery(query, matchCase),
  );
  ipcMain.handle(IPC.FIND_NEXT, (e) => getInstanceForSender(e.sender)?.tabs.findNext());
  ipcMain.handle(IPC.FIND_PREV, (e) => getInstanceForSender(e.sender)?.tabs.findPrev());
  ipcMain.handle(IPC.FIND_CLOSE, (e) => getInstanceForSender(e.sender)?.tabs.closeFind());

  // Omnibox & Overlay
  ipcMain.handle(IPC.OMNIBOX_SUGGEST, (e, query: string) =>
    getInstanceForSender(e.sender)?.tabs.getOmniboxSuggestions(query) ?? [],
  );
  ipcMain.handle(IPC.OVERLAY_OPEN, (e) => getInstanceForSender(e.sender)?.windowManager.setOverlayActive(true));
  ipcMain.handle(IPC.OVERLAY_CLOSE, (e) => getInstanceForSender(e.sender)?.windowManager.setOverlayActive(false));

  // Shield & Privacy
  ipcMain.handle(IPC.SHIELD_TOGGLE_SITE, (e, domain: string) => {
    const enabled = shield?.toggleSiteShield(domain) ?? true;
    getInstanceForSender(e.sender)?.tabs.reload();
    return enabled;
  });
  ipcMain.handle(IPC.SHIELD_UPDATE_FILTERS, () => shield?.updateFilterLists());
  ipcMain.handle(IPC.SHIELD_GET_COSMETICS, (_e, url: string) =>
    shield?.getCosmeticPayload(url) ?? { css: '', script: '', exceptions: [], generichide: true },
  );
  ipcMain.handle(
    IPC.SHIELD_GET_HIDDEN_SELECTORS,
    (_e, classes: string[], ids: string[], exceptions: string[]) =>
      shield?.getGenericHiddenSelectors(classes, ids, exceptions) ?? [],
  );

  // Downloads
  ipcMain.handle(IPC.DOWNLOAD_LIST, (e) => getInstanceForSender(e.sender)?.downloads.list() ?? []);
  ipcMain.handle(IPC.DOWNLOAD_PAUSE, (e, id: string) => getInstanceForSender(e.sender)?.downloads.pause(id));
  ipcMain.handle(IPC.DOWNLOAD_RESUME, (e, id: string) => getInstanceForSender(e.sender)?.downloads.resume(id));
  ipcMain.handle(IPC.DOWNLOAD_CANCEL, (e, id: string) => getInstanceForSender(e.sender)?.downloads.cancel(id));
  ipcMain.handle(IPC.DOWNLOAD_OPEN_FILE, (e, id: string) => getInstanceForSender(e.sender)?.downloads.openFile(id));
  ipcMain.handle(IPC.DOWNLOAD_SHOW_IN_FOLDER, (e, id: string) =>
    getInstanceForSender(e.sender)?.downloads.showInFolder(id),
  );
  ipcMain.handle(IPC.DOWNLOAD_REMOVE, (e, id: string) => getInstanceForSender(e.sender)?.downloads.remove(id));
  ipcMain.handle(IPC.DOWNLOAD_CLEAR_COMPLETED, (e) => getInstanceForSender(e.sender)?.downloads.clearCompleted());

  // Bookmarks
  ipcMain.handle(IPC.BOOKMARK_LIST, () => db?.getBookmarks() ?? []);
  ipcMain.handle(
    IPC.BOOKMARK_TOGGLE,
    (_e, payload: { title: string; url: string; favicon: string | null; folder?: string }) => {
      const added = db?.toggleBookmark(payload) ?? false;
      for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
      return added;
    },
  );
  ipcMain.handle(
    IPC.BOOKMARK_CREATE,
    (_e, payload: { title: string; url: string; folder?: string }) => {
      if (!db) return [];
      const normalized = payload.url.startsWith('http') ? payload.url : `https://${payload.url}`;
      db.createBookmark({ title: payload.title, url: normalized, folder: payload.folder });
      for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
      return db.getBookmarks();
    },
  );
  ipcMain.handle(IPC.BOOKMARK_DELETE, (_e, id: string) => {
    db?.deleteBookmark(id);
    for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
    return db?.getBookmarks() ?? [];
  });

  // Extensions
  ipcMain.handle(IPC.EXTENSION_LIST, () => extensions?.list() ?? []);
  ipcMain.handle(IPC.EXTENSION_INSTALL_UNPACKED, () => extensions?.pickAndInstallUnpacked());
  ipcMain.handle(IPC.EXTENSION_INSTALL_CRX, () => extensions?.pickAndInstallCrx());
  ipcMain.handle(IPC.EXTENSION_TOGGLE, (_e, id: string) => extensions?.toggle(id));
  ipcMain.handle(IPC.EXTENSION_REMOVE, (_e, id: string) => {
    extensions?.remove(id);
    return extensions?.list() ?? [];
  });
  ipcMain.handle(IPC.EXTENSION_OPEN_POPUP, (e, id: string) => {
    const inst = getInstanceForSender(e.sender);
    if (!inst || !extensions) return false;
    return extensions.openPopup(id, inst.tabs.getActiveWorkspacePartition());
  });

  // Permissions
  ipcMain.handle(
    IPC.PERMISSION_RESPOND,
    (e, id: string, decision: SitePermissionDecision, remember: boolean) => {
      getInstanceForSender(e.sender)?.permissions.respond(id, decision, remember);
    },
  );
  ipcMain.handle(IPC.PERMISSION_LIST, () => db?.listSitePermissions() ?? []);
  ipcMain.handle(IPC.PERMISSION_REVOKE, (e, domain: string, permission: string) => {
    const next = getInstanceForSender(e.sender)?.permissions.revokeRule(domain, permission);
    broadcastAll();
    return next ?? [];
  });

  // Browser Data Importer (Chrome / Edge / Brave)
  ipcMain.handle(IPC.IMPORTER_DETECT, () => detectChromiumProfiles());
  ipcMain.handle(IPC.IMPORTER_RUN, (_e, browser: 'chrome' | 'edge' | 'brave') => {
    if (!db) return { browser, bookmarksImported: 0, historyImported: 0 };
    const result = runChromiumImport(db, browser);
    for (const inst of instances.values()) inst.tabs.refreshBookmarkFlags();
    return result;
  });

  // Settings & Local Data
  ipcMain.handle(IPC.SETTINGS_UPDATE, (e, patch: Partial<BrowserSettings>) => {
    const inst = getInstanceForSender(e.sender);
    if (!inst) return null;
    const next = inst.tabs.updateSettings(patch);
    for (const other of instances.values()) {
      if (other !== inst) other.tabs.syncSettingsFromShared(next);
      other.windowManager.applyThemeMaterial(next);
    }
    return next;
  });

  ipcMain.handle(IPC.SPEED_DIAL_LIST, () => db?.getSpeedDial() ?? []);
  ipcMain.handle(IPC.SPEED_DIAL_ADD, (_e, payload: { title: string; url: string }) => {
    if (!db) return [];
    const normalizedUrl = payload.url.startsWith('http') ? payload.url : `https://${payload.url}`;
    const item: SpeedDialItem = {
      id: `sd-${Date.now()}`,
      title: payload.title.trim() || extractHostname(normalizedUrl),
      url: normalizedUrl,
      domain: extractHostname(normalizedUrl),
      sortOrder: db.getSpeedDial().length,
    };
    db.addSpeedDial(item);
    return db.getSpeedDial();
  });
  ipcMain.handle(IPC.SPEED_DIAL_REMOVE, (_e, id: string) => {
    db?.removeSpeedDial(id);
    return db?.getSpeedDial() ?? [];
  });
  ipcMain.handle(IPC.SPEED_DIAL_UPDATE, (_e, payload: { id: string; title: string; url: string }) => {
    if (!db) return [];
    const normalizedUrl = payload.url.startsWith('http') ? payload.url : `https://${payload.url}`;
    db.updateSpeedDial(
      payload.id,
      payload.title.trim() || extractHostname(normalizedUrl),
      normalizedUrl,
      extractHostname(normalizedUrl),
    );
    return db.getSpeedDial();
  });

  ipcMain.handle(IPC.HISTORY_QUERY, (_e, query: string, limit?: number) =>
    db?.queryHistory(query ?? '', limit ?? 100) ?? [],
  );
  ipcMain.handle(IPC.HISTORY_CLEAR, () => {
    db?.clearHistory();
    return [];
  });

  // Content preload lightweight telemetry
  ipcMain.on(IPC.CONTENT_SCROLL_SYNC, (e, scrollY: number) => {
    getInstanceForSender(e.sender)?.tabs.updateTabScroll(e.sender.id, scrollY);
  });
  ipcMain.on(IPC.CONTENT_FORM_DIRTY, (e, isDirty: boolean) => {
    getInstanceForSender(e.sender)?.tabs.updateTabFormDirty(e.sender.id, isDirty);
  });
}

app.whenReady().then(async () => {
  const dataDir = app.getPath('userData');
  preloadDir = join(__dirname, '../preload');
  rendererOutDir = join(__dirname, '../renderer');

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

  extensions = new ExtensionManager(dataDir, db, broadcastAll);
  vault = new PasswordVault(db, broadcastAll);
  syncEngine = new E2EESyncEngine(db, vault, broadcastAll);
  contextMenu = new ContextMenuManager(preloadDir, rendererOutDir);

  registerIpcHandlers();
  registerKeyboardShortcuts();
  createBrowserWindow({ isIncognito: false });
});

app.on('before-quit', () => {
  contextMenu?.dispose();
  for (const inst of instances.values()) {
    inst.tabs.dispose();
    inst.permissions.dispose();
  }
  shield?.dispose();
  db?.close();
});

app.on('window-all-closed', () => {
  app.quit();
});
