import { describe, expect, it } from 'vitest';
import {
  buildSearchUrl,
  extractHostname,
  formatDisplayUrl,
  normalizeUserUrl,
  normalizeVietnameseSearchText,
  resolveOmniboxInput,
} from './url';

describe('resolveOmniboxInput', () => {
  it('resolves bare domains to https URLs', () => {
    expect(resolveOmniboxInput('github.com')).toEqual({
      url: 'https://github.com',
      kind: 'url',
    });
    expect(resolveOmniboxInput('vnexpress.net/thoi-su')).toEqual({
      url: 'https://vnexpress.net/thoi-su',
      kind: 'url',
    });
  });

  it('resolves localhost and IPv4 to http URLs', () => {
    expect(resolveOmniboxInput('localhost:3000')).toEqual({
      url: 'http://localhost:3000',
      kind: 'url',
    });
    expect(resolveOmniboxInput('127.0.0.1:8080/health')).toEqual({
      url: 'http://127.0.0.1:8080/health',
      kind: 'url',
    });
  });

  it('preserves explicit schemes, view-source:, and internal min:// pages', () => {
    expect(resolveOmniboxInput('min://settings')).toEqual({
      url: 'min://settings',
      kind: 'url',
    });
    expect(resolveOmniboxInput('https://example.org/?q=1')).toEqual({
      url: 'https://example.org/?q=1',
      kind: 'url',
    });
    expect(resolveOmniboxInput('view-source:https://example.com/page')).toEqual({
      url: 'view-source:https://example.com/page',
      kind: 'url',
    });
  });

  it('resolves bang shortcuts accurately', () => {
    const res = resolveOmniboxInput('!yt lofi jazz');
    expect(res.kind).toBe('bang');
    expect(res.bangName).toBe('YouTube');
    expect(res.url).toBe('https://www.youtube.com/results?search_query=lofi%20jazz');
  });

  it('falls back to configured search engine for natural queries', () => {
    const res = resolveOmniboxInput('thời tiết hôm nay', 'duckduckgo');
    expect(res.kind).toBe('search');
    expect(res.url).toContain('duckduckgo.com/?q=');
  });

  it('builds search URLs and normalizes user URLs safely', () => {
    expect(buildSearchUrl('hello world', 'google')).toBe('https://www.google.com/search?q=hello%20world');
    expect(buildSearchUrl('solidjs', 'brave')).toBe('https://search.brave.com/search?q=solidjs');
    expect(normalizeUserUrl('linear.app')).toBe('https://linear.app/');
    expect(normalizeUserUrl('https://github.com/solidjs')).toBe('https://github.com/solidjs');
    expect(normalizeUserUrl('javascript:alert(1)')).toBeNull();
  });
});

describe('extractHostname & formatDisplayUrl', () => {
  it('strips www and formats cleanly', () => {
    expect(extractHostname('https://www.github.com/solidjs/solid')).toBe('github.com');
    expect(formatDisplayUrl('min://newtab')).toBe('');
    expect(formatDisplayUrl('https://www.linear.app/')).toBe('linear.app');
    expect(formatDisplayUrl('https://www.linear.app/features')).toBe('linear.app/features');
  });

  it('normalizes Vietnamese diacritics and đ/Đ for search (P1-17)', () => {
    expect(normalizeVietnameseSearchText('Đà Nẵng — Thời tiết hôm nay')).toBe('da nang — thoi tiet hom nay');
    expect(normalizeVietnameseSearchText('ĐỔI MẬT KHẨU')).toBe('doi mat khau');
    expect(normalizeVietnameseSearchText('Tiếng Việt')).toBe('tieng viet');
  });
});
