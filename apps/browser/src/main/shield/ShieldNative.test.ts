import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { BUILTIN_BASELINE_RULES } from './FilterLists';

const require = createRequire(import.meta.url);

describe('adblock-native Rust N-API integration', () => {
  it('loads compiled .node binary, blocks global & ABPVN ads, and serializes FlatBuffers', () => {
    const native = require('@minbrowser/adblock-native') as {
      MinAdblockEngine: {
        fromRules(rules: string[]): {
          serialize(): Buffer;
          checkNetwork(url: string, sourceUrl: string, requestType: string): { matched: boolean };
          getCosmeticResources(url: string): { hideSelectors: string[] };
        };
        fromSerialized(buf: Buffer): {
          checkNetwork(url: string, sourceUrl: string, requestType: string): { matched: boolean };
        };
      };
      stripTrackingUrl(url: string): string | null;
    };

    const engine = native.MinAdblockEngine.fromRules(BUILTIN_BASELINE_RULES);

    // Global & Vietnamese ABPVN ad blocking
    expect(
      engine.checkNetwork(
        'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',
        'https://vnexpress.net/',
        'script',
      ).matched,
    ).toBe(true);
    expect(
      engine.checkNetwork('https://media1.admicro.vn/core/adm_tracking.js', 'https://dantri.com.vn/', 'script').matched,
    ).toBe(true);
    expect(
      engine.checkNetwork('https://github.com/assets/app.js', 'https://github.com/', 'script').matched,
    ).toBe(false);

    // Cosmetic selectors on YouTube & VnExpress
    const ytCos = engine.getCosmeticResources('https://www.youtube.com/watch?v=test');
    expect(ytCos.hideSelectors.length).toBeGreaterThan(0);

    // FlatBuffers serialization roundtrip
    const snapshot = engine.serialize();
    expect(snapshot.byteLength).toBeGreaterThan(64);
    const restored = native.MinAdblockEngine.fromSerialized(snapshot);
    expect(
      restored.checkNetwork('https://doubleclick.net/instream/ad_status.js', 'https://youtube.com/', 'script').matched,
    ).toBe(true);

    // Rust URL tracker cleaner
    expect(
      native.stripTrackingUrl('https://vnexpress.net/bai-viet?id=1&utm_source=fb&fbclid=xyz'),
    ).toBe('https://vnexpress.net/bai-viet?id=1');
  });
});
