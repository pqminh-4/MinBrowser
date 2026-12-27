import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC,
  type BookmarkEntry,
  type BrowserSettings,
  type BrowserSnapshot,
  type ChromeContextMenuRequest,
  type DetectedBrowserProfile,
  type DownloadItemRecord,
  type ExtensionRecord,
  type HistoryEntry,
  type ImportResult,
  type ScreenshotCapturePayload,
  type SitePermissionRule,
  type SpeedDialItem,
  type SyncBackendMode,
  type SyncConfig,
  type SyncRunResult,
  type VaultEntrySummary,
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
  updateShieldFilters: (): Promise<{ updated: boolean; ruleCount: number }> =>
    ipcRenderer.invoke(IPC.SHIELD_UPDATE_FILTERS),
  hibernateAllInactive: (): Promise<number> => ipcRenderer.invoke(IPC.TAB_HIBERNATE_ALL_INACTIVE),

  // Speed Dial & Context Menu
  listSpeedDial: (): Promise<SpeedDialItem[]> => ipcRenderer.invoke(IPC.SPEED_DIAL_LIST),
  addSpeedDial: (payload: { title: string; url: string }): Promise<SpeedDialItem[]> =>
    ipcRenderer.invoke(IPC.SPEED_DIAL_ADD, payload),
  updateSpeedDial: (payload: { id: string; title: string; url: string }): Promise<SpeedDialItem[]> =>
    ipcRenderer.invoke(IPC.SPEED_DIAL_UPDATE, payload),
  removeSpeedDial: (id: string): Promise<SpeedDialItem[]> =>
    ipcRenderer.invoke(IPC.SPEED_DIAL_REMOVE, id),
  showContextMenu: (req: ChromeContextMenuRequest) =>
    ipcRenderer.invoke(IPC.CONTEXT_MENU_SHOW_CHROME, req),
  onInlinePrompt: (
    cb: (payload: { kind: 'edit-speed-dial'; id: string; title: string; url: string }) => void,
  ) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { kind: 'edit-speed-dial'; id: string; title: string; url: string },
    ) => cb(payload);
    ipcRenderer.on(IPC.CONTEXT_MENU_INLINE_PROMPT, listener);
    return () => ipcRenderer.removeListener(IPC.CONTEXT_MENU_INLINE_PROMPT, listener);
  },

  // History
  queryHistory: (query: string, limit?: number): Promise<HistoryEntry[]> =>
    ipcRenderer.invoke(IPC.HISTORY_QUERY, query, limit),
  clearHistory: (): Promise<HistoryEntry[]> => ipcRenderer.invoke(IPC.HISTORY_CLEAR),

  // Bookmarks
  listBookmarks: (): Promise<BookmarkEntry[]> => ipcRenderer.invoke(IPC.BOOKMARK_LIST),
  createBookmark: (payload: { title: string; url: string; folder?: string }): Promise<BookmarkEntry[]> =>
    ipcRenderer.invoke(IPC.BOOKMARK_CREATE, payload),
  deleteBookmark: (id: string): Promise<BookmarkEntry[]> => ipcRenderer.invoke(IPC.BOOKMARK_DELETE, id),

  // Downloads
  listDownloads: (): Promise<DownloadItemRecord[]> => ipcRenderer.invoke(IPC.DOWNLOAD_LIST),
  pauseDownload: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_PAUSE, id),
  resumeDownload: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_RESUME, id),
  cancelDownload: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_CANCEL, id),
  openDownloadFile: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_OPEN_FILE, id),
  showDownloadInFolder: (id: string) => ipcRenderer.invoke(IPC.DOWNLOAD_SHOW_IN_FOLDER, id),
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
  removeExtension: (id: string): Promise<ExtensionRecord[]> =>
    ipcRenderer.invoke(IPC.EXTENSION_REMOVE, id),
  openExtensionPopup: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.EXTENSION_OPEN_POPUP, id),

  // Permissions & Importer & Screenshot Studio
  listPermissions: (): Promise<SitePermissionRule[]> => ipcRenderer.invoke(IPC.PERMISSION_LIST),
  revokePermission: (domain: string, permission: string): Promise<SitePermissionRule[]> =>
    ipcRenderer.invoke(IPC.PERMISSION_REVOKE, domain, permission),
  detectBrowsers: (): Promise<DetectedBrowserProfile[]> => ipcRenderer.invoke(IPC.IMPORTER_DETECT),
  importFromBrowser: (browser: 'chrome' | 'edge' | 'brave'): Promise<ImportResult> =>
    ipcRenderer.invoke(IPC.IMPORTER_RUN, browser),
  getLatestScreenshot: (): Promise<ScreenshotCapturePayload | null> =>
    ipcRenderer.invoke(IPC.SCREENSHOT_GET_LATEST),
  copyScreenshotImage: (dataUrl: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.SCREENSHOT_COPY_IMAGE, dataUrl),
  saveScreenshotImage: (dataUrl: string, title: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC.SCREENSHOT_SAVE_IMAGE, dataUrl, title),

  // Password Vault
  listVaultEntries: (): Promise<VaultEntrySummary[]> => ipcRenderer.invoke(IPC.VAULT_LIST),
  createVaultEntry: (payload: {
    urlOrOrigin: string;
    title?: string;
    username: string;
    password: string;
    notes?: string;
  }): Promise<VaultEntrySummary | null> => ipcRenderer.invoke(IPC.VAULT_CREATE, payload),
  revealVaultPassword: (id: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC.VAULT_REVEAL_PASSWORD, id),
  deleteVaultEntry: (id: string): Promise<VaultEntrySummary[]> => ipcRenderer.invoke(IPC.VAULT_DELETE, id),
  generateStrongPassword: (length?: number): Promise<string> =>
    ipcRenderer.invoke(IPC.VAULT_GENERATE_PASSWORD, length),
  importChromePasswordsCsv: (): Promise<{ imported: number }> =>
    ipcRenderer.invoke(IPC.VAULT_IMPORT_CHROME_CSV),

  // E2EE Sync
  getSyncConfig: (): Promise<SyncConfig | null> => ipcRenderer.invoke(IPC.SYNC_GET_CONFIG),
  updateSyncConfig: (patch: {
    mode?: SyncBackendMode;
    folderPath?: string;
    webdavUrl?: string;
    webdavUsername?: string;
    webdavPassword?: string;
    passphrase?: string;
    includeVault?: boolean;
  }): Promise<SyncConfig | null> => ipcRenderer.invoke(IPC.SYNC_UPDATE_CONFIG, patch),
  pickSyncFolder: (): Promise<string | null> => ipcRenderer.invoke(IPC.SYNC_PICK_FOLDER),
  runSyncNow: (): Promise<SyncRunResult | null> => ipcRenderer.invoke(IPC.SYNC_RUN_NOW),
};

export type MinInternalApi = typeof internalApi;

contextBridge.exposeInMainWorld('minInternal', internalApi);
