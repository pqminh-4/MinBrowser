# MinBrowser

> Ultra-light personal Chromium browser built by **MinStudio** — powered by Electron 45, SolidJS, SQLite WAL, and a native Rust Adblock engine (`adblock-rust` via N-API).

[![Version](https://img.shields.io/badge/version-0.1.0-blue.svg)](./CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)

## Highlights

- **Fast & Lean Memory Footprint:** Adaptive Eco RAM engine with background tab hibernation, lazy overlay view initialization, and on-demand tab hover previews.
- **Native Rust Adblock & Privacy Shield:** Network blocking, cosmetic filtering, built-in uBlock-compatible scriptlets, URL tracking-parameter cleaning, WebRTC IP policy, per-site Shield overrides, and offline filter-list caching.
- **Zero-Knowledge Security:** DPAPI-sealed Password Vault with Windows Hello / PIN presence verification, Main-process 30-second clipboard auto-clear, real TLS certificate issuer/expiry inspection, and zero third-party telemetry or favicon pings.
- **Crafted Desktop UX:** 4 WCAG AA color presets (*Nordic Slate*, *Paper Ink*, *Cobalt Night*, *Forest Moss*) across Dark & Light modes, full Vietnamese (`vi`) & English (`en`) localization, diacritic-insensitive Vietnamese search, Vertical/Horizontal Tabs, Workspaces, Split View, Web Panels, AI Sidebar, Reader Mode + Read Aloud, Notes, Collections, and Command Palette (`Ctrl+K`).
- **E2EE Sync & Ed25519 OTA Updates:** Encrypted sync via Local Folder or HTTPS WebDAV, plus cryptographic Ed25519 + SHA-256 update manifest verification (`scripts/sign-release-manifest.mjs`).

## Architecture

```text
MinBrowser/
├── apps/browser/            # Electron 45 main, preloads, SolidJS chrome/overlay/min:// pages
├── packages/shared/         # Shared IPC contracts, types, URL/Vietnamese helpers, VI/EN i18n
├── packages/adblock-native/ # Rust N-API addon (adblock-rust + scriptlets + URL cleaner)
└── scripts/                 # Release manifest signer (Ed25519) & CastLabs Widevine helper
```

## Development Prerequisites

- **Node.js** 22+ and **pnpm** 10+
- **Rust** toolchain (`cargo`, `clippy`) for `@minbrowser/adblock-native`
- **Windows 10/11 (x64)**

## Common Commands

```powershell
# Install dependencies
pnpm install

# Build native Rust adblock addon
pnpm build:native

# Development mode
pnpm dev

# Typecheck, lint, and run all Rust + TypeScript unit tests
pnpm typecheck
pnpm lint
pnpm test

# Production build & Windows installers (NSIS + Portable)
pnpm build
pnpm dist:win

# Optional MSI package
pnpm dist:win:msi

# Sign an OTA release manifest (Ed25519 + SHA-256)
node scripts/sign-release-manifest.mjs --help
```

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+T` / `Ctrl+W` / `Ctrl+Shift+T` | New Tab / Close Tab / Reopen Closed Tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` / `Ctrl+1..9` | Cycle or jump to Tab |
| `Ctrl+L` / `Alt+D` | Focus Address Bar |
| `Ctrl+K` / `Ctrl+Shift+A` | Command Palette / Tab Search |
| `Ctrl+R` / `Ctrl+Shift+R` / `F5` | Reload / Hard Reload (Bypass Cache) |
| `Ctrl+D` / `Ctrl+Shift+B` | Bookmark Page / Toggle Bookmarks Bar |
| `Ctrl+F` / `Ctrl+P` / `Ctrl+U` | Find in Page / Print / View Source |
| `Ctrl+H` / `Ctrl+J` / `Ctrl+,` | History / Downloads / Settings |
| `Ctrl+Shift+N` / `Ctrl+Shift+Delete` | New Incognito Window / Clear Browsing Data |
| `Shift+Esc` / `F11` / `F12` | Task Manager / Fullscreen / DevTools |

## License

MIT © 2026 MinStudio. See [LICENSE](./LICENSE).
