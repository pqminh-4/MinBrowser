import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol, session, type Session } from 'electron';

const ALLOWED_PAGES = new Set([
  'newtab',
  'settings',
  'history',
  'notes',
  'bookmarks',
  'downloads',
  'extensions',
  'screenshot',
  'passwords',
]);
const registeredSessions = new WeakSet<Session>();

export function registerMinSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'min',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
}

/**
 * Safely resolves a `min://` asset pathname strictly within `rendererOutDir`.
 * Returns `null` if the path attempts directory traversal or escapes the root directory.
 */
export function resolveMinResourcePath(rendererOutDir: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return null;
  }

  const trimmed = decoded.replace(/^\/+/, '');
  if (!trimmed) return null;

  const segments = trimmed.split('/');
  if (segments.some((s) => s === '..' || s === '.' || /^[a-zA-Z]:/.test(s))) {
    return null;
  }

  const rootAbs = resolve(rendererOutDir);
  const candidate = resolve(rootAbs, trimmed);
  if (candidate !== rootAbs && !candidate.startsWith(rootAbs + sep)) {
    return null;
  }

  return candidate;
}

export function attachMinProtocolToSession(targetSession: Session, rendererOutDir: string): void {
  if (registeredSessions.has(targetSession)) return;
  registeredSessions.add(targetSession);

  const devServerUrl = process.env.ELECTRON_RENDERER_URL;

  targetSession.protocol.handle('min', async (request) => {
    try {
      const parsed = new URL(request.url);
      const host = (parsed.hostname || 'newtab').toLowerCase();
      const pathname = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';

      if (devServerUrl) {
        if (!pathname) {
          const page = ALLOWED_PAGES.has(host) ? host : 'newtab';
          return net.fetch(`${devServerUrl}/${page}.html`);
        }
        // Validate pathname even in dev mode to prevent traversal against dev server
        if (!resolveMinResourcePath(rendererOutDir, pathname)) {
          return new Response('Forbidden', { status: 403 });
        }
        return net.fetch(`${devServerUrl}${pathname}`);
      }

      if (!pathname) {
        const page = ALLOWED_PAGES.has(host) ? host : 'newtab';
        const htmlPath = join(rendererOutDir, `${page}.html`);
        return net.fetch(pathToFileURL(htmlPath).toString());
      }

      const filePath = resolveMinResourcePath(rendererOutDir, pathname);
      if (!filePath) {
        return new Response('Forbidden', { status: 403 });
      }
      if (existsSync(filePath)) {
        return net.fetch(pathToFileURL(filePath).toString());
      }

      return new Response('MinBrowser internal resource not found', { status: 404 });
    } catch {
      return new Response('MinBrowser internal resource not found', { status: 404 });
    }
  });
}

export function registerMinProtocolHandler(rendererOutDir: string): void {
  attachMinProtocolToSession(session.defaultSession, rendererOutDir);
  attachMinProtocolToSession(session.fromPartition('persist:min-internal'), rendererOutDir);
}
