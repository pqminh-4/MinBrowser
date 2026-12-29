import { createMemo, createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import {
  AppWindow,
  BookMarked,
  BookOpen,
  Camera,
  Check,
  Cloud,
  Columns2,
  Cpu,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  Globe,
  HardDriveDownload,
  Languages,
  Layers,
  Palette,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  Sliders,
  SunMoon,
  Trash2,
  Volume2,
  Wifi,
  X,
} from 'lucide-solid';
import {
  normalizeVietnameseSearchText,
  type BrowserSettings,
  type ColorMode,
  type CustomFilterListRecord,
  type CustomNetworkRuleRecord,
  type DetectedBrowserProfile,
  type FingerprintProtectionLevel,
  type ImportResult,
  type InstalledPwaApp,
  type LayoutMode,
  type Locale,
  type NewTabWallpaper,
  type SafetyCheckReport,
  type SearchEngineId,
  type SitePermissionRule,
  type SiteRulesOverview,
  type SiteSearchEngine,
  type SyncBackendMode,
  type SyncConfig,
  type SyncRunResult,
  type ThemePreset,
  type ToolbarActionId,
  type UpdateState,
} from '@minbrowser/shared';
import {
  ConfirmDialog,
  CustomSelect,
  SearchField,
  SegmentedControl,
  ToggleSwitch,
  useToast,
} from '../shared/InternalComponents';
import { useInternalPage } from '../shared/useInternalPage';

const THEME_PRESETS: Array<{
  id: ThemePreset;
  dark: { shellBg: string; canvasBg: string; accent: string };
  light: { shellBg: string; canvasBg: string; accent: string };
}> = [
  {
    id: 'adaptive-mica',
    dark: { shellBg: '#1d2434', canvasBg: '#252e42', accent: '#5b9cf6' },
    light: { shellBg: '#ebf1fa', canvasBg: '#ffffff', accent: '#2563eb' },
  },
  {
    id: 'quiet-architectural',
    dark: { shellBg: '#1b2627', canvasBg: '#223032', accent: '#34c79a' },
    light: { shellBg: '#ecf5f2', canvasBg: '#ffffff', accent: '#0f8a65' },
  },
  {
    id: 'warm-editorial',
    dark: { shellBg: '#26201c', canvasBg: '#302822', accent: '#e8925a' },
    light: { shellBg: '#f5ede3', canvasBg: '#ffffff', accent: '#c46224' },
  },
  {
    id: 'swiss-industrial',
    dark: { shellBg: '#242422', canvasBg: '#2e2e2b', accent: '#f25c3b' },
    light: { shellBg: '#f1f1ed', canvasBg: '#ffffff', accent: '#d94321' },
  },
];

type SettingsSectionId =
  | 'appearance'
  | 'privacyShield'
  | 'eco'
  | 'syncImport'
  | 'appsSearch'
  | 'general';

type PrivacySubTab = 'shield' | 'rules' | 'safetyData';

export const SettingsApp: Component = () => {
  const [activeSection, setActiveSection] = createSignal<SettingsSectionId>('appearance');
  const [privacyTab, setPrivacyTab] = createSignal<PrivacySubTab>('shield');
  const [searchQuery, setSearchQuery] = createSignal('');
  const [updatingFilters, setUpdatingFilters] = createSignal(false);
  const [permissions, setPermissions] = createSignal<SitePermissionRule[]>([]);
  const [siteRules, setSiteRules] = createSignal<SiteRulesOverview>({
    shieldOverrides: [],
    customCosmetics: [],
    siteZooms: [],
    siteDarkModes: [],
    forgetfulSites: [],
    scriptBlockedSites: [],
  });
  const [customLists, setCustomLists] = createSignal<CustomFilterListRecord[]>([]);
  const [customRules, setCustomRules] = createSignal<CustomNetworkRuleRecord[]>([]);
  const [newListName, setNewListName] = createSignal('');
  const [newListUrl, setNewListUrl] = createSignal('');
  const [newRuleText, setNewRuleText] = createSignal('');

  const [siteSearchEngines, setSiteSearchEngines] = createSignal<SiteSearchEngine[]>([]);
  const [newSsKeyword, setNewSsKeyword] = createSignal('');
  const [newSsName, setNewSsName] = createSignal('');
  const [newSsUrl, setNewSsUrl] = createSignal('');

  const [installedApps, setInstalledApps] = createSignal<InstalledPwaApp[]>([]);
  const [safetyReport, setSafetyReport] = createSignal<SafetyCheckReport | null>(null);
  const [runningSafety, setRunningSafety] = createSignal(false);
  const [detectingBrowsers, setDetectingBrowsers] = createSignal(true);
  const [detectedBrowsers, setDetectedBrowsers] = createSignal<DetectedBrowserProfile[]>([]);
  const [importingId, setImportingId] = createSignal<string | null>(null);
  const [importResult, setImportResult] = createSignal<ImportResult | null>(null);

  const [syncConfig, setSyncConfig] = createSignal<SyncConfig | null>(null);
  const [syncPassphrase, setSyncPassphrase] = createSignal('');
  const [webdavUrl, setWebdavUrl] = createSignal('');
  const [webdavUser, setWebdavUser] = createSignal('');
  const [webdavPass, setWebdavPass] = createSignal('');
  const [syncing, setSyncing] = createSignal(false);
  const [testingWebdav, setTestingWebdav] = createSignal(false);
  const [syncResult, setSyncResult] = createSignal<SyncRunResult | null>(null);

  const [clearHistory, setClearHistory] = createSignal(false);
  const [clearCookies, setClearCookies] = createSignal(true);
  const [clearCache, setClearCache] = createSignal(true);
  const [clearStorage, setClearStorage] = createSignal(false);
  const [clearingData, setClearingData] = createSignal(false);
  const [confirmClearDataOpen, setConfirmClearDataOpen] = createSignal(false);
  const [confirmResetOpen, setConfirmResetOpen] = createSignal(false);
  const [updateState, setUpdateState] = createSignal<UpdateState | null>(null);

  const toast = useToast(3400);

  const refreshDynamicLists = () => {
    void api.listPermissions().then(setPermissions).catch(() => {});
    void api.listSiteRules().then(setSiteRules).catch(() => {});
    void api.listCustomFilterLists().then(setCustomLists).catch(() => {});
    void api.listCustomNetworkRules().then(setCustomRules).catch(() => {});
    void api.listSiteSearchEngines().then(setSiteSearchEngines).catch(() => {});
    void api.listInstalledPwaApps().then(setInstalledApps).catch(() => {});
  };

  // Do NOT re-run 6 SQLite queries on every STATE_UPDATED broadcast; refresh on mount, focus, and mutations
  const { api, snapshot, settings, dict, numLocale, resolvedMode } = useInternalPage((d) => d.settings.title);

  onMount(() => {
    refreshDynamicLists();

    if (window.location.hash === '#clear-data') {
      setActiveSection('privacyShield');
      setTimeout(() => {
        document.getElementById('clear-data-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }

    const onFocus = () => refreshDynamicLists();
    window.addEventListener('focus', onFocus);

    void api.getUpdateState().then(setUpdateState).catch(() => {});
    const offUpdate = api.onUpdateStateChanged((next) => setUpdateState(next));

    setDetectingBrowsers(true);
    void api
      .detectBrowsers()
      .then(setDetectedBrowsers)
      .catch(() => setDetectedBrowsers([]))
      .finally(() => setDetectingBrowsers(false));

    void api
      .getSyncConfig()
      .then((cfg) => {
        if (cfg) {
          setSyncConfig(cfg);
          setWebdavUrl(cfg.webdavUrl);
          setWebdavUser(cfg.webdavUsername);
        }
      })
      .catch(() => {});

    onCleanup(() => {
      window.removeEventListener('focus', onFocus);
      offUpdate();
    });
  });

  const patch = (p: Partial<BrowserSettings>) => {
    void api.updateSettings(p).catch(() => toast.show(dict().common.actionFailed, 'error'));
  };

  const togglePinnedAction = (id: ToolbarActionId) => {
    const cur = settings().pinnedToolbarActions ?? ['split-view'];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    patch({ pinnedToolbarActions: next });
  };

  const presetLabel = (id: ThemePreset) => {
    const s = dict().settings;
    switch (id) {
      case 'adaptive-mica': return s.themeAdaptiveMica;
      case 'quiet-architectural': return s.themeQuietArch;
      case 'warm-editorial': return s.themeWarmEditorial;
      case 'swiss-industrial': return s.themeSwissIndustrial;
    }
  };

  const pinnableTools = createMemo<Array<{ id: ToolbarActionId; label: string; icon: () => any }>>(() => {
    const isVi = settings().locale === 'vi';
    return [
      { id: 'split-view', label: 'Split View', icon: () => <Columns2 size={13} /> },
      { id: 'translate', label: isVi ? 'Dịch trang' : 'Translate', icon: () => <Languages size={13} /> },
      { id: 'reader', label: 'Reader', icon: () => <BookOpen size={13} /> },
      { id: 'smart-dark', label: 'Smart Dark', icon: () => <SunMoon size={13} /> },
      { id: 'read-aloud', label: isVi ? 'Đọc to' : 'Read Aloud', icon: () => <Volume2 size={13} /> },
      { id: 'screenshot', label: isVi ? 'Chụp ảnh' : 'Screenshot', icon: () => <Camera size={13} /> },
      { id: 'collections', label: dict().collections.title.split(' (')[0], icon: () => <Layers size={13} /> },
      { id: 'reading-list', label: dict().readingList.title, icon: () => <BookMarked size={13} /> },
      { id: 'eco', label: 'Eco RAM', icon: () => <Cpu size={13} /> },
      { id: 'qr', label: 'QR Code', icon: () => <QrCode size={13} /> },
      { id: 'pwa', label: isVi ? 'Cài App' : 'Install App', icon: () => <AppWindow size={13} /> },
    ];
  });

  const formatSyncError = (res: SyncRunResult): string => {
    const sy = dict().sync;
    switch (res.errorCode) {
      case 'disabled': return sy.errDisabled;
      case 'passphrase_short': return sy.errPassphraseShort;
      case 'folder_missing': return sy.errFolderMissing;
      case 'webdav_url_missing': return sy.errWebdavUrlMissing;
      case 'webdav_url_invalid': return sy.errWebdavUrlInvalid;
      case 'webdav_timeout': return sy.errWebdavTimeout;
      case 'decrypt_failed': return sy.errDecryptFailed;
      default: return res.error || dict().common.actionFailed;
    }
  };

  const handleUpdateFilters = async () => {
    setUpdatingFilters(true);
    try {
      const res = await api.updateShieldFilters();
      toast.show(res?.updated ? dict().shield.updateOk : dict().shield.updateFail, res?.updated ? 'info' : 'error');
    } catch {
      toast.show(dict().shield.updateFail, 'error');
    } finally {
      setUpdatingFilters(false);
    }
  };

  const handleSleepNow = async () => {
    try {
      const count = await api.hibernateAllInactive();
      toast.show(`${dict().eco.sleptTabsMsg} ${count} ${dict().eco.tabsUnit}`);
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    }
  };

  const handleImport = async (profileId: string) => {
    setImportingId(profileId);
    setImportResult(null);
    try {
      const res = await api.importFromBrowser(profileId);
      setImportResult(res);
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    } finally {
      setImportingId(null);
    }
  };

  const saveSyncFormToBackend = async (): Promise<boolean> => {
    const pass = syncPassphrase();
    if (pass.length > 0 && pass.length < 6) {
      toast.show(dict().sync.errPassphraseShort, 'error');
      return false;
    }
    const updated = await api.updateSyncConfig({
      webdavUrl: webdavUrl().trim(),
      webdavUsername: webdavUser().trim(),
      webdavPassword: webdavPass() || undefined,
      passphrase: pass.length >= 6 ? pass : undefined,
    });
    if (updated) {
      setSyncConfig(updated);
      if (pass.length >= 6) setSyncPassphrase('');
      if (webdavPass()) setWebdavPass('');
    }
    return true;
  };

  const handleSaveSyncConfig = async () => {
    try {
      const ok = await saveSyncFormToBackend();
      if (ok) toast.show(dict().sync.configSaved);
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    }
  };

  const handleTestWebdav = async () => {
    setTestingWebdav(true);
    try {
      const res = await api.testSyncWebdav({
        webdavUrl: webdavUrl().trim(),
        webdavUsername: webdavUser().trim(),
        webdavPassword: webdavPass() || undefined,
      });
      toast.show(
        res.ok ? dict().sync.testOk : `${dict().sync.testFail}${res.error ? `: ${res.error}` : ''}`,
        res.ok ? 'info' : 'error',
      );
    } catch {
      toast.show(dict().sync.testFail, 'error');
    } finally {
      setTestingWebdav(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const ok = await saveSyncFormToBackend();
      if (!ok) return;
      const res = await api.runSyncNow();
      setSyncResult(res);
      const cfg = await api.getSyncConfig();
      if (cfg) setSyncConfig(cfg);
      refreshDynamicLists();
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleClearBrowsingData = async () => {
    if (!clearHistory() && !clearCookies() && !clearCache() && !clearStorage()) return;
    setClearingData(true);
    try {
      await api.clearBrowsingData({
        history: clearHistory(),
        cookies: clearCookies(),
        cache: clearCache(),
        storage: clearStorage(),
      });
      toast.show(dict().settings.clearDataDone);
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    } finally {
      setClearingData(false);
    }
  };

  const handleResetAll = async () => {
    setConfirmResetOpen(false);
    await api.resetSettings();
    toast.show(dict().common.reset);
  };

  // Consolidated 6 clear, logical navigation groups with semantic color badges
  const navItems = createMemo(() => {
    const s = dict().settings;
    return [
      {
        id: 'appearance' as const,
        label: s.navAppearance,
        icon: <Palette size={13} />,
        tint: 'var(--tint-blue)',
        tintBg: 'var(--tint-blue-bg)',
        keywords:
          'theme mica dark light layout toolbar pin rail bookmarks wallpaper clock speed dial giao dien mau sang toi bo cuc thanh cong cu ghim dau trang hinh nen dong ho loi tat thu gon thanh ben',
      },
      {
        id: 'privacyShield' as const,
        label: s.navPrivacyShield,
        icon: <Shield size={13} />,
        tint: 'var(--tint-emerald)',
        tintBg: 'var(--tint-emerald-bg)',
        keywords:
          'adblock shield tracker utm https cookie youtube filter fingerprint debounce gpc forgetful custom rule zoom permission widevine drm safety check clear data cache storage history password windows hello pin quang cao chan theo doi khien chan la chan bo loc dau van tay quyen xoa du lieu lich su mat khau bao mat an toan',
      },
      {
        id: 'eco' as const,
        label: s.navEco,
        icon: <Cpu size={13} />,
        tint: 'var(--tint-amber)',
        tintBg: 'var(--tint-amber-bg)',
        keywords:
          'ram memory eco hibernate sleep audio pinned timeout hieu nang bo nho ngu dong tiet kiem am thanh ghim thoi gian cho',
      },
      {
        id: 'syncImport' as const,
        label: s.navSyncImport,
        icon: <Cloud size={13} />,
        tint: 'var(--tint-sky)',
        tintBg: 'var(--tint-sky-bg)',
        keywords:
          'sync e2ee webdav onedrive drive vault passphrase import chrome edge brave bookmarks history dong bo ma hoa du lieu nhap trinh duyet dau trang lich su kho mat khau',
      },
      {
        id: 'appsSearch' as const,
        label: s.navAppsSearch,
        icon: <AppWindow size={13} />,
        tint: 'var(--tint-coral)',
        tintBg: 'var(--tint-coral-bg)',
        keywords:
          'pwa app install search engine suggest site search keyword shortcut ung dung cai dat tim kiem goi y tu khoa',
      },
      {
        id: 'general' as const,
        label: s.navGeneral,
        icon: <Globe size={13} />,
        tint: 'var(--tint-rose)',
        tintBg: 'var(--tint-rose-bg)',
        keywords:
          'language locale translate download folder ask reset version update ota spellcheck ngon ngu dich trang tai xuong thu muc dat lai phien ban cap nhat chinh ta',
      },
    ];
  });

  const isSearching = () => searchQuery().trim().length > 0;

  const showSection = (id: SettingsSectionId): boolean => {
    const q = normalizeVietnameseSearchText(searchQuery().trim());
    if (!q) return activeSection() === id;
    const item = navItems().find((n) => n.id === id);
    if (!item) return false;
    return (
      normalizeVietnameseSearchText(item.label).includes(q) ||
      normalizeVietnameseSearchText(item.keywords).includes(q)
    );
  };

  const showPrivacyBlock = (tab: PrivacySubTab) => isSearching() || privacyTab() === tab;

  return (
    <div class="page-shell">
      <div class="page-container wide">
        <div class="page-header">
          <div>
            <h1>{dict().settings.title}</h1>
            <p>{dict().settings.subtitle}</p>
          </div>
          <SearchField
            width="270px"
            placeholder={dict().settings.searchPlaceholder}
            value={searchQuery()}
            onInput={setSearchQuery}
          />
        </div>

        <Show when={toast.message()}>
          <div class="banner-box" classList={{ error: toast.kind() === 'error', info: toast.kind() === 'info' }}>
            <span>{toast.message()}</span>
            <button class="ghost-icon-btn" onClick={toast.clear}>
              <X size={13} />
            </button>
          </div>
        </Show>

        <div class="settings-layout">
          <nav class="settings-nav">
            <For each={navItems()}>
              {(item) => (
                <button
                  class="settings-nav-btn"
                  classList={{ active: !isSearching() && activeSection() === item.id }}
                  onClick={() => {
                    setSearchQuery('');
                    setActiveSection(item.id);
                  }}
                >
                  <span class="settings-nav-icon" style={{ color: item.tint, background: item.tintBg }}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </button>
              )}
            </For>
          </nav>

          <div class="settings-content">
            {/* 1. Appearance & Toolbar */}
            <Show when={showSection('appearance')}>
              <section class="section-block">
                <div class="section-title">
                  <Palette size={15} color="var(--accent)" />
                  <span>{dict().settings.themePreset}</span>
                </div>

                <div class="theme-grid">
                  <For each={THEME_PRESETS}>
                    {(preset) => {
                      const pal = () =>
                        resolvedMode() === 'light'
                          ? preset.light
                          : preset.dark;
                      return (
                        <button
                          class="theme-option"
                          classList={{ selected: settings().themePreset === preset.id }}
                          onClick={() => patch({ themePreset: preset.id })}
                        >
                          <div class="theme-mini-win" style={{ background: pal().shellBg }}>
                            <div class="theme-mini-side" style={{ background: 'rgba(128,128,128,0.12)' }}>
                              <span class="theme-mini-bar" style={{ background: pal().accent }} />
                              <span class="theme-mini-bar muted" style={{ background: pal().accent }} />
                              <span class="theme-mini-bar muted" style={{ background: pal().accent }} />
                            </div>
                            <div class="theme-mini-canvas" style={{ background: pal().canvasBg }} />
                          </div>
                          <div class="theme-option-name">
                            <span>{presetLabel(preset.id).split(' (')[0]}</span>
                            <Show when={settings().themePreset === preset.id}>
                              <Check size={13} color="var(--accent)" />
                            </Show>
                          </div>
                        </button>
                      );
                    }}
                  </For>
                </div>

                <div class="hairline-group">
                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.colorMode}</div>
                    <SegmentedControl<ColorMode>
                      value={settings().colorMode}
                      options={[
                        { value: 'system', label: dict().settings.system.split(' (')[0] },
                        { value: 'dark', label: dict().settings.dark.split(' (')[0] },
                        { value: 'light', label: dict().settings.light.split(' (')[0] },
                      ]}
                      onChange={(v) => patch({ colorMode: v })}
                    />
                  </div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.layoutMode}</div>
                    <SegmentedControl<LayoutMode>
                      value={settings().layoutMode}
                      options={[
                        { value: 'vertical', label: dict().settings.layoutVertical.split(' (')[0] },
                        { value: 'horizontal', label: dict().settings.layoutHorizontal.split(' (')[0] },
                      ]}
                      onChange={(v) => patch({ layoutMode: v })}
                    />
                  </div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.sidebarAutoHide}</div>
                    <ToggleSwitch
                      checked={settings().sidebarAutoHide}
                      onToggle={() => patch({ sidebarAutoHide: !settings().sidebarAutoHide })}
                    />
                  </div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.showWebPanelRail}</div>
                    <ToggleSwitch
                      checked={Boolean(settings().showWebPanelRail)}
                      onToggle={() => patch({ showWebPanelRail: !settings().showWebPanelRail })}
                    />
                  </div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.showBookmarksBar}</div>
                    <ToggleSwitch
                      checked={settings().showBookmarksBar}
                      onToggle={() => patch({ showBookmarksBar: !settings().showBookmarksBar })}
                    />
                  </div>
                </div>

                {/* Customizable Pinned Toolbar Actions */}
                <div class="hairline-group">
                  <div class="setting-row">
                    <div>
                      <div class="setting-label">{dict().settings.pinnedToolbarTitle}</div>
                      <div class="setting-desc">{dict().settings.pinnedToolbarDesc}</div>
                    </div>
                  </div>
                  <div class="pin-tools-grid">
                    <For each={pinnableTools()}>
                      {(tool) => {
                        const isPinned = () => (settings().pinnedToolbarActions ?? ['split-view']).includes(tool.id);
                        return (
                          <button
                            type="button"
                            class="pin-tool-pill"
                            classList={{ active: isPinned() }}
                            onClick={() => togglePinnedAction(tool.id)}
                          >
                            {tool.icon()}
                            <span>{tool.label}</span>
                            <Show when={isPinned()}>
                              <Check size={12} />
                            </Show>
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </div>

                {/* New Tab Studio Options */}
                <div class="hairline-group">
                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.wallpaper}</div>
                    <SegmentedControl<NewTabWallpaper>
                      value={settings().newTabWallpaper}
                      options={[
                        { value: 'nordic-mist', label: dict().settings.wallpaperNordic.split(' (')[0] },
                        { value: 'matte', label: dict().settings.wallpaperMatte.split(' (')[0] },
                        { value: 'subtle-grain', label: dict().settings.wallpaperGrain.split(' (')[0] },
                      ]}
                      onChange={(v) => patch({ newTabWallpaper: v })}
                    />
                  </div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.newTabShowClock}</div>
                    <ToggleSwitch
                      checked={settings().newTabShowClock}
                      onToggle={() => patch({ newTabShowClock: !settings().newTabShowClock })}
                    />
                  </div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.newTabShowSpeedDial}</div>
                    <ToggleSwitch
                      checked={settings().newTabShowSpeedDial}
                      onToggle={() => patch({ newTabShowSpeedDial: !settings().newTabShowSpeedDial })}
                    />
                  </div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.newTabShowTelemetry}</div>
                    <ToggleSwitch
                      checked={settings().newTabShowTelemetry}
                      onToggle={() => patch({ newTabShowTelemetry: !settings().newTabShowTelemetry })}
                    />
                  </div>
                </div>
              </section>
            </Show>

            {/* 2. Shield, Site Rules, Permissions, Safety Check & Clear Data */}
            <Show when={showSection('privacyShield')}>
              <section class="section-block">
                <Show when={!isSearching()}>
                  <div class="section-header-row">
                    <SegmentedControl<PrivacySubTab>
                      value={privacyTab()}
                      options={[
                        { value: 'shield', label: dict().settings.navShield, icon: <Shield size={13} /> },
                        { value: 'rules', label: dict().settings.navSiteRules, icon: <Sliders size={13} /> },
                        { value: 'safetyData', label: dict().settings.navSafety.split(' (')[0], icon: <ShieldCheck size={13} /> },
                      ]}
                      onChange={setPrivacyTab}
                    />
                  </div>
                </Show>

                {/* Subtab A: Shield & Custom Filters */}
                <Show when={showPrivacyBlock('shield')}>
                  <div class="section-header-row">
                    <div>
                      <div class="section-title">
                        <Shield size={15} color="var(--accent)" />
                        <span>{dict().settings.navShield}</span>
                      </div>
                      <Show when={snapshot()}>
                        {(snap) => (
                          <div class="setting-desc tabular">
                            {snap().shield.engineBackend === 'rust-flatbuffers'
                              ? dict().shield.engineRust
                              : dict().shield.engineFallback}{' '}
                            · {snap().shield.ruleCount.toLocaleString(numLocale())} {dict().shield.rulesLoaded}
                          </div>
                        )}
                      </Show>
                    </div>
                    <button class="chip-btn" onClick={handleUpdateFilters} disabled={updatingFilters()}>
                      <RefreshCw size={13} />
                      <span>{updatingFilters() ? dict().shield.updating : dict().shield.updateFilters}</span>
                    </button>
                  </div>

                  <div class="hairline-group">
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.shieldEnable}</div>
                      <ToggleSwitch checked={settings().shieldEnabled} onToggle={() => patch({ shieldEnabled: !settings().shieldEnabled })} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.shieldFingerprint}</div>
                      <CustomSelect<FingerprintProtectionLevel>
                        value={settings().shieldFingerprintLevel}
                        options={[
                          { value: 'off', label: dict().settings.shieldFingerprintOff },
                          { value: 'standard', label: dict().settings.shieldFingerprintStandard },
                          { value: 'strict', label: dict().settings.shieldFingerprintStrict },
                        ]}
                        onChange={(v) => patch({ shieldFingerprintLevel: v })}
                        style={{ 'min-width': '220px' }}
                      />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.shieldStripUrl}</div>
                      <ToggleSwitch checked={settings().shieldStripUrlParams} onToggle={() => patch({ shieldStripUrlParams: !settings().shieldStripUrlParams })} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.shieldHttpsOnly}</div>
                      <ToggleSwitch checked={settings().shieldHttpsOnly} onToggle={() => patch({ shieldHttpsOnly: !settings().shieldHttpsOnly })} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.shieldCookies}</div>
                      <ToggleSwitch checked={settings().shieldBlockCookies} onToggle={() => patch({ shieldBlockCookies: !settings().shieldBlockCookies })} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.shieldYoutube}</div>
                      <ToggleSwitch checked={settings().shieldYoutubeScriptlets} onToggle={() => patch({ shieldYoutubeScriptlets: !settings().shieldYoutubeScriptlets })} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.shieldDebounce}</div>
                      <ToggleSwitch checked={settings().shieldDebounceUrls} onToggle={() => patch({ shieldDebounceUrls: !settings().shieldDebounceUrls })} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.shieldGpc}</div>
                      <ToggleSwitch checked={settings().shieldGpcEnabled} onToggle={() => patch({ shieldGpcEnabled: !settings().shieldGpcEnabled })} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.shieldBlock3pCookies}</div>
                      <ToggleSwitch checked={settings().shieldBlockThirdPartyCookies} onToggle={() => patch({ shieldBlockThirdPartyCookies: !settings().shieldBlockThirdPartyCookies })} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.shieldForgetfulGlobal}</div>
                      <ToggleSwitch checked={settings().shieldForgetfulGlobal} onToggle={() => patch({ shieldForgetfulGlobal: !settings().shieldForgetfulGlobal })} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.vaultRequireOsAuth}</div>
                      <ToggleSwitch
                        checked={settings().vaultRequireOsAuth ?? true}
                        onToggle={() => patch({ vaultRequireOsAuth: !(settings().vaultRequireOsAuth ?? true) })}
                      />
                    </div>
                  </div>

                  {/* Custom Filter Lists & Manual Rules */}
                  <div class="card-section">
                    <div class="section-title">{dict().settings.customFiltersTitle}</div>
                    <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
                      <input
                        class="text-input"
                        style={{ flex: '1 1 140px' }}
                        placeholder={dict().settings.customFiltersNamePlaceholder}
                        value={newListName()}
                        onInput={(e) => setNewListName(e.currentTarget.value)}
                      />
                      <input
                        class="text-input"
                        style={{ flex: '2 1 220px' }}
                        placeholder={dict().settings.customFiltersUrlPlaceholder}
                        value={newListUrl()}
                        onInput={(e) => setNewListUrl(e.currentTarget.value)}
                      />
                      <button
                        class="action-btn"
                        style={{ height: '34px' }}
                        onClick={async () => {
                          if (!newListUrl().trim()) return;
                          setCustomLists(await api.addCustomFilterList({ name: newListName(), url: newListUrl() }));
                          setNewListName('');
                          setNewListUrl('');
                        }}
                      >
                        <Plus size={13} />
                        <span>{dict().settings.customFiltersAddList}</span>
                      </button>
                    </div>

                    <For each={customLists()}>
                      {(item) => (
                        <div class="setting-row">
                          <div style={{ 'min-width': 0 }}>
                            <div class="setting-label">{item.name}</div>
                            <div class="setting-desc tabular">
                              {item.url} {item.ruleCount > 0 ? `· ${item.ruleCount.toLocaleString(numLocale())} rules` : ''}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '8px', 'align-items': 'center' }}>
                            <ToggleSwitch
                              checked={item.enabled}
                              onToggle={async () => setCustomLists(await api.toggleCustomFilterList(item.id))}
                            />
                            <button
                              class="ghost-icon-btn"
                              onClick={async () => setCustomLists(await api.removeCustomFilterList(item.id))}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      )}
                    </For>

                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        class="text-input"
                        style={{ flex: 1 }}
                        placeholder={dict().settings.customFiltersRulePlaceholder}
                        value={newRuleText()}
                        onInput={(e) => setNewRuleText(e.currentTarget.value)}
                      />
                      <button
                        class="chip-btn"
                        style={{ height: '34px' }}
                        onClick={async () => {
                          if (!newRuleText().trim()) return;
                          setCustomRules(await api.addCustomNetworkRule(newRuleText()));
                          setNewRuleText('');
                        }}
                      >
                        <Plus size={13} />
                        <span>{dict().settings.customFiltersAddRule}</span>
                      </button>
                    </div>

                    <For each={customRules()}>
                      {(r) => (
                        <div class="setting-row">
                          <span class="tabular selectable">{r.rule}</span>
                          <button
                            class="ghost-icon-btn"
                            onClick={async () => setCustomRules(await api.removeCustomNetworkRule(r.id))}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </For>

                    <Show when={customLists().length === 0 && customRules().length === 0}>
                      <div class="setting-desc">{dict().settings.customFiltersEmpty}</div>
                    </Show>
                  </div>
                </Show>

                {/* Subtab B: Site Exceptions, Permissions & Widevine DRM */}
                <Show when={showPrivacyBlock('rules')}>
                  <div class="card-section">
                    <div class="section-title">
                      <Sliders size={15} color="var(--accent)" />
                      <span>{dict().settings.navSiteRules}</span>
                    </div>

                    <div>
                      <div class="ui-group-label">{dict().settings.siteRulesShield}</div>
                      <Show
                        when={siteRules().shieldOverrides.length > 0}
                        fallback={<div class="setting-desc">{dict().settings.siteRulesEmpty}</div>}
                      >
                        <For each={siteRules().shieldOverrides}>
                          {(ov) => (
                            <div class="setting-row">
                              <span class="tabular">
                                {ov.domain} <span class="badge-pill">{ov.enabled ? dict().extensions.enabled : dict().extensions.disabled}</span>
                              </span>
                              <button class="chip-btn" onClick={() => void api.removeShieldOverride(ov.domain).then(setSiteRules)}>
                                <Trash2 size={12} />
                                <span>{dict().common.delete}</span>
                              </button>
                            </div>
                          )}
                        </For>
                      </Show>
                    </div>

                    <div>
                      <div class="ui-group-label">{dict().settings.siteRulesCosmetics}</div>
                      <Show
                        when={siteRules().customCosmetics.length > 0}
                        fallback={<div class="setting-desc">{dict().settings.siteRulesEmpty}</div>}
                      >
                        <For each={siteRules().customCosmetics}>
                          {(rule) => (
                            <div class="setting-row">
                              <span class="tabular selectable" style={{ overflow: 'hidden', 'text-overflow': 'ellipsis' }}>
                                <strong>{rule.domain}</strong> · {rule.selector}
                              </span>
                              <button class="chip-btn" onClick={() => void api.deleteCustomSelector(rule.id).then(refreshDynamicLists)}>
                                <Trash2 size={12} />
                                <span>{dict().common.delete}</span>
                              </button>
                            </div>
                          )}
                        </For>
                      </Show>
                    </div>

                    <div>
                      <div class="ui-group-label">{dict().settings.siteRulesZoom}</div>
                      <Show
                        when={siteRules().siteZooms.length > 0}
                        fallback={<div class="setting-desc">{dict().settings.siteRulesEmpty}</div>}
                      >
                        <For each={siteRules().siteZooms}>
                          {(z) => (
                            <div class="setting-row">
                              <span class="tabular">{z.domain} · {Math.round(z.zoomFactor * 100)}%</span>
                              <button class="chip-btn" onClick={() => void api.resetSiteZoom(z.domain).then(setSiteRules)}>
                                {dict().common.reset}
                              </button>
                            </div>
                          )}
                        </For>
                      </Show>
                    </div>

                    <div>
                      <div class="ui-group-label">{dict().settings.siteRulesDark}</div>
                      <Show
                        when={siteRules().siteDarkModes.length > 0}
                        fallback={<div class="setting-desc">{dict().settings.siteRulesEmpty}</div>}
                      >
                        <For each={siteRules().siteDarkModes}>
                          {(dom) => (
                            <div class="setting-row">
                              <span class="tabular">{dom}</span>
                              <button class="chip-btn" onClick={() => void api.removeSiteDarkMode(dom).then(setSiteRules)}>
                                <Trash2 size={12} />
                                <span>{dict().common.delete}</span>
                              </button>
                            </div>
                          )}
                        </For>
                      </Show>
                    </div>

                    <div>
                      <div class="ui-group-label">{dict().settings.siteRulesForgetful}</div>
                      <Show
                        when={siteRules().forgetfulSites.length > 0}
                        fallback={<div class="setting-desc">{dict().settings.siteRulesEmpty}</div>}
                      >
                        <For each={siteRules().forgetfulSites}>
                          {(dom) => (
                            <div class="setting-row">
                              <span class="tabular">{dom}</span>
                              <button
                                class="chip-btn"
                                onClick={async () => {
                                  await api.toggleSiteForgetfulForDomain(dom);
                                  refreshDynamicLists();
                                }}
                              >
                                <Trash2 size={12} />
                                <span>{dict().common.delete}</span>
                              </button>
                            </div>
                          )}
                        </For>
                      </Show>
                    </div>

                    <div>
                      <div class="ui-group-label">{dict().settings.siteRulesScripts}</div>
                      <Show
                        when={siteRules().scriptBlockedSites.length > 0}
                        fallback={<div class="setting-desc">{dict().settings.siteRulesEmpty}</div>}
                      >
                        <For each={siteRules().scriptBlockedSites}>
                          {(dom) => (
                            <div class="setting-row">
                              <span class="tabular">{dom}</span>
                              <button
                                class="chip-btn"
                                onClick={async () => {
                                  await api.toggleSiteScriptsForDomain(dom);
                                  refreshDynamicLists();
                                }}
                              >
                                <Trash2 size={12} />
                                <span>{dict().common.delete}</span>
                              </button>
                            </div>
                          )}
                        </For>
                      </Show>
                    </div>
                  </div>

                  {/* Site Permissions & Widevine DRM */}
                  <div class="hairline-group">
                    <div class="setting-row">
                      <div>
                        <div class="setting-label" style={{ display: 'flex', 'align-items': 'center', gap: '7px' }}>
                          <Film size={14} color="var(--accent)" />
                          <span>{dict().drm.title}</span>
                        </div>
                        <div class="setting-desc tabular">
                          {snapshot()?.widevine.ready
                            ? `${dict().drm.ready} (${snapshot()?.widevine.version ?? ''})`
                            : dict().drm.stockNotice}
                        </div>
                      </div>
                    </div>

                    <Show
                      when={permissions().length > 0}
                      fallback={
                        <div class="setting-row">
                          <div class="setting-desc">{dict().permissions.empty}</div>
                        </div>
                      }
                    >
                      <For each={permissions()}>
                        {(rule) => (
                          <div class="setting-row">
                            <div>
                              <div class="setting-label">{rule.domain}</div>
                              <div class="setting-desc tabular">
                                {rule.permission} · {rule.decision === 'allow' ? dict().permissions.allowLabel : dict().permissions.denyLabel}
                              </div>
                            </div>
                            <button
                              class="chip-btn"
                              onClick={async () => setPermissions(await api.revokePermission(rule.domain, rule.permission))}
                            >
                              <Trash2 size={12} />
                              <span>{dict().permissions.revoke}</span>
                            </button>
                          </div>
                        )}
                      </For>
                    </Show>
                  </div>
                </Show>

                {/* Subtab C: Safety Check & Clear Browsing Data */}
                <Show when={showPrivacyBlock('safetyData')}>
                  <div class="card-section">
                    <div class="section-header-row">
                      <div>
                        <div class="section-title">
                          <ShieldCheck size={15} color="var(--accent)" />
                          <span>{dict().safetyCheck.title}</span>
                        </div>
                        <div class="setting-desc">{dict().safetyCheck.subtitle}</div>
                      </div>
                      <button
                        class="action-btn"
                        disabled={runningSafety()}
                        onClick={async () => {
                          setRunningSafety(true);
                          try {
                            setSafetyReport(await api.runSafetyCheck());
                          } finally {
                            setRunningSafety(false);
                          }
                        }}
                      >
                        <RefreshCw size={13} />
                        <span>{dict().safetyCheck.runButton}</span>
                      </button>
                    </div>

                    <Show when={safetyReport()}>
                      {(rep) => (
                        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '12px' }}>
                          <div class="metrics-strip">
                            <div class="metric-card">
                              <div class="metric-val tabular" style={{ color: rep().score >= 80 ? 'var(--status-ok)' : 'var(--status-warn)' }}>
                                {rep().score}/100
                              </div>
                              <div class="metric-lbl">{dict().safetyCheck.scoreLabel}</div>
                            </div>
                            <div class="metric-card">
                              <div class="metric-val tabular">{rep().weakPasswords.length}</div>
                              <div class="metric-lbl">{dict().safetyCheck.weakPasswords}</div>
                            </div>
                            <div class="metric-card">
                              <div class="metric-val tabular">{rep().reusedPasswords.length}</div>
                              <div class="metric-lbl">{dict().safetyCheck.reusedPasswords}</div>
                            </div>
                            <div class="metric-card">
                              <div class="metric-val tabular">{rep().riskyExtensions.length}</div>
                              <div class="metric-lbl">{dict().safetyCheck.riskyExtensions}</div>
                            </div>
                          </div>

                          <Show
                            when={
                              rep().weakPasswords.length === 0 &&
                              rep().reusedPasswords.length === 0 &&
                              rep().riskyExtensions.length === 0 &&
                              rep().shieldIssues.length === 0
                            }
                          >
                            <div style={{ color: 'var(--status-ok)', 'font-size': '13px', 'font-weight': 500 }}>
                              {dict().safetyCheck.allGood}
                            </div>
                          </Show>

                          <Show when={rep().weakPasswords.length > 0}>
                            <For each={rep().weakPasswords}>
                              {(w) => (
                                <div class="setting-row">
                                  <span><strong>{w.domain}</strong> ({w.username}) — {w.reason}</span>
                                  <button class="chip-btn" onClick={() => void api.createTab('min://passwords')}>
                                    {dict().safetyCheck.openVault}
                                  </button>
                                </div>
                              )}
                            </For>
                          </Show>

                          <Show when={rep().reusedPasswords.length > 0}>
                            <For each={rep().reusedPasswords}>
                              {(r) => (
                                <div class="setting-row">
                                  <span>
                                    <strong>{r.domain}</strong> ({r.username}) — {r.reuseCount} {dict().safetyCheck.reusedCountUnit}
                                  </span>
                                  <button class="chip-btn" onClick={() => void api.createTab('min://passwords')}>
                                    {dict().safetyCheck.openVault}
                                  </button>
                                </div>
                              )}
                            </For>
                          </Show>

                          <Show when={rep().riskyExtensions.length > 0}>
                            <For each={rep().riskyExtensions}>
                              {(ex) => (
                                <div class="setting-row">
                                  <span><strong>{ex.name}</strong> — {ex.reasons.join(' · ')}</span>
                                  <button class="chip-btn" onClick={() => void api.createTab('min://extensions')}>
                                    {dict().safetyCheck.openExtensions}
                                  </button>
                                </div>
                              )}
                            </For>
                          </Show>

                          <Show when={rep().shieldIssues.length > 0}>
                            <For each={rep().shieldIssues}>
                              {(issue) => <div class="setting-desc">• {issue}</div>}
                            </For>
                          </Show>
                        </div>
                      )}
                    </Show>
                  </div>

                  {/* Clear Browsing Data */}
                  <div id="clear-data-section" class="hairline-group">
                    <div class="setting-row">
                      <div>
                        <div class="setting-label">{dict().settings.clearDataTitle}</div>
                        <div class="setting-desc">{dict().settings.clearDataDesc}</div>
                      </div>
                      <button
                        class="action-btn danger"
                        onClick={() => setConfirmClearDataOpen(true)}
                        disabled={clearingData() || (!clearHistory() && !clearCookies() && !clearCache() && !clearStorage())}
                      >
                        <Trash2 size={13} />
                        <span>{dict().settings.clearDataAction}</span>
                      </button>
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.clearDataHistory}</div>
                      <ToggleSwitch checked={clearHistory()} onToggle={() => setClearHistory(!clearHistory())} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.clearDataCookies}</div>
                      <ToggleSwitch checked={clearCookies()} onToggle={() => setClearCookies(!clearCookies())} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.clearDataCache}</div>
                      <ToggleSwitch checked={clearCache()} onToggle={() => setClearCache(!clearCache())} />
                    </div>
                    <div class="setting-row">
                      <div class="setting-label">{dict().settings.clearDataStorage}</div>
                      <ToggleSwitch checked={clearStorage()} onToggle={() => setClearStorage(!clearStorage())} />
                    </div>
                  </div>
                </Show>
              </section>
            </Show>

            {/* 3. Adaptive Eco Performance */}
            <Show when={showSection('eco')}>
              <section class="section-block">
                <div class="section-header-row">
                  <div class="section-title">
                    <Cpu size={15} color="var(--accent)" />
                    <span>{dict().settings.navEco}</span>
                  </div>
                  <button class="action-btn" onClick={() => void handleSleepNow()}>
                    <span>{dict().eco.sleepNow}</span>
                  </button>
                </div>

                <Show when={snapshot()}>
                  {(snap) => (
                    <div class="metrics-strip">
                      <div class="metric-card">
                        <div class="metric-val tabular">{snap().eco.totalMemoryMB} MB</div>
                        <div class="metric-lbl">{dict().eco.totalRam}</div>
                      </div>
                      <div class="metric-card">
                        <div class="metric-val tabular" style={{ color: 'var(--status-ok)' }}>
                          {snap().eco.estimatedSavedMB} MB
                        </div>
                        <div class="metric-lbl">{dict().eco.savedRam}</div>
                      </div>
                      <div class="metric-card">
                        <div class="metric-val tabular">{snap().eco.activeRendererCount}</div>
                        <div class="metric-lbl">{dict().eco.activeTabs}</div>
                      </div>
                      <div class="metric-card">
                        <div class="metric-val tabular">{snap().eco.hibernatedTabCount}</div>
                        <div class="metric-lbl">{dict().eco.sleepingTabs}</div>
                      </div>
                    </div>
                  )}
                </Show>

                <div class="hairline-group">
                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.ecoEnable}</div>
                    <ToggleSwitch checked={settings().ecoEnabled} onToggle={() => patch({ ecoEnabled: !settings().ecoEnabled })} />
                  </div>
                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.ecoTimeout}</div>
                    <SegmentedControl<string>
                      value={String(settings().ecoTimeoutMinutes)}
                      options={[
                        { value: '5', label: '5m' },
                        { value: '12', label: '12m' },
                        { value: '20', label: '20m' },
                        { value: '30', label: '30m' },
                        { value: '60', label: '60m' },
                      ]}
                      onChange={(v) => patch({ ecoTimeoutMinutes: Number(v) })}
                    />
                  </div>
                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.ecoProtectAudio}</div>
                    <ToggleSwitch checked={settings().ecoProtectAudio} onToggle={() => patch({ ecoProtectAudio: !settings().ecoProtectAudio })} />
                  </div>
                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.ecoProtectPinned}</div>
                    <ToggleSwitch checked={settings().ecoProtectPinned} onToggle={() => patch({ ecoProtectPinned: !settings().ecoProtectPinned })} />
                  </div>
                </div>
              </section>
            </Show>

            {/* 4. Data & E2EE Sync + Browser Importer */}
            <Show when={showSection('syncImport')}>
              <section class="section-block">
                <div class="card-section">
                  <div class="section-title">
                    <Cloud size={15} color="var(--accent)" />
                    <span>{dict().sync.title}</span>
                  </div>
                  <div class="setting-desc">{dict().sync.subtitle}</div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().sync.modeLabel}</div>
                    <SegmentedControl<SyncBackendMode>
                      value={syncConfig()?.mode ?? 'disabled'}
                      options={[
                        { value: 'disabled', label: dict().sync.modeDisabled.split(' (')[0] },
                        { value: 'local-folder', label: dict().sync.modeLocalFolderShort },
                        { value: 'webdav', label: 'WebDAV' },
                      ]}
                      onChange={async (mode) => {
                        const next = await api.updateSyncConfig({ mode });
                        if (next) setSyncConfig(next);
                      }}
                    />
                  </div>

                  <Show when={syncConfig()?.mode === 'local-folder'}>
                    <div class="setting-row">
                      <div style={{ 'min-width': 0 }}>
                        <div class="setting-label">{dict().sync.folderLabel}</div>
                        <div class="setting-desc tabular">{syncConfig()?.folderPath || '—'}</div>
                      </div>
                      <button
                        class="chip-btn"
                        onClick={async () => {
                          await api.pickSyncFolder();
                          const cfg = await api.getSyncConfig();
                          if (cfg) setSyncConfig(cfg);
                        }}
                      >
                        <FolderOpen size={13} />
                        <span>{dict().sync.pickFolder}</span>
                      </button>
                    </div>
                  </Show>

                  <Show when={syncConfig()?.mode === 'webdav'}>
                    <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
                      <input
                        class="text-input"
                        type="text"
                        placeholder={dict().sync.webdavUrl}
                        value={webdavUrl()}
                        onInput={(e) => setWebdavUrl(e.currentTarget.value)}
                      />
                      <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '8px' }}>
                        <input
                          class="text-input"
                          type="text"
                          placeholder={dict().sync.webdavUser}
                          value={webdavUser()}
                          onInput={(e) => setWebdavUser(e.currentTarget.value)}
                        />
                        <input
                          class="text-input"
                          type="password"
                          placeholder={syncConfig()?.hasWebdavPassword ? dict().sync.webdavPassSaved : dict().sync.webdavPass}
                          value={webdavPass()}
                          onInput={(e) => setWebdavPass(e.currentTarget.value)}
                        />
                      </div>
                    </div>
                  </Show>

                  <Show when={syncConfig() && syncConfig()!.mode !== 'disabled'}>
                    <div style={{ display: 'flex', 'flex-direction': 'column', gap: '10px' }}>
                      <label class="setting-label">{dict().sync.passphrase}</label>
                      <input
                        class="text-input"
                        type="password"
                        placeholder={syncConfig()?.hasPassphrase ? dict().sync.passphraseSaved : dict().sync.passphraseHint}
                        value={syncPassphrase()}
                        onInput={(e) => setSyncPassphrase(e.currentTarget.value)}
                      />
                      <div class="setting-row">
                        <div class="setting-label">{dict().sync.includeVault}</div>
                        <ToggleSwitch
                          checked={Boolean(syncConfig()?.includeVault)}
                          onToggle={async () => {
                            const next = await api.updateSyncConfig({ includeVault: !syncConfig()?.includeVault });
                            if (next) setSyncConfig(next);
                          }}
                        />
                      </div>
                      <div class="setting-row">
                        <div class="setting-label">{dict().sync.autoSync}</div>
                        <ToggleSwitch
                          checked={Boolean(syncConfig()?.autoSyncEnabled)}
                          onToggle={async () => {
                            const next = await api.updateSyncConfig({ autoSyncEnabled: !syncConfig()?.autoSyncEnabled });
                            if (next) setSyncConfig(next);
                          }}
                        />
                      </div>

                      <div class="section-header-row" style={{ 'flex-wrap': 'wrap' }}>
                        <div class="setting-desc tabular">
                          {syncConfig()?.lastSyncedAt
                            ? `${dict().sync.lastSync}: ${new Date(syncConfig()!.lastSyncedAt!).toLocaleString(numLocale())}`
                            : ''}
                        </div>
                        <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
                          <button class="chip-btn" onClick={() => void handleSaveSyncConfig()}>
                            <Save size={13} />
                            <span>{dict().sync.saveConfig}</span>
                          </button>
                          <Show when={syncConfig()?.mode === 'webdav'}>
                            <button class="chip-btn" onClick={() => void handleTestWebdav()} disabled={testingWebdav()}>
                              <Wifi size={13} />
                              <span>{dict().sync.testConnection}</span>
                            </button>
                          </Show>
                          <button class="action-btn" onClick={() => void handleSyncNow()} disabled={syncing()}>
                            <RefreshCw size={13} />
                            <span>{syncing() ? dict().sync.syncing : dict().sync.syncNow}</span>
                          </button>
                        </div>
                      </div>

                      <Show when={syncResult()}>
                        {(r) => (
                          <div
                            class="tabular selectable"
                            style={{ 'font-size': '12px', color: r().ok ? 'var(--status-ok)' : 'var(--status-danger)' }}
                          >
                            {r().ok
                              ? `${dict().sync.syncSuccessPrefix} · ${r().bookmarksMerged} ${dict().sync.summaryBookmarks} · ${r().speedDialMerged} ${dict().sync.summarySpeedDial} · ${r().notesMerged} ${dict().sync.summaryNotes}`
                              : formatSyncError(r())}
                          </div>
                        )}
                      </Show>
                    </div>
                  </Show>
                </div>

                {/* Browser Importer */}
                <div class="hairline-group">
                  <div class="setting-row">
                    <div>
                      <div class="setting-label" style={{ display: 'flex', 'align-items': 'center', gap: '7px' }}>
                        <HardDriveDownload size={14} color="var(--accent)" />
                        <span>{dict().settings.navImporter}</span>
                      </div>
                      <div class="setting-desc">{dict().importer.subtitle}</div>
                    </div>
                  </div>
                  <Show
                    when={!detectingBrowsers()}
                    fallback={<div class="setting-row"><div class="setting-desc">{dict().importer.detecting}</div></div>}
                  >
                    <Show
                      when={detectedBrowsers().length > 0}
                      fallback={<div class="setting-row"><div class="setting-desc">{dict().importer.noneFound}</div></div>}
                    >
                      <For each={detectedBrowsers()}>
                        {(prof) => (
                          <div class="setting-row">
                            <div>
                              <div class="setting-label">{prof.label}</div>
                              <div class="setting-desc">
                                {[
                                  prof.hasBookmarks ? dict().importer.bookmarksLabel : null,
                                  prof.hasHistory ? dict().importer.historyLabel : null,
                                ].filter(Boolean).join(' · ')}
                              </div>
                            </div>
                            <button class="action-btn" disabled={importingId() !== null} onClick={() => void handleImport(prof.id)}>
                              {importingId() === prof.id ? dict().importer.importing : dict().importer.importAction}
                            </button>
                          </div>
                        )}
                      </For>
                    </Show>
                  </Show>
                  <Show when={importResult()}>
                    {(res) => (
                      <div class="setting-row">
                        <div class="tabular" style={{ 'font-size': '12px', color: 'var(--status-ok)' }}>
                          {dict().importer.success}: +{res().bookmarksImported} {dict().importer.bookmarksUnit}, +{res().historyImported} {dict().importer.historyUnit}
                        </div>
                      </div>
                    )}
                  </Show>
                </div>
              </section>
            </Show>

            {/* 5. Web Apps (PWA) & Search */}
            <Show when={showSection('appsSearch')}>
              <section class="section-block">
                <div class="hairline-group">
                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.searchEngine}</div>
                    <CustomSelect<SearchEngineId>
                      value={settings().searchEngine}
                      options={[
                        { value: 'google', label: 'Google' },
                        { value: 'duckduckgo', label: 'DuckDuckGo' },
                        { value: 'brave', label: 'Brave Search' },
                        { value: 'bing', label: 'Bing' },
                      ]}
                      onChange={(v) => patch({ searchEngine: v })}
                    />
                  </div>
                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.searchSuggestEnabled}</div>
                    <ToggleSwitch
                      checked={settings().searchSuggestEnabled}
                      onToggle={() => patch({ searchSuggestEnabled: !settings().searchSuggestEnabled })}
                    />
                  </div>
                </div>

                <div class="card-section">
                  <div class="section-title">
                    <Search size={15} color="var(--accent)" />
                    <span>{dict().settings.siteSearchTitle}</span>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
                    <input
                      class="text-input"
                      style={{ width: '104px' }}
                      placeholder={dict().settings.siteSearchKeywordPlaceholder}
                      value={newSsKeyword()}
                      onInput={(e) => setNewSsKeyword(e.currentTarget.value)}
                    />
                    <input
                      class="text-input"
                      style={{ width: '146px' }}
                      placeholder={dict().settings.siteSearchNamePlaceholder}
                      value={newSsName()}
                      onInput={(e) => setNewSsName(e.currentTarget.value)}
                    />
                    <input
                      class="text-input"
                      style={{ flex: 1, 'min-width': '200px' }}
                      placeholder={dict().settings.siteSearchUrlPlaceholder}
                      value={newSsUrl()}
                      onInput={(e) => setNewSsUrl(e.currentTarget.value)}
                    />
                    <button
                      class="action-btn"
                      style={{ height: '34px' }}
                      onClick={async () => {
                        if (!newSsKeyword().trim() || !newSsUrl().trim()) return;
                        setSiteSearchEngines(
                          await api.addSiteSearchEngine({
                            name: newSsName(),
                            keyword: newSsKeyword(),
                            urlTemplate: newSsUrl(),
                          }),
                        );
                        setNewSsKeyword('');
                        setNewSsName('');
                        setNewSsUrl('');
                      }}
                    >
                      <Plus size={13} />
                      <span>{dict().settings.siteSearchAdd}</span>
                    </button>
                  </div>

                  <For each={siteSearchEngines()}>
                    {(ss) => (
                      <div class="setting-row">
                        <div style={{ 'min-width': 0 }}>
                          <div class="setting-label">
                            <span class="badge-pill tabular" style={{ 'margin-right': '6px' }}>{ss.keyword}</span>
                            {ss.name}
                          </div>
                          <div class="setting-desc tabular">{ss.urlTemplate}</div>
                        </div>
                        <button class="ghost-icon-btn" onClick={async () => setSiteSearchEngines(await api.removeSiteSearchEngine(ss.id))}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </For>
                </div>

                <div class="hairline-group">
                  <div class="setting-row">
                    <div class="setting-label" style={{ display: 'flex', 'align-items': 'center', gap: '7px' }}>
                      <AppWindow size={14} color="var(--accent)" />
                      <span>{dict().settings.pwaTitle}</span>
                    </div>
                  </div>
                  <Show
                    when={installedApps().length > 0}
                    fallback={<div class="setting-row"><div class="setting-desc">{dict().settings.pwaEmpty}</div></div>}
                  >
                    <For each={installedApps()}>
                      {(pwa) => (
                        <div class="setting-row">
                          <div>
                            <div class="setting-label">{pwa.name}</div>
                            <div class="setting-desc">{pwa.url}</div>
                          </div>
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <button class="chip-btn" onClick={() => void api.launchInstalledPwaApp(pwa.id)}>
                              <ExternalLink size={12} />
                              <span>{dict().settings.pwaLaunch}</span>
                            </button>
                            <button class="ghost-icon-btn" onClick={async () => setInstalledApps(await api.removeInstalledPwaApp(pwa.id))}>
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>
              </section>
            </Show>

            {/* 6. General & Downloads */}
            <Show when={showSection('general')}>
              <section class="section-block">
                <div class="hairline-group">
                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.language}</div>
                    <SegmentedControl<Locale>
                      value={settings().locale}
                      options={[
                        { value: 'vi', label: 'Tiếng Việt' },
                        { value: 'en', label: 'English' },
                      ]}
                      onChange={(v) => patch({ locale: v })}
                    />
                  </div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.translateTargetLang}</div>
                    <CustomSelect<string>
                      value={settings().translateTargetLang}
                      options={[
                        { value: 'vi', label: 'Tiếng Việt (vi)' },
                        { value: 'en', label: 'English (en)' },
                        { value: 'ja', label: '日本語 (ja)' },
                        { value: 'ko', label: '한국어 (ko)' },
                        { value: 'zh-CN', label: '中文 (zh-CN)' },
                        { value: 'fr', label: 'Français (fr)' },
                        { value: 'de', label: 'Deutsch (de)' },
                      ]}
                      onChange={(v) => patch({ translateTargetLang: v })}
                    />
                  </div>

                  <div class="setting-row">
                    <div style={{ 'min-width': 0 }}>
                      <div class="setting-label" style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                        <Download size={14} color="var(--accent)" />
                        <span>{dict().downloads.downloadDirLabel}</span>
                      </div>
                      <div class="setting-desc tabular">
                        {settings().downloadPath || dict().downloads.downloadDirDefault}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button class="chip-btn" onClick={() => void api.pickDownloadDir()}>
                        <FolderOpen size={13} />
                        <span>{dict().downloads.pickDownloadDir}</span>
                      </button>
                      <Show when={settings().downloadPath}>
                        <button class="chip-btn" onClick={() => patch({ downloadPath: '' })}>
                          {dict().common.reset}
                        </button>
                      </Show>
                    </div>
                  </div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().downloads.askWhereToSave}</div>
                    <ToggleSwitch
                      checked={settings().downloadAskWhereToSave}
                      onToggle={() => patch({ downloadAskWhereToSave: !settings().downloadAskWhereToSave })}
                    />
                  </div>

                  <div class="setting-row">
                    <div class="setting-label">{dict().settings.spellcheckLabel}</div>
                    <CustomSelect<string>
                      value={(settings().spellcheckLanguages ?? ['vi', 'en-US']).join(',')}
                      options={[
                        { value: 'vi,en-US', label: dict().settings.spellcheckViEn },
                        { value: 'en-US', label: dict().settings.spellcheckEnOnly },
                        { value: 'vi', label: dict().settings.spellcheckViOnly },
                      ]}
                      onChange={(v) => patch({ spellcheckLanguages: v.split(',').filter(Boolean) })}
                    />
                  </div>

                  <div class="setting-row">
                    <div style={{ 'min-width': 0 }}>
                      <div class="setting-label" style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                        <ShieldCheck size={14} color="var(--accent)" />
                        <span>{dict().settings.updateTitle}</span>
                      </div>
                      <div class="setting-desc tabular">
                        {(() => {
                          const st = updateState();
                          if (!st || st.status === 'idle') {
                            return `MinBrowser v${snapshot()?.appVersion ?? '0.1.0'}`;
                          }
                          if (st.status === 'checking') return dict().settings.updateChecking;
                          if (st.status === 'up-to-date') {
                            return `${dict().settings.updateUpToDate} (v${st.currentVersion})`;
                          }
                          if (st.status === 'available') {
                            return `${dict().settings.updateAvailablePrefix}: v${st.latestVersion}`;
                          }
                          if (st.status === 'downloading') {
                            return `${dict().settings.updateDownloading} ${st.progressPercent}%`;
                          }
                          if (st.status === 'downloaded') {
                            return `${dict().settings.updateReady} (v${st.latestVersion})`;
                          }
                          return `${dict().settings.updateErrorPrefix}: ${st.error || ''}`;
                        })()}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', 'align-items': 'center' }}>
                      <Show when={updateState()?.status === 'available'}>
                        <button
                          class="action-btn"
                          onClick={() => void api.downloadUpdate().then((s) => s && setUpdateState(s))}
                        >
                          <Download size={13} />
                          <span>{dict().settings.updateDownloadBtn}</span>
                        </button>
                      </Show>
                      <Show when={updateState()?.status === 'downloaded'}>
                        <button
                          class="action-btn"
                          onClick={() => void api.installDownloadedUpdate()}
                        >
                          <RefreshCw size={13} />
                          <span>{dict().settings.updateInstallBtn}</span>
                        </button>
                      </Show>
                      <button
                        class="chip-btn"
                        disabled={updateState()?.status === 'checking' || updateState()?.status === 'downloading'}
                        onClick={() => void api.checkForUpdates().then((s) => s && setUpdateState(s))}
                      >
                        <RefreshCw size={13} />
                        <span>{dict().settings.updateCheckBtn}</span>
                      </button>
                    </div>
                  </div>

                  <div class="setting-row">
                    <div>
                      <div class="setting-label">{dict().settings.resetSettings}</div>
                      <div class="setting-desc tabular">
                        MinBrowser · {dict().settings.versionLabel} v{snapshot()?.appVersion ?? '0.1.0'}
                      </div>
                    </div>
                    <button class="action-btn danger" onClick={() => setConfirmResetOpen(true)}>
                      <RotateCcw size={13} />
                      <span>{dict().common.reset}</span>
                    </button>
                  </div>
                </div>
              </section>
            </Show>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClearDataOpen()}
        title={dict().settings.clearDataConfirmTitle}
        message={dict().settings.clearDataConfirmMessage}
        confirmLabel={dict().settings.clearDataAction}
        cancelLabel={dict().common.cancel}
        danger={true}
        onConfirm={() => {
          setConfirmClearDataOpen(false);
          void handleClearBrowsingData();
        }}
        onCancel={() => setConfirmClearDataOpen(false)}
      />

      <ConfirmDialog
        open={confirmResetOpen()}
        title={dict().settings.resetSettings}
        message={dict().settings.confirmResetSettings}
        confirmLabel={dict().common.reset}
        cancelLabel={dict().common.cancel}
        danger={true}
        onConfirm={() => void handleResetAll()}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
};
