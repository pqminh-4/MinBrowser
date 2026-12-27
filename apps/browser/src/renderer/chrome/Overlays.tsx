import { createEffect, createMemo, createSignal, For, onCleanup, Show, type Component } from 'solid-js';
import {
  AppWindow,
  Bookmark,
  BookOpen,
  Camera,
  Clock,
  Columns2,
  Cpu,
  Crosshair,
  Download,
  EyeOff,
  FileDown,
  FileText,
  Globe,
  History,
  KeyRound,
  LayoutPanelLeft,
  Moon,
  PictureInPicture2,
  Plus,
  Printer,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  ShieldOff,
  SunMoon,
  Terminal,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-solid';
import {
  getDict,
  type BrowserSnapshot,
  type OmniboxSuggestion,
} from '@minbrowser/shared';

export type OverlayKind = 'command' | 'omnibox' | 'shield' | 'eco' | null;

interface OverlaysProps {
  kind: OverlayKind;
  snapshot: BrowserSnapshot;
  initialQuery?: string;
  onClose: () => void;
}

interface ActionItem {
  id: string;
  label: string;
  sub: string;
  icon:
    | 'plus'
    | 'window'
    | 'incognito'
    | 'reopen'
    | 'layout'
    | 'split'
    | 'moon'
    | 'theme'
    | 'find'
    | 'reader'
    | 'dark'
    | 'pip'
    | 'shot'
    | 'picker'
    | 'print'
    | 'pdf'
    | 'zoom-in'
    | 'zoom-out'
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

  let inputRef: HTMLInputElement | undefined;

  createEffect(() => {
    if (props.kind === 'command' || props.kind === 'omnibox') {
      const seed = props.initialQuery ?? '';
      setQuery(seed);
      setSelectedIndex(0);
      queueMicrotask(() => {
        inputRef?.focus();
        inputRef?.select();
      });
    }
    if (props.kind === 'shield') {
      setFilterNotice('');
    }
  });

  // Fixed SolidJS cleanup (onCleanup instead of returning function) + 100ms debounce
  createEffect(() => {
    const q = query();
    const kind = props.kind;
    if (kind !== 'command' && kind !== 'omnibox') return;
    let active = true;
    const timer = setTimeout(() => {
      void api
        .getOmniboxSuggestions(q)
        .then((res) => {
          if (active) {
            setSuggestions(res);
            setSelectedIndex(0);
          }
        })
        .catch(() => {});
    }, q ? 90 : 0);

    onCleanup(() => {
      active = false;
      clearTimeout(timer);
    });
  });

  const quickActions = createMemo<ActionItem[]>(() => {
    const d = dict().commandPalette;
    const s = props.snapshot.settings;
    const all: ActionItem[] = [
      {
        id: 'act-newtab',
        label: d.actionNewTab,
        sub: 'Ctrl+T',
        icon: 'plus',
        run: () => void api.createTab('min://newtab'),
      },
      {
        id: 'act-newwin',
        label: d.actionNewWindow,
        sub: 'Ctrl+N',
        icon: 'window',
        run: () => void api.openNewWindow(),
      },
      {
        id: 'act-incognito',
        label: d.actionNewIncognito,
        sub: 'Ctrl+Shift+N',
        icon: 'incognito',
        run: () => void api.openIncognitoWindow(),
      },
      {
        id: 'act-reopen',
        label: d.actionReopenClosed,
        sub: 'Ctrl+Shift+T',
        icon: 'reopen',
        run: () => void api.reopenClosedTab(),
      },
      {
        id: 'act-find',
        label: d.actionFind,
        sub: 'Ctrl+F',
        icon: 'find',
        run: () => void api.openFind(),
      },
      {
        id: 'act-reader',
        label: d.actionReaderMode,
        sub: 'Alt+R',
        icon: 'reader',
        run: () => void api.toggleReaderMode(),
      },
      {
        id: 'act-smartdark',
        label: d.actionSmartDark,
        sub: 'Alt+D',
        icon: 'dark',
        run: () => void api.toggleSmartDarkMode(),
      },
      {
        id: 'act-pip',
        label: d.actionPip,
        sub: 'Alt+P',
        icon: 'pip',
        run: () => void api.togglePictureInPicture(),
      },
      {
        id: 'act-shot-vis',
        label: d.actionScreenshotVisible,
        sub: 'Ctrl+Shift+X',
        icon: 'shot',
        run: () => void api.captureScreenshot('visible'),
      },
      {
        id: 'act-shot-full',
        label: d.actionScreenshotFull,
        sub: 'CDP Full-Page',
        icon: 'shot',
        run: () => void api.captureScreenshot('fullpage'),
      },
      {
        id: 'act-picker',
        label: d.actionElementPicker,
        sub: 'Shield Picker',
        icon: 'picker',
        run: () => void api.startElementPicker(),
      },
      {
        id: 'act-layout',
        label: d.actionToggleLayout,
        sub: s.layoutMode === 'vertical' ? 'Vertical → Horizontal' : 'Horizontal → Vertical',
        icon: 'layout',
        run: () =>
          void api.updateSettings({
            layoutMode: s.layoutMode === 'vertical' ? 'horizontal' : 'vertical',
          }),
      },
      {
        id: 'act-split',
        label: d.actionToggleSplit,
        sub: 'Ctrl+Shift+S',
        icon: 'split',
        run: () => void api.toggleSplitView(),
      },
      {
        id: 'act-sleep',
        label: d.actionSleepAll,
        sub: `${props.snapshot.eco.activeRendererCount} active`,
        icon: 'moon',
        run: () => void api.hibernateAllInactive(),
      },
      {
        id: 'act-theme',
        label: d.actionToggleTheme,
        sub: s.colorMode === 'dark' ? 'Dark → Light' : 'Light → Dark',
        icon: 'theme',
        run: () =>
          void api.updateSettings({
            colorMode: s.colorMode === 'dark' ? 'light' : 'dark',
          }),
      },
      {
        id: 'act-zoom-in',
        label: d.actionZoomIn,
        sub: 'Ctrl++',
        icon: 'zoom-in',
        run: () => void api.zoomIn(),
      },
      {
        id: 'act-zoom-out',
        label: d.actionZoomOut,
        sub: 'Ctrl+-',
        icon: 'zoom-out',
        run: () => void api.zoomOut(),
      },
      {
        id: 'act-print',
        label: d.actionPrint,
        sub: 'Ctrl+P',
        icon: 'print',
        run: () => void api.printPage(),
      },
      {
        id: 'act-pdf',
        label: d.actionExportPdf,
        sub: 'PDF',
        icon: 'pdf',
        run: () => void api.exportPdf(),
      },
      {
        id: 'act-bookmarks',
        label: d.actionBookmarks,
        sub: 'min://bookmarks · Ctrl+Shift+O',
        icon: 'bookmarks',
        run: () => void api.createTab('min://bookmarks'),
      },
      {
        id: 'act-passwords',
        label: d.actionPasswords,
        sub: 'min://passwords · AES-256-GCM',
        icon: 'passwords',
        run: () => void api.createTab('min://passwords'),
      },
      {
        id: 'act-notes',
        label: d.actionNotes,
        sub: 'min://notes · Markdown',
        icon: 'notes',
        run: () => void api.createTab('min://notes'),
      },
      {
        id: 'act-downloads',
        label: d.actionDownloads,
        sub: 'min://downloads · Ctrl+J',
        icon: 'downloads',
        run: () => void api.createTab('min://downloads'),
      },
      {
        id: 'act-extensions',
        label: d.actionExtensions,
        sub: 'min://extensions',
        icon: 'extensions',
        run: () => void api.createTab('min://extensions'),
      },
      {
        id: 'act-settings',
        label: d.actionSettings,
        sub: 'min://settings · Ctrl+,',
        icon: 'settings',
        run: () => void api.createTab('min://settings'),
      },
      {
        id: 'act-history',
        label: d.actionHistory,
        sub: 'min://history · Ctrl+H',
        icon: 'history',
        run: () => void api.createTab('min://history'),
      },
      {
        id: 'act-devtools',
        label: d.actionDevTools,
        sub: 'F12',
        icon: 'devtools',
        run: () => void api.openDevTools(),
      },
    ];

    const q = query().trim().toLowerCase();
    if (!q) return props.kind === 'command' ? all : all.slice(0, 4);
    return all.filter((a) => a.label.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q));
  });

  type UnifiedItem =
    | { type: 'suggestion'; item: OmniboxSuggestion; section?: string }
    | { type: 'action'; item: ActionItem; section?: string };

  const unifiedList = createMemo<UnifiedItem[]>(() => {
    const cp = dict().commandPalette;
    const sugs = suggestions();
    const tabSugs = sugs.filter((s) => s.kind === 'tab');
    const otherSugs = sugs.filter((s) => s.kind !== 'tab');
    const out: UnifiedItem[] = [];

    otherSugs.forEach((item, idx) => {
      const showHeader = idx === 0 && (item.kind === 'history' || item.kind === 'bookmark');
      out.push({ type: 'suggestion', item, section: showHeader ? cp.sectionHistory : undefined });
    });
    tabSugs.forEach((item, idx) => {
      out.push({ type: 'suggestion', item, section: idx === 0 ? cp.sectionTabs : undefined });
    });
    quickActions().forEach((item, idx) => {
      out.push({ type: 'action', item, section: idx === 0 ? cp.sectionActions : undefined });
    });

    return out;
  });

  const executeEntry = (entry: UnifiedItem | undefined) => {
    if (!entry) {
      const q = query().trim();
      if (q) {
        void api.navigate(q);
        props.onClose();
      }
      return;
    }

    if (entry.type === 'action') {
      props.onClose();
      entry.item.run();
      return;
    }

    if (entry.item.kind === 'tab' && entry.item.tabId) {
      void api.activateTab(entry.item.tabId);
    } else {
      void api.navigate(entry.item.url);
    }
    props.onClose();
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      props.onClose();
      return;
    }
    const list = unifiedList();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (list.length ? (i + 1) % list.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => (list.length ? (i - 1 + list.length) % list.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeEntry(list[selectedIndex()]);
    }
  };

  const renderActionIcon = (icon: ActionItem['icon']) => {
    switch (icon) {
      case 'plus': return <Plus size={15} />;
      case 'window': return <AppWindow size={15} />;
      case 'incognito': return <EyeOff size={15} />;
      case 'reopen': return <RotateCcw size={15} />;
      case 'find': return <Search size={15} />;
      case 'reader': return <BookOpen size={15} />;
      case 'dark': return <SunMoon size={15} />;
      case 'pip': return <PictureInPicture2 size={15} />;
      case 'shot': return <Camera size={15} />;
      case 'picker': return <Crosshair size={15} />;
      case 'layout': return <LayoutPanelLeft size={15} />;
      case 'split': return <Columns2 size={15} />;
      case 'moon': return <Moon size={15} />;
      case 'theme': return <SunMoon size={15} />;
      case 'print': return <Printer size={15} />;
      case 'pdf': return <FileDown size={15} />;
      case 'zoom-in': return <ZoomIn size={15} />;
      case 'zoom-out': return <ZoomOut size={15} />;
      case 'bookmarks': return <Bookmark size={15} />;
      case 'passwords': return <KeyRound size={15} />;
      case 'notes': return <FileText size={15} />;
      case 'downloads': return <Download size={15} />;
      case 'extensions': return <Puzzle size={15} />;
      case 'settings': return <Settings size={15} />;
      case 'history': return <History size={15} />;
      case 'devtools': return <Terminal size={15} />;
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

  return (
    <Show when={props.kind !== null}>
      <div
        class="overlay-backdrop"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        <Show when={props.kind === 'command' || props.kind === 'omnibox'}>
          <div class="command-modal" onKeyDown={handleKeyDown}>
            <div class="command-input-wrap">
              <Search size={16} color="var(--text-muted)" />
              <input
                ref={inputRef}
                class="command-input"
                type="text"
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
                placeholder={
                  props.kind === 'omnibox'
                    ? dict().searchPlaceholder
                    : dict().commandPalette.placeholder
                }
              />
              <span class="kbd-chip">ESC</span>
            </div>

            <div class="command-results">
              <For each={unifiedList()}>
                {(entry, index) => (
                  <>
                    <Show when={entry.section}>
                      <div class="command-group-label">{entry.section}</div>
                    </Show>
                    <button
                      class="command-item"
                      classList={{ selected: selectedIndex() === index() }}
                      onMouseEnter={() => setSelectedIndex(index())}
                      onClick={() => executeEntry(entry)}
                    >
                      <Show
                        when={entry.type === 'suggestion'}
                        fallback={renderActionIcon((entry as { type: 'action'; item: ActionItem }).item.icon)}
                      >
                        {(() => {
                          const s = (entry as { type: 'suggestion'; item: OmniboxSuggestion }).item;
                          if (s.kind === 'history') return <Clock size={15} />;
                          if (s.kind === 'bookmark') return <Bookmark size={15} color="var(--accent)" />;
                          if (s.kind === 'search' || s.kind === 'bang') return <Search size={15} />;
                          return <Globe size={15} />;
                        })()}
                      </Show>

                      <div class="command-item-main">
                        <div class="command-item-title">
                          {entry.type === 'suggestion' ? entry.item.title : entry.item.label}
                        </div>
                        <div class="command-item-sub">
                          {entry.type === 'suggestion' ? entry.item.subtitle : entry.item.sub}
                        </div>
                      </div>

                      <Show when={entry.type === 'suggestion' && entry.item.badge}>
                        <span class="kbd-chip">
                          {(entry as { type: 'suggestion'; item: OmniboxSuggestion }).item.badge}
                        </span>
                      </Show>
                    </button>
                  </>
                )}
              </For>
            </div>
          </div>
        </Show>

        <Show when={props.kind === 'shield'}>
          <div class="popover-card">
            <div class="popover-head">
              <div>
                <div class="popover-title" style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                  <Show when={props.snapshot.shield.activeTabEnabled} fallback={<ShieldOff size={17} />}>
                    <Shield size={17} color="var(--accent)" />
                  </Show>
                  <span>{dict().shield.title}</span>
                </div>
                <div class="popover-sub">
                  {props.snapshot.shield.activeTabDomain || 'min://newtab'} —{' '}
                  {props.snapshot.shield.activeTabEnabled ? dict().shield.active : dict().shield.paused}
                </div>
              </div>
              <button
                class="toggle-switch"
                classList={{ on: props.snapshot.shield.activeTabEnabled }}
                onClick={() => {
                  const dom = props.snapshot.shield.activeTabDomain;
                  if (dom && !dom.startsWith('min://')) {
                    void api.toggleSiteShield(dom);
                  }
                }}
                aria-label="Toggle Shield"
              >
                <span class="toggle-thumb" />
              </button>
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

            <button
              class="primary-btn"
              onClick={() => {
                void api.hibernateAllInactive();
                props.onClose();
              }}
            >
              <Moon size={14} />
              <span>{dict().eco.sleepNow}</span>
            </button>
          </div>
        </Show>
      </div>
    </Show>
  );
};
