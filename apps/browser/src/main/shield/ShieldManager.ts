import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Session } from 'electron';
import {
  extractHostname,
  type BlockedItemRecord,
  type BrowserSettings,
  type ShieldStats,
} from '@minbrowser/shared';
import type { MinDatabase } from '../storage/Database';
import { buildAntiFingerprintScript } from './AntiFingerprint';
import {
  BUILTIN_BASELINE_RULES,
  COOKIE_BANNER_CSS,
  FILTER_LIST_SOURCES,
  YOUTUBE_SHIELD_SCRIPT,
} from './FilterLists';
import { compileFilterRulesOffThread } from './ShieldCompilerWorker';
import { debounceAndStripAmpUrl } from './UrlDebouncer';

interface NativeNetworkOutcome {
  matched: boolean;
  important: boolean;
  redirect?: string | null;
  rewrittenUrl?: string | null;
}

interface NativeCosmeticOutcome {
  hideSelectors: string[];
  injectedScript: string;
  exceptions: string[];
  generichide: boolean;
}

interface NativeEngineInstance {
  serialize(): Buffer;
  checkNetwork(url: string, sourceUrl: string, requestType: string, method?: string): NativeNetworkOutcome;
  getCosmeticResources(url: string): NativeCosmeticOutcome;
  getHiddenSelectors(classes: string[], ids: string[], exceptions: string[]): string[];
}

interface NativeAdblockModule {
  MinAdblockEngine: {
    fromRules(rules: string[]): NativeEngineInstance;
    fromSerialized(data: Buffer): NativeEngineInstance;
  };
  stripTrackingUrl(url: string): string | null | undefined;
}

const RESOURCE_TYPE_MAP: Record<string, string> = {
  mainFrame: 'document',
  subFrame: 'subdocument',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  font: 'font',
  object: 'object',
  xhr: 'xmlhttprequest',
  ping: 'ping',
  cspReport: 'other',
  media: 'media',
  webSocket: 'websocket',
  other: 'other',
};

const JS_FALLBACK_TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'ttclid',
  'twclid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'igsh',
]);

function jsStripTrackingUrl(rawUrl: string): string | null {
  if (!rawUrl.includes('?')) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    let changed = false;
    for (const key of [...parsed.searchParams.keys()]) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || JS_FALLBACK_TRACKING_PARAMS.has(lower)) {
        parsed.searchParams.delete(key);
        changed = true;
      }
    }
    return changed ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a hostname is a local / private-network address that should not
 * be auto-upgraded by HTTPS-Only mode.
 */
export function isLocalOrLanHost(host: string): boolean {
  const lower = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.lan') ||
    lower.startsWith('192.168.') ||
    lower.startsWith('10.') ||
    lower.startsWith('169.254.')
  ) {
    return true;
  }
  const m172 = /^172\.(\d{1,3})\./.exec(lower);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

/**
 * Isolates each custom cosmetic selector into its own CSS rule block and drops
 * selectors containing CSS block-escape characters (`{`, `}`, `;`, `@`, `\n`) so one
 * invalid rule cannot break all other custom rules on the site.
 */
export function buildIsolatedCustomCss(selectors: string[]): string {
  const rules: string[] = [];
  for (const raw of selectors) {
    const clean = raw.trim();
    if (!clean || clean.length > 300) continue;
    if (/[{};\r\n]/.test(clean) || clean.startsWith('@')) continue;
    rules.push(`${clean} { display: none !important; }`);
  }
  return rules.join('\n');
}

export class ShieldManager {
  private readonly cacheDir: string;
  private readonly rawListsCacheDir: string;
  private readonly snapshotPath: string;
  private readonly metaPath: string;
  private readonly db: MinDatabase;
  private readonly getSettings: () => BrowserSettings;
  private readonly onStatsChanged: () => void;

  private nativeMod: NativeAdblockModule | null = null;
  private nativeModulePath: string | null = null;
  private engine: NativeEngineInstance | null = null;
  private fallbackBlockedHosts: string[] = [];

  private attachedSessions = new WeakSet<Session>();
  private webContentsToTabDomain = new Map<number, { tabId: string; domain: string }>();
  private perTabBlocked = new Map<string, number>();
  private perTabRecent = new Map<string, BlockedItemRecord[]>();

  // In-memory hot caches eliminating synchronous SQLite queries on every webRequest
  private siteOverrideCache = new Map<string, boolean>();
  private siteBlockScriptsCache = new Set<string>();

  // Tracks domains recently auto-upgraded to HTTPS & domains that fell back to HTTP
  private recentHttpsUpgrades = new Map<string, number>();
  private httpFallbackHosts = new Set<string>();

  private totalBlocked = 0;
  private sessionBlocked = 0;
  private engineLoadMs = 0;
  private ruleCount = BUILTIN_BASELINE_RULES.length;
  private listsUpdatedAt: number | null = null;
  private activeLists: string[] = ['Baseline (EasyList + ABPVN)'];
  private isUpdating = false;
  private saveCounterTimer: NodeJS.Timeout | null = null;
  private refreshTimer: NodeJS.Timeout | null = null;
  private readonly sessionSalt = randomBytes(16).toString('hex');

  constructor(
    dataDir: string,
    db: MinDatabase,
    getSettings: () => BrowserSettings,
    onStatsChanged: () => void,
  ) {
    this.cacheDir = join(dataDir, 'shield');
    this.rawListsCacheDir = join(this.cacheDir, 'lists-cache');
    this.snapshotPath = join(this.cacheDir, 'engine.dat');
    this.metaPath = join(this.cacheDir, 'lists-meta.json');
    this.db = db;
    this.getSettings = getSettings;
    this.onStatsChanged = onStatsChanged;
    this.totalBlocked = db.getTotalBlockedCount();

    mkdirSync(this.cacheDir, { recursive: true });
    mkdirSync(this.rawListsCacheDir, { recursive: true });
    this.syncPolicyCachesFromDb();
    this.initEngine();
  }

  public syncPolicyCachesFromDb(): void {
    this.siteOverrideCache.clear();
    for (const row of this.db.listAllShieldOverrides()) {
      this.siteOverrideCache.set(row.domain.toLowerCase(), row.enabled);
    }
    this.siteBlockScriptsCache.clear();
    for (const domain of this.db.listAllScriptBlockedSites()) {
      this.siteBlockScriptsCache.add(domain.toLowerCase());
    }
  }

  public isScriptsBlockedForDomain(domain: string): boolean {
    if (!domain || domain.startsWith('min://')) return false;
    return this.siteBlockScriptsCache.has(domain.toLowerCase());
  }

  public setSiteBlockScripts(domain: string, blocked: boolean): void {
    const clean = domain.toLowerCase();
    this.db.setSiteBlockScripts(clean, blocked);
    if (blocked) this.siteBlockScriptsCache.add(clean);
    else this.siteBlockScriptsCache.delete(clean);
    this.onStatsChanged();
  }

  public removeSiteOverride(domain: string): void {
    const clean = domain.toLowerCase();
    this.db.removeShieldSiteOverride(clean);
    this.siteOverrideCache.delete(clean);
    this.onStatsChanged();
  }

  private initEngine(): void {
    const start = performance.now();
    this.loadFallbackHosts();

    try {
      const packagedPath =
        process.resourcesPath ? join(process.resourcesPath, 'adblock-native', 'index.js') : '';
      if (packagedPath && existsSync(packagedPath)) {
        this.nativeModulePath = packagedPath;
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        this.nativeMod = require(packagedPath) as NativeAdblockModule;
      } else {
        this.nativeModulePath = require.resolve('@minbrowser/adblock-native');
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        this.nativeMod = require('@minbrowser/adblock-native') as NativeAdblockModule;
      }
    } catch (err) {
      console.warn('[Shield] Native Rust addon unavailable, using JS fallback:', err);
      this.nativeMod = null;
      this.nativeModulePath = null;
      this.engineLoadMs = Math.round(performance.now() - start);
      return;
    }

    // Fast path: deserialize FlatBuffers cache (<30ms cold start)
    if (existsSync(this.snapshotPath)) {
      try {
        const buf = readFileSync(this.snapshotPath);
        this.engine = this.nativeMod.MinAdblockEngine.fromSerialized(buf);
        if (existsSync(this.metaPath)) {
          const meta = JSON.parse(readFileSync(this.metaPath, 'utf-8')) as {
            ruleCount?: number;
            updatedAt?: number;
            activeLists?: string[];
          };
          this.ruleCount = meta.ruleCount ?? BUILTIN_BASELINE_RULES.length;
          this.listsUpdatedAt = meta.updatedAt ?? null;
          this.activeLists = meta.activeLists ?? this.activeLists;
        }
        this.engineLoadMs = Math.round(performance.now() - start);
        this.scheduleBackgroundRefreshIfStale();
        return;
      } catch (err) {
        console.warn('[Shield] Corrupt engine.dat snapshot, rebuilding baseline:', err);
      }
    }

    // Cold baseline boot (<15ms) + async community lists download
    this.engine = this.nativeMod.MinAdblockEngine.fromRules(BUILTIN_BASELINE_RULES);
    this.engineLoadMs = Math.round(performance.now() - start);
    this.scheduleBackgroundRefreshIfStale();
  }

  private loadFallbackHosts(): void {
    this.fallbackBlockedHosts = BUILTIN_BASELINE_RULES.filter((r) => r.startsWith('||') && r.endsWith('^'))
      .map((r) => r.slice(2, -1).toLowerCase())
      .filter((h) => !h.includes('/') && !h.includes('*'));
  }

  private scheduleBackgroundRefreshIfStale(): void {
    const oneDayMs = 24 * 60 * 60 * 1000;
    const isStale = !this.listsUpdatedAt || Date.now() - this.listsUpdatedAt > oneDayMs;
    if (isStale) {
      if (this.refreshTimer) clearTimeout(this.refreshTimer);
      this.refreshTimer = setTimeout(() => {
        this.refreshTimer = null;
        void this.updateFilterLists();
      }, 4000);
    }
  }

  private sanitizeCacheId(id: string): string {
    return id.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'list';
  }

  private async compileAndSwapRules(collectedRules: string[], activeNames: string[], updatedAt: number): Promise<boolean> {
    if (!this.nativeMod) return false;
    const t0 = performance.now();
    let serialized: Buffer;
    if (this.nativeModulePath) {
      try {
        serialized = await compileFilterRulesOffThread(this.nativeModulePath, collectedRules);
      } catch (workerErr) {
        console.warn('[Shield] Worker compile fallback to main thread:', workerErr);
        const fallbackEngine = this.nativeMod.MinAdblockEngine.fromRules(collectedRules);
        serialized = fallbackEngine.serialize();
      }
    } else {
      const fallbackEngine = this.nativeMod.MinAdblockEngine.fromRules(collectedRules);
      serialized = fallbackEngine.serialize();
    }

    const compiled = this.nativeMod.MinAdblockEngine.fromSerialized(serialized);
    const tmpSnap = `${this.snapshotPath}.tmp`;
    writeFileSync(tmpSnap, serialized);
    renameSync(tmpSnap, this.snapshotPath);

    this.engine = compiled;
    this.ruleCount = collectedRules.length;
    this.listsUpdatedAt = updatedAt;
    this.activeLists = activeNames;
    this.engineLoadMs = Math.round(performance.now() - t0);

    const tmpMeta = `${this.metaPath}.tmp`;
    writeFileSync(
      tmpMeta,
      JSON.stringify(
        {
          ruleCount: this.ruleCount,
          updatedAt: this.listsUpdatedAt,
          activeLists: this.activeLists,
        },
        null,
        2,
      ),
      'utf-8',
    );
    renameSync(tmpMeta, this.metaPath);
    this.onStatsChanged();
    return true;
  }

  /**
   * Recompiles the adblock engine strictly from local cached lists + user's custom rules,
   * working instantaneously even when completely offline without re-fetching 7 remote lists.
   */
  public async recompileFromCacheAndCustomRules(): Promise<{ updated: boolean; ruleCount: number }> {
    if (this.isUpdating || !this.nativeMod) {
      return { updated: false, ruleCount: this.ruleCount };
    }
    this.isUpdating = true;
    try {
      const settings = this.getSettings();
      const targetLists = FILTER_LIST_SOURCES.filter((src) => {
        if (src.category === 'annoyances' && !settings.shieldBlockCookies) return false;
        if (src.category === 'youtube' && !settings.shieldYoutubeScriptlets) return false;
        return true;
      });
      const customLists = this.db.listCustomFilterLists().filter((l) => l.enabled && /^https?:\/\//i.test(l.url));
      const allSources = [
        ...targetLists.map((src) => ({ id: src.id, name: src.name })),
        ...customLists.map((c) => ({ id: c.id, name: c.name })),
      ];

      const collectedRules: string[] = [...BUILTIN_BASELINE_RULES];
      const activeNames: string[] = ['Baseline'];

      for (const r of this.db.listCustomNetworkRules()) {
        if (r.enabled && r.rule.trim()) collectedRules.push(r.rule.trim());
      }

      const expectedIds = new Set(allSources.map((s) => this.sanitizeCacheId(s.id)));
      for (const src of allSources) {
        const cachePath = join(this.rawListsCacheDir, `${this.sanitizeCacheId(src.id)}.txt`);
        if (existsSync(cachePath)) {
          try {
            const raw = readFileSync(cachePath, 'utf-8');
            const lines = raw
              .split(/\r?\n/)
              .filter((line) => line.length > 0 && !line.startsWith('!') && !line.startsWith('['));
            collectedRules.push(...lines);
            activeNames.push(src.name);
          } catch {
            // Ignore unreadable cache file
          }
        }
      }

      // If no cached lists exist yet but cache directory has files from earlier fetches, include matching ones only
      if (activeNames.length === 1 && existsSync(this.rawListsCacheDir)) {
        for (const f of readdirSync(this.rawListsCacheDir)) {
          const base = f.replace(/\.txt$/, '');
          if (expectedIds.has(base)) {
            const lines = readFileSync(join(this.rawListsCacheDir, f), 'utf-8')
              .split(/\r?\n/)
              .filter((line) => line.length > 0 && !line.startsWith('!') && !line.startsWith('['));
            collectedRules.push(...lines);
          }
        }
      }

      const ok = await this.compileAndSwapRules(collectedRules, activeNames, this.listsUpdatedAt ?? Date.now());
      return { updated: ok, ruleCount: this.ruleCount };
    } catch (err) {
      console.warn('[Shield] Local cache recompile failed:', err);
      return { updated: false, ruleCount: this.ruleCount };
    } finally {
      this.isUpdating = false;
    }
  }

  /**
   * Called when user toggles `shieldBlockCookies` or `shieldYoutubeScriptlets`
   * so compiled community filter lists stay aligned with settings.
   */
  public onFilterSettingsChanged(): void {
    if (!this.nativeMod) return;
    void this.recompileFromCacheAndCustomRules();
  }

  public async updateFilterLists(): Promise<{ updated: boolean; ruleCount: number }> {
    if (this.isUpdating || !this.nativeMod) {
      return { updated: false, ruleCount: this.ruleCount };
    }
    this.isUpdating = true;

    try {
      const settings = this.getSettings();
      const targetLists = FILTER_LIST_SOURCES.filter((src) => {
        if (src.category === 'annoyances' && !settings.shieldBlockCookies) return false;
        if (src.category === 'youtube' && !settings.shieldYoutubeScriptlets) return false;
        return true;
      });

      const fetchedNames: string[] = ['Baseline'];
      const collectedRules: string[] = [...BUILTIN_BASELINE_RULES];

      // Include user's enabled custom manual rules
      const customRules = this.db.listCustomNetworkRules().filter((r) => r.enabled && r.rule.trim());
      for (const r of customRules) {
        collectedRules.push(r.rule.trim());
      }

      // Include user's enabled custom remote filter lists
      const customLists = this.db.listCustomFilterLists().filter((l) => l.enabled && /^https?:\/\//i.test(l.url));
      const allSources = [
        ...targetLists.map((src) => ({ id: src.id, name: src.name, url: src.url, isCustom: false })),
        ...customLists.map((c) => ({ id: c.id, name: c.name, url: c.url, isCustom: true })),
      ];

      const results = await Promise.allSettled(
        allSources.map(async (src) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 15000);
          try {
            const res = await fetch(src.url, {
              signal: controller.signal,
              headers: { 'User-Agent': 'MinBrowser/0.1 ShieldUpdater' },
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const text = await res.text();
            return { src, text };
          } finally {
            clearTimeout(timer);
          }
        }),
      );

      mkdirSync(this.rawListsCacheDir, { recursive: true });
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const src = allSources[i];
        const cacheFile = join(this.rawListsCacheDir, `${this.sanitizeCacheId(src.id)}.txt`);
        if (r.status === 'fulfilled') {
          try {
            writeFileSync(cacheFile, r.value.text, 'utf-8');
          } catch {
            // Ignore cache write errors
          }
          const lines = r.value.text
            .split(/\r?\n/)
            .filter((line) => line.length > 0 && !line.startsWith('!') && !line.startsWith('['));
          collectedRules.push(...lines);
          fetchedNames.push(r.value.src.name);
          if (r.value.src.isCustom) {
            this.db.updateCustomFilterListStats(r.value.src.id, lines.length, Date.now());
          }
        } else if (existsSync(cacheFile)) {
          // Offline fallback: preserve previously cached list so custom rules still compile cleanly
          try {
            const cachedText = readFileSync(cacheFile, 'utf-8');
            const lines = cachedText
              .split(/\r?\n/)
              .filter((line) => line.length > 0 && !line.startsWith('!') && !line.startsWith('['));
            collectedRules.push(...lines);
            fetchedNames.push(src.name);
          } catch {
            // Ignore
          }
        }
      }

      if (fetchedNames.length > 1 || customRules.length > 0) {
        const ok = await this.compileAndSwapRules(collectedRules, fetchedNames, Date.now());
        return { updated: ok, ruleCount: this.ruleCount };
      }
      return { updated: false, ruleCount: this.ruleCount };
    } catch (err) {
      console.warn('[Shield] Background filter list update error:', err);
      return { updated: false, ruleCount: this.ruleCount };
    } finally {
      this.isUpdating = false;
    }
  }

  public registerWebContents(webContentsId: number, tabId: string, url: string): void {
    const domain = extractHostname(url);
    this.webContentsToTabDomain.set(webContentsId, { tabId, domain });
  }

  public unregisterWebContents(webContentsId: number): void {
    this.webContentsToTabDomain.delete(webContentsId);
  }

  public resetTabStats(tabId: string): void {
    this.perTabBlocked.set(tabId, 0);
    this.perTabRecent.set(tabId, []);
  }

  public removeTabStats(tabId: string): void {
    this.perTabBlocked.delete(tabId);
    this.perTabRecent.delete(tabId);
  }

  public isEnabledForDomain(domain: string): boolean {
    const settings = this.getSettings();
    if (!settings.shieldEnabled) return false;
    if (!domain || domain.startsWith('min://')) return false;
    const override = this.siteOverrideCache.get(domain.toLowerCase());
    return override === undefined ? true : override;
  }

  public toggleSiteShield(domain: string): boolean {
    const clean = domain.toLowerCase();
    const current = this.isEnabledForDomain(clean);
    const next = !current;
    this.db.setShieldSiteOverride(clean, next);
    this.siteOverrideCache.set(clean, next);
    this.onStatsChanged();
    return next;
  }

  /**
   * Called by TabManager when a main-frame HTTPS navigation fails with a TLS or
   * connection-refused error shortly after an automatic HTTPS-Only upgrade.
   * Returns the HTTP fallback URL if this host should downgrade cleanly.
   */
  public tryHttpsUpgradeFallback(failedUrl: string): string | null {
    if (!failedUrl.startsWith('https://')) return null;
    const host = extractHostname(failedUrl).toLowerCase();
    const upgradedAt = this.recentHttpsUpgrades.get(host);
    if (!upgradedAt || Date.now() - upgradedAt > 20_000) return null;

    this.recentHttpsUpgrades.delete(host);
    this.httpFallbackHosts.add(host);
    return `http://${failedUrl.slice('https://'.length)}`;
  }

  public getTabBlockedCount(tabId: string): number {
    return this.perTabBlocked.get(tabId) ?? 0;
  }

  public getStats(activeTabId: string | null, activeTabUrl: string): ShieldStats {
    const domain = extractHostname(activeTabUrl);
    return {
      totalBlocked: this.totalBlocked,
      sessionBlocked: this.sessionBlocked,
      activeTabBlocked: activeTabId ? (this.perTabBlocked.get(activeTabId) ?? 0) : 0,
      activeTabEnabled: this.isEnabledForDomain(domain),
      activeTabDomain: domain,
      recentBlocked: activeTabId ? (this.perTabRecent.get(activeTabId) ?? []).slice(0, 15) : [],
      customRulesForSite: domain && !domain.startsWith('min://') ? this.db.listCustomCosmeticRules(domain) : [],
      engineReady: Boolean(this.engine),
      engineBackend: this.engine ? 'rust-flatbuffers' : 'fallback-js',
      engineLoadMs: this.engineLoadMs,
      ruleCount: this.ruleCount,
      listsUpdatedAt: this.listsUpdatedAt,
      activeLists: this.activeLists,
    };
  }

  public stripUrl(rawUrl: string): string | null {
    if (this.nativeMod) {
      return this.nativeMod.stripTrackingUrl(rawUrl) ?? null;
    }
    return jsStripTrackingUrl(rawUrl);
  }

  public shouldUpgradeToHttps(rawUrl: string): string | null {
    if (!rawUrl.startsWith('http://')) return null;
    const host = extractHostname(rawUrl).toLowerCase();
    if (!host || isLocalOrLanHost(host) || this.httpFallbackHosts.has(host)) {
      return null;
    }
    this.recentHttpsUpgrades.set(host, Date.now());
    return `https://${rawUrl.slice('http://'.length)}`;
  }

  public attachToSession(ses: Session): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);

    ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
      const settings = this.getSettings();
      if (!settings.shieldEnabled) {
        callback({ cancel: false });
        return;
      }

      const wcInfo = details.webContentsId ? this.webContentsToTabDomain.get(details.webContentsId) : undefined;
      const pageDomain =
        details.resourceType === 'mainFrame'
          ? extractHostname(details.url)
          : wcInfo?.domain || extractHostname(details.referrer || details.url);

      if (!this.isEnabledForDomain(pageDomain)) {
        callback({ cancel: false });
        return;
      }

      // 1. MainFrame URL debouncing/AMP stripping, tracker param stripping & optional HTTPS upgrade
      // Strictly guard on GET so form POST payloads are never lost by a 307/302 redirect
      if (details.resourceType === 'mainFrame') {
        const isGet = (details.method || 'GET').toUpperCase() === 'GET';
        if (isGet) {
          let nextUrl = details.url;
          let redirected = false;

          if (settings.shieldDebounceUrls) {
            const debounced = debounceAndStripAmpUrl(nextUrl);
            if (debounced && debounced !== nextUrl) {
              nextUrl = debounced;
              redirected = true;
            }
          }

          if (settings.shieldStripUrlParams) {
            const stripped = this.stripUrl(nextUrl);
            if (stripped && stripped !== nextUrl) {
              nextUrl = stripped;
              redirected = true;
            }
          }

          if (settings.shieldHttpsOnly && nextUrl.startsWith('http://')) {
            const upgraded = this.shouldUpgradeToHttps(nextUrl);
            if (upgraded) {
              nextUrl = upgraded;
              redirected = true;
            }
          }

          if (redirected) {
            callback({ redirectURL: nextUrl });
            return;
          }
        }

        callback({ cancel: false });
        return;
      }

      // Per-site JavaScript blocker (O(1) RAM cache lookup)
      if (details.resourceType === 'script' && this.isScriptsBlockedForDomain(pageDomain)) {
        this.recordBlocked(wcInfo?.tabId ?? null, details.url, 'script');
        callback({ cancel: true });
        return;
      }

      // 2. Subresource Ad & Tracker matching in native Rust (<0.2ms)
      const mappedType = RESOURCE_TYPE_MAP[details.resourceType] ?? 'other';
      const sourceUrl = details.referrer || (wcInfo ? `https://${wcInfo.domain}/` : details.url);
      const method = (details.method || 'get').toLowerCase();

      const decision = this.evaluateSubresource(details.url, sourceUrl, mappedType, method);
      if (decision.rewrittenUrl && decision.rewrittenUrl !== details.url) {
        callback({ redirectURL: decision.rewrittenUrl });
        return;
      }
      if (decision.blocked) {
        this.recordBlocked(wcInfo?.tabId ?? null, details.url, mappedType);
        callback({ cancel: true });
        return;
      }

      callback({ cancel: false });
    });

    // Global Privacy Control (Sec-GPC: 1) & Third-Party Cookie blocking on request headers
    ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      const settings = this.getSettings();
      const headers = { ...details.requestHeaders };
      const wcInfo = details.webContentsId ? this.webContentsToTabDomain.get(details.webContentsId) : undefined;
      const pageDomain =
        details.resourceType === 'mainFrame'
          ? extractHostname(details.url)
          : wcInfo?.domain || extractHostname(details.referrer || details.url);

      if (!this.isEnabledForDomain(pageDomain)) {
        callback({ requestHeaders: headers });
        return;
      }

      if (settings.shieldGpcEnabled) {
        headers['Sec-GPC'] = '1';
      }
      if (settings.shieldBlockThirdPartyCookies && details.resourceType !== 'mainFrame') {
        const reqDomain = extractHostname(details.url);
        if (pageDomain && reqDomain && !isSameSiteApprox(pageDomain, reqDomain)) {
          delete headers['Cookie'];
          delete headers['cookie'];
        }
      }
      callback({ requestHeaders: headers });
    });

    // Per-site JS CSP enforcement & Third-Party Set-Cookie stripping on response headers
    ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      const settings = this.getSettings();
      if (!settings.shieldEnabled) {
        callback({ cancel: false });
        return;
      }
      const wcInfo = details.webContentsId ? this.webContentsToTabDomain.get(details.webContentsId) : undefined;
      const pageDomain =
        details.resourceType === 'mainFrame'
          ? extractHostname(details.url)
          : wcInfo?.domain || extractHostname(details.referrer || details.url);

      if (!this.isEnabledForDomain(pageDomain)) {
        callback({ cancel: false });
        return;
      }

      const headers = details.responseHeaders ? { ...details.responseHeaders } : {};
      let modified = false;

      if (details.resourceType === 'mainFrame') {
        if (pageDomain && this.isScriptsBlockedForDomain(pageDomain)) {
          headers['Content-Security-Policy'] = [...(headers['Content-Security-Policy'] ?? []), "script-src 'none'"];
          modified = true;
        }
      } else if (settings.shieldBlockThirdPartyCookies) {
        const reqDomain = extractHostname(details.url);
        if (pageDomain && reqDomain && !isSameSiteApprox(pageDomain, reqDomain)) {
          for (const key of Object.keys(headers)) {
            if (key.toLowerCase() === 'set-cookie') {
              delete headers[key];
              modified = true;
            }
          }
        }
      }

      callback(modified ? { responseHeaders: headers } : { cancel: false });
    });
  }

  /**
   * Synchronous `document_start` main-world init script (Anti-Fingerprinting Farbling + GPC).
   * Executed via `webFrame.executeJavaScript()` inside preload before any page script runs.
   */
  public getPageInitScript(url: string): string {
    const settings = this.getSettings();
    const domain = extractHostname(url);
    if (!this.isEnabledForDomain(domain)) return '';
    let origin = '';
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      origin = u.origin;
    } catch {
      return '';
    }
    return buildAntiFingerprintScript({
      level: settings.shieldFingerprintLevel ?? 'standard',
      gpcEnabled: settings.shieldGpcEnabled ?? true,
      sessionSalt: this.sessionSalt,
      origin,
    });
  }

  public isForgetfulForDomain(domain: string): boolean {
    if (!domain || domain.startsWith('min://')) return false;
    const settings = this.getSettings();
    return Boolean(settings.shieldForgetfulGlobal || this.db.getSiteForgetful(domain));
  }

  public evaluateSubresource(
    url: string,
    sourceUrl: string,
    resourceType: string,
    method = 'get',
  ): { blocked: boolean; rewrittenUrl?: string } {
    if (this.engine) {
      const outcome = this.engine.checkNetwork(url, sourceUrl, resourceType, method);
      if (outcome.rewrittenUrl) {
        return { blocked: false, rewrittenUrl: outcome.rewrittenUrl };
      }
      return { blocked: outcome.matched };
    }

    const targetHost = extractHostname(url).toLowerCase();
    const blocked = this.fallbackBlockedHosts.some((h) => targetHost === h || targetHost.endsWith(`.${h}`));
    return { blocked };
  }

  private recordBlocked(tabId: string | null, url: string, resourceType: string): void {
    this.totalBlocked += 1;
    this.sessionBlocked += 1;

    if (tabId) {
      this.perTabBlocked.set(tabId, (this.perTabBlocked.get(tabId) ?? 0) + 1);
      const list = this.perTabRecent.get(tabId) ?? [];
      list.unshift({
        url,
        domain: extractHostname(url),
        resourceType,
        timestamp: Date.now(),
      });
      if (list.length > 30) list.length = 30;
      this.perTabRecent.set(tabId, list);
    }

    if (!this.saveCounterTimer) {
      this.saveCounterTimer = setTimeout(() => {
        this.saveCounterTimer = null;
        this.db.saveTotalBlockedCount(this.totalBlocked);
        this.onStatsChanged();
      }, 500);
    }
  }

  /**
   * Returns CSS cosmetics & generic hide metadata for preload injection.
   * Note: scriptlets are NOT returned to preload DOM `<script>` injection (which fails
   * under Trusted Types / CSP); they are injected directly from Main via `getScriptletForUrl()`.
   */
  public getCosmeticPayload(url: string): {
    css: string;
    exceptions: string[];
    generichide: boolean;
  } {
    const settings = this.getSettings();
    const domain = extractHostname(url);
    if (!this.isEnabledForDomain(domain)) {
      return { css: '', exceptions: [], generichide: true };
    }

    const cssParts: string[] = [];
    let exceptions: string[] = [];
    let generichide = false;

    if (this.engine) {
      const res = this.engine.getCosmeticResources(url);
      if (res.hideSelectors.length > 0) {
        cssParts.push(`${res.hideSelectors.join(', ')} { display: none !important; }`);
      }
      exceptions = res.exceptions;
      generichide = res.generichide;
    }

    if (settings.shieldBlockCookies) {
      cssParts.push(COOKIE_BANNER_CSS);
    }

    const customRules = this.db.listCustomCosmeticRules(domain);
    if (customRules.length > 0) {
      const isolatedCss = buildIsolatedCustomCss(customRules.map((r) => r.selector));
      if (isolatedCss) cssParts.push(isolatedCss);
    }

    return {
      css: cssParts.join('\n'),
      exceptions,
      generichide,
    };
  }

  /**
   * Returns page scriptlets (engine scriptlets + YouTube Shield) to be executed
   * directly in the page's main world via `webContents.executeJavaScript(..., true)`.
   */
  public getScriptletForUrl(url: string): string {
    const settings = this.getSettings();
    const domain = extractHostname(url);
    if (!this.isEnabledForDomain(domain)) return '';

    const parts: string[] = [];
    if (this.engine) {
      const res = this.engine.getCosmeticResources(url);
      if (res.injectedScript?.trim()) {
        parts.push(res.injectedScript);
      }
    }

    if (settings.shieldYoutubeScriptlets && (domain === 'youtube.com' || domain.endsWith('.youtube.com'))) {
      parts.push(YOUTUBE_SHIELD_SCRIPT);
    }

    return parts.join('\n');
  }

  public getGenericHiddenSelectors(classes: string[], ids: string[], exceptions: string[]): string[] {
    if (!this.engine || (classes.length === 0 && ids.length === 0)) return [];
    return this.engine.getHiddenSelectors(classes, ids, exceptions);
  }

  public dispose(): void {
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.saveCounterTimer) {
      clearTimeout(this.saveCounterTimer);
      this.saveCounterTimer = null;
    }
    this.db.saveTotalBlockedCount(this.totalBlocked);
  }
}

function registrableDomainApprox(host: string): string {
  const parts = host.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  if (['co.uk', 'com.vn', 'net.vn', 'org.vn', 'edu.vn', 'gov.vn', 'co.jp', 'com.au'].includes(lastTwo)) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

function isSameSiteApprox(pageHost: string, reqHost: string): boolean {
  if (!pageHost || !reqHost) return true;
  return registrableDomainApprox(pageHost) === registrableDomainApprox(reqHost);
}
