import { join } from 'node:path';
import { clipboard, session, WebContentsView, type WebContents } from 'electron';
import type { AiProviderId, AiSidebarState, Locale } from '@minbrowser/shared';
import type { PermissionManager } from '../permissions/PermissionManager';
import type { ShieldManager } from '../shield/ShieldManager';

export const AI_PROVIDER_URLS: Record<AiProviderId, string> = {
  gemini: 'https://gemini.google.com/app',
  chatgpt: 'https://chatgpt.com/',
  claude: 'https://claude.ai/new',
};

export type AiQuickAction = 'summarize' | 'explain-selection' | 'ask-page';

export interface AiSidebarDeps {
  preloadDir: string;
  partition?: string;
  getBackgroundColor?: () => string;
  shield: ShieldManager;
  permissions: PermissionManager;
  attachPopupsAndMenu: (wc: WebContents) => void;
  onChanged: () => void;
  onLayoutNeeded: () => void;
}

/**
 * Edge Copilot / Brave Leo style AI Assistant Sidebar powered by the user's own
 * web accounts (Gemini / ChatGPT / Claude) on a persistent isolated session,
 * with Page-Aware Quick Actions that extract article context from the active tab
 * and pre-fill the AI chat composer automatically (with clipboard fallback).
 */
export class AiSidebarManager {
  private readonly deps: AiSidebarDeps;
  private state: AiSidebarState = { open: false, provider: 'gemini', isLoading: false };
  private views = new Map<AiProviderId, WebContentsView>();

  constructor(deps: AiSidebarDeps) {
    this.deps = deps;
  }

  public getState(): AiSidebarState {
    return this.state;
  }

  public getActiveView(): WebContentsView | null {
    if (!this.state.open) return null;
    return this.views.get(this.state.provider) ?? null;
  }

  public ownsWebContents(wcId: number): boolean {
    for (const v of this.views.values()) {
      if (!v.webContents.isDestroyed() && v.webContents.id === wcId) return true;
    }
    return false;
  }

  private getOrCreateProviderView(provider: AiProviderId): WebContentsView {
    const existing = this.views.get(provider);
    if (existing && !existing.webContents.isDestroyed()) return existing;

    const ses = session.fromPartition(this.deps.partition || 'persist:min-ai-assistant');
    this.deps.shield.attachToSession(ses);
    this.deps.permissions.attachToSession(ses);

    const view = new WebContentsView({
      webPreferences: {
        session: ses,
        preload: join(this.deps.preloadDir, 'content.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    view.setBackgroundColor(this.deps.getBackgroundColor?.() ?? '#1A2130');
    const wc = view.webContents;

    // Strip Electron/MinBrowser tokens from UA so Google/OpenAI OAuth sign-in never blocks
    const cleanUa = wc.getUserAgent().replace(/\sElectron\/[\d.]+/g, '').replace(/\sMinBrowser\/[\d.]+/g, '');
    wc.setUserAgent(cleanUa);

    this.deps.attachPopupsAndMenu(wc);

    wc.on('did-start-loading', () => {
      if (this.state.provider === provider) {
        this.state = { ...this.state, isLoading: true };
        this.deps.onChanged();
      }
    });
    wc.on('did-stop-loading', () => {
      if (this.state.provider === provider) {
        this.state = { ...this.state, isLoading: false };
        this.deps.onChanged();
      }
    });

    this.views.set(provider, view);
    void wc.loadURL(AI_PROVIDER_URLS[provider]).catch(() => {});
    return view;
  }

  public toggle(forceOpen?: boolean): AiSidebarState {
    const nextOpen = forceOpen !== undefined ? forceOpen : !this.state.open;
    this.state = { ...this.state, open: nextOpen };
    if (nextOpen) {
      this.getOrCreateProviderView(this.state.provider);
    }
    this.deps.onLayoutNeeded();
    this.deps.onChanged();
    return this.state;
  }

  public setProvider(provider: AiProviderId): AiSidebarState {
    this.state = { ...this.state, provider, open: true };
    this.getOrCreateProviderView(provider);
    this.deps.onLayoutNeeded();
    this.deps.onChanged();
    return this.state;
  }

  public reload(): void {
    const v = this.views.get(this.state.provider);
    if (v && !v.webContents.isDestroyed()) {
      v.webContents.reload();
    }
  }

  public getCurrentUrl(): string {
    const v = this.views.get(this.state.provider);
    if (v && !v.webContents.isDestroyed()) {
      return v.webContents.getURL() || AI_PROVIDER_URLS[this.state.provider];
    }
    return AI_PROVIDER_URLS[this.state.provider];
  }

  /**
   * Extracts clean page text or selected text from `sourceWc` and injects a structured
   * prompt straight into the active Gemini / ChatGPT / Claude web composer.
   */
  public async runPageAction(
    action: AiQuickAction,
    sourceWc: WebContents | null,
    locale: Locale,
    explicitSelection?: string,
  ): Promise<{ injected: boolean; copiedToClipboard: boolean }> {
    if (!this.state.open) {
      this.toggle(true);
    }
    const aiView = this.getOrCreateProviderView(this.state.provider);

    let title = '';
    let url = '';
    let content = explicitSelection?.trim() || '';

    if (sourceWc && !sourceWc.isDestroyed()) {
      try {
        const extracted = (await sourceWc.executeJavaScript(`(() => {
          const sel = (window.getSelection && window.getSelection().toString() || '').trim();
          const article = document.querySelector('article, main, [role="main"]') || document.body;
          const text = (article && article.innerText ? article.innerText : '').replace(/\\n{3,}/g, '\\n\\n').trim();
          return {
            title: document.title || '',
            url: location.href || '',
            selection: sel.slice(0, 4000),
            body: text.slice(0, 10000),
          };
        })()`)) as { title: string; url: string; selection: string; body: string };

        title = extracted.title;
        url = extracted.url;
        if (action === 'explain-selection') {
          content = content || extracted.selection || extracted.body.slice(0, 3000);
        } else {
          content = extracted.body || extracted.selection;
        }
      } catch {
        // Fallback to URL only
        url = sourceWc.getURL();
      }
    }

    const isVi = locale === 'vi';
    let prompt = '';
    if (action === 'summarize') {
      prompt = isVi
        ? `Hãy tóm tắt ngắn gọn các ý chính của trang web sau bằng tiếng Việt (dạng gạch đầu dòng rõ ràng):\nTiêu đề: ${title}\nURL: ${url}\n\nNội dung:\n${content}`
        : `Please summarize the key points of this webpage clearly in bullet points:\nTitle: ${title}\nURL: ${url}\n\nContent:\n${content}`;
    } else if (action === 'explain-selection') {
      prompt = isVi
        ? `Hãy giải thích rõ ràng, dễ hiểu đoạn nội dung sau (từ trang ${title || url}):\n\n"${content}"`
        : `Please explain this selected text clearly (from ${title || url}):\n\n"${content}"`;
    } else {
      prompt = isVi
        ? `Mình đang xem trang "${title}" (${url}). Dưới đây là nội dung trang để làm ngữ cảnh — hãy sẵn sàng trả lời câu hỏi của mình:\n\n${content}`
        : `I am currently viewing "${title}" (${url}). Use this page content as context to answer my questions:\n\n${content}`;
    }

    const injected = await this.injectPromptIntoComposer(aiView.webContents, prompt);
    // Only touch user clipboard when direct composer injection fails (e.g. user not logged in yet)
    if (!injected) {
      clipboard.writeText(prompt);
    }
    aiView.webContents.focus();
    return { injected, copiedToClipboard: !injected };
  }

  private async injectPromptIntoComposer(aiWc: WebContents, prompt: string): Promise<boolean> {
    if (aiWc.isDestroyed()) return false;
    const serialized = JSON.stringify(prompt);
    try {
      const ok = (await aiWc.executeJavaScript(`(() => {
        const text = ${serialized};
        const selectors = [
          'div.ql-editor[contenteditable="true"]',
          'rich-textarea [contenteditable="true"]',
          '#prompt-textarea',
          'div.ProseMirror[contenteditable="true"]',
          'textarea[placeholder]',
          '[contenteditable="true"][role="textbox"]'
        ];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (!el) continue;
          el.focus();
          if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
            const proto = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');
            if (proto && proto.set) proto.set.call(el, text);
            else el.value = text;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            return true;
          }
          // ContentEditable composer (Gemini Quill, ChatGPT ProseMirror, Claude ProseMirror)
          try {
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(el);
            selection.removeAllRanges();
            selection.addRange(range);
            if (document.execCommand('insertText', false, text)) {
              el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
              return true;
            }
          } catch (_) {}
          el.textContent = text;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        }
        return false;
      })()`, true)) as boolean;
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  public dispose(): void {
    for (const v of this.views.values()) {
      try {
        if (!v.webContents.isDestroyed()) v.webContents.close();
      } catch {
        // Ignore
      }
    }
    this.views.clear();
  }
}
