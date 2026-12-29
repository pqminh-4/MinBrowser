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
export type FingerprintProtectionLevel = 'off' | 'standard' | 'strict';
export type AiProviderId = 'gemini' | 'chatgpt' | 'claude';

export type ToolbarActionId =
  | 'split-view'
  | 'translate'
  | 'reader'
  | 'smart-dark'
  | 'screenshot'
  | 'collections'
  | 'reading-list'
  | 'eco'
  | 'read-aloud'
  | 'qr'
  | 'pwa';

export type OverlayKind =
  | 'command'
  | 'omnibox'
  | 'tools'
  | 'shield'
  | 'eco'
  | 'site-info'
  | 'downloads'
  | 'tab-search'
  | 'task-manager'
  | 'qr'
  | 'collections'
  | 'reading-list'
  | 'profiles'
  | 'rename-workspace'
  | 'rename-group'
  | 'create-workspace'
  | 'add-web-panel'
  | 'edit-bookmark'
  | null;

export interface OverlayAnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface OverlayOpenRequest {
  kind: Exclude<OverlayKind, null>;
  anchor?: OverlayAnchorRect | null;
  initialQuery?: string;
  promptId?: string;
  promptValue?: string;
}

export interface TabHoverPreviewPayload {
  tabId: string;
  title: string;
  url: string;
  thumbnailDataUrl?: string | null;
  memoryKB: number;
  isHibernated: boolean;
  x: number;
  y: number;
  placement: 'right' | 'below';
}

export interface AiSidebarState {
  open: boolean;
  provider: AiProviderId;
  isLoading: boolean;
}

export interface CustomFilterListRecord {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  ruleCount: number;
  updatedAt: number | null;
}

export interface CustomNetworkRuleRecord {
  id: string;
  rule: string;
  enabled: boolean;
  createdAt: number;
}

export interface SiteInfoSnapshot {
  url: string;
  domain: string;
  origin: string;
  protocol: string;
  isSecure: boolean;
  isInternal: boolean;
  certificateIssuer: string | null;
  certificateValidTo: number | null;
  cookieCount: number;
  permissions: Array<{ permission: string; label: string; decision: SitePermissionDecision | 'ask' }>;
  isForgetful: boolean;
  isScriptsBlocked: boolean;
  isShieldEnabled: boolean;
  zoomFactor: number;
  isDarkMode: boolean;
}

export interface CollectionRecord {
  id: string;
  name: string;
  color: string;
  itemCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface CollectionItemRecord {
  id: string;
  collectionId: string;
  kind: 'page' | 'text' | 'note';
  title: string;
  url: string | null;
  textContent: string;
  note: string;
  sortOrder: number;
  createdAt: number;
}

export interface ReadingListItem {
  id: string;
  url: string;
  title: string;
  domain: string;
  favicon: string | null;
  isRead: boolean;
  addedAt: number;
  readAt: number | null;
}

export interface SiteSearchEngine {
  id: string;
  name: string;
  keyword: string;
  urlTemplate: string;
}

export interface InstalledPwaApp {
  id: string;
  name: string;
  url: string;
  domain: string;
  favicon: string | null;
  createdAt: number;
}

export interface ProfileRecord {
  id: string;
  name: string;
  avatarColor: string;
  avatarIcon: 'user' | 'briefcase' | 'sparkles' | 'code' | 'book' | 'globe';
  dataDir: string;
  isDefault: boolean;
  createdAt: number;
}

export interface TaskManagerRow {
  pid: number;
  type: string;
  title: string;
  url: string;
  tabId: string | null;
  cpuPercent: number;
  memoryMB: number;
  protected?: boolean;
}

export interface SafetyCheckReport {
  checkedAt: number;
  score: number;
  weakPasswords: Array<{ id: string; domain: string; username: string; reason: string }>;
  reusedPasswords: Array<{ domain: string; username: string; reuseCount: number }>;
  riskyExtensions: Array<{ id: string; name: string; reasons: string[] }>;
  shieldIssues: string[];
  totalVaultCount: number;
  totalExtensionsCount: number;
}

export interface RecentlyClosedTabItem {
  url: string;
  title: string;
  workspaceId: string;
  closedAt: number;
}

export const GROUP_COLOR_SWATCHES: ReadonlyArray<{ name: string; color: string }> = [
  { name: 'Sapphire Blue', color: '#5B9CF6' },
  { name: 'Botanical Emerald', color: '#34C79A' },
  { name: 'Warm Terracotta', color: '#E8925A' },
  { name: 'Berry Rose', color: '#E06D94' },
  { name: 'Signal Amber', color: '#F0B429' },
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
  isTranslated?: boolean;
  isReadAloudActive?: boolean;
  thumbnailDataUrl?: string | null;
  hasThumbnail?: boolean;
  httpStatusCode?: number | null;
}

export interface EcoUpdatePayload {
  eco: EcoStats;
  tabMemoryKB: Record<string, number>;
}

export interface OtaPlatformAsset {
  url: string;
  sha256: string;
  signature: string;
  sizeBytes?: number;
}

export interface OtaReleaseManifest {
  version: string;
  pubDate: string;
  notes: string;
  platforms: {
    'windows-x86_64'?: OtaPlatformAsset;
    'windows-x86_64-portable'?: OtaPlatformAsset;
  };
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error';
  currentVersion: string;
  latestVersion: string | null;
  releaseNotes: string;
  pubDate: string | null;
  progressPercent: number;
  downloadPath: string | null;
  verifiedEd25519: boolean;
  isPortable: boolean;
  error: string | null;
  checkedAt: number | null;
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

export type SyncTombstoneEntity =
  | 'bookmark'
  | 'speed_dial'
  | 'custom_cosmetic'
  | 'vault'
  | 'note'
  | 'collection'
  | 'reading_list';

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
  updatedAt?: number;
  faviconDataUrl?: string | null;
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
  updatedAt?: number;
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
  origin?: string;
  permission: string;
  label: string;
}

export interface SiteRulesOverview {
  shieldOverrides: Array<{ domain: string; enabled: boolean }>;
  customCosmetics: CustomCosmeticRule[];
  siteZooms: Array<{ domain: string; zoomFactor: number }>;
  siteDarkModes: string[];
  forgetfulSites: string[];
  scriptBlockedSites: string[];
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

export interface ExtensionPopupAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OmniboxSuggestion {
  id: string;
  kind: 'tab' | 'bookmark' | 'history' | 'url' | 'search' | 'suggest' | 'bang' | 'calc' | 'unit' | 'color';
  title: string;
  subtitle: string;
  url: string;
  tabId?: string;
  badge?: string;
  swatchColor?: string;
  copyValue?: string;
  searchQuery?: string;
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
  sidebarAutoHide: boolean;
  pinnedToolbarActions: ToolbarActionId[];
  showWebPanelRail: boolean;
  locale: Locale;
  searchEngine: SearchEngineId;
  searchSuggestEnabled: boolean;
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
  shieldFingerprintLevel: FingerprintProtectionLevel;
  shieldDebounceUrls: boolean;
  shieldGpcEnabled: boolean;
  shieldBlockThirdPartyCookies: boolean;
  shieldForgetfulGlobal: boolean;
  translateTargetLang: string;
  newTabWallpaper: NewTabWallpaper;
  newTabShowClock: boolean;
  newTabShowSpeedDial: boolean;
  newTabShowTelemetry: boolean;
  downloadPath: string;
  downloadAskWhereToSave: boolean;
  vaultRequireOsAuth: boolean;
  spellcheckLanguages: string[];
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
  isGuest: boolean;
  profileId: string;
  profileName: string;
  profileColor: string;
  appVersion: string;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  tabGroups: TabGroup[];
  tabs: TabState[];
  activeTabId: string | null;
  splitTabId: string | null;
  splitRatio: number;
  peek: PeekPreviewState;
  aiSidebar: AiSidebarState;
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
  readingListUnreadCount: number;
  collectionsCount: number;
  recentlyClosedTabs: RecentlyClosedTabItem[];
  isMaximized: boolean;
  isFullscreen: boolean;
}

export const DEFAULT_SETTINGS: BrowserSettings = {
  themePreset: 'adaptive-mica',
  colorMode: 'system',
  layoutMode: 'vertical',
  sidebarCollapsed: false,
  sidebarWidth: 244,
  sidebarAutoHide: false,
  pinnedToolbarActions: ['split-view'],
  showWebPanelRail: false,
  locale: 'vi',
  searchEngine: 'google',
  searchSuggestEnabled: true,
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
  shieldFingerprintLevel: 'standard',
  shieldDebounceUrls: true,
  shieldGpcEnabled: true,
  shieldBlockThirdPartyCookies: false,
  shieldForgetfulGlobal: false,
  translateTargetLang: 'vi',
  newTabWallpaper: 'nordic-mist',
  newTabShowClock: true,
  newTabShowSpeedDial: true,
  newTabShowTelemetry: true,
  downloadPath: '',
  downloadAskWhereToSave: false,
  vaultRequireOsAuth: true,
  spellcheckLanguages: ['vi', 'en-US'],
};

export const DEFAULT_WEB_PANELS: WebPanelItem[] = [
  { id: 'panel-chatgpt', title: 'ChatGPT', url: 'https://chatgpt.com', icon: 'sparkles', sortOrder: 0 },
  { id: 'panel-messenger', title: 'Messenger', url: 'https://www.messenger.com', icon: 'message', sortOrder: 1 },
  { id: 'panel-telegram', title: 'Telegram', url: 'https://web.telegram.org', icon: 'send', sortOrder: 2 },
  { id: 'panel-notes', title: 'Ghi chú', url: 'min://notes', icon: 'file-text', sortOrder: 3 },
];
