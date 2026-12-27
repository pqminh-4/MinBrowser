import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC,
  type BrowserSettings,
  type BrowserSnapshot,
  type ChromeContextMenuRequest,
  type OmniboxSuggestion,
  type SitePermissionDecision,
} from '@minbrowser/shared';

const chromeApi = {
  getSnapshot: (): Promise<BrowserSnapshot | null> => ipcRenderer.invoke(IPC.GET_SNAPSHOT),
  onStateUpdated: (cb: (snapshot: BrowserSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: BrowserSnapshot) => cb(snapshot);
    ipcRenderer.on(IPC.STATE_UPDATED, listener);
    return () => ipcRenderer.removeListener(IPC.STATE_UPDATED, listener);
  },
  onFocusOmnibox: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on(IPC.SHORTCUT_FOCUS_OMNIBOX, listener);
    return () => ipcRenderer.removeListener(IPC.SHORTCUT_FOCUS_OMNIBOX, listener);
  },
  onToggleCommandPalette: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on(IPC.SHORTCUT_TOGGLE_COMMAND_PALETTE, listener);
    return () => ipcRenderer.removeListener(IPC.SHORTCUT_TOGGLE_COMMAND_PALETTE, listener);
  },
  onFindInPage: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on(IPC.SHORTCUT_FIND_IN_PAGE, listener);
    return () => ipcRenderer.removeListener(IPC.SHORTCUT_FIND_IN_PAGE, listener);
  },
  onInlinePrompt: (
    cb: (payload: { kind: 'rename-workspace' | 'rename-group'; id: string; currentValue: string }) => void,
  ) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { kind: 'rename-workspace' | 'rename-group'; id: string; currentValue: string },
    ) => cb(payload);
    ipcRenderer.on(IPC.CONTEXT_MENU_INLINE_PROMPT, listener);
    return () => ipcRenderer.removeListener(IPC.CONTEXT_MENU_INLINE_PROMPT, listener);
  },
  showContextMenu: (req: ChromeContextMenuRequest) =>
    ipcRenderer.invoke(IPC.CONTEXT_MENU_SHOW_CHROME, req),

  minimizeWindow: () => ipcRenderer.invoke(IPC.WIN_MINIMIZE),
  toggleMaximizeWindow: () => ipcRenderer.invoke(IPC.WIN_MAXIMIZE_TOGGLE),
  closeWindow: () => ipcRenderer.invoke(IPC.WIN_CLOSE),
  openDevTools: () => ipcRenderer.invoke(IPC.WIN_DEVTOOLS_ACTIVE),
  openIncognitoWindow: () => ipcRenderer.invoke(IPC.WIN_NEW_INCOGNITO),

  createTab: (url?: string) => ipcRenderer.invoke(IPC.TAB_CREATE, url),
  activateTab: (tabId: string) => ipcRenderer.invoke(IPC.TAB_ACTIVATE, tabId),
  closeTab: (tabId: string) => ipcRenderer.invoke(IPC.TAB_CLOSE, tabId),
  togglePinTab: (tabId: string) => ipcRenderer.invoke(IPC.TAB_PIN_TOGGLE, tabId),
  toggleMuteTab: (tabId: string) => ipcRenderer.invoke(IPC.TAB_MUTE_TOGGLE, tabId),
  hibernateTab: (tabId: string) => ipcRenderer.invoke(IPC.TAB_HIBERNATE, tabId),
  hibernateAllInactive: (): Promise<number> => ipcRenderer.invoke(IPC.TAB_HIBERNATE_ALL_INACTIVE),
  navigate: (input: string, tabId?: string) => ipcRenderer.invoke(IPC.TAB_NAVIGATE, input, tabId),
  goBack: () => ipcRenderer.invoke(IPC.TAB_BACK),
  goForward: () => ipcRenderer.invoke(IPC.TAB_FORWARD),
  reload: () => ipcRenderer.invoke(IPC.TAB_RELOAD),
  stop: () => ipcRenderer.invoke(IPC.TAB_STOP),
  duplicateTab: (tabId: string) => ipcRenderer.invoke(IPC.TAB_DUPLICATE, tabId),
  printPage: () => ipcRenderer.invoke(IPC.TAB_PRINT),
  exportPdf: (): Promise<string | null> => ipcRenderer.invoke(IPC.TAB_EXPORT_PDF),
  zoomIn: () => ipcRenderer.invoke(IPC.TAB_ZOOM_IN),
  zoomOut: () => ipcRenderer.invoke(IPC.TAB_ZOOM_OUT),
  zoomReset: () => ipcRenderer.invoke(IPC.TAB_ZOOM_RESET),

  createTabGroup: (name: string, color?: string, tabId?: string) =>
    ipcRenderer.invoke(IPC.TAB_GROUP_CREATE, name, color, tabId),
  toggleTabGroupCollapse: (groupId: string) => ipcRenderer.invoke(IPC.TAB_GROUP_TOGGLE_COLLAPSE, groupId),
  deleteTabGroup: (groupId: string) => ipcRenderer.invoke(IPC.TAB_GROUP_DELETE, groupId),
  setTabGroup: (tabId: string, groupId: string | null) =>
    ipcRenderer.invoke(IPC.TAB_SET_GROUP, tabId, groupId),

  openFind: () => ipcRenderer.invoke(IPC.FIND_OPEN),
  findQuery: (query: string, matchCase?: boolean) => ipcRenderer.invoke(IPC.FIND_QUERY, query, matchCase),
  findNext: () => ipcRenderer.invoke(IPC.FIND_NEXT),
  findPrev: () => ipcRenderer.invoke(IPC.FIND_PREV),
  closeFind: () => ipcRenderer.invoke(IPC.FIND_CLOSE),

  toggleSplitView: () => ipcRenderer.invoke(IPC.SPLIT_TOGGLE),
  setSplitRatio: (ratio: number) => ipcRenderer.invoke(IPC.SPLIT_SET_RATIO, ratio),
  swapSplitPanes: () => ipcRenderer.invoke(IPC.SPLIT_SWAP),
  toggleWebPanel: (panelId: string) => ipcRenderer.invoke(IPC.WEBPANEL_TOGGLE, panelId),

  openPeek: (url: string) => ipcRenderer.invoke(IPC.PEEK_OPEN, url),
  closePeek: () => ipcRenderer.invoke(IPC.PEEK_CLOSE),
  promotePeekToTab: () => ipcRenderer.invoke(IPC.PEEK_PROMOTE_TO_TAB),
  peekBack: () => ipcRenderer.invoke(IPC.PEEK_BACK),
  peekReload: () => ipcRenderer.invoke(IPC.PEEK_RELOAD),

  toggleReaderMode: () => ipcRenderer.invoke(IPC.READER_TOGGLE),
  toggleSmartDarkMode: (): Promise<boolean> => ipcRenderer.invoke(IPC.DARK_MODE_TOGGLE),
  togglePictureInPicture: (tabId?: string): Promise<boolean> => ipcRenderer.invoke(IPC.PIP_TOGGLE, tabId),
  toggleMediaPlayPause: (tabId: string) => ipcRenderer.invoke(IPC.MEDIA_PLAY_PAUSE, tabId),
  captureScreenshot: (mode: 'visible' | 'fullpage' = 'visible') =>
    ipcRenderer.invoke(IPC.SCREENSHOT_CAPTURE, mode),
  startElementPicker: () => ipcRenderer.invoke(IPC.PICKER_START),
  deleteCustomSelector: (id: string) => ipcRenderer.invoke(IPC.PICKER_DELETE_SELECTOR, id),

  switchWorkspace: (workspaceId: string) => ipcRenderer.invoke(IPC.WORKSPACE_SWITCH, workspaceId),
  createWorkspace: (name: string) => ipcRenderer.invoke(IPC.WORKSPACE_CREATE, name),
  renameWorkspace: (workspaceId: string, name: string) =>
    ipcRenderer.invoke(IPC.WORKSPACE_RENAME, workspaceId, name),
  updateTabGroup: (groupId: string, patch: { name?: string; color?: string }) =>
    ipcRenderer.invoke(IPC.TAB_GROUP_UPDATE, groupId, patch),

  getOmniboxSuggestions: (query: string): Promise<OmniboxSuggestion[]> =>
    ipcRenderer.invoke(IPC.OMNIBOX_SUGGEST, query),
  openOverlay: () => ipcRenderer.invoke(IPC.OVERLAY_OPEN),
  closeOverlay: () => ipcRenderer.invoke(IPC.OVERLAY_CLOSE),

  toggleSiteShield: (domain: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.SHIELD_TOGGLE_SITE, domain),
  updateShieldFilters: (): Promise<{ updated: boolean; ruleCount: number }> =>
    ipcRenderer.invoke(IPC.SHIELD_UPDATE_FILTERS),

  openExtensionPopup: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.EXTENSION_OPEN_POPUP, id),
  respondPermission: (id: string, decision: SitePermissionDecision, remember: boolean) =>
    ipcRenderer.invoke(IPC.PERMISSION_RESPOND, id, decision, remember),
  respondSaveCredential: (id: string, shouldSave: boolean) =>
    ipcRenderer.invoke(IPC.VAULT_RESPOND_SAVE_PROMPT, id, shouldSave),

  updateSettings: (patch: Partial<BrowserSettings>): Promise<BrowserSettings> =>
    ipcRenderer.invoke(IPC.SETTINGS_UPDATE, patch),
  toggleBookmark: (payload: { title: string; url: string; favicon: string | null }): Promise<boolean> =>
    ipcRenderer.invoke(IPC.BOOKMARK_TOGGLE, payload),
};

export type MinChromeApi = typeof chromeApi;

contextBridge.exposeInMainWorld('minBrowser', chromeApi);
