import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decryptAesGcm,
  encryptAesGcm,
  generateStrongPassword,
  normalizeOrigin,
  parseChromePasswordsCsv,
} from './VaultCrypto';

describe('VaultCrypto', () => {
  it('encrypts and decrypts AES-256-GCM with AAD origin binding and rejects tampering', () => {
    const key = randomBytes(32);
    const aad = 'https://github.com|alice@example.com';
    const blob = encryptAesGcm('Sup3r$ecret!Pass', key, aad);

    expect(decryptAesGcm(blob, key, aad)).toBe('Sup3r$ecret!Pass');
    // Transplanting ciphertext to another origin AAD must fail authentication
    expect(() => decryptAesGcm(blob, key, 'https://evil.com|alice@example.com')).toThrow();
    // Wrong key must fail authentication
    expect(() => decryptAesGcm(blob, randomBytes(32), aad)).toThrow();
  });

  it('generates high-entropy passwords containing all character classes', () => {
    const pw = generateStrongPassword(20);
    expect(pw.length).toBe(20);
    expect(/[a-z]/.test(pw)).toBe(true);
    expect(/[A-Z]/.test(pw)).toBe(true);
    expect(/[0-9]/.test(pw)).toBe(true);
    expect(/[!@#$%^&*\-_=+?]/.test(pw)).toBe(true);
  });

  it('normalizes exact HTTP/HTTPS origins strictly', () => {
    expect(normalizeOrigin('https://github.com/login?next=/home')).toBe('https://github.com');
    expect(normalizeOrigin('http://localhost:3000/auth')).toBe('http://localhost:3000');
    expect(normalizeOrigin('javascript:alert(1)')).toBeNull();
  });

  it('parses Chrome/Edge RFC-4180 password CSV including commas and escaped quotes', () => {
    const csv = [
      'name,url,username,password,note',
      'GitHub,https://github.com/session,alice,"p@ss,with""quotes""",Work account',
      'Linear,https://linear.app/login,bob,simple123,',
    ].join('\r\n');

    const rows = parseChromePasswordsCsv(csv);
    expect(rows).toEqual([
      {
        title: 'GitHub',
        origin: 'https://github.com',
        username: 'alice',
        password: 'p@ss,with"quotes"',
        notes: 'Work account',
      },
      {
        title: 'Linear',
        origin: 'https://linear.app',
        username: 'bob',
        password: 'simple123',
        notes: '',
      },
    ]);
  });
});
