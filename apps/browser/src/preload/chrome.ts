import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC,
  type AiProviderId,
  type BookmarkEntry,
  type BrowserSettings,
  type BrowserSnapshot,
  type ChromeContextMenuRequest,
  type CollectionItemRecord,
  type CollectionRecord,
  type DownloadActionResult,
  type EcoUpdatePayload,
  type ExtensionPopupAnchor,
  type InstalledPwaApp,
  type OmniboxSuggestion,
  type OverlayOpenRequest,
  type ProfileRecord,
  type ReadingListItem,
  type SiteInfoSnapshot,
  type SitePermissionDecision,
  type TabHoverPreviewPayload,
  type TaskManagerRow,
  type WebPanelItem,
  type Workspace,
} from '@minbrowser/shared';

const chromeApi = {
  getSnapshot: (): Promise<BrowserSnapshot | null> => ipcRenderer.invoke(IPC.GET_SNAPSHOT),
  onStateUpdated: (cb: (snapshot: BrowserSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: BrowserSnapshot) => cb(snapshot);
    ipcRenderer.on(IPC.STATE_UPDATED, listener);
    return () => ipcRenderer.removeListener(IPC.STATE_UPDATED, listener);
  },
  onEcoUpdated: (cb: (payload: EcoUpdatePayload) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: EcoUpdatePayload) => cb(payload);
    ipcRenderer.on(IPC.ECO_UPDATED, listener);
    return () => ipcRenderer.removeListener(IPC.ECO_UPDATED, listener);
  },
  setSidebarHoverExpanded: (expanded: boolean) => ipcRenderer.invoke(IPC.SIDEBAR_HOVER_EXPAND, expanded),
  getTabHoverThumbnail: (tabId: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC.TAB_HOVER_THUMBNAIL, tabId),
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
  onTabSearch: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on(IPC.SHORTCUT_TAB_SEARCH, listener);
    return () => ipcRenderer.removeListener(IPC.SHORTCUT_TAB_SEARCH, listener);
  },
  onTaskManager: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on(IPC.SHORTCUT_TASK_MANAGER, listener);
    return () => ipcRenderer.removeListener(IPC.SHORTCUT_TASK_MANAGER, listener);
  },
  onInlinePrompt: (
    cb: (payload: { kind: 'rename-workspace' | 'rename-group' | 'show-qr'; id: string; currentValue: string }) => void,
  ) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { kind: 'rename-workspace' | 'rename-group' | 'show-qr'; id: string; currentValue: string },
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
  openNewWindow: () => ipcRenderer.invoke(IPC.WIN_NEW_NORMAL),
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
  reopenClosedTab: () => ipcRenderer.invoke(IPC.TAB_REOPEN_CLOSED),
  reorderTab: (tabId: string, targetTabId: string, targetGroupId?: string | null) =>
    ipcRenderer.invoke(IPC.TAB_REORDER, tabId, targetTabId, targetGroupId),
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
  updateTabGroup: (groupId: string, patch: { name?: string; color?: string }) =>
    ipcRenderer.invoke(IPC.TAB_GROUP_UPDATE, groupId, patch),

  openFind: () => ipcRenderer.invoke(IPC.FIND_OPEN),
  findQuery: (query: string, matchCase?: boolean) => ipcRenderer.invoke(IPC.FIND_QUERY, query, matchCase),
  findNext: () => ipcRenderer.invoke(IPC.FIND_NEXT),
  findPrev: () => ipcRenderer.invoke(IPC.FIND_PREV),
  closeFind: () => ipcRenderer.invoke(IPC.FIND_CLOSE),

  toggleSplitView: () => ipcRenderer.invoke(IPC.SPLIT_TOGGLE),
  setSplitRatio: (ratio: number) => ipcRenderer.invoke(IPC.SPLIT_SET_RATIO, ratio),
  swapSplitPanes: () => ipcRenderer.invoke(IPC.SPLIT_SWAP),
  toggleWebPanel: (panelId: string) => ipcRenderer.invoke(IPC.WEBPANEL_TOGGLE, panelId),
  addWebPanel: (payload: { title: string; url: string; icon?: WebPanelItem['icon'] }): Promise<WebPanelItem | null> =>
    ipcRenderer.invoke(IPC.WEBPANEL_ADD, payload),
  closeSidePanel: () => ipcRenderer.invoke(IPC.SIDE_PANEL_CLOSE),

  closePeek: () => ipcRenderer.invoke(IPC.PEEK_CLOSE),
  promotePeekToTab: () => ipcRenderer.invoke(IPC.PEEK_PROMOTE_TO_TAB),
  peekBack: () => ipcRenderer.invoke(IPC.PEEK_BACK),
  peekReload: () => ipcRenderer.invoke(IPC.PEEK_RELOAD),

  toggleReaderMode: () => ipcRenderer.invoke(IPC.READER_TOGGLE),
  toggleSmartDarkMode: (): Promise<boolean> => ipcRenderer.invoke(IPC.DARK_MODE_TOGGLE),
  togglePictureInPicture: (tabId?: string): Promise<boolean> => ipcRenderer.invoke(IPC.PIP_TOGGLE, tabId),
  toggleMediaPlayPause: (tabId: string) => ipcRenderer.invoke(IPC.MEDIA_PLAY_PAUSE, tabId),
  dismissMedia: () => ipcRenderer.invoke(IPC.MEDIA_DISMISS),
  captureScreenshot: (mode: 'visible' | 'fullpage' = 'visible') =>
    ipcRenderer.invoke(IPC.SCREENSHOT_CAPTURE, mode, true),
  startElementPicker: () => ipcRenderer.invoke(IPC.PICKER_START),
  deleteCustomSelector: (id: string) => ipcRenderer.invoke(IPC.PICKER_DELETE_SELECTOR, id),

  switchWorkspace: (workspaceId: string) => ipcRenderer.invoke(IPC.WORKSPACE_SWITCH, workspaceId),
  createWorkspace: (input: string | { name: string; icon?: Workspace['icon']; accentColor?: string }) =>
    ipcRenderer.invoke(IPC.WORKSPACE_CREATE, input),
  renameWorkspace: (workspaceId: string, name: string) =>
    ipcRenderer.invoke(IPC.WORKSPACE_RENAME, workspaceId, name),

  getOmniboxSuggestions: (query: string): Promise<OmniboxSuggestion[]> =>
    ipcRenderer.invoke(IPC.OMNIBOX_SUGGEST, query),
  getRemoteOmniboxSuggestions: (query: string): Promise<OmniboxSuggestion[]> =>
    ipcRenderer.invoke(IPC.OMNIBOX_SUGGEST_REMOTE, query),
  openOverlay: (req?: OverlayOpenRequest) => ipcRenderer.invoke(IPC.OVERLAY_OPEN, req),
  closeOverlay: () => ipcRenderer.invoke(IPC.OVERLAY_CLOSE),
  showTabHoverPreview: (payload: TabHoverPreviewPayload) => ipcRenderer.invoke(IPC.TAB_HOVER_SHOW, payload),
  hideTabHoverPreview: () => ipcRenderer.invoke(IPC.TAB_HOVER_HIDE),
  onOverlayRender: (cb: (req: OverlayOpenRequest | null) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, req: OverlayOpenRequest | null) => cb(req);
    ipcRenderer.on(IPC.OVERLAY_RENDER, listener);
    return () => ipcRenderer.removeListener(IPC.OVERLAY_RENDER, listener);
  },
  onOverlayClosed: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on(IPC.OVERLAY_CLOSED_NOTIFY, listener);
    return () => ipcRenderer.removeListener(IPC.OVERLAY_CLOSED_NOTIFY, listener);
  },
  onTabHoverShow: (cb: (payload: TabHoverPreviewPayload) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: TabHoverPreviewPayload) => cb(payload);
    ipcRenderer.on(IPC.TAB_HOVER_SHOW, listener);
    return () => ipcRenderer.removeListener(IPC.TAB_HOVER_SHOW, listener);
  },
  onTabHoverHide: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on(IPC.TAB_HOVER_HIDE, listener);
    return () => ipcRenderer.removeListener(IPC.TAB_HOVER_HIDE, listener);
  },

  toggleSiteShield: (domain: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.SHIELD_TOGGLE_SITE, domain),
  updateShieldFilters: (): Promise<{ updated: boolean; ruleCount: number }> =>
    ipcRenderer.invoke(IPC.SHIELD_UPDATE_FILTERS),

  openExtensionPopup: (id: string, anchor?: ExtensionPopupAnchor): Promise<boolean> =>
    ipcRenderer.invoke(IPC.EXTENSION_OPEN_POPUP, id, anchor),
  respondPermission: (id: string, decision: SitePermissionDecision, remember: boolean) =>
    ipcRenderer.invoke(IPC.PERMISSION_RESPOND, id, decision, remember),
  respondSaveCredential: (id: string, shouldSave: boolean) =>
    ipcRenderer.invoke(IPC.VAULT_RESPOND_SAVE_PROMPT, id, shouldSave),

  updateSettings: (patch: Partial<BrowserSettings>): Promise<BrowserSettings> =>
    ipcRenderer.invoke(IPC.SETTINGS_UPDATE, patch),
  toggleBookmark: (payload: { title: string; url: string; favicon: string | null }): Promise<boolean> =>
    ipcRenderer.invoke(IPC.BOOKMARK_TOGGLE, payload),
  updateBookmark: (
    id: string,
    patch: { title?: string; url?: string; folder?: string },
  ): Promise<{ ok: boolean; error?: string; bookmarks: BookmarkEntry[] }> =>
    ipcRenderer.invoke(IPC.BOOKMARK_UPDATE, id, patch),

  // Site Info, Translate & Read Aloud
  getSiteInfo: (): Promise<SiteInfoSnapshot | null> => ipcRenderer.invoke(IPC.SITE_INFO_GET),
  clearSiteCookies: (): Promise<boolean> => ipcRenderer.invoke(IPC.SITE_INFO_CLEAR_COOKIES),
  setSitePermission: (domain: string, permission: string, decision: SitePermissionDecision | 'ask') =>
    ipcRenderer.invoke(IPC.SITE_INFO_SET_PERMISSION, domain, permission, decision),
  toggleSiteForgetful: (): Promise<boolean> => ipcRenderer.invoke(IPC.SITE_INFO_TOGGLE_FORGETFUL),
  toggleSiteScripts: (): Promise<boolean> => ipcRenderer.invoke(IPC.SITE_INFO_TOGGLE_SCRIPTS),
  toggleTranslatePage: () => ipcRenderer.invoke(IPC.TRANSLATE_TOGGLE_PAGE),
  toggleReadAloud: () => ipcRenderer.invoke(IPC.READ_ALOUD_TOGGLE),

  // Downloads Flyout controls
  pauseDownload: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_PAUSE, id),
  resumeDownload: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_RESUME, id),
  cancelDownload: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_CANCEL, id),
  retryDownload: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.DOWNLOAD_RETRY, id),
  openDownloadFile: (id: string): Promise<DownloadActionResult> =>
    ipcRenderer.invoke(IPC.DOWNLOAD_OPEN_FILE, id),
  showDownloadInFolder: (id: string): Promise<DownloadActionResult> =>
    ipcRenderer.invoke(IPC.DOWNLOAD_SHOW_IN_FOLDER, id),

  // Collections & Reading List
  listCollections: (): Promise<CollectionRecord[]> => ipcRenderer.invoke(IPC.COLLECTION_LIST),
  createCollection: (name: string, color?: string): Promise<CollectionRecord[]> =>
    ipcRenderer.invoke(IPC.COLLECTION_CREATE, name, color),
  deleteCollection: (id: string): Promise<CollectionRecord[]> =>
    ipcRenderer.invoke(IPC.COLLECTION_DELETE, id),
  listCollectionItems: (collectionId: string): Promise<CollectionItemRecord[]> =>
    ipcRenderer.invoke(IPC.COLLECTION_ITEMS_LIST, collectionId),
  addCollectionItem: (payload: {
    collectionId: string;
    kind: CollectionItemRecord['kind'];
    title: string;
    url?: string | null;
    textContent?: string;
    note?: string;
  }): Promise<CollectionItemRecord[]> => ipcRenderer.invoke(IPC.COLLECTION_ITEM_ADD, payload),
  deleteCollectionItem: (collectionId: string, itemId: string): Promise<CollectionItemRecord[]> =>
    ipcRenderer.invoke(IPC.COLLECTION_ITEM_DELETE, collectionId, itemId),
  openCollectionAll: (collectionId: string) => ipcRenderer.invoke(IPC.COLLECTION_OPEN_ALL, collectionId),
  exportCollection: (collectionId: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC.COLLECTION_EXPORT, collectionId),

  listReadingList: (): Promise<ReadingListItem[]> => ipcRenderer.invoke(IPC.READING_LIST_GET),
  addToReadingList: (payload: { url: string; title: string; favicon?: string | null }): Promise<ReadingListItem[]> =>
    ipcRenderer.invoke(IPC.READING_LIST_ADD, payload),
  toggleReadingListRead: (id: string, isRead: boolean): Promise<ReadingListItem[]> =>
    ipcRenderer.invoke(IPC.READING_LIST_TOGGLE_READ, id, isRead),
  removeReadingListItem: (id: string): Promise<ReadingListItem[]> =>
    ipcRenderer.invoke(IPC.READING_LIST_REMOVE, id),

  // Task Manager, PWA App Mode, Clipboard
  listTaskManager: (): Promise<TaskManagerRow[]> => ipcRenderer.invoke(IPC.TASK_MANAGER_LIST),
  killTaskProcess: (pid: number, tabId: string | null): Promise<boolean> =>
    ipcRenderer.invoke(IPC.TASK_MANAGER_KILL, pid, tabId),
  installCurrentAsPwa: (createShortcut = true): Promise<InstalledPwaApp | null> =>
    ipcRenderer.invoke(IPC.PWA_INSTALL_CURRENT, createShortcut),
  copyText: (text: string): Promise<boolean> => ipcRenderer.invoke(IPC.CLIPBOARD_WRITE_TEXT, text),

  // Multi-Profile & Guest Mode
  listProfiles: (): Promise<ProfileRecord[]> => ipcRenderer.invoke(IPC.PROFILE_LIST),
  createProfile: (payload: {
    name: string;
    avatarColor?: string;
    avatarIcon?: ProfileRecord['avatarIcon'];
    launch?: boolean;
  }): Promise<ProfileRecord | null> => ipcRenderer.invoke(IPC.PROFILE_CREATE, payload),
  updateProfile: (
    id: string,
    patch: { name?: string; avatarColor?: string; avatarIcon?: ProfileRecord['avatarIcon'] },
  ): Promise<ProfileRecord | null> => ipcRenderer.invoke(IPC.PROFILE_UPDATE, id, patch),
  deleteProfile: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.PROFILE_DELETE, id),
  launchProfile: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.PROFILE_LAUNCH, id),
  launchGuest: (): Promise<boolean> => ipcRenderer.invoke(IPC.PROFILE_LAUNCH_GUEST),

  // Web-Authenticated AI Assistant Sidebar
  toggleAiSidebar: (forceOpen?: boolean) => ipcRenderer.invoke(IPC.AI_SIDEBAR_TOGGLE, forceOpen),
  setAiProvider: (provider: AiProviderId) => ipcRenderer.invoke(IPC.AI_SIDEBAR_SET_PROVIDER, provider),
  runAiAction: (action: 'summarize' | 'explain-selection' | 'ask-page'): Promise<{
    injected: boolean;
    copiedToClipboard: boolean;
  }> => ipcRenderer.invoke(IPC.AI_SIDEBAR_ACTION, action),
  reloadAiSidebar: () => ipcRenderer.invoke(IPC.AI_SIDEBAR_RELOAD),
  promoteAiSidebar: () => ipcRenderer.invoke(IPC.AI_SIDEBAR_PROMOTE),
};

export type MinChromeApi = typeof chromeApi;

contextBridge.exposeInMainWorld('minBrowser', chromeApi);
