import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  chromiumTimeToUnixMs,
  parseChromiumBookmarksJson,
  scanChromiumUserDataDir,
} from './ChromeImporter';

describe('ChromeImporter', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('converts Chromium WebKit timestamps to Unix epoch ms accurately', () => {
    // 2024-01-01T00:00:00.000Z in Unix ms = 1704067200000
    // In WebKit microseconds since 1601: (1704067200 + 11644473600) * 1_000_000 = 13348540800000000
    expect(chromiumTimeToUnixMs(13348540800000000)).toBe(1704067200000);
  });

  it('recursively flattens Chromium Bookmarks JSON preserving folder names', () => {
    const sample = JSON.stringify({
      roots: {
        bookmark_bar: {
          type: 'folder',
          name: 'Bookmarks bar',
          children: [
            { type: 'url', name: 'GitHub', url: 'https://github.com' },
            {
              type: 'folder',
              name: 'Design',
              children: [{ type: 'url', name: 'Linear', url: 'https://linear.app' }],
            },
          ],
        },
      },
    });

    const parsed = parseChromiumBookmarksJson(sample);
    expect(parsed).toEqual([
      { title: 'GitHub', url: 'https://github.com', folder: 'Bookmarks bar' },
      { title: 'Linear', url: 'https://linear.app', folder: 'Design' },
    ]);
  });

  it('discovers Default and Profile N directories with friendly names from Local State', () => {
    const userData = mkdtempSync(join(tmpdir(), 'min-chrome-profiles-'));
    dirs.push(userData);

    mkdirSync(join(userData, 'Default'), { recursive: true });
    mkdirSync(join(userData, 'Profile 1'), { recursive: true });
    mkdirSync(join(userData, 'System Profile'), { recursive: true });

    writeFileSync(join(userData, 'Default', 'Bookmarks'), '{}');
    writeFileSync(join(userData, 'Profile 1', 'History'), '');
    writeFileSync(
      join(userData, 'Local State'),
      JSON.stringify({
        profile: {
          info_cache: {
            Default: { name: 'Personal' },
            'Profile 1': { name: 'Work Profile' },
          },
        },
      }),
      'utf-8',
    );

    const detected = scanChromiumUserDataDir('chrome', 'Google Chrome', userData);
    expect(detected.length).toBe(2);
    expect(detected.map((p) => ({ name: p.profileName, bm: p.hasBookmarks, hi: p.hasHistory }))).toEqual([
      { name: 'Personal', bm: true, hi: false },
      { name: 'Work Profile', bm: false, hi: true },
    ]);
  });
});
