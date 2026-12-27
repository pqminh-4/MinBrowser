import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildSuggestEndpointUrl,
  clearSearchSuggestCache,
  fetchRemoteOmniboxSuggestions,
  parseSearchSuggestResponse,
  shouldFetchRemoteSuggestions,
} from './SearchSuggest';

describe('SearchSuggest (Real-time Omnibox Autocomplete)', () => {
  afterEach(() => {
    clearSearchSuggestCache();
    vi.restoreAllMocks();
  });

  it('skips remote suggest for URLs, localhost, bangs, short strings, and local math/color expressions', () => {
    expect(shouldFetchRemoteSuggestions('n')).toBe(false);
    expect(shouldFetchRemoteSuggestions('https://nperf.com')).toBe(false);
    expect(shouldFetchRemoteSuggestions('min://settings')).toBe(false);
    expect(shouldFetchRemoteSuggestions('github.com')).toBe(false);
    expect(shouldFetchRemoteSuggestions('localhost:3000')).toBe(false);
    expect(shouldFetchRemoteSuggestions('!yt lofi')).toBe(false);
    expect(shouldFetchRemoteSuggestions('245 * 18')).toBe(false);
    expect(shouldFetchRemoteSuggestions('#7da6b8')).toBe(false);

    expect(shouldFetchRemoteSuggestions('nperf')).toBe(true);
    expect(shouldFetchRemoteSuggestions('thời tiết hà nội')).toBe(true);
  });

  it('builds correct autocomplete endpoint URLs for Google, Bing, DuckDuckGo, and Brave', () => {
    expect(buildSuggestEndpointUrl('nperf', 'google', 'vi')).toContain('suggestqueries.google.com');
    expect(buildSuggestEndpointUrl('nperf', 'google', 'vi')).toContain('hl=vi');
    expect(buildSuggestEndpointUrl('nperf', 'bing', 'en')).toContain('api.bing.com/osjson.aspx');
    expect(buildSuggestEndpointUrl('nperf', 'duckduckgo', 'en')).toContain('duckduckgo.com/ac');
    expect(buildSuggestEndpointUrl('nperf', 'brave', 'en')).toContain('search.brave.com/api/suggest');
  });

  it('parses OpenSearch JSON arrays, deduplicates exact query and duplicates, and enforces maxItems', () => {
    const sample = [
      'nperf',
      ['nperf', 'nperf speed test', 'nperf 5g', 'NPERF 5G', 'nperf coverage map', 'nperf là gì'],
    ];
    expect(parseSearchSuggestResponse(sample, 'nperf', 4)).toEqual([
      'nperf speed test',
      'nperf 5g',
      'nperf coverage map',
      'nperf là gì',
    ]);
    expect(parseSearchSuggestResponse(null, 'nperf')).toEqual([]);
  });

  it('fetches live suggestions with caching and builds search URLs for selected engine', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ['nperf', ['nperf speed test', 'nperf 5g']],
    } as Response);

    const first = await fetchRemoteOmniboxSuggestions({
      windowKey: 'win-1',
      query: 'nperf',
      engine: 'google',
      locale: 'vi',
    });
    expect(first.length).toBe(2);
    expect(first[0].kind).toBe('suggest');
    expect(first[0].title).toBe('nperf speed test');
    expect(first[0].url).toBe('https://www.google.com/search?q=nperf%20speed%20test');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second call hits 60s LRU cache without hitting network
    const second = await fetchRemoteOmniboxSuggestions({
      windowKey: 'win-1',
      query: 'nperf',
      engine: 'google',
      locale: 'vi',
    });
    expect(second.length).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
