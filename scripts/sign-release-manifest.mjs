#!/usr/bin/env node
/**
 * MinBrowser OTA Release Signing Utility (Ed25519 + SHA-256)
 *
 * Usage:
 *   1. Generate a new Ed25519 keypair:
 *        node scripts/sign-release-manifest.mjs --keygen
 *   2. Sign a release build and emit `release/latest.json`:
 *        $env:MINBROWSER_OTA_PRIVATE_KEY = (Get-Content -Raw ota-private.pem)
 *        node scripts/sign-release-manifest.mjs \
 *          --version 0.1.0 \
 *          --setup "release/MinBrowser Setup 0.1.0.exe" \
 *          --setup-url "https://github.com/pqminh-4/MinBrowser/releases/download/v0.1.0/MinBrowser.Setup.0.1.0.exe" \
 *          --portable "release/MinBrowser-0.1.0-Portable.exe" \
 *          --portable-url "https://github.com/pqminh-4/MinBrowser/releases/download/v0.1.0/MinBrowser-0.1.0-Portable.exe" \
 *          --notes "Release notes..." \
 *          --out "release/latest.json"
 */
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      out[key] = true;
    } else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function sha256File(filePath) {
  const buf = readFileSync(filePath);
  return createHash('sha256').update(buf).digest('hex').toLowerCase();
}

function buildCanonical(version, url, sha256) {
  return `minbrowser-ota-v1\n${version.trim()}\n${url.trim()}\n${sha256.trim().toLowerCase()}`;
}

function signAsset(version, filePath, url, privateKeyPem) {
  const abs = resolve(filePath);
  if (!existsSync(abs)) {
    throw new Error(`Release artifact not found: ${abs}`);
  }
  const sha256 = sha256File(abs);
  const sizeBytes = statSync(abs).size;
  const canonical = buildCanonical(version, url, sha256);
  const signature = sign(null, Buffer.from(canonical, 'utf-8'), privateKeyPem).toString('base64');
  return { url, sha256, signature, sizeBytes };
}

const args = parseArgs(process.argv.slice(2));

if (args.keygen) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  console.log('=== PUBLIC KEY (Embed in UpdateManager.ts DEFAULT_OTA_PUBLIC_KEY_PEM) ===');
  console.log(pubPem.trim());
  console.log('\n=== PRIVATE KEY (Keep secret! Store in CI secret MINBROWSER_OTA_PRIVATE_KEY) ===');
  console.log(privPem.trim());
  process.exit(0);
}

const version = String(args.version || '').trim();
const setupFile = args.setup ? String(args.setup) : '';
const setupUrl = args['setup-url'] ? String(args['setup-url']) : '';
const portableFile = args.portable ? String(args.portable) : '';
const portableUrl = args['portable-url'] ? String(args['portable-url']) : '';
const notes = String(args.notes || `MinBrowser v${version}`);
const outPath = resolve(String(args.out || 'release/latest.json'));
const privateKeyPem =
  (args['private-key-file'] ? readFileSync(resolve(String(args['private-key-file'])), 'utf-8') : '') ||
  process.env.MINBROWSER_OTA_PRIVATE_KEY ||
  '';

if (!version || !setupFile || !setupUrl) {
  console.error('Missing required arguments: --version, --setup, --setup-url');
  process.exit(1);
}
if (!privateKeyPem.includes('BEGIN PRIVATE KEY')) {
  console.error('Missing Ed25519 private key via MINBROWSER_OTA_PRIVATE_KEY or --private-key-file');
  process.exit(1);
}

const platforms = {
  'windows-x86_64': signAsset(version, setupFile, setupUrl, privateKeyPem),
};
if (portableFile && portableUrl) {
  platforms['windows-x86_64-portable'] = signAsset(version, portableFile, portableUrl, privateKeyPem);
}

const manifest = {
  version,
  pubDate: new Date().toISOString(),
  notes,
  platforms,
};

writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
console.log(`[MinBrowser OTA] Signed manifest written to ${outPath}`);
