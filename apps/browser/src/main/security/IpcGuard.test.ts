import { afterEach, describe, expect, it } from 'vitest';
import {
  assertIpcSender,
  isChromeSenderUrl,
  isInternalMinUrl,
  isSenderAllowedByUrl,
  isWebSenderUrl,
  registerTrustedChromeWebContents,
  setTrustedRendererOutDir,
  unregisterTrustedChromeWebContents,
} from './IpcGuard';

describe('IpcGuard origin authorization', () => {
  const originalDevUrl = process.env.ELECTRON_RENDERER_URL;

  afterEach(() => {
    setTrustedRendererOutDir(null);
    unregisterTrustedChromeWebContents(999);
    if (originalDevUrl === undefined) {
      delete process.env.ELECTRON_RENDERER_URL;
    } else {
      process.env.ELECTRON_RENDERER_URL = originalDevUrl;
    }
  });

  it('authorizes chrome.html, overlay.html and contextmenu.html for chrome policy only', () => {
    expect(isChromeSenderUrl('file:///C:/app/out/renderer/chrome.html')).toBe(true);
    expect(isChromeSenderUrl('file:///C:/app/out/renderer/overlay.html')).toBe(true);
    expect(isChromeSenderUrl('file:///C:/app/out/renderer/contextmenu.html')).toBe(true);
    expect(isChromeSenderUrl('file:///C:/app/out/renderer/settings.html')).toBe(false);
    expect(isChromeSenderUrl('https://evil.com/chrome.html')).toBe(false);
    expect(isChromeSenderUrl('https://evil.com/overlay.html')).toBe(false);
    expect(isSenderAllowedByUrl('file:///C:/app/out/renderer/chrome.html', 'chrome')).toBe(true);
    expect(isSenderAllowedByUrl('file:///C:/app/out/renderer/overlay.html', 'chrome')).toBe(true);
    expect(isSenderAllowedByUrl('min://settings', 'chrome')).toBe(false);
  });

  it('supports dev server ELECTRON_RENDERER_URL for chrome policy', () => {
    process.env.ELECTRON_RENDERER_URL = 'http://localhost:5173';
    expect(isChromeSenderUrl('http://localhost:5173/chrome.html')).toBe(true);
    expect(isChromeSenderUrl('http://localhost:5173/overlay.html')).toBe(true);
    expect(isChromeSenderUrl('http://localhost:5173/contextmenu.html')).toBe(true);
    expect(isChromeSenderUrl('http://localhost:5173/newtab.html')).toBe(false);
    expect(isChromeSenderUrl('http://evil.local:5173/chrome.html')).toBe(false);
    expect(isChromeSenderUrl('http://evil.local:5173/overlay.html')).toBe(false);
  });

  it('restricts passwords policy strictly to min://passwords', () => {
    expect(isInternalMinUrl('min://passwords')).toBe(true);
    expect(isSenderAllowedByUrl('min://passwords', 'passwords')).toBe(true);
    expect(isSenderAllowedByUrl('min://passwords/', 'passwords')).toBe(true);
    expect(isSenderAllowedByUrl('min://settings', 'passwords')).toBe(false);
    expect(isSenderAllowedByUrl('file:///C:/app/chrome.html', 'passwords')).toBe(false);
    expect(isSenderAllowedByUrl('https://github.com', 'passwords')).toBe(false);
  });

  it('allows chrome + min:// for privileged, and only http(s) for web', () => {
    expect(isSenderAllowedByUrl('min://settings', 'privileged')).toBe(true);
    expect(isSenderAllowedByUrl('file:///C:/app/chrome.html', 'privileged')).toBe(true);
    expect(isSenderAllowedByUrl('https://example.com', 'privileged')).toBe(false);

    expect(isWebSenderUrl('https://github.com/login')).toBe(true);
    expect(isWebSenderUrl('http://localhost:3000')).toBe(true);
    expect(isWebSenderUrl('min://passwords')).toBe(false);
    expect(isWebSenderUrl('file:///etc/passwd')).toBe(false);
  });

  it('throws descriptive security error when assertIpcSender blocks untrusted origin', () => {
    const fakeEvent = {
      senderFrame: { url: 'https://evil.example/phish' },
      sender: { getURL: () => 'https://evil.example/phish' },
    } as never;

    expect(() => assertIpcSender(fakeEvent, 'passwords', 'vault:reveal')).toThrow(
      /Blocked IPC "vault:reveal" from untrusted origin/i,
    );
    expect(() => assertIpcSender(fakeEvent, 'web', 'vault:autofill-query')).not.toThrow();
  });

  it('rejects arbitrary local file:///Downloads/chrome.html when trustedRendererOutDir is configured (P2-06)', () => {
    setTrustedRendererOutDir('C:\\Program Files\\MinBrowser\\out\\renderer');
    expect(isChromeSenderUrl('file:///C:/Program%20Files/MinBrowser/out/renderer/chrome.html')).toBe(true);
    expect(isChromeSenderUrl('file:///C:/Program%20Files/MinBrowser/out/renderer/overlay.html')).toBe(true);
    expect(isChromeSenderUrl('file:///C:/Users/victim/Downloads/chrome.html')).toBe(false);
    expect(isChromeSenderUrl('file:///C:/Users/victim/Downloads/overlay.html')).toBe(false);

    // Explicitly registered chrome webContents ID is authorized even for chrome policy
    registerTrustedChromeWebContents(999);
    const trustedEvent = {
      senderFrame: { url: 'file:///C:/Program%20Files/MinBrowser/out/renderer/chrome.html' },
      sender: { id: 999, getURL: () => 'file:///C:/Program%20Files/MinBrowser/out/renderer/chrome.html' },
    } as never;
    expect(() => assertIpcSender(trustedEvent, 'chrome', 'tabs:list')).not.toThrow();

    // Unregistered webContents loading spoofed local HTML is rejected
    const spoofedEvent = {
      senderFrame: { url: 'file:///C:/Users/victim/Downloads/chrome.html' },
      sender: { id: 1001, getURL: () => 'file:///C:/Users/victim/Downloads/chrome.html' },
    } as never;
    expect(() => assertIpcSender(spoofedEvent, 'chrome', 'tabs:list')).toThrow(/Blocked IPC/);
  });
});
