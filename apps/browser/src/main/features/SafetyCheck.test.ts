import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type ExtensionRecord } from '@minbrowser/shared';
import { runLocalSafetyCheck } from './SafetyCheck';

describe('runLocalSafetyCheck (Chrome Safety Check)', () => {
  it('reports 100/100 score when vault passwords, extensions, and shield settings are strong', () => {
    const report = runLocalSafetyCheck({
      vaultEntries: [
        { id: 'v1', origin: 'https://github.com', username: 'alice', password: 'Unique$StrongPassword#2026' },
        { id: 'v2', origin: 'https://linear.app', username: 'alice', password: 'Another!StrongPassword%991' },
      ],
      extensions: [],
      settings: DEFAULT_SETTINGS,
      locale: 'en',
    });

    expect(report.score).toBe(100);
    expect(report.weakPasswords).toEqual([]);
    expect(report.reusedPasswords).toEqual([]);
    expect(report.riskyExtensions).toEqual([]);
    expect(report.shieldIssues).toEqual([]);
  });

  it('detects weak passwords, reused passwords, high-privilege extensions, and disabled shield protections', () => {
    const riskyExt: ExtensionRecord = {
      id: 'ext-risk',
      electronId: null,
      name: 'Overprivileged Ext',
      version: '1.0',
      description: '',
      path: 'C:\\ext',
      enabled: true,
      allowFileAccess: true,
      allowInIncognito: true,
      manifestVersion: 3,
      permissions: ['cookies', 'debugger'],
      hostPermissions: ['<all_urls>'],
      iconDataUrl: null,
      popupPath: null,
      optionsPage: null,
      source: 'unpacked',
      installedAt: Date.now(),
    };

    const report = runLocalSafetyCheck({
      vaultEntries: [
        { id: 'v1', origin: 'https://a.example', username: 'u1', password: 'password' },
        { id: 'v2', origin: 'https://b.example', username: 'u2', password: 'password' },
      ],
      extensions: [riskyExt],
      settings: {
        ...DEFAULT_SETTINGS,
        shieldEnabled: false,
        shieldHttpsOnly: false,
        shieldFingerprintLevel: 'off',
      },
      locale: 'vi',
    });

    expect(report.weakPasswords.length).toBe(2);
    expect(report.reusedPasswords.length).toBe(2);
    expect(report.riskyExtensions.length).toBe(1);
    expect(report.riskyExtensions[0].reasons.length).toBeGreaterThanOrEqual(3);
    expect(report.shieldIssues.length).toBe(3);
    expect(report.score).toBeLessThan(65);
  });
});
