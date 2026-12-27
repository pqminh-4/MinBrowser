import {
  buildSearchUrl,
  evaluateOmniboxSmartQuery,
  SEARCH_ENGINES,
  type Locale,
  type OmniboxSuggestion,
  type SearchEngineId,
} from '@minbrowser/shared';

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 80;
const REQUEST_TIMEOUT_MS = 1_800;

interface CacheEntry {
  items: string[];
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();
const activeControllers = new Map<string, AbortController>();

const URL_LIKE_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*:|localhost|127\.0\.0\.1|\[::1\]|(\d{1,3}\.){3}\d{1,3}|([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,12}(\/|$))/i;

/**
 * Determines whether a raw Omnibox input should trigger a live remote search suggestion query.
 * Skips explicit URLs, domains, local addresses, bang commands, and local math/unit/color queries.
 */
export function shouldFetchRemoteSuggestions(rawQuery: string): boolean {
  const q = rawQuery.trim();
  if (q.length < 2 || q.length > 140) return false;
  if (q.startsWith('!')) return false;
  if (!/\s/.test(q) && URL_LIKE_RE.test(q)) return false;
  if (evaluateOmniboxSmartQuery(q)) return false;
  return true;
}

export function buildSuggestEndpointUrl(
  query: string,
  engine: SearchEngineId,
  locale: Locale,
): string {
  const encoded = encodeURIComponent(query);
  const hl = locale === 'vi' ? 'vi' : 'en';
  switch (engine) {
    case 'bing':
      return `https://api.bing.com/osjson.aspx?query=${encoded}&language=${hl}`;
    case 'duckduckgo':
      return `https://duckduckgo.com/ac/?q=${encoded}&type=list`;
    case 'brave':
      return `https://search.brave.com/api/suggest?q=${encoded}`;
    case 'google':
    default:
      return `https://suggestqueries.google.com/complete/search?client=chrome&hl=${hl}&q=${encoded}`;
  }
}

/**
 * Parses OpenSearch JSON responses `[query, [s1, s2, ...]]` returned by Google, Bing, DuckDuckGo, and Brave.
 */
export function parseSearchSuggestResponse(rawJson: unknown, originalQuery: string, maxItems = 8): string[] {
  if (!Array.isArray(rawJson) || !Array.isArray(rawJson[1])) return [];
  const lowerOrig = originalQuery.trim().toLowerCase();
  const seen = new Set<string>([lowerOrig]);
  const out: string[] = [];

  for (const item of rawJson[1]) {
    const text = typeof item === 'string' ? item.trim() : '';
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Fetches live real-time search suggestions in Main Process with per-window AbortController,
 * 60s LRU cache, and strict timeout so rapid typing never stalls or returns stale results.
 */
export async function fetchRemoteOmniboxSuggestions(options: {
  windowKey: string;
  query: string;
  engine: SearchEngineId;
  locale: Locale;
  maxItems?: number;
}): Promise<OmniboxSuggestion[]> {
  const cleanQuery = options.query.trim();
  if (!shouldFetchRemoteSuggestions(cleanQuery)) return [];

  const maxItems = options.maxItems ?? 8;
  const cacheKey = `${options.engine}:${options.locale}:${cleanQuery.toLowerCase()}`;
  const now = Date.now();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return toOmniboxSuggestions(cached.items, options.engine, options.locale);
  }

  // Cancel any in-flight suggestion fetch from the same window
  const prev = activeControllers.get(options.windowKey);
  if (prev) prev.abort();

  const controller = new AbortController();
  activeControllers.set(options.windowKey, controller);
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const url = buildSuggestEndpointUrl(cleanQuery, options.engine, options.locale);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36',
        Accept: 'application/json, text/plain, */*',
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as unknown;
    const phrases = parseSearchSuggestResponse(data, cleanQuery, maxItems);

    // LRU cache insert
    cache.delete(cacheKey);
    cache.set(cacheKey, { items: phrases, expiresAt: Date.now() + CACHE_TTL_MS });
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }

    return toOmniboxSuggestions(phrases, options.engine, options.locale);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    if (activeControllers.get(options.windowKey) === controller) {
      activeControllers.delete(options.windowKey);
    }
  }
}

function toOmniboxSuggestions(
  phrases: string[],
  engine: SearchEngineId,
  locale: Locale,
): OmniboxSuggestion[] {
  const engineName = SEARCH_ENGINES[engine]?.name ?? 'Google';
  const subLabel = locale === 'vi' ? `Tìm kiếm trên ${engineName}` : `Search on ${engineName}`;
  return phrases.map((phrase, idx) => ({
    id: `suggest:${idx}:${phrase}`,
    kind: 'suggest',
    title: phrase,
    subtitle: subLabel,
    url: buildSearchUrl(phrase, engine),
    searchQuery: phrase,
  }));
}

export function clearSearchSuggestCache(): void {
  cache.clear();
}
