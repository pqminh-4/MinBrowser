/**
 * Brave-style URL Debouncer & AMP Stripper:
 * - Unwraps tracking bounce-redirectors straight to their destination URL before connecting.
 * - Rewrites Google AMP cache URLs and `/amp/` suffixes to canonical URLs.
 */

interface BounceRule {
  hosts: string[];
  pathPrefix?: string;
  param: string;
}

const BOUNCE_RULES: BounceRule[] = [
  { hosts: ['l.facebook.com', 'lm.facebook.com', 'm.facebook.com'], pathPrefix: '/l.php', param: 'u' },
  { hosts: ['l.instagram.com'], param: 'u' },
  { hosts: ['www.google.com', 'google.com'], pathPrefix: '/url', param: 'q' },
  { hosts: ['www.google.com', 'google.com'], pathPrefix: '/url', param: 'url' },
  { hosts: ['out.reddit.com'], param: 'url' },
  { hosts: ['www.youtube.com', 'youtube.com'], pathPrefix: '/redirect', param: 'q' },
  { hosts: ['vk.com'], pathPrefix: '/away.php', param: 'to' },
  { hosts: ['exit.sc'], param: 'url' },
  { hosts: ['href.li'], param: '' },
  { hosts: ['disq.us'], pathPrefix: '/url', param: 'url' },
  { hosts: ['steamcommunity.com'], pathPrefix: '/linkfilter', param: 'u' },
  { hosts: ['steamcommunity.com'], pathPrefix: '/linkfilter', param: 'url' },
];

function isSafeHttpUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Unwraps bounce tracking URLs and strips AMP wrappers.
 * Returns the cleaned destination URL if changed, or `null` if URL is already clean.
 */
export function debounceAndStripAmpUrl(rawUrl: string): string | null {
  if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) return null;

  let current = rawUrl;
  let changed = false;

  // Up to 2 unwrap passes (guards against nested redirects without infinite loops)
  for (let pass = 0; pass < 2; pass++) {
    let parsed: URL;
    try {
      parsed = new URL(current);
    } catch {
      break;
    }

    const host = parsed.hostname.toLowerCase();
    let unwrapped: string | null = null;

    // Microsoft Outlook SafeLinks (*.safelinks.protection.outlook.com/?url=...)
    if (host.endsWith('.safelinks.protection.outlook.com')) {
      const target = parsed.searchParams.get('url');
      if (target) unwrapped = isSafeHttpUrl(target);
    }

    // Standard bounce rules
    if (!unwrapped) {
      for (const rule of BOUNCE_RULES) {
        if (!rule.hosts.includes(host)) continue;
        if (rule.pathPrefix && !parsed.pathname.startsWith(rule.pathPrefix)) continue;
        if (!rule.param) continue;
        const val = parsed.searchParams.get(rule.param);
        if (val) {
          const safe = isSafeHttpUrl(val);
          if (safe && safe !== current) {
            unwrapped = safe;
            break;
          }
        }
      }
    }

    // Google AMP Cache: https://example-com.cdn.ampproject.org/c/s/example.com/article
    if (!unwrapped && host.endsWith('.cdn.ampproject.org')) {
      const ampMatch = /^\/[cv]\/(s\/)?(.+)$/.exec(parsed.pathname);
      if (ampMatch) {
        const scheme = ampMatch[1] ? 'https://' : 'http://';
        const candidate = `${scheme}${ampMatch[2]}${parsed.search}`;
        unwrapped = isSafeHttpUrl(candidate);
      }
    }

    // Google hosted AMP viewer: https://www.google.com/amp/s/example.com/article
    if (!unwrapped && (host === 'www.google.com' || host === 'google.com') && parsed.pathname.startsWith('/amp/')) {
      const rest = parsed.pathname.slice(5);
      const isHttps = rest.startsWith('s/');
      const pathTarget = isHttps ? rest.slice(2) : rest;
      if (pathTarget.includes('.')) {
        const candidate = `${isHttps ? 'https://' : 'http://'}${pathTarget}${parsed.search}`;
        unwrapped = isSafeHttpUrl(candidate);
      }
    }

    // Query `?amp=1` or `?outputType=amp`
    if (!unwrapped && (parsed.searchParams.has('amp') || parsed.searchParams.get('outputType') === 'amp')) {
      parsed.searchParams.delete('amp');
      if (parsed.searchParams.get('outputType') === 'amp') {
        parsed.searchParams.delete('outputType');
      }
      const next = parsed.toString();
      if (next !== current) unwrapped = next;
    }

    if (unwrapped && unwrapped !== current) {
      current = unwrapped;
      changed = true;
    } else {
      break;
    }
  }

  return changed ? current : null;
}
