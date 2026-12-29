import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC,
  type BookmarkEntry,
  type BrowserSettings,
  type BrowserSnapshot,
  type ChromeContextMenuRequest,
  type ClearBrowsingDataOptions,
  type CustomFilterListRecord,
  type CustomNetworkRuleRecord,
  type DetectedBrowserProfile,
  type DownloadActionResult,
  type DownloadItemRecord,
  type ExtensionRecord,
  type HistoryEntry,
  type ImportResult,
  type InstalledPwaApp,
  type NoteRecord,
  type SafetyCheckReport,
  type ScreenshotCapturePayload,
  type SitePermissionRule,
  type SiteRulesOverview,
  type SiteSearchEngine,
  type SpeedDialItem,
  type SyncBackendMode,
  type SyncConfig,
  type SyncRunResult,
  type UpdateState,
  type VaultEntrySummary,
  type VaultStatus,
} from '@minbrowser/shared';

const internalApi = {
  getSnapshot: (): Promise<BrowserSnapshot | null> => ipcRenderer.invoke(IPC.GET_SNAPSHOT),
  onStateUpdated: (cb: (snapshot: BrowserSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: BrowserSnapshot) => cb(snapshot);
    ipcRenderer.on(IPC.STATE_UPDATED, listener);
    return () => ipcRenderer.removeListener(IPC.STATE_UPDATED, listener);
  },
  navigate: (input: string) => ipcRenderer.invoke(IPC.TAB_NAVIGATE, input),
  createTab: (url?: string) => ipcRenderer.invoke(IPC.TAB_CREATE, url),
  updateSettings: (patch: Partial<BrowserSettings>): Promise<BrowserSettings> =>
    ipcRenderer.invoke(IPC.SETTINGS_UPDATE, patch),
  resetSettings: (): Promise<BrowserSettings | null> => ipcRenderer.invoke(IPC.SETTINGS_RESET),
  updateShieldFilters: (): Promise<{ updated: boolean; ruleCount: number }> =>
    ipcRenderer.invoke(IPC.SHIELD_UPDATE_FILTERS),
  hibernateAllInactive: (): Promise<number> => ipcRenderer.invoke(IPC.TAB_HIBERNATE_ALL_INACTIVE),

  // Speed Dial & Context Menu
  listSpeedDial: (): Promise<SpeedDialItem[]> => ipcRenderer.invoke(IPC.SPEED_DIAL_LIST),
  addSpeedDial: (payload: {
    title: string;
    url: string;
  }): Promise<{ ok: boolean; error?: string; items: SpeedDialItem[] }> =>
    ipcRenderer.invoke(IPC.SPEED_DIAL_ADD, payload),
  updateSpeedDial: (payload: {
    id: string;
    title: string;
    url: string;
  }): Promise<{ ok: boolean; error?: string; items: SpeedDialItem[] }> =>
    ipcRenderer.invoke(IPC.SPEED_DIAL_UPDATE, payload),
  removeSpeedDial: (id: string): Promise<SpeedDialItem[]> =>
    ipcRenderer.invoke(IPC.SPEED_DIAL_REMOVE, id),
  reorderSpeedDial: (orderedIds: string[]): Promise<SpeedDialItem[]> =>
    ipcRenderer.invoke(IPC.SPEED_DIAL_REORDER, orderedIds),
  showContextMenu: (req: ChromeContextMenuRequest) =>
    ipcRenderer.invoke(IPC.CONTEXT_MENU_SHOW_CHROME, req),
  onInlinePrompt: (
    cb: (payload: { kind: 'edit-speed-dial' | 'edit-bookmark'; id: string; title: string; url: string }) => void,
  ) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { kind: 'edit-speed-dial' | 'edit-bookmark'; id: string; title: string; url: string },
    ) => cb(payload);
    ipcRenderer.on(IPC.CONTEXT_MENU_INLINE_PROMPT, listener);
    return () => ipcRenderer.removeListener(IPC.CONTEXT_MENU_INLINE_PROMPT, listener);
  },

  // History
  queryHistory: (query: string, limit?: number, offset?: number): Promise<HistoryEntry[]> =>
    ipcRenderer.invoke(IPC.HISTORY_QUERY, query, limit, offset),
  deleteHistoryEntry: (id: number): Promise<boolean> => ipcRenderer.invoke(IPC.HISTORY_DELETE, id),
  clearHistoryRange: (sinceMs: number): Promise<HistoryEntry[]> =>
    ipcRenderer.invoke(IPC.HISTORY_CLEAR_RANGE, sinceMs),
  clearHistory: (): Promise<HistoryEntry[]> => ipcRenderer.invoke(IPC.HISTORY_CLEAR),

  // Bookmarks
  listBookmarks: (): Promise<BookmarkEntry[]> => ipcRenderer.invoke(IPC.BOOKMARK_LIST),
  createBookmark: (payload: {
    title: string;
    url: string;
    folder?: string;
  }): Promise<{ ok: boolean; existed?: boolean; error?: string; bookmarks: BookmarkEntry[] }> =>
    ipcRenderer.invoke(IPC.BOOKMARK_CREATE, payload),
  updateBookmark: (
    id: string,
    patch: { title?: string; url?: string; folder?: string },
  ): Promise<{ ok: boolean; error?: string; bookmarks: BookmarkEntry[] }> =>
    ipcRenderer.invoke(IPC.BOOKMARK_UPDATE, id, patch),
  renameBookmarkFolder: (oldName: string, newName: string): Promise<BookmarkEntry[]> =>
    ipcRenderer.invoke(IPC.BOOKMARK_RENAME_FOLDER, oldName, newName),
  deleteBookmark: (id: string): Promise<BookmarkEntry[]> => ipcRenderer.invoke(IPC.BOOKMARK_DELETE, id),
  exportBookmarks: (): Promise<string | null> => ipcRenderer.invoke(IPC.BOOKMARK_EXPORT),
  importBookmarksFile: (): Promise<{ imported: number; bookmarks: BookmarkEntry[] }> =>
    ipcRenderer.invoke(IPC.BOOKMARK_IMPORT_FILE),

  // Downloads
  listDownloads: (): Promise<DownloadItemRecord[]> => ipcRenderer.invoke(IPC.DOWNLOAD_LIST),
  pauseDownload: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_PAUSE, id),
  resumeDownload: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_RESUME, id),
  cancelDownload: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_CANCEL, id),
  retryDownload: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.DOWNLOAD_RETRY, id),
  openDownloadFile: (id: string): Promise<DownloadActionResult> =>
    ipcRenderer.invoke(IPC.DOWNLOAD_OPEN_FILE, id),
  showDownloadInFolder: (id: string): Promise<DownloadActionResult> =>
    ipcRenderer.invoke(IPC.DOWNLOAD_SHOW_IN_FOLDER, id),
  openDownloadsFolder: () => ipcRenderer.invoke(IPC.DOWNLOAD_OPEN_FOLDER),
  pickDownloadDir: (): Promise<string | null> => ipcRenderer.invoke(IPC.DOWNLOAD_PICK_DIR),
  removeDownload: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_REMOVE, id),
  clearCompletedDownloads: () => ipcRenderer.invoke(IPC.DOWNLOAD_CLEAR_COMPLETED),

  // Extensions
  listExtensions: (): Promise<ExtensionRecord[]> => ipcRenderer.invoke(IPC.EXTENSION_LIST),
  installUnpackedExtension: (): Promise<ExtensionRecord | null> =>
    ipcRenderer.invoke(IPC.EXTENSION_INSTALL_UNPACKED),
  installCrxExtension: (): Promise<ExtensionRecord | null> =>
    ipcRenderer.invoke(IPC.EXTENSION_INSTALL_CRX),
  toggleExtension: (id: string): Promise<ExtensionRecord | null> =>
    ipcRenderer.invoke(IPC.EXTENSION_TOGGLE, id),
  updateExtensionFlags: (
    id: string,
    patch: { allowFileAccess?: boolean; allowInIncognito?: boolean },
  ): Promise<ExtensionRecord | null> => ipcRenderer.invoke(IPC.EXTENSION_UPDATE_FLAGS, id, patch),
  reloadExtension: (id: string): Promise<ExtensionRecord | null> =>
    ipcRenderer.invoke(IPC.EXTENSION_RELOAD, id),
  removeExtension: (id: string): Promise<ExtensionRecord[]> =>
    ipcRenderer.invoke(IPC.EXTENSION_REMOVE, id),
  openExtensionPopup: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.EXTENSION_OPEN_POPUP, id),
  openExtensionOptions: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.EXTENSION_OPEN_OPTIONS, id),
  openExtensionFolder: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.EXTENSION_OPEN_FOLDER, id),

  // Notes
  listNotes: (): Promise<NoteRecord[]> => ipcRenderer.invoke(IPC.NOTES_LIST),
  createNote: (title?: string, content?: string): Promise<NoteRecord | null> =>
    ipcRenderer.invoke(IPC.NOTES_CREATE, title, content),
  updateNote: (id: string, patch: { title?: string; content?: string }): Promise<NoteRecord | null> =>
    ipcRenderer.invoke(IPC.NOTES_UPDATE, id, patch),
  deleteNote: (id: string): Promise<NoteRecord[]> => ipcRenderer.invoke(IPC.NOTES_DELETE, id),
  exportNote: (title: string, content: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC.NOTES_EXPORT, title, content),
  migrateLegacyNote: (legacyText: string): Promise<NoteRecord[]> =>
    ipcRenderer.invoke(IPC.NOTES_MIGRATE_LEGACY, legacyText),

  // Permissions, Privacy, Site Rules & Importer
  listPermissions: (): Promise<SitePermissionRule[]> => ipcRenderer.invoke(IPC.PERMISSION_LIST),
  revokePermission: (domain: string, permission: string): Promise<SitePermissionRule[]> =>
    ipcRenderer.invoke(IPC.PERMISSION_REVOKE, domain, permission),
  listSiteRules: (): Promise<SiteRulesOverview> => ipcRenderer.invoke(IPC.SITE_RULES_LIST),
  removeShieldOverride: (domain: string): Promise<SiteRulesOverview> =>
    ipcRenderer.invoke(IPC.SITE_RULES_REMOVE_SHIELD, domain),
  deleteCustomSelector: (id: string) => ipcRenderer.invoke(IPC.PICKER_DELETE_SELECTOR, id),
  resetSiteZoom: (domain: string): Promise<SiteRulesOverview> =>
    ipcRenderer.invoke(IPC.SITE_RULES_RESET_ZOOM, domain),
  removeSiteDarkMode: (domain: string): Promise<SiteRulesOverview> =>
    ipcRenderer.invoke(IPC.SITE_RULES_REMOVE_DARK, domain),
  toggleSiteForgetfulForDomain: (domain: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.SITE_INFO_TOGGLE_FORGETFUL, domain),
  toggleSiteScriptsForDomain: (domain: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.SITE_INFO_TOGGLE_SCRIPTS, domain),
  listCustomFilterLists: (): Promise<CustomFilterListRecord[]> =>
    ipcRenderer.invoke(IPC.SHIELD_CUSTOM_LISTS_GET),
  addCustomFilterList: (payload: { name: string; url: string }): Promise<CustomFilterListRecord[]> =>
    ipcRenderer.invoke(IPC.SHIELD_CUSTOM_LISTS_ADD, payload),
  toggleCustomFilterList: (id: string): Promise<CustomFilterListRecord[]> =>
    ipcRenderer.invoke(IPC.SHIELD_CUSTOM_LISTS_TOGGLE, id),
  removeCustomFilterList: (id: string): Promise<CustomFilterListRecord[]> =>
    ipcRenderer.invoke(IPC.SHIELD_CUSTOM_LISTS_REMOVE, id),
  listCustomNetworkRules: (): Promise<CustomNetworkRuleRecord[]> =>
    ipcRenderer.invoke(IPC.SHIELD_CUSTOM_RULES_GET),
  addCustomNetworkRule: (rule: string): Promise<CustomNetworkRuleRecord[]> =>
    ipcRenderer.invoke(IPC.SHIELD_CUSTOM_RULES_ADD, rule),
  removeCustomNetworkRule: (id: string): Promise<CustomNetworkRuleRecord[]> =>
    ipcRenderer.invoke(IPC.SHIELD_CUSTOM_RULES_REMOVE, id),
  listSiteSearchEngines: (): Promise<SiteSearchEngine[]> =>
    ipcRenderer.invoke(IPC.SITE_SEARCH_LIST),
  addSiteSearchEngine: (payload: { name: string; keyword: string; urlTemplate: string }): Promise<SiteSearchEngine[]> =>
    ipcRenderer.invoke(IPC.SITE_SEARCH_ADD, payload),
  removeSiteSearchEngine: (id: string): Promise<SiteSearchEngine[]> =>
    ipcRenderer.invoke(IPC.SITE_SEARCH_REMOVE, id),
  listInstalledPwaApps: (): Promise<InstalledPwaApp[]> => ipcRenderer.invoke(IPC.PWA_LIST),
  launchInstalledPwaApp: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.PWA_LAUNCH, id),
  removeInstalledPwaApp: (id: string): Promise<InstalledPwaApp[]> =>
    ipcRenderer.invoke(IPC.PWA_REMOVE, id),
  runSafetyCheck: (): Promise<SafetyCheckReport | null> => ipcRenderer.invoke(IPC.SAFETY_CHECK_RUN),
  clearBrowsingData: (opts: ClearBrowsingDataOptions): Promise<boolean> =>
    ipcRenderer.invoke(IPC.PRIVACY_CLEAR_DATA, opts),
  detectBrowsers: (): Promise<DetectedBrowserProfile[]> => ipcRenderer.invoke(IPC.IMPORTER_DETECT),
  importFromBrowser: (browserOrProfileId: string): Promise<ImportResult> =>
    ipcRenderer.invoke(IPC.IMPORTER_RUN, browserOrProfileId),

  // Screenshot Studio
  captureScreenshot: (mode: 'visible' | 'fullpage'): Promise<ScreenshotCapturePayload | null> =>
    ipcRenderer.invoke(IPC.SCREENSHOT_CAPTURE, mode, false),
  getLatestScreenshot: (): Promise<ScreenshotCapturePayload | null> =>
    ipcRenderer.invoke(IPC.SCREENSHOT_GET_LATEST),
  copyScreenshotImage: (dataUrl: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.SCREENSHOT_COPY_IMAGE, dataUrl),
  saveScreenshotImage: (
    dataUrl: string,
    title: string,
    format?: 'png' | 'jpeg' | 'webp',
  ): Promise<string | null> => ipcRenderer.invoke(IPC.SCREENSHOT_SAVE_IMAGE, dataUrl, title, format),

  // Password Vault
  getVaultStatus: (): Promise<VaultStatus> => ipcRenderer.invoke(IPC.VAULT_STATUS),
  listVaultEntries: (): Promise<VaultEntrySummary[]> => ipcRenderer.invoke(IPC.VAULT_LIST),
  createVaultEntry: (payload: {
    urlOrOrigin: string;
    title?: string;
    username: string;
    password: string;
    notes?: string;
  }): Promise<VaultEntrySummary | null> => ipcRenderer.invoke(IPC.VAULT_CREATE, payload),
  updateVaultEntry: (
    id: string,
    patch: { urlOrOrigin?: string; title?: string; username?: string; password?: string; notes?: string },
  ): Promise<VaultEntrySummary | null> => ipcRenderer.invoke(IPC.VAULT_UPDATE, id, patch),
  revealVaultPassword: (id: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC.VAULT_REVEAL_PASSWORD, id),
  copyVaultPassword: (id: string): Promise<{ ok: boolean; authCanceled: boolean }> =>
    ipcRenderer.invoke(IPC.VAULT_COPY_PASSWORD, id),
  deleteVaultEntry: (id: string): Promise<VaultEntrySummary[]> => ipcRenderer.invoke(IPC.VAULT_DELETE, id),
  generateStrongPassword: (
    lengthOrOpts?: number | { length?: number; uppercase?: boolean; digits?: boolean; symbols?: boolean },
  ): Promise<string> => ipcRenderer.invoke(IPC.VAULT_GENERATE_PASSWORD, lengthOrOpts),
  importChromePasswordsCsv: (): Promise<{ imported: number }> =>
    ipcRenderer.invoke(IPC.VAULT_IMPORT_CHROME_CSV),
  exportVault: (): Promise<string | null> => ipcRenderer.invoke(IPC.VAULT_EXPORT),

  // E2EE Sync
  getSyncConfig: (): Promise<SyncConfig | null> => ipcRenderer.invoke(IPC.SYNC_GET_CONFIG),
  updateSyncConfig: (patch: {
    mode?: SyncBackendMode;
    folderPath?: string;
    webdavUrl?: string;
    webdavUsername?: string;
    webdavPassword?: string;
    clearWebdavPassword?: boolean;
    passphrase?: string;
    includeVault?: boolean;
    autoSyncEnabled?: boolean;
    autoSyncIntervalMinutes?: number;
  }): Promise<SyncConfig | null> => ipcRenderer.invoke(IPC.SYNC_UPDATE_CONFIG, patch),
  pickSyncFolder: (): Promise<string | null> => ipcRenderer.invoke(IPC.SYNC_PICK_FOLDER),
  testSyncWebdav: (override?: {
    webdavUrl?: string;
    webdavUsername?: string;
    webdavPassword?: string;
  }): Promise<{ ok: boolean; status?: number; error?: string }> =>
    ipcRenderer.invoke(IPC.SYNC_TEST_WEBDAV, override),
  runSyncNow: (): Promise<SyncRunResult | null> => ipcRenderer.invoke(IPC.SYNC_RUN_NOW),

  // OTA Auto-Updater (Ed25519 + SHA-256 verified)
  getUpdateState: (): Promise<UpdateState | null> => ipcRenderer.invoke(IPC.UPDATE_GET_STATE),
  checkForUpdates: (): Promise<UpdateState | null> => ipcRenderer.invoke(IPC.UPDATE_CHECK),
  downloadUpdate: (): Promise<UpdateState | null> => ipcRenderer.invoke(IPC.UPDATE_DOWNLOAD),
  installDownloadedUpdate: (): Promise<boolean> => ipcRenderer.invoke(IPC.UPDATE_INSTALL_NOW),
  onUpdateStateChanged: (cb: (state: UpdateState) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, state: UpdateState) => cb(state);
    ipcRenderer.on(IPC.UPDATE_STATE_CHANGED, listener);
    return () => ipcRenderer.removeListener(IPC.UPDATE_STATE_CHANGED, listener);
  },
};

export type MinInternalApi = typeof internalApi;

contextBridge.exposeInMainWorld('minInternal', internalApi);
