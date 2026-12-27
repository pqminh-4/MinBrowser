import * as electron from 'electron';
import type { WidevineStatus } from '@minbrowser/shared';

interface CastlabsComponentsApi {
  whenReady(): Promise<void>;
  status(): Record<string, { version?: string; status?: string }>;
}

/**
 * Coordinates Widevine CDM initialization when running on Castlabs Electron for
 * Content Security (ECS), while degrading cleanly on stock Electron builds.
 */
export class WidevineManager {
  private status: WidevineStatus = {
    supported: false,
    ready: false,
    version: null,
    statusText: 'Stock Electron (Widevine CDM inactive)',
  };

  public getStatus(): WidevineStatus {
    return this.status;
  }

  public async initialize(): Promise<WidevineStatus> {
    const components = (electron as unknown as { components?: CastlabsComponentsApi }).components;
    if (!components || typeof components.whenReady !== 'function') {
      this.status = {
        supported: false,
        ready: false,
        version: null,
        statusText: 'Stock Electron — run `pnpm drm:castlabs` to enable Castlabs ECS Widevine CDM',
      };
      return this.status;
    }

    try {
      await components.whenReady();
      const map = components.status?.() ?? {};
      const entry = Object.entries(map).find(([k]) => k.toLowerCase().includes('widevine'));
      const version = entry?.[1]?.version ?? 'installed';
      this.status = {
        supported: true,
        ready: true,
        version,
        statusText: `Widevine CDM ${version} ready`,
      };
    } catch (err) {
      this.status = {
        supported: true,
        ready: false,
        version: null,
        statusText: `Widevine init error: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    return this.status;
  }
}
