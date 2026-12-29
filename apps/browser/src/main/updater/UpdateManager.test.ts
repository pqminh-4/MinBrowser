import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getVersion: vi.fn(() => '0.1.0'), quit: vi.fn() },
}));

import {
  buildOtaCanonicalPayload,
  compareSemver,
  isTrustedHttpsUpdateUrl,
  UpdateManager,
  verifyFileSha256,
  verifyOtaAssetSignature,
} from './UpdateManager';

describe('UpdateManager Ed25519 + SHA-256 OTA verification (P0-05)', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('compares semver accurately including prerelease tags and rejects non-HTTPS URLs', () => {
    expect(compareSemver('0.2.0', '0.1.0')).toBe(1);
    expect(compareSemver('0.1.0', '0.1.0')).toBe(0);
    expect(compareSemver('0.1.0', '0.2.0')).toBe(-1);
    expect(compareSemver('1.0.0', '1.0.0-beta.1')).toBe(1);
    expect(isTrustedHttpsUpdateUrl('https://github.com/MinStudio/MinBrowser/releases/latest/download/latest.json')).toBe(true);
    expect(isTrustedHttpsUpdateUrl('http://evil.example/latest.json')).toBe(false);
    expect(isTrustedHttpsUpdateUrl('file:///C:/evil.exe')).toBe(false);
  });

  it('verifies valid Ed25519 signatures and rejects tampered URL, hash, or version', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

    const version = '0.2.0';
    const url = 'https://github.com/MinStudio/MinBrowser/releases/download/v0.2.0/MinBrowser-Setup-0.2.0.exe';
    const sha256 = createHash('sha256').update('fake-installer-binary').digest('hex');
    const payload = Buffer.from(buildOtaCanonicalPayload(version, url, sha256), 'utf-8');
    const signature = sign(null, payload, privateKey).toString('base64');

    expect(verifyOtaAssetSignature(version, { url, sha256, signature }, pubPem)).toBe(true);
    // Tamper version -> reject
    expect(verifyOtaAssetSignature('0.2.1', { url, sha256, signature }, pubPem)).toBe(false);
    // Tamper URL -> reject
    expect(verifyOtaAssetSignature(version, { url: 'https://evil.example/a.exe', sha256, signature }, pubPem)).toBe(false);
    // Tamper SHA-256 -> reject
    expect(verifyOtaAssetSignature(version, { url, sha256: '0'.repeat(64), signature }, pubPem)).toBe(false);
    // HTTP URL -> reject even if signed
    const httpPayload = Buffer.from(buildOtaCanonicalPayload(version, 'http://insecure.example/a.exe', sha256), 'utf-8');
    const httpSig = sign(null, httpPayload, privateKey).toString('base64');
    expect(verifyOtaAssetSignature(version, { url: 'http://insecure.example/a.exe', sha256, signature: httpSig }, pubPem)).toBe(false);
  });

  it('verifies file SHA-256 checksums and completes check + verified download end-to-end', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'min-ota-'));
    dirs.push(dir);

    const payloadBytes = Buffer.from('MinBrowser-0.2.0-installer-payload');
    const sha256 = createHash('sha256').update(payloadBytes).digest('hex');
    const tmpFile = join(dir, 'sample.bin');
    writeFileSync(tmpFile, payloadBytes);
    expect(await verifyFileSha256(tmpFile, sha256)).toBe(true);
    expect(await verifyFileSha256(tmpFile, 'f'.repeat(64))).toBe(false);

    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const assetUrl = 'https://releases.minstudio.dev/MinBrowser-Setup-0.2.0.exe';
    const sig = sign(
      null,
      Buffer.from(buildOtaCanonicalPayload('0.2.0', assetUrl, sha256), 'utf-8'),
      privateKey,
    ).toString('base64');

    const manifest = {
      version: '0.2.0',
      pubDate: '2026-12-30T00:00:00Z',
      notes: 'Security & performance update',
      platforms: {
        'windows-x86_64': {
          url: assetUrl,
          sha256,
          signature: sig,
          sizeBytes: payloadBytes.length,
        },
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (target: string) => {
        if (target.endsWith('latest.json')) {
          return new Response(JSON.stringify(manifest), { status: 200 });
        }
        return new Response(payloadBytes, {
          status: 200,
          headers: { 'content-length': String(payloadBytes.length) },
        });
      }),
    );

    const mgr = new UpdateManager({
      dataDir: dir,
      currentVersion: '0.1.0',
      manifestUrl: 'https://releases.minstudio.dev/latest.json',
      publicKeyPem: pubPem,
      isPortable: false,
      onStateChanged: () => {},
    });

    const checked = await mgr.checkForUpdates();
    expect(checked.status).toBe('available');
    expect(checked.latestVersion).toBe('0.2.0');
    expect(checked.verifiedEd25519).toBe(true);

    const downloaded = await mgr.downloadUpdate();
    expect(downloaded.status).toBe('downloaded');
    expect(downloaded.progressPercent).toBe(100);
    expect(downloaded.downloadPath).toBeTruthy();

    // Tampered payload download must be rejected by SHA-256 check
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(Buffer.from('CORRUPTED-BINARY'), { status: 200 })),
    );
    const failedMgr = new UpdateManager({
      dataDir: dir,
      currentVersion: '0.1.0',
      manifestUrl: 'https://releases.minstudio.dev/latest.json',
      publicKeyPem: pubPem,
      isPortable: false,
      onStateChanged: () => {},
    });
    // Seed check first with valid manifest, then corrupt download
    let call = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        call += 1;
        if (call === 1) return new Response(JSON.stringify(manifest), { status: 200 });
        return new Response(Buffer.from('TAMPERED-PAYLOAD'), { status: 200 });
      }),
    );
    await failedMgr.checkForUpdates();
    const badDownload = await failedMgr.downloadUpdate();
    expect(badDownload.status).toBe('error');
    expect(badDownload.error).toMatch(/SHA-256/i);

    mgr.dispose();
    failedMgr.dispose();
  });
});
