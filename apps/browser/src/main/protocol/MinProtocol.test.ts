import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
  protocol: { registerSchemesAsPrivileged: vi.fn() },
  session: { defaultSession: {}, fromPartition: vi.fn() },
}));

import { resolveMinResourcePath } from './MinProtocol';

describe('MinProtocol resolveMinResourcePath', () => {
  const root = resolve(join('C:', 'app', 'out', 'renderer'));

  it('allows valid nested asset paths inside rendererOutDir', () => {
    expect(resolveMinResourcePath(root, '/assets/app-1234.js')).toBe(
      resolve(root, 'assets/app-1234.js'),
    );
    expect(resolveMinResourcePath(root, '/styles/tokens.css')).toBe(
      resolve(root, 'styles/tokens.css'),
    );
  });

  it('blocks direct and URL-encoded path traversal attempts', () => {
    expect(resolveMinResourcePath(root, '/../main/index.js')).toBeNull();
    expect(resolveMinResourcePath(root, '/assets/../../package.json')).toBeNull();
    expect(resolveMinResourcePath(root, '/%2e%2e/secret.txt')).toBeNull();
    expect(resolveMinResourcePath(root, '/assets/%2e%2e/%2e%2e/secret.txt')).toBeNull();
  });

  it('blocks backslashes, null bytes, drive letters, and malformed URI encoding', () => {
    expect(resolveMinResourcePath(root, '/..\\secret.txt')).toBeNull();
    expect(resolveMinResourcePath(root, '/assets/file%00.js')).toBeNull();
    expect(resolveMinResourcePath(root, '/C:/Windows/win.ini')).toBeNull();
    expect(resolveMinResourcePath(root, '/%E0%A4%A')).toBeNull();
    expect(resolveMinResourcePath(root, '/')).toBeNull();
  });

  it('prevents sibling-prefix directory escape', () => {
    // e.g., root is C:\app\out\renderer and path tries to hit C:\app\out\renderer-secret
    expect(resolveMinResourcePath(root, '/../renderer-secret/a.js')).toBeNull();
  });
});
