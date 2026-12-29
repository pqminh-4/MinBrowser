import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import type { ProfileRecord } from '@minbrowser/shared';

const REGISTRY_FILENAME = 'profiles-registry.json';

interface ProfilesRegistryFile {
  version: 1;
  profiles: ProfileRecord[];
}

export interface ParsedStartupFlags {
  profileId: string;
  userDataDir: string | null;
  rootDataDir: string | null;
  isGuest: boolean;
  appUrl: string | null;
  initialUrl: string | null;
}

function parseSafeHttpUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Parses CLI startup arguments BEFORE `app.requestSingleInstanceLock()` so each profile
 * or Guest window runs in its own fully isolated OS process & `--user-data-dir`.
 */
export function parseStartupFlags(argv: string[]): ParsedStartupFlags {
  let profileId = 'default';
  let userDataDir: string | null = null;
  let rootDataDir: string | null = null;
  let isGuest = false;
  let appUrl: string | null = null;
  let initialUrl: string | null = null;

  for (const arg of argv.slice(1)) {
    if (!arg) continue;
    if (arg === '--guest') {
      isGuest = true;
    } else if (arg.startsWith('--profile-id=')) {
      profileId = arg.slice('--profile-id='.length).trim() || 'default';
    } else if (arg.startsWith('--user-data-dir=')) {
      userDataDir = arg.slice('--user-data-dir='.length).replace(/^"|"$/g, '').trim() || null;
    } else if (arg.startsWith('--min-root-data-dir=')) {
      rootDataDir = arg.slice('--min-root-data-dir='.length).replace(/^"|"$/g, '').trim() || null;
    } else if (arg.startsWith('--app-b64=')) {
      const encoded = arg.slice('--app-b64='.length).replace(/^"|"$/g, '').trim();
      if (encoded) {
        try {
          const decoded = Buffer.from(encoded, 'base64url').toString('utf-8');
          const safe = parseSafeHttpUrl(decoded);
          if (safe) appUrl = safe;
        } catch {
          // Ignore invalid base64url payloads
        }
      }
    } else if (arg.startsWith('--app=')) {
      const candidate = arg.slice('--app='.length).replace(/^"|"$/g, '').trim();
      const safe = parseSafeHttpUrl(candidate);
      if (safe) appUrl = safe;
    } else if (!arg.startsWith('-') && /^(https?:\/\/|min:\/\/)/i.test(arg) && !initialUrl) {
      initialUrl = arg;
    }
  }

  if (isGuest) {
    profileId = 'guest';
  }

  return { profileId, userDataDir, rootDataDir, isGuest, appUrl, initialUrl };
}

/**
 * Manages Chrome-style Multi-Profile records stored in `<rootUserData>/profiles-registry.json`.
 * - `"default"` always points to `<rootUserData>` (preserving existing user data untouched).
 * - Additional profiles store isolated OS-level `userData` in `<rootParent>/MinBrowser-Profiles/<id>`.
 */
export class ProfileManager {
  private readonly rootUserDataDir: string;
  private readonly profilesParentDir: string;
  private readonly registryPath: string;
  public readonly currentProfileId: string;
  public readonly isGuest: boolean;

  constructor(rootUserDataDir: string, currentProfileId = 'default', isGuest = false) {
    this.rootUserDataDir = rootUserDataDir;
    this.profilesParentDir = join(dirname(rootUserDataDir), 'MinBrowser-Profiles');
    this.registryPath = join(rootUserDataDir, REGISTRY_FILENAME);
    this.currentProfileId = currentProfileId;
    this.isGuest = isGuest;
    mkdirSync(this.rootUserDataDir, { recursive: true });
    this.ensureDefaultProfile();
  }

  private readRegistry(): ProfilesRegistryFile {
    if (existsSync(this.registryPath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.registryPath, 'utf-8')) as ProfilesRegistryFile;
        if (Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
          return parsed;
        }
      } catch {
        // Fall through to recreate default registry
      }
    }
    return {
      version: 1,
      profiles: [
        {
          id: 'default',
          name: 'Default',
          avatarColor: '#7DA6B8',
          avatarIcon: 'user',
          dataDir: this.rootUserDataDir,
          isDefault: true,
          createdAt: Date.now(),
        },
      ],
    };
  }

  private writeRegistry(reg: ProfilesRegistryFile): void {
    mkdirSync(this.rootUserDataDir, { recursive: true });
    const tmp = `${this.registryPath}.tmp`;
    writeFileSync(tmp, JSON.stringify(reg, null, 2), 'utf-8');
    renameSync(tmp, this.registryPath);
  }

  private ensureDefaultProfile(): void {
    const reg = this.readRegistry();
    if (!reg.profiles.some((p) => p.id === 'default')) {
      reg.profiles.unshift({
        id: 'default',
        name: 'Default',
        avatarColor: '#7DA6B8',
        avatarIcon: 'user',
        dataDir: this.rootUserDataDir,
        isDefault: true,
        createdAt: Date.now(),
      });
    }
    this.writeRegistry(reg);
  }

  public listProfiles(): ProfileRecord[] {
    return this.readRegistry().profiles;
  }

  public getCurrentProfile(): ProfileRecord {
    if (this.isGuest) {
      return {
        id: 'guest',
        name: 'Guest',
        avatarColor: '#8E99A8',
        avatarIcon: 'user',
        dataDir: '',
        isDefault: false,
        createdAt: Date.now(),
      };
    }
    const all = this.listProfiles();
    return all.find((p) => p.id === this.currentProfileId) ?? all[0];
  }

  public createProfile(input: {
    name: string;
    avatarColor?: string;
    avatarIcon?: ProfileRecord['avatarIcon'];
  }): ProfileRecord {
    const reg = this.readRegistry();
    const id = `prof-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const dataDir = join(this.profilesParentDir, id);
    mkdirSync(dataDir, { recursive: true });

    const rec: ProfileRecord = {
      id,
      name: input.name.trim() || `Profile ${reg.profiles.length + 1}`,
      avatarColor: input.avatarColor || '#8FA896',
      avatarIcon: input.avatarIcon || 'user',
      dataDir,
      isDefault: false,
      createdAt: Date.now(),
    };
    reg.profiles.push(rec);
    this.writeRegistry(reg);
    return rec;
  }

  public updateProfile(
    id: string,
    patch: { name?: string; avatarColor?: string; avatarIcon?: ProfileRecord['avatarIcon'] },
  ): ProfileRecord | null {
    const reg = this.readRegistry();
    const target = reg.profiles.find((p) => p.id === id);
    if (!target) return null;
    if (patch.name !== undefined && patch.name.trim()) target.name = patch.name.trim();
    if (patch.avatarColor) target.avatarColor = patch.avatarColor;
    if (patch.avatarIcon) target.avatarIcon = patch.avatarIcon;
    this.writeRegistry(reg);
    return target;
  }

  public deleteProfile(id: string): boolean {
    if (id === 'default' || id === this.currentProfileId) return false;
    const reg = this.readRegistry();
    const target = reg.profiles.find((p) => p.id === id);
    if (!target || target.isDefault) return false;

    reg.profiles = reg.profiles.filter((p) => p.id !== id);
    this.writeRegistry(reg);

    // Clean up isolated profile folder if strictly inside MinBrowser-Profiles
    try {
      const resolvedParent = resolve(this.profilesParentDir);
      const resolvedTarget = resolve(target.dataDir);
      if (resolvedTarget.startsWith(resolvedParent + sep) && existsSync(resolvedTarget)) {
        rmSync(resolvedTarget, { recursive: true, force: true });
      }
    } catch {
      // Directory may be open in another running profile process
    }
    return true;
  }

  public launchProfileProcess(profileId: string, execPath: string, appPath: string, isPackaged: boolean): boolean {
    const profile = this.listProfiles().find((p) => p.id === profileId);
    if (!profile) return false;
    mkdirSync(profile.dataDir, { recursive: true });

    const baseArgs = isPackaged ? [] : [appPath];
    const args = [
      ...baseArgs,
      `--profile-id=${profile.id}`,
      `--min-root-data-dir=${this.rootUserDataDir}`,
      `--user-data-dir=${profile.dataDir}`,
    ];
    const child = spawn(execPath, args, { detached: true, stdio: 'ignore' });
    child.unref();
    return true;
  }

  public launchGuestProcess(execPath: string, appPath: string, isPackaged: boolean): boolean {
    const guestDir = join(tmpdir(), `minbrowser-guest-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    mkdirSync(guestDir, { recursive: true });

    const baseArgs = isPackaged ? [] : [appPath];
    const args = [
      ...baseArgs,
      '--guest',
      `--min-root-data-dir=${this.rootUserDataDir}`,
      `--user-data-dir=${guestDir}`,
    ];
    const child = spawn(execPath, args, { detached: true, stdio: 'ignore' });
    child.unref();
    return true;
  }
}
