import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MinDatabase } from '../storage/Database';

vi.mock('electron', () => ({
  BrowserWindow: vi.fn(),
  dialog: { showOpenDialog: vi.fn() },
  session: { defaultSession: { extensions: { loadExtension: vi.fn(), removeExtension: vi.fn() } } },
  shell: { openPath: vi.fn() },
}));

import {
  computeAnchoredPopupBounds,
  ExtensionManager,
  resolveExtensionAssetPath,
  resolveManifestI18nString,
} from './ExtensionManager';

describe('ExtensionManager security & lifecycle', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
    vi.clearAllMocks();
  });

  it('blocks icon / asset path traversal outside extension root directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'min-ext-root-'));
    dirs.push(root);

    expect(resolveExtensionAssetPath(root, 'icons/icon48.png')).toBe(join(root, 'icons', 'icon48.png'));
    expect(resolveExtensionAssetPath(root, '../../../Windows/win.ini')).toBeNull();
    expect(resolveExtensionAssetPath(root, 'C:\\Windows\\win.ini')).toBeNull();
    expect(resolveExtensionAssetPath(root, 'icons/..\\..\\secret.png')).toBeNull();
    expect(resolveExtensionAssetPath(root, 'icon\0.png')).toBeNull();
  });

  it('resolves Chrome __MSG_*__ placeholders from _locales messages.json', () => {
    const extDir = mkdtempSync(join(tmpdir(), 'min-ext-i18n-'));
    dirs.push(extDir);
    mkdirSync(join(extDir, '_locales', 'en'), { recursive: true });
    writeFileSync(
      join(extDir, '_locales', 'en', 'messages.json'),
      JSON.stringify({
        extName: { message: 'Dark Reader Lite' },
        extDesc: { message: 'Comfortable reading mode' },
      }),
      'utf-8',
    );

    expect(resolveManifestI18nString(extDir, '__MSG_extName__', 'en')).toBe('Dark Reader Lite');
    expect(resolveManifestI18nString(extDir, '__MSG_EXTDESC__', 'en')).toBe('Comfortable reading mode');
    expect(resolveManifestI18nString(extDir, 'Plain Name', 'en')).toBe('Plain Name');
  });

  it('defaults allowFileAccess and allowInIncognito to false and enforces them across sessions', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'min-ext-data-'));
    const extDir = mkdtempSync(join(tmpdir(), 'min-ext-src-'));
    dirs.push(dataDir, extDir);

    mkdirSync(join(extDir, '_locales', 'en'), { recursive: true });
    writeFileSync(
      join(extDir, '_locales', 'en', 'messages.json'),
      JSON.stringify({ appName: { message: 'SafeExt' } }),
      'utf-8',
    );
    writeFileSync(
      join(extDir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: '__MSG_appName__',
        version: '2.1.0',
        default_locale: 'en',
        permissions: ['storage', 'tabs'],
        host_permissions: ['https://example.com/*'],
      }),
      'utf-8',
    );

    const db = new MinDatabase(dataDir);
    const mgr = new ExtensionManager(dataDir, db, () => {});

    const normalSession = {
      extensions: {
        loadExtension: vi.fn(async () => ({ id: 'el-normal-1' })),
        removeExtension: vi.fn(),
      },
    };
    const incognitoSession = {
      extensions: {
        loadExtension: vi.fn(async () => ({ id: 'el-incog-1' })),
        removeExtension: vi.fn(),
      },
    };

    await mgr.attachToSession(normalSession as never, false);
    await mgr.attachToSession(incognitoSession as never, true);

    const rec = await mgr.installUnpackedFromPath(extDir);
    expect(rec.name).toBe('SafeExt');
    expect(rec.allowFileAccess).toBe(false);
    expect(rec.allowInIncognito).toBe(false);
    expect(rec.manifestVersion).toBe(3);
    expect(rec.permissions).toEqual(['storage', 'tabs']);

    // Loaded into normal session with allowFileAccess: false, NOT loaded into incognito session
    expect(normalSession.extensions.loadExtension).toHaveBeenCalledWith(extDir, { allowFileAccess: false });
    expect(incognitoSession.extensions.loadExtension).not.toHaveBeenCalled();

    // Enabling allowInIncognito & allowFileAccess reloads into both sessions
    await mgr.updateFlags(rec.id, { allowFileAccess: true, allowInIncognito: true });
    expect(normalSession.extensions.loadExtension).toHaveBeenLastCalledWith(extDir, { allowFileAccess: true });
    expect(incognitoSession.extensions.loadExtension).toHaveBeenLastCalledWith(extDir, { allowFileAccess: true });

    // Installing same path again rejects and does not duplicate records
    await expect(mgr.installUnpackedFromPath(extDir)).rejects.toThrow(/already installed/i);
    expect(mgr.list().length).toBe(1);

    db.close();
  });

  it('cleans up unpacked CRX directory when CRX/ZIP lacks valid manifest.json', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'min-ext-crx-cleanup-'));
    const badFile = join(dataDir, 'corrupt.crx');
    dirs.push(dataDir);
    writeFileSync(badFile, 'NOT_A_CRX_OR_ZIP');

    const db = new MinDatabase(dataDir);
    const mgr = new ExtensionManager(dataDir, db, () => {});

    await expect(mgr.installCrxFromPath(badFile)).rejects.toThrow();
    const extStorage = join(dataDir, 'extensions');
    expect(existsSync(extStorage)).toBe(true);
    expect(readdirSync(extStorage)).toEqual([]);

    db.close();
  });

  it('positions anchored extension dropdown directly below toolbar icon and clamps inside display workArea', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

    // Normal toolbar icon on upper-right: right-aligned directly below icon
    const normal = computeAnchoredPopupBounds(
      { x: 1500, y: 10, width: 26, height: 26 },
      380,
      480,
      workArea,
    );
    expect(normal).toEqual({ x: 1146, y: 42, width: 380, height: 480 });

    // Icon near left edge: clamped to workArea.x + 8
    const leftEdge = computeAnchoredPopupBounds(
      { x: 40, y: 10, width: 26, height: 26 },
      380,
      480,
      workArea,
    );
    expect(leftEdge.x).toBe(8);
    expect(leftEdge.y).toBe(42);

    // Clamps popup dimensions within Chrome standard [300..800] x [180..600]
    const oversized = computeAnchoredPopupBounds(
      { x: 1600, y: 10, width: 26, height: 26 },
      1200,
      900,
      workArea,
    );
    expect(oversized.width).toBe(800);
    expect(oversized.height).toBe(600);

    const tiny = computeAnchoredPopupBounds(
      { x: 1600, y: 10, width: 26, height: 26 },
      120,
      80,
      workArea,
    );
    expect(tiny.width).toBe(300);
    expect(tiny.height).toBe(180);
  });
});
