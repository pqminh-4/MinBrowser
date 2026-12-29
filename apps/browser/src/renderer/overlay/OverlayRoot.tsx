import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  type Component,
  type JSX,
} from 'solid-js';
import {
  Activity,
  AppWindow,
  ArrowLeft,
  Bookmark,
  BookMarked,
  BookOpen,
  Briefcase,
  Calculator,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Code2,
  Columns2,
  Copy,
  Cpu,
  Crosshair,
  Download,
  ExternalLink,
  EyeOff,
  FileDown,
  FileText,
  FolderOpen,
  Globe,
  History,
  KeyRound,
  Languages,
  Layers,
  LayoutPanelLeft,
  Lock,
  MessageCircle,
  Moon,
  Music,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Printer,
  Puzzle,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldOff,
  Sparkles,
  Sun,
  SunMoon,
  Terminal,
  Trash2,
  User,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-solid';
import {
  DEFAULT_SETTINGS,
  DEFAULT_WEB_PANELS,
  extractHostname,
  generateQrCodeSvg,
  getDict,
  GROUP_COLOR_SWATCHES,
  normalizeUserUrl,
  type BrowserSnapshot,
  type CollectionItemRecord,
  type CollectionRecord,
  type OmniboxSuggestion,
  type OverlayAnchorRect,
  type OverlayKind,
  type OverlayOpenRequest,
  type ProfileRecord,
  type ReadingListItem,
  type SiteInfoSnapshot,
  type SitePermissionDecision,
  type TabHoverPreviewPayload,
  type TaskManagerRow,
  type WebPanelItem,
  type Workspace,
} from '@minbrowser/shared';
import { SegmentedControl, ToggleSwitch } from '../components/UiPrimitives';

const FALLBACK_SNAPSHOT: BrowserSnapshot = {
  isIncognito: false,
  isGuest: false,
  profileId: 'default',
  profileName: 'Default',
  profileColor: '#78A2C2',
  appVersion: '0.1.0',
  workspaces: [],
  activeWorkspaceId: '',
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

const SPOTLIGHT_KINDS = new Set<OverlayKind>([
  'command',
  'tab-search',
  'task-manager',
  'rename-workspace',
  'rename-group',
  'create-workspace',
  'add-web-panel',
]);

interface ActionItem {
  id: string;
  label: string;
  sub: string;
  icon:
    | 'plus'
    | 'window'
    | 'incognito'
    | 'guest'
    | 'reopen'
    | 'layout'
    | 'split'
    | 'moon'
    | 'theme'
    | 'find'
    | 'reader'
    | 'read-aloud'
    | 'translate'
    | 'ai'
    | 'dark'
    | 'pip'
    | 'shot'
    | 'picker'
    | 'print'
    | 'pdf'
    | 'zoom-in'
    | 'zoom-out'
    | 'tab-search'
    | 'task-manager'
    | 'collections'
    | 'reading-list'
    | 'qr'
    | 'pwa'
    | 'bookmarks'
    | 'passwords'
    | 'downloads'
    | 'extensions'
    | 'notes'
    | 'settings'
    | 'history'
    | 'devtools';
  run: () => void;
}

function computeAnchoredStyle(
  anchor: OverlayAnchorRect | null | undefined,
  panelW: number,
  align: 'left' | 'right' = 'right',
  viewport: { w: number; h: number },
): JSX.CSSProperties {
  const vw = Math.max(viewport.w, 920);
  const vh = Math.max(viewport.h, 600);
  const w = Math.min(panelW, vw - 24);
  if (!anchor) {
    return {
      position: 'fixed',
      top: '54px',
      left: `${Math.max(12, Math.round((vw - w) / 2))}px`,
      width: `${w}px`,
      'max-height': `${Math.max(280, vh - 72)}px`,
    };
  }
  const desiredLeft = align === 'left' ? anchor.left : anchor.right - w;
  const left = Math.max(12, Math.min(vw - w - 12, Math.round(desiredLeft)));
  const top = Math.max(8, Math.min(vh - 200, Math.round(anchor.bottom + 8)));
  return {
    position: 'fixed',
    top: `${top}px`,
    left: `${left}px`,
    width: `${w}px`,
    'max-height': `${Math.max(260, vh - top - 16)}px`,
  };
}

export const OverlayRoot: Component = () => {
  const api = window.minBrowser!;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot>(FALLBACK_SNAPSHOT);
  const [req, setReq] = createSignal<OverlayOpenRequest | null>(null);
  const [hoverPreview, setHoverPreview] = createSignal<TabHoverPreviewPayload | null>(null);
  const [systemPrefersLight, setSystemPrefersLight] = createSignal(
    window.matchMedia('(prefers-color-scheme: light)').matches,
  );
  const [viewport, setViewport] = createSignal({
    w: window.innerWidth,
    h: window.innerHeight,
  });

  const anchoredStyle = (panelW: number, align: 'left' | 'right' = 'right') =>
    computeAnchoredStyle(anchor(), panelW, align, viewport());

  // Shared transient states
  const [query, setQuery] = createSignal('');
  const [localSuggestions, setLocalSuggestions] = createSignal<OmniboxSuggestion[]>([]);
  const [remoteSuggestions, setRemoteSuggestions] = createSignal<OmniboxSuggestion[]>([]);
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  const [updatingFilters, setUpdatingFilters] = createSignal(false);
  const [filterNotice, setFilterNotice] = createSignal('');
  const [toastMsg, setToastMsg] = createSignal('');

  // Site Info
  const [siteInfo, setSiteInfo] = createSignal<SiteInfoSnapshot | null>(null);
  const [siteCleared, setSiteCleared] = createSignal(false);

  // Tab Search
  const [tabSearchQuery, setTabSearchQuery] = createSignal('');
  const [tabSearchIdx, setTabSearchIdx] = createSignal(0);

  // Task Manager
  const [taskRows, setTaskRows] = createSignal<TaskManagerRow[]>([]);

  // Collections
  const [collections, setCollections] = createSignal<CollectionRecord[]>([]);
  const [selectedCollection, setSelectedCollection] = createSignal<CollectionRecord | null>(null);
  const [collectionItems, setCollectionItems] = createSignal<CollectionItemRecord[]>([]);
  const [newColName, setNewColName] = createSignal('');
  const [newColColor, setNewColColor] = createSignal(GROUP_COLOR_SWATCHES[0].color);
  const [newColNote, setNewColNote] = createSignal('');
  const [confirmDeleteColId, setConfirmDeleteColId] = createSignal<string | null>(null);

  // Reading List
  const [readingList, setReadingList] = createSignal<ReadingListItem[]>([]);
  const [readingTab, setReadingTab] = createSignal<'unread' | 'read'>('unread');

  // Profiles
  const [profiles, setProfiles] = createSignal<ProfileRecord[]>([]);
  const [newProfileName, setNewProfileName] = createSignal('');
  const [newProfileColor, setNewProfileColor] = createSignal(GROUP_COLOR_SWATCHES[0].color);
  const [editingProfileId, setEditingProfileId] = createSignal<string | null>(null);
  const [editingProfileName, setEditingProfileName] = createSignal('');
  const [confirmDeleteProfileId, setConfirmDeleteProfileId] = createSignal<string | null>(null);

  // Inline dialogs (including Bookmarks Bar Edit Bookmark modal)
  const [promptInputVal, setPromptInputVal] = createSignal('');
  const [editBmTitle, setEditBmTitle] = createSignal('');
  const [editBmUrl, setEditBmUrl] = createSignal('');
  const [editBmErr, setEditBmErr] = createSignal('');
  const [newWsName, setNewWsName] = createSignal('');
  const [newWsIcon, setNewWsIcon] = createSignal<Workspace['icon']>('globe');
  const [newWsColor, setNewWsColor] = createSignal(GROUP_COLOR_SWATCHES[0].color);
  const [newPanelTitle, setNewPanelTitle] = createSignal('');
  const [newPanelUrl, setNewPanelUrl] = createSignal('');
  const [newPanelIcon, setNewPanelIcon] = createSignal<WebPanelItem['icon']>('globe');
  const [newPanelErr, setNewPanelErr] = createSignal('');

  let inputRef: HTMLInputElement | undefined;
  let tabSearchRef: HTMLInputElement | undefined;
  let promptRef: HTMLInputElement | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const kind = createMemo<OverlayKind>(() => req()?.kind ?? null);
  const anchor = createMemo(() => req()?.anchor ?? null);
  const dict = createMemo(() => getDict(snapshot().settings.locale));
  const numLocale = createMemo(() => (snapshot().settings.locale === 'vi' ? 'vi-VN' : 'en-US'));
  const activeTab = createMemo(() =>
    snapshot().tabs.find((t) => t.id === snapshot().activeTabId) ?? null,
  );
  const isWebPage = createMemo(() => Boolean(activeTab() && !activeTab()!.url.startsWith('min://')));
  const enabledPopupExtensions = createMemo(() =>
    snapshot().extensions.filter((e) => e.enabled && (e.popupPath || e.optionsPage)),
  );
  const isLightEffective = createMemo(() => {
    if (snapshot().isIncognito) return false;
    const cm = snapshot().settings.colorMode;
    return cm === 'light' || (cm === 'system' && systemPrefersLight());
  });
  const toggleDarkLightQuick = () => {
    void api.updateSettings({ colorMode: isLightEffective() ? 'dark' : 'light' });
  };

  const showNotice = (msg: string) => {
    setToastMsg(msg);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => setToastMsg(''), 2400);
  };

  const close = () => {
    setReq(null);
    void api.closeOverlay();
  };

  const switchTo = (next: Exclude<OverlayKind, null>, preserveAnchor = true) => {
    const nextReq: OverlayOpenRequest = {
      kind: next,
      anchor: preserveAnchor ? anchor() : null,
    };
    setReq(nextReq);
    void api.openOverlay(nextReq);
  };

  createEffect(() => {
    const s = snapshot().settings;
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
    const offRender = api.onOverlayRender((nextReq) => {
      setHoverPreview(null);
      setReq(nextReq);
    });
    const offHoverShow = api.onTabHoverShow((payload) => {
      if (!req()) setHoverPreview(payload);
    });
    const offHoverHide = api.onTabHoverHide(() => {
      setHoverPreview(null);
    });

    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && req()) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onKey);

    onCleanup(() => {
      mql.removeEventListener('change', onThemeChange);
      offState();
      offEco();
      offRender();
      offHoverShow();
      offHoverHide();
      if (toastTimer) clearTimeout(toastTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    });
  });

  // Per-overlay lifecycle loader
  createEffect(() => {
    const cur = req();
    const k = cur?.kind ?? null;
    setToastMsg('');
    setFilterNotice('');

    if (k === 'command' || k === 'omnibox') {
      setQuery(cur?.initialQuery ?? '');
      setSelectedIndex(0);
      queueMicrotask(() => {
        inputRef?.focus();
        inputRef?.select();
      });
    } else if (k === 'site-info') {
      setSiteCleared(false);
      void api.getSiteInfo().then(setSiteInfo);
    } else if (k === 'tab-search') {
      setTabSearchQuery('');
      setTabSearchIdx(0);
      queueMicrotask(() => tabSearchRef?.focus());
    } else if (k === 'task-manager') {
      const load = () => void api.listTaskManager().then(setTaskRows);
      load();
      const timer = setInterval(load, 2000);
      onCleanup(() => clearInterval(timer));
    } else if (k === 'collections') {
      setSelectedCollection(null);
      setCollectionItems([]);
      setConfirmDeleteColId(null);
      void api.listCollections().then(setCollections);
    } else if (k === 'reading-list') {
      void api.listReadingList().then(setReadingList);
    } else if (k === 'profiles') {
      setConfirmDeleteProfileId(null);
      void api.listProfiles().then(setProfiles);
    } else if (k === 'rename-workspace' || k === 'rename-group') {
      setPromptInputVal(cur?.promptValue ?? '');
      queueMicrotask(() => {
        promptRef?.focus();
        promptRef?.select();
      });
    } else if (k === 'edit-bookmark') {
      try {
        const parsed = JSON.parse(cur?.promptValue || '{}') as { title?: string; url?: string };
        setEditBmTitle(parsed.title ?? '');
        setEditBmUrl(parsed.url ?? '');
      } catch {
        setEditBmTitle('');
        setEditBmUrl('');
      }
      setEditBmErr('');
      queueMicrotask(() => {
        promptRef?.focus();
        promptRef?.select();
      });
    } else if (k === 'create-workspace') {
      setNewWsName('');
      setNewWsIcon('globe');
      setNewWsColor(GROUP_COLOR_SWATCHES[snapshot().workspaces.length % GROUP_COLOR_SWATCHES.length].color);
      queueMicrotask(() => promptRef?.focus());
    } else if (k === 'add-web-panel') {
      setNewPanelTitle('');
      setNewPanelUrl('');
      setNewPanelIcon('globe');
      setNewPanelErr('');
      queueMicrotask(() => promptRef?.focus());
    }
  });

  // 2-Phase Omnibox suggestions
  const mergedOmniboxSuggestions = createMemo<OmniboxSuggestion[]>(() => {
    const local = localSuggestions();
    const remote = remoteSuggestions();
    if (remote.length === 0) return local;

    const head: OmniboxSuggestion[] = [];
    const tail: OmniboxSuggestion[] = [];
    const seenTitles = new Set<string>();

    for (const item of local) {
      if (item.id === 'smart-eval' || item.id === 'primary-action') {
        head.push(item);
        seenTitles.add(item.title.trim().toLowerCase());
      } else {
        tail.push(item);
      }
    }

    const dedupedRemote: OmniboxSuggestion[] = [];
    for (const r of remote) {
      const key = r.title.trim().toLowerCase();
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);
      dedupedRemote.push(r);
    }

    return [...head, ...dedupedRemote, ...tail].slice(0, 11);
  });

  createEffect(() => {
    if (kind() !== 'omnibox') {
      setRemoteSuggestions([]);
      return;
    }
    const q = query();
    let cancelled = false;

    const localTimer = setTimeout(() => {
      void api.getOmniboxSuggestions(q).then((res) => {
        if (cancelled) return;
        setLocalSuggestions(res);
        setSelectedIndex(0);
      });
    }, q ? 20 : 0);

    const trimmed = q.trim();
    let remoteTimer: ReturnType<typeof setTimeout> | null = null;
    if (trimmed.length >= 2) {
      remoteTimer = setTimeout(() => {
        void api.getRemoteOmniboxSuggestions(trimmed).then((remote) => {
          if (cancelled) return;
          setRemoteSuggestions(remote);
        });
      }, 115);
    } else {
      setRemoteSuggestions([]);
    }

    onCleanup(() => {
      cancelled = true;
      clearTimeout(localTimer);
      if (remoteTimer) clearTimeout(remoteTimer);
    });
  });

  const searchEngineBadge = createMemo(() => {
    switch (snapshot().settings.searchEngine) {
      case 'bing': return 'B';
      case 'duckduckgo': return 'D';
      case 'brave': return 'Br';
      case 'google':
      default: return 'G';
    }
  });

  const omniboxStyle = createMemo<JSX.CSSProperties>(() => {
    const a = anchor();
    const vw = Math.max(viewport().w, 920);
    if (!a) {
      const w = Math.min(620, vw - 24);
      return {
        position: 'fixed',
        top: '8px',
        left: `${Math.round((vw - w) / 2)}px`,
        width: `${w}px`,
      };
    }
    const desiredW = Math.min(vw - 24, Math.max(580, a.width + 44));
    const left = Math.max(12, Math.min(vw - desiredW - 12, Math.round(a.left - (desiredW - a.width) / 2)));
    const top = Math.max(6, a.top - 5);
    return {
      position: 'fixed',
      left: `${left}px`,
      top: `${top}px`,
      width: `${desiredW}px`,
    };
  });

  const renderSuggestText = (fullText: string, typed: string) => {
    const cleanTyped = typed.trim();
    if (!cleanTyped) return <span>{fullText}</span>;
    if (fullText.toLowerCase().startsWith(cleanTyped.toLowerCase())) {
      const prefix = fullText.slice(0, cleanTyped.length);
      const suffix = fullText.slice(cleanTyped.length);
      return (
        <span>
          <span>{prefix}</span>
          <strong class="suggest-bold">{suffix}</strong>
        </span>
      );
    }
    return <span>{fullText}</span>;
  };

  const commandActions = createMemo<ActionItem[]>(() => {
    const d = dict().commandPalette;
    const isVi = snapshot().settings.locale === 'vi';
    return [
      { id: 'new-tab', label: d.actionNewTab, sub: 'Ctrl+T', icon: 'plus', run: () => void api.createTab('min://newtab') },
      { id: 'new-window', label: d.actionNewWindow, sub: 'Ctrl+N', icon: 'window', run: () => void api.openNewWindow() },
      { id: 'incognito', label: d.actionNewIncognito, sub: 'Ctrl+Shift+N', icon: 'incognito', run: () => void api.openIncognitoWindow() },
      { id: 'guest', label: dict().profiles.guestMode, sub: 'Guest', icon: 'guest', run: () => void api.launchGuest() },
      { id: 'tab-search', label: dict().tabSearch.title, sub: 'Ctrl+Shift+A', icon: 'tab-search', run: () => switchTo('tab-search', false) },
      { id: 'ai-sidebar', label: dict().aiSidebar.tooltip, sub: 'Alt+A', icon: 'ai', run: () => void api.toggleAiSidebar() },
      { id: 'translate', label: dict().translate.tooltip, sub: 'Translate', icon: 'translate', run: () => void api.toggleTranslatePage() },
      { id: 'read-aloud', label: dict().readAloud.tooltip, sub: 'TTS', icon: 'read-aloud', run: () => void api.toggleReadAloud() },
      { id: 'collections', label: dict().collections.title, sub: 'Collections', icon: 'collections', run: () => switchTo('collections', false) },
      { id: 'reading-list', label: dict().readingList.title, sub: 'Read Later', icon: 'reading-list', run: () => switchTo('reading-list', false) },
      { id: 'qr-code', label: dict().qrCode.title, sub: 'QR', icon: 'qr', run: () => switchTo('qr', false) },
      { id: 'pwa-install', label: dict().pwa.installCurrent, sub: 'PWA', icon: 'pwa', run: () => void api.installCurrentAsPwa(true) },
      { id: 'task-manager', label: dict().taskManager.title, sub: 'Shift+Esc', icon: 'task-manager', run: () => switchTo('task-manager', false) },
      { id: 'reopen-tab', label: d.actionReopenClosed, sub: 'Ctrl+Shift+T', icon: 'reopen', run: () => void api.reopenClosedTab() },
      { id: 'find', label: d.actionFind, sub: 'Ctrl+F', icon: 'find', run: () => void api.openFind() },
      {
        id: 'toggle-layout',
        label: d.actionToggleLayout,
        sub: snapshot().settings.layoutMode === 'vertical' ? (isVi ? 'Thanh dọc' : 'Vertical') : (isVi ? 'Tab ngang' : 'Horizontal'),
        icon: 'layout',
        run: () => void api.updateSettings({ layoutMode: snapshot().settings.layoutMode === 'vertical' ? 'horizontal' : 'vertical' }),
      },
      { id: 'split-view', label: d.actionToggleSplit, sub: 'Ctrl+Shift+S', icon: 'split', run: () => void api.toggleSplitView() },
      { id: 'sleep-all', label: d.actionSleepAll, sub: `${snapshot().eco.totalMemoryMB} MB`, icon: 'moon', run: () => void api.hibernateAllInactive() },
      {
        id: 'toggle-color-mode',
        label: d.actionToggleTheme,
        sub: isLightEffective() ? (isVi ? 'Chế độ Sáng → Tối' : 'Light → Dark') : isVi ? 'Chế độ Tối → Sáng' : 'Dark → Light',
        icon: 'theme',
        run: () => toggleDarkLightQuick(),
      },
      {
        id: 'cycle-theme',
        label: d.actionCyclePreset,
        sub: snapshot().settings.themePreset,
        icon: 'theme',
        run: () => {
          const order = ['adaptive-mica', 'quiet-architectural', 'warm-editorial', 'swiss-industrial'] as const;
          const idx = order.indexOf(snapshot().settings.themePreset);
          void api.updateSettings({ themePreset: order[(idx + 1) % order.length] });
        },
      },
      { id: 'reader-mode', label: d.actionReaderMode, sub: 'Alt+R', icon: 'reader', run: () => void api.toggleReaderMode() },
      { id: 'smart-dark', label: d.actionSmartDark, sub: 'Alt+D', icon: 'dark', run: () => void api.toggleSmartDarkMode() },
      { id: 'pip', label: d.actionPip, sub: 'Alt+P', icon: 'pip', run: () => void api.togglePictureInPicture() },
      { id: 'shot-visible', label: d.actionScreenshotVisible, sub: 'Ctrl+Shift+X', icon: 'shot', run: () => void api.captureScreenshot('visible') },
      { id: 'shot-full', label: d.actionScreenshotFull, sub: 'Full-Page', icon: 'shot', run: () => void api.captureScreenshot('fullpage') },
      { id: 'picker', label: d.actionElementPicker, sub: 'Shield', icon: 'picker', run: () => void api.startElementPicker() },
      { id: 'print', label: d.actionPrint, sub: 'Ctrl+P', icon: 'print', run: () => void api.printPage() },
      { id: 'export-pdf', label: d.actionExportPdf, sub: 'PDF', icon: 'pdf', run: () => void api.exportPdf() },
      { id: 'zoom-in', label: d.actionZoomIn, sub: 'Ctrl++', icon: 'zoom-in', run: () => void api.zoomIn() },
      { id: 'zoom-out', label: d.actionZoomOut, sub: 'Ctrl+-', icon: 'zoom-out', run: () => void api.zoomOut() },
      { id: 'bookmarks', label: d.actionBookmarks, sub: 'min://bookmarks', icon: 'bookmarks', run: () => void api.createTab('min://bookmarks') },
      { id: 'passwords', label: d.actionPasswords, sub: 'min://passwords', icon: 'passwords', run: () => void api.createTab('min://passwords') },
      { id: 'downloads', label: d.actionDownloads, sub: 'min://downloads', icon: 'downloads', run: () => void api.createTab('min://downloads') },
      { id: 'extensions', label: d.actionExtensions, sub: 'min://extensions', icon: 'extensions', run: () => void api.createTab('min://extensions') },
      { id: 'notes', label: d.actionNotes, sub: 'min://notes', icon: 'notes', run: () => void api.createTab('min://notes') },
      { id: 'settings', label: d.actionSettings, sub: 'min://settings', icon: 'settings', run: () => void api.createTab('min://settings') },
      { id: 'history', label: d.actionHistory, sub: 'min://history', icon: 'history', run: () => void api.createTab('min://history') },
      { id: 'devtools', label: d.actionDevTools, sub: 'F12', icon: 'devtools', run: () => void api.openDevTools() },
    ];
  });

  const filteredCommandTabs = createMemo(() => {
    const q = query().trim().toLowerCase();
    return snapshot().tabs
      .filter((t) => !q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q))
      .slice(0, 5);
  });

  const filteredCommandActions = createMemo(() => {
    const q = query().trim().toLowerCase();
    return commandActions().filter(
      (a) => !q || a.label.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q),
    );
  });

  const commandFlatList = createMemo(() => [
    ...filteredCommandTabs().map((t) => ({ kind: 'tab' as const, tab: t })),
    ...filteredCommandActions().map((a) => ({ kind: 'action' as const, action: a })),
  ]);

  const executeOmniboxChoice = (choice?: OmniboxSuggestion) => {
    if (choice?.copyValue) {
      void api.copyText(choice.copyValue);
      showNotice(`${dict().common.copied}: ${choice.copyValue}`);
      return;
    }
    if (choice?.kind === 'tab' && choice.tabId) {
      void api.activateTab(choice.tabId);
      close();
      return;
    }
    const target = choice?.url || query().trim();
    if (target) void api.navigate(target);
    close();
  };

  const executeCommandChoice = (index: number) => {
    const item = commandFlatList()[index];
    if (!item) return;
    const isSibling =
      item.kind === 'action' &&
      ['tab-search', 'task-manager', 'collections', 'reading-list', 'qr-code'].includes(item.action.id);
    if (!isSibling) close();
    if (item.kind === 'tab') void api.activateTab(item.tab.id);
    else item.action.run();
  };

  const handlePaletteKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    const total = kind() === 'omnibox' ? mergedOmniboxSuggestions().length : commandFlatList().length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (total > 0) setSelectedIndex((i) => (i + 1) % total);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (total > 0) setSelectedIndex((i) => (i - 1 + total) % total);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (kind() === 'omnibox') executeOmniboxChoice(mergedOmniboxSuggestions()[selectedIndex()]);
      else executeCommandChoice(selectedIndex());
    }
  };

  const renderActionIcon = (icon: ActionItem['icon']) => {
    switch (icon) {
      case 'plus': return <Plus size={14} />;
      case 'window': return <AppWindow size={14} />;
      case 'incognito': return <EyeOff size={14} />;
      case 'guest': return <User size={14} />;
      case 'reopen': return <RotateCcw size={14} />;
      case 'layout': return <LayoutPanelLeft size={14} />;
      case 'split': return <Columns2 size={14} />;
      case 'moon': return <Moon size={14} />;
      case 'theme': return <SunMoon size={14} />;
      case 'find': return <Search size={14} />;
      case 'reader': return <BookOpen size={14} />;
      case 'read-aloud': return <Volume2 size={14} />;
      case 'translate': return <Languages size={14} />;
      case 'ai': return <Sparkles size={14} />;
      case 'dark': return <SunMoon size={14} />;
      case 'pip': return <PictureInPicture2 size={14} />;
      case 'shot': return <Camera size={14} />;
      case 'picker': return <Crosshair size={14} />;
      case 'print': return <Printer size={14} />;
      case 'pdf': return <FileDown size={14} />;
      case 'zoom-in': return <ZoomIn size={14} />;
      case 'zoom-out': return <ZoomOut size={14} />;
      case 'tab-search': return <Search size={14} />;
      case 'task-manager': return <Activity size={14} />;
      case 'collections': return <Layers size={14} />;
      case 'reading-list': return <BookMarked size={14} />;
      case 'qr': return <QrCode size={14} />;
      case 'pwa': return <AppWindow size={14} />;
      case 'bookmarks': return <Bookmark size={14} />;
      case 'passwords': return <KeyRound size={14} />;
      case 'downloads': return <Download size={14} />;
      case 'extensions': return <Puzzle size={14} />;
      case 'notes': return <FileText size={14} />;
      case 'settings': return <Settings size={14} />;
      case 'history': return <History size={14} />;
      case 'devtools': return <Terminal size={14} />;
    }
  };

  const renderSuggestionIcon = (item: OmniboxSuggestion) => {
    if (item.kind === 'color' && item.swatchColor) {
      return <span class="omnibox-color-swatch" style={{ background: item.swatchColor }} />;
    }
    switch (item.kind) {
      case 'calc':
      case 'unit': return <Calculator size={14} color="var(--accent)" />;
      case 'tab': return <Globe size={14} color="var(--accent)" />;
      case 'bookmark': return <Bookmark size={14} color="var(--accent)" />;
      case 'history': return <Clock size={14} color="var(--text-muted)" />;
      default: return <Search size={14} color="var(--text-muted)" />;
    }
  };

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

  const renderPanelIcon = (icon: WebPanelItem['icon']) => {
    switch (icon) {
      case 'message': return <MessageCircle size={14} />;
      case 'send': return <Send size={14} />;
      case 'sparkles': return <Sparkles size={14} />;
      case 'music': return <Music size={14} />;
      case 'file-text': return <FileText size={14} />;
      default: return <Globe size={14} />;
    }
  };

  const handleUpdateFilters = async () => {
    setUpdatingFilters(true);
    setFilterNotice('');
    try {
      const res = await api.updateShieldFilters();
      setFilterNotice(res?.updated ? dict().shield.updateOk : dict().shield.updateFail);
    } catch {
      setFilterNotice(dict().shield.updateFail);
    } finally {
      setUpdatingFilters(false);
    }
  };

  const qrData = createMemo(() => {
    if (kind() !== 'qr') return null;
    const url = activeTab()?.url || 'https://minbrowser.app';
    return { url, ...generateQrCodeSvg(url) };
  });

  const downloadQrPng = () => {
    const q = qrData();
    if (!q) return;
    const img = new Image();
    const svgBlob = new Blob([q.svg], { type: 'image/svg+xml;charset=utf-8' });
    const blobUrl = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, 512, 512);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, 512, 512);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = `qr-${extractHostname(q.url).replace(/[^a-z0-9.-]/gi, '_') || 'link'}.png`;
        a.click();
      }
      URL.revokeObjectURL(blobUrl);
    };
    img.src = blobUrl;
  };

  const wsNameById = createMemo(() => {
    const m = new Map<string, { name: string; color: string }>();
    for (const w of snapshot().workspaces) m.set(w.id, { name: w.name, color: w.accentColor });
    return m;
  });

  const filteredSearchTabs = createMemo(() => {
    const q = tabSearchQuery().trim().toLowerCase();
    return snapshot().tabs.filter(
      (t) => !q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q),
    );
  });

  const filteredRecentlyClosed = createMemo(() => {
    const q = tabSearchQuery().trim().toLowerCase();
    return (snapshot().recentlyClosedTabs ?? []).filter(
      (t) => !q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q),
    );
  });

  const openCollection = async (col: CollectionRecord) => {
    setSelectedCollection(col);
    const items = await api.listCollectionItems(col.id);
    setCollectionItems(items);
  };

  const handleCreateCollection = async () => {
    const name = newColName().trim();
    if (!name) return;
    setCollections(await api.createCollection(name, newColColor()));
    setNewColName('');
  };

  const handleAddCurrentPageToCollection = async () => {
    const col = selectedCollection();
    const tab = activeTab();
    if (!col || !tab || !tab.url.startsWith('http')) return;
    setCollectionItems(
      await api.addCollectionItem({
        collectionId: col.id,
        kind: 'page',
        title: tab.title || extractHostname(tab.url),
        url: tab.url,
      }),
    );
    showNotice(dict().collections.addedToast);
  };

  const handleAddNoteToCollection = async () => {
    const col = selectedCollection();
    const note = newColNote().trim();
    if (!col || !note) return;
    setCollectionItems(
      await api.addCollectionItem({
        collectionId: col.id,
        kind: 'note',
        title: note.slice(0, 48),
        note,
      }),
    );
    setNewColNote('');
  };

  const formatBytes = (b: number) => {
    if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
    if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} B`;
  };

  const isSpotlight = () => SPOTLIGHT_KINDS.has(kind());

  return (
    <div class="ov-root">
      {/* Passive Tab Hover Preview Card (occupies exact overlayView bounds when no interactive overlay is open) */}
      <Show when={!kind() && hoverPreview()}>
        {(hover) => (
          <div class="tab-hover-card">
            <Show when={hover().thumbnailDataUrl}>
              <img class="tab-hover-thumb" src={hover().thumbnailDataUrl!} alt="" />
            </Show>
            <div class="tab-hover-body">
              <div class="tab-hover-title">{hover().title}</div>
              <div class="tab-hover-meta">
                <span class="tab-hover-host">{extractHostname(hover().url) || hover().url}</span>
                <Show when={hover().memoryKB > 0}>
                  <span class="tabular">{Math.round(hover().memoryKB / 1024)} MB</span>
                </Show>
                <Show when={hover().isHibernated}>
                  <span>{dict().sidebar.sleeping}</span>
                </Show>
              </div>
            </div>
          </div>
        )}
      </Show>

      {/* Interactive Top-Layer Overlay (Live Webpage Stays Fully Visible Underneath!) */}
      <Show when={kind() !== null}>
        <div
          class="ov-backdrop"
          classList={{ spotlight: isSpotlight() }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          {/* 1. Real-Time Anchored Omnibox & Spotlight Command Palette */}
          <Show when={kind() === 'omnibox' || kind() === 'command'}>
            <div
              class="ov-palette"
              classList={{ 'is-omnibox': kind() === 'omnibox' }}
              style={kind() === 'omnibox' ? omniboxStyle() : undefined}
            >
              <div class="ov-palette-input-wrap">
                <Show
                  when={kind() === 'omnibox'}
                  fallback={<Search size={16} color="var(--text-muted)" />}
                >
                  <span class="omnibox-engine-badge">{searchEngineBadge()}</span>
                </Show>
                <input
                  ref={inputRef}
                  class="ov-palette-input"
                  value={query()}
                  onInput={(e) => {
                    setQuery(e.currentTarget.value);
                    setSelectedIndex(0);
                  }}
                  onKeyDown={handlePaletteKeyDown}
                  placeholder={
                    kind() === 'omnibox'
                      ? dict().searchPlaceholder
                      : dict().commandPalette.placeholder
                  }
                />
                <button class="ov-icon-btn" onClick={close} title={dict().common.close}>
                  <X size={14} />
                </button>
              </div>

              <Show when={toastMsg()}>
                <div class="ov-inline-toast">{toastMsg()}</div>
              </Show>

              <div class="command-list" classList={{ 'omnibox-list': kind() === 'omnibox' }}>
                <Show
                  when={kind() === 'omnibox'}
                  fallback={
                    <>
                      <Show when={filteredCommandTabs().length > 0}>
                        <div class="command-group-label">{dict().commandPalette.sectionTabs}</div>
                        <For each={filteredCommandTabs()}>
                          {(tab, idx) => (
                            <div
                              class="command-row"
                              classList={{ selected: selectedIndex() === idx() }}
                              onMouseEnter={() => setSelectedIndex(idx())}
                              onClick={() => executeCommandChoice(idx())}
                            >
                              <span class="command-row-icon"><Globe size={14} /></span>
                              <span class="command-row-title">{tab.title}</span>
                              <span class="command-row-sub">
                                {tab.isHibernated ? dict().sidebar.sleeping : extractHostname(tab.url)}
                              </span>
                            </div>
                          )}
                        </For>
                      </Show>

                      <Show when={filteredCommandActions().length > 0}>
                        <div class="command-group-label">{dict().commandPalette.sectionActions}</div>
                        <For each={filteredCommandActions()}>
                          {(action, idx) => {
                            const flatIdx = () => filteredCommandTabs().length + idx();
                            return (
                              <div
                                class="command-row"
                                classList={{ selected: selectedIndex() === flatIdx() }}
                                onMouseEnter={() => setSelectedIndex(flatIdx())}
                                onClick={() => executeCommandChoice(flatIdx())}
                              >
                                <span class="command-row-icon">{renderActionIcon(action.icon)}</span>
                                <span class="command-row-title">{action.label}</span>
                                <span class="command-row-sub tabular">{action.sub}</span>
                              </div>
                            );
                          }}
                        </For>
                      </Show>

                      <Show when={commandFlatList().length === 0}>
                        <div class="ov-empty-line">{dict().find.noResults}</div>
                      </Show>
                    </>
                  }
                >
                  <For each={mergedOmniboxSuggestions()}>
                    {(item, idx) => (
                      <div
                        class="command-row omnibox-row"
                        classList={{
                          selected: selectedIndex() === idx(),
                          'smart-row': item.kind === 'calc' || item.kind === 'unit' || item.kind === 'color',
                        }}
                        onMouseEnter={() => setSelectedIndex(idx())}
                        onClick={() => executeOmniboxChoice(item)}
                      >
                        <span class="command-row-icon">{renderSuggestionIcon(item)}</span>
                        <Show
                          when={item.kind === 'suggest'}
                          fallback={
                            <Show
                              when={item.id === 'primary-action' && item.kind === 'search'}
                              fallback={
                                <>
                                  <span class="command-row-title">{item.title}</span>
                                  <span class="command-row-sub">{item.badge ?? item.subtitle}</span>
                                </>
                              }
                            >
                              <span class="command-row-title">
                                {item.title}
                                <span class="omnibox-inline-sep"> — {item.subtitle}</span>
                              </span>
                            </Show>
                          }
                        >
                          <span class="command-row-title">{renderSuggestText(item.title, query())}</span>
                        </Show>
                      </div>
                    )}
                  </For>
                </Show>
              </div>
            </div>
          </Show>

          {/* 2. Progressive Disclosure Tools & Extensions Flyout (•••) */}
          <Show when={kind() === 'tools'}>
            <div class="ov-flyout tools-flyout" style={anchoredStyle(336, 'right')}>
              <Show when={isWebPage()}>
                <div class="tools-section">
                  <div class="ov-section-label">{dict().toolbar.pageToolsSection}</div>
                  <div class="tools-grid">
                    <button
                      class="tool-tile"
                      classList={{ active: Boolean(activeTab()?.isReaderMode) }}
                      onClick={() => {
                        void api.toggleReaderMode();
                        close();
                      }}
                    >
                      <BookOpen size={15} />
                      <span>{dict().toolbar.tileReader}</span>
                    </button>
                    <button
                      class="tool-tile"
                      classList={{ active: Boolean(activeTab()?.isTranslated) }}
                      onClick={() => {
                        void api.toggleTranslatePage();
                        close();
                      }}
                    >
                      <Languages size={15} />
                      <span>{dict().toolbar.tileTranslate}</span>
                    </button>
                    <button
                      class="tool-tile"
                      classList={{ active: Boolean(activeTab()?.isDarkMode) }}
                      onClick={() => {
                        void api.toggleSmartDarkMode();
                        close();
                      }}
                    >
                      <SunMoon size={15} />
                      <span>{dict().toolbar.tileSmartDark}</span>
                    </button>
                    <button
                      class="tool-tile"
                      classList={{ active: Boolean(activeTab()?.isReadAloudActive) }}
                      onClick={() => {
                        void api.toggleReadAloud();
                        close();
                      }}
                    >
                      <Volume2 size={15} />
                      <span>{dict().toolbar.tileReadAloud}</span>
                    </button>
                    <button
                      class="tool-tile"
                      onClick={(e) => {
                        close();
                        void api.captureScreenshot(e.shiftKey ? 'fullpage' : 'visible');
                      }}
                      title={`${dict().toolbar.screenshot} (Shift+Click: Full-Page)`}
                    >
                      <Camera size={15} />
                      <span>{dict().toolbar.tileScreenshot}</span>
                    </button>
                    <button
                      class="tool-tile"
                      onClick={() => switchTo('qr', true)}
                    >
                      <QrCode size={15} />
                      <span>{dict().toolbar.tileQrCode}</span>
                    </button>
                    <button
                      class="tool-tile"
                      onClick={() => {
                        void api.installCurrentAsPwa(true);
                        close();
                      }}
                    >
                      <AppWindow size={15} />
                      <span>{dict().toolbar.tileInstallApp}</span>
                    </button>
                    <button
                      class="tool-tile"
                      classList={{ active: Boolean(snapshot().splitTabId) }}
                      onClick={() => {
                        void api.toggleSplitView();
                        close();
                      }}
                    >
                      <Columns2 size={15} />
                      <span>{dict().toolbar.tileSplitView}</span>
                    </button>
                    <button
                      class="tool-tile"
                      onClick={() => {
                        close();
                        void api.printPage();
                      }}
                    >
                      <Printer size={15} />
                      <span>{dict().toolbar.tilePrint}</span>
                    </button>
                  </div>
                </div>
                <div class="ov-sep" />
              </Show>

              <div class="tools-section">
                <div class="ov-section-label">{dict().toolbar.browserToolsSection}</div>
                <div class="tools-menu-list">
                  <button class="tools-menu-row" onClick={() => switchTo('collections', true)}>
                    <Layers size={14} color="var(--tint-blue)" />
                    <span class="tools-menu-label">{dict().collections.title}</span>
                    <Show when={snapshot().collectionsCount > 0}>
                      <span class="tools-menu-meta tabular">{snapshot().collectionsCount}</span>
                    </Show>
                    <ChevronRight size={13} class="tools-chevron" />
                  </button>

                  <button class="tools-menu-row" onClick={() => switchTo('reading-list', true)}>
                    <BookMarked size={14} color="var(--tint-amber)" />
                    <span class="tools-menu-label">{dict().readingList.title}</span>
                    <Show when={snapshot().readingListUnreadCount > 0}>
                      <span class="tools-menu-meta accent tabular">{snapshot().readingListUnreadCount}</span>
                    </Show>
                    <ChevronRight size={13} class="tools-chevron" />
                  </button>

                  <button class="tools-menu-row" onClick={() => switchTo('eco', true)}>
                    <Cpu size={14} color="var(--tint-emerald)" />
                    <span class="tools-menu-label">{dict().toolbar.ecoSummary}</span>
                    <span class="tools-menu-meta tabular">
                      {snapshot().eco.totalMemoryMB || '—'} MB
                    </span>
                    <ChevronRight size={13} class="tools-chevron" />
                  </button>

                  <button class="tools-menu-row" onClick={() => switchTo('tab-search', false)}>
                    <Search size={14} color="var(--tint-sky)" />
                    <span class="tools-menu-label">{dict().tabSearch.title.split(' (')[0]}</span>
                    <span class="tools-menu-meta tabular">Ctrl+Shift+A</span>
                  </button>

                  <button class="tools-menu-row" onClick={() => switchTo('command', false)}>
                    <Terminal size={14} color="var(--tint-coral)" />
                    <span class="tools-menu-label">{dict().toolbar.commandPalette}</span>
                    <span class="tools-menu-meta tabular">Ctrl+K</span>
                  </button>
                </div>
              </div>

              <Show when={enabledPopupExtensions().length > 0}>
                <div class="ov-sep" />
                <div class="tools-section">
                  <div class="ov-section-label">{dict().toolbar.extensionsSection}</div>
                  <div class="tools-menu-list">
                    <For each={enabledPopupExtensions()}>
                      {(ext) => (
                        <button
                          class="tools-menu-row"
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            close();
                            void api.openExtensionPopup(ext.id, {
                              x: Math.round(r.left),
                              y: Math.round(r.top),
                              width: Math.round(r.width),
                              height: Math.round(r.height),
                            });
                          }}
                        >
                          <Show when={ext.iconDataUrl} fallback={<Puzzle size={14} />}>
                            <img src={ext.iconDataUrl!} alt="" class="ext-row-icon" />
                          </Show>
                          <span class="tools-menu-label">{ext.name}</span>
                          <ChevronRight size={13} class="tools-chevron" />
                        </button>
                      )}
                    </For>
                  </div>
                </div>
              </Show>

              <div class="ov-sep" />
              <div class="tools-footer-row">
                <button
                  class="tools-footer-btn"
                  onClick={() => {
                    void api.openNewWindow();
                    close();
                  }}
                >
                  <AppWindow size={13} />
                  <span>{snapshot().settings.locale === 'vi' ? 'Cửa sổ mới' : 'New Window'}</span>
                </button>
                <button
                  class="tools-footer-btn"
                  onClick={() => {
                    void api.openIncognitoWindow();
                    close();
                  }}
                >
                  <EyeOff size={13} />
                  <span>{dict().incognitoBadge}</span>
                </button>
                <button
                  class="tools-footer-btn"
                  onClick={toggleDarkLightQuick}
                  title={isLightEffective() ? dict().settings.dark : dict().settings.light}
                >
                  {isLightEffective() ? <Moon size={13} /> : <Sun size={13} color="var(--tint-amber)" />}
                </button>
                <button
                  class="tools-footer-btn"
                  onClick={() => {
                    void api.createTab('min://extensions');
                    close();
                  }}
                  title={dict().toolbar.extensions}
                >
                  <Puzzle size={13} />
                </button>
                <button
                  class="tools-footer-btn"
                  onClick={() => {
                    void api.createTab('min://settings');
                    close();
                  }}
                  title={dict().toolbar.settings}
                >
                  <Settings size={13} />
                </button>
              </div>
            </div>
          </Show>

          {/* 3. Shield Flyout */}
          <Show when={kind() === 'shield'}>
            <div class="ov-flyout" style={anchoredStyle(370, 'right')}>
              <div class="ov-head">
                <div class="ov-head-left">
                  {snapshot().shield.activeTabEnabled ? (
                    <Shield size={16} color="var(--accent)" />
                  ) : (
                    <ShieldOff size={16} color="var(--text-muted)" />
                  )}
                  <div>
                    <div class="ov-title">{dict().shield.title}</div>
                    <div class="ov-sub">{snapshot().shield.activeTabDomain || 'min://newtab'}</div>
                  </div>
                </div>
                <Show when={snapshot().shield.activeTabDomain && !snapshot().shield.activeTabDomain.startsWith('min://')}>
                  <ToggleSwitch
                    checked={snapshot().shield.activeTabEnabled}
                    onToggle={() => void api.toggleSiteShield(snapshot().shield.activeTabDomain)}
                    label={dict().shield.title}
                  />
                </Show>
              </div>

              <div class="ov-stat-row">
                <div class="ov-stat-cell">
                  <div class="ov-stat-val tabular">{snapshot().shield.activeTabBlocked.toLocaleString(numLocale())}</div>
                  <div class="ov-stat-lbl">{dict().shield.blockedOnPage}</div>
                </div>
                <div class="ov-stat-cell">
                  <div class="ov-stat-val tabular">{snapshot().shield.totalBlocked.toLocaleString(numLocale())}</div>
                  <div class="ov-stat-lbl">{dict().shield.totalBlocked}</div>
                </div>
              </div>

              <div class="ov-meta-bar">
                <span>
                  {snapshot().shield.engineBackend === 'rust-flatbuffers'
                    ? dict().shield.engineRust
                    : dict().shield.engineFallback}
                </span>
                <span class="tabular">
                  {snapshot().shield.ruleCount.toLocaleString(numLocale())} {dict().shield.rulesLoaded} · {snapshot().shield.engineLoadMs}ms
                </span>
              </div>

              <div>
                <div class="ov-section-label">{dict().shield.recentBlocked}</div>
                <Show
                  when={snapshot().shield.recentBlocked.length > 0}
                  fallback={<div class="ov-muted-note">{dict().shield.noBlockedYet}</div>}
                >
                  <div class="ov-scroll-list compact">
                    <For each={snapshot().shield.recentBlocked}>
                      {(item) => (
                        <div class="ov-mini-row">
                          <span class="ov-truncate">{item.domain}</span>
                          <span class="ov-mini-type tabular">{item.resourceType}</span>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
              </div>

              <Show when={snapshot().shield.customRulesForSite.length > 0}>
                <div>
                  <div class="ov-section-label">{dict().picker.customRules}</div>
                  <div class="ov-scroll-list compact">
                    <For each={snapshot().shield.customRulesForSite}>
                      {(rule) => (
                        <div class="ov-mini-row">
                          <span class="ov-truncate tabular">{rule.selector}</span>
                          <button
                            class="ov-icon-btn sm"
                            onClick={() => void api.deleteCustomSelector(rule.id)}
                            title={dict().common.delete}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              </Show>

              <Show when={filterNotice()}>
                <div class="ov-inline-toast">{filterNotice()}</div>
              </Show>

              <div class="ov-btn-row">
                <Show when={snapshot().shield.activeTabDomain && !snapshot().shield.activeTabDomain.startsWith('min://')}>
                  <button
                    class="ov-btn secondary"
                    style={{ flex: 1 }}
                    onClick={() => {
                      close();
                      void api.startElementPicker();
                    }}
                  >
                    <Crosshair size={13} />
                    <span>{dict().picker.start.split(' trên')[0]}</span>
                  </button>
                </Show>
                <button class="ov-btn primary" style={{ flex: 1 }} onClick={handleUpdateFilters} disabled={updatingFilters()}>
                  <RefreshCw size={13} />
                  <span>{updatingFilters() ? dict().shield.updating : dict().shield.updateFilters}</span>
                </button>
              </div>
            </div>
          </Show>

          {/* 4. Eco RAM Flyout */}
          <Show when={kind() === 'eco'}>
            <div class="ov-flyout" style={anchoredStyle(360, 'right')}>
              <div class="ov-head">
                <div class="ov-head-left">
                  <Cpu size={16} color="var(--accent)" />
                  <div class="ov-title">{dict().eco.title}</div>
                </div>
                <button class="ov-icon-btn" onClick={close}>
                  <X size={14} />
                </button>
              </div>

              <div class="ov-stat-row">
                <div class="ov-stat-cell">
                  <div class="ov-stat-val tabular">{snapshot().eco.totalMemoryMB} MB</div>
                  <div class="ov-stat-lbl">{dict().eco.totalRam}</div>
                </div>
                <div class="ov-stat-cell">
                  <div class="ov-stat-val tabular ok">{snapshot().eco.estimatedSavedMB} MB</div>
                  <div class="ov-stat-lbl">{dict().eco.savedRam}</div>
                </div>
                <div class="ov-stat-cell">
                  <div class="ov-stat-val tabular">{snapshot().eco.activeRendererCount}</div>
                  <div class="ov-stat-lbl">{dict().eco.activeTabs}</div>
                </div>
                <div class="ov-stat-cell">
                  <div class="ov-stat-val tabular">{snapshot().eco.hibernatedTabCount}</div>
                  <div class="ov-stat-lbl">{dict().eco.sleepingTabs}</div>
                </div>
              </div>

              <div class="ov-btn-row">
                <button
                  class="ov-btn primary"
                  style={{ flex: 1 }}
                  onClick={() => {
                    void api.hibernateAllInactive();
                    close();
                  }}
                >
                  <Moon size={13} />
                  <span>{dict().eco.sleepNow}</span>
                </button>
                <button class="ov-btn secondary" onClick={() => switchTo('task-manager', false)}>
                  <Activity size={13} />
                  <span>{dict().toolbar.taskManagerShort}</span>
                </button>
              </div>
            </div>
          </Show>

          {/* 5. Site Info Flyout (Anchored directly beneath Lock Icon) */}
          <Show when={kind() === 'site-info'}>
            <div class="ov-flyout" style={anchoredStyle(400, 'left')}>
              <div class="ov-head">
                <div class="ov-head-left">
                  <Show when={siteInfo()?.isSecure} fallback={<ShieldAlert size={16} color="var(--status-warn)" />}>
                    <Lock size={15} color="var(--status-ok)" />
                  </Show>
                  <div>
                    <div class="ov-title">{siteInfo()?.domain || dict().siteInfo.title}</div>
                    <div class="ov-sub" style={{ color: siteInfo()?.isSecure ? 'var(--status-ok)' : 'var(--status-warn)' }}>
                      {siteInfo()?.isInternal
                        ? dict().siteInfo.internal
                        : siteInfo()?.isSecure
                          ? dict().siteInfo.secure
                          : dict().siteInfo.insecure}
                    </div>
                  </div>
                </div>
                <button class="ov-icon-btn" onClick={close}>
                  <X size={14} />
                </button>
              </div>

              <Show when={siteInfo() && !siteInfo()!.isInternal}>
                <div class="ov-meta-box">
                  <div>
                    <div class="ov-meta-main">
                      {dict().siteInfo.cookiesLabel}: <strong class="tabular">{siteInfo()!.cookieCount}</strong>
                    </div>
                    <Show when={siteInfo()!.certificateIssuer}>
                      <div class="ov-sub">{dict().siteInfo.issuer}: {siteInfo()!.certificateIssuer}</div>
                    </Show>
                    <Show when={siteInfo()!.certificateValidTo}>
                      <div class="ov-sub tabular">
                        {dict().siteInfo.validUntil}: {new Date(siteInfo()!.certificateValidTo!).toLocaleDateString(numLocale())}
                      </div>
                    </Show>
                  </div>
                  <button
                    class="ov-btn secondary sm"
                    onClick={async () => {
                      const ok = await api.clearSiteCookies();
                      if (ok) {
                        setSiteCleared(true);
                        void api.getSiteInfo().then(setSiteInfo);
                      }
                    }}
                  >
                    <Trash2 size={12} />
                    <span>{siteCleared() ? dict().siteInfo.clearedSiteData : dict().siteInfo.clearSiteData}</span>
                  </button>
                </div>

                <div class="ov-hairline-group">
                  <div class="ov-hairline-row">
                    <span class="ov-row-label">{dict().siteInfo.forgetfulToggle}</span>
                    <ToggleSwitch
                      checked={siteInfo()!.isForgetful}
                      onToggle={async () => {
                        await api.toggleSiteForgetful();
                        void api.getSiteInfo().then(setSiteInfo);
                      }}
                    />
                  </div>
                  <div class="ov-hairline-row">
                    <span class="ov-row-label">{dict().siteInfo.blockScriptsToggle}</span>
                    <ToggleSwitch
                      checked={siteInfo()!.isScriptsBlocked}
                      onToggle={async () => {
                        await api.toggleSiteScripts();
                        void api.getSiteInfo().then(setSiteInfo);
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div class="ov-section-label">{dict().siteInfo.permissionsTitle}</div>
                  <div class="ov-perm-list">
                    <For each={siteInfo()!.permissions}>
                      {(p) => (
                        <div class="ov-perm-row">
                          <span>{p.label}</span>
                          <SegmentedControl<'ask' | SitePermissionDecision>
                            value={p.decision}
                            options={[
                              { value: 'ask', label: dict().siteInfo.ask },
                              { value: 'allow', label: dict().siteInfo.allow },
                              { value: 'deny', label: dict().siteInfo.deny },
                            ]}
                            onChange={async (mode) => {
                              await api.setSitePermission(siteInfo()!.domain, p.permission, mode);
                              void api.getSiteInfo().then(setSiteInfo);
                            }}
                          />
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              </Show>

              <button
                class="ov-btn secondary"
                onClick={() => {
                  void api.createTab('min://settings');
                  close();
                }}
              >
                <Settings size={13} />
                <span>{dict().siteInfo.openSiteSettings}</span>
              </button>
            </div>
          </Show>

          {/* 6. Downloads Flyout */}
          <Show when={kind() === 'downloads'}>
            <div class="ov-flyout" style={anchoredStyle(396, 'right')}>
              <div class="ov-head">
                <div class="ov-head-left">
                  <Download size={15} color="var(--accent)" />
                  <div class="ov-title">{dict().downloadsFlyout.title}</div>
                </div>
                <div class="ov-head-right">
                  <button
                    class="ov-btn secondary sm"
                    onClick={() => {
                      void api.createTab('min://downloads');
                      close();
                    }}
                  >
                    <span>{dict().downloadsFlyout.viewAll}</span>
                    <ExternalLink size={11} />
                  </button>
                  <button class="ov-icon-btn" onClick={close}>
                    <X size={14} />
                  </button>
                </div>
              </div>

              <Show
                when={snapshot().downloads.length > 0}
                fallback={<div class="ov-empty-line">{dict().downloadsFlyout.empty}</div>}
              >
                <div class="ov-scroll-list">
                  <For each={snapshot().downloads.slice(0, 8)}>
                    {(dl) => {
                      const pct = () =>
                        dl.totalBytes > 0 ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100)) : 0;
                      return (
                        <div class="ov-item-row">
                          <div class="ov-item-main">
                            <div class="ov-item-title">{dl.filename}</div>
                            <div class="ov-item-sub tabular">
                              {dl.state === 'progressing'
                                ? `${pct()}% · ${formatBytes(dl.receivedBytes)} / ${formatBytes(dl.totalBytes)}`
                                : dl.state === 'completed'
                                  ? `${formatBytes(dl.totalBytes || dl.receivedBytes)} · ${dict().downloads.statusCompleted}`
                                  : dl.state === 'paused'
                                    ? `${pct()}% · ${dict().downloads.statusPaused}`
                                    : dl.state === 'cancelled'
                                      ? dict().downloads.statusCancelled
                                      : dict().downloads.statusInterrupted}
                            </div>
                            <Show when={dl.state === 'progressing' || dl.state === 'paused'}>
                              <div class="ov-progress-track">
                                <div class="ov-progress-fill" style={{ width: `${pct()}%` }} />
                              </div>
                            </Show>
                          </div>
                          <div class="ov-item-actions">
                            <Show when={dl.state === 'progressing'}>
                              <button class="ov-icon-btn sm" onClick={() => void api.pauseDownload(dl.id)} title={dict().downloads.pause}>
                                <Pause size={13} />
                              </button>
                              <button class="ov-icon-btn sm" onClick={() => void api.cancelDownload(dl.id)} title={dict().downloads.cancel}>
                                <X size={13} />
                              </button>
                            </Show>
                            <Show when={dl.state === 'paused'}>
                              <button class="ov-icon-btn sm" onClick={() => void api.resumeDownload(dl.id)} title={dict().downloads.resume}>
                                <Play size={13} />
                              </button>
                            </Show>
                            <Show when={dl.state === 'completed'}>
                              <button class="ov-icon-btn sm" onClick={() => void api.openDownloadFile(dl.id)} title={dict().downloads.openFile}>
                                <ExternalLink size={13} />
                              </button>
                              <button class="ov-icon-btn sm" onClick={() => void api.showDownloadInFolder(dl.id)} title={dict().downloads.showInFolder}>
                                <FolderOpen size={13} />
                              </button>
                            </Show>
                            <Show when={dl.state === 'interrupted' || dl.state === 'cancelled'}>
                              <button class="ov-icon-btn sm" onClick={() => void api.retryDownload(dl.id)} title={dict().downloads.retry}>
                                <RotateCcw size={13} />
                              </button>
                            </Show>
                          </div>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </Show>
            </div>
          </Show>

          {/* 7. Tab Search Spotlight */}
          <Show when={kind() === 'tab-search'}>
            <div class="ov-palette" style={{ width: 'min(560px, 90vw)' }}>
              <div class="ov-palette-input-wrap">
                <Search size={15} color="var(--text-muted)" />
                <input
                  ref={tabSearchRef}
                  class="ov-palette-input"
                  value={tabSearchQuery()}
                  onInput={(e) => {
                    setTabSearchQuery(e.currentTarget.value);
                    setTabSearchIdx(0);
                  }}
                  onKeyDown={(e) => {
                    const openList = filteredSearchTabs();
                    const closedList = filteredRecentlyClosed();
                    const totalCount = openList.length + closedList.length;
                    if (e.key === 'Escape') {
                      close();
                    } else if (e.key === 'ArrowDown' && totalCount > 0) {
                      e.preventDefault();
                      setTabSearchIdx((i) => (i + 1) % totalCount);
                    } else if (e.key === 'ArrowUp' && totalCount > 0) {
                      e.preventDefault();
                      setTabSearchIdx((i) => (i - 1 + totalCount) % totalCount);
                    } else if (e.key === 'Enter' && totalCount > 0) {
                      e.preventDefault();
                      const idx = Math.min(tabSearchIdx(), totalCount - 1);
                      if (idx < openList.length) {
                        void api.activateTab(openList[idx].id);
                      } else {
                        const closed = closedList[idx - openList.length];
                        if (closed) void api.createTab(closed.url);
                      }
                      close();
                    }
                  }}
                  placeholder={dict().tabSearch.placeholder}
                />
                <button class="ov-icon-btn" onClick={close}>
                  <X size={14} />
                </button>
              </div>

              <div class="command-list">
                <div class="command-group-label">
                  {dict().tabSearch.openTabs} ({filteredSearchTabs().length})
                </div>
                <For each={filteredSearchTabs()}>
                  {(tab, idx) => {
                    const ws = wsNameById().get(tab.workspaceId);
                    return (
                      <div
                        class="command-row"
                        classList={{ active: tabSearchIdx() === idx() }}
                        onMouseEnter={() => setTabSearchIdx(idx())}
                        onClick={() => {
                          void api.activateTab(tab.id);
                          close();
                        }}
                      >
                        <span class="ws-pill-dot" style={{ background: ws?.color ?? 'var(--accent)' }} />
                        <span class="command-row-title">{tab.title}</span>
                        <span class="command-row-sub">
                          {ws?.name ?? ''} {tab.isHibernated ? `· ${dict().sidebar.sleeping}` : ''}
                        </span>
                        <button
                          class="ov-icon-btn sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            void api.closeTab(tab.id);
                          }}
                          title={dict().sidebar.closeTab}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    );
                  }}
                </For>

                <Show when={filteredRecentlyClosed().length > 0}>
                  <div class="command-group-label">{dict().tabSearch.recentlyClosed}</div>
                  <For each={filteredRecentlyClosed()}>
                    {(closed, idx) => {
                      const combinedIdx = () => filteredSearchTabs().length + idx();
                      return (
                        <div
                          class="command-row"
                          classList={{ active: tabSearchIdx() === combinedIdx() }}
                          onMouseEnter={() => setTabSearchIdx(combinedIdx())}
                          onClick={() => {
                            void api.createTab(closed.url);
                            close();
                          }}
                        >
                          <span class="command-row-icon"><RotateCcw size={13} /></span>
                          <span class="command-row-title">{closed.title || extractHostname(closed.url)}</span>
                          <span class="command-row-sub">{extractHostname(closed.url)}</span>
                        </div>
                      );
                    }}
                  </For>
                </Show>

                <Show when={filteredSearchTabs().length === 0 && filteredRecentlyClosed().length === 0}>
                  <div class="ov-empty-line">{dict().tabSearch.empty}</div>
                </Show>
              </div>
            </div>
          </Show>

          {/* 8. Task Manager Spotlight */}
          <Show when={kind() === 'task-manager'}>
            <div class="ov-modal" style={{ width: 'min(640px, 92vw)' }}>
              <div class="ov-head">
                <div class="ov-head-left">
                  <Activity size={16} color="var(--accent)" />
                  <div class="ov-title">{dict().taskManager.title}</div>
                </div>
                <div class="ov-head-right">
                  <button class="ov-icon-btn" onClick={() => void api.listTaskManager().then(setTaskRows)} title={dict().taskManager.refresh}>
                    <RefreshCw size={14} />
                  </button>
                  <button class="ov-icon-btn" onClick={close}>
                    <X size={14} />
                  </button>
                </div>
              </div>

              <div class="task-table-wrap">
                <table class="task-table">
                  <thead>
                    <tr>
                      <th>{dict().taskManager.colName}</th>
                      <th class="tabular">{dict().taskManager.colPid}</th>
                      <th class="tabular">{dict().taskManager.colCpu}</th>
                      <th class="tabular">{dict().taskManager.colMemory}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    <For each={taskRows()}>
                      {(row) => (
                        <tr>
                          <td class="task-title-cell" title={row.url || row.title}>
                            <span class="task-type-tag">{row.type}</span>
                            <span>{row.title}</span>
                          </td>
                          <td class="tabular">{row.pid}</td>
                          <td class="tabular">{row.cpuPercent.toFixed(1)}%</td>
                          <td class="tabular">{row.memoryMB} MB</td>
                          <td>
                            <Show when={!row.protected && row.type !== 'Browser'}>
                              <button
                                class="ov-btn danger sm"
                                onClick={async () => {
                                  await api.killTaskProcess(row.pid, row.tabId);
                                  void api.listTaskManager().then(setTaskRows);
                                }}
                              >
                                {dict().taskManager.endProcess}
                              </button>
                            </Show>
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </div>
          </Show>

          {/* 9. QR Code Flyout */}
          <Show when={kind() === 'qr' && qrData()}>
            <div class="ov-flyout center-body" style={anchoredStyle(320, 'right')}>
              <div class="ov-head" style={{ width: '100%' }}>
                <div class="ov-head-left">
                  <QrCode size={15} color="var(--accent)" />
                  <div class="ov-title">{dict().qrCode.title}</div>
                </div>
                <button class="ov-icon-btn" onClick={close}>
                  <X size={14} />
                </button>
              </div>
              <div class="qr-box" innerHTML={qrData()!.svg} />
              <div class="qr-url-caption" title={qrData()!.url}>{qrData()!.url}</div>
              <Show when={qrData()!.truncated}>
                <div class="ov-sub" style={{ color: 'var(--status-warn)' }}>{dict().qrCode.truncatedNote}</div>
              </Show>
              <Show when={toastMsg()}>
                <div class="ov-inline-toast" style={{ width: '100%' }}>{toastMsg()}</div>
              </Show>
              <div class="ov-btn-row" style={{ width: '100%' }}>
                <button class="ov-btn primary" style={{ flex: 1 }} onClick={downloadQrPng}>
                  <Download size={13} />
                  <span>{dict().qrCode.downloadPng}</span>
                </button>
                <button
                  class="ov-btn secondary"
                  onClick={() => {
                    void api.copyText(qrData()!.url);
                    showNotice(dict().qrCode.copied);
                  }}
                >
                  <Copy size={13} />
                  <span>{dict().qrCode.copyUrl}</span>
                </button>
              </div>
            </div>
          </Show>

          {/* 10. Collections Flyout */}
          <Show when={kind() === 'collections'}>
            <div class="ov-flyout" style={anchoredStyle(416, 'right')}>
              <div class="ov-head">
                <div class="ov-head-left">
                  <Show when={selectedCollection()}>
                    <button class="ov-icon-btn sm" onClick={() => setSelectedCollection(null)} title={dict().collections.back}>
                      <ArrowLeft size={14} />
                    </button>
                  </Show>
                  <Layers size={15} color="var(--accent)" />
                  <div class="ov-title">{selectedCollection()?.name ?? dict().collections.title}</div>
                </div>
                <button class="ov-icon-btn" onClick={close}>
                  <X size={14} />
                </button>
              </div>

              <Show when={toastMsg()}>
                <div class="ov-inline-toast">{toastMsg()}</div>
              </Show>

              <Show
                when={selectedCollection()}
                fallback={
                  <>
                    <div class="ov-input-row">
                      <input
                        class="ov-input"
                        value={newColName()}
                        onInput={(e) => setNewColName(e.currentTarget.value)}
                        onKeyDown={(e) => e.key === 'Enter' && void handleCreateCollection()}
                        placeholder={dict().collections.newPlaceholder}
                      />
                      <button class="ov-btn primary" onClick={() => void handleCreateCollection()}>
                        <Plus size={13} />
                        <span>{dict().collections.create}</span>
                      </button>
                    </div>
                    <div class="ov-swatch-row">
                      <For each={GROUP_COLOR_SWATCHES}>
                        {(sw) => (
                          <button
                            class="swatch-dot"
                            classList={{ active: newColColor() === sw.color }}
                            style={{ background: sw.color }}
                            onClick={() => setNewColColor(sw.color)}
                            title={sw.name}
                          />
                        )}
                      </For>
                    </div>

                    <Show
                      when={collections().length > 0}
                      fallback={<div class="ov-empty-line">{dict().collections.empty}</div>}
                    >
                      <div class="ov-scroll-list">
                        <For each={collections()}>
                          {(col) => (
                            <div class="ov-item-row clickable" onClick={() => void openCollection(col)}>
                              <span class="ws-pill-dot" style={{ background: col.color }} />
                              <div class="ov-item-main">
                                <div class="ov-item-title">{col.name}</div>
                                <div class="ov-item-sub tabular">{col.itemCount} {dict().common.itemsUnit}</div>
                              </div>
                              <Show
                                when={confirmDeleteColId() === col.id}
                                fallback={
                                  <button
                                    class="ov-icon-btn sm"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setConfirmDeleteColId(col.id);
                                    }}
                                    title={dict().common.delete}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                }
                              >
                                <div style={{ display: 'flex', gap: '4px' }} onClick={(e) => e.stopPropagation()}>
                                  <button
                                    class="ov-btn danger sm"
                                    onClick={async () => {
                                      setConfirmDeleteColId(null);
                                      setCollections(await api.deleteCollection(col.id));
                                    }}
                                    title={dict().collections.deleteConfirm}
                                  >
                                    {dict().common.confirm}
                                  </button>
                                  <button
                                    class="ov-btn secondary sm"
                                    onClick={() => setConfirmDeleteColId(null)}
                                  >
                                    {dict().common.cancel}
                                  </button>
                                </div>
                              </Show>
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>
                  </>
                }
              >
                {(col) => (
                  <>
                    <div class="ov-btn-row wrap">
                      <Show when={activeTab()?.url.startsWith('http')}>
                        <button class="ov-btn primary sm" onClick={() => void handleAddCurrentPageToCollection()}>
                          <Plus size={12} />
                          <span>{dict().collections.addCurrentPage}</span>
                        </button>
                      </Show>
                      <button
                        class="ov-btn secondary sm"
                        onClick={() => {
                          void api.openCollectionAll(col().id);
                          close();
                        }}
                      >
                        <ExternalLink size={12} />
                        <span>{dict().collections.openAll}</span>
                      </button>
                      <button
                        class="ov-btn secondary sm"
                        onClick={async () => {
                          const file = await api.exportCollection(col().id);
                          if (file) showNotice(dict().common.save);
                        }}
                      >
                        <FileDown size={12} />
                        <span>{dict().collections.exportMd}</span>
                      </button>
                    </div>

                    <div class="ov-input-row">
                      <input
                        class="ov-input"
                        value={newColNote()}
                        onInput={(e) => setNewColNote(e.currentTarget.value)}
                        onKeyDown={(e) => e.key === 'Enter' && void handleAddNoteToCollection()}
                        placeholder={dict().collections.addNotePlaceholder}
                      />
                      <button class="ov-btn secondary" onClick={() => void handleAddNoteToCollection()}>
                        {dict().collections.addNote}
                      </button>
                    </div>

                    <Show
                      when={collectionItems().length > 0}
                      fallback={<div class="ov-empty-line">{dict().collections.emptyItems}</div>}
                    >
                      <div class="ov-scroll-list">
                        <For each={collectionItems()}>
                          {(item) => (
                            <div class="ov-item-row">
                              <div
                                class="ov-item-main"
                                style={{ cursor: item.url ? 'pointer' : 'default' }}
                                onClick={() => {
                                  if (item.url) {
                                    void api.createTab(item.url);
                                    close();
                                  }
                                }}
                              >
                                <div class="ov-item-title">{item.title}</div>
                                <Show when={item.textContent || item.note}>
                                  <div class="collection-item-quote">{item.textContent || item.note}</div>
                                </Show>
                                <Show when={item.url}>
                                  <div class="ov-item-sub">{extractHostname(item.url!)}</div>
                                </Show>
                              </div>
                              <button
                                class="ov-icon-btn sm"
                                onClick={async () => {
                                  setCollectionItems(await api.deleteCollectionItem(col().id, item.id));
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>
                  </>
                )}
              </Show>
            </div>
          </Show>

          {/* 11. Reading List Flyout */}
          <Show when={kind() === 'reading-list'}>
            <div class="ov-flyout" style={anchoredStyle(400, 'right')}>
              <div class="ov-head">
                <div class="ov-head-left">
                  <BookMarked size={15} color="var(--accent)" />
                  <div class="ov-title">{dict().readingList.title}</div>
                </div>
                <button class="ov-icon-btn" onClick={close}>
                  <X size={14} />
                </button>
              </div>

              <Show when={activeTab()?.url.startsWith('http')}>
                <button
                  class="ov-btn primary"
                  onClick={async () => {
                    const t = activeTab()!;
                    setReadingList(await api.addToReadingList({ url: t.url, title: t.title, favicon: t.favicon }));
                  }}
                >
                  <Plus size={13} />
                  <span>{dict().readingList.addCurrent}</span>
                </button>
              </Show>

              <SegmentedControl<'unread' | 'read'>
                full
                value={readingTab()}
                options={[
                  { value: 'unread', label: `${dict().readingList.unread} (${readingList().filter((r) => !r.isRead).length})` },
                  { value: 'read', label: `${dict().readingList.read} (${readingList().filter((r) => r.isRead).length})` },
                ]}
                onChange={setReadingTab}
              />

              <div class="ov-scroll-list">
                <For each={readingList().filter((r) => (readingTab() === 'unread' ? !r.isRead : r.isRead))}>
                  {(item) => (
                    <div class="ov-item-row">
                      <div
                        class="ov-item-main"
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                          void api.createTab(item.url);
                          if (!item.isRead) void api.toggleReadingListRead(item.id, true);
                          close();
                        }}
                      >
                        <div class="ov-item-title">{item.title}</div>
                        <div class="ov-item-sub">{item.domain}</div>
                      </div>
                      <div class="ov-item-actions">
                        <button
                          class="ov-icon-btn sm"
                          onClick={async () => setReadingList(await api.toggleReadingListRead(item.id, !item.isRead))}
                          title={item.isRead ? dict().readingList.markUnread : dict().readingList.markRead}
                        >
                          <Check size={13} color={item.isRead ? 'var(--status-ok)' : undefined} />
                        </button>
                        <button
                          class="ov-icon-btn sm"
                          onClick={async () => setReadingList(await api.removeReadingListItem(item.id))}
                          title={dict().common.delete}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  )}
                </For>
                <Show
                  when={readingList().filter((r) => (readingTab() === 'unread' ? !r.isRead : r.isRead)).length === 0}
                >
                  <div class="ov-empty-line">
                    {readingTab() === 'unread' ? dict().readingList.emptyUnread : dict().readingList.emptyRead}
                  </div>
                </Show>
              </div>
            </div>
          </Show>

          {/* 12. Profiles Flyout */}
          <Show when={kind() === 'profiles'}>
            <div class="ov-flyout" style={anchoredStyle(386, 'right')}>
              <div class="ov-head">
                <div class="ov-head-left">
                  <User size={15} color="var(--accent)" />
                  <div class="ov-title">{dict().profiles.title}</div>
                </div>
                <button class="ov-icon-btn" onClick={close}>
                  <X size={14} />
                </button>
              </div>

              <div class="ov-scroll-list" style={{ 'max-height': '210px' }}>
                <For each={profiles()}>
                  {(prof) => {
                    const isCurrent = () => !snapshot().isGuest && prof.id === snapshot().profileId;
                    return (
                      <div class="ov-item-row">
                        <span class="profile-avatar-dot" style={{ background: prof.avatarColor }}>
                          {prof.name.slice(0, 1).toUpperCase()}
                        </span>
                        <div class="ov-item-main">
                          <Show
                            when={editingProfileId() === prof.id}
                            fallback={
                              <>
                                <div class="ov-item-title">{prof.name}</div>
                                <div class="ov-item-sub">
                                  {isCurrent() ? dict().profiles.currentBadge : prof.id}
                                </div>
                              </>
                            }
                          >
                            <div class="ov-input-row">
                              <input
                                class="ov-input sm"
                                value={editingProfileName()}
                                onInput={(e) => setEditingProfileName(e.currentTarget.value)}
                                onKeyDown={async (e) => {
                                  if (e.key === 'Enter' && editingProfileName().trim()) {
                                    await api.updateProfile(prof.id, { name: editingProfileName().trim() });
                                    setEditingProfileId(null);
                                    setProfiles(await api.listProfiles());
                                  } else if (e.key === 'Escape') {
                                    setEditingProfileId(null);
                                  }
                                }}
                              />
                              <button
                                class="ov-icon-btn sm"
                                onClick={async () => {
                                  if (editingProfileName().trim()) {
                                    await api.updateProfile(prof.id, { name: editingProfileName().trim() });
                                    setProfiles(await api.listProfiles());
                                  }
                                  setEditingProfileId(null);
                                }}
                              >
                                <Check size={12} />
                              </button>
                            </div>
                          </Show>
                        </div>

                        <div class="ov-item-actions">
                          <Show when={editingProfileId() !== prof.id}>
                            <button
                              class="ov-icon-btn sm"
                              onClick={() => {
                                setEditingProfileId(prof.id);
                                setEditingProfileName(prof.name);
                              }}
                              title={dict().common.edit}
                            >
                              <Settings size={12} />
                            </button>
                          </Show>
                          <Show when={!isCurrent()}>
                            <button
                              class="ov-btn secondary sm"
                              onClick={() => {
                                void api.launchProfile(prof.id);
                                close();
                              }}
                            >
                              {dict().profiles.openProfile}
                            </button>
                          </Show>
                          <Show when={!prof.isDefault && !isCurrent()}>
                            <Show
                              when={confirmDeleteProfileId() === prof.id}
                              fallback={
                                <button
                                  class="ov-icon-btn sm"
                                  onClick={() => setConfirmDeleteProfileId(prof.id)}
                                  title={dict().common.delete}
                                >
                                  <Trash2 size={13} />
                                </button>
                              }
                            >
                              <div style={{ display: 'flex', gap: '4px' }}>
                                <button
                                  class="ov-btn danger sm"
                                  onClick={async () => {
                                    setConfirmDeleteProfileId(null);
                                    await api.deleteProfile(prof.id);
                                    setProfiles(await api.listProfiles());
                                  }}
                                  title={dict().profiles.deleteConfirm}
                                >
                                  {dict().common.confirm}
                                </button>
                                <button
                                  class="ov-btn secondary sm"
                                  onClick={() => setConfirmDeleteProfileId(null)}
                                >
                                  {dict().common.cancel}
                                </button>
                              </div>
                            </Show>
                          </Show>
                        </div>
                      </div>
                    );
                  }}
                </For>
              </div>

              <button
                class="ov-btn secondary"
                onClick={() => {
                  void api.launchGuest();
                  close();
                }}
              >
                <EyeOff size={13} />
                <span>{dict().profiles.guestMode}</span>
              </button>

              <div class="ov-sep" />
              <div class="ov-section-label">{dict().profiles.createTitle}</div>
              <div class="ov-input-row">
                <input
                  class="ov-input"
                  value={newProfileName()}
                  onInput={(e) => setNewProfileName(e.currentTarget.value)}
                  placeholder={dict().profiles.namePlaceholder}
                />
                <button
                  class="ov-btn primary"
                  onClick={async () => {
                    const name = newProfileName().trim();
                    if (!name) return;
                    await api.createProfile({ name, avatarColor: newProfileColor(), launch: true });
                    setNewProfileName('');
                    setProfiles(await api.listProfiles());
                    close();
                  }}
                >
                  <Plus size={13} />
                  <span>{dict().profiles.createButton}</span>
                </button>
              </div>
              <div class="ov-swatch-row">
                <For each={GROUP_COLOR_SWATCHES}>
                  {(sw) => (
                    <button
                      class="swatch-dot"
                      classList={{ active: newProfileColor() === sw.color }}
                      style={{ background: sw.color }}
                      onClick={() => setNewProfileColor(sw.color)}
                    />
                  )}
                </For>
              </div>
            </div>
          </Show>

          {/* 13. Inline Rename Modal (Workspace / Tab Group) */}
          <Show when={kind() === 'rename-workspace' || kind() === 'rename-group'}>
            <form
              class="ov-modal sm"
              onSubmit={(e) => {
                e.preventDefault();
                const val = promptInputVal().trim();
                const id = req()?.promptId;
                if (val && id) {
                  if (kind() === 'rename-workspace') void api.renameWorkspace(id, val);
                  else void api.updateTabGroup(id, { name: val });
                }
                close();
              }}
            >
              <div class="ov-title">{dict().contextMenu.renamePromptTitle}</div>
              <input
                ref={promptRef}
                class="ov-input"
                type="text"
                value={promptInputVal()}
                onInput={(e) => setPromptInputVal(e.currentTarget.value)}
              />
              <div class="ov-btn-row end">
                <button type="button" class="ov-btn secondary" onClick={close}>
                  {dict().common.cancel}
                </button>
                <button type="submit" class="ov-btn primary">
                  {dict().common.save}
                </button>
              </div>
            </form>
          </Show>

          {/* 14. Create Workspace Modal */}
          <Show when={kind() === 'create-workspace'}>
            <form
              class="ov-modal sm"
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newWsName().trim();
                if (!clean) return;
                void api.createWorkspace({ name: clean, icon: newWsIcon(), accentColor: newWsColor() });
                close();
              }}
            >
              <div class="ov-title">{dict().sidebar.newWorkspace}</div>
              <input
                ref={promptRef}
                class="ov-input"
                type="text"
                placeholder={dict().sidebar.workspaceNamePlaceholder}
                value={newWsName()}
                onInput={(e) => setNewWsName(e.currentTarget.value)}
              />
              <div class="ov-icon-picker">
                <For each={WORKSPACE_ICONS}>
                  {(ic) => (
                    <button
                      type="button"
                      class="ov-icon-btn"
                      classList={{ active: newWsIcon() === ic }}
                      onClick={() => setNewWsIcon(ic)}
                    >
                      {renderWorkspaceIcon(ic)}
                    </button>
                  )}
                </For>
              </div>
              <div class="ov-swatch-row">
                <For each={GROUP_COLOR_SWATCHES}>
                  {(sw) => (
                    <button
                      type="button"
                      class="swatch-dot"
                      classList={{ active: newWsColor() === sw.color }}
                      style={{ background: sw.color }}
                      title={sw.name}
                      onClick={() => setNewWsColor(sw.color)}
                    />
                  )}
                </For>
              </div>
              <div class="ov-btn-row end">
                <button type="button" class="ov-btn secondary" onClick={close}>
                  {dict().common.cancel}
                </button>
                <button type="submit" class="ov-btn primary">
                  {dict().common.save}
                </button>
              </div>
            </form>
          </Show>

          {/* 15. Add Web Panel Modal */}
          <Show when={kind() === 'add-web-panel'}>
            <form
              class="ov-modal sm"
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
                close();
              }}
            >
              <div class="ov-title">{dict().sidebar.addWebPanel}</div>
              <input
                ref={promptRef}
                class="ov-input"
                type="text"
                placeholder={dict().sidebar.webPanelTitle}
                value={newPanelTitle()}
                onInput={(e) => setNewPanelTitle(e.currentTarget.value)}
              />
              <input
                class="ov-input"
                type="text"
                placeholder={dict().sidebar.webPanelUrl}
                value={newPanelUrl()}
                onInput={(e) => {
                  setNewPanelUrl(e.currentTarget.value);
                  setNewPanelErr('');
                }}
              />
              <Show when={newPanelErr()}>
                <div class="ov-error-line">{newPanelErr()}</div>
              </Show>
              <div class="ov-icon-picker">
                <For each={PANEL_ICONS}>
                  {(ic) => (
                    <button
                      type="button"
                      class="ov-icon-btn"
                      classList={{ active: newPanelIcon() === ic }}
                      onClick={() => setNewPanelIcon(ic)}
                    >
                      {renderPanelIcon(ic)}
                    </button>
                  )}
                </For>
              </div>
              <div class="ov-btn-row end">
                <button type="button" class="ov-btn secondary" onClick={close}>
                  {dict().common.cancel}
                </button>
                <button type="submit" class="ov-btn primary">
                  {dict().common.save}
                </button>
              </div>
            </form>
          </Show>

          {/* 16. Edit Bookmark Modal (triggered from Bookmarks Bar context menu) */}
          <Show when={kind() === 'edit-bookmark'}>
            <form
              class="ov-modal sm"
              onSubmit={async (e) => {
                e.preventDefault();
                const id = req()?.promptId;
                if (!id) return;
                const normalized = normalizeUserUrl(editBmUrl(), false);
                if (!normalized) {
                  setEditBmErr(dict().common.invalidUrl);
                  return;
                }
                setEditBmErr('');
                await api.updateBookmark(id, {
                  title: editBmTitle().trim() || extractHostname(normalized),
                  url: normalized,
                });
                close();
              }}
            >
              <div class="ov-title">{dict().contextMenu.editShortcutTitle}</div>
              <input
                ref={promptRef}
                class="ov-input"
                type="text"
                placeholder={dict().newTab.shortcutTitle}
                value={editBmTitle()}
                onInput={(e) => setEditBmTitle(e.currentTarget.value)}
              />
              <input
                class="ov-input"
                type="text"
                placeholder={dict().newTab.shortcutUrl}
                value={editBmUrl()}
                onInput={(e) => {
                  setEditBmUrl(e.currentTarget.value);
                  setEditBmErr('');
                }}
              />
              <Show when={editBmErr()}>
                <div class="ov-error-line">{editBmErr()}</div>
              </Show>
              <div class="ov-btn-row end">
                <button type="button" class="ov-btn secondary" onClick={close}>
                  {dict().common.cancel}
                </button>
                <button type="submit" class="ov-btn primary">
                  {dict().common.save}
                </button>
              </div>
            </form>
          </Show>
        </div>
      </Show>
    </div>
  );
};
