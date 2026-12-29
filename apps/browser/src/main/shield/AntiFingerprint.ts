import { createHash } from 'node:crypto';
import type { FingerprintProtectionLevel } from '@minbrowser/shared';

/**
 * Generates a deterministic 32-bit farbling seed per (sessionSalt, origin).
 * Same origin gets consistent values within one browser session (preventing UI/canvas breakage),
 * while cross-site trackers see different fingerprints on every domain & every session.
 */
export function computeFarblingSeed(sessionSalt: string, origin: string): number {
  const hash = createHash('sha256').update(`${sessionSalt}|${origin}`).digest();
  return hash.readUInt32LE(0) || 0x9e3779b9;
}

/**
 * Builds a main-world JavaScript script to execute at `document_start` via `webFrame.executeJavaScript`
 * (bypasses strict CSP & Trusted Types without touching DOM `<script>` nodes).
 */
export function buildAntiFingerprintScript(options: {
  level: FingerprintProtectionLevel;
  gpcEnabled: boolean;
  sessionSalt: string;
  origin: string;
}): string {
  const parts: string[] = [];

  if (options.gpcEnabled) {
    parts.push(`
      try {
        if (!('globalPrivacyControl' in navigator)) {
          Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', {
            get: () => true,
            configurable: true,
          });
        }
      } catch (_) {}
    `);
  }

  if (options.level !== 'off') {
    const seed = computeFarblingSeed(options.sessionSalt, options.origin);
    const isStrict = options.level === 'strict';
    parts.push(`
      (function(SEED, STRICT) {
        if (window.__minFarbleActive) return;
        Object.defineProperty(window, '__minFarbleActive', { value: true });

        // Fast Mulberry32 deterministic PRNG
        let state = SEED >>> 0;
        const nextRand = () => {
          state = (state + 0x6d2b79f5) | 0;
          let t = Math.imul(state ^ (state >>> 15), 1 | state);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const noiseDelta = (idx) => (((SEED ^ (idx * 2654435761)) >>> 0) % 3) - 1;

        // 1. Hardware Concurrency & Device Memory bucketing
        try {
          const hwBuckets = [4, 8];
          const chosenHw = hwBuckets[SEED % hwBuckets.length];
          Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', {
            get: () => chosenHw,
            configurable: true,
          });
          if ('deviceMemory' in Navigator.prototype) {
            const memBuckets = [4, 8];
            const chosenMem = memBuckets[(SEED >>> 3) % memBuckets.length];
            Object.defineProperty(Navigator.prototype, 'deviceMemory', {
              get: () => chosenMem,
              configurable: true,
            });
          }
        } catch (_) {}

        // 2. Canvas 2D subtle 1-bit deterministic farbling on readback APIs
        try {
          const origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
          CanvasRenderingContext2D.prototype.getImageData = function(sx, sy, sw, sh, settings) {
            const img = origGetImageData.call(this, sx, sy, sw, sh, settings);
            const d = img.data;
            if (d && d.length >= 16) {
              const step = Math.max(4, Math.floor(d.length / 64) * 4);
              for (let i = 0; i < d.length; i += step) {
                if (d[i + 3] > 0) {
                  d[i] = Math.max(0, Math.min(255, d[i] + noiseDelta(i)));
                }
              }
            }
            return img;
          };

          const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
          HTMLCanvasElement.prototype.toDataURL = function(...args) {
            let ctx = null;
            let origPx = null;
            let x = 0;
            let y = 0;
            try {
              ctx = this.getContext && this.getContext('2d');
              if (ctx && this.width > 8 && this.height > 8 && this.width <= 1024 && this.height <= 1024) {
                x = SEED % Math.max(1, this.width - 1);
                y = (SEED >>> 8) % Math.max(1, this.height - 1);
                origPx = origGetImageData.call(ctx, x, y, 1, 1);
                if (origPx.data[3] > 0) {
                  const noisy = new ImageData(new Uint8ClampedArray(origPx.data), 1, 1);
                  noisy.data[0] = Math.max(0, Math.min(255, noisy.data[0] + (SEED & 1 ? 1 : -1)));
                  ctx.putImageData(noisy, x, y);
                } else {
                  origPx = null;
                }
              }
            } catch (_) {
              origPx = null;
            }
            try {
              return origToDataURL.apply(this, args);
            } finally {
              if (ctx && origPx) {
                try {
                  ctx.putImageData(origPx, x, y);
                } catch (_) {}
              }
            }
          };
        } catch (_) {}

        // 3. AudioContext subtle noise
        try {
          if (typeof AudioBuffer !== 'undefined' && AudioBuffer.prototype.getChannelData) {
            const origGetChannelData = AudioBuffer.prototype.getChannelData;
            AudioBuffer.prototype.getChannelData = function(channel) {
              const arr = origGetChannelData.call(this, channel);
              if (arr && arr.length > 0 && !this.__minFarbled) {
                Object.defineProperty(this, '__minFarbled', { value: true });
                const step = Math.max(1, Math.floor(arr.length / 32));
                const eps = (nextRand() - 0.5) * 1e-6;
                for (let i = 0; i < arr.length; i += step) {
                  arr[i] = arr[i] + eps;
                }
              }
              return arr;
            };
          }
        } catch (_) {}

        // 4. WebGL unmasked renderer/vendor normalization
        try {
          const patchWebGL = (proto) => {
            if (!proto || !proto.getParameter) return;
            const orig = proto.getParameter;
            proto.getParameter = function(param) {
              if (param === 37445) return 'ANGLE (Generic GPU Vendor)';
              if (param === 37446) return 'ANGLE (Generic Renderer Direct3D11)';
              return orig.call(this, param);
            };
          };
          if (typeof WebGLRenderingContext !== 'undefined') patchWebGL(WebGLRenderingContext.prototype);
          if (typeof WebGL2RenderingContext !== 'undefined') patchWebGL(WebGL2RenderingContext.prototype);
        } catch (_) {}

        // 5. Strict Mode: sub-pixel ClientRects noise & empty plugins
        if (STRICT) {
          try {
            const jitter = (nextRand() - 0.5) * 0.0004;
            const origRect = Element.prototype.getBoundingClientRect;
            Element.prototype.getBoundingClientRect = function() {
              const r = origRect.call(this);
              return new DOMRect(r.x + jitter, r.y + jitter, r.width, r.height);
            };
            Object.defineProperty(Navigator.prototype, 'plugins', {
              get: () => [],
              configurable: true,
            });
          } catch (_) {}
        }
      })(${seed}, ${isStrict ? 'true' : 'false'});
    `);
  }

  return parts.join('\n');
}
