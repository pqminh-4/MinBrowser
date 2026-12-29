# Changelog

All notable changes to **MinBrowser** by MinStudio are documented in this file.

## [0.1.0] — 2026-12-29

### Added
- **Ultra-Light Chromium Architecture (Electron 45 + SolidJS + Rust N-API):** Native desktop chrome, vertical/horizontal tabs, Tab Groups, Split View, Workspaces, Web Panels, Reading List, Collections, Quick Notes, Picture-in-Picture, Reader Mode with Read Aloud, and Screenshot capture.
- **Rust Adblock & Privacy Shield (`@minbrowser/adblock-native`):** Brave `adblock-rust` engine with built-in uBlock-compatible scriptlets (`noop.js`, `set-constant.js`, `abort-on-property-read.js`, `abort-current-inline-script.js`, `json-prune.js`, `nowebrtc.js`), offline raw-list cache for instant recompilation, tracker parameter stripping, WebRTC IP-leak policy enforcement, CNAME/script blocking, Forgetful Browsing, and non-destructive anti-fingerprinting.
- **Adaptive Eco RAM Engine:** Automatic background tab hibernation, lazy top-layer overlay creation, memory breakdown in Task Manager, and zero background polling when idle.
- **Zero-Knowledge Password Vault & E2EE Sync:** Windows DPAPI master key protection, optional Windows Hello / PIN presence verification before revealing or copying credentials, Main-process 30-second clipboard auto-clear, Safety Check with weak/reused password inspection, and AES-256-GCM E2EE sync over Local Folder or HTTPS WebDAV.
- **Zero External Telemetry:** Local domain favicon caching (no third-party favicon proxy requests), offline Vietnamese diacritic-insensitive FTS5 search, and Ed25519-signed OTA manifest verification (`latest.json`).
- **Windows Packaging (`NSIS`, `Portable`, `MSI`):** Clean uninstall hook with optional profile removal, Portable mode data isolation (`PORTABLE_EXECUTABLE_DIR`), and CastLabs Widevine DRM opt-in helper.
