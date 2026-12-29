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
  AppWindow,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  BookMarked,
  BookOpen,
  Briefcase,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  Columns2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  EyeOff,
  FileText,
  FolderPlus,
  Globe,
  History,
  KeyRound,
  Languages,
  Layers,
  LayoutPanelLeft,
  Loader2,
  Lock,
  MessageCircle,
  Minus,
  Moon,
  MoreHorizontal,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Pause,
  PictureInPicture2,
  Pin,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  Sparkles,
  Square,
  Star,
  Sun,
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
  type AiProviderId,
  type BrowserSnapshot,
  type OverlayAnchorRect,
  type OverlayKind,
  type TabState,
  type ToolbarActionId,
  type WebPanelItem,
  type Workspace,
} from '@minbrowser/shared';
import { BrandMark } from './BrandMark';

function pickContrastTextColor(hex: string): string {
  const clean = (hex || '').replace('#', '').trim();
  if (!/^[0-9a-f]{6}$/i.test(clean)) return '#101318';
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  const toLin = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const lum = 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  return lum > 0.34 ? '#101318' : '#ffffff';
}

const FALLBACK_SNAPSHOT: BrowserSnapshot = {
  isIncognito: false,
  isGuest: false,
  profileId: 'default',
  profileName: 'Default',
  profileColor: '#78A2C2',
  appVersion: '0.1.0',
  workspaces: [
    { id: 'ws-work', name: 'Công việc', icon: 'briefcase', accentColor: '#78A2C2', partition: 'persist:ws-work', sortOrder: 0 },
  ],
  activeWorkspaceId: 'ws-work',
  tabGroups: [],
  tabs: [],
  activeTabId: null,
  splitTabId: null,
  splitRatio: 0.5,
  peek: { open: false, url: '', title: '', isLoading: false },
  aiSidebar: { open: false, provider: 'gemini', isLoading: false },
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
  readingListUnreadCount: 0,
  collectionsCount: 0,
  recentlyClosedTabs: [],
  isMaximized: false,
  isFullscreen: false,
};

function rectFromElement(el: Element | null | undefined): OverlayAnchorRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return {
    left: Math.round(r.left),
    top: Math.round(r.top),
    right: Math.round(r.right),
    bottom: Math.round(r.bottom),
    width: Math.round(r.width),
    height: Math.round(r.height),
  };
}

export const ChromeApp: Component = () => {
  const api = window.minBrowser!;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot>(FALLBACK_SNAPSHOT);
  const [activeOverlay, setActiveOverlay] = createSignal<OverlayKind>(null);
  const [sidebarHoverExpanded, setSidebarHoverExpanded] = createSignal(false);
  const [viewportWidth, setViewportWidth] = createSignal(window.innerWidth);
  let sidebarHoverTimer: ReturnType<typeof setTimeout> | null = null;
  const [findInputValue, setFindInputValue] = createSignal('');
  const [aiStatusMsg, setAiStatusMsg] = createSignal('');
  const [draggingTabId, setDraggingTabId] = createSignal<string | null>(null);
  const [dragOverTabId, setDragOverTabId] = createSignal<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = createSignal<string | null>(null);

  const [systemPrefersLight, setSystemPrefersLight] = createSignal(
    window.matchMedia('(prefers-color-scheme: light)').matches,
  );
  const [canScrollLeft, setCanScrollLeft] = createSignal(false);
  const [canScrollRight, setCanScrollRight] = createSignal(false);

  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  let aiStatusTimer: ReturnType<typeof setTimeout> | null = null;
  let findInputRef: HTMLInputElement | undefined;
  let hTabsRef: HTMLDivElement | undefined;
  let activeDragCleanup: (() => void) | null = null;

  const dict = createMemo(() => getDict(snapshot().settings.locale));
  const settings = createMemo(() => snapshot().settings);

  const activeTab = createMemo<TabState | null>(
    () => snapshot().tabs.find((t) => t.id === snapshot().activeTabId) ?? null,
  );
  const activeWorkspace = createMemo(
    () => snapshot().workspaces.find((w) => w.id === snapshot().activeWorkspaceId) ?? null,
  );
  const isLightEffective = createMemo(() => {
    if (snapshot().isIncognito) return false;
    const cm = settings().colorMode;
    return cm === 'light' || (cm === 'system' && systemPrefersLight());
  });
  const toggleDarkLightQuick = () => {
    void api.updateSettings({ colorMode: isLightEffective() ? 'dark' : 'light' });
  };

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

  const pinnedActions = createMemo<ToolbarActionId[]>(() => settings().pinnedToolbarActions ?? ['split-view']);
  const isSidePanelOpen = createMemo(() => snapshot().aiSidebar.open || snapshot().activeWebPanelId !== null);
  const notesPanel = createMemo(() => snapshot().webPanels.find((p) => p.url === 'min://notes') ?? null);
  const externalWebPanels = createMemo(() => snapshot().webPanels.filter((p) => p.url !== 'min://notes'));
  const activeWebPanel = createMemo(
    () => snapshot().webPanels.find((p) => p.id === snapshot().activeWebPanelId) ?? null,
  );

  const scheduleTabHover = (tab: TabState, el: HTMLElement, placement: 'right' | 'below') => {
    if (hoverTimer) clearTimeout(hoverTimer);
    if (activeOverlay()) return;
    hoverTimer = setTimeout(() => {
      const rect = el.getBoundingClientRect();
      const x = placement === 'right' ? rect.right + 10 : rect.left;
      const y = placement === 'right' ? Math.max(46, rect.top) : rect.bottom + 8;
      void api.showTabHoverPreview({
        tabId: tab.id,
        title: tab.title,
        url: tab.url,
        thumbnailDataUrl: tab.thumbnailDataUrl ?? null,
        memoryKB: tab.memoryKB,
        isHibernated: tab.isHibernated,
        x: Math.round(x),
        y: Math.round(y),
        placement,
      });
    }, 360);
  };

  const clearTabHover = () => {
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
    void api.hideTabHoverPreview();
  };

  const openOverlay = (
    kind: Exclude<OverlayKind, null>,
    opts?: { anchorEl?: Element | null; initialQuery?: string },
  ) => {
    clearTabHover();
    const anchor = rectFromElement(opts?.anchorEl);
    setActiveOverlay(kind);
    void api.openOverlay({
      kind,
      anchor,
      initialQuery: opts?.initialQuery,
    });
  };

  const toggleAnchoredOverlay = (kind: Exclude<OverlayKind, null>, el: Element | null) => {
    if (activeOverlay() === kind) {
      setActiveOverlay(null);
      void api.closeOverlay();
    } else {
      openOverlay(kind, { anchorEl: el });
    }
  };

  const triggerAiAction = async (action: 'summarize' | 'explain-selection' | 'ask-page') => {
    const res = await api.runAiAction(action);
    const msg = res.injected ? dict().aiSidebar.injectedNotice : dict().aiSidebar.copiedFallback;
    setAiStatusMsg(msg);
    if (aiStatusTimer) clearTimeout(aiStatusTimer);
    aiStatusTimer = setTimeout(() => setAiStatusMsg(''), 3200);
  };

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

  createEffect(() => {
    const s = settings();
    const resolvedMode = snapshot().isIncognito
      ? 'dark'
      : s.colorMode === 'system'
        ? systemPrefersLight()
          ? 'light'
          : 'dark'
        : s.colorMode;
    document.documentElement.dataset.theme = snapshot().isIncognito ? 'quiet-architectural' : s.themePreset;
    document.documentElement.dataset.mode = resolvedMode;
    document.documentElement.lang = s.locale;
  });

  createEffect(() => {
    const open = snapshot().findState.open;
    if (open) {
      queueMicrotask(() => {
        findInputRef?.focus();
        findInputRef?.select();
      });
    } else {
      setFindInputValue('');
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

    const mql = window.matchMedia('(prefers-color-scheme: light)');
    const onThemeChange = (e: MediaQueryListEvent) => setSystemPrefersLight(e.matches);
    mql.addEventListener('change', onThemeChange);

    const offState = api.onStateUpdated((next) => setSnapshot(next));
    const offEco = api.onEcoUpdated((payload) => {
      setSnapshot((prev) => ({
        ...prev,
        eco: payload.eco,
        tabs: prev.tabs.map((t) => ({
          ...t,
          memoryKB: payload.tabMemoryKB[t.id] ?? t.memoryKB,
        })),
      }));
    });
    const onResizeWin = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResizeWin);
    const offOverlayRender = api.onOverlayRender((req) => setActiveOverlay(req?.kind ?? null));
    const offOverlayClosed = api.onOverlayClosed(() => setActiveOverlay(null));

    const offOmnibox = api.onFocusOmnibox(() => {
      const url = activeTab()?.url ?? '';
      const omniEl = document.querySelector<HTMLElement>('.topbar-omnibox');
      openOverlay('omnibox', {
        anchorEl: omniEl,
        initialQuery: url === 'min://newtab' ? '' : url,
      });
    });

    const offFind = api.onFindInPage(() => {
      queueMicrotask(() => {
        findInputRef?.focus();
        findInputRef?.select();
      });
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeOverlay()) {
          setActiveOverlay(null);
          void api.closeOverlay();
        } else if (snapshot().peek.open) {
          void api.closePeek();
        } else if (snapshot().findState.open) {
          void api.closeFind();
        }
      }
    };
    window.addEventListener('keydown', onKey);

    onCleanup(() => {
      activeDragCleanup?.();
      mql.removeEventListener('change', onThemeChange);
      window.removeEventListener('resize', onResizeWin);
      offState();
      offEco();
      offOverlayRender();
      offOverlayClosed();
      offOmnibox();
      offFind();
      if (hoverTimer) clearTimeout(hoverTimer);
      if (sidebarHoverTimer) clearTimeout(sidebarHoverTimer);
      if (aiStatusTimer) clearTimeout(aiStatusTimer);
      window.removeEventListener('keydown', onKey);
    });
  });

  const renderWorkspaceIcon = (icon: Workspace['icon']) => {
    switch (icon) {
      case 'briefcase': return <Briefcase size={14} />;
      case 'user': return <User size={14} />;
      case 'sparkles': return <Layers size={14} />;
      case 'book': return <BookOpen size={14} />;
      case 'code': return <Code2 size={14} />;
      default: return <Globe size={14} />;
    }
  };

  const renderPanelIcon = (icon: WebPanelItem['icon'], size = 14) => {
    switch (icon) {
      case 'message': return <MessageCircle size={size} />;
      case 'send': return <Send size={size} />;
      case 'sparkles': return <Sparkles size={size} />;
      case 'music': return <Music size={size} />;
      case 'file-text': return <FileText size={size} />;
      default: return <Globe size={size} />;
    }
  };

  const renderFavicon = (tab: TabState) => {
    if (tab.isHibernated) {
      return (
        <span class="tab-favicon sleeping" title={dict().sidebar.sleeping}>
          <Moon size={11} />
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
    return (
      <span class="tab-favicon">
        {tab.url.startsWith('min://') ? <BrandMark size={11} /> : letter}
      </span>
    );
  };

  const displayAddress = () => {
    const tab = activeTab();
    if (!tab) return dict().searchPlaceholder;
    if (tab.url === 'min://newtab' || tab.url === 'min://newtab/') return dict().searchPlaceholder;
    return formatDisplayUrl(tab.url) || tab.url;
  };

  const isPlaceholderAddress = () => {
    const tab = activeTab();
    return !tab || tab.url === 'min://newtab' || tab.url === 'min://newtab/';
  };

  const toggleLayout = () => {
    void api.updateSettings({
      layoutMode: settings().layoutMode === 'vertical' ? 'horizontal' : 'vertical',
    });
  };

  const toggleCollapse = () => {
    if (settings().sidebarAutoHide) {
      setSidebarHoverExpanded(false);
      void api.setSidebarHoverExpanded(false);
      void api.updateSettings({ sidebarAutoHide: false, sidebarCollapsed: false });
      return;
    }
    void api.updateSettings({
      sidebarCollapsed: !settings().sidebarCollapsed,
    });
  };

  const handleSidebarMouseEnter = () => {
    if (!settings().sidebarAutoHide || settings().sidebarCollapsed) return;
    if (sidebarHoverTimer) {
      clearTimeout(sidebarHoverTimer);
      sidebarHoverTimer = null;
    }
    if (!sidebarHoverExpanded()) {
      setSidebarHoverExpanded(true);
      void api.setSidebarHoverExpanded(true);
    }
  };

  const handleSidebarMouseLeave = () => {
    if (!settings().sidebarAutoHide || !sidebarHoverExpanded()) return;
    if (sidebarHoverTimer) clearTimeout(sidebarHoverTimer);
    sidebarHoverTimer = setTimeout(() => {
      sidebarHoverTimer = null;
      setSidebarHoverExpanded(false);
      void api.setSidebarHoverExpanded(false);
    }, 220);
  };

  const toggleActiveBookmark = () => {
    const tab = activeTab();
    if (!tab || tab.url.startsWith('min://')) return;
    void api.toggleBookmark({ title: tab.title, url: tab.url, favicon: tab.favicon });
  };

  const createQuickGroup = () => {
    const idx = workspaceGroups().length;
    const palette = ['#78A2C2', '#68B08A', '#C8A67A', '#B88894', '#D97B48'];
    const color = palette[idx % palette.length];
    const name = settings().locale === 'vi' ? `Nhóm ${idx + 1}` : `Group ${idx + 1}`;
    void api.createTabGroup(name, color, activeTab()?.id);
  };

  const toggleUnifiedSidePanel = () => {
    if (isSidePanelOpen()) {
      void api.closeSidePanel();
    } else {
      void api.toggleAiSidebar(true);
    }
  };

  const startSidebarResize = (downEvent: MouseEvent) => {
    if (downEvent.button !== 0 || settings().sidebarCollapsed) return;
    downEvent.preventDefault();
    activeDragCleanup?.();
    const startX = downEvent.clientX;
    const startW = Math.max(204, Math.min(320, settings().sidebarWidth));
    let rafId = 0;
    let latestW = startW;

    const onMove = (ev: MouseEvent) => {
      latestW = Math.max(204, Math.min(320, Math.round(startW + (ev.clientX - startX))));
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          void api.updateSettings({ sidebarWidth: latestW });
        });
      }
    };
    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      activeDragCleanup = null;
    };
    const onUp = () => {
      cleanup();
      void api.updateSettings({ sidebarWidth: latestW });
    };
    activeDragCleanup = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startSplitResize = (downEvent: MouseEvent) => {
    if (downEvent.button !== 0) return;
    const stage = downEvent.currentTarget instanceof HTMLElement ? downEvent.currentTarget.parentElement : null;
    if (!stage) return;
    downEvent.preventDefault();
    activeDragCleanup?.();

    const rect = stage.getBoundingClientRect();
    let rafId = 0;
    let latestRatio = snapshot().splitRatio;

    const onMove = (moveEvent: MouseEvent) => {
      latestRatio = Math.max(0.25, Math.min(0.75, (moveEvent.clientX - rect.left) / Math.max(1, rect.width)));
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          void api.setSplitRatio(latestRatio);
        });
      }
    };
    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      activeDragCleanup = null;
    };
    const onUp = () => {
      cleanup();
      void api.setSplitRatio(latestRatio);
    };
    activeDragCleanup = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleTabDrop = (targetTab: TabState) => {
    const srcId = draggingTabId();
    setDraggingTabId(null);
    setDragOverTabId(null);
    setDragOverGroupId(null);
    if (!srcId || srcId === targetTab.id) return;
    void api.reorderTab(srcId, targetTab.id, targetTab.groupId);
  };

  const renderTabRow = (tab: TabState) => (
    <div
      class="tab-row"
      classList={{
        active: tab.id === snapshot().activeTabId,
        split: tab.id === snapshot().splitTabId,
        hibernated: tab.isHibernated,
        'drag-over': dragOverTabId() === tab.id,
      }}
      draggable={true}
      onDragStart={(e) => {
        clearTabHover();
        setDraggingTabId(tab.id);
        e.dataTransfer?.setData('text/plain', tab.id);
      }}
      onDragOver={(e) => {
        if (!draggingTabId() || draggingTabId() === tab.id) return;
        e.preventDefault();
        setDragOverTabId(tab.id);
      }}
      onDragLeave={() => {
        if (dragOverTabId() === tab.id) setDragOverTabId(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        handleTabDrop(tab);
      }}
      onDragEnd={() => {
        setDraggingTabId(null);
        setDragOverTabId(null);
        setDragOverGroupId(null);
      }}
      onClick={() => {
        clearTabHover();
        void api.activateTab(tab.id);
      }}
      onMouseEnter={(e) => scheduleTabHover(tab, e.currentTarget, 'right')}
      onMouseLeave={clearTabHover}
      onMouseDown={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          clearTabHover();
          void api.closeTab(tab.id);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        clearTabHover();
        void api.showContextMenu({ kind: 'tab', tabId: tab.id, x: e.clientX, y: e.clientY });
      }}
    >
      {renderFavicon(tab)}
      <Show when={!isSidebarNarrow()}>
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
              clearTabHover();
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

  const isSidebarNarrow = () =>
    settings().sidebarCollapsed || (settings().sidebarAutoHide && !sidebarHoverExpanded());

  const renderOmniboxPill = (wide = false) => {
    const isWeb = () => Boolean(activeTab() && !activeTab()!.url.startsWith('min://'));
    return (
      <div
        class="url-pill topbar-omnibox no-drag"
        classList={{ wide, active: activeOverlay() === 'omnibox' }}
        onClick={(e) =>
          openOverlay('omnibox', {
            anchorEl: e.currentTarget,
            initialQuery: isPlaceholderAddress() ? '' : activeTab()?.url ?? '',
          })
        }
        onContextMenu={(e) => {
          e.preventDefault();
          void api.showContextMenu({ kind: 'omnibox', x: e.clientX, y: e.clientY });
        }}
        title={`${displayAddress()} (Ctrl+L)`}
      >
        <button
          class="omnibox-site-btn"
          classList={{ active: activeOverlay() === 'site-info' }}
          onClick={(e) => {
            e.stopPropagation();
            toggleAnchoredOverlay('site-info', e.currentTarget);
          }}
          title={dict().siteInfo.title}
        >
          <Show
            when={!isPlaceholderAddress()}
            fallback={<Search size={13} color="var(--text-muted)" />}
          >
            <Show
              when={activeTab()!.url.startsWith('http://')}
              fallback={<Lock size={12} color="var(--status-ok)" />}
            >
              <Globe size={12} color="var(--status-warn)" />
            </Show>
          </Show>
        </button>

        <span class="url-pill-text" classList={{ placeholder: isPlaceholderAddress() }}>
          {displayAddress()}
        </span>

        {/* Contextual inline page states — only shown when active or relevant */}
        <div class="omnibox-trailing" onClick={(e) => e.stopPropagation()}>
          <Show when={activeTab()?.httpStatusCode && activeTab()!.httpStatusCode! >= 400}>
            <button
              class="omnibox-inline-chip warn"
              onClick={() => {
                const curUrl = activeTab()?.url;
                if (curUrl) void api.createTab(`https://web.archive.org/web/*/${curUrl}`);
              }}
              title={dict().contextExtra.waybackCheck}
            >
              {dict().toolbar.waybackChip}
            </button>
          </Show>

          <Show when={activeTab() && Math.abs((activeTab()!.zoomFactor || 1) - 1) > 0.01}>
            <button
              class="omnibox-inline-chip tabular"
              onClick={() => void api.zoomReset()}
              title={dict().toolbar.zoomReset}
            >
              {Math.round((activeTab()!.zoomFactor || 1) * 100)}%
            </button>
          </Show>

          <Show when={activeTab()?.isTranslated}>
            <button
              class="omnibox-micro-btn active"
              onClick={() => void api.toggleTranslatePage()}
              title={dict().translate.translated}
            >
              <Languages size={13} />
            </button>
          </Show>

          <Show when={activeTab()?.isReaderMode}>
            <button
              class="omnibox-micro-btn active"
              onClick={() => void api.toggleReaderMode()}
              title={dict().toolbar.readerMode}
            >
              <BookOpen size={13} />
            </button>
          </Show>

          <Show when={activeTab()?.isDarkMode}>
            <button
              class="omnibox-micro-btn active"
              onClick={() => void api.toggleSmartDarkMode()}
              title={dict().toolbar.smartDark}
            >
              <SunMoon size={13} />
            </button>
          </Show>

          <Show when={activeTab()?.isReadAloudActive}>
            <button
              class="omnibox-micro-btn active"
              onClick={() => void api.toggleReadAloud()}
              title={dict().readAloud.tooltip}
            >
              <Volume2 size={13} />
            </button>
          </Show>

          <Show when={isWeb()}>
            <button
              class="omnibox-micro-btn"
              classList={{ bookmarked: Boolean(activeTab()?.isBookmarked) }}
              onClick={toggleActiveBookmark}
              title={activeTab()?.isBookmarked ? dict().toolbar.bookmarkRemove : dict().toolbar.bookmarkAdd}
            >
              <Star
                size={13}
                fill={activeTab()?.isBookmarked ? 'var(--star-gold)' : 'none'}
                color={activeTab()?.isBookmarked ? 'var(--star-gold)' : 'currentColor'}
              />
            </button>
          </Show>
        </div>
      </div>
    );
  };

  const renderPinnedAction = (id: ToolbarActionId) => {
    const isWeb = () => Boolean(activeTab() && !activeTab()!.url.startsWith('min://'));
    switch (id) {
      case 'split-view':
        return (
          <>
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
          </>
        );
      case 'translate':
        return (
          <Show when={isWeb()}>
            <button
              class="icon-btn"
              classList={{ active: Boolean(activeTab()?.isTranslated) }}
              onClick={() => void api.toggleTranslatePage()}
              title={dict().translate.tooltip}
            >
              <Languages size={14} />
            </button>
          </Show>
        );
      case 'reader':
        return (
          <Show when={isWeb()}>
            <button
              class="icon-btn"
              classList={{ active: Boolean(activeTab()?.isReaderMode) }}
              onClick={() => void api.toggleReaderMode()}
              title={dict().toolbar.readerMode}
            >
              <BookOpen size={14} />
            </button>
          </Show>
        );
      case 'smart-dark':
        return (
          <Show when={isWeb()}>
            <button
              class="icon-btn"
              classList={{ active: Boolean(activeTab()?.isDarkMode) }}
              onClick={() => void api.toggleSmartDarkMode()}
              title={dict().toolbar.smartDark}
            >
              <SunMoon size={14} />
            </button>
          </Show>
        );
      case 'read-aloud':
        return (
          <Show when={isWeb()}>
            <button
              class="icon-btn"
              classList={{ active: Boolean(activeTab()?.isReadAloudActive) }}
              onClick={() => void api.toggleReadAloud()}
              title={dict().readAloud.tooltip}
            >
              <Volume2 size={14} />
            </button>
          </Show>
        );
      case 'screenshot':
        return (
          <Show when={isWeb()}>
            <button
              class="icon-btn"
              onClick={(e) => void api.captureScreenshot(e.shiftKey ? 'fullpage' : 'visible')}
              title={`${dict().toolbar.screenshot} (Shift+Click: Full-Page)`}
            >
              <Camera size={14} />
            </button>
          </Show>
        );
      case 'qr':
        return (
          <Show when={isWeb()}>
            <button
              class="icon-btn"
              classList={{ active: activeOverlay() === 'qr' }}
              onClick={(e) => toggleAnchoredOverlay('qr', e.currentTarget)}
              title={dict().qrCode.title}
            >
              <QrCode size={14} />
            </button>
          </Show>
        );
      case 'pwa':
        return (
          <Show when={isWeb()}>
            <button
              class="icon-btn"
              onClick={() => void api.installCurrentAsPwa(true)}
              title={dict().pwa.installCurrent}
            >
              <AppWindow size={14} />
            </button>
          </Show>
        );
      case 'collections':
        return (
          <button
            class="icon-btn"
            classList={{ active: activeOverlay() === 'collections' }}
            onClick={(e) => toggleAnchoredOverlay('collections', e.currentTarget)}
            title={dict().collections.title}
          >
            <Layers size={14} />
          </button>
        );
      case 'reading-list':
        return (
          <button
            class="icon-btn"
            style={{ position: 'relative' }}
            classList={{ active: activeOverlay() === 'reading-list' }}
            onClick={(e) => toggleAnchoredOverlay('reading-list', e.currentTarget)}
            title={dict().readingList.title}
          >
            <BookMarked size={14} />
            <Show when={snapshot().readingListUnreadCount > 0}>
              <span class="micro-badge tabular">{snapshot().readingListUnreadCount}</span>
            </Show>
          </button>
        );
      case 'eco':
        return (
          <button
            class="compact-metric-btn"
            classList={{ active: activeOverlay() === 'eco' }}
            onClick={(e) => toggleAnchoredOverlay('eco', e.currentTarget)}
            title={dict().eco.title}
          >
            <Cpu size={13} />
            <span class="tabular">{snapshot().eco.totalMemoryMB || '—'} MB</span>
          </button>
        );
      default:
        return null;
    }
  };

  const renderToolbarActions = (includeLayoutToggle = false) => (
    <div class="toolbar-actions-cluster">
      {/* User-pinned secondary tools (default: only Split View) */}
      <For each={pinnedActions()}>
        {(id, idx) => (
          <span classList={{ 'pinned-tool-extra': idx() >= 2 }} style={{ display: 'inline-flex', 'align-items': 'center', gap: '2px' }}>
            {renderPinnedAction(id)}
          </span>
        )}
      </For>

      {/* Core Shield indicator */}
      <button
        class="shield-trigger"
        classList={{
          active: activeOverlay() === 'shield',
          protecting: snapshot().shield.activeTabEnabled,
          paused: !snapshot().shield.activeTabEnabled,
        }}
        onClick={(e) => toggleAnchoredOverlay('shield', e.currentTarget)}
        title={dict().toolbar.shield}
      >
        <Shield size={14} />
        <Show when={snapshot().shield.activeTabBlocked > 0}>
          <span class="shield-count tabular">{snapshot().shield.activeTabBlocked}</span>
        </Show>
      </button>

      {/* Core Downloads trigger */}
      <button
        class="icon-btn"
        style={{ position: 'relative' }}
        classList={{ active: activeOverlay() === 'downloads' }}
        onClick={(e) => toggleAnchoredOverlay('downloads', e.currentTarget)}
        title={`${dict().toolbar.downloads} (Ctrl+J)`}
      >
        <Download size={14} />
        <Show when={snapshot().activeDownloadsCount > 0}>
          <span class="micro-badge tabular">{snapshot().activeDownloadsCount}</span>
        </Show>
      </button>

      {/* Unified Side Panel Toggle (AI + Notes + Web Panels) */}
      <button
        class="icon-btn"
        classList={{ active: isSidePanelOpen() }}
        onClick={toggleUnifiedSidePanel}
        title={dict().toolbar.sidePanel}
      >
        <PanelRight size={15} />
      </button>

      {/* Progressive Disclosure Tools & Extensions Menu */}
      <button
        class="icon-btn"
        classList={{ active: activeOverlay() === 'tools' }}
        onClick={(e) => toggleAnchoredOverlay('tools', e.currentTarget)}
        title={dict().toolbar.toolsMenu}
      >
        <MoreHorizontal size={15} />
      </button>

      <Show when={includeLayoutToggle}>
        <button
          class="icon-btn"
          onClick={toggleLayout}
          title={
            settings().layoutMode === 'vertical'
              ? dict().sidebar.switchToHorizontal
              : dict().sidebar.switchToVertical
          }
        >
          <LayoutPanelLeft size={14} />
        </button>
      </Show>

      {/* Profile Avatar */}
      <button
        class="profile-chip-btn"
        classList={{ active: activeOverlay() === 'profiles' }}
        onClick={(e) => toggleAnchoredOverlay('profiles', e.currentTarget)}
        title={snapshot().isGuest ? dict().profiles.guestBadge : `${snapshot().profileName} — ${dict().profiles.title}`}
      >
        <span
          class="profile-chip-dot"
          style={{
            background: snapshot().profileColor,
            color: pickContrastTextColor(snapshot().profileColor),
          }}
        >
          {snapshot().isGuest ? 'G' : snapshot().profileName.slice(0, 1).toUpperCase()}
        </span>
      </button>
    </div>
  );

  const renderWinControls = () => (
    <div class="win-controls">
      <button
        class="win-btn"
        onClick={() => void api.minimizeWindow()}
        aria-label={dict().toolbar.minimize}
        title={dict().toolbar.minimize}
      >
        <Minus size={14} stroke-width={1.6} />
      </button>
      <button
        class="win-btn"
        onClick={() => void api.toggleMaximizeWindow()}
        aria-label={snapshot().isMaximized ? dict().toolbar.restore : dict().toolbar.maximize}
        title={snapshot().isMaximized ? dict().toolbar.restore : dict().toolbar.maximize}
      >
        {snapshot().isMaximized ? <Copy size={11} stroke-width={1.7} /> : <Square size={11} stroke-width={1.7} />}
      </button>
      <button
        class="win-btn close"
        onClick={() => void api.closeWindow()}
        aria-label={dict().toolbar.closeWindow}
        title={dict().toolbar.closeWindow}
      >
        <X size={15} stroke-width={1.6} />
      </button>
    </div>
  );

  const sidebarStyle = () =>
    isSidebarNarrow()
      ? undefined
      : { width: `${Math.max(204, Math.min(320, settings().sidebarWidth))}px` };

  const sidePanelShellStyle = () => {
    const w = viewportWidth();
    const isAi = snapshot().aiSidebar.open;
    const desired = Math.min(isAi ? 440 : 400, Math.floor(w * (isAi ? 0.34 : 0.32)));
    const leftW =
      settings().layoutMode === 'horizontal'
        ? 8
        : isSidebarNarrow()
          ? 60
          : Math.max(204, Math.min(320, settings().sidebarWidth));
    const rightChrome = settings().showWebPanelRail ? 38 : 8;
    const avail = Math.max(240, w - rightChrome);
    let finalW = desired;
    if (leftW + 240 + 8 + finalW > avail) {
      finalW = Math.max(180, avail - leftW - 240 - 8);
    }
    return { width: `${finalW}px` };
  };

  return (
    <div
      class="shell"
      classList={{ fullscreen: snapshot().isFullscreen }}
      style={{ '--ws-accent': activeWorkspace()?.accentColor ?? 'var(--accent)' }}
    >
      <Show when={!snapshot().isFullscreen}>
        <Show
          when={settings().layoutMode === 'horizontal'}
          fallback={
            <header class="topbar">
              <div class="topbar-left no-drag">
                <div class="brand-inline" title={dict().appName}>
                  <BrandMark size={16} />
                  <Show when={snapshot().isIncognito}>
                    <span class="incognito-tag">
                      <EyeOff size={11} />
                      <span>{dict().incognitoBadge}</span>
                    </span>
                  </Show>
                </div>

                <span class="topbar-sep" />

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

              <div class="topbar-omnibox-slot">{renderOmniboxPill(false)}</div>

              <div class="topbar-right no-drag">
                {renderToolbarActions(false)}
                {renderWinControls()}
              </div>
            </header>
          }
        >
          {/* Horizontal 2-Row Mode */}
          <div class="h-chrome-stack">
            <div class="h-tabbar">
              <div class="h-tabbar-left no-drag">
                <div class="brand-compact" title={dict().appName}>
                  <BrandMark size={15} />
                </div>
                <Show when={snapshot().isIncognito}>
                  <span class="incognito-tag">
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
                  <Show when={!snapshot().isIncognito}>
                    <button
                      class="h-ws-btn"
                      onClick={() => openOverlay('create-workspace')}
                      title={dict().sidebar.newWorkspace}
                    >
                      <Plus size={12} />
                    </button>
                  </Show>
                </div>
                <span class="topbar-sep" />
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
                            'drag-over': dragOverTabId() === tab.id,
                          }}
                          draggable={true}
                          onDragStart={(e) => {
                            clearTabHover();
                            setDraggingTabId(tab.id);
                            e.dataTransfer?.setData('text/plain', tab.id);
                          }}
                          onDragOver={(e) => {
                            if (!draggingTabId() || draggingTabId() === tab.id) return;
                            e.preventDefault();
                            setDragOverTabId(tab.id);
                          }}
                          onDragLeave={() => {
                            if (dragOverTabId() === tab.id) setDragOverTabId(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            handleTabDrop(tab);
                          }}
                          onDragEnd={() => {
                            setDraggingTabId(null);
                            setDragOverTabId(null);
                          }}
                          onClick={() => {
                            clearTabHover();
                            void api.activateTab(tab.id);
                          }}
                          onMouseEnter={(e) => scheduleTabHover(tab, e.currentTarget, 'below')}
                          onMouseLeave={clearTabHover}
                          onMouseDown={(e) => {
                            if (e.button === 1) {
                              e.preventDefault();
                              clearTabHover();
                              void api.closeTab(tab.id);
                            }
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            clearTabHover();
                            void api.showContextMenu({ kind: 'tab', tabId: tab.id, x: e.clientX, y: e.clientY });
                          }}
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
                                clearTabHover();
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
                  onClick={() => openOverlay('tab-search')}
                  title={dict().tabSearch.title}
                >
                  <ChevronDown size={13} />
                </button>
              </div>

              <div class="h-tabbar-right no-drag">{renderWinControls()}</div>
            </div>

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
            <aside
              class="sidebar"
              classList={{ collapsed: isSidebarNarrow() }}
              style={sidebarStyle()}
              onMouseEnter={handleSidebarMouseEnter}
              onMouseLeave={handleSidebarMouseLeave}
            >
              {/* Clean Workspace Strip + Collapse Control (Zero Duplicated Brand Logo!) */}
              <div class="sidebar-top-bar">
                <Show when={!isSidebarNarrow()}>
                  <span class="sidebar-section-label">{dict().sidebar.workspacesTitle}</span>
                </Show>
                <div class="sidebar-actions">
                  <Show when={!isSidebarNarrow() && !snapshot().isIncognito}>
                    <button
                      class="icon-btn"
                      onClick={() => openOverlay('create-workspace')}
                      title={dict().sidebar.newWorkspace}
                    >
                      <Plus size={14} />
                    </button>
                  </Show>
                  <Show when={!isSidebarNarrow()}>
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
                    {settings().sidebarCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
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
                      <Show when={ws.id === snapshot().activeWorkspaceId}>
                        <span class="workspace-active-bar" style={{ background: ws.accentColor }} />
                      </Show>
                      <span class="workspace-icon" style={{ color: ws.accentColor }}>
                        {renderWorkspaceIcon(ws.icon)}
                      </span>
                      <Show when={!isSidebarNarrow()}>
                        <span class="workspace-name">{ws.name}</span>
                      </Show>
                    </button>
                  )}
                </For>
              </div>

              <div class="divider" />

              {/* Pinned Sites Grid */}
              <Show when={!isSidebarNarrow() && pinnedTabs().length > 0}>
                <div class="pinned-grid">
                  <For each={pinnedTabs()}>
                    {(tab) => (
                      <button
                        class="pinned-tile"
                        classList={{ active: tab.id === snapshot().activeTabId }}
                        onClick={() => {
                          clearTabHover();
                          void api.activateTab(tab.id);
                        }}
                        onMouseEnter={(e) => scheduleTabHover(tab, e.currentTarget, 'right')}
                        onMouseLeave={clearTabHover}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          clearTabHover();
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

              {/* Vertical Tabs List */}
              <div class="tabs-section">
                <For each={workspaceGroups()}>
                  {(group) => {
                    const groupTabs = createMemo(() =>
                      workspaceTabs().filter((t) => !t.isPinned && t.groupId === group.id),
                    );
                    return (
                      <div class="tab-group-block">
                        <Show when={!isSidebarNarrow()}>
                          <div
                            class="group-header"
                            classList={{ 'drag-over': dragOverGroupId() === group.id }}
                            onClick={() => void api.toggleTabGroupCollapse(group.id)}
                            onDragOver={(e) => {
                              if (!draggingTabId()) return;
                              e.preventDefault();
                              setDragOverGroupId(group.id);
                            }}
                            onDragLeave={() => {
                              if (dragOverGroupId() === group.id) setDragOverGroupId(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              const srcId = draggingTabId();
                              setDraggingTabId(null);
                              setDragOverGroupId(null);
                              if (srcId) void api.setTabGroup(srcId, group.id);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              void api.showContextMenu({ kind: 'tab-group', groupId: group.id, x: e.clientX, y: e.clientY });
                            }}
                          >
                            {group.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                            <span class="group-dot" style={{ background: group.color }} />
                            <span class="group-name">{group.name}</span>
                            <span class="group-count tabular">{groupTabs().length}</span>
                            <button
                              class="tab-micro-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                void api.deleteTabGroup(group.id);
                              }}
                              title={dict().contextMenu.ungroupTabs}
                            >
                              <X size={11} />
                            </button>
                          </div>
                        </Show>
                        <Show when={!group.collapsed || isSidebarNarrow()}>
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
                  <Show when={!isSidebarNarrow()}>
                    <span>{dict().newTabButton}</span>
                  </Show>
                </button>
              </div>

              {/* Compact Mini Media Bar */}
              <Show when={!isSidebarNarrow() && snapshot().media}>
                {(media) => (
                  <div class="media-card">
                    <div class="media-info" onClick={() => void api.activateTab(media().tabId)}>
                      <div class="media-title">{media().title}</div>
                      <div class="media-domain">
                        {media().isPlaying ? dict().sidebar.nowPlaying : dict().sidebar.pausedMedia} · {media().domain}
                      </div>
                    </div>
                    <button
                      class="icon-btn"
                      onClick={() => void api.toggleMediaPlayPause(media().tabId)}
                      title={dict().sidebar.playPause}
                    >
                      {media().isPlaying ? <Pause size={13} /> : <Play size={13} color="var(--accent)" />}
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
                      {media().isMuted ? <VolumeX size={13} /> : <Volume2 size={13} color="var(--accent)" />}
                    </button>
                    <Show when={!media().isPlaying}>
                      <button
                        class="icon-btn"
                        onClick={() => void api.dismissMedia()}
                        title={dict().common.close}
                      >
                        <X size={12} />
                      </button>
                    </Show>
                  </div>
                )}
              </Show>

              {/* Minimal Bottom Utility Footer (5 essential controls) */}
              <div class="sidebar-footer">
                <button
                  class="icon-btn"
                  onClick={() => void api.createTab('min://settings')}
                  title={`${dict().toolbar.settings} (Ctrl+,)`}
                >
                  <Settings size={14} />
                </button>
                <Show when={!isSidebarNarrow()}>
                  <button
                    class="icon-btn"
                    onClick={() => void api.createTab('min://bookmarks')}
                    title={`${dict().toolbar.bookmarks} (Ctrl+Shift+O)`}
                  >
                    <Bookmark size={14} />
                  </button>
                  <button
                    class="icon-btn"
                    onClick={() => void api.createTab('min://history')}
                    title={`${dict().toolbar.history} (Ctrl+H)`}
                  >
                    <History size={14} />
                  </button>
                  <button
                    class="icon-btn"
                    onClick={() => void api.createTab('min://passwords')}
                    title={dict().toolbar.passwords}
                  >
                    <KeyRound size={14} />
                  </button>
                  <button
                    class="icon-btn"
                    onClick={toggleDarkLightQuick}
                    title={isLightEffective() ? dict().settings.dark : dict().settings.light}
                  >
                    {isLightEffective() ? <Moon size={14} /> : <Sun size={14} color="var(--tint-amber)" />}
                  </button>
                  <button
                    class="icon-btn"
                    onClick={toggleLayout}
                    title={dict().sidebar.switchToHorizontal}
                  >
                    <LayoutPanelLeft size={14} />
                  </button>
                </Show>
              </div>

              <Show when={!isSidebarNarrow()}>
                <div
                  class="sidebar-resizer"
                  title={dict().sidebar.resizeSidebar}
                  onMouseDown={startSidebarResize}
                />
              </Show>
            </aside>
          </Show>

          {/* Viewport Column */}
          <div
            class="viewport-column"
            style={{
              'margin-left': settings().layoutMode === 'horizontal' ? '8px' : '0px',
              'margin-right': !isSidePanelOpen() && !settings().showWebPanelRail ? '8px' : '0px',
            }}
          >
            <Show when={settings().showBookmarksBar}>
              <div class="viewport-strip bookmarks-strip">
                <For each={snapshot().bookmarksBarItems}>
                  {(bm) => (
                    <button
                      class="bm-bar-item"
                      onClick={() => void api.navigate(bm.url)}
                      onMouseDown={(e) => {
                        if (e.button === 1) {
                          e.preventDefault();
                          void api.createTab(bm.url);
                        }
                      }}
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

            <Show when={snapshot().findState.open}>
              <div class="viewport-strip find-strip">
                <div class="strip-left">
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
                  <span class="find-count tabular">
                    {snapshot().findState.matches > 0
                      ? `${snapshot().findState.activeMatchOrdinal} / ${snapshot().findState.matches}`
                      : dict().find.noResults}
                  </span>
                </div>

                <div class="strip-right">
                  <button
                    class="strip-chip-btn"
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

            <Show when={snapshot().pendingPermission}>
              {(perm) => (
                <div class="viewport-strip perm-strip">
                  <div class="strip-left">
                    <Lock size={14} color="var(--accent)" />
                    <span>
                      <strong>{perm().domain}</strong> {dict().permissions.requestPrompt}{' '}
                      <strong>{perm().label}</strong>
                    </span>
                  </div>
                  <div class="strip-right">
                    <button
                      class="strip-chip-btn primary"
                      onClick={() => void api.respondPermission(perm().id, 'allow', true)}
                    >
                      {dict().permissions.allowAlways}
                    </button>
                    <button
                      class="strip-chip-btn"
                      onClick={() => void api.respondPermission(perm().id, 'allow', false)}
                    >
                      {dict().permissions.allowOnce}
                    </button>
                    <button
                      class="strip-chip-btn"
                      onClick={() => void api.respondPermission(perm().id, 'deny', false)}
                    >
                      {dict().permissions.deny}
                    </button>
                    <button
                      class="strip-chip-btn"
                      onClick={() => void api.respondPermission(perm().id, 'deny', true)}
                    >
                      {dict().permissions.denyAlways}
                    </button>
                  </div>
                </div>
              )}
            </Show>

            <Show when={snapshot().pendingSaveCredential}>
              {(cred) => (
                <div class="viewport-strip perm-strip">
                  <div class="strip-left">
                    <KeyRound size={14} color="var(--accent)" />
                    <span>
                      {dict().vault.savePrompt} <strong>{cred().domain}</strong> ({cred().username})?
                    </span>
                  </div>
                  <div class="strip-right">
                    <button
                      class="strip-chip-btn primary"
                      onClick={() => void api.respondSaveCredential(cred().id, true)}
                    >
                      {dict().vault.saveBtn}
                    </button>
                    <button
                      class="strip-chip-btn"
                      onClick={() => void api.respondSaveCredential(cred().id, false)}
                    >
                      {dict().vault.neverBtn}
                    </button>
                  </div>
                </div>
              )}
            </Show>

            {/* Live WebContentsView Stage */}
            <div class="viewport-stage">
              <Show when={snapshot().splitTabId}>
                <div
                  class="split-divider"
                  style={{ left: `calc((100% - 12px) * ${snapshot().splitRatio} + 6px)` }}
                  title={dict().toolbar.splitReset}
                  onDblClick={() => void api.setSplitRatio(0.5)}
                  onMouseDown={startSplitResize}
                >
                  <div class="split-divider-bar" />
                </div>
              </Show>
            </div>
          </div>

          {/* Unified Side Panel (AI Assistant + Notes + Web Panels) */}
          <Show when={isSidePanelOpen()}>
            <div
              class="sidepanel-shell"
              style={{
                ...sidePanelShellStyle(),
                'margin-right': settings().showWebPanelRail ? '0px' : '8px',
              }}
            >
              <div
                class="sidepanel-header"
                classList={{ expanded: snapshot().aiSidebar.open }}
              >
                {/* Row 1 (42px): Unified Mode Tabs + Controls */}
                <div class="sidepanel-top-row">
                  <div class="sidepanel-mode-tabs">
                    <button
                      class="sp-tab-btn"
                      classList={{ active: snapshot().aiSidebar.open }}
                      onClick={() => void api.toggleAiSidebar(true)}
                      title={dict().toolbar.sidePanelAi}
                    >
                      <Sparkles size={12} />
                      <span>{dict().toolbar.sidePanelAi}</span>
                    </button>

                    <Show when={notesPanel()}>
                      {(np) => (
                        <button
                          class="sp-tab-btn"
                          classList={{ active: snapshot().activeWebPanelId === np().id }}
                          onClick={() => {
                            if (snapshot().activeWebPanelId !== np().id) void api.toggleWebPanel(np().id);
                          }}
                          title={np().title}
                        >
                          <FileText size={12} />
                          <span>{dict().toolbar.sidePanelNotes}</span>
                        </button>
                      )}
                    </Show>

                    <For each={externalWebPanels()}>
                      {(panel) => (
                        <button
                          class="sp-icon-tab"
                          classList={{ active: snapshot().activeWebPanelId === panel.id }}
                          onClick={() => {
                            if (snapshot().activeWebPanelId !== panel.id) void api.toggleWebPanel(panel.id);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            void api.showContextMenu({ kind: 'web-panel', panelId: panel.id, x: e.clientX, y: e.clientY });
                          }}
                          title={panel.title}
                        >
                          {renderPanelIcon(panel.icon, 13)}
                        </button>
                      )}
                    </For>

                    <button
                      class="sp-icon-tab"
                      onClick={() => openOverlay('add-web-panel')}
                      title={dict().sidebar.addWebPanel}
                    >
                      <Plus size={12} />
                    </button>
                  </div>

                  <div class="sidepanel-controls">
                    <Show when={snapshot().aiSidebar.open}>
                      <button class="icon-btn" onClick={() => void api.reloadAiSidebar()} title={dict().toolbar.reload}>
                        <Show when={snapshot().aiSidebar.isLoading} fallback={<RefreshCw size={12} />}>
                          <Loader2 size={12} class="spin" />
                        </Show>
                      </button>
                      <button class="icon-btn" onClick={() => void api.promoteAiSidebar()} title={dict().aiSidebar.openAsTab}>
                        <ExternalLink size={12} />
                      </button>
                    </Show>
                    <Show when={activeWebPanel()}>
                      {(wp) => (
                        <button
                          class="icon-btn"
                          onClick={() => void api.createTab(wp().url)}
                          title={dict().contextMenu.openPanelAsTab}
                        >
                          <ExternalLink size={12} />
                        </button>
                      )}
                    </Show>
                    <button class="icon-btn" onClick={() => void api.closeSidePanel()} title={dict().common.close}>
                      <X size={13} />
                    </button>
                  </div>
                </div>

                {/* Row 2 (40px, AI mode only): Provider switcher + quick contextual actions */}
                <Show when={snapshot().aiSidebar.open}>
                  <div class="sidepanel-ai-row">
                    <div class="ai-provider-seg">
                      {(['gemini', 'chatgpt', 'claude'] as AiProviderId[]).map((prov) => (
                        <button
                          class="ai-prov-btn"
                          classList={{ active: snapshot().aiSidebar.provider === prov }}
                          onClick={() => void api.setAiProvider(prov)}
                        >
                          {prov === 'gemini' ? 'Gemini' : prov === 'chatgpt' ? 'ChatGPT' : 'Claude'}
                        </button>
                      ))}
                    </div>

                    <div class="ai-quick-actions">
                      <button class="ai-action-btn" onClick={() => void triggerAiAction('summarize')}>
                        {dict().aiSidebar.summarize}
                      </button>
                      <button class="ai-action-btn" onClick={() => void triggerAiAction('ask-page')}>
                        {dict().aiSidebar.askPage}
                      </button>
                    </div>

                    <Show when={aiStatusMsg()}>
                      <div class="ai-status-toast">{aiStatusMsg()}</div>
                    </Show>
                  </div>
                </Show>
              </div>
              <div class="sidepanel-stage" />
            </div>
          </Show>

          {/* Optional Right-edge Slim Web Panel Rail (off by default, toggleable in Settings) */}
          <Show when={settings().showWebPanelRail}>
            <aside class="right-rail">
              <button
                class="icon-btn"
                classList={{ active: snapshot().aiSidebar.open }}
                onClick={() => void api.toggleAiSidebar()}
                title={dict().aiSidebar.tooltip}
              >
                <Sparkles size={14} />
              </button>
              <span class="rail-divider" />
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
                    {renderPanelIcon(panel.icon, 14)}
                  </button>
                )}
              </For>
              <button
                class="icon-btn"
                onClick={() => openOverlay('add-web-panel')}
                title={dict().sidebar.addWebPanel}
              >
                <Plus size={14} />
              </button>
            </aside>
          </Show>

          {/* Floating Peek Preview Header & Backdrop (peekView mounts directly inside this rect) */}
          <Show when={snapshot().peek.open}>
            <div
              class="peek-backdrop"
              onClick={(e) => {
                if (e.target === e.currentTarget) void api.closePeek();
              }}
            >
              <div class="peek-shell" onClick={(e) => e.stopPropagation()}>
                <div class="peek-header" title={dict().peek.hint}>
                  <div class="strip-left">
                    <button class="icon-btn" onClick={() => void api.peekBack()} title={dict().toolbar.back}>
                      <ArrowLeft size={14} />
                    </button>
                    <button class="icon-btn" onClick={() => void api.peekReload()} title={dict().toolbar.reload}>
                      <Show when={snapshot().peek.isLoading} fallback={<RefreshCw size={13} />}>
                        <Loader2 size={13} class="spin" />
                      </Show>
                    </button>
                  </div>
                  <div class="peek-title">
                    <strong>{snapshot().peek.title}</strong>{' '}
                    <span class="peek-host">· {extractHostname(snapshot().peek.url)}</span>
                  </div>
                  <div class="strip-right">
                    <button class="strip-chip-btn primary" onClick={() => void api.promotePeekToTab()}>
                      <ExternalLink size={12} />
                      <span>{dict().peek.openAsTab}</span>
                    </button>
                    <button class="icon-btn" onClick={() => void api.closePeek()} title={dict().find.close}>
                      <X size={15} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </Show>
        </div>
      </Show>
    </div>
  );
};
