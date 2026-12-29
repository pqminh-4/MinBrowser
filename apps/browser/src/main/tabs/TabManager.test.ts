import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MinDatabase } from '../storage/Database';

const hoisted = vi.hoisted(() => {
  let nextWcId = 100;

  class MiniEmitter {
    private listeners = new Map<string, Array<(...args: unknown[]) => void>>();
    on(event: string, fn: (...args: unknown[]) => void) {
      const list = this.listeners.get(event) ?? [];
      list.push(fn);
      this.listeners.set(event, list);
      return this;
    }
    once(event: string, fn: (...args: unknown[]) => void) {
      const wrapped = (...args: unknown[]) => {
        this.off(event, wrapped);
        fn(...args);
      };
      return this.on(event, wrapped);
    }
    off(event: string, fn: (...args: unknown[]) => void) {
      const list = this.listeners.get(event);
      if (list) this.listeners.set(event, list.filter((x) => x !== fn));
      return this;
    }
    emit(event: string, ...args: unknown[]) {
      for (const fn of [...(this.listeners.get(event) ?? [])]) {
        fn(...args);
      }
      return true;
    }
  }

  class FakeWebContents extends MiniEmitter {
    public readonly id = nextWcId++;
    public url = 'about:blank';
    public destroyed = false;
    public audioMuted = false;
    public zoomFactor = 1;
    public windowOpenHandler: unknown = null;
    public navigationHistory = {
      canGoBack: () => false,
      canGoForward: () => false,
      goBack: vi.fn(),
      goForward: vi.fn(),
    };

    getURL() {
      return this.url;
    }
    isDestroyed() {
      return this.destroyed;
    }
    loadURL = vi.fn(async (nextUrl: string) => {
      this.url = nextUrl;
      this.emit('did-navigate', {}, nextUrl);
    });
    setAudioMuted(m: boolean) {
      this.audioMuted = m;
    }
    setZoomFactor(z: number) {
      this.zoomFactor = z;
    }
    setUserAgent = vi.fn();
    setWindowOpenHandler = vi.fn((fn: unknown) => {
      this.windowOpenHandler = fn;
    });
    executeJavaScript = vi.fn(async () => undefined);
    insertCSS = vi.fn(async () => 'css-key');
    send = vi.fn();
    reload = vi.fn();
    stop = vi.fn();
    stopFindInPage = vi.fn();
    close = vi.fn(() => {
      this.destroyed = true;
    });
    getOSProcessId = () => 1234;
  }

  class FakeWebContentsView {
    public webContents = new FakeWebContents();
    public bounds = { x: 0, y: 0, width: 800, height: 600 };
    public borderRadius = 0;
    public backgroundColor = '#151A20';
    setBounds(b: { x: number; y: number; width: number; height: number }) {
      this.bounds = b;
    }
    setBorderRadius(r: number) {
      this.borderRadius = r;
    }
    setBackgroundColor(c: string) {
      this.backgroundColor = c;
    }
  }

  const fakeSessions = new Map<
    string,
    {
      partition: string;
      setPermissionRequestHandler: ReturnType<typeof vi.fn>;
      clearCache: ReturnType<typeof vi.fn>;
      clearStorageData: ReturnType<typeof vi.fn>;
      setWebRTCIPHandlingPolicy: ReturnType<typeof vi.fn>;
      setCertificateVerifyProc: ReturnType<typeof vi.fn>;
      setSpellCheckerLanguages: ReturnType<typeof vi.fn>;
    }
  >();

  return { FakeWebContents, FakeWebContentsView, fakeSessions };
});

type FakeWebContentsView = InstanceType<typeof hoisted.FakeWebContentsView>;

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => ''),
    getVersion: vi.fn(() => '0.1.0'),
    getAppMetrics: vi.fn(() => []),
  },
  BrowserWindow: vi.fn(),
  clipboard: { writeText: vi.fn(), readText: vi.fn(async () => '') },
  dialog: { showSaveDialog: vi.fn() },
  nativeTheme: { themeSource: 'dark', shouldUseDarkColors: true },
  screen: { getCursorScreenPoint: () => ({ x: 100, y: 100 }) },
  session: {
    defaultSession: {
      partition: 'default',
      setPermissionRequestHandler: vi.fn(),
      clearCache: vi.fn(async () => {}),
      clearStorageData: vi.fn(async () => {}),
      setWebRTCIPHandlingPolicy: vi.fn(),
      setCertificateVerifyProc: vi.fn(),
      setSpellCheckerLanguages: vi.fn(),
      protocol: { handle: vi.fn() },
    },
    fromPartition: vi.fn((p: string) => {
      let s = hoisted.fakeSessions.get(p);
      if (!s) {
        s = {
          partition: p,
          setPermissionRequestHandler: vi.fn(),
          clearCache: vi.fn(async () => {}),
          clearStorageData: vi.fn(async () => {}),
          setWebRTCIPHandlingPolicy: vi.fn(),
          setCertificateVerifyProc: vi.fn(),
          setSpellCheckerLanguages: vi.fn(),
        };
        hoisted.fakeSessions.set(p, s);
      }
      return s;
    }),
  },
  WebContentsView: hoisted.FakeWebContentsView,
}));

vi.mock('../protocol/MinProtocol', () => ({
  attachMinProtocolToSession: vi.fn(),
}));

import { TabManager } from './TabManager';

function createTestTabManager(dir: string) {
  const db = new MinDatabase(dir);
  const shield = {
    attachToSession: vi.fn(),
    isEnabledForDomain: vi.fn(() => true),
    registerWebContents: vi.fn(),
    unregisterWebContents: vi.fn(),
    resetTabStats: vi.fn(),
    removeTabStats: vi.fn(),
    getTabBlockedCount: vi.fn(() => 0),
    getScriptletForUrl: vi.fn(() => ''),
    tryHttpsUpgradeFallback: vi.fn(() => null),
    isForgetfulForDomain: vi.fn(() => false),
    getStats: vi.fn(() => ({
      totalBlocked: 0,
      sessionBlocked: 0,
      activeTabBlocked: 0,
      activeTabEnabled: true,
      activeTabDomain: '',
      recentBlocked: [],
      customRulesForSite: [],
      engineReady: false,
      engineBackend: 'fallback-js',
      engineLoadMs: 0,
      ruleCount: 0,
      listsUpdatedAt: null,
      activeLists: [],
    })),
  };
  const downloads = { attachToSession: vi.fn(), list: vi.fn(() => []), getActiveCount: vi.fn(() => 0) };
  const permissions = {
    attachToSession: vi.fn(),
    getPending: vi.fn(() => null),
    getPendingForWebContents: vi.fn(() => null),
    clearForWebContents: vi.fn(() => false),
    clearForNavigation: vi.fn(() => false),
    getDomainPermissionsSummary: vi.fn(() => []),
  };
  const extensions = { attachToSession: vi.fn(async () => {}), list: vi.fn(() => []) };
  const widevine = { isReady: vi.fn(() => false), getStatus: vi.fn(() => ({ ready: false, version: null, source: 'unavailable', supportedServices: [] })) };
  const vault = { clearPendingSaveForTab: vi.fn(), listSummaries: vi.fn(() => []), getPendingSavePrompt: vi.fn(() => null), getStatus: vi.fn(() => ({ locked: false, dpapiAvailable: true })) };
  const contextMenu = { show: vi.fn() };

  const tm = new TabManager({
    windowId: 'win-test-1',
    db,
    shield: shield as never,
    downloads: downloads as never,
    permissions: permissions as never,
    extensions: extensions as never,
    widevine: widevine as never,
    vault: vault as never,
    contextMenu: contextMenu as never,
    onOpenIncognitoUrl: vi.fn(),
    onCaptureScreenshot: vi.fn(),
    isIncognito: false,
    restoreSession: false,
    preloadDir: dir,
    rendererOutDir: dir,
    onChanged: vi.fn(),
    onLayoutNeeded: vi.fn(),
  });

  return { db, tm };
}

describe('TabManager core invariants', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
    hoisted.fakeSessions.clear();
    vi.clearAllMocks();
  });

  it('increments history visit_count only once per navigation even after title/favicon updates', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-tm-hist-'));
    dirs.push(dir);
    const { db, tm } = createTestTabManager(dir);

    tm.createTab('https://example.org/docs', { activate: true });
    const view = tm.getActiveView() as unknown as FakeWebContentsView;

    // Simulate title & favicon updates arriving after navigation
    view.webContents.emit('page-title-updated', {}, 'Example Docs');
    view.webContents.emit('page-favicon-updated', {}, ['https://example.org/favicon.ico']);

    const rows = db.queryHistory('example.org');
    expect(rows.length).toBe(1);
    expect(rows[0].visitCount).toBe(1);
    expect(rows[0].title).toBe('Example Docs');
    expect(rows[0].favicon).toBe('https://example.org/favicon.ico');

    tm.dispose();
    db.close();
  });

  it('selects neighboring tab within the same workspace when closing a tab', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-tm-close-'));
    dirs.push(dir);
    const { db, tm } = createTestTabManager(dir);

    const snap0 = tm.getSnapshot(false, false);
    const ws1 = snap0.workspaces[0].id;
    const ws2 = snap0.workspaces[1].id;

    // Create 2 tabs in ws1
    const t1 = tm.createTab('https://one.example', { activate: true, workspaceId: ws1 });
    const t2 = tm.createTab('https://two.example', { activate: true, workspaceId: ws1 });
    // Create a tab in ws2
    tm.createTab('https://other-ws.example', { activate: false, workspaceId: ws2 });

    // Close t2 while active -> must stay in ws1 and select t1 (NOT ws2 tab!)
    tm.closeTab(t2.id);
    const snapAfter = tm.getSnapshot(false, false);
    const activeTab = snapAfter.tabs.find((t) => t.id === snapAfter.activeTabId);
    expect(activeTab?.id).toBe(t1.id);
    expect(activeTab?.workspaceId).toBe(ws1);

    tm.dispose();
    db.close();
  });

  it('removes orphaned tabGroups when deleting a workspace', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-tm-ws-'));
    dirs.push(dir);
    const { db, tm } = createTestTabManager(dir);

    const ws = tm.createWorkspace({ name: 'Temporary', icon: 'sparkles', accentColor: '#7DA6B8' });
    tm.switchWorkspace(ws.id);
    const tab = tm.createTab('https://temp.example', { activate: true, workspaceId: ws.id });
    const group = tm.createTabGroup('Temp Group', '#7DA6B8', tab.id);
    expect(tm.getSnapshot(false, false).tabGroups.some((g) => g.id === group.id)).toBe(true);
    expect(db.getTabGroups().some((g) => g.id === group.id)).toBe(true);

    tm.deleteWorkspace(ws.id);
    expect(tm.getSnapshot(false, false).tabGroups.some((g) => g.id === group.id)).toBe(false);
    expect(db.getTabGroups().some((g) => g.id === group.id)).toBe(false);

    tm.dispose();
    db.close();
  });

  it('respects ecoProtectPinned and hasFormDirty during manual sleep, and supports reorderTab + webPanels', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-tm-eco-'));
    dirs.push(dir);
    const { db, tm } = createTestTabManager(dir);

    const wsId = tm.getSnapshot(false, false).activeWorkspaceId;
    const pinnedTab = tm.createTab('https://pinned.example', { activate: false, workspaceId: wsId });
    tm.togglePin(pinnedTab.id);

    const dirtyTab = tm.createTab('https://dirty-form.example', { activate: true, workspaceId: wsId });
    const dirtyWcId = (tm.getActiveView() as unknown as FakeWebContentsView).webContents.id;
    tm.updateTabFormDirty(dirtyWcId, true);

    const idleTab = tm.createTab('https://idle.example', { activate: false, workspaceId: wsId });
    const activeTab = tm.createTab('https://active.example', { activate: true, workspaceId: wsId });

    const slept = tm.sleepTabsInWorkspace(wsId);
    expect(slept).toBe(1);
    const snap = tm.getSnapshot(false, false);
    expect(snap.tabs.find((t) => t.id === pinnedTab.id)?.isHibernated).toBe(false);
    expect(snap.tabs.find((t) => t.id === dirtyTab.id)?.isHibernated).toBe(false);
    expect(snap.tabs.find((t) => t.id === activeTab.id)?.isHibernated).toBe(false);
    expect(snap.tabs.find((t) => t.id === idleTab.id)?.isHibernated).toBe(true);

    // Reorder idleTab before dirtyTab
    tm.reorderTab(idleTab.id, dirtyTab.id);
    const ids = tm.getSnapshot(false, false).tabs.filter((t) => t.workspaceId === wsId).map((t) => t.id);
    expect(ids.indexOf(idleTab.id)).toBeLessThan(ids.indexOf(dirtyTab.id));

    // Web panels CRUD persists to SQLite
    const added = tm.addWebPanel({ title: 'Docs', url: 'https://developer.mozilla.org', icon: 'file-text' });
    expect(db.getWebPanels().some((p) => p.id === added.id)).toBe(true);
    tm.removeWebPanel(added.id);
    expect(db.getWebPanels().some((p) => p.id === added.id)).toBe(false);

    // Smart Omnibox calculator suggestion
    const suggestions = tm.getOmniboxSuggestions('245 * 18');
    expect(suggestions[0]?.kind).toBe('calc');
    expect(suggestions[0]?.copyValue).toBe('4,410');

    // view-source: URL stays intact through omnibox navigation
    tm.navigateActive('view-source:https://example.com');
    const snapAfterNav = tm.getSnapshot(false, false);
    expect(snapAfterNav.tabs.find((t) => t.id === snapAfterNav.activeTabId)?.url).toBe(
      'view-source:https://example.com',
    );

    tm.dispose();
    db.close();
  });
});
