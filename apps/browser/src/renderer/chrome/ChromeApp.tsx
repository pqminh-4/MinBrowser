import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  type Component,
} from 'solid-js';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  BookOpen,
  Briefcase,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns2,
  Cpu,
  Download,
  ExternalLink,
  EyeOff,
  FileText,
  FolderPlus,
  Globe,
  History,
  KeyRound,
  LayoutPanelLeft,
  Lock,
  MessageCircle,
  Minus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  PictureInPicture2,
  Pin,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  Sparkles,
  Square,
  Star,
  SunMoon,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-solid';
import {
  DEFAULT_SETTINGS,
  DEFAULT_WEB_PANELS,
  extractHostname,
  formatDisplayUrl,
  getDict,
  type BrowserSnapshot,
  type TabState,
  type WebPanelItem,
  type Workspace,
} from '@minbrowser/shared';
import { BrandMark } from './BrandMark';
import { Overlays, type OverlayKind } from './Overlays';

const FALLBACK_SNAPSHOT: BrowserSnapshot = {
  isIncognito: false,
  workspaces: [
    { id: 'ws-work', name: 'Công việc', icon: 'briefcase', accentColor: '#7DA6B8', partition: 'persist:ws-work', sortOrder: 0 },
  ],
  activeWorkspaceId: 'ws-work',
  tabGroups: [],
  tabs: [],
  activeTabId: null,
  splitTabId: null,
  splitRatio: 0.5,
  peek: { open: false, url: '', title: '', isLoading: false },
  activeWebPanelId: null,
  webPanels: DEFAULT_WEB_PANELS,
  settings: DEFAULT_SETTINGS,
  shield: {
    totalBlocked: 0,
    sessionBlocked: 0,
    activeTabBlocked: 0,
    activeTabEnabled: true,
    activeTabDomain: 'min://newtab',
    recentBlocked: [],
    customRulesForSite: [],
    engineReady: true,
    engineBackend: 'rust-flatbuffers',
    engineLoadMs: 0,
    ruleCount: 0,
    listsUpdatedAt: null,
    activeLists: [],
  },
  eco: {
    totalMemoryMB: 0,
    shellMemoryMB: 0,
    activeRendererCount: 0,
    hibernatedTabCount: 0,
    estimatedSavedMB: 0,
  },
  media: null,
  downloads: [],
  activeDownloadsCount: 0,
  extensions: [],
  pendingPermission: null,
  pendingSaveCredential: null,
  findState: { open: false, query: '', activeMatchOrdinal: 0, matches: 0, matchCase: false },
  widevine: { supported: false, ready: false, version: null, statusText: '' },
  bookmarksBarItems: [],
  isMaximized: false,
  isFullscreen: false,
};

const GROUP_COLORS = ['#7DA6B8', '#9AA899', '#C8A97E', '#B88894', '#8B95B8'];

export const ChromeApp: Component = () => {
  const api = window.minBrowser!;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot>(FALLBACK_SNAPSHOT);
  const [overlay, setOverlay] = createSignal<OverlayKind>(null);
  const [overlayInitialQuery, setOverlayInitialQuery] = createSignal('');
  const [findInputValue, setFindInputValue] = createSignal('');
  const [inlinePrompt, setInlinePrompt] = createSignal<{
    kind: 'rename-workspace' | 'rename-group';
    id: string;
    value: string;
  } | null>(null);
  const [canScrollLeft, setCanScrollLeft] = createSignal(false);
  const [canScrollRight, setCanScrollRight] = createSignal(false);

  let findInputRef: HTMLInputElement | undefined;
  let inlineInputRef: HTMLInputElement | undefined;
  let hTabsRef: HTMLDivElement | undefined;

  const syncHTabScroll = () => {
    const el = hTabsRef;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  };

  const scrollHTabs = (delta: number) => {
    hTabsRef?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const dict = createMemo(() => getDict(snapshot().settings.locale));
  const settings = createMemo(() => snapshot().settings);

  const activeTab = createMemo<TabState | null>(
    () => snapshot().tabs.find((t) => t.id === snapshot().activeTabId) ?? null,
  );

  const workspaceTabs = createMemo(() =>
    snapshot().tabs.filter((t) => t.workspaceId === snapshot().activeWorkspaceId),
  );
  const workspaceGroups = createMemo(() =>
    snapshot().tabGroups.filter((g) => g.workspaceId === snapshot().activeWorkspaceId),
  );
  const pinnedTabs = createMemo(() => workspaceTabs().filter((t) => t.isPinned));
  const ungroupedTabs = createMemo(() => workspaceTabs().filter((t) => !t.isPinned && !t.groupId));
  const horizontalTabs = createMemo(() => [
    ...pinnedTabs(),
    ...workspaceTabs().filter((t) => !t.isPinned),
  ]);
  const groupColorById = createMemo(() => {
    const map = new Map<string, string>();
    for (const g of workspaceGroups()) map.set(g.id, g.color);
    return map;
  });
  const enabledPopupExtensions = createMemo(() =>
    snapshot().extensions.filter((e) => e.enabled && (e.popupPath || e.optionsPage)),
  );

  const openOverlay = (kind: OverlayKind, seed = '') => {
    setOverlayInitialQuery(seed);
    setOverlay(kind);
    void api.openOverlay();
  };

  const closeOverlay = () => {
    setOverlay(null);
    void api.closeOverlay();
  };

  createEffect(() => {
    const s = settings();
    const resolvedMode = snapshot().isIncognito
      ? 'dark'
      : s.colorMode === 'system'
        ? window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : s.colorMode;
    document.documentElement.dataset.theme = snapshot().isIncognito ? 'quiet-architectural' : s.themePreset;
    document.documentElement.dataset.mode = resolvedMode;
  });

  createEffect(() => {
    if (snapshot().findState.open) {
      queueMicrotask(() => {
        findInputRef?.focus();
        findInputRef?.select();
      });
    }
  });

  createEffect(() => {
    const isHorizontal = settings().layoutMode === 'horizontal';
    const tabCount = horizontalTabs().length;
    const activeId = snapshot().activeTabId;
    if (!isHorizontal) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    void tabCount;
    const raf = requestAnimationFrame(() => {
      if (activeId && hTabsRef) {
        const activeEl = hTabsRef.querySelector<HTMLElement>(`[data-htab-id="${activeId}"]`);
        activeEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
      syncHTabScroll();
    });
    const el = hTabsRef;
    let ro: ResizeObserver | undefined;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => syncHTabScroll());
      ro.observe(el);
    }
    onCleanup(() => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    });
  });

  onMount(() => {
    void api.getSnapshot().then((initial) => {
      if (initial) setSnapshot(initial);
    });

    const offState = api.onStateUpdated((next) => setSnapshot(next));
    const offOmnibox = api.onFocusOmnibox(() => {
      const url = activeTab()?.url ?? '';
      openOverlay('omnibox', url === 'min://newtab' ? '' : url);
    });
    const offCmd = api.onToggleCommandPalette(() => {
      if (overlay() === 'command') closeOverlay();
      else openOverlay('command', '');
    });
    const offFind = api.onFindInPage(() => {
      queueMicrotask(() => {
        findInputRef?.focus();
        findInputRef?.select();
      });
    });
    const offInlinePrompt = api.onInlinePrompt((p) => {
      setInlinePrompt({ kind: p.kind, id: p.id, value: p.currentValue });
      queueMicrotask(() => {
        inlineInputRef?.focus();
        inlineInputRef?.select();
      });
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (inlinePrompt()) {
          setInlinePrompt(null);
          void api.closeOverlay();
        } else if (overlay()) closeOverlay();
        else if (snapshot().peek.open) void api.closePeek();
        else if (snapshot().findState.open) void api.closeFind();
      }
    };
    window.addEventListener('keydown', onKey);

    onCleanup(() => {
      offState();
      offOmnibox();
      offCmd();
      offFind();
      offInlinePrompt();
      window.removeEventListener('keydown', onKey);
    });
  });

  const renderWorkspaceIcon = (icon: Workspace['icon']) => {
    switch (icon) {
      case 'briefcase':
        return <Briefcase size={14} />;
      case 'user':
        return <User size={14} />;
      case 'sparkles':
        return <Sparkles size={14} />;
      default:
        return <Globe size={14} />;
    }
  };

  const renderPanelIcon = (icon: WebPanelItem['icon']) => {
    switch (icon) {
      case 'message':
        return <MessageCircle size={15} />;
      case 'send':
        return <Send size={15} />;
      case 'sparkles':
        return <Sparkles size={15} />;
      case 'file-text':
        return <FileText size={15} />;
      default:
        return <Globe size={15} />;
    }
  };

  const renderFavicon = (tab: TabState) => {
    if (tab.isHibernated) {
      return (
        <span class="tab-favicon" title={dict().sidebar.sleeping}>
          <Moon size={11} color="var(--accent)" />
        </span>
      );
    }
    if (tab.favicon) {
      return (
        <span class="tab-favicon">
          <img src={tab.favicon} alt="" />
        </span>
      );
    }
    const letter = (extractHostname(tab.url)[0] ?? 'M').toUpperCase();
    return <span class="tab-favicon">{tab.url.startsWith('min://') ? <BrandMark size={11} /> : letter}</span>;
  };

  const displayAddress = () => {
    const tab = activeTab();
    if (!tab) return 'min://newtab';
    if (tab.url === 'min://newtab' || tab.url === 'min://newtab/') return 'min://newtab';
    return formatDisplayUrl(tab.url) || tab.url;
  };

  const toggleLayout = () => {
    void api.updateSettings({
      layoutMode: settings().layoutMode === 'vertical' ? 'horizontal' : 'vertical',
    });
  };

  const toggleCollapse = () => {
    void api.updateSettings({
      sidebarCollapsed: !settings().sidebarCollapsed,
    });
  };

  const toggleActiveBookmark = () => {
    const tab = activeTab();
    if (!tab || tab.url.startsWith('min://')) return;
    void api.toggleBookmark({ title: tab.title, url: tab.url, favicon: tab.favicon });
  };

  const createQuickGroup = () => {
    const idx = workspaceGroups().length;
    const color = GROUP_COLORS[idx % GROUP_COLORS.length];
    const name = settings().locale === 'vi' ? `Nhóm ${idx + 1}` : `Group ${idx + 1}`;
    void api.createTabGroup(name, color, activeTab()?.id);
  };

  const renderTabRow = (tab: TabState) => (
    <div
      class="tab-row"
      classList={{
        active: tab.id === snapshot().activeTabId,
        split: tab.id === snapshot().splitTabId,
        hibernated: tab.isHibernated,
      }}
      onClick={() => void api.activateTab(tab.id)}
      onMouseDown={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          void api.closeTab(tab.id);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        void api.showContextMenu({ kind: 'tab', tabId: tab.id, x: e.clientX, y: e.clientY });
      }}
      title={
        tab.isHibernated
          ? `${tab.title} — ${dict().sidebar.sleeping}`
          : tab.memoryKB > 0
            ? `${tab.title} (${Math.round(tab.memoryKB / 1024)} MB)`
            : tab.title
      }
    >
      {renderFavicon(tab)}
      <Show when={!settings().sidebarCollapsed}>
        <span class="tab-title">{tab.title}</span>

        <div class="tab-meta-actions">
          <Show when={tab.isAudioPlaying}>
            <button
              class="tab-micro-btn always-visible"
              onClick={(e) => {
                e.stopPropagation();
                void api.toggleMuteTab(tab.id);
              }}
              title={tab.isMuted ? dict().sidebar.unmuteTab : dict().sidebar.muteTab}
            >
              {tab.isMuted ? <VolumeX size={12} /> : <Volume2 size={12} color="var(--accent)" />}
            </button>
          </Show>

          <Show when={!tab.isHibernated && tab.memoryKB > 0}>
            <span class="tab-ram-badge tabular">{Math.round(tab.memoryKB / 1024)}M</span>
          </Show>

          <Show when={!tab.isHibernated && tab.id !== snapshot().activeTabId && !tab.url.startsWith('min://')}>
            <button
              class="tab-micro-btn"
              onClick={(e) => {
                e.stopPropagation();
                void api.hibernateTab(tab.id);
              }}
              title={dict().sidebar.sleepTab}
            >
              <Moon size={12} />
            </button>
          </Show>

          <button
            class="tab-micro-btn"
            onClick={(e) => {
              e.stopPropagation();
              void api.togglePinTab(tab.id);
            }}
            title={dict().sidebar.pinTab}
          >
            <Pin size={11} />
          </button>

          <button
            class="tab-micro-btn"
            onClick={(e) => {
              e.stopPropagation();
              void api.closeTab(tab.id);
            }}
            title={dict().sidebar.closeTab}
          >
            <X size={12} />
          </button>
        </div>
      </Show>
    </div>
  );

  const renderOmniboxPill = (wide = false) => (
    <button
      class="url-pill topbar-omnibox no-drag"
      classList={{ wide }}
      onClick={() =>
        openOverlay('omnibox', activeTab()?.url === 'min://newtab' ? '' : activeTab()?.url ?? '')
      }
      onContextMenu={(e) => {
        e.preventDefault();
        void api.showContextMenu({ kind: 'omnibox', x: e.clientX, y: e.clientY });
      }}
      title={`${displayAddress()} (Ctrl+L)`}
    >
      <Show
        when={activeTab() && activeTab()!.url !== 'min://newtab' && activeTab()!.url !== 'min://newtab/'}
        fallback={<Search size={12} color="var(--text-muted)" />}
      >
        <Show
          when={activeTab()!.url.startsWith('http://')}
          fallback={<Lock size={12} color="var(--text-muted)" />}
        >
          <Globe size={12} color="var(--text-muted)" />
        </Show>
      </Show>
      <span class="url-pill-text">{displayAddress()}</span>
      <span class="kbd-chip">Ctrl+K</span>
    </button>
  );

  const renderToolbarActions = (includeQuickNav = false) => (
    <>
      {/* Active Zoom Pill (only visible when !== 100%) */}
      <Show when={activeTab() && Math.abs((activeTab()!.zoomFactor || 1) - 1) > 0.01}>
        <button
          class="pill-btn"
          onClick={() => void api.zoomReset()}
          title={dict().toolbar.zoomReset}
        >
          <span class="tabular">{Math.round((activeTab()!.zoomFactor || 1) * 100)}%</span>
        </button>
      </Show>

      {/* 1-Click Reader Mode, Smart Dark Mode, Screenshot & Bookmark Star for public web pages */}
      <Show when={activeTab() && !activeTab()!.url.startsWith('min://')}>
        <button
          class="icon-btn"
          classList={{ active: Boolean(activeTab()?.isReaderMode) }}
          onClick={() => void api.toggleReaderMode()}
          title={dict().toolbar.readerMode}
        >
          <BookOpen size={14} />
        </button>
        <button
          class="icon-btn"
          classList={{ active: Boolean(activeTab()?.isDarkMode) }}
          onClick={() => void api.toggleSmartDarkMode()}
          title={dict().toolbar.smartDark}
        >
          <SunMoon size={14} />
        </button>
        <button
          class="icon-btn"
          onClick={(e) => void api.captureScreenshot(e.shiftKey ? 'fullpage' : 'visible')}
          title={`${dict().toolbar.screenshot} (Shift+Click: Full-Page)`}
        >
          <Camera size={14} />
        </button>
        <button
          class="icon-btn"
          classList={{ active: Boolean(activeTab()?.isBookmarked) }}
          onClick={toggleActiveBookmark}
          title={activeTab()?.isBookmarked ? dict().toolbar.bookmarkRemove : dict().toolbar.bookmarkAdd}
        >
          <Star
            size={14}
            fill={activeTab()?.isBookmarked ? 'var(--accent)' : 'none'}
            color={activeTab()?.isBookmarked ? 'var(--accent)' : 'currentColor'}
          />
        </button>
      </Show>

      {/* Installed Extension Popup Shortcuts */}
      <For each={enabledPopupExtensions()}>
        {(ext) => (
          <button
            class="ext-mini-btn"
            onClick={() => void api.openExtensionPopup(ext.id)}
            title={ext.name}
          >
            <Show when={ext.iconDataUrl} fallback={<Puzzle size={13} color="var(--accent)" />}>
              <img src={ext.iconDataUrl!} alt="" style={{ width: '15px', height: '15px', 'object-fit': 'contain' }} />
            </Show>
          </button>
        )}
      </For>

      <button
        class="pill-btn"
        classList={{ active: overlay() === 'eco' }}
        onClick={() => (overlay() === 'eco' ? closeOverlay() : openOverlay('eco'))}
        title={dict().eco.title}
      >
        <Cpu size={12} />
        <span class="tabular">{snapshot().eco.totalMemoryMB || '—'} MB</span>
        <Show when={snapshot().eco.hibernatedTabCount > 0}>
          <Moon size={11} color="var(--accent)" />
        </Show>
      </button>

      <button
        class="icon-btn"
        classList={{ active: Boolean(snapshot().splitTabId) }}
        onClick={() => void api.toggleSplitView()}
        title={`${dict().toolbar.splitView} (Ctrl+Shift+S)`}
      >
        <Columns2 size={15} />
      </button>

      <Show when={snapshot().splitTabId}>
        <button
          class="icon-btn"
          onClick={() => void api.swapSplitPanes()}
          title={dict().toolbar.splitSwap}
        >
          <ArrowLeftRight size={14} />
        </button>
      </Show>

      <button
        class="pill-btn"
        classList={{ active: overlay() === 'shield' }}
        onClick={() => (overlay() === 'shield' ? closeOverlay() : openOverlay('shield'))}
        title={dict().toolbar.shield}
      >
        <Shield size={13} color={snapshot().shield.activeTabEnabled ? 'var(--accent)' : 'var(--text-muted)'} />
        <Show
          when={snapshot().shield.activeTabBlocked > 0}
          fallback={<span class="shield-dot" classList={{ paused: !snapshot().shield.activeTabEnabled }} />}
        >
          <span class="tabular">{snapshot().shield.activeTabBlocked}</span>
        </Show>
      </button>

      <Show when={includeQuickNav}>
        <button
          class="icon-btn"
          style={{ position: 'relative' }}
          onClick={() => void api.createTab('min://downloads')}
          title={`${dict().toolbar.downloads} (Ctrl+J)`}
        >
          <Download size={14} />
          <Show when={snapshot().activeDownloadsCount > 0}>
            <span class="dl-badge tabular">{snapshot().activeDownloadsCount}</span>
          </Show>
        </button>
        <button
          class="icon-btn"
          onClick={() => void api.createTab('min://settings')}
          title={`${dict().toolbar.settings} (Ctrl+,)`}
        >
          <Settings size={14} />
        </button>
      </Show>

      <button
        class="icon-btn"
        onClick={toggleLayout}
        title={
          settings().layoutMode === 'vertical'
            ? dict().sidebar.switchToHorizontal
            : dict().sidebar.switchToVertical
        }
      >
        <LayoutPanelLeft size={15} />
      </button>
    </>
  );

  const renderWinControls = () => (
    <div class="win-controls">
      <button class="win-btn" onClick={() => void api.minimizeWindow()} aria-label="Minimize">
        <Minus size={14} />
      </button>
      <button class="win-btn" onClick={() => void api.toggleMaximizeWindow()} aria-label="Maximize">
        <Square size={11} />
      </button>
      <button class="win-btn close" onClick={() => void api.closeWindow()} aria-label="Close">
        <X size={15} />
      </button>
    </div>
  );

  return (
    <div class="shell">
      {/* Top Window Chrome: Vertical (1-row) vs Horizontal (2-row Chrome/Edge layout) */}
      <Show
        when={settings().layoutMode === 'horizontal'}
        fallback={
          <header class="topbar">
            <div class="topbar-left no-drag">
              <div class="brand-inline">
                <BrandMark size={16} />
                <span>{dict().appName}</span>
                <Show when={snapshot().isIncognito}>
                  <span class="incognito-pill">
                    <EyeOff size={11} />
                    <span>{dict().incognitoBadge}</span>
                  </span>
                </Show>
              </div>

              <button
                class="icon-btn"
                disabled={!activeTab()?.canGoBack}
                onClick={() => void api.goBack()}
                title={dict().toolbar.back}
              >
                <ArrowLeft size={14} />
              </button>
              <button
                class="icon-btn"
                disabled={!activeTab()?.canGoForward}
                onClick={() => void api.goForward()}
                title={dict().toolbar.forward}
              >
                <ArrowRight size={14} />
              </button>
              <button
                class="icon-btn"
                onClick={() => (activeTab()?.isLoading ? void api.stop() : void api.reload())}
                title={activeTab()?.isLoading ? dict().toolbar.stop : dict().toolbar.reload}
              >
                {activeTab()?.isLoading ? <X size={14} /> : <RefreshCw size={13} />}
              </button>
              <button
                class="icon-btn"
                onClick={() => void api.createTab('min://newtab')}
                title={`${dict().newTabButton} (Ctrl+T)`}
              >
                <Plus size={15} />
              </button>
            </div>

            <div class="topbar-omnibox-slot">{renderOmniboxPill(false)}</div>

            <div class="topbar-right no-drag">
              {renderToolbarActions(false)}
              {renderWinControls()}
            </div>
          </header>
        }
      >
        <div class="h-chrome-stack">
          {/* Row 1: Full-width Horizontal Tab Strip + Compact Workspaces + Window Controls */}
          <div class="h-tabbar">
            <div class="h-tabbar-left no-drag">
              <div class="brand-compact" title={dict().appName}>
                <BrandMark size={15} />
              </div>
              <Show when={snapshot().isIncognito}>
                <span class="incognito-pill">
                  <EyeOff size={11} />
                  <span>{dict().incognitoBadge}</span>
                </span>
              </Show>
              <div class="h-ws-group">
                <For each={snapshot().workspaces}>
                  {(ws) => (
                    <button
                      class="h-ws-btn"
                      classList={{ active: ws.id === snapshot().activeWorkspaceId }}
                      onClick={() => void api.switchWorkspace(ws.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        void api.showContextMenu({ kind: 'workspace', workspaceId: ws.id, x: e.clientX, y: e.clientY });
                      }}
                      title={ws.name}
                    >
                      {renderWorkspaceIcon(ws.icon)}
                      <Show when={ws.id === snapshot().activeWorkspaceId}>
                        <span class="h-ws-indicator" style={{ background: ws.accentColor }} />
                      </Show>
                    </button>
                  )}
                </For>
              </div>
              <span class="h-sep" />
            </div>

            <div class="h-tabstrip-shell">
              <Show when={canScrollLeft()}>
                <button
                  class="h-scroll-btn no-drag"
                  onClick={() => scrollHTabs(-240)}
                  title={dict().toolbar.scrollTabsLeft}
                >
                  <ChevronLeft size={14} />
                </button>
              </Show>

              <div
                ref={hTabsRef}
                class="h-tabs-strip no-drag"
                classList={{
                  'fade-left': canScrollLeft(),
                  'fade-right': canScrollRight(),
                  dense: horizontalTabs().length >= 10,
                }}
                onScroll={syncHTabScroll}
                onWheel={(e) => {
                  if (!hTabsRef) return;
                  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    e.preventDefault();
                    hTabsRef.scrollLeft += e.deltaY;
                    syncHTabScroll();
                  }
                }}
              >
                <For each={horizontalTabs()}>
                  {(tab) => {
                    const groupColor = () => (tab.groupId ? groupColorById().get(tab.groupId) : undefined);
                    return (
                      <div
                        data-htab-id={tab.id}
                        class="h-tab"
                        classList={{
                          active: tab.id === snapshot().activeTabId,
                          split: tab.id === snapshot().splitTabId,
                          hibernated: tab.isHibernated,
                          pinned: tab.isPinned,
                        }}
                        onClick={() => void api.activateTab(tab.id)}
                        onMouseDown={(e) => {
                          if (e.button === 1) {
                            e.preventDefault();
                            void api.closeTab(tab.id);
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          void api.showContextMenu({ kind: 'tab', tabId: tab.id, x: e.clientX, y: e.clientY });
                        }}
                        title={
                          tab.isHibernated
                            ? `${tab.title} — ${dict().sidebar.sleeping}`
                            : tab.title
                        }
                      >
                        <Show when={groupColor()}>
                          {(color) => <span class="h-tab-group-dot" style={{ background: color() }} />}
                        </Show>
                        {renderFavicon(tab)}
                        <Show when={!tab.isPinned}>
                          <span class="tab-title">{tab.title}</span>
                          <Show when={tab.isAudioPlaying}>
                            <button
                              class="tab-micro-btn always-visible"
                              onClick={(e) => {
                                e.stopPropagation();
                                void api.toggleMuteTab(tab.id);
                              }}
                              title={tab.isMuted ? dict().sidebar.unmuteTab : dict().sidebar.muteTab}
                            >
                              {tab.isMuted ? <VolumeX size={11} /> : <Volume2 size={11} color="var(--accent)" />}
                            </button>
                          </Show>
                          <button
                            class="tab-micro-btn h-tab-close"
                            onClick={(e) => {
                              e.stopPropagation();
                              void api.closeTab(tab.id);
                            }}
                            title={dict().sidebar.closeTab}
                          >
                            <X size={11} />
                          </button>
                        </Show>
                      </div>
                    );
                  }}
                </For>
              </div>

              <Show when={canScrollRight()}>
                <button
                  class="h-scroll-btn no-drag"
                  onClick={() => scrollHTabs(240)}
                  title={dict().toolbar.scrollTabsRight}
                >
                  <ChevronRight size={14} />
                </button>
              </Show>

              <button
                class="icon-btn h-newtab-btn no-drag"
                onClick={() => void api.createTab('min://newtab')}
                title={`${dict().newTabButton} (Ctrl+T)`}
              >
                <Plus size={14} />
              </button>

              <button
                class="icon-btn h-alltabs-btn no-drag"
                onClick={() => openOverlay('command', '')}
                title={dict().toolbar.searchTabs}
              >
                <ChevronDown size={13} />
              </button>
            </div>

            <div class="h-tabbar-right no-drag">{renderWinControls()}</div>
          </div>

          {/* Row 2: Navigation + Centered Address Bar + Browser Tools */}
          <div class="h-navbar">
            <div class="h-navbar-left no-drag">
              <button
                class="icon-btn"
                disabled={!activeTab()?.canGoBack}
                onClick={() => void api.goBack()}
                title={dict().toolbar.back}
              >
                <ArrowLeft size={14} />
              </button>
              <button
                class="icon-btn"
                disabled={!activeTab()?.canGoForward}
                onClick={() => void api.goForward()}
                title={dict().toolbar.forward}
              >
                <ArrowRight size={14} />
              </button>
              <button
                class="icon-btn"
                onClick={() => (activeTab()?.isLoading ? void api.stop() : void api.reload())}
                title={activeTab()?.isLoading ? dict().toolbar.stop : dict().toolbar.reload}
              >
                {activeTab()?.isLoading ? <X size={14} /> : <RefreshCw size={13} />}
              </button>
            </div>

            <div class="topbar-omnibox-slot">{renderOmniboxPill(true)}</div>

            <div class="h-navbar-right no-drag">{renderToolbarActions(true)}</div>
          </div>
        </div>
      </Show>

      {/* Main Frame Row */}
      <div class="body-row">
        <Show when={settings().layoutMode === 'vertical'}>
          <aside class="sidebar" classList={{ collapsed: settings().sidebarCollapsed }}>
            <div class="sidebar-header">
              <Show when={!settings().sidebarCollapsed}>
                <div class="sidebar-brand">
                  <BrandMark size={18} />
                  <span>{dict().brandShort}</span>
                </div>
              </Show>
              <div class="sidebar-actions">
                <Show when={!settings().sidebarCollapsed}>
                  <button
                    class="icon-btn"
                    onClick={createQuickGroup}
                    title={dict().sidebar.newGroup}
                  >
                    <FolderPlus size={14} />
                  </button>
                </Show>
                <button
                  class="icon-btn"
                  onClick={toggleCollapse}
                  title={settings().sidebarCollapsed ? dict().sidebar.expand : dict().sidebar.collapse}
                >
                  {settings().sidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
                </button>
              </div>
            </div>

            {/* Workspaces */}
            <div class="workspace-list">
              <For each={snapshot().workspaces}>
                {(ws) => (
                  <button
                    class="workspace-btn"
                    classList={{ active: ws.id === snapshot().activeWorkspaceId }}
                    onClick={() => void api.switchWorkspace(ws.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      void api.showContextMenu({ kind: 'workspace', workspaceId: ws.id, x: e.clientX, y: e.clientY });
                    }}
                    title={ws.name}
                  >
                    {renderWorkspaceIcon(ws.icon)}
                    <Show when={!settings().sidebarCollapsed}>
                      <span>{ws.name}</span>
                      <Show when={ws.id === snapshot().activeWorkspaceId}>
                        <span class="workspace-dot" style={{ background: ws.accentColor }} />
                      </Show>
                    </Show>
                  </button>
                )}
              </For>
            </div>

            <div class="divider" />

            {/* Pinned Sites Grid */}
            <Show when={!settings().sidebarCollapsed && pinnedTabs().length > 0}>
              <div class="pinned-grid">
                <For each={pinnedTabs()}>
                  {(tab) => (
                    <button
                      class="pinned-tile"
                      classList={{ active: tab.id === snapshot().activeTabId }}
                      onClick={() => void api.activateTab(tab.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        void api.showContextMenu({ kind: 'tab', tabId: tab.id, x: e.clientX, y: e.clientY });
                      }}
                      title={tab.title}
                    >
                      {renderFavicon(tab)}
                    </button>
                  )}
                </For>
              </div>
            </Show>

            {/* Vertical Tabs List (Grouped + Ungrouped) */}
            <div class="tabs-section">
              <For each={workspaceGroups()}>
                {(group) => {
                  const groupTabs = createMemo(() => workspaceTabs().filter((t) => !t.isPinned && t.groupId === group.id));
                  return (
                    <div style={{ display: 'flex', 'flex-direction': 'column', gap: '3px', 'margin-bottom': '4px' }}>
                      <Show when={!settings().sidebarCollapsed}>
                        <div
                          class="group-header"
                          onClick={() => void api.toggleTabGroupCollapse(group.id)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            void api.showContextMenu({ kind: 'tab-group', groupId: group.id, x: e.clientX, y: e.clientY });
                          }}
                        >
                          {group.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                          <span class="group-dot" style={{ background: group.color }} />
                          <span style={{ flex: 1 }}>{group.name}</span>
                          <span class="tabular" style={{ color: 'var(--text-muted)' }}>
                            {groupTabs().length}
                          </span>
                          <button
                            class="tab-micro-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              void api.deleteTabGroup(group.id);
                            }}
                            title="Ungroup"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      </Show>
                      <Show when={!group.collapsed || settings().sidebarCollapsed}>
                        <For each={groupTabs()}>{(tab) => renderTabRow(tab)}</For>
                      </Show>
                    </div>
                  );
                }}
              </For>

              <For each={ungroupedTabs()}>{(tab) => renderTabRow(tab)}</For>

              <button
                class="new-tab-row"
                onClick={() => void api.createTab('min://newtab')}
                title={`${dict().newTabButton} (Ctrl+T)`}
              >
                <Plus size={14} />
                <Show when={!settings().sidebarCollapsed}>
                  <span>{dict().newTabButton}</span>
                </Show>
              </button>
            </div>

            {/* Enhanced Sidebar Mini Media Controller (Play/Pause, PiP, Mute) */}
            <Show when={!settings().sidebarCollapsed && snapshot().media}>
              {(media) => (
                <div class="media-card">
                  <div class="media-info" onClick={() => void api.activateTab(media().tabId)}>
                    <div class="media-title">{media().title}</div>
                    <div class="media-domain">
                      {dict().sidebar.nowPlaying} · {media().domain}
                    </div>
                  </div>
                  <button
                    class="icon-btn"
                    onClick={() => void api.toggleMediaPlayPause(media().tabId)}
                    title="Play / Pause"
                  >
                    <Pause size={13} />
                  </button>
                  <button
                    class="icon-btn"
                    onClick={() => void api.togglePictureInPicture(media().tabId)}
                    title={dict().toolbar.pip}
                  >
                    <PictureInPicture2 size={13} />
                  </button>
                  <button
                    class="icon-btn"
                    onClick={() => void api.toggleMuteTab(media().tabId)}
                    title={media().isMuted ? dict().sidebar.unmuteTab : dict().sidebar.muteTab}
                  >
                    {media().isMuted ? <VolumeX size={14} /> : <Volume2 size={14} color="var(--accent)" />}
                  </button>
                </div>
              )}
            </Show>

            {/* Bottom Utility Footer */}
            <div class="sidebar-footer">
              <button
                class="icon-btn"
                onClick={() => void api.createTab('min://settings')}
                title={`${dict().toolbar.settings} (Ctrl+,)`}
              >
                <Settings size={15} />
              </button>
              <Show when={!settings().sidebarCollapsed}>
                <button
                  class="icon-btn"
                  onClick={() => void api.createTab('min://bookmarks')}
                  title={`${dict().toolbar.bookmarks} (Ctrl+Shift+O)`}
                >
                  <Bookmark size={15} />
                </button>
                <button
                  class="icon-btn"
                  onClick={() => void api.createTab('min://passwords')}
                  title={dict().toolbar.passwords}
                >
                  <KeyRound size={15} />
                </button>
                <button
                  class="icon-btn"
                  style={{ position: 'relative' }}
                  onClick={() => void api.createTab('min://downloads')}
                  title={`${dict().toolbar.downloads} (Ctrl+J)`}
                >
                  <Download size={15} />
                  <Show when={snapshot().activeDownloadsCount > 0}>
                    <span class="dl-badge tabular">{snapshot().activeDownloadsCount}</span>
                  </Show>
                </button>
                <button
                  class="icon-btn"
                  onClick={() => void api.createTab('min://extensions')}
                  title={dict().toolbar.extensions}
                >
                  <Puzzle size={15} />
                </button>
                <button
                  class="icon-btn"
                  onClick={() => void api.createTab('min://history')}
                  title={`${dict().toolbar.history} (Ctrl+H)`}
                >
                  <History size={15} />
                </button>
                <button
                  class="icon-btn"
                  onClick={() => void api.openIncognitoWindow()}
                  title={dict().toolbar.incognito}
                >
                  <EyeOff size={15} />
                </button>
              </Show>
            </div>
          </aside>
        </Show>

        {/* Viewport Column: Bookmarks Strip + Find Strip + Permission Strip + Live WebContentsView Stage */}
        <div
          class="viewport-column"
          style={{ 'margin-left': settings().layoutMode === 'horizontal' ? '8px' : '0px' }}
        >
          {/* Optional Quick Bookmarks Bar */}
          <Show when={settings().showBookmarksBar}>
            <div class="viewport-strip bookmarks-strip">
              <For each={snapshot().bookmarksBarItems}>
                {(bm) => (
                  <button
                    class="bm-bar-item"
                    onClick={() => void api.navigate(bm.url)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      void api.showContextMenu({
                        kind: 'bookmark',
                        bookmarkId: bm.id,
                        url: bm.url,
                        title: bm.title,
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }}
                    title={bm.url}
                  >
                    {bm.title}
                  </button>
                )}
              </For>
            </div>
          </Show>

          {/* Non-intrusive Find-in-Page Bar (Ctrl+F) */}
          <Show when={snapshot().findState.open}>
            <div class="viewport-strip find-strip">
              <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <Search size={14} color="var(--text-muted)" />
                <input
                  ref={findInputRef}
                  class="find-input"
                  type="text"
                  value={findInputValue()}
                  placeholder={dict().find.placeholder}
                  onInput={(e) => {
                    const val = e.currentTarget.value;
                    setFindInputValue(val);
                    void api.findQuery(val, snapshot().findState.matchCase);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (e.shiftKey) void api.findPrev();
                      else void api.findNext();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      void api.closeFind();
                    }
                  }}
                />
                <span class="tabular" style={{ 'font-size': '11.5px', color: 'var(--text-muted)', 'min-width': '48px' }}>
                  {snapshot().findState.matches > 0
                    ? `${snapshot().findState.activeMatchOrdinal} / ${snapshot().findState.matches}`
                    : dict().find.noResults}
                </span>
              </div>

              <div style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}>
                <button
                  class="pill-btn"
                  classList={{ active: snapshot().findState.matchCase }}
                  onClick={() => void api.findQuery(findInputValue(), !snapshot().findState.matchCase)}
                  title={dict().find.matchCase}
                >
                  Aa
                </button>
                <button class="icon-btn" onClick={() => void api.findPrev()} title={dict().find.prev}>
                  <ChevronUp size={15} />
                </button>
                <button class="icon-btn" onClick={() => void api.findNext()} title={dict().find.next}>
                  <ChevronDown size={15} />
                </button>
                <button class="icon-btn" onClick={() => void api.closeFind()} title={dict().find.close}>
                  <X size={15} />
                </button>
              </div>
            </div>
          </Show>

          {/* Non-intrusive Site Permission Request Bar */}
          <Show when={snapshot().pendingPermission}>
            {(perm) => (
              <div class="viewport-strip perm-strip">
                <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'font-size': '12.5px' }}>
                  <Lock size={14} color="var(--accent)" />
                  <span>
                    <strong>{perm().domain}</strong> {dict().permissions.requestPrompt}{' '}
                    <strong>{perm().label}</strong>
                  </span>
                </div>
                <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                  <button
                    class="pill-btn active"
                    onClick={() => void api.respondPermission(perm().id, 'allow', true)}
                  >
                    {dict().permissions.allowAlways}
                  </button>
                  <button
                    class="pill-btn"
                    onClick={() => void api.respondPermission(perm().id, 'allow', false)}
                  >
                    {dict().permissions.allowOnce}
                  </button>
                  <button
                    class="pill-btn"
                    onClick={() => void api.respondPermission(perm().id, 'deny', false)}
                  >
                    {dict().permissions.deny}
                  </button>
                  <button
                    class="pill-btn"
                    onClick={() => void api.respondPermission(perm().id, 'deny', true)}
                  >
                    {dict().permissions.denyAlways}
                  </button>
                </div>
              </div>
            )}
          </Show>

          {/* Non-intrusive Save Password Strip (AES-256-GCM Vault) */}
          <Show when={snapshot().pendingSaveCredential}>
            {(cred) => (
              <div class="viewport-strip perm-strip">
                <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'font-size': '12.5px' }}>
                  <KeyRound size={14} color="var(--accent)" />
                  <span>
                    {dict().vault.savePrompt} <strong>{cred().domain}</strong> ({cred().username})?
                  </span>
                </div>
                <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                  <button
                    class="pill-btn active"
                    onClick={() => void api.respondSaveCredential(cred().id, true)}
                  >
                    {dict().vault.saveBtn}
                  </button>
                  <button
                    class="pill-btn"
                    onClick={() => void api.respondSaveCredential(cred().id, false)}
                  >
                    {dict().vault.neverBtn}
                  </button>
                </div>
              </div>
            )}
          </Show>

          {/* Live WebContentsView Stage + Interactive Split View Resizer */}
          <div class="viewport-stage">
            <Show when={snapshot().splitTabId}>
              <div
                class="split-divider"
                style={{ left: `${Math.round(snapshot().splitRatio * 100)}%` }}
                title={dict().toolbar.splitReset}
                onDblClick={() => void api.setSplitRatio(0.5)}
                onMouseDown={(downEvent) => {
                  const stage = downEvent.currentTarget.parentElement;
                  if (!stage) return;
                  const rect = stage.getBoundingClientRect();
                  const onMove = (moveEvent: MouseEvent) => {
                    const ratio = (moveEvent.clientX - rect.left) / Math.max(1, rect.width);
                    void api.setSplitRatio(Math.max(0.25, Math.min(0.75, ratio)));
                  };
                  const onUp = () => {
                    window.removeEventListener('mousemove', onMove);
                    window.removeEventListener('mouseup', onUp);
                  };
                  window.addEventListener('mousemove', onMove);
                  window.addEventListener('mouseup', onUp);
                }}
              >
                <div class="split-divider-bar" />
              </div>
            </Show>
          </div>
        </div>

        {/* Floating Peek Preview Header & Backdrop (Native Peek WebContentsView floats below header) */}
        <Show when={snapshot().peek.open}>
          <div
            class="peek-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) void api.closePeek();
            }}
          >
            <div class="peek-shell" onClick={(e) => e.stopPropagation()}>
              <div class="peek-header">
                <div style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}>
                  <button class="icon-btn" onClick={() => void api.peekBack()} title={dict().toolbar.back}>
                    <ArrowLeft size={14} />
                  </button>
                  <button class="icon-btn" onClick={() => void api.peekReload()} title={dict().toolbar.reload}>
                    <RefreshCw size={13} />
                  </button>
                </div>
                <div class="peek-title">
                  <strong>{snapshot().peek.title}</strong>{' '}
                  <span style={{ color: 'var(--text-muted)' }}>· {extractHostname(snapshot().peek.url)}</span>
                </div>
                <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                  <button class="pill-btn active" onClick={() => void api.promotePeekToTab()}>
                    <ExternalLink size={12} />
                    <span>{dict().peek.openAsTab}</span>
                  </button>
                  <button class="icon-btn" onClick={() => void api.closePeek()} title="Close (Esc)">
                    <X size={15} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Show>

        {/* Right-edge Slim Web Panel Rail */}
        <aside class="right-rail">
          <For each={snapshot().webPanels}>
            {(panel) => (
              <button
                class="icon-btn"
                classList={{ active: snapshot().activeWebPanelId === panel.id }}
                onClick={() => void api.toggleWebPanel(panel.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  void api.showContextMenu({ kind: 'web-panel', panelId: panel.id, x: e.clientX, y: e.clientY });
                }}
                title={panel.title}
              >
                {renderPanelIcon(panel.icon)}
              </button>
            )}
          </For>
        </aside>
      </div>

      {/* Overlays (Command Palette, Omnibox, Shield, Eco) */}
      <Overlays
        kind={overlay()}
        snapshot={snapshot()}
        initialQuery={overlayInitialQuery()}
        onClose={closeOverlay}
      />

      {/* Inline Rename Dialog triggered from Right-Click Context Menu */}
      <Show when={inlinePrompt()}>
        {(prompt) => (
          <div
            class="overlay-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setInlinePrompt(null);
                void api.closeOverlay();
              }
            }}
          >
            <form
              class="popover-card"
              onSubmit={(e) => {
                e.preventDefault();
                const cur = inlinePrompt();
                if (!cur) return;
                const val = cur.value.trim();
                if (val) {
                  if (cur.kind === 'rename-workspace') void api.renameWorkspace(cur.id, val);
                  else void api.updateTabGroup(cur.id, { name: val });
                }
                setInlinePrompt(null);
                void api.closeOverlay();
              }}
            >
              <div class="popover-title">{dict().contextMenu.renamePromptTitle}</div>
              <input
                ref={inlineInputRef}
                class="find-input"
                style={{ width: '100%', height: '36px' }}
                type="text"
                value={prompt().value}
                onInput={(e) => setInlinePrompt({ ...prompt(), value: e.currentTarget.value })}
              />
              <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  class="pill-btn"
                  onClick={() => {
                    setInlinePrompt(null);
                    void api.closeOverlay();
                  }}
                >
                  {dict().newTab.cancel}
                </button>
                <button type="submit" class="primary-btn">
                  {dict().newTab.save}
                </button>
              </div>
            </form>
          </div>
        )}
      </Show>
    </div>
  );
};
