export type ThemePreset =
  | 'adaptive-mica'
  | 'quiet-architectural'
  | 'warm-editorial'
  | 'swiss-industrial';

export type ColorMode = 'dark' | 'light' | 'system';
export type LayoutMode = 'vertical' | 'horizontal';
export type Locale = 'vi' | 'en';
export type SearchEngineId = 'google' | 'duckduckgo' | 'bing' | 'brave';
export type NewTabWallpaper = 'nordic-mist' | 'matte' | 'subtle-grain';

export const GROUP_COLOR_SWATCHES: ReadonlyArray<{ name: string; color: string }> = [
  { name: 'Glacier Slate', color: '#7DA6B8' },
  { name: 'Nordic Sage', color: '#8FA896' },
  { name: 'Satin Champagne', color: '#C8A97E' },
  { name: 'Muted Rose', color: '#B88894' },
  { name: 'Signal Amber', color: '#D97B48' },
];

export interface Workspace {
  id: string;
  name: string;
  icon: 'briefcase' | 'user' | 'sparkles' | 'book' | 'code' | 'globe';
  accentColor: string;
  partition: string;
  sortOrder: number;
}

export interface TabGroup {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
  collapsed: boolean;
}

export interface TabState {
  id: string;
  workspaceId: string;
  groupId: string | null;
  url: string;
  title: string;
  favicon: string | null;
  isPinned: boolean;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  isAudioPlaying: boolean;
  isMuted: boolean;
  isHibernated: boolean;
  hibernatedAt: number | null;
  lastActiveAt: number;
  scrollY: number;
  memoryKB: number;
  zoomFactor: number;
  isBookmarked: boolean;
  isReaderMode: boolean;
  isDarkMode: boolean;
  shieldBlockedCount: number;
  isShieldEnabled: boolean;
  hasFormDirty?: boolean;
  hasActiveMediaCapture?: boolean;
}

export interface CustomCosmeticRule {
  id: string;
  domain: string;
  selector: string;
  createdAt: number;
}

export interface PeekPreviewState {
  open: boolean;
  url: string;
  title: string;
  isLoading: boolean;
}

export interface ScreenshotCapturePayload {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  pageTitle: string;
  pageUrl: string;
  mode: 'visible' | 'fullpage';
  capturedAt: number;
}

export interface VaultEntrySummary {
  id: string;
  origin: string;
  title: string;
  username: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
  lastUsedAt: number | null;
}

export interface VaultStatus {
  locked: boolean;
  dpapiAvailable: boolean;
  error?: string;
}

export interface PendingSaveCredential {
  id: string;
  origin: string;
  domain: string;
  title: string;
  username: string;
  password: string;
  windowId?: string;
  tabId?: string;
}

export type SyncBackendMode = 'disabled' | 'local-folder' | 'webdav';

export type SyncTombstoneEntity = 'bookmark' | 'speed_dial' | 'custom_cosmetic' | 'vault' | 'note';

export interface SyncTombstoneRecord {
  entityType: SyncTombstoneEntity;
  entityKey: string;
  deletedAt: number;
}

export interface SyncConfig {
  mode: SyncBackendMode;
  folderPath: string;
  webdavUrl: string;
  webdavUsername: string;
  hasWebdavPassword: boolean;
  hasPassphrase: boolean;
  includeVault: boolean;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  lastSyncedAt: number | null;
  lastSyncSummary: string | null;
}

export interface SyncRunResult {
  ok: boolean;
  bookmarksMerged: number;
  speedDialMerged: number;
  customRulesMerged: number;
  vaultMerged: number;
  notesMerged: number;
  syncedAt: number;
  error?: string;
  errorCode?:
    | 'disabled'
    | 'passphrase_short'
    | 'folder_missing'
    | 'webdav_url_missing'
    | 'webdav_url_invalid'
    | 'webdav_http_error'
    | 'webdav_timeout'
    | 'decrypt_failed'
    | 'unknown';
}

export interface NoteRecord {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export type ContextMenuIconName =
  | 'arrow-left'
  | 'arrow-right'
  | 'refresh'
  | 'plus'
  | 'eye'
  | 'eye-off'
  | 'columns'
  | 'copy'
  | 'link'
  | 'image'
  | 'download'
  | 'pip'
  | 'search'
  | 'languages'
  | 'scissors'
  | 'clipboard'
  | 'shield'
  | 'crosshair'
  | 'star'
  | 'book'
  | 'sun-moon'
  | 'camera'
  | 'printer'
  | 'file-down'
  | 'code'
  | 'terminal'
  | 'pin'
  | 'moon'
  | 'volume-x'
  | 'volume-2'
  | 'folder'
  | 'layers'
  | 'edit'
  | 'trash'
  | 'x'
  | 'rotate-ccw'
  | 'external-link'
  | 'check'
  | 'sparkles';

export interface ContextMenuItemDescriptor {
  id: string;
  type?: 'item' | 'separator' | 'header';
  label?: string;
  shortcut?: string;
  icon?: ContextMenuIconName;
  dotColor?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  submenu?: ContextMenuItemDescriptor[];
}

export interface ContextMenuRenderPayload {
  items: ContextMenuItemDescriptor[];
  themePreset: ThemePreset;
  colorMode: 'dark' | 'light';
  anchorX: number;
  anchorY: number;
  submenuSide: 'right' | 'left';
}

export type ChromeContextMenuRequest =
  | { kind: 'tab'; tabId: string; x: number; y: number }
  | { kind: 'workspace'; workspaceId: string; x: number; y: number }
  | { kind: 'tab-group'; groupId: string; x: number; y: number }
  | { kind: 'bookmark'; bookmarkId: string; url: string; title: string; x: number; y: number }
  | { kind: 'speed-dial'; itemId: string; url: string; title: string; x: number; y: number }
  | { kind: 'web-panel'; panelId: string; x: number; y: number }
  | { kind: 'omnibox'; x: number; y: number };

export interface SpeedDialItem {
  id: string;
  title: string;
  url: string;
  domain: string;
  sortOrder: number;
}

export interface HistoryEntry {
  id: number;
  url: string;
  title: string;
  favicon: string | null;
  visitCount: number;
  lastVisitedAt: number;
}

export interface BookmarkEntry {
  id: string;
  title: string;
  url: string;
  folder: string;
  favicon: string | null;
  createdAt: number;
}

export type DownloadState =
  | 'progressing'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'interrupted';

export interface DownloadItemRecord {
  id: string;
  url: string;
  filename: string;
  savePath: string;
  mimeType: string;
  receivedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  state: DownloadState;
  startedAt: number;
  completedAt: number | null;
  fileExists?: boolean;
}

export interface DownloadActionResult {
  ok: boolean;
  missing?: boolean;
}

export interface ExtensionRecord {
  id: string;
  electronId: string | null;
  name: string;
  version: string;
  description: string;
  path: string;
  enabled: boolean;
  allowFileAccess: boolean;
  allowInIncognito: boolean;
  manifestVersion: number;
  permissions: string[];
  hostPermissions: string[];
  iconDataUrl: string | null;
  popupPath: string | null;
  optionsPage: string | null;
  source: 'unpacked' | 'crx';
  installedAt: number;
}

export type SitePermissionDecision = 'allow' | 'deny';

export interface SitePermissionRule {
  domain: string;
  permission: string;
  decision: SitePermissionDecision;
  updatedAt: number;
}

export interface PendingPermissionRequest {
  id: string;
  domain: string;
  permission: string;
  label: string;
}

export interface SiteRulesOverview {
  shieldOverrides: Array<{ domain: string; enabled: boolean }>;
  customCosmetics: CustomCosmeticRule[];
  siteZooms: Array<{ domain: string; zoomFactor: number }>;
  siteDarkModes: string[];
}

export interface ClearBrowsingDataOptions {
  history: boolean;
  cookies: boolean;
  cache: boolean;
  storage: boolean;
}

export interface FindInPageState {
  open: boolean;
  query: string;
  activeMatchOrdinal: number;
  matches: number;
  matchCase: boolean;
}

export interface WidevineStatus {
  supported: boolean;
  ready: boolean;
  version: string | null;
  statusText: string;
}

export interface DetectedBrowserProfile {
  id: string;
  browser: 'chrome' | 'edge' | 'brave';
  label: string;
  profileName: string;
  profilePath: string;
  hasBookmarks: boolean;
  hasHistory: boolean;
}

export interface ImportResult {
  browser: 'chrome' | 'edge' | 'brave';
  profileName?: string;
  bookmarksImported: number;
  historyImported: number;
}

export interface OmniboxSuggestion {
  id: string;
  kind: 'tab' | 'bookmark' | 'history' | 'url' | 'search' | 'bang';
  title: string;
  subtitle: string;
  url: string;
  tabId?: string;
  badge?: string;
}

export interface BlockedItemRecord {
  url: string;
  domain: string;
  resourceType: string;
  timestamp: number;
}

export interface ShieldStats {
  totalBlocked: number;
  sessionBlocked: number;
  activeTabBlocked: number;
  activeTabEnabled: boolean;
  activeTabDomain: string;
  recentBlocked: BlockedItemRecord[];
  customRulesForSite: CustomCosmeticRule[];
  engineReady: boolean;
  engineBackend: 'rust-flatbuffers' | 'fallback-js';
  engineLoadMs: number;
  ruleCount: number;
  listsUpdatedAt: number | null;
  activeLists: string[];
}

export interface EcoStats {
  totalMemoryMB: number;
  shellMemoryMB: number;
  activeRendererCount: number;
  hibernatedTabCount: number;
  estimatedSavedMB: number;
}

export interface MediaSummary {
  tabId: string;
  title: string;
  domain: string;
  favicon: string | null;
  isPlaying: boolean;
  isMuted: boolean;
}

export interface BrowserSettings {
  themePreset: ThemePreset;
  colorMode: ColorMode;
  layoutMode: LayoutMode;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  locale: Locale;
  searchEngine: SearchEngineId;
  showBookmarksBar: boolean;
  ecoEnabled: boolean;
  ecoTimeoutMinutes: number;
  ecoProtectAudio: boolean;
  ecoProtectPinned: boolean;
  shieldEnabled: boolean;
  shieldStripUrlParams: boolean;
  shieldHttpsOnly: boolean;
  shieldBlockCookies: boolean;
  shieldYoutubeScriptlets: boolean;
  newTabWallpaper: NewTabWallpaper;
  newTabShowClock: boolean;
  newTabShowSpeedDial: boolean;
  newTabShowTelemetry: boolean;
  downloadPath: string;
  downloadAskWhereToSave: boolean;
}

export interface WebPanelItem {
  id: string;
  title: string;
  url: string;
  icon: 'message' | 'send' | 'sparkles' | 'music' | 'file-text' | 'globe';
  sortOrder?: number;
}

export interface BrowserSnapshot {
  isIncognito: boolean;
  appVersion: string;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  tabGroups: TabGroup[];
  tabs: TabState[];
  activeTabId: string | null;
  splitTabId: string | null;
  splitRatio: number;
  peek: PeekPreviewState;
  activeWebPanelId: string | null;
  webPanels: WebPanelItem[];
  settings: BrowserSettings;
  shield: ShieldStats;
  eco: EcoStats;
  media: MediaSummary | null;
  downloads: DownloadItemRecord[];
  activeDownloadsCount: number;
  extensions: ExtensionRecord[];
  pendingPermission: PendingPermissionRequest | null;
  pendingSaveCredential: Omit<PendingSaveCredential, 'password'> | null;
  findState: FindInPageState;
  widevine: WidevineStatus;
  bookmarksBarItems: BookmarkEntry[];
  isMaximized: boolean;
  isFullscreen: boolean;
}

export const DEFAULT_SETTINGS: BrowserSettings = {
  themePreset: 'adaptive-mica',
  colorMode: 'dark',
  layoutMode: 'vertical',
  sidebarCollapsed: false,
  sidebarWidth: 236,
  locale: 'vi',
  searchEngine: 'google',
  showBookmarksBar: false,
  ecoEnabled: true,
  ecoTimeoutMinutes: 12,
  ecoProtectAudio: true,
  ecoProtectPinned: true,
  shieldEnabled: true,
  shieldStripUrlParams: true,
  shieldHttpsOnly: true,
  shieldBlockCookies: true,
  shieldYoutubeScriptlets: true,
  newTabWallpaper: 'nordic-mist',
  newTabShowClock: true,
  newTabShowSpeedDial: true,
  newTabShowTelemetry: true,
  downloadPath: '',
  downloadAskWhereToSave: false,
};

export const DEFAULT_WEB_PANELS: WebPanelItem[] = [
  { id: 'panel-chatgpt', title: 'ChatGPT', url: 'https://chatgpt.com', icon: 'sparkles', sortOrder: 0 },
  { id: 'panel-messenger', title: 'Messenger', url: 'https://www.messenger.com', icon: 'message', sortOrder: 1 },
  { id: 'panel-telegram', title: 'Telegram', url: 'https://web.telegram.org', icon: 'send', sortOrder: 2 },
  { id: 'panel-notes', title: 'Ghi chú', url: 'min://notes', icon: 'file-text', sortOrder: 3 },
];
