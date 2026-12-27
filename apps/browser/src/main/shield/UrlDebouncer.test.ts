import { describe, expect, it } from 'vitest';
import { debounceAndStripAmpUrl } from './UrlDebouncer';

describe('UrlDebouncer (Brave Debounce & AMP Stripper)', () => {
  it('unwraps Facebook, Google, Reddit, YouTube, and Outlook SafeLinks bounce wrappers', () => {
    expect(
      debounceAndStripAmpUrl('https://l.facebook.com/l.php?u=https%3A%2F%2Fgithub.com%2Fsolidjs%2Fsolid&h=AT0'),
    ).toBe('https://github.com/solidjs/solid');

    expect(
      debounceAndStripAmpUrl('https://www.google.com/url?q=https%3A%2F%2Fexample.org%2Fdocs&sa=U'),
    ).toBe('https://example.org/docs');

    expect(
      debounceAndStripAmpUrl('https://out.reddit.com/t3_abc?url=https%3A%2F%2Flinear.app%2Ffeatures'),
    ).toBe('https://linear.app/features');

    expect(
      debounceAndStripAmpUrl(
        'https://nam01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fdeveloper.mozilla.org%2Fen-US%2F&data=05',
      ),
    ).toBe('https://developer.mozilla.org/en-US/');

    expect(
      debounceAndStripAmpUrl('https://www.youtube.com/redirect?q=https%3A%2F%2Fminbrowser.app%2F&event=video_description'),
    ).toBe('https://minbrowser.app/');
  });

  it('rewrites Google AMP cache and viewer URLs back to canonical pages', () => {
    expect(
      debounceAndStripAmpUrl('https://example-com.cdn.ampproject.org/c/s/example.com/news/post-1'),
    ).toBe('https://example.com/news/post-1');

    expect(
      debounceAndStripAmpUrl('https://www.google.com/amp/s/vnexpress.net/bai-viet-123.html'),
    ).toBe('https://vnexpress.net/bai-viet-123.html');

    expect(
      debounceAndStripAmpUrl('https://news.example.org/article?id=9&amp=1'),
    ).toBe('https://news.example.org/article?id=9');
  });

  it('leaves clean URLs untouched and ignores unsafe non-http redirect targets', () => {
    expect(debounceAndStripAmpUrl('https://github.com/solidjs/solid')).toBeNull();
    expect(debounceAndStripAmpUrl('https://l.facebook.com/l.php?u=javascript%3Aalert(1)')).toBeNull();
  });
});
