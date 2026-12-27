import { createCipheriv, createDecipheriv, randomBytes, randomInt, scrypt, scryptSync } from 'node:crypto';

export interface EncryptedBlob {
  ciphertextB64: string;
  ivB64: string;
  authTagB64: string;
}

/**
 * Authenticated AES-256-GCM encryption bound to an AAD context string
 * (e.g., `origin|username`) so ciphertext cannot be transplanted across sites.
 */
export function encryptAesGcm(plaintext: string, key: Buffer, aad = ''): EncryptedBlob {
  if (key.byteLength !== 32) {
    throw new Error('AES-256-GCM requires a 32-byte key');
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  if (aad) {
    cipher.setAAD(Buffer.from(aad, 'utf-8'));
  }
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf-8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertextB64: encrypted.toString('base64'),
    ivB64: iv.toString('base64'),
    authTagB64: authTag.toString('base64'),
  };
}

export function decryptAesGcm(blob: EncryptedBlob, key: Buffer, aad = ''): string {
  if (key.byteLength !== 32) {
    throw new Error('AES-256-GCM requires a 32-byte key');
  }
  const iv = Buffer.from(blob.ivB64, 'base64');
  const authTag = Buffer.from(blob.authTagB64, 'base64');
  const ciphertext = Buffer.from(blob.ciphertextB64, 'base64');

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  if (aad) {
    decipher.setAAD(Buffer.from(aad, 'utf-8'));
  }
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plain.toString('utf-8');
}

export function deriveKeyFromPassphrase(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function deriveKeyFromPassphraseAsync(passphrase: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(passphrase, salt, 32, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export function normalizeOrigin(rawUrl: string): string | null {
  try {
    const trimmed = rawUrl.trim();
    if (!trimmed || /\s/.test(trimmed)) return null;
    const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!u.hostname || (!u.hostname.includes('.') && u.hostname !== 'localhost')) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export interface PasswordGeneratorOptions {
  length?: number;
  uppercase?: boolean;
  digits?: boolean;
  symbols?: boolean;
}

export function generateStrongPassword(lengthOrOpts: number | PasswordGeneratorOptions = 20): string {
  const opts: PasswordGeneratorOptions =
    typeof lengthOrOpts === 'number' ? { length: lengthOrOpts } : lengthOrOpts;
  const safeLen = Math.max(8, Math.min(64, opts.length ?? 20));
  const useUpper = opts.uppercase !== false;
  const useDigits = opts.digits !== false;
  const useSymbols = opts.symbols !== false;

  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_=+?';

  const required: string[] = [lower[randomInt(lower.length)]];
  let pool = lower;
  if (useUpper) {
    required.push(upper[randomInt(upper.length)]);
    pool += upper;
  }
  if (useDigits) {
    required.push(digits[randomInt(digits.length)]);
    pool += digits;
  }
  if (useSymbols) {
    required.push(symbols[randomInt(symbols.length)]);
    pool += symbols;
  }

  const chars = [...required];
  while (chars.length < safeLen) {
    chars.push(pool[randomInt(pool.length)]);
  }
  // Fisher-Yates shuffle using CSPRNG randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export interface ParsedCsvCredential {
  title: string;
  origin: string;
  username: string;
  password: string;
  notes: string;
}

/**
 * RFC-4180 compliant Chrome / Edge / Brave password CSV parser.
 * Handles quoted commas, escaped quotes `""`, and multiline notes.
 */
export function parseChromePasswordsCsv(csvText: string): ParsedCsvCredential[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const clean = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const idxName = headers.indexOf('name');
  const idxUrl = headers.indexOf('url');
  const idxUser = headers.indexOf('username');
  const idxPass = headers.indexOf('password');
  const idxNote = headers.indexOf('note');

  if (idxUrl === -1 || idxPass === -1) return [];

  const result: ParsedCsvCredential[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const rawUrl = (cols[idxUrl] ?? '').trim();
    const password = cols[idxPass] ?? '';
    const username = (idxUser >= 0 ? cols[idxUser] : '')?.trim() ?? '';
    if (!rawUrl || !password) continue;

    const origin = normalizeOrigin(rawUrl);
    if (!origin) continue;

    const title =
      (idxName >= 0 ? cols[idxName]?.trim() : '') ||
      new URL(origin).hostname.replace(/^www\./, '');
    const notes = idxNote >= 0 ? (cols[idxNote] ?? '').trim() : '';

    result.push({ title, origin, username, password, notes });
  }
  return result;
}
