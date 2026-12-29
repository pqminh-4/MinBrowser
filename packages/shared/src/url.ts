import type { SearchEngineId, SiteSearchEngine } from './types';

export interface BangDefinition {
  trigger: string;
  name: string;
  template: string;
}

export const BANGS: BangDefinition[] = [
  { trigger: '!yt', name: 'YouTube', template: 'https://www.youtube.com/results?search_query={q}' },
  { trigger: '!gh', name: 'GitHub', template: 'https://github.com/search?q={q}' },
  { trigger: '!w', name: 'Wikipedia', template: 'https://vi.wikipedia.org/w/index.php?search={q}' },
  { trigger: '!we', name: 'Wikipedia EN', template: 'https://en.wikipedia.org/w/index.php?search={q}' },
  { trigger: '!g', name: 'Google', template: 'https://www.google.com/search?q={q}' },
  { trigger: '!ddg', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q={q}' },
  { trigger: '!mdn', name: 'MDN Docs', template: 'https://developer.mozilla.org/en-US/search?q={q}' },
  { trigger: '!npm', name: 'npm', template: 'https://www.npmjs.com/search?q={q}' },
  { trigger: '!tr', name: 'Google Dịch', template: 'https://translate.google.com/?sl=auto&tl=vi&text={q}' },
];

export const SEARCH_ENGINES: Record<SearchEngineId, { name: string; template: string }> = {
  google: { name: 'Google', template: 'https://www.google.com/search?q={q}' },
  duckduckgo: { name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q={q}' },
  brave: { name: 'Brave Search', template: 'https://search.brave.com/search?q={q}' },
  bing: { name: 'Bing', template: 'https://www.bing.com/search?q={q}' },
};

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;
const LOCALHOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i;
const IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/.*)?$/;
const DOMAIN_RE = /^([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,24}(:\d+)?(\/.*)?$/;

export function buildSearchUrl(query: string, searchEngine: SearchEngineId = 'google'): string {
  const engine = SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.google;
  return engine.template.replace('{q}', encodeURIComponent(query.trim()));
}

/**
 * Builds a Chromium Text Fragment URL (`#:~:text=...`) for Chrome's "Copy link to highlight".
 */
export function buildLinkToHighlightUrl(pageUrl: string, selectionText: string): string | null {
  const cleanText = selectionText.replace(/\s+/g, ' ').trim();
  if (!cleanText || (!pageUrl.startsWith('http://') && !pageUrl.startsWith('https://'))) return null;
  try {
    const u = new URL(pageUrl);
    u.hash = '';
    const words = cleanText.split(' ');
    const encodeFrag = (s: string) =>
      encodeURIComponent(s).replace(/-/g, '%2D').replace(/,/g, '%2C');
    let directive: string;
    if (words.length > 10) {
      const start = words.slice(0, 5).join(' ');
      const end = words.slice(-4).join(' ');
      directive = `${encodeFrag(start)},${encodeFrag(end)}`;
    } else {
      directive = encodeFrag(cleanText);
    }
    return `${u.toString()}#:~:text=${directive}`;
  } catch {
    return null;
  }
}

/**
 * Validates and normalizes user-entered URLs for Bookmarks, Speed Dial, and Web Panels.
 * Returns null if the input is empty, contains whitespace, or cannot form a valid URL.
 */
export function normalizeUserUrl(rawInput: string, allowMinScheme = false): string | null {
  const input = rawInput.trim();
  if (!input || /\s/.test(input)) return null;

  if (allowMinScheme && /^min:\/\//i.test(input)) {
    try {
      const parsed = new URL(input);
      if (parsed.protocol === 'min:') return parsed.toString().replace(/\/+$/, '');
    } catch {
      return null;
    }
  }

  let candidate = input;
  if (/^https?:\/\//i.test(input)) {
    candidate = input;
  } else if (SCHEME_RE.test(input) || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(input)) {
    // Reject non-http(s) schemes such as javascript:, data:, file:
    return null;
  } else if (LOCALHOST_RE.test(input) || IPV4_RE.test(input)) {
    candidate = `http://${input}`;
  } else if (DOMAIN_RE.test(input)) {
    candidate = `https://${input}`;
  } else {
    return null;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function resolveOmniboxInput(
  rawInput: string,
  searchEngine: SearchEngineId = 'google',
  customSiteSearches?: SiteSearchEngine[],
): { url: string; kind: 'url' | 'search' | 'bang'; bangName?: string } {
  const input = rawInput.trim();
  if (!input) {
    return { url: 'min://newtab', kind: 'url' };
  }

  const lower = input.toLowerCase();

  // Internal pages & special Chromium schemes
  if (
    lower.startsWith('min://') ||
    lower.startsWith('about:') ||
    lower.startsWith('file://') ||
    lower.startsWith('view-source:') ||
    lower.startsWith('chrome-extension://')
  ) {
    return { url: input, kind: 'url' };
  }

  // Bang shortcuts like "!yt lofi music"
  if (input.startsWith('!')) {
    const spaceIdx = input.indexOf(' ');
    const trigger = (spaceIdx === -1 ? input : input.slice(0, spaceIdx)).toLowerCase();
    const query = spaceIdx === -1 ? '' : input.slice(spaceIdx + 1).trim();
    const bang = BANGS.find((b) => b.trigger === trigger);
    if (bang && query) {
      return {
        url: bang.template.replace('{q}', encodeURIComponent(query)),
        kind: 'bang',
        bangName: bang.name,
      };
    }
  }

  // Custom Site Search keyword shortcuts like "yt lofi" or "gh solidjs"
  if (customSiteSearches && customSiteSearches.length > 0 && input.includes(' ')) {
    const spaceIdx = input.indexOf(' ');
    const kw = input.slice(0, spaceIdx).toLowerCase();
    const query = input.slice(spaceIdx + 1).trim();
    const matched = customSiteSearches.find((s) => s.keyword.toLowerCase() === kw);
    if (matched && query) {
      return {
        url: matched.urlTemplate.replace('{q}', encodeURIComponent(query)).replace('%s', encodeURIComponent(query)),
        kind: 'bang',
        bangName: matched.name,
      };
    }
  }

  // Explicit protocol
  if (SCHEME_RE.test(input)) {
    return { url: input, kind: 'url' };
  }

  // Localhost / IP / domain without spaces
  if (!/\s/.test(input)) {
    if (LOCALHOST_RE.test(input) || IPV4_RE.test(input)) {
      return { url: `http://${input}`, kind: 'url' };
    }
    if (DOMAIN_RE.test(input)) {
      return { url: `https://${input}`, kind: 'url' };
    }
  }

  // Default search query
  return {
    url: buildSearchUrl(input, searchEngine),
    kind: 'search',
  };
}

export function normalizeVietnameseSearchText(input: string): string {
  return (input || '')
    .replace(/[đĐ]/g, (ch) => (ch === 'đ' ? 'd' : 'D'))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function extractHostname(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'min:') {
      return `min://${parsed.hostname || parsed.pathname.replace(/^\/+/, '')}`;
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return rawUrl;
  }
}

export function formatDisplayUrl(rawUrl: string): string {
  if (!rawUrl || rawUrl === 'min://newtab' || rawUrl === 'min://newtab/') return '';
  if (rawUrl.startsWith('min://')) return rawUrl.replace(/\/+$/, '');
  if (rawUrl.startsWith('view-source:')) return rawUrl;
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname === '/' && !u.search ? '' : u.pathname;
    return `${host}${path}`;
  } catch {
    return rawUrl;
  }
}
