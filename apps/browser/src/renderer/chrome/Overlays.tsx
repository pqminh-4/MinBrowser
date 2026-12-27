import { createEffect, createMemo, createSignal, For, onCleanup, Show, type Component } from 'solid-js';
import {
  Activity,
  AppWindow,
  ArrowLeft,
  Bookmark,
  BookMarked,
  BookOpen,
  Calculator,
  Camera,
  Check,
  Clock,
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
  Moon,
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
  Settings,
  Shield,
  ShieldAlert,
  ShieldOff,
  Sparkles,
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
  extractHostname,
  generateQrCodeSvg,
  getDict,
  GROUP_COLOR_SWATCHES,
  type BrowserSnapshot,
  type CollectionItemRecord,
  type CollectionRecord,
  type OmniboxSuggestion,
  type ProfileRecord,
  type ReadingListItem,
  type SiteInfoSnapshot,
  type SitePermissionDecision,
  type TaskManagerRow,
} from '@minbrowser/shared';

export type OverlayKind =
  | 'command'
  | 'omnibox'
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
  | null;

interface OverlaysProps {
  kind: OverlayKind;
  snapshot: BrowserSnapshot;
  initialQuery?: string;
  omniboxAnchor?: { left: number; top: number; width: number } | null;
  onClose: () => void;
  onSwitchOverlay?: (next: OverlayKind) => void;
}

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

export const Overlays: Component<OverlaysProps> = (props) => {
  const api = window.minBrowser!;
  const dict = createMemo(() => getDict(props.snapshot.settings.locale));
  const numLocale = createMemo(() => (props.snapshot.settings.locale === 'vi' ? 'vi-VN' : 'en-US'));

  const [query, setQuery] = createSignal('');
  const [suggestions, setSuggestions] = createSignal<OmniboxSuggestion[]>([]);
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  const [updatingFilters, setUpdatingFilters] = createSignal(false);
  const [filterNotice, setFilterNotice] = createSignal('');
  const [toastMsg, setToastMsg] = createSignal('');

  // Site Info state
  const [siteInfo, setSiteInfo] = createSignal<SiteInfoSnapshot | null>(null);
  const [siteCleared, setSiteCleared] = createSignal(false);

  // Tab Search state
  const [tabSearchQuery, setTabSearchQuery] = createSignal('');

  // Task Manager state
  const [taskRows, setTaskRows] = createSignal<TaskManagerRow[]>([]);

  // Collections state
  const [collections, setCollections] = createSignal<CollectionRecord[]>([]);
  const [selectedCollection, setSelectedCollection] = createSignal<CollectionRecord | null>(null);
  const [collectionItems, setCollectionItems] = createSignal<CollectionItemRecord[]>([]);
  const [newColName, setNewColName] = createSignal('');
  const [newColColor, setNewColColor] = createSignal(GROUP_COLOR_SWATCHES[0].color);
  const [newColNote, setNewColNote] = createSignal('');

  // Reading List state
  const [readingList, setReadingList] = createSignal<ReadingListItem[]>([]);
  const [readingTab, setReadingTab] = createSignal<'unread' | 'read'>('unread');

  // Profiles state
  const [profiles, setProfiles] = createSignal<ProfileRecord[]>([]);
  const [newProfileName, setNewProfileName] = createSignal('');
  const [newProfileColor, setNewProfileColor] = createSignal(GROUP_COLOR_SWATCHES[1].color);
  const [editingProfileId, setEditingProfileId] = createSignal<string | null>(null);
  const [editingProfileName, setEditingProfileName] = createSignal('');

  let inputRef: HTMLInputElement | undefined;
  let tabSearchRef: HTMLInputElement | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const showNotice = (msg: string) => {
    setToastMsg(msg);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => setToastMsg(''), 2600);
  };

  onCleanup(() => {
    if (toastTimer) clearTimeout(toastTimer);
  });

  const activeTab = createMemo(() =>
    props.snapshot.tabs.find((t) => t.id === props.snapshot.activeTabId) ?? null,
  );

  const openSibling = (next: OverlayKind) => {
    if (props.onSwitchOverlay) props.onSwitchOverlay(next);
    else props.onClose();
  };

  // Lifecycle loader per overlay kind
  createEffect(() => {
    const kind = props.kind;
    setToastMsg('');

    if (kind === 'command' || kind === 'omnibox') {
      setQuery(props.initialQuery ?? '');
      setSelectedIndex(0);
      queueMicrotask(() => {
        inputRef?.focus();
        inputRef?.select();
      });
    } else if (kind === 'site-info') {
      setSiteCleared(false);
      void api.getSiteInfo().then(setSiteInfo);
    } else if (kind === 'tab-search') {
      setTabSearchQuery('');
      queueMicrotask(() => tabSearchRef?.focus());
    } else if (kind === 'task-manager') {
      const load = () => void api.listTaskManager().then(setTaskRows);
      load();
      const timer = setInterval(load, 2000);
      onCleanup(() => clearInterval(timer));
    } else if (kind === 'collections') {
      setSelectedCollection(null);
      setCollectionItems([]);
      void api.listCollections().then(setCollections);
    } else if (kind === 'reading-list') {
      void api.listReadingList().then(setReadingList);
    } else if (kind === 'profiles') {
      void api.listProfiles().then(setProfiles);
    }
  });

  // 2-Phase Real-Time Omnibox Suggestions:
  // Phase 1: Instant local results (calc, primary search/url, open tabs, bookmarks, history)
  // Phase 2: Live remote search autocomplete merged seamlessly below primary action
  const [localSuggestions, setLocalSuggestions] = createSignal<OmniboxSuggestion[]>([]);
  const [remoteSuggestions, setRemoteSuggestions] = createSignal<OmniboxSuggestion[]>([]);

  const mergedOmniboxSuggestions = createMemo<OmniboxSuggestion[]>(() => {
    const local = localSuggestions();
    const remote = remoteSuggestions();
    if (remote.length === 0) return local;

    // Place live search suggestions directly below smart-eval + primary-action (Chrome/Edge order)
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

    return [...head, ...dedupedRemote, ...tail].slice(0, 12);
  });

  createEffect(() => {
    setSuggestions(mergedOmniboxSuggestions());
  });

  createEffect(() => {
    if (props.kind !== 'omnibox') {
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
    }, q ? 25 : 0);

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
    switch (props.snapshot.settings.searchEngine) {
      case 'bing': return 'B';
      case 'duckduckgo': return 'D';
      case 'brave': return 'Br';
      case 'google':
      default: return 'G';
    }
  });

  const omniboxAnchoredStyle = createMemo(() => {
    if (props.kind !== 'omnibox' || !props.omniboxAnchor) return undefined;
    const anchor = props.omniboxAnchor;
    const desiredW = Math.min(window.innerWidth - 24, Math.max(560, anchor.width + 64));
    const left = Math.max(12, Math.min(anchor.left - 16, window.innerWidth - desiredW - 12));
    const top = Math.max(6, anchor.top - 4);
    return {
      position: 'fixed' as const,
      left: `${left}px`,
      top: `${top}px`,
      width: `${desiredW}px`,
      margin: '0',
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
    const isVi = props.snapshot.settings.locale === 'vi';
    return [
      {
        id: 'new-tab',
        label: d.actionNewTab,
        sub: 'Ctrl+T',
        icon: 'plus',
        run: () => void api.createTab('min://newtab'),
      },
      {
        id: 'new-window',
        label: d.actionNewWindow,
        sub: 'Ctrl+N',
        icon: 'window',
        run: () => void api.openNewWindow(),
      },
      {
        id: 'incognito',
        label: d.actionNewIncognito,
        sub: 'Ctrl+Shift+N',
        icon: 'incognito',
        run: () => void api.openIncognitoWindow(),
      },
      {
        id: 'guest',
        label: dict().profiles.guestMode,
        sub: 'Guest',
        icon: 'guest',
        run: () => void api.launchGuest(),
      },
      {
        id: 'tab-search',
        label: dict().tabSearch.title,
        sub: 'Ctrl+Shift+A',
        icon: 'tab-search',
        run: () => openSibling('tab-search'),
      },
      {
        id: 'ai-sidebar',
        label: dict().aiSidebar.tooltip,
        sub: 'Alt+A',
        icon: 'ai',
        run: () => void api.toggleAiSidebar(),
      },
      {
        id: 'translate',
        label: dict().translate.tooltip,
        sub: 'Google Translate',
        icon: 'translate',
        run: () => void api.toggleTranslatePage(),
      },
      {
        id: 'read-aloud',
        label: dict().readAloud.tooltip,
        sub: 'TTS',
        icon: 'read-aloud',
        run: () => void api.toggleReadAloud(),
      },
      {
        id: 'collections',
        label: dict().collections.title,
        sub: 'Edge',
        icon: 'collections',
        run: () => openSibling('collections'),
      },
      {
        id: 'reading-list',
        label: dict().readingList.title,
        sub: 'Read Later',
        icon: 'reading-list',
        run: () => openSibling('reading-list'),
      },
      {
        id: 'qr-code',
        label: dict().qrCode.title,
        sub: 'QR SVG/PNG',
        icon: 'qr',
        run: () => openSibling('qr'),
      },
      {
        id: 'pwa-install',
        label: dict().pwa.installCurrent,
        sub: 'PWA',
        icon: 'pwa',
        run: () => void api.installCurrentAsPwa(true),
      },
      {
        id: 'task-manager',
        label: dict().taskManager.title,
        sub: 'Shift+Esc',
        icon: 'task-manager',
        run: () => openSibling('task-manager'),
      },
      {
        id: 'reopen-tab',
        label: d.actionReopenClosed,
        sub: 'Ctrl+Shift+T',
        icon: 'reopen',
        run: () => void api.reopenClosedTab(),
      },
      {
        id: 'find',
        label: d.actionFind,
        sub: 'Ctrl+F',
        icon: 'find',
        run: () => void api.openFind(),
      },
      {
        id: 'toggle-layout',
        label: d.actionToggleLayout,
        sub:
          props.snapshot.settings.layoutMode === 'vertical'
            ? isVi ? 'Đang dùng: Thanh bên dọc' : 'Current: Vertical Sidebar'
            : isVi ? 'Đang dùng: Tab ngang' : 'Current: Horizontal Bar',
        icon: 'layout',
        run: () =>
          void api.updateSettings({
            layoutMode: props.snapshot.settings.layoutMode === 'vertical' ? 'horizontal' : 'vertical',
          }),
      },
      {
        id: 'split-view',
        label: d.actionToggleSplit,
        sub: 'Ctrl+Shift+S',
        icon: 'split',
        run: () => void api.toggleSplitView(),
      },
      {
        id: 'sleep-all',
        label: d.actionSleepAll,
        sub: `${props.snapshot.eco.totalMemoryMB} MB RAM`,
        icon: 'moon',
        run: () => void api.hibernateAllInactive(),
      },
      {
        id: 'cycle-theme',
        label: d.actionToggleTheme,
        sub: props.snapshot.settings.themePreset,
        icon: 'theme',
        run: () => {
          const order = ['adaptive-mica', 'quiet-architectural', 'warm-editorial', 'swiss-industrial'] as const;
          const idx = order.indexOf(props.snapshot.settings.themePreset);
          void api.updateSettings({ themePreset: order[(idx + 1) % order.length] });
        },
      },
      {
        id: 'reader-mode',
        label: d.actionReaderMode,
        sub: 'Alt+R',
        icon: 'reader',
        run: () => void api.toggleReaderMode(),
      },
      {
        id: 'smart-dark',
        label: d.actionSmartDark,
        sub: 'Alt+D',
        icon: 'dark',
        run: () => void api.toggleSmartDarkMode(),
      },
      {
        id: 'pip',
        label: d.actionPip,
        sub: 'Alt+P',
        icon: 'pip',
        run: () => void api.togglePictureInPicture(),
      },
      {
        id: 'shot-visible',
        label: d.actionScreenshotVisible,
        sub: 'Ctrl+Shift+X',
        icon: 'shot',
        run: () => void api.captureScreenshot('visible'),
      },
      {
        id: 'shot-full',
        label: d.actionScreenshotFull,
        sub: 'Studio',
        icon: 'shot',
        run: () => void api.captureScreenshot('fullpage'),
      },
      {
        id: 'picker',
        label: d.actionElementPicker,
        sub: 'Shield',
        icon: 'picker',
        run: () => void api.startElementPicker(),
      },
      {
        id: 'print',
        label: d.actionPrint,
        sub: 'Ctrl+P',
        icon: 'print',
        run: () => void api.printPage(),
      },
      {
        id: 'export-pdf',
        label: d.actionExportPdf,
        sub: 'PDF',
        icon: 'pdf',
        run: () => void api.exportPdf(),
      },
      {
        id: 'zoom-in',
        label: d.actionZoomIn,
        sub: 'Ctrl++',
        icon: 'zoom-in',
        run: () => void api.zoomIn(),
      },
      {
        id: 'zoom-out',
        label: d.actionZoomOut,
        sub: 'Ctrl+-',
        icon: 'zoom-out',
        run: () => void api.zoomOut(),
      },
      {
        id: 'bookmarks',
        label: d.actionBookmarks,
        sub: 'min://bookmarks',
        icon: 'bookmarks',
        run: () => void api.createTab('min://bookmarks'),
      },
      {
        id: 'passwords',
        label: d.actionPasswords,
        sub: 'min://passwords',
        icon: 'passwords',
        run: () => void api.createTab('min://passwords'),
      },
      {
        id: 'downloads',
        label: d.actionDownloads,
        sub: 'min://downloads',
        icon: 'downloads',
        run: () => void api.createTab('min://downloads'),
      },
      {
        id: 'extensions',
        label: d.actionExtensions,
        sub: 'min://extensions',
        icon: 'extensions',
        run: () => void api.createTab('min://extensions'),
      },
      {
        id: 'notes',
        label: d.actionNotes,
        sub: 'min://notes',
        icon: 'notes',
        run: () => void api.createTab('min://notes'),
      },
      {
        id: 'settings',
        label: d.actionSettings,
        sub: 'min://settings',
        icon: 'settings',
        run: () => void api.createTab('min://settings'),
      },
      {
        id: 'history',
        label: d.actionHistory,
        sub: 'min://history',
        icon: 'history',
        run: () => void api.createTab('min://history'),
      },
      {
        id: 'devtools',
        label: d.actionDevTools,
        sub: 'F12',
        icon: 'devtools',
        run: () => void api.openDevTools(),
      },
    ];
  });

  const filteredCommandTabs = createMemo(() => {
    const q = query().trim().toLowerCase();
    return props.snapshot.tabs
      .filter((t) => !q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q))
      .slice(0, 6);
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
      props.onClose();
      return;
    }
    const target = choice?.url || query().trim();
    if (target) {
      void api.navigate(target);
    }
    props.onClose();
  };

  const executeCommandChoice = (index: number) => {
    const item = commandFlatList()[index];
    if (!item) return;
    const isSiblingOverlay =
      item.kind === 'action' &&
      ['tab-search', 'task-manager', 'collections', 'reading-list', 'qr-code'].includes(item.action.id);
    if (!isSiblingOverlay) {
      props.onClose();
    }
    if (item.kind === 'tab') {
      void api.activateTab(item.tab.id);
    } else {
      item.action.run();
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      props.onClose();
      return;
    }

    const total = props.kind === 'omnibox' ? suggestions().length : commandFlatList().length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (total > 0) setSelectedIndex((i) => (i + 1) % total);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (total > 0) setSelectedIndex((i) => (i - 1 + total) % total);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (props.kind === 'omnibox') {
        executeOmniboxChoice(suggestions()[selectedIndex()]);
      } else {
        executeCommandChoice(selectedIndex());
      }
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
      case 'unit':
        return <Calculator size={14} color="var(--accent)" />;
      case 'tab': return <Globe size={14} />;
      case 'bookmark': return <Bookmark size={14} />;
      case 'history': return <Clock size={14} />;
      default: return <Search size={14} />;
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

  // QR SVG computation
  const qrData = createMemo(() => {
    if (props.kind !== 'qr') return null;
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

  // Tab Search filtered lists
  const wsNameById = createMemo(() => {
    const m = new Map<string, { name: string; color: string }>();
    for (const w of props.snapshot.workspaces) m.set(w.id, { name: w.name, color: w.accentColor });
    return m;
  });

  const filteredSearchTabs = createMemo(() => {
    const q = tabSearchQuery().trim().toLowerCase();
    return props.snapshot.tabs.filter(
      (t) => !q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q),
    );
  });

  const filteredRecentlyClosed = createMemo(() => {
    const q = tabSearchQuery().trim().toLowerCase();
    return (props.snapshot.recentlyClosedTabs ?? []).filter(
      (t) => !q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q),
    );
  });

  // Collections helpers
  const openCollection = async (col: CollectionRecord) => {
    setSelectedCollection(col);
    const items = await api.listCollectionItems(col.id);
    setCollectionItems(items);
  };

  const handleCreateCollection = async () => {
    const name = newColName().trim();
    if (!name) return;
    const next = await api.createCollection(name, newColColor());
    setCollections(next);
    setNewColName('');
  };

  const handleAddCurrentPageToCollection = async () => {
    const col = selectedCollection();
    const tab = activeTab();
    if (!col || !tab || !tab.url.startsWith('http')) return;
    const items = await api.addCollectionItem({
      collectionId: col.id,
      kind: 'page',
      title: tab.title || extractHostname(tab.url),
      url: tab.url,
    });
    setCollectionItems(items);
    showNotice(dict().collections.addedToast);
  };

  const handleAddNoteToCollection = async () => {
    const col = selectedCollection();
    const note = newColNote().trim();
    if (!col || !note) return;
    const items = await api.addCollectionItem({
      collectionId: col.id,
      kind: 'note',
      title: note.slice(0, 48),
      note,
    });
    setCollectionItems(items);
    setNewColNote('');
  };

  const formatBytes = (b: number) => {
    if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
    if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} B`;
  };

  return (
    <Show when={props.kind !== null}>
      <div
        class="overlay-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        {/* 1. Command Palette & Real-Time Anchored Omnibox */}
        <Show when={props.kind === 'command' || props.kind === 'omnibox'}>
          <div
            class="command-modal"
            classList={{ 'omnibox-anchored-modal': props.kind === 'omnibox' && Boolean(props.omniboxAnchor) }}
            style={omniboxAnchoredStyle()}
          >
            <div class="command-input-wrap">
              <Show
                when={props.kind === 'omnibox'}
                fallback={<Search size={17} color="var(--accent)" />}
              >
                <span class="omnibox-engine-badge">{searchEngineBadge()}</span>
              </Show>
              <input
                ref={inputRef}
                class="command-input"
                value={query()}
                onInput={(e) => {
                  setQuery(e.currentTarget.value);
                  setSelectedIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={
                  props.kind === 'omnibox'
                    ? dict().searchPlaceholder
                    : dict().commandPalette.placeholder
                }
              />
              <button class="icon-btn" onClick={props.onClose} title={dict().common.close}>
                <X size={15} />
              </button>
            </div>

            <Show when={toastMsg()}>
              <div class="overlay-toast-inline">{toastMsg()}</div>
            </Show>

            <div class="command-list" classList={{ 'omnibox-list': props.kind === 'omnibox' }}>
              <Show
                when={props.kind === 'omnibox'}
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
                            <Globe size={14} color="var(--accent)" />
                            <span class="command-row-title">{tab.title}</span>
                            <span class="command-row-sub">
                              {tab.isHibernated ? dict().sidebar.sleeping : tab.url.slice(0, 42)}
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
                              {renderActionIcon(action.icon)}
                              <span class="command-row-title">{action.label}</span>
                              <span class="command-row-sub tabular">{action.sub}</span>
                            </div>
                          );
                        }}
                      </For>
                    </Show>

                    <Show when={commandFlatList().length === 0}>
                      <div style={{ padding: '18px', 'text-align': 'center', color: 'var(--text-muted)', 'font-size': '12.5px' }}>
                        {dict().find.noResults}
                      </div>
                    </Show>
                  </>
                }
              >
                <For each={suggestions()}>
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
                      {renderSuggestionIcon(item)}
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
                              <span class="omnibox-inline-sep"> - {item.subtitle}</span>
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

        {/* 2. Brave Shield Popover */}
        <Show when={props.kind === 'shield'}>
          <div class="popover-card">
            <div class="popover-head">
              <div>
                <div class="popover-title" style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                  {props.snapshot.shield.activeTabEnabled ? (
                    <Shield size={17} color="var(--accent)" />
                  ) : (
                    <ShieldOff size={17} color="var(--text-muted)" />
                  )}
                  <span>{dict().shield.title}</span>
                </div>
                <div style={{ 'font-size': '12px', color: 'var(--text-muted)', 'margin-top': '2px' }}>
                  {props.snapshot.shield.activeTabDomain || 'min://newtab'}
                </div>
              </div>

              <Show when={props.snapshot.shield.activeTabDomain && !props.snapshot.shield.activeTabDomain.startsWith('min://')}>
                <button
                  class="pill-btn"
                  classList={{ active: props.snapshot.shield.activeTabEnabled }}
                  onClick={() => void api.toggleSiteShield(props.snapshot.shield.activeTabDomain)}
                >
                  {props.snapshot.shield.activeTabEnabled ? dict().shield.active : dict().shield.paused}
                </button>
              </Show>
            </div>

            <div class="stat-grid">
              <div class="stat-box">
                <div class="stat-value tabular">{props.snapshot.shield.activeTabBlocked.toLocaleString(numLocale())}</div>
                <div class="stat-label">{dict().shield.blockedOnPage}</div>
              </div>
              <div class="stat-box">
                <div class="stat-value tabular">{props.snapshot.shield.totalBlocked.toLocaleString(numLocale())}</div>
                <div class="stat-label">{dict().shield.totalBlocked}</div>
              </div>
            </div>

            <div class="stat-box" style={{ display: 'flex', 'flex-direction': 'column', gap: '4px' }}>
              <div style={{ display: 'flex', 'justify-content': 'space-between', 'font-size': '12px' }}>
                <span style={{ color: 'var(--accent-text)', 'font-weight': 500 }}>
                  {props.snapshot.shield.engineBackend === 'rust-flatbuffers'
                    ? dict().shield.engineRust
                    : dict().shield.engineFallback}
                </span>
                <span class="tabular" style={{ color: 'var(--text-muted)' }}>
                  {props.snapshot.shield.ruleCount.toLocaleString(numLocale())} {dict().shield.rulesLoaded} ·{' '}
                  {props.snapshot.shield.engineLoadMs}ms
                </span>
              </div>
              <div style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
                {props.snapshot.shield.activeLists.join(' · ')}
              </div>
            </div>

            <div>
              <div class="command-group-label" style={{ padding: '0 0 6px 0' }}>
                {dict().shield.recentBlocked}
              </div>
              <Show
                when={props.snapshot.shield.recentBlocked.length > 0}
                fallback={
                  <div style={{ 'font-size': '12px', color: 'var(--text-muted)', padding: '6px 0' }}>
                    {dict().shield.noBlockedYet}
                  </div>
                }
              >
                <div class="blocked-list">
                  <For each={props.snapshot.shield.recentBlocked}>
                    {(item) => (
                      <div class="blocked-row">
                        <span style={{ overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                          {item.domain}
                        </span>
                        <span class="blocked-type tabular">{item.resourceType}</span>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>

            <Show when={props.snapshot.shield.activeTabDomain && !props.snapshot.shield.activeTabDomain.startsWith('min://')}>
              <button
                class="primary-btn"
                onClick={() => {
                  props.onClose();
                  void api.startElementPicker();
                }}
              >
                <Crosshair size={14} />
                <span>{dict().picker.start}</span>
              </button>
            </Show>

            <Show when={props.snapshot.shield.customRulesForSite.length > 0}>
              <div>
                <div class="command-group-label" style={{ padding: '0 0 6px 0' }}>
                  {dict().picker.customRules}
                </div>
                <div class="blocked-list" style={{ 'max-height': '90px' }}>
                  <For each={props.snapshot.shield.customRulesForSite}>
                    {(rule) => (
                      <div class="blocked-row">
                        <span class="tabular" style={{ overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                          {rule.selector}
                        </span>
                        <button
                          class="tab-micro-btn always-visible"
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
              <div style={{ 'font-size': '11.5px', color: 'var(--accent-text)' }}>{filterNotice()}</div>
            </Show>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button class="primary-btn" style={{ flex: 1 }} onClick={handleUpdateFilters} disabled={updatingFilters()}>
                <RefreshCw size={14} />
                <span>{updatingFilters() ? dict().shield.updating : dict().shield.updateFilters}</span>
              </button>
              <button class="icon-btn" onClick={props.onClose} title={dict().common.close}>
                <X size={16} />
              </button>
            </div>
          </div>
        </Show>

        {/* 3. Eco RAM Popover */}
        <Show when={props.kind === 'eco'}>
          <div class="popover-card">
            <div class="popover-head">
              <div class="popover-title" style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <Cpu size={17} color="var(--accent)" />
                <span>{dict().eco.title}</span>
              </div>
              <button class="icon-btn" onClick={props.onClose} title={dict().common.close}>
                <X size={16} />
              </button>
            </div>

            <div class="stat-grid">
              <div class="stat-box">
                <div class="stat-value tabular">{props.snapshot.eco.totalMemoryMB} MB</div>
                <div class="stat-label">{dict().eco.totalRam}</div>
              </div>
              <div class="stat-box">
                <div class="stat-value tabular" style={{ color: 'var(--status-ok)' }}>
                  {props.snapshot.eco.estimatedSavedMB} MB
                </div>
                <div class="stat-label">{dict().eco.savedRam}</div>
              </div>
              <div class="stat-box">
                <div class="stat-value tabular">{props.snapshot.eco.activeRendererCount}</div>
                <div class="stat-label">{dict().eco.activeTabs}</div>
              </div>
              <div class="stat-box">
                <div class="stat-value tabular">{props.snapshot.eco.hibernatedTabCount}</div>
                <div class="stat-label">{dict().eco.sleepingTabs}</div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                class="primary-btn"
                style={{ flex: 1 }}
                onClick={() => {
                  void api.hibernateAllInactive();
                  props.onClose();
                }}
              >
                <Moon size={14} />
                <span>{dict().eco.sleepNow}</span>
              </button>
              <button
                class="pill-btn"
                onClick={() => openSibling('task-manager')}
                title={dict().taskManager.title}
              >
                <Activity size={13} />
                <span>Task Mgr</span>
              </button>
            </div>
          </div>
        </Show>

        {/* 4. Chrome Site Info Popover (Lock Icon Click) */}
        <Show when={props.kind === 'site-info'}>
          <div class="popover-card" style={{ width: '430px' }}>
            <div class="popover-head">
              <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <Show when={siteInfo()?.isSecure} fallback={<ShieldAlert size={17} color="var(--status-warn)" />}>
                  <Lock size={16} color="var(--status-ok)" />
                </Show>
                <div>
                  <div class="popover-title">{siteInfo()?.domain || dict().siteInfo.title}</div>
                  <div style={{ 'font-size': '11.5px', color: siteInfo()?.isSecure ? 'var(--status-ok)' : 'var(--status-warn)' }}>
                    {siteInfo()?.isInternal
                      ? dict().siteInfo.internal
                      : siteInfo()?.isSecure
                        ? dict().siteInfo.secure
                        : dict().siteInfo.insecure}
                  </div>
                </div>
              </div>
              <button class="icon-btn" onClick={props.onClose} title={dict().common.close}>
                <X size={16} />
              </button>
            </div>

            <Show when={siteInfo() && !siteInfo()!.isInternal}>
              <div class="stat-box" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
                <div>
                  <div style={{ 'font-size': '12px', color: 'var(--text-secondary)' }}>
                    {dict().siteInfo.cookiesLabel}: <strong class="tabular">{siteInfo()!.cookieCount}</strong>
                  </div>
                  <Show when={siteInfo()!.certificateIssuer}>
                    <div style={{ 'font-size': '11px', color: 'var(--text-muted)', 'margin-top': '2px' }}>
                      {dict().siteInfo.issuer}: {siteInfo()!.certificateIssuer}
                    </div>
                  </Show>
                </div>
                <button
                  class="pill-btn"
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

              <div class="site-info-toggles">
                <label class="site-info-toggle-row">
                  <span>{dict().siteInfo.forgetfulToggle}</span>
                  <input
                    type="checkbox"
                    checked={siteInfo()!.isForgetful}
                    onChange={async () => {
                      await api.toggleSiteForgetful();
                      void api.getSiteInfo().then(setSiteInfo);
                    }}
                  />
                </label>
                <label class="site-info-toggle-row">
                  <span>{dict().siteInfo.blockScriptsToggle}</span>
                  <input
                    type="checkbox"
                    checked={siteInfo()!.isScriptsBlocked}
                    onChange={async () => {
                      await api.toggleSiteScripts();
                      void api.getSiteInfo().then(setSiteInfo);
                    }}
                  />
                </label>
              </div>

              <div>
                <div class="command-group-label" style={{ padding: '0 0 6px 0' }}>
                  {dict().siteInfo.permissionsTitle}
                </div>
                <div class="site-perm-list">
                  <For each={siteInfo()!.permissions}>
                    {(p) => (
                      <div class="site-perm-row">
                        <span>{p.label}</span>
                        <div class="site-perm-seg">
                          {(['ask', 'allow', 'deny'] as Array<'ask' | SitePermissionDecision>).map((mode) => (
                            <button
                              class="seg-btn"
                              classList={{ active: p.decision === mode }}
                              onClick={async () => {
                                await api.setSitePermission(siteInfo()!.domain, p.permission, mode);
                                void api.getSiteInfo().then(setSiteInfo);
                              }}
                            >
                              {mode === 'ask'
                                ? dict().siteInfo.ask
                                : mode === 'allow'
                                  ? dict().siteInfo.allow
                                  : dict().siteInfo.deny}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </Show>

            <button
              class="pill-btn"
              style={{ 'justify-content': 'center' }}
              onClick={() => {
                void api.createTab('min://settings');
                props.onClose();
              }}
            >
              <Settings size={13} />
              <span>{dict().siteInfo.openSiteSettings}</span>
            </button>
          </div>
        </Show>

        {/* 5. Chrome/Edge Downloads Flyout Bubble */}
        <Show when={props.kind === 'downloads'}>
          <div class="popover-card" style={{ width: '430px' }}>
            <div class="popover-head">
              <div class="popover-title" style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <Download size={16} color="var(--accent)" />
                <span>{dict().downloadsFlyout.title}</span>
              </div>
              <div style={{ display: 'flex', gap: '6px', 'align-items': 'center' }}>
                <button
                  class="pill-btn"
                  onClick={() => {
                    void api.createTab('min://downloads');
                    props.onClose();
                  }}
                >
                  <span>{dict().downloadsFlyout.viewAll}</span>
                  <ExternalLink size={12} />
                </button>
                <button class="icon-btn" onClick={props.onClose}>
                  <X size={15} />
                </button>
              </div>
            </div>

            <Show
              when={props.snapshot.downloads.length > 0}
              fallback={
                <div style={{ padding: '20px 0', 'text-align': 'center', color: 'var(--text-muted)', 'font-size': '12.5px' }}>
                  {dict().downloadsFlyout.empty}
                </div>
              }
            >
              <div class="flyout-scroll-list">
                <For each={props.snapshot.downloads.slice(0, 8)}>
                  {(dl) => {
                    const pct = () =>
                      dl.totalBytes > 0 ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100)) : 0;
                    return (
                      <div class="flyout-dl-row">
                        <div class="flyout-dl-info">
                          <div class="flyout-dl-name">{dl.filename}</div>
                          <div class="flyout-dl-meta tabular">
                            {dl.state === 'progressing'
                              ? `${pct()}% · ${formatBytes(dl.receivedBytes)} / ${formatBytes(dl.totalBytes)}`
                              : dl.state === 'completed'
                                ? `${formatBytes(dl.totalBytes || dl.receivedBytes)} · ${dict().downloads.filterCompleted}`
                                : dl.state}
                          </div>
                          <Show when={dl.state === 'progressing' || dl.state === 'paused'}>
                            <div class="flyout-dl-bar">
                              <div class="flyout-dl-bar-fill" style={{ width: `${pct()}%` }} />
                            </div>
                          </Show>
                        </div>
                        <div class="flyout-dl-actions">
                          <Show when={dl.state === 'progressing'}>
                            <button class="icon-btn" onClick={() => void api.pauseDownload(dl.id)} title={dict().downloads.pause}>
                              <Pause size={13} />
                            </button>
                            <button class="icon-btn" onClick={() => void api.cancelDownload(dl.id)} title={dict().downloads.cancel}>
                              <X size={13} />
                            </button>
                          </Show>
                          <Show when={dl.state === 'paused'}>
                            <button class="icon-btn" onClick={() => void api.resumeDownload(dl.id)} title={dict().downloads.resume}>
                              <Play size={13} />
                            </button>
                          </Show>
                          <Show when={dl.state === 'completed'}>
                            <button class="icon-btn" onClick={() => void api.openDownloadFile(dl.id)} title={dict().downloads.openFile}>
                              <ExternalLink size={13} />
                            </button>
                            <button class="icon-btn" onClick={() => void api.showDownloadInFolder(dl.id)} title={dict().downloads.showInFolder}>
                              <FolderOpen size={13} />
                            </button>
                          </Show>
                          <Show when={dl.state === 'interrupted' || dl.state === 'cancelled'}>
                            <button class="icon-btn" onClick={() => void api.retryDownload(dl.id)} title={dict().downloads.retry}>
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

        {/* 6. Chrome / Edge Tab Search (Ctrl+Shift+A) */}
        <Show when={props.kind === 'tab-search'}>
          <div class="command-modal" style={{ width: '560px' }}>
            <div class="command-input-wrap">
              <Search size={16} color="var(--accent)" />
              <input
                ref={tabSearchRef}
                class="command-input"
                value={tabSearchQuery()}
                onInput={(e) => setTabSearchQuery(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') props.onClose();
                  if (e.key === 'Enter' && filteredSearchTabs()[0]) {
                    void api.activateTab(filteredSearchTabs()[0].id);
                    props.onClose();
                  }
                }}
                placeholder={dict().tabSearch.placeholder}
              />
              <button class="icon-btn" onClick={props.onClose}>
                <X size={15} />
              </button>
            </div>
            <div class="command-list" style={{ 'max-height': '420px' }}>
              <div class="command-group-label">
                {dict().tabSearch.openTabs} ({filteredSearchTabs().length})
              </div>
              <For each={filteredSearchTabs()}>
                {(tab) => {
                  const ws = wsNameById().get(tab.workspaceId);
                  return (
                    <div
                      class="command-row"
                      onClick={() => {
                        void api.activateTab(tab.id);
                        props.onClose();
                      }}
                    >
                      <span class="ws-pill-dot" style={{ background: ws?.color ?? 'var(--accent)' }} />
                      <span class="command-row-title">{tab.title}</span>
                      <span class="command-row-sub">
                        {ws?.name ?? ''} {tab.isHibernated ? `· ${dict().sidebar.sleeping}` : ''}
                      </span>
                      <button
                        class="tab-micro-btn always-visible"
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
                  {(closed) => (
                    <div
                      class="command-row"
                      onClick={() => {
                        void api.createTab(closed.url);
                        props.onClose();
                      }}
                    >
                      <RotateCcw size={13} color="var(--text-muted)" />
                      <span class="command-row-title">{closed.title || extractHostname(closed.url)}</span>
                      <span class="command-row-sub">{extractHostname(closed.url)}</span>
                    </div>
                  )}
                </For>
              </Show>

              <Show when={filteredSearchTabs().length === 0 && filteredRecentlyClosed().length === 0}>
                <div style={{ padding: '20px', 'text-align': 'center', color: 'var(--text-muted)', 'font-size': '12.5px' }}>
                  {dict().tabSearch.empty}
                </div>
              </Show>
            </div>
          </div>
        </Show>

        {/* 7. Chrome Task Manager (Shift+Esc) */}
        <Show when={props.kind === 'task-manager'}>
          <div class="popover-card" style={{ width: '640px', 'max-width': '92vw' }}>
            <div class="popover-head">
              <div class="popover-title" style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <Activity size={17} color="var(--accent)" />
                <span>{dict().taskManager.title}</span>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button class="icon-btn" onClick={() => void api.listTaskManager().then(setTaskRows)} title={dict().taskManager.refresh}>
                  <RefreshCw size={14} />
                </button>
                <button class="icon-btn" onClick={props.onClose}>
                  <X size={15} />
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
                          <Show when={row.type !== 'Browser'}>
                            <button
                              class="pill-btn danger-pill"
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

        {/* 8. QR Code Modal */}
        <Show when={props.kind === 'qr' && qrData()}>
          <div class="popover-card" style={{ width: '360px', 'align-items': 'center', 'text-align': 'center' }}>
            <div class="popover-head" style={{ width: '100%' }}>
              <div class="popover-title" style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <QrCode size={16} color="var(--accent)" />
                <span>{dict().qrCode.title}</span>
              </div>
              <button class="icon-btn" onClick={props.onClose}>
                <X size={15} />
              </button>
            </div>

            <div class="qr-box" innerHTML={qrData()!.svg} />
            <div class="qr-url-caption" title={qrData()!.url}>{qrData()!.url}</div>
            <Show when={qrData()!.truncated}>
              <div style={{ 'font-size': '11px', color: 'var(--status-warn)' }}>{dict().qrCode.truncatedNote}</div>
            </Show>
            <Show when={toastMsg()}>
              <div class="overlay-toast-inline">{toastMsg()}</div>
            </Show>

            <div style={{ display: 'flex', gap: '8px', width: '100%' }}>
              <button class="primary-btn" style={{ flex: 1 }} onClick={downloadQrPng}>
                <Download size={14} />
                <span>{dict().qrCode.downloadPng}</span>
              </button>
              <button
                class="pill-btn"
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

        {/* 9. Edge Collections Overlay */}
        <Show when={props.kind === 'collections'}>
          <div class="popover-card" style={{ width: '460px' }}>
            <div class="popover-head">
              <div class="popover-title" style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <Show when={selectedCollection()}>
                  <button class="icon-btn" onClick={() => setSelectedCollection(null)} title={dict().collections.back}>
                    <ArrowLeft size={14} />
                  </button>
                </Show>
                <Layers size={16} color="var(--accent)" />
                <span>{selectedCollection()?.name ?? dict().collections.title}</span>
              </div>
              <button class="icon-btn" onClick={props.onClose}>
                <X size={15} />
              </button>
            </div>

            <Show when={toastMsg()}>
              <div class="overlay-toast-inline">{toastMsg()}</div>
            </Show>

            <Show
              when={selectedCollection()}
              fallback={
                <>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      class="modal-input"
                      style={{ flex: 1 }}
                      value={newColName()}
                      onInput={(e) => setNewColName(e.currentTarget.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void handleCreateCollection()}
                      placeholder={dict().collections.newPlaceholder}
                    />
                    <button class="primary-btn" onClick={() => void handleCreateCollection()}>
                      <Plus size={14} />
                      <span>{dict().collections.create}</span>
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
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
                    fallback={
                      <div style={{ padding: '18px 0', 'text-align': 'center', color: 'var(--text-muted)', 'font-size': '12.5px' }}>
                        {dict().collections.empty}
                      </div>
                    }
                  >
                    <div class="flyout-scroll-list">
                      <For each={collections()}>
                        {(col) => (
                          <div class="collection-card-row" onClick={() => void openCollection(col)}>
                            <span class="ws-pill-dot" style={{ background: col.color }} />
                            <div style={{ flex: 1, 'min-width': 0 }}>
                              <div class="flyout-dl-name">{col.name}</div>
                              <div class="flyout-dl-meta">{col.itemCount} items</div>
                            </div>
                            <button
                              class="icon-btn"
                              onClick={async (e) => {
                                e.stopPropagation();
                                setCollections(await api.deleteCollection(col.id));
                              }}
                              title={dict().common.delete}
                            >
                              <Trash2 size={13} />
                            </button>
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
                  <div style={{ display: 'flex', gap: '6px', 'flex-wrap': 'wrap' }}>
                    <Show when={activeTab()?.url.startsWith('http')}>
                      <button class="primary-btn" onClick={() => void handleAddCurrentPageToCollection()}>
                        <Plus size={13} />
                        <span>{dict().collections.addCurrentPage}</span>
                      </button>
                    </Show>
                    <button
                      class="pill-btn"
                      onClick={() => {
                        void api.openCollectionAll(col().id);
                        props.onClose();
                      }}
                    >
                      <ExternalLink size={12} />
                      <span>{dict().collections.openAll}</span>
                    </button>
                    <button
                      class="pill-btn"
                      onClick={async () => {
                        const file = await api.exportCollection(col().id);
                        if (file) showNotice(dict().common.save);
                      }}
                    >
                      <FileDown size={12} />
                      <span>{dict().collections.exportMd}</span>
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      class="modal-input"
                      style={{ flex: 1 }}
                      value={newColNote()}
                      onInput={(e) => setNewColNote(e.currentTarget.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void handleAddNoteToCollection()}
                      placeholder={dict().collections.addNotePlaceholder}
                    />
                    <button class="pill-btn" onClick={() => void handleAddNoteToCollection()}>
                      {dict().collections.addNote}
                    </button>
                  </div>

                  <Show
                    when={collectionItems().length > 0}
                    fallback={
                      <div style={{ padding: '16px 0', 'text-align': 'center', color: 'var(--text-muted)', 'font-size': '12.5px' }}>
                        {dict().collections.emptyItems}
                      </div>
                    }
                  >
                    <div class="flyout-scroll-list">
                      <For each={collectionItems()}>
                        {(item) => (
                          <div class="collection-item-row">
                            <div
                              style={{ flex: 1, 'min-width': 0, cursor: item.url ? 'pointer' : 'default' }}
                              onClick={() => {
                                if (item.url) {
                                  void api.createTab(item.url);
                                  props.onClose();
                                }
                              }}
                            >
                              <div class="flyout-dl-name">{item.title}</div>
                              <Show when={item.textContent || item.note}>
                                <div class="collection-item-quote">{item.textContent || item.note}</div>
                              </Show>
                              <Show when={item.url}>
                                <div class="flyout-dl-meta">{extractHostname(item.url!)}</div>
                              </Show>
                            </div>
                            <button
                              class="icon-btn"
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

        {/* 10. Chrome / Edge Reading List */}
        <Show when={props.kind === 'reading-list'}>
          <div class="popover-card" style={{ width: '440px' }}>
            <div class="popover-head">
              <div class="popover-title" style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <BookMarked size={16} color="var(--accent)" />
                <span>{dict().readingList.title}</span>
              </div>
              <button class="icon-btn" onClick={props.onClose}>
                <X size={15} />
              </button>
            </div>

            <Show when={activeTab()?.url.startsWith('http')}>
              <button
                class="primary-btn"
                onClick={async () => {
                  const t = activeTab()!;
                  setReadingList(await api.addToReadingList({ url: t.url, title: t.title, favicon: t.favicon }));
                }}
              >
                <Plus size={14} />
                <span>{dict().readingList.addCurrent}</span>
              </button>
            </Show>

            <div class="site-perm-seg" style={{ width: '100%' }}>
              <button
                class="seg-btn"
                style={{ flex: 1 }}
                classList={{ active: readingTab() === 'unread' }}
                onClick={() => setReadingTab('unread')}
              >
                {dict().readingList.unread} ({readingList().filter((r) => !r.isRead).length})
              </button>
              <button
                class="seg-btn"
                style={{ flex: 1 }}
                classList={{ active: readingTab() === 'read' }}
                onClick={() => setReadingTab('read')}
              >
                {dict().readingList.read} ({readingList().filter((r) => r.isRead).length})
              </button>
            </div>

            <div class="flyout-scroll-list">
              <For each={readingList().filter((r) => (readingTab() === 'unread' ? !r.isRead : r.isRead))}>
                {(item) => (
                  <div class="flyout-dl-row">
                    <div
                      class="flyout-dl-info"
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        void api.createTab(item.url);
                        if (!item.isRead) void api.toggleReadingListRead(item.id, true);
                        props.onClose();
                      }}
                    >
                      <div class="flyout-dl-name">{item.title}</div>
                      <div class="flyout-dl-meta">{item.domain}</div>
                    </div>
                    <div class="flyout-dl-actions">
                      <button
                        class="icon-btn"
                        onClick={async () => setReadingList(await api.toggleReadingListRead(item.id, !item.isRead))}
                        title={item.isRead ? dict().readingList.markUnread : dict().readingList.markRead}
                      >
                        <Check size={13} color={item.isRead ? 'var(--status-ok)' : undefined} />
                      </button>
                      <button
                        class="icon-btn"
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
                when={
                  readingList().filter((r) => (readingTab() === 'unread' ? !r.isRead : r.isRead)).length === 0
                }
              >
                <div style={{ padding: '18px 0', 'text-align': 'center', color: 'var(--text-muted)', 'font-size': '12.5px' }}>
                  {readingTab() === 'unread' ? dict().readingList.emptyUnread : dict().readingList.emptyRead}
                </div>
              </Show>
            </div>
          </div>
        </Show>

        {/* 11. Chrome Multi-Profile Switcher & Guest Mode */}
        <Show when={props.kind === 'profiles'}>
          <div class="popover-card" style={{ width: '430px' }}>
            <div class="popover-head">
              <div class="popover-title" style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <User size={16} color="var(--accent)" />
                <span>{dict().profiles.title}</span>
              </div>
              <button class="icon-btn" onClick={props.onClose}>
                <X size={15} />
              </button>
            </div>

            <div class="flyout-scroll-list" style={{ 'max-height': '210px' }}>
              <For each={profiles()}>
                {(prof) => {
                  const isCurrent = () => !props.snapshot.isGuest && prof.id === props.snapshot.profileId;
                  return (
                    <div class="collection-card-row">
                      <span class="profile-avatar-dot" style={{ background: prof.avatarColor }}>
                        {prof.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div style={{ flex: 1, 'min-width': 0 }}>
                        <Show
                          when={editingProfileId() === prof.id}
                          fallback={
                            <>
                              <div class="flyout-dl-name">{prof.name}</div>
                              <div class="flyout-dl-meta">
                                {isCurrent() ? dict().profiles.currentBadge : prof.id}
                              </div>
                            </>
                          }
                        >
                          <div style={{ display: 'flex', gap: '4px' }}>
                            <input
                              class="modal-input"
                              style={{ flex: 1, height: '26px', 'font-size': '12px' }}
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
                              class="icon-btn"
                              onClick={async () => {
                                if (editingProfileName().trim()) {
                                  await api.updateProfile(prof.id, { name: editingProfileName().trim() });
                                  setProfiles(await api.listProfiles());
                                }
                                setEditingProfileId(null);
                              }}
                              title={dict().common.save}
                            >
                              <Check size={12} />
                            </button>
                          </div>
                        </Show>
                      </div>
                      <Show when={editingProfileId() !== prof.id}>
                        <button
                          class="icon-btn"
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
                          class="pill-btn"
                          onClick={() => {
                            void api.launchProfile(prof.id);
                            props.onClose();
                          }}
                        >
                          {dict().profiles.openProfile}
                        </button>
                      </Show>
                      <Show when={!prof.isDefault && !isCurrent()}>
                        <button
                          class="icon-btn"
                          onClick={async () => {
                            await api.deleteProfile(prof.id);
                            setProfiles(await api.listProfiles());
                          }}
                          title={dict().common.delete}
                        >
                          <Trash2 size={13} />
                        </button>
                      </Show>
                    </div>
                  );
                }}
              </For>
            </div>

            <button
              class="pill-btn"
              style={{ 'justify-content': 'center' }}
              onClick={() => {
                void api.launchGuest();
                props.onClose();
              }}
            >
              <EyeOff size={14} />
              <span>{dict().profiles.guestMode}</span>
            </button>

            <div class="divider" />
            <div style={{ 'font-size': '12px', 'font-weight': 500, color: 'var(--text-secondary)' }}>
              {dict().profiles.createTitle}
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                class="modal-input"
                style={{ flex: 1 }}
                value={newProfileName()}
                onInput={(e) => setNewProfileName(e.currentTarget.value)}
                placeholder={dict().profiles.namePlaceholder}
              />
              <button
                class="primary-btn"
                onClick={async () => {
                  const name = newProfileName().trim();
                  if (!name) return;
                  await api.createProfile({ name, avatarColor: newProfileColor(), launch: true });
                  setNewProfileName('');
                  setProfiles(await api.listProfiles());
                  props.onClose();
                }}
              >
                <Plus size={14} />
                <span>{dict().profiles.createButton}</span>
              </button>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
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
      </div>
    </Show>
  );
};
