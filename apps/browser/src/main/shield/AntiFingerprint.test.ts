import { describe, expect, it } from 'vitest';
import { buildAntiFingerprintScript, computeFarblingSeed } from './AntiFingerprint';

describe('AntiFingerprint (Brave Farbling & GPC)', () => {
  it('computes deterministic seeds per (sessionSalt, origin) and varies across origins/sessions', () => {
    const s1 = computeFarblingSeed('salt-a', 'https://example.com');
    const s2 = computeFarblingSeed('salt-a', 'https://example.com');
    const sOtherOrigin = computeFarblingSeed('salt-a', 'https://tracker.net');
    const sOtherSession = computeFarblingSeed('salt-b', 'https://example.com');

    expect(s1).toBe(s2);
    expect(s1).not.toBe(sOtherOrigin);
    expect(s1).not.toBe(sOtherSession);
  });

  it('generates syntactically valid main-world scripts for off, standard, and strict levels', () => {
    expect(
      buildAntiFingerprintScript({ level: 'off', gpcEnabled: false, sessionSalt: 's', origin: 'https://a.com' }),
    ).toBe('');

    const gpcOnly = buildAntiFingerprintScript({
      level: 'off',
      gpcEnabled: true,
      sessionSalt: 's',
      origin: 'https://a.com',
    });
    expect(gpcOnly).toContain('globalPrivacyControl');
    expect(gpcOnly).not.toContain('__minFarbleActive');
    expect(() => new Function(gpcOnly)).not.toThrow();

    const std = buildAntiFingerprintScript({
      level: 'standard',
      gpcEnabled: true,
      sessionSalt: 's',
      origin: 'https://a.com',
    });
    expect(std).toContain('__minFarbleActive');
    expect(std).toContain('hardwareConcurrency');
    expect(() => new Function(std)).not.toThrow();

    const strict = buildAntiFingerprintScript({
      level: 'strict',
      gpcEnabled: true,
      sessionSalt: 's',
      origin: 'https://a.com',
    });
    expect(strict).toContain('true');
    expect(() => new Function(strict)).not.toThrow();
  });
});
