import {
  extractHostname,
  type BrowserSettings,
  type ExtensionRecord,
  type SafetyCheckReport,
} from '@minbrowser/shared';

const COMMON_WEAK_PASSWORDS = new Set([
  '123456',
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'qwerty',
  'abc123',
  'admin',
  'admin123',
  'letmein',
  'welcome',
  'iloveyou',
  '000000',
  '111111',
]);

export interface SafetyCheckInput {
  vaultEntries: Array<{ id: string; origin: string; username: string; password: string }>;
  extensions: ExtensionRecord[];
  settings: BrowserSettings;
  locale: 'vi' | 'en';
}

/**
 * 100% local Chrome-style Safety Check:
 * Audits Vault password strength & reuse, high-privilege Extensions, and Shield posture
 * without ever transmitting any user data over the network.
 */
export function runLocalSafetyCheck(input: SafetyCheckInput): SafetyCheckReport {
  const isVi = input.locale === 'vi';
  const weakPasswords: SafetyCheckReport['weakPasswords'] = [];
  const reusedPasswords: SafetyCheckReport['reusedPasswords'] = [];
  const riskyExtensions: SafetyCheckReport['riskyExtensions'] = [];
  const shieldIssues: string[] = [];

  // 1. Password strength & reuse check
  const pwGroups = new Map<string, Array<{ domain: string; username: string }>>();

  for (const entry of input.vaultEntries) {
    const domain = extractHostname(entry.origin);
    const pw = entry.password || '';
    const lower = pw.toLowerCase();

    let weakReason = '';
    if (COMMON_WEAK_PASSWORDS.has(lower)) {
      weakReason = isVi ? 'Mật khẩu quá phổ biến, dễ bị đoán' : 'Commonly guessed password';
    } else if (pw.length < 10) {
      weakReason = isVi ? `Quá ngắn (${pw.length} ký tự, nên >= 10)` : `Too short (${pw.length} chars, recommended >= 10)`;
    } else {
      const classes =
        (/[a-z]/.test(pw) ? 1 : 0) +
        (/[A-Z]/.test(pw) ? 1 : 0) +
        (/[0-9]/.test(pw) ? 1 : 0) +
        (/[^a-zA-Z0-9]/.test(pw) ? 1 : 0);
      if (classes < 3) {
        weakReason = isVi
          ? 'Thiếu đa dạng ký tự (chữ hoa/thường/số/ký tự đặc biệt)'
          : 'Low character variety (mix upper, lower, digits, symbols)';
      }
    }

    if (weakReason) {
      weakPasswords.push({ id: entry.id, domain, username: entry.username, reason: weakReason });
    }

    if (pw) {
      const list = pwGroups.get(pw) ?? [];
      list.push({ domain, username: entry.username });
      pwGroups.set(pw, list);
    }
  }

  for (const group of pwGroups.values()) {
    if (group.length > 1) {
      for (const item of group) {
        reusedPasswords.push({ domain: item.domain, username: item.username, reuseCount: group.length });
      }
    }
  }

  // 2. High-privilege Extensions audit
  const HIGH_RISK_PERMS = new Set(['<all_urls>', 'cookies', 'webRequest', 'webRequestBlocking', 'debugger', 'nativeMessaging']);
  for (const ext of input.extensions) {
    if (!ext.enabled) continue;
    const reasons: string[] = [];
    if (ext.allowFileAccess) {
      reasons.push(isVi ? 'Có quyền truy cập tệp cục bộ (file://)' : 'Has local file:// URL access');
    }
    if (ext.allowInIncognito) {
      reasons.push(isVi ? 'Đang chạy cả trong chế độ Ẩn danh' : 'Enabled inside Incognito windows');
    }
    const broadHosts = ext.hostPermissions.filter((h) => h === '<all_urls>' || h === '*://*/*' || h === 'https://*/*');
    if (broadHosts.length > 0) {
      reasons.push(isVi ? 'Đọc/sửa dữ liệu trên mọi trang web' : 'Broad access to all websites');
    }
    const sensitivePerms = ext.permissions.filter((p) => HIGH_RISK_PERMS.has(p));
    if (sensitivePerms.length > 0) {
      reasons.push(
        isVi
          ? `Quyền nhạy cảm: ${sensitivePerms.join(', ')}`
          : `Sensitive permissions: ${sensitivePerms.join(', ')}`,
      );
    }
    if (reasons.length > 0) {
      riskyExtensions.push({ id: ext.id, name: ext.name, reasons });
    }
  }

  // 3. Shield posture check
  if (!input.settings.shieldEnabled) {
    shieldIssues.push(
      isVi ? 'Lá chắn chặn quảng cáo & tracker toàn cục đang tắt' : 'Global adblock & tracker Shield is disabled',
    );
  }
  if (!input.settings.shieldHttpsOnly) {
    shieldIssues.push(
      isVi ? 'Chế độ ưu tiên HTTPS-Only đang tắt' : 'HTTPS-Only upgrade mode is disabled',
    );
  }
  if (input.settings.shieldFingerprintLevel === 'off') {
    shieldIssues.push(
      isVi ? 'Chống dấu vân tay (Anti-Fingerprinting) đang tắt' : 'Anti-Fingerprinting protection is disabled',
    );
  }

  let score = 100;
  score -= Math.min(35, weakPasswords.length * 8);
  score -= Math.min(25, Math.floor(reusedPasswords.length / 2) * 8);
  score -= Math.min(20, riskyExtensions.length * 7);
  score -= Math.min(25, shieldIssues.length * 10);

  return {
    checkedAt: Date.now(),
    score: Math.max(10, score),
    weakPasswords,
    reusedPasswords,
    riskyExtensions,
    shieldIssues,
    totalVaultCount: input.vaultEntries.length,
    totalExtensionsCount: input.extensions.length,
  };
}
