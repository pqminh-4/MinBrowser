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
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  PictureInPicture2,
  Pin,
  Play,
  Plus,
  Puzzle,
  QrCode,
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
  GROUP_COLOR_SWATCHES,
  normalizeUserUrl,
  type AiProviderId,
  type BrowserSnapshot,
  type TabState,
  type WebPanelItem,
  type Workspace,
} from '@minbrowser/shared';
import { BrandMark } from './BrandMark';
import { Overlays, type OverlayKind } from './Overlays';

const FALLBACK_SNAPSHOT: BrowserSnapshot = {
  isIncognito: false,
  isGuest: false,
  profileId: 'default',
  profileName: 'Default',
  profileColor: '#7DA6B8',
  appVersion: '0.1.0',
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

const WORKSPACE_ICONS: Workspace['icon'][] = ['briefcase', 'user', 'sparkles', 'book', 'code', 'globe'];
const PANEL_ICONS: WebPanelItem['icon'][] = ['globe', 'sparkles', 'message', 'send', 'music', 'file-text'];

export const ChromeApp: Component = () => {
  const api = window.minBrowser!;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot>(FALLBACK_SNAPSHOT);
  const [overlay, setOverlay] = createSignal<OverlayKind>(null);
  const [overlayInitialQuery, setOverlayInitialQuery] = createSignal('');
  const [omniboxAnchor, setOmniboxAnchor] = createSignal<{ left: number; top: number; width: number } | null>(null);
  const [findInputValue, setFindInputValue] = createSignal('');
  const [aiStatusMsg, setAiStatusMsg] = createSignal('');
  const [hoveredTab, setHoveredTab] = createSignal<{ tab: TabState; x: number; y: number } | null>(null);
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  let aiStatusTimer: ReturnType<typeof setTimeout> | null = null;

  const scheduleTabHover = (tab: TabState, el: HTMLElement) => {
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      const rect = el.getBoundingClientRect();
      setHoveredTab({ tab, x: rect.right + 10, y: Math.min(window.innerHeight - 210, Math.max(48, rect.top)) });
    }, 360);
  };
  const clearTabHover = () => {
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
    setHoveredTab(null);
  };

  const triggerAiAction = async (action: 'summarize' | 'explain-selection' | 'ask-page') => {
    const res = await api.runAiAction(action);
    const msg = res.injected ? dict().aiSidebar.injectedNotice : dict().aiSidebar.copiedFallback;
    setAiStatusMsg(msg);
    if (aiStatusTimer) clearTimeout(aiStatusTimer);
    aiStatusTimer = setTimeout(() => setAiStatusMsg(''), 3400);
  };
  const [inlinePrompt, setInlinePrompt] = createSignal<{
    kind: 'rename-workspace' | 'rename-group';
    id: string;
    value: string;
  } | null>(null);
  const [newWsModalOpen, setNewWsModalOpen] = createSignal(false);
  const [newWsName, setNewWsName] = createSignal('');
  const [newWsIcon, setNewWsIcon] = createSignal<Workspace['icon']>('globe');
  const [newWsColor, setNewWsColor] = createSignal(GROUP_COLOR_SWATCHES[0].color);

  const [newPanelModalOpen, setNewPanelModalOpen] = createSignal(false);
  const [newPanelTitle, setNewPanelTitle] = createSignal('');
  const [newPanelUrl, setNewPanelUrl] = createSignal('');
  const [newPanelIcon, setNewPanelIcon] = createSignal<WebPanelItem['icon']>('globe');
  const [newPanelErr, setNewPanelErr] = createSignal('');

  const [draggingTabId, setDraggingTabId] = createSignal<string | null>(null);
  const [dragOverTabId, setDragOverTabId] = createSignal<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = createSignal<string | null>(null);

  const [systemPrefersLight, setSystemPrefersLight] = createSignal(
    window.matchMedia('(prefers-color-scheme: light)').matches,
  );
  const [canScrollLeft, setCanScrollLeft] = createSignal(false);
  const [canScrollRight, setCanScrollRight] = createSignal(false);

  let findInputRef: HTMLInputElement | undefined;
  let inlineInputRef: HTMLInputElement | undefined;
  let hTabsRef: HTMLDivElement | undefined;
  let activeDragCleanup: (() => void) | null = null;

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

  const measureOmniboxAnchor = () => {
    const el = document.querySelector<HTMLElement>('.topbar-omnibox');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width) };
  };

  const openOverlay = (kind: OverlayKind, seed = '') => {
    if (kind === 'omnibox') {
      setOmniboxAnchor(measureOmniboxAnchor());
    } else {
      setOmniboxAnchor(null);
    }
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
        ? systemPrefersLight()
          ? 'light'
          : 'dark'
        : s.colorMode;
    document.documentElement.dataset.theme = snapshot().isIncognito ? 'quiet-architectural' : s.themePreset;
    document.documentElement.dataset.mode = resolvedMode;
    document.documentElement.lang = s.locale;
  });

  // Sync Find input focus & clear stale text when find closes on tab switch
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
    const offTabSearch = api.onTabSearch(() => {
      if (overlay() === 'tab-search') closeOverlay();
      else openOverlay('tab-search');
    });
    const offTaskMgr = api.onTaskManager(() => {
      if (overlay() === 'task-manager') closeOverlay();
      else openOverlay('task-manager');
    });
    const offInlinePrompt = api.onInlinePrompt((p) => {
      if (p.kind === 'show-qr') {
        openOverlay('qr');
        return;
      }
      setInlinePrompt({ kind: p.kind, id: p.id, value: p.currentValue });
      queueMicrotask(() => {
        inlineInputRef?.focus();
        inlineInputRef?.select();
      });
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (newWsModalOpen()) {
          setNewWsModalOpen(false);
          void api.closeOverlay();
        } else if (newPanelModalOpen()) {
          setNewPanelModalOpen(false);
          void api.closeOverlay();
        } else if (inlinePrompt()) {
          setInlinePrompt(null);
          void api.closeOverlay();
        } else if (overlay()) closeOverlay();
        else if (snapshot().peek.open) void api.closePeek();
        else if (snapshot().findState.open) void api.closeFind();
      }
    };
    window.addEventListener('keydown', onKey);

    onCleanup(() => {
      activeDragCleanup?.();
      mql.removeEventListener('change', onThemeChange);
      offState();
      offOmnibox();
      offCmd();
      offFind();
      offTabSearch();
      offTaskMgr();
      offInlinePrompt();
      if (hoverTimer) clearTimeout(hoverTimer);
      if (aiStatusTimer) clearTimeout(aiStatusTimer);
      window.removeEventListener('keydown', onKey);
    });
  });

  const renderWorkspaceIcon = (icon: Workspace['icon']) => {
    switch (icon) {
      case 'briefcase': return <Briefcase size={14} />;
      case 'user': return <User size={14} />;
      case 'sparkles': return <Sparkles size={14} />;
      case 'book': return <BookOpen size={14} />;
      case 'code': return <Code2 size={14} />;
      default: return <Globe size={14} />;
    }
  };

  const renderPanelIcon = (icon: WebPanelItem['icon']) => {
    switch (icon) {
      case 'message': return <MessageCircle size={15} />;
      case 'send': return <Send size={15} />;
      case 'sparkles': return <Sparkles size={15} />;
      case 'music': return <Music size={15} />;
      case 'file-text': return <FileText size={15} />;
      default: return <Globe size={15} />;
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
    const color = GROUP_COLOR_SWATCHES[idx % GROUP_COLOR_SWATCHES.length].color;
    const name = settings().locale === 'vi' ? `Nhóm ${idx + 1}` : `Group ${idx + 1}`;
    void api.createTabGroup(name, color, activeTab()?.id);
  };

  const openCreateWorkspaceModal = () => {
    setNewWsName('');
    setNewWsIcon('globe');
    setNewWsColor(GROUP_COLOR_SWATCHES[snapshot().workspaces.length % GROUP_COLOR_SWATCHES.length].color);
    setNewWsModalOpen(true);
    void api.openOverlay();
  };

  const openAddPanelModal = () => {
    setNewPanelTitle('');
    setNewPanelUrl('');
    setNewPanelIcon('globe');
    setNewPanelErr('');
    setNewPanelModalOpen(true);
    void api.openOverlay();
  };

  const startSidebarResize = (downEvent: MouseEvent) => {
    if (downEvent.button !== 0 || settings().sidebarCollapsed) return;
    downEvent.preventDefault();
    activeDragCleanup?.();
    const startX = downEvent.clientX;
    const startW = Math.max(196, Math.min(320, settings().sidebarWidth));
    let rafId = 0;
    let latestW = startW;

    const onMove = (ev: MouseEvent) => {
      latestW = Math.max(196, Math.min(320, Math.round(startW + (ev.clientX - startX))));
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
      onMouseEnter={(e) => scheduleTabHover(tab, e.currentTarget)}
      onMouseLeave={clearTabHover}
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

  const isSidebarNarrow = () => settings().sidebarCollapsed || settings().sidebarAutoHide;

  const renderOmniboxPill = (wide = false) => (
    <div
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
      <button
        class="omnibox-site-btn"
        onClick={(e) => {
          e.stopPropagation();
          if (overlay() === 'site-info') closeOverlay();
          else openOverlay('site-info');
        }}
        title={dict().siteInfo.title}
      >
        <Show
          when={activeTab() && activeTab()!.url !== 'min://newtab' && activeTab()!.url !== 'min://newtab/'}
          fallback={<Search size={12} color="var(--text-muted)" />}
        >
          <Show
            when={activeTab()!.url.startsWith('http://')}
            fallback={<Lock size={12} color="var(--status-ok)" />}
          >
            <Globe size={12} color="var(--status-warn)" />
          </Show>
        </Show>
      </button>
      <span class="url-pill-text">{displayAddress()}</span>
      <Show when={activeTab()?.httpStatusCode && activeTab()!.httpStatusCode! >= 400}>
        <button
          class="wayback-mini-chip"
          onClick={(e) => {
            e.stopPropagation();
            const curUrl = activeTab()?.url;
            if (curUrl) void api.createTab(`https://web.archive.org/web/*/${curUrl}`);
          }}
          title={dict().contextExtra.waybackCheck}
        >
          Wayback
        </button>
      </Show>
      <span class="kbd-chip">Ctrl+K</span>
    </div>
  );

  const renderToolbarActions = (includeQuickNav = false) => (
    <>
      <Show when={activeTab() && Math.abs((activeTab()!.zoomFactor || 1) - 1) > 0.01}>
        <button
          class="pill-btn"
          onClick={() => void api.zoomReset()}
          title={dict().toolbar.zoomReset}
        >
          <span class="tabular">{Math.round((activeTab()!.zoomFactor || 1) * 100)}%</span>
        </button>
      </Show>

      <Show when={activeTab() && !activeTab()!.url.startsWith('min://')}>
        <button
          class="icon-btn"
          classList={{ active: Boolean(activeTab()?.isTranslated) }}
          onClick={() => void api.toggleTranslatePage()}
          title={activeTab()?.isTranslated ? dict().translate.translated : dict().translate.tooltip}
        >
          <Languages size={14} />
        </button>
        <button
          class="icon-btn"
          classList={{ active: Boolean(activeTab()?.isReadAloudActive) }}
          onClick={() => void api.toggleReadAloud()}
          title={dict().readAloud.tooltip}
        >
          <Volume2 size={14} />
        </button>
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
          onClick={() => openOverlay('qr')}
          title={dict().qrCode.title}
        >
          <QrCode size={14} />
        </button>
        <button
          class="icon-btn"
          onClick={() => void api.installCurrentAsPwa(true)}
          title={dict().pwa.installCurrent}
        >
          <AppWindow size={14} />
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

      <button
        class="icon-btn"
        classList={{ active: overlay() === 'collections' }}
        onClick={() => (overlay() === 'collections' ? closeOverlay() : openOverlay('collections'))}
        title={dict().collections.title}
      >
        <Layers size={14} />
      </button>

      <button
        class="icon-btn"
        style={{ position: 'relative' }}
        classList={{ active: overlay() === 'reading-list' }}
        onClick={() => (overlay() === 'reading-list' ? closeOverlay() : openOverlay('reading-list'))}
        title={dict().readingList.title}
      >
        <BookMarked size={14} />
        <Show when={snapshot().readingListUnreadCount > 0}>
          <span class="dl-badge tabular">{snapshot().readingListUnreadCount}</span>
        </Show>
      </button>

      <For each={enabledPopupExtensions()}>
        {(ext) => (
          <button
            class="ext-mini-btn"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              void api.openExtensionPopup(ext.id, {
                x: Math.round(r.left),
                y: Math.round(r.top),
                width: Math.round(r.width),
                height: Math.round(r.height),
              });
            }}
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

      <button
        class="icon-btn"
        style={{ position: 'relative' }}
        classList={{ active: overlay() === 'downloads' }}
        onClick={() => (overlay() === 'downloads' ? closeOverlay() : openOverlay('downloads'))}
        title={`${dict().toolbar.downloads} (Ctrl+J)`}
      >
        <Download size={14} />
        <Show when={snapshot().activeDownloadsCount > 0}>
          <span class="dl-badge tabular">{snapshot().activeDownloadsCount}</span>
        </Show>
      </button>

      <button
        class="icon-btn"
        classList={{ active: snapshot().aiSidebar.open }}
        onClick={() => void api.toggleAiSidebar()}
        title={dict().aiSidebar.tooltip}
      >
        <Sparkles size={14} color={snapshot().aiSidebar.open ? 'var(--accent)' : 'currentColor'} />
      </button>

      <Show when={includeQuickNav}>
        <button
          class="icon-btn"
          onClick={() => void api.createTab('min://settings')}
          title={`${dict().toolbar.settings} (Ctrl+,)`}
        >
          <Settings size={14} />
        </button>
      </Show>

      <button
        class="profile-chip-btn"
        onClick={() => (overlay() === 'profiles' ? closeOverlay() : openOverlay('profiles'))}
        title={snapshot().isGuest ? dict().profiles.guestBadge : `${snapshot().profileName} — ${dict().profiles.title}`}
      >
        <span class="profile-chip-dot" style={{ background: snapshot().profileColor }}>
          {snapshot().isGuest ? 'G' : snapshot().profileName.slice(0, 1).toUpperCase()}
        </span>
      </button>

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
      <button
        class="win-btn"
        onClick={() => void api.minimizeWindow()}
        aria-label={dict().toolbar.minimize}
        title={dict().toolbar.minimize}
      >
        <Minus size={14} />
      </button>
      <button
        class="win-btn"
        onClick={() => void api.toggleMaximizeWindow()}
        aria-label={snapshot().isMaximized ? dict().toolbar.restore : dict().toolbar.maximize}
        title={snapshot().isMaximized ? dict().toolbar.restore : dict().toolbar.maximize}
      >
        {snapshot().isMaximized ? <Copy size={11} /> : <Square size={11} />}
      </button>
      <button
        class="win-btn close"
        onClick={() => void api.closeWindow()}
        aria-label={dict().toolbar.closeWindow}
        title={dict().toolbar.closeWindow}
      >
        <X size={15} />
      </button>
    </div>
  );

  const sidebarStyle = () =>
    isSidebarNarrow()
      ? undefined
      : { width: `${Math.max(196, Math.min(320, settings().sidebarWidth))}px` };

  return (
    <div class="shell" classList={{ fullscreen: snapshot().isFullscreen }}>
      <Show when={!snapshot().isFullscreen}>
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
                  <Show when={!snapshot().isIncognito}>
                    <button
                      class="h-ws-btn"
                      onClick={openCreateWorkspaceModal}
                      title={dict().sidebar.newWorkspace}
                    >
                      <Plus size={12} />
                    </button>
                  </Show>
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
                            'drag-over': dragOverTabId() === tab.id,
                          }}
                          draggable={true}
                          onDragStart={(e) => {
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
      onMouseEnter={(e) => scheduleTabHover(tab, e.currentTarget)}
      onMouseLeave={clearTabHover}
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
            >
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

                <Show when={!snapshot().isIncognito}>
                  <button
                    class="workspace-btn workspace-add-btn"
                    onClick={openCreateWorkspaceModal}
                    title={dict().sidebar.newWorkspace}
                  >
                    <Plus size={13} />
                    <Show when={!settings().sidebarCollapsed}>
                      <span>{dict().sidebar.newWorkspace}</span>
                    </Show>
                  </button>
                </Show>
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
                        onClick={() => {
        clearTabHover();
        void api.activateTab(tab.id);
      }}
      onMouseEnter={(e) => scheduleTabHover(tab, e.currentTarget)}
      onMouseLeave={clearTabHover}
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
                    const groupTabs = createMemo(() =>
                      workspaceTabs().filter((t) => !t.isPinned && t.groupId === group.id),
                    );
                    return (
                      <div style={{ display: 'flex', 'flex-direction': 'column', gap: '3px', 'margin-bottom': '4px' }}>
                        <Show when={!settings().sidebarCollapsed}>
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
                              title={dict().contextMenu.ungroupTabs}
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

              {/* Enhanced Sidebar Mini Media Controller (Play/Pause, PiP, Mute, Dismiss) */}
              <Show when={!settings().sidebarCollapsed && snapshot().media}>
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
                      {media().isMuted ? <VolumeX size={14} /> : <Volume2 size={14} color="var(--accent)" />}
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

              <Show when={!settings().sidebarCollapsed}>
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
            style={{ 'margin-left': settings().layoutMode === 'horizontal' ? '8px' : '0px' }}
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

          {/* Floating Peek Preview Header & Backdrop */}
          <Show when={snapshot().peek.open}>
            <div
              class="peek-backdrop"
              onClick={(e) => {
                if (e.target === e.currentTarget) void api.closePeek();
              }}
            >
              <div class="peek-shell" onClick={(e) => e.stopPropagation()}>
                <div class="peek-header" title={dict().peek.hint}>
                  <div style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}>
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
                    <span style={{ color: 'var(--text-muted)' }}>· {extractHostname(snapshot().peek.url)}</span>
                  </div>
                  <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                    <button class="pill-btn active" onClick={() => void api.promotePeekToTab()}>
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

          {/* Web-Authenticated AI Assistant Sidebar Header (above live Gemini/ChatGPT/Claude view) */}
          <Show when={snapshot().aiSidebar.open}>
            <div class="ai-sidebar-shell">
              <div class="ai-sidebar-header">
                <div class="ai-provider-row">
                  <div class="ai-provider-tabs">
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
                  <div style={{ display: 'flex', gap: '2px', 'align-items': 'center' }}>
                    <button class="icon-btn" onClick={() => void api.reloadAiSidebar()} title={dict().toolbar.reload}>
                      <Show when={snapshot().aiSidebar.isLoading} fallback={<RefreshCw size={12} />}>
                        <Loader2 size={12} class="spin" />
                      </Show>
                    </button>
                    <button class="icon-btn" onClick={() => void api.promoteAiSidebar()} title={dict().aiSidebar.openAsTab}>
                      <ExternalLink size={12} />
                    </button>
                    <button class="icon-btn" onClick={() => void api.toggleAiSidebar(false)} title={dict().common.close}>
                      <X size={13} />
                    </button>
                  </div>
                </div>
                <div class="ai-quick-actions">
                  <button class="ai-chip-btn" onClick={() => void triggerAiAction('summarize')}>
                    <Sparkles size={11} />
                    <span>{dict().aiSidebar.summarize}</span>
                  </button>
                  <button class="ai-chip-btn" onClick={() => void triggerAiAction('explain-selection')}>
                    <span>{dict().aiSidebar.explainSelection}</span>
                  </button>
                  <button class="ai-chip-btn" onClick={() => void triggerAiAction('ask-page')}>
                    <span>{dict().aiSidebar.askPage}</span>
                  </button>
                </div>
                <Show when={aiStatusMsg()}>
                  <div class="ai-status-toast">{aiStatusMsg()}</div>
                </Show>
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
            <button
              class="icon-btn"
              onClick={openAddPanelModal}
              title={dict().sidebar.addWebPanel}
            >
              <Plus size={14} />
            </button>
          </aside>
        </div>
      </Show>

      {/* Tab Hover Preview Card (Edge / Chrome style) */}
      <Show when={!overlay() ? hoveredTab() : null}>
        {(hover) => (
          <div
            class="tab-hover-card"
            style={{ left: `${hover().x}px`, top: `${hover().y}px` }}
          >
            <Show when={hover().tab.thumbnailDataUrl}>
              <img class="tab-hover-thumb" src={hover().tab.thumbnailDataUrl!} alt="" />
            </Show>
            <div class="tab-hover-body">
              <div class="tab-hover-title">{hover().tab.title}</div>
              <div class="tab-hover-meta">
                <span>{extractHostname(hover().tab.url)}</span>
                <Show when={hover().tab.memoryKB > 0}>
                  <span class="tabular">{Math.round(hover().tab.memoryKB / 1024)} MB</span>
                </Show>
                <Show when={hover().tab.isHibernated}>
                  <span>{dict().sidebar.sleeping}</span>
                </Show>
              </div>
            </div>
          </div>
        )}
      </Show>

      {/* Overlays (Command Palette, Omnibox, Shield, Eco, Site Info, Downloads, Tab Search, Task Mgr, QR, Collections, Reading List, Profiles) */}
      <Overlays
        kind={overlay()}
        snapshot={snapshot()}
        initialQuery={overlayInitialQuery()}
        omniboxAnchor={omniboxAnchor()}
        onClose={closeOverlay}
        onSwitchOverlay={(next) => openOverlay(next)}
      />

      {/* Inline Rename Dialog */}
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
                  {dict().common.cancel}
                </button>
                <button type="submit" class="primary-btn">
                  {dict().common.save}
                </button>
              </div>
            </form>
          </div>
        )}
      </Show>

      {/* Create Workspace Modal */}
      <Show when={newWsModalOpen()}>
        <div
          class="overlay-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setNewWsModalOpen(false);
              void api.closeOverlay();
            }
          }}
        >
          <form
            class="popover-card"
            onSubmit={(e) => {
              e.preventDefault();
              const clean = newWsName().trim();
              if (!clean) return;
              void api.createWorkspace({ name: clean, icon: newWsIcon(), accentColor: newWsColor() });
              setNewWsModalOpen(false);
              void api.closeOverlay();
            }}
          >
            <div class="popover-title">{dict().sidebar.newWorkspace}</div>
            <input
              class="find-input"
              style={{ width: '100%', height: '36px' }}
              type="text"
              placeholder={dict().sidebar.workspaceNamePlaceholder}
              value={newWsName()}
              onInput={(e) => setNewWsName(e.currentTarget.value)}
              autofocus
            />
            <div style={{ display: 'flex', gap: '6px', 'flex-wrap': 'wrap' }}>
              <For each={WORKSPACE_ICONS}>
                {(ic) => (
                  <button
                    type="button"
                    class="icon-btn"
                    classList={{ active: newWsIcon() === ic }}
                    onClick={() => setNewWsIcon(ic)}
                  >
                    {renderWorkspaceIcon(ic)}
                  </button>
                )}
              </For>
            </div>
            <div style={{ display: 'flex', gap: '8px', 'align-items': 'center' }}>
              <For each={GROUP_COLOR_SWATCHES}>
                {(sw) => (
                  <button
                    type="button"
                    class="ws-color-dot"
                    classList={{ active: newWsColor() === sw.color }}
                    style={{ background: sw.color }}
                    title={sw.name}
                    onClick={() => setNewWsColor(sw.color)}
                  />
                )}
              </For>
            </div>
            <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px' }}>
              <button
                type="button"
                class="pill-btn"
                onClick={() => {
                  setNewWsModalOpen(false);
                  void api.closeOverlay();
                }}
              >
                {dict().common.cancel}
              </button>
              <button type="submit" class="primary-btn">
                {dict().common.save}
              </button>
            </div>
          </form>
        </div>
      </Show>

      {/* Add Custom Web Panel Modal */}
      <Show when={newPanelModalOpen()}>
        <div
          class="overlay-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setNewPanelModalOpen(false);
              void api.closeOverlay();
            }
          }}
        >
          <form
            class="popover-card"
            onSubmit={async (e) => {
              e.preventDefault();
              const normalized = normalizeUserUrl(newPanelUrl(), true);
              if (!normalized) {
                setNewPanelErr(dict().common.invalidUrl);
                return;
              }
              setNewPanelErr('');
              await api.addWebPanel({
                title: newPanelTitle().trim() || extractHostname(normalized),
                url: normalized,
                icon: newPanelIcon(),
              });
              setNewPanelModalOpen(false);
              void api.closeOverlay();
            }}
          >
            <div class="popover-title">{dict().sidebar.addWebPanel}</div>
            <input
              class="find-input"
              style={{ width: '100%', height: '36px' }}
              type="text"
              placeholder={dict().sidebar.webPanelTitle}
              value={newPanelTitle()}
              onInput={(e) => setNewPanelTitle(e.currentTarget.value)}
              autofocus
            />
            <input
              class="find-input"
              style={{ width: '100%', height: '36px' }}
              type="text"
              placeholder={dict().sidebar.webPanelUrl}
              value={newPanelUrl()}
              onInput={(e) => {
                setNewPanelUrl(e.currentTarget.value);
                setNewPanelErr('');
              }}
            />
            <Show when={newPanelErr()}>
              <div style={{ 'font-size': '11.5px', color: 'var(--status-danger)' }}>{newPanelErr()}</div>
            </Show>
            <div style={{ display: 'flex', gap: '6px' }}>
              <For each={PANEL_ICONS}>
                {(ic) => (
                  <button
                    type="button"
                    class="icon-btn"
                    classList={{ active: newPanelIcon() === ic }}
                    onClick={() => setNewPanelIcon(ic)}
                  >
                    {renderPanelIcon(ic)}
                  </button>
                )}
              </For>
            </div>
            <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px' }}>
              <button
                type="button"
                class="pill-btn"
                onClick={() => {
                  setNewPanelModalOpen(false);
                  void api.closeOverlay();
                }}
              >
                {dict().common.cancel}
              </button>
              <button type="submit" class="primary-btn">
                {dict().common.save}
              </button>
            </div>
          </form>
        </div>
      </Show>
    </div>
  );
};
