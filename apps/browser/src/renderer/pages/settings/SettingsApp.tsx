import { createMemo, createSignal, For, onMount, Show, type Component } from 'solid-js';
import {
  AppWindow,
  Cloud,
  Cpu,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  Globe,
  HardDriveDownload,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  Sliders,
  Trash2,
  Wifi,
  X,
} from 'lucide-solid';
import {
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
} from '@minbrowser/shared';
import { ConfirmDialog, ToggleSwitch, useToast } from '../shared/InternalComponents';
import { useInternalPage } from '../shared/useInternalPage';

const THEME_PRESETS: Array<{ id: ThemePreset; swatch: string }> = [
  { id: 'adaptive-mica', swatch: 'linear-gradient(135deg, #22303c, #7da6b8)' },
  { id: 'quiet-architectural', swatch: 'linear-gradient(135deg, #111214, #3a3e47)' },
  { id: 'warm-editorial', swatch: 'linear-gradient(135deg, #1e1915, #c8a97e)' },
  { id: 'swiss-industrial', swatch: 'linear-gradient(135deg, #efefed, #e64a19)' },
];

type SettingsSectionId =
  | 'appearance'
  | 'eco'
  | 'shield'
  | 'siteRules'
  | 'permissions'
  | 'safety'
  | 'privacy'
  | 'appsSearch'
  | 'sync'
  | 'importer'
  | 'general';

export const SettingsApp: Component = () => {
  const [activeSection, setActiveSection] = createSignal<SettingsSectionId>('appearance');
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
  const [confirmResetOpen, setConfirmResetOpen] = createSignal(false);

  const toast = useToast(3400);

  const refreshDynamicLists = () => {
    void api.listPermissions().then(setPermissions).catch(() => {});
    void api.listSiteRules().then(setSiteRules).catch(() => {});
    void api.listCustomFilterLists().then(setCustomLists).catch(() => {});
    void api.listCustomNetworkRules().then(setCustomRules).catch(() => {});
    void api.listSiteSearchEngines().then(setSiteSearchEngines).catch(() => {});
    void api.listInstalledPwaApps().then(setInstalledApps).catch(() => {});
  };

  const { api, snapshot, settings, dict, numLocale } = useInternalPage(
    (d) => d.settings.title,
    () => {
      refreshDynamicLists();
    },
  );

  onMount(() => {
    refreshDynamicLists();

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
  });

  const patch = (p: Partial<BrowserSettings>) => {
    void api.updateSettings(p).catch(() => toast.show(dict().common.actionFailed, 'error'));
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

  const navItems = createMemo(() => {
    const s = dict().settings;
    return [
      { id: 'appearance' as const, label: s.navAppearance, icon: <Palette size={14} />, keywords: 'theme mica dark light layout bookmarks wallpaper clock speed dial' },
      { id: 'eco' as const, label: s.navEco, icon: <Cpu size={14} />, keywords: 'ram memory eco hibernate sleep audio pinned' },
      { id: 'shield' as const, label: s.navShield, icon: <Shield size={14} />, keywords: 'adblock shield tracker utm https cookie youtube filter fingerprint farbling debounce amp gpc forgetful custom' },
      { id: 'siteRules' as const, label: s.navSiteRules, icon: <Sliders size={14} />, keywords: 'override zoom dark mode cosmetic picker rule forgetful javascript' },
      { id: 'permissions' as const, label: s.navPermissions, icon: <Lock size={14} />, keywords: 'permission camera mic location widevine drm netflix' },
      { id: 'safety' as const, label: s.navSafety, icon: <ShieldCheck size={14} />, keywords: 'safety check audit password weak reused extension risk' },
      { id: 'privacy' as const, label: s.navPrivacy, icon: <Trash2 size={14} />, keywords: 'clear browsing data cookies cache storage history' },
      { id: 'appsSearch' as const, label: s.navAppsSearch, icon: <AppWindow size={14} />, keywords: 'pwa app install site search keyword shortcut' },
      { id: 'sync' as const, label: s.navSync, icon: <Cloud size={14} />, keywords: 'sync e2ee webdav onedrive drive vault passphrase' },
      { id: 'importer' as const, label: s.navImporter, icon: <HardDriveDownload size={14} />, keywords: 'import chrome edge brave bookmarks history' },
      { id: 'general' as const, label: s.navGeneral, icon: <Globe size={14} />, keywords: 'language search engine download folder ask reset version' },
    ];
  });

  const showSection = (id: SettingsSectionId): boolean => {
    const q = searchQuery().trim().toLowerCase();
    if (!q) return activeSection() === id;
    const item = navItems().find((n) => n.id === id);
    if (!item) return false;
    return item.label.toLowerCase().includes(q) || item.keywords.includes(q);
  };

  return (
    <div class="page-shell">
      <div class="page-container wide">
        <div class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-end', gap: '12px', 'flex-wrap': 'wrap' }}>
          <div>
            <h1>{dict().settings.title}</h1>
            <p>{dict().settings.subtitle}</p>
          </div>
          <input
            class="history-search"
            style={{ width: '260px', height: '34px' }}
            type="text"
            placeholder={dict().settings.searchPlaceholder}
            value={searchQuery()}
            onInput={(e) => setSearchQuery(e.currentTarget.value)}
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
                  classList={{ active: !searchQuery().trim() && activeSection() === item.id }}
                  onClick={() => {
                    setSearchQuery('');
                    setActiveSection(item.id);
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              )}
            </For>
          </nav>

          <div style={{ display: 'flex', 'flex-direction': 'column', gap: '20px', 'min-width': 0 }}>
            {/* 1. Appearance & Craft */}
            <Show when={showSection('appearance')}>
              <section class="card-section">
                <div class="section-title">
                  <Palette size={16} color="var(--accent)" />
                  <span>{dict().settings.navAppearance}</span>
                </div>

                <div style={{ 'font-size': '12px', color: 'var(--text-secondary)' }}>
                  {dict().settings.themePreset}
                </div>
                <div class="theme-grid">
                  <For each={THEME_PRESETS}>
                    {(preset) => (
                      <button
                        class="theme-option"
                        classList={{ selected: settings().themePreset === preset.id }}
                        onClick={() => patch({ themePreset: preset.id })}
                      >
                        <span class="theme-swatch" style={{ background: preset.swatch }} />
                        <span style={{ 'font-size': '12.5px', 'font-weight': 500 }}>{presetLabel(preset.id)}</span>
                      </button>
                    )}
                  </For>
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.colorMode}</div>
                  <select
                    class="select-input"
                    value={settings().colorMode}
                    onChange={(e) => patch({ colorMode: e.currentTarget.value as ColorMode })}
                  >
                    <option value="dark">{dict().settings.dark}</option>
                    <option value="light">{dict().settings.light}</option>
                    <option value="system">{dict().settings.system}</option>
                  </select>
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.layoutMode}</div>
                  <select
                    class="select-input"
                    value={settings().layoutMode}
                    onChange={(e) => patch({ layoutMode: e.currentTarget.value as LayoutMode })}
                  >
                    <option value="vertical">{dict().settings.layoutVertical}</option>
                    <option value="horizontal">{dict().settings.layoutHorizontal}</option>
                  </select>
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.sidebarAutoHide}</div>
                  <ToggleSwitch
                    checked={settings().sidebarAutoHide}
                    onToggle={() => patch({ sidebarAutoHide: !settings().sidebarAutoHide })}
                  />
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.showBookmarksBar}</div>
                  <ToggleSwitch
                    checked={settings().showBookmarksBar}
                    onToggle={() => patch({ showBookmarksBar: !settings().showBookmarksBar })}
                  />
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.wallpaper}</div>
                  <select
                    class="select-input"
                    value={settings().newTabWallpaper}
                    onChange={(e) => patch({ newTabWallpaper: e.currentTarget.value as NewTabWallpaper })}
                  >
                    <option value="nordic-mist">{dict().settings.wallpaperNordic}</option>
                    <option value="matte">{dict().settings.wallpaperMatte}</option>
                    <option value="subtle-grain">{dict().settings.wallpaperGrain}</option>
                  </select>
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
              </section>
            </Show>

            {/* 2. Adaptive Eco RAM Engine */}
            <Show when={showSection('eco')}>
              <section class="card-section">
                <div class="section-title">
                  <Cpu size={16} color="var(--accent)" />
                  <span>{dict().settings.navEco}</span>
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

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.ecoEnable}</div>
                  <ToggleSwitch
                    checked={settings().ecoEnabled}
                    onToggle={() => patch({ ecoEnabled: !settings().ecoEnabled })}
                  />
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.ecoTimeout}</div>
                  <select
                    class="select-input tabular"
                    value={String(settings().ecoTimeoutMinutes)}
                    onChange={(e) => patch({ ecoTimeoutMinutes: Number(e.currentTarget.value) })}
                  >
                    <option value="5">5</option>
                    <option value="12">12</option>
                    <option value="20">20</option>
                    <option value="30">30</option>
                    <option value="60">60</option>
                  </select>
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.ecoProtectAudio}</div>
                  <ToggleSwitch
                    checked={settings().ecoProtectAudio}
                    onToggle={() => patch({ ecoProtectAudio: !settings().ecoProtectAudio })}
                  />
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.ecoProtectPinned}</div>
                  <ToggleSwitch
                    checked={settings().ecoProtectPinned}
                    onToggle={() => patch({ ecoProtectPinned: !settings().ecoProtectPinned })}
                  />
                </div>

                <div>
                  <button class="action-btn" onClick={() => void handleSleepNow()}>
                    <span>{dict().eco.sleepNow}</span>
                  </button>
                </div>
              </section>
            </Show>

            {/* 3. Rust Adblock Shield */}
            <Show when={showSection('shield')}>
              <section class="card-section">
                <div class="section-title" style={{ 'justify-content': 'space-between' }}>
                  <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '8px' }}>
                    <Shield size={16} color="var(--accent)" />
                    <span>{dict().settings.navShield}</span>
                  </span>
                  <button class="action-btn" onClick={handleUpdateFilters} disabled={updatingFilters()}>
                    <RefreshCw size={13} />
                    <span>{updatingFilters() ? dict().shield.updating : dict().shield.updateFilters}</span>
                  </button>
                </div>

                <Show when={snapshot()}>
                  {(snap) => (
                    <div class="setting-desc tabular">
                      {snap().shield.engineBackend === 'rust-flatbuffers'
                        ? dict().shield.engineRust
                        : dict().shield.engineFallback}{' '}
                      · {snap().shield.ruleCount.toLocaleString(numLocale())} {dict().shield.rulesLoaded} ·{' '}
                      {snap().shield.activeLists.join(' · ')}
                    </div>
                  )}
                </Show>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.shieldEnable}</div>
                  <ToggleSwitch
                    checked={settings().shieldEnabled}
                    onToggle={() => patch({ shieldEnabled: !settings().shieldEnabled })}
                  />
                </div>
                <div class="setting-row">
                  <div class="setting-label">{dict().settings.shieldStripUrl}</div>
                  <ToggleSwitch
                    checked={settings().shieldStripUrlParams}
                    onToggle={() => patch({ shieldStripUrlParams: !settings().shieldStripUrlParams })}
                  />
                </div>
                <div class="setting-row">
                  <div class="setting-label">{dict().settings.shieldHttpsOnly}</div>
                  <ToggleSwitch
                    checked={settings().shieldHttpsOnly}
                    onToggle={() => patch({ shieldHttpsOnly: !settings().shieldHttpsOnly })}
                  />
                </div>
                <div class="setting-row">
                  <div class="setting-label">{dict().settings.shieldCookies}</div>
                  <ToggleSwitch
                    checked={settings().shieldBlockCookies}
                    onToggle={() => patch({ shieldBlockCookies: !settings().shieldBlockCookies })}
                  />
                </div>
                <div class="setting-row">
                  <div class="setting-label">{dict().settings.shieldYoutube}</div>
                  <ToggleSwitch
                    checked={settings().shieldYoutubeScriptlets}
                    onToggle={() => patch({ shieldYoutubeScriptlets: !settings().shieldYoutubeScriptlets })}
                  />
                </div>
                <div class="setting-row">
                  <div class="setting-label">{dict().settings.shieldFingerprint}</div>
                  <select
                    class="select-input"
                    value={settings().shieldFingerprintLevel}
                    onChange={(e) =>
                      patch({ shieldFingerprintLevel: e.currentTarget.value as FingerprintProtectionLevel })
                    }
                  >
                    <option value="off">{dict().settings.shieldFingerprintOff}</option>
                    <option value="standard">{dict().settings.shieldFingerprintStandard}</option>
                    <option value="strict">{dict().settings.shieldFingerprintStrict}</option>
                  </select>
                </div>
                <div class="setting-row">
                  <div class="setting-label">{dict().settings.shieldDebounce}</div>
                  <ToggleSwitch
                    checked={settings().shieldDebounceUrls}
                    onToggle={() => patch({ shieldDebounceUrls: !settings().shieldDebounceUrls })}
                  />
                </div>
                <div class="setting-row">
                  <div class="setting-label">{dict().settings.shieldGpc}</div>
                  <ToggleSwitch
                    checked={settings().shieldGpcEnabled}
                    onToggle={() => patch({ shieldGpcEnabled: !settings().shieldGpcEnabled })}
                  />
                </div>
                <div class="setting-row">
                  <div class="setting-label">{dict().settings.shieldBlock3pCookies}</div>
                  <ToggleSwitch
                    checked={settings().shieldBlockThirdPartyCookies}
                    onToggle={() =>
                      patch({ shieldBlockThirdPartyCookies: !settings().shieldBlockThirdPartyCookies })
                    }
                  />
                </div>
                <div class="setting-row">
                  <div class="setting-label">{dict().settings.shieldForgetfulGlobal}</div>
                  <ToggleSwitch
                    checked={settings().shieldForgetfulGlobal}
                    onToggle={() => patch({ shieldForgetfulGlobal: !settings().shieldForgetfulGlobal })}
                  />
                </div>

                <div style={{ 'border-top': '1px solid var(--border-hairline)', 'padding-top': '14px', display: 'flex', 'flex-direction': 'column', gap: '10px' }}>
                  <div class="setting-label">{dict().settings.customFiltersTitle}</div>
                  <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
                    <input
                      class="history-search"
                      style={{ flex: '1 1 150px', height: '32px' }}
                      placeholder={dict().settings.customFiltersNamePlaceholder}
                      value={newListName()}
                      onInput={(e) => setNewListName(e.currentTarget.value)}
                    />
                    <input
                      class="history-search"
                      style={{ flex: '2 1 240px', height: '32px' }}
                      placeholder={dict().settings.customFiltersUrlPlaceholder}
                      value={newListUrl()}
                      onInput={(e) => setNewListUrl(e.currentTarget.value)}
                    />
                    <button
                      class="action-btn"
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
                            class="chip-btn"
                            onClick={async () => setCustomLists(await api.removeCustomFilterList(item.id))}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    )}
                  </For>

                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      class="history-search"
                      style={{ flex: 1, height: '32px' }}
                      placeholder={dict().settings.customFiltersRulePlaceholder}
                      value={newRuleText()}
                      onInput={(e) => setNewRuleText(e.currentTarget.value)}
                    />
                    <button
                      class="chip-btn"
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
                          class="chip-btn"
                          onClick={async () => setCustomRules(await api.removeCustomNetworkRule(r.id))}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </For>

                  <Show when={customLists().length === 0 && customRules().length === 0}>
                    <div class="setting-desc">{dict().settings.customFiltersEmpty}</div>
                  </Show>
                </div>
              </section>
            </Show>

            {/* 4. Persisted Site Exceptions (Shield, Cosmetics, Zoom, Dark Mode) */}
            <Show when={showSection('siteRules')}>
              <section class="card-section">
                <div class="section-title">
                  <Sliders size={16} color="var(--accent)" />
                  <span>{dict().settings.navSiteRules}</span>
                </div>

                <div>
                  <div class="setting-label" style={{ 'margin-bottom': '6px' }}>{dict().settings.siteRulesShield}</div>
                  <Show
                    when={siteRules().shieldOverrides.length > 0}
                    fallback={<div class="setting-desc">{dict().settings.siteRulesEmpty}</div>}
                  >
                    <For each={siteRules().shieldOverrides}>
                      {(ov) => (
                        <div class="setting-row">
                          <span class="tabular">
                            {ov.domain}{' '}
                            <span class="badge-pill">{ov.enabled ? dict().extensions.enabled : dict().extensions.disabled}</span>
                          </span>
                          <button
                            class="chip-btn"
                            onClick={() => void api.removeShieldOverride(ov.domain).then(setSiteRules)}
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
                  <div class="setting-label" style={{ 'margin-bottom': '6px' }}>{dict().settings.siteRulesCosmetics}</div>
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
                          <button
                            class="chip-btn"
                            onClick={() => void api.deleteCustomSelector(rule.id).then(refreshDynamicLists)}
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
                  <div class="setting-label" style={{ 'margin-bottom': '6px' }}>{dict().settings.siteRulesZoom}</div>
                  <Show
                    when={siteRules().siteZooms.length > 0}
                    fallback={<div class="setting-desc">{dict().settings.siteRulesEmpty}</div>}
                  >
                    <For each={siteRules().siteZooms}>
                      {(z) => (
                        <div class="setting-row">
                          <span class="tabular">
                            {z.domain} · {Math.round(z.zoomFactor * 100)}%
                          </span>
                          <button
                            class="chip-btn"
                            onClick={() => void api.resetSiteZoom(z.domain).then(setSiteRules)}
                          >
                            {dict().common.reset}
                          </button>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>

                <div>
                  <div class="setting-label" style={{ 'margin-bottom': '6px' }}>{dict().settings.siteRulesDark}</div>
                  <Show
                    when={siteRules().siteDarkModes.length > 0}
                    fallback={<div class="setting-desc">{dict().settings.siteRulesEmpty}</div>}
                  >
                    <For each={siteRules().siteDarkModes}>
                      {(dom) => (
                        <div class="setting-row">
                          <span class="tabular">{dom}</span>
                          <button
                            class="chip-btn"
                            onClick={() => void api.removeSiteDarkMode(dom).then(setSiteRules)}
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
                  <div class="setting-label" style={{ 'margin-bottom': '6px' }}>{dict().settings.siteRulesForgetful}</div>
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
                  <div class="setting-label" style={{ 'margin-bottom': '6px' }}>{dict().settings.siteRulesScripts}</div>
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
              </section>
            </Show>

            {/* Chrome Safety Check */}
            <Show when={showSection('safety')}>
              <section class="card-section">
                <div class="section-title" style={{ 'justify-content': 'space-between' }}>
                  <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '8px' }}>
                    <ShieldCheck size={16} color="var(--accent)" />
                    <span>{dict().safetyCheck.title}</span>
                  </span>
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
                <div class="setting-desc">{dict().safetyCheck.subtitle}</div>

                <Show when={safetyReport()}>
                  {(rep) => (
                    <div style={{ display: 'flex', 'flex-direction': 'column', gap: '12px' }}>
                      <div class="metrics-strip">
                        <div class="metric-card">
                          <div
                            class="metric-val tabular"
                            style={{ color: rep().score >= 80 ? 'var(--status-ok)' : 'var(--status-warn)' }}
                          >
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
                        <div>
                          <div class="setting-label" style={{ 'margin-bottom': '4px' }}>
                            {dict().safetyCheck.weakPasswords}
                          </div>
                          <For each={rep().weakPasswords}>
                            {(w) => (
                              <div class="setting-row">
                                <span>
                                  <strong>{w.domain}</strong> ({w.username}) — {w.reason}
                                </span>
                                <button class="chip-btn" onClick={() => void api.createTab('min://passwords')}>
                                  {dict().safetyCheck.openVault}
                                </button>
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>

                      <Show when={rep().riskyExtensions.length > 0}>
                        <div>
                          <div class="setting-label" style={{ 'margin-bottom': '4px' }}>
                            {dict().safetyCheck.riskyExtensions}
                          </div>
                          <For each={rep().riskyExtensions}>
                            {(ex) => (
                              <div class="setting-row">
                                <span>
                                  <strong>{ex.name}</strong> — {ex.reasons.join(' · ')}
                                </span>
                                <button class="chip-btn" onClick={() => void api.createTab('min://extensions')}>
                                  {dict().safetyCheck.openExtensions}
                                </button>
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>

                      <Show when={rep().shieldIssues.length > 0}>
                        <div>
                          <div class="setting-label" style={{ 'margin-bottom': '4px' }}>
                            {dict().safetyCheck.shieldIssues}
                          </div>
                          <For each={rep().shieldIssues}>
                            {(issue) => <div class="setting-desc">• {issue}</div>}
                          </For>
                        </div>
                      </Show>
                    </div>
                  )}
                </Show>
              </section>
            </Show>

            {/* Web Apps (PWA) & Custom Site Search Keywords */}
            <Show when={showSection('appsSearch')}>
              <section class="card-section">
                <div class="section-title">
                  <Search size={16} color="var(--accent)" />
                  <span>{dict().settings.siteSearchTitle}</span>
                </div>
                <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
                  <input
                    class="history-search"
                    style={{ width: '110px', height: '32px' }}
                    placeholder={dict().settings.siteSearchKeywordPlaceholder}
                    value={newSsKeyword()}
                    onInput={(e) => setNewSsKeyword(e.currentTarget.value)}
                  />
                  <input
                    class="history-search"
                    style={{ width: '150px', height: '32px' }}
                    placeholder={dict().settings.siteSearchNamePlaceholder}
                    value={newSsName()}
                    onInput={(e) => setNewSsName(e.currentTarget.value)}
                  />
                  <input
                    class="history-search"
                    style={{ flex: 1, 'min-width': '220px', height: '32px' }}
                    placeholder={dict().settings.siteSearchUrlPlaceholder}
                    value={newSsUrl()}
                    onInput={(e) => setNewSsUrl(e.currentTarget.value)}
                  />
                  <button
                    class="action-btn"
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
                          <span class="badge-pill" style={{ 'margin-right': '6px' }}>{ss.keyword}</span>
                          {ss.name}
                        </div>
                        <div class="setting-desc tabular">{ss.urlTemplate}</div>
                      </div>
                      <button
                        class="chip-btn"
                        onClick={async () => setSiteSearchEngines(await api.removeSiteSearchEngine(ss.id))}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}
                </For>

                <div style={{ 'border-top': '1px solid var(--border-hairline)', 'padding-top': '14px', display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
                  <div class="section-title" style={{ 'margin-bottom': '2px' }}>
                    <AppWindow size={15} color="var(--accent)" />
                    <span>{dict().settings.pwaTitle}</span>
                  </div>
                  <Show
                    when={installedApps().length > 0}
                    fallback={<div class="setting-desc">{dict().settings.pwaEmpty}</div>}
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
                            <button
                              class="chip-btn"
                              onClick={async () => setInstalledApps(await api.removeInstalledPwaApp(pwa.id))}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>
              </section>
            </Show>

            {/* 5. Site Permissions & Widevine DRM */}
            <Show when={showSection('permissions')}>
              <section class="card-section">
                <div class="section-title">
                  <Lock size={16} color="var(--accent)" />
                  <span>{dict().settings.navPermissions}</span>
                </div>

                <div class="setting-row" style={{ 'padding-top': 0, border: 'none' }}>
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
                  fallback={<div class="setting-desc">{dict().permissions.empty}</div>}
                >
                  <For each={permissions()}>
                    {(rule) => (
                      <div class="setting-row">
                        <div>
                          <div class="setting-label">{rule.domain}</div>
                          <div class="setting-desc tabular">
                            {rule.permission} ·{' '}
                            {rule.decision === 'allow' ? dict().permissions.allowLabel : dict().permissions.denyLabel}
                          </div>
                        </div>
                        <button
                          class="chip-btn"
                          onClick={async () => {
                            const next = await api.revokePermission(rule.domain, rule.permission);
                            setPermissions(next);
                          }}
                        >
                          <Trash2 size={12} />
                          <span>{dict().permissions.revoke}</span>
                        </button>
                      </div>
                    )}
                  </For>
                </Show>
              </section>
            </Show>

            {/* 6. Clear Browsing Data */}
            <Show when={showSection('privacy')}>
              <section class="card-section">
                <div class="section-title">
                  <Trash2 size={16} color="var(--accent)" />
                  <span>{dict().settings.clearDataTitle}</span>
                </div>
                <div class="setting-desc">{dict().settings.clearDataDesc}</div>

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

                <div>
                  <button
                    class="action-btn danger"
                    onClick={() => void handleClearBrowsingData()}
                    disabled={clearingData() || (!clearHistory() && !clearCookies() && !clearCache() && !clearStorage())}
                  >
                    <Trash2 size={13} />
                    <span>{dict().settings.clearDataAction}</span>
                  </button>
                </div>
              </section>
            </Show>

            {/* 7. End-to-End Encrypted Sync */}
            <Show when={showSection('sync')}>
              <section class="card-section">
                <div class="section-title">
                  <Cloud size={16} color="var(--accent)" />
                  <span>{dict().sync.title}</span>
                </div>
                <div class="setting-desc">{dict().sync.subtitle}</div>

                <div class="setting-row">
                  <div class="setting-label">{dict().sync.modeLabel}</div>
                  <select
                    class="select-input"
                    value={syncConfig()?.mode ?? 'disabled'}
                    onChange={async (e) => {
                      const next = await api.updateSyncConfig({ mode: e.currentTarget.value as SyncBackendMode });
                      if (next) setSyncConfig(next);
                    }}
                  >
                    <option value="disabled">{dict().sync.modeDisabled}</option>
                    <option value="local-folder">{dict().sync.modeLocalFolder}</option>
                    <option value="webdav">{dict().sync.modeWebdav}</option>
                  </select>
                </div>

                <Show when={syncConfig()?.mode === 'local-folder'}>
                  <div class="setting-row">
                    <div style={{ 'min-width': 0 }}>
                      <div class="setting-label">{dict().sync.folderLabel}</div>
                      <div class="setting-desc tabular">
                        {syncConfig()?.folderPath || '—'}
                      </div>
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
                      class="history-search"
                      style={{ height: '34px' }}
                      type="text"
                      placeholder={dict().sync.webdavUrl}
                      value={webdavUrl()}
                      onInput={(e) => setWebdavUrl(e.currentTarget.value)}
                    />
                    <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '8px' }}>
                      <input
                        class="history-search"
                        style={{ height: '34px' }}
                        type="text"
                        placeholder={dict().sync.webdavUser}
                        value={webdavUser()}
                        onInput={(e) => setWebdavUser(e.currentTarget.value)}
                      />
                      <input
                        class="history-search"
                        style={{ height: '34px' }}
                        type="password"
                        placeholder={
                          syncConfig()?.hasWebdavPassword ? dict().sync.webdavPassSaved : dict().sync.webdavPass
                        }
                        value={webdavPass()}
                        onInput={(e) => setWebdavPass(e.currentTarget.value)}
                      />
                    </div>
                  </div>
                </Show>

                <Show when={syncConfig() && syncConfig()!.mode !== 'disabled'}>
                  <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
                    <label class="setting-label">{dict().sync.passphrase}</label>
                    <input
                      class="history-search"
                      style={{ height: '34px' }}
                      type="password"
                      placeholder={
                        syncConfig()?.hasPassphrase ? dict().sync.passphraseSaved : dict().sync.passphraseHint
                      }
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
                          const next = await api.updateSyncConfig({
                            autoSyncEnabled: !syncConfig()?.autoSyncEnabled,
                          });
                          if (next) setSyncConfig(next);
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '10px', 'flex-wrap': 'wrap' }}>
                      <div class="setting-desc tabular">
                        {syncConfig()?.lastSyncedAt
                          ? `${dict().sync.lastSync}: ${new Date(syncConfig()!.lastSyncedAt!).toLocaleString(numLocale())} (${syncConfig()?.lastSyncSummary ?? ''})`
                          : ''}
                      </div>
                      <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
                        <button class="chip-btn" style={{ height: '32px' }} onClick={() => void handleSaveSyncConfig()}>
                          <Save size={13} />
                          <span>{dict().sync.saveConfig}</span>
                        </button>
                        <Show when={syncConfig()?.mode === 'webdav'}>
                          <button
                            class="chip-btn"
                            style={{ height: '32px' }}
                            onClick={() => void handleTestWebdav()}
                            disabled={testingWebdav()}
                          >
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
                          style={{
                            'font-size': '12px',
                            color: r().ok ? 'var(--status-ok)' : 'var(--status-danger)',
                          }}
                        >
                          {r().ok
                            ? `${dict().sync.syncSuccessPrefix} · ${r().bookmarksMerged} bookmarks · ${r().speedDialMerged} speed dial · ${r().customRulesMerged} rules · ${r().notesMerged} notes${syncConfig()?.includeVault ? ` · ${r().vaultMerged} vault` : ''}`
                            : formatSyncError(r())}
                        </div>
                      )}
                    </Show>
                  </div>
                </Show>
              </section>
            </Show>

            {/* 8. Import from Chrome / Edge / Brave (Multi-Profile) */}
            <Show when={showSection('importer')}>
              <section class="card-section">
                <div class="section-title">
                  <HardDriveDownload size={16} color="var(--accent)" />
                  <span>{dict().settings.navImporter}</span>
                </div>
                <div class="setting-desc">{dict().importer.subtitle}</div>

                <Show
                  when={!detectingBrowsers()}
                  fallback={<div class="setting-desc">{dict().importer.detecting}</div>}
                >
                  <Show
                    when={detectedBrowsers().length > 0}
                    fallback={<div class="setting-desc">{dict().importer.noneFound}</div>}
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
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                          <button
                            class="action-btn"
                            disabled={importingId() !== null}
                            onClick={() => void handleImport(prof.id)}
                          >
                            {importingId() === prof.id ? dict().importer.importing : dict().importer.importAction}
                          </button>
                        </div>
                      )}
                    </For>
                  </Show>
                </Show>

                <Show when={importResult()}>
                  {(res) => (
                    <div class="tabular" style={{ 'font-size': '12px', color: 'var(--status-ok)' }}>
                      {dict().importer.success}: +{res().bookmarksImported} {dict().importer.bookmarksUnit}, +
                      {res().historyImported} {dict().importer.historyUnit}
                    </div>
                  )}
                </Show>
              </section>
            </Show>

            {/* 9. General, Search & Downloads */}
            <Show when={showSection('general')}>
              <section class="card-section">
                <div class="section-title">
                  <Globe size={16} color="var(--accent)" />
                  <span>{dict().settings.navGeneral}</span>
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.language}</div>
                  <select
                    class="select-input"
                    value={settings().locale}
                    onChange={(e) => patch({ locale: e.currentTarget.value as Locale })}
                  >
                    <option value="vi">Tiếng Việt</option>
                    <option value="en">English</option>
                  </select>
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.translateTargetLang}</div>
                  <select
                    class="select-input"
                    value={settings().translateTargetLang}
                    onChange={(e) => patch({ translateTargetLang: e.currentTarget.value })}
                  >
                    <option value="vi">Tiếng Việt (vi)</option>
                    <option value="en">English (en)</option>
                    <option value="ja">日本語 (ja)</option>
                    <option value="ko">한국어 (ko)</option>
                    <option value="zh-CN">中文 (zh-CN)</option>
                    <option value="fr">Français (fr)</option>
                    <option value="de">Deutsch (de)</option>
                  </select>
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.searchEngine}</div>
                  <select
                    class="select-input"
                    value={settings().searchEngine}
                    onChange={(e) => patch({ searchEngine: e.currentTarget.value as SearchEngineId })}
                  >
                    <option value="google">Google</option>
                    <option value="duckduckgo">DuckDuckGo</option>
                    <option value="brave">Brave Search</option>
                    <option value="bing">Bing</option>
                  </select>
                </div>

                <div class="setting-row">
                  <div class="setting-label">{dict().settings.searchSuggestEnabled}</div>
                  <ToggleSwitch
                    checked={settings().searchSuggestEnabled}
                    onToggle={() => patch({ searchSuggestEnabled: !settings().searchSuggestEnabled })}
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
              </section>
            </Show>
          </div>
        </div>
      </div>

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
