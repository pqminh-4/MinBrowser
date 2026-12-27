import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import { Cloud, Cpu, Download, FolderOpen, Globe, Lock, Moon, Palette, RefreshCw, Shield, Trash2, Tv } from 'lucide-solid';
import {
  DEFAULT_SETTINGS,
  getDict,
  type BrowserSettings,
  type BrowserSnapshot,
  type ColorMode,
  type DetectedBrowserProfile,
  type ImportResult,
  type LayoutMode,
  type Locale,
  type NewTabWallpaper,
  type SearchEngineId,
  type SitePermissionRule,
  type SyncBackendMode,
  type SyncConfig,
  type SyncRunResult,
  type ThemePreset,
} from '@minbrowser/shared';

const THEME_SWATCHES: Array<{ id: ThemePreset; swatch: string }> = [
  { id: 'adaptive-mica', swatch: 'linear-gradient(135deg, #1c232b 55%, #7da6b8 100%)' },
  { id: 'quiet-architectural', swatch: 'linear-gradient(135deg, #111214 60%, #3a3e47 100%)' },
  { id: 'warm-editorial', swatch: 'linear-gradient(135deg, #161412 58%, #c8a97e 100%)' },
  { id: 'swiss-industrial', swatch: 'linear-gradient(135deg, #efefed 65%, #e64a19 100%)' },
];

export const SettingsApp: Component = () => {
  const api = window.minInternal;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot | null>(null);
  const [updating, setUpdating] = createSignal(false);
  const [permissions, setPermissions] = createSignal<SitePermissionRule[]>([]);
  const [profiles, setProfiles] = createSignal<DetectedBrowserProfile[]>([]);
  const [importingBrowser, setImportingBrowser] = createSignal<string | null>(null);
  const [importResult, setImportResult] = createSignal<ImportResult | null>(null);
  const [syncConfig, setSyncConfig] = createSignal<SyncConfig | null>(null);
  const [syncPassphrase, setSyncPassphrase] = createSignal('');
  const [webdavUrl, setWebdavUrl] = createSignal('');
  const [webdavUser, setWebdavUser] = createSignal('');
  const [webdavPass, setWebdavPass] = createSignal('');
  const [syncing, setSyncing] = createSignal(false);
  const [syncResult, setSyncResult] = createSignal<SyncRunResult | null>(null);

  const settings = createMemo(() => snapshot()?.settings ?? DEFAULT_SETTINGS);
  const dict = createMemo(() => getDict(settings().locale));

  createEffect(() => {
    const s = settings();
    document.documentElement.dataset.theme = s.themePreset;
    document.documentElement.dataset.mode = s.colorMode === 'light' ? 'light' : 'dark';
  });

  onMount(() => {
    if (!api) return;
    void api.getSnapshot().then((s) => setSnapshot(s));
    void api.listPermissions().then((list) => setPermissions(list));
    void api.detectBrowsers().then((list) => setProfiles(list));
    void api.getSyncConfig().then((cfg) => {
      if (cfg) {
        setSyncConfig(cfg);
        setWebdavUrl(cfg.webdavUrl);
        setWebdavUser(cfg.webdavUsername);
      }
    });
    const off = api.onStateUpdated((s) => setSnapshot(s));
    onCleanup(off);
  });

  const patch = (p: Partial<BrowserSettings>) => {
    void api?.updateSettings(p);
  };

  const themeLabel = (id: ThemePreset) => {
    const d = dict().settings;
    switch (id) {
      case 'adaptive-mica':
        return d.themeAdaptiveMica;
      case 'quiet-architectural':
        return d.themeQuietArch;
      case 'warm-editorial':
        return d.themeWarmEditorial;
      case 'swiss-industrial':
        return d.themeSwissIndustrial;
    }
  };

  const updateFilters = async () => {
    if (!api) return;
    setUpdating(true);
    try {
      await api.updateShieldFilters();
    } finally {
      setUpdating(false);
    }
  };

  const runImport = async (browser: 'chrome' | 'edge' | 'brave') => {
    if (!api) return;
    setImportingBrowser(browser);
    try {
      const res = await api.importFromBrowser(browser);
      setImportResult(res);
    } finally {
      setImportingBrowser(null);
    }
  };

  const handleSyncPatch = async (p: Parameters<NonNullable<typeof api>['updateSyncConfig']>[0]) => {
    if (!api) return;
    const next = await api.updateSyncConfig(p);
    if (next) setSyncConfig(next);
  };

  const handleSyncNow = async () => {
    if (!api) return;
    setSyncing(true);
    try {
      if (syncPassphrase().trim() || webdavUrl().trim() || webdavUser().trim() || webdavPass().trim()) {
        const updated = await api.updateSyncConfig({
          passphrase: syncPassphrase().trim() || undefined,
          webdavUrl: webdavUrl().trim() || undefined,
          webdavUsername: webdavUser().trim() || undefined,
          webdavPassword: webdavPass().trim() || undefined,
        });
        if (updated) setSyncConfig(updated);
        setSyncPassphrase('');
        setWebdavPass('');
      }
      const res = await api.runSyncNow();
      setSyncResult(res);
      const refreshed = await api.getSyncConfig();
      if (refreshed) setSyncConfig(refreshed);
    } finally {
      setSyncing(false);
    }
  };

  const Toggle: Component<{ on: boolean; onToggle: () => void }> = (p) => (
    <button class="toggle-btn" classList={{ on: p.on }} onClick={p.onToggle}>
      <span />
    </button>
  );

  return (
    <div class="page-shell">
      <div class="page-container">
        <header class="page-header">
          <h1>{dict().settings.title}</h1>
          <p>{dict().settings.subtitle}</p>
        </header>

        {/* Appearance & Aesthetics */}
        <section class="card-section">
          <div class="section-title">
            <Palette size={16} color="var(--accent)" />
            <span>{dict().settings.navAppearance}</span>
          </div>

          <div class="theme-grid">
            {THEME_SWATCHES.map((t) => (
              <button
                class="theme-option"
                classList={{ selected: settings().themePreset === t.id }}
                onClick={() =>
                  patch({
                    themePreset: t.id,
                    colorMode: t.id === 'swiss-industrial' ? 'light' : settings().colorMode,
                  })
                }
              >
                <span class="theme-swatch" style={{ background: t.swatch }} />
                <span style={{ 'font-size': '12.5px', 'font-weight': 500 }}>{themeLabel(t.id)}</span>
              </button>
            ))}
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
            <div class="setting-label">{dict().settings.showBookmarksBar}</div>
            <Toggle
              on={settings().showBookmarksBar}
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
        </section>

        {/* Adaptive Eco RAM Engine */}
        <section class="card-section">
          <div class="section-title" style={{ 'justify-content': 'space-between' }}>
            <span style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <Cpu size={16} color="var(--accent)" />
              <span>{dict().settings.navEco}</span>
            </span>
            <button class="action-btn" onClick={() => void api?.hibernateAllInactive()}>
              <Moon size={13} />
              <span>{dict().eco.sleepNow}</span>
            </button>
          </div>

          <div class="metrics-strip">
            <div class="metric-card">
              <div class="metric-val tabular">{snapshot()?.eco.totalMemoryMB ?? 0} MB</div>
              <div class="metric-lbl">{dict().eco.totalRam}</div>
            </div>
            <div class="metric-card">
              <div class="metric-val tabular" style={{ color: 'var(--status-ok)' }}>
                {snapshot()?.eco.estimatedSavedMB ?? 0} MB
              </div>
              <div class="metric-lbl">{dict().eco.savedRam}</div>
            </div>
            <div class="metric-card">
              <div class="metric-val tabular">{snapshot()?.eco.activeRendererCount ?? 0}</div>
              <div class="metric-lbl">{dict().eco.activeTabs}</div>
            </div>
            <div class="metric-card">
              <div class="metric-val tabular">{snapshot()?.eco.hibernatedTabCount ?? 0}</div>
              <div class="metric-lbl">{dict().eco.sleepingTabs}</div>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-label">{dict().settings.ecoEnable}</div>
            <Toggle on={settings().ecoEnabled} onToggle={() => patch({ ecoEnabled: !settings().ecoEnabled })} />
          </div>

          <div class="setting-row">
            <div class="setting-label">{dict().settings.ecoTimeout}</div>
            <select
              class="select-input tabular"
              value={settings().ecoTimeoutMinutes}
              onChange={(e) => patch({ ecoTimeoutMinutes: Number(e.currentTarget.value) })}
            >
              <option value={3}>3</option>
              <option value={5}>5</option>
              <option value={10}>10</option>
              <option value={12}>12</option>
              <option value={20}>20</option>
              <option value={30}>30</option>
            </select>
          </div>

          <div class="setting-row">
            <div class="setting-label">{dict().settings.ecoProtectAudio}</div>
            <Toggle
              on={settings().ecoProtectAudio}
              onToggle={() => patch({ ecoProtectAudio: !settings().ecoProtectAudio })}
            />
          </div>

          <div class="setting-row">
            <div class="setting-label">{dict().settings.ecoProtectPinned}</div>
            <Toggle
              on={settings().ecoProtectPinned}
              onToggle={() => patch({ ecoProtectPinned: !settings().ecoProtectPinned })}
            />
          </div>
        </section>

        {/* Adblock & Privacy Shield */}
        <section class="card-section">
          <div class="section-title" style={{ 'justify-content': 'space-between' }}>
            <span style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <Shield size={16} color="var(--accent)" />
              <span>{dict().settings.navShield}</span>
            </span>
            <button class="action-btn" onClick={updateFilters} disabled={updating()}>
              <RefreshCw size={13} />
              <span>{updating() ? dict().shield.updating : dict().shield.updateFilters}</span>
            </button>
          </div>

          <div class="setting-desc tabular">
            {snapshot()?.shield.engineBackend === 'rust-flatbuffers'
              ? dict().shield.engineRust
              : dict().shield.engineFallback}{' '}
            · {(snapshot()?.shield.ruleCount ?? 0).toLocaleString('vi-VN')} {dict().shield.rulesLoaded} (
            {snapshot()?.shield.engineLoadMs ?? 0}ms) · {(snapshot()?.shield.activeLists ?? []).join(', ')}
          </div>

          <div class="setting-row">
            <div class="setting-label">{dict().settings.shieldEnable}</div>
            <Toggle on={settings().shieldEnabled} onToggle={() => patch({ shieldEnabled: !settings().shieldEnabled })} />
          </div>

          <div class="setting-row">
            <div class="setting-label">{dict().settings.shieldStripUrl}</div>
            <Toggle
              on={settings().shieldStripUrlParams}
              onToggle={() => patch({ shieldStripUrlParams: !settings().shieldStripUrlParams })}
            />
          </div>

          <div class="setting-row">
            <div class="setting-label">{dict().settings.shieldHttpsOnly}</div>
            <Toggle
              on={settings().shieldHttpsOnly}
              onToggle={() => patch({ shieldHttpsOnly: !settings().shieldHttpsOnly })}
            />
          </div>

          <div class="setting-row">
            <div class="setting-label">{dict().settings.shieldCookies}</div>
            <Toggle
              on={settings().shieldBlockCookies}
              onToggle={() => patch({ shieldBlockCookies: !settings().shieldBlockCookies })}
            />
          </div>

          <div class="setting-row">
            <div class="setting-label">{dict().settings.shieldYoutube}</div>
            <Toggle
              on={settings().shieldYoutubeScriptlets}
              onToggle={() => patch({ shieldYoutubeScriptlets: !settings().shieldYoutubeScriptlets })}
            />
          </div>
        </section>

        {/* Site Permissions & Widevine DRM */}
        <section class="card-section">
          <div class="section-title">
            <Lock size={16} color="var(--accent)" />
            <span>{dict().settings.navPermissions}</span>
          </div>

          <div class="metric-card" style={{ display: 'flex', 'align-items': 'center', gap: '12px' }}>
            <Tv size={18} color={snapshot()?.widevine.ready ? 'var(--status-ok)' : 'var(--accent)'} />
            <div>
              <div style={{ 'font-weight': 500, 'font-size': '13px' }}>{dict().drm.title}</div>
              <div class="setting-desc">
                {snapshot()?.widevine.ready ? snapshot()?.widevine.statusText : dict().drm.stockNotice}
              </div>
            </div>
          </div>

          <Show
            when={permissions().length > 0}
            fallback={<div class="setting-desc">{dict().permissions.empty}</div>}
          >
            <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
              <For each={permissions()}>
                {(rule) => (
                  <div class="history-item">
                    <div>
                      <div style={{ 'font-weight': 500 }}>{rule.domain}</div>
                      <div class="setting-desc">
                        {rule.permission} · {rule.decision === 'allow' ? 'Allow' : 'Block'}
                      </div>
                    </div>
                    <button
                      class="chip-btn"
                      onClick={async () => {
                        if (!api) return;
                        setPermissions(await api.revokePermission(rule.domain, rule.permission));
                      }}
                    >
                      <Trash2 size={12} />
                      <span>{dict().permissions.revoke}</span>
                    </button>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </section>

        {/* Chrome / Edge / Brave Data Importer */}
        <section class="card-section">
          <div class="section-title">
            <Download size={16} color="var(--accent)" />
            <span>{dict().importer.title}</span>
          </div>
          <div class="setting-desc">{dict().importer.subtitle}</div>

          <Show
            when={profiles().length > 0}
            fallback={<div class="setting-desc">{dict().importer.noneFound}</div>}
          >
            <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
              <For each={profiles()}>
                {(prof) => (
                  <div class="history-item">
                    <div>
                      <div style={{ 'font-weight': 500 }}>{prof.label}</div>
                      <div class="setting-desc">
                        {prof.hasBookmarks ? 'Bookmarks' : ''}
                        {prof.hasBookmarks && prof.hasHistory ? ' · ' : ''}
                        {prof.hasHistory ? 'History' : ''}
                      </div>
                    </div>
                    <button
                      class="action-btn"
                      disabled={importingBrowser() !== null}
                      onClick={() => void runImport(prof.browser)}
                    >
                      <span>
                        {importingBrowser() === prof.browser
                          ? dict().importer.importing
                          : dict().importer.importAction}
                      </span>
                    </button>
                  </div>
                )}
              </For>
            </div>
          </Show>

          <Show when={importResult()}>
            {(res) => (
              <div class="metric-card" style={{ 'border-color': 'var(--border-accent)', color: 'var(--status-ok)' }}>
                {dict().importer.success}: {res().bookmarksImported} {dict().importer.bookmarksUnit},{' '}
                {res().historyImported} {dict().importer.historyUnit}.
              </div>
            )}
          </Show>
        </section>

        {/* End-to-End Encrypted Sync (Local Cloud Folder / WebDAV) */}
        <section class="card-section">
          <div class="section-title" style={{ 'justify-content': 'space-between' }}>
            <span style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <Cloud size={16} color="var(--accent)" />
              <span>{dict().sync.title}</span>
            </span>
            <button
              class="action-btn"
              disabled={syncing() || (syncConfig()?.mode ?? 'disabled') === 'disabled'}
              onClick={handleSyncNow}
            >
              <RefreshCw size={13} />
              <span>{syncing() ? dict().sync.syncing : dict().sync.syncNow}</span>
            </button>
          </div>
          <div class="setting-desc">{dict().sync.subtitle}</div>

          <div class="setting-row">
            <div class="setting-label">{dict().sync.modeLabel}</div>
            <select
              class="select-input"
              value={syncConfig()?.mode ?? 'disabled'}
              onChange={(e) => void handleSyncPatch({ mode: e.currentTarget.value as SyncBackendMode })}
            >
              <option value="disabled">{dict().sync.modeDisabled}</option>
              <option value="local-folder">{dict().sync.modeLocalFolder}</option>
              <option value="webdav">{dict().sync.modeWebdav}</option>
            </select>
          </div>

          <Show when={syncConfig()?.mode === 'local-folder'}>
            <div class="setting-row">
              <div>
                <div class="setting-label">{dict().sync.folderLabel}</div>
                <div class="setting-desc tabular">{syncConfig()?.folderPath || '—'}</div>
              </div>
              <button
                class="action-btn"
                onClick={async () => {
                  const chosen = await api?.pickSyncFolder();
                  if (chosen) {
                    const refreshed = await api?.getSyncConfig();
                    if (refreshed) setSyncConfig(refreshed);
                  }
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
                type="text"
                placeholder={dict().sync.webdavUrl}
                value={webdavUrl()}
                onInput={(e) => setWebdavUrl(e.currentTarget.value)}
              />
              <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '8px' }}>
                <input
                  class="history-search"
                  type="text"
                  placeholder={dict().sync.webdavUser}
                  value={webdavUser()}
                  onInput={(e) => setWebdavUser(e.currentTarget.value)}
                />
                <input
                  class="history-search"
                  type="password"
                  placeholder={syncConfig()?.hasWebdavPassword ? '•••••••• (saved)' : dict().sync.webdavPass}
                  value={webdavPass()}
                  onInput={(e) => setWebdavPass(e.currentTarget.value)}
                />
              </div>
            </div>
          </Show>

          <Show when={(syncConfig()?.mode ?? 'disabled') !== 'disabled'}>
            <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
              <div class="setting-label">{dict().sync.passphrase}</div>
              <input
                class="history-search"
                type="password"
                placeholder={syncConfig()?.hasPassphrase ? '•••••••• (Passphrase đã lưu an toàn qua DPAPI)' : dict().sync.passphraseHint}
                value={syncPassphrase()}
                onInput={(e) => setSyncPassphrase(e.currentTarget.value)}
              />
            </div>

            <div class="setting-row">
              <div class="setting-label">{dict().sync.includeVault}</div>
              <Toggle
                on={Boolean(syncConfig()?.includeVault)}
                onToggle={() => void handleSyncPatch({ includeVault: !syncConfig()?.includeVault })}
              />
            </div>

            <Show when={syncConfig()?.lastSyncedAt}>
              <div class="setting-desc tabular">
                {dict().sync.lastSync}: {new Date(syncConfig()!.lastSyncedAt!).toLocaleString('vi-VN')} ·{' '}
                {syncConfig()?.lastSyncSummary}
              </div>
            </Show>
          </Show>

          <Show when={syncResult()}>
            {(r) => (
              <div
                class="metric-card"
                style={{
                  color: r().ok ? 'var(--status-ok)' : 'var(--status-danger)',
                  'border-color': r().ok ? 'var(--border-accent)' : 'var(--status-danger)',
                }}
              >
                {r().ok
                  ? `Sync OK · ${r().bookmarksMerged} bookmarks · ${r().speedDialMerged} speed dial · ${r().customRulesMerged} rules`
                  : r().error}
              </div>
            )}
          </Show>
        </section>

        {/* General & Search */}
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
        </section>
      </div>
    </div>
  );
};
