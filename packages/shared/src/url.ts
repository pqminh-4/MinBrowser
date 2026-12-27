import type { SearchEngineId } from './types';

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

export function resolveOmniboxInput(
  rawInput: string,
  searchEngine: SearchEngineId = 'google',
): { url: string; kind: 'url' | 'search' | 'bang'; bangName?: string } {
  const input = rawInput.trim();
  if (!input) {
    return { url: 'min://newtab', kind: 'url' };
  }

  // Internal pages
  if (input.startsWith('min://') || input.startsWith('about:') || input.startsWith('file://')) {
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
  const engine = SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.google;
  return {
    url: engine.template.replace('{q}', encodeURIComponent(input)),
    kind: 'search',
  };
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
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname === '/' && !u.search ? '' : u.pathname;
    return `${host}${path}`;
  } catch {
    return rawUrl;
  }
}
