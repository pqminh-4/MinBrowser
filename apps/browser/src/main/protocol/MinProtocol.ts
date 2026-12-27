import { existsSync } from 'node:fs';
import { join } from 'node:path';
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
        return net.fetch(`${devServerUrl}${pathname}`);
      }

      if (!pathname) {
        const page = ALLOWED_PAGES.has(host) ? host : 'newtab';
        const htmlPath = join(rendererOutDir, `${page}.html`);
        return net.fetch(pathToFileURL(htmlPath).toString());
      }

      const relPath = pathname.replace(/^\/+/, '');
      const filePath = join(rendererOutDir, relPath);
      if (existsSync(filePath)) {
        return net.fetch(pathToFileURL(filePath).toString());
      }

      const fallbackHtml = join(rendererOutDir, 'newtab.html');
      return net.fetch(pathToFileURL(fallbackHtml).toString());
    } catch {
      return new Response('MinBrowser internal resource not found', { status: 404 });
    }
  });
}

export function registerMinProtocolHandler(rendererOutDir: string): void {
  attachMinProtocolToSession(session.defaultSession, rendererOutDir);
  attachMinProtocolToSession(session.fromPartition('persist:min-internal'), rendererOutDir);
}
