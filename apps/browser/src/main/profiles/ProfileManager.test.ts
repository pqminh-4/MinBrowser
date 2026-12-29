import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseStartupFlags, ProfileManager } from './ProfileManager';

describe('ProfileManager & parseStartupFlags (Separate OS Process Multi-Profile)', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('parses --profile-id, --user-data-dir, --min-root-data-dir, --guest, --app, --app-b64, and initial URL flags cleanly', () => {
    expect(
      parseStartupFlags([
        'MinBrowser.exe',
        '--profile-id=prof-work',
        '--user-data-dir=C:\\Profiles\\work',
        '--min-root-data-dir=C:\\RootData',
        'https://github.com',
      ]),
    ).toEqual({
      profileId: 'prof-work',
      userDataDir: 'C:\\Profiles\\work',
      rootDataDir: 'C:\\RootData',
      isGuest: false,
      appUrl: null,
      initialUrl: 'https://github.com',
    });

    expect(
      parseStartupFlags(['MinBrowser.exe', '--guest', '--user-data-dir=C:\\Temp\\g1']),
    ).toEqual({
      profileId: 'guest',
      userDataDir: 'C:\\Temp\\g1',
      rootDataDir: null,
      isGuest: true,
      appUrl: null,
      initialUrl: null,
    });

    expect(
      parseStartupFlags(['MinBrowser.exe', '--app=https://linear.app']),
    ).toEqual({
      profileId: 'default',
      userDataDir: null,
      rootDataDir: null,
      isGuest: false,
      appUrl: 'https://linear.app/',
      initialUrl: null,
    });

    // Safe Base64URL --app-b64 decoding (P1-08)
    const encoded = Buffer.from('https://app.example.com/?a=1&b=2#sec', 'utf-8').toString('base64url');
    expect(parseStartupFlags(['MinBrowser.exe', `--app-b64=${encoded}`]).appUrl).toBe(
      'https://app.example.com/?a=1&b=2#sec',
    );
    // Reject non-http(s) --app-b64 payloads
    const badEncoded = Buffer.from('javascript:alert(1)', 'utf-8').toString('base64url');
    expect(parseStartupFlags(['MinBrowser.exe', `--app-b64=${badEncoded}`]).appUrl).toBeNull();
  });

  it('creates, updates, and deletes isolated profile directories while protecting default and active profiles', () => {
    const parent = mkdtempSync(join(tmpdir(), 'min-prof-root-'));
    const rootUserData = join(parent, 'MinBrowser');
    dirs.push(parent);

    const pm = new ProfileManager(rootUserData, 'default', false);
    expect(pm.listProfiles().length).toBe(1);
    expect(pm.getCurrentProfile().id).toBe('default');

    // Cannot delete default profile
    expect(pm.deleteProfile('default')).toBe(false);

    // Create a work profile -> isolated directory under MinBrowser-Profiles/
    const work = pm.createProfile({ name: 'Work', avatarColor: '#8FA896' });
    expect(existsSync(work.dataDir)).toBe(true);
    expect(work.dataDir).toContain('MinBrowser-Profiles');
    expect(pm.listProfiles().length).toBe(2);

    // Rename work profile
    const renamed = pm.updateProfile(work.id, { name: 'Engineering' });
    expect(renamed?.name).toBe('Engineering');

    // Delete non-active profile cleans up registry and directory
    expect(pm.deleteProfile(work.id)).toBe(true);
    expect(pm.listProfiles().length).toBe(1);
    expect(existsSync(work.dataDir)).toBe(false);
  });
});
