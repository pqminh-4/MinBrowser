import { describe, expect, it } from 'vitest';
import { chromiumTimeToUnixMs, parseChromiumBookmarksJson } from './ChromeImporter';

describe('ChromeImporter', () => {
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
});
