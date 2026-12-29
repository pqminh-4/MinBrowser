import { spawn } from 'node:child_process';
import { createHash, timingSafeEqual, verify } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { app } from 'electron';
import type { OtaPlatformAsset, OtaReleaseManifest, UpdateState } from '@minbrowser/shared';

/**
 * MinStudio Release Ed25519 Public Key (SPKI PEM).
 * Override in CI / self-hosted builds via `MINBROWSER_OTA_PUBLIC_KEY_PEM`.
 * Generate a release keypair with `node scripts/sign-release-manifest.mjs --keygen`.
 */
export const DEFAULT_OTA_PUBLIC_KEY_PEM = [
  '-----BEGIN PUBLIC KEY-----',
  'MCowBQYDK2VwAyEAiAupIgAB0EzTvqjvgAIUxRdt/ViaxQdD/xensuUFR3k=',
  '-----END PUBLIC KEY-----',
].join('\n');

export const DEFAULT_UPDATE_MANIFEST_URL =
  'https://github.com/pqminh-4/MinBrowser/releases/latest/download/latest.json';

const MANIFEST_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 180_000;

export function buildOtaCanonicalPayload(version: string, url: string, sha256: string): string {
  return `minbrowser-ota-v1\n${version.trim()}\n${url.trim()}\n${sha256.trim().toLowerCase()}`;
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) => {
    const clean = v.trim().replace(/^v/i, '');
    const [main, pre = ''] = clean.split('-', 2);
    const parts = main.split('.').map((p) => Number.parseInt(p, 10) || 0);
    return { major: parts[0] ?? 0, minor: parts[1] ?? 0, patch: parts[2] ?? 0, pre };
  };
  const pa = parse(a);
  const pb = parse(b);
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  if (pa.pre === pb.pre) return 0;
  return pa.pre > pb.pre ? 1 : -1;
}

export function isTrustedHttpsUpdateUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function verifyOtaAssetSignature(
  version: string,
  asset: OtaPlatformAsset,
  publicKeyPem: string = DEFAULT_OTA_PUBLIC_KEY_PEM,
): boolean {
  if (!version || !asset?.url || !asset?.sha256 || !asset?.signature) return false;
  if (!isTrustedHttpsUpdateUrl(asset.url)) return false;
  if (!/^[a-f0-9]{64}$/i.test(asset.sha256.trim())) return false;
  try {
    const payload = Buffer.from(buildOtaCanonicalPayload(version, asset.url, asset.sha256), 'utf-8');
    const sigBuf = Buffer.from(asset.signature.trim(), 'base64');
    if (sigBuf.length !== 64) return false;
    return verify(null, payload, publicKeyPem, sigBuf);
  } catch {
    return false;
  }
}

export function verifyFileSha256(filePath: string, expectedHex: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!existsSync(filePath) || !/^[a-f0-9]{64}$/i.test(expectedHex.trim())) {
      resolve(false);
      return;
    }
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', () => resolve(false));
    stream.on('end', () => {
      try {
        const actual = Buffer.from(hash.digest('hex').toLowerCase(), 'hex');
        const expected = Buffer.from(expectedHex.trim().toLowerCase(), 'hex');
        resolve(actual.length === expected.length && timingSafeEqual(actual, expected));
      } catch {
        resolve(false);
      }
    });
  });
}

export class UpdateManager {
  private readonly updatesDir: string;
  private readonly manifestUrl: string;
  private readonly publicKeyPem: string;
  private readonly isPortable: boolean;
  private readonly onStateChanged: (state: UpdateState) => void;

  private state: UpdateState;
  private pendingAsset: OtaPlatformAsset | null = null;
  private pendingVersion: string | null = null;
  private startupTimer: NodeJS.Timeout | null = null;

  constructor(options: {
    dataDir: string;
    currentVersion?: string;
    manifestUrl?: string;
    publicKeyPem?: string;
    isPortable?: boolean;
    onStateChanged: (state: UpdateState) => void;
  }) {
    this.updatesDir = join(options.dataDir, 'updates');
    this.manifestUrl =
      options.manifestUrl || process.env.MINBROWSER_UPDATE_MANIFEST_URL || DEFAULT_UPDATE_MANIFEST_URL;
    this.publicKeyPem =
      options.publicKeyPem || process.env.MINBROWSER_OTA_PUBLIC_KEY_PEM || DEFAULT_OTA_PUBLIC_KEY_PEM;
    this.isPortable = Boolean(options.isPortable ?? process.env.PORTABLE_EXECUTABLE_DIR);
    this.onStateChanged = options.onStateChanged;

    this.state = {
      status: 'idle',
      currentVersion: options.currentVersion || app.getVersion(),
      latestVersion: null,
      releaseNotes: '',
      pubDate: null,
      progressPercent: 0,
      downloadPath: null,
      verifiedEd25519: false,
      isPortable: this.isPortable,
      error: null,
      checkedAt: null,
    };
  }

  public getState(): UpdateState {
    return { ...this.state };
  }

  private emit(patch: Partial<UpdateState>): UpdateState {
    this.state = { ...this.state, ...patch };
    this.onStateChanged(this.getState());
    return this.getState();
  }

  public scheduleBackgroundCheck(delayMs = 30_000): void {
    if (this.startupTimer) clearTimeout(this.startupTimer);
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.checkForUpdates({ silentOnError: true });
    }, delayMs);
  }

  public async checkForUpdates(opts?: { silentOnError?: boolean }): Promise<UpdateState> {
    if (this.state.status === 'checking' || this.state.status === 'downloading') {
      return this.getState();
    }
    if (!isTrustedHttpsUpdateUrl(this.manifestUrl)) {
      return this.emit({ status: 'error', error: 'Update manifest URL must use HTTPS', checkedAt: Date.now() });
    }

    this.emit({ status: 'checking', error: null });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), MANIFEST_TIMEOUT_MS);
    try {
      const res = await fetch(this.manifestUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': `MinBrowser/${this.state.currentVersion} OTAUpdater`,
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const manifest = (await res.json()) as OtaReleaseManifest;
      if (!manifest?.version || !manifest.platforms) {
        throw new Error('Malformed latest.json manifest');
      }

      const platformKey = this.isPortable ? 'windows-x86_64-portable' : 'windows-x86_64';
      const asset = manifest.platforms[platformKey] ?? manifest.platforms['windows-x86_64'];
      if (!asset) {
        throw new Error(`No Windows release asset found for ${platformKey}`);
      }

      const sigValid = verifyOtaAssetSignature(manifest.version, asset, this.publicKeyPem);
      if (!sigValid) {
        throw new Error('Ed25519 signature verification failed for latest.json');
      }

      const cmp = compareSemver(manifest.version, this.state.currentVersion);
      if (cmp <= 0) {
        this.pendingAsset = null;
        this.pendingVersion = null;
        return this.emit({
          status: 'up-to-date',
          latestVersion: manifest.version,
          releaseNotes: manifest.notes || '',
          pubDate: manifest.pubDate || null,
          verifiedEd25519: true,
          error: null,
          checkedAt: Date.now(),
        });
      }

      this.pendingAsset = asset;
      this.pendingVersion = manifest.version;
      return this.emit({
        status: 'available',
        latestVersion: manifest.version,
        releaseNotes: manifest.notes || '',
        pubDate: manifest.pubDate || null,
        verifiedEd25519: true,
        progressPercent: 0,
        downloadPath: null,
        error: null,
        checkedAt: Date.now(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (opts?.silentOnError) {
        return this.emit({ status: 'idle', error: null, checkedAt: Date.now() });
      }
      return this.emit({ status: 'error', error: msg, checkedAt: Date.now() });
    } finally {
      clearTimeout(timer);
    }
  }

  public async downloadUpdate(): Promise<UpdateState> {
    if (!this.pendingAsset || !this.pendingVersion) {
      return this.emit({ status: 'error', error: 'No verified update available to download' });
    }
    if (this.state.status === 'downloading') return this.getState();

    const asset = this.pendingAsset;
    const version = this.pendingVersion;
    if (!verifyOtaAssetSignature(version, asset, this.publicKeyPem)) {
      return this.emit({ status: 'error', error: 'Ed25519 signature re-verification failed' });
    }

    mkdirSync(this.updatesDir, { recursive: true });
    const safeName = basename(new URL(asset.url).pathname).replace(/[^a-zA-Z0-9._-]+/g, '_') || `MinBrowser-${version}.exe`;
    const targetPath = join(this.updatesDir, safeName);
    const tmpPath = `${targetPath}.part`;

    this.emit({ status: 'downloading', progressPercent: 0, error: null });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
    try {
      const res = await fetch(asset.url, {
        signal: controller.signal,
        headers: { 'User-Agent': `MinBrowser/${this.state.currentVersion} OTAUpdater` },
      });
      if (!res.ok || !res.body) {
        throw new Error(`Download HTTP ${res.status}`);
      }

      const total = Number(res.headers.get('content-length') || asset.sizeBytes || 0);
      let received = 0;
      let lastPct = -1;

      const writer = createWriteStream(tmpPath);
      const reader = res.body.getReader();

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            received += value.byteLength;
            writer.write(Buffer.from(value));
            if (total > 0) {
              const pct = Math.min(99, Math.round((received / total) * 100));
              if (pct !== lastPct) {
                lastPct = pct;
                this.emit({ progressPercent: pct });
              }
            }
          }
        }
      } finally {
        await new Promise<void>((resolve) => writer.end(resolve));
      }

      const shaOk = await verifyFileSha256(tmpPath, asset.sha256);
      if (!shaOk) {
        rmSync(tmpPath, { force: true });
        throw new Error('SHA-256 checksum mismatch after download');
      }

      if (existsSync(targetPath)) {
        rmSync(targetPath, { force: true });
      }
      // Atomic move after both Ed25519 manifest + SHA-256 payload checks pass
      const { renameSync } = await import('node:fs');
      renameSync(tmpPath, targetPath);

      return this.emit({
        status: 'downloaded',
        progressPercent: 100,
        downloadPath: targetPath,
        verifiedEd25519: true,
        error: null,
      });
    } catch (err) {
      if (existsSync(tmpPath)) {
        try {
          rmSync(tmpPath, { force: true });
        } catch {
          // Ignore cleanup failure
        }
      }
      return this.emit({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  public installDownloadedUpdate(): boolean {
    if (this.state.status !== 'downloaded' || !this.state.downloadPath || !existsSync(this.state.downloadPath)) {
      return false;
    }
    try {
      const installerArgs = this.isPortable ? [] : ['/S'];
      const child = spawn(this.state.downloadPath, installerArgs, {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      app.quit();
      return true;
    } catch (err) {
      this.emit({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  }

  public dispose(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
  }
}
