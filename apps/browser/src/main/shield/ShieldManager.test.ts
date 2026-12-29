import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@minbrowser/shared';
import { MinDatabase } from '../storage/Database';
import { buildIsolatedCustomCss, isLocalOrLanHost, ShieldManager } from './ShieldManager';

describe('ShieldManager helpers & HTTPS-Only fallback', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('identifies local, loopback, IPv6 loopback, and RFC-1918 LAN hosts accurately', () => {
    expect(isLocalOrLanHost('localhost')).toBe(true);
    expect(isLocalOrLanHost('127.0.0.1')).toBe(true);
    expect(isLocalOrLanHost('[::1]')).toBe(true);
    expect(isLocalOrLanHost('::1')).toBe(true);
    expect(isLocalOrLanHost('nas.local')).toBe(true);
    expect(isLocalOrLanHost('192.168.1.1')).toBe(true);
    expect(isLocalOrLanHost('10.0.0.5')).toBe(true);
    expect(isLocalOrLanHost('172.16.0.1')).toBe(true);
    expect(isLocalOrLanHost('172.31.255.254')).toBe(true);

    // Public IPs outside RFC-1918 must NOT be treated as LAN
    expect(isLocalOrLanHost('172.15.0.1')).toBe(false);
    expect(isLocalOrLanHost('172.32.0.1')).toBe(false);
    expect(isLocalOrLanHost('example.com')).toBe(false);
    expect(isLocalOrLanHost('1.1.1.1')).toBe(false);
  });

  it('isolates custom CSS rules and drops CSS injection payloads', () => {
    const css = buildIsolatedCustomCss([
      '#ad-banner',
      '.popup-overlay',
      'body { background: red; }',
      '@import url(https://evil.com/x.css)',
      'div; color: red',
      '   ',
    ]);
    expect(css).toBe('#ad-banner { display: none !important; }\n.popup-overlay { display: none !important; }');
  });

  it('upgrades public HTTP URLs to HTTPS, skips LAN, and downgrades on TLS failure', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-shield-'));
    dirs.push(dir);
    const db = new MinDatabase(dir);
    const shield = new ShieldManager(
      dir,
      db,
      () => ({ ...DEFAULT_SETTINGS, shieldHttpsOnly: true }),
      () => {},
    );

    // LAN host is never upgraded
    expect(shield.shouldUpgradeToHttps('http://192.168.1.10/admin')).toBeNull();
    expect(shield.shouldUpgradeToHttps('http://localhost:3000/app')).toBeNull();

    // Public HTTP host upgrades to HTTPS
    expect(shield.shouldUpgradeToHttps('http://legacy.example.org/docs')).toBe(
      'https://legacy.example.org/docs',
    );

    // When TLS fails shortly after upgrade, fallback returns HTTP and remembers host
    expect(shield.tryHttpsUpgradeFallback('https://legacy.example.org/docs')).toBe(
      'http://legacy.example.org/docs',
    );
    expect(shield.shouldUpgradeToHttps('http://legacy.example.org/other')).toBeNull();

    shield.dispose();
    db.close();
  });

  it('strips UTM & click-id tracking parameters while leaving clean URLs intact', () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-shield-strip-'));
    dirs.push(dir);
    const db = new MinDatabase(dir);
    const shield = new ShieldManager(dir, db, () => DEFAULT_SETTINGS, () => {});

    const stripped = shield.stripUrl('https://example.com/article?id=42&utm_source=fb&fbclid=abc123');
    expect(stripped).toBe('https://example.com/article?id=42');
    expect(shield.stripUrl('https://example.com/article?id=42')).toBeNull();

    // P1-02 & P1-15 Per-site Shield & Script blocking RAM cache stays synced with DB
    expect(shield.isEnabledForDomain('trusted.example')).toBe(true);
    shield.toggleSiteShield('trusted.example');
    expect(shield.isEnabledForDomain('trusted.example')).toBe(false);
    expect(shield.isScriptsBlockedForDomain('untrusted.example')).toBe(false);
    shield.setSiteBlockScripts('untrusted.example', true);
    expect(shield.isScriptsBlockedForDomain('untrusted.example')).toBe(true);

    shield.dispose();
    db.close();
  });
});
