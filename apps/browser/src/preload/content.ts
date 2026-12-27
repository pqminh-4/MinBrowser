import { Readability } from '@mozilla/readability';
import { ipcRenderer } from 'electron';
import { IPC } from '@minbrowser/shared';

interface CosmeticPayload {
  css: string;
  script: string;
  exceptions: string[];
  generichide: boolean;
}

const injectedGenericSelectors = new Set<string>();
let genericStyleEl: HTMLStyleElement | null = null;
let cachedExceptions: string[] = [];
let genericHideDisabled = true;

function appendStyle(id: string, css: string): void {
  if (!css.trim()) return;
  const target = document.head || document.documentElement;
  if (!target) return;
  let el = document.getElementById(id) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = id;
    target.appendChild(el);
  }
  el.textContent = css;
}

function injectPageScript(scriptText: string): void {
  if (!scriptText.trim()) return;
  const target = document.head || document.documentElement;
  if (!target) return;
  const s = document.createElement('script');
  s.textContent = scriptText;
  target.appendChild(s);
  s.remove();
}

async function applyCosmeticShield(): Promise<void> {
  const url = window.location.href;
  if (!url.startsWith('http://') && !url.startsWith('https://')) return;

  try {
    const payload = (await ipcRenderer.invoke(IPC.SHIELD_GET_COSMETICS, url)) as CosmeticPayload;
    cachedExceptions = payload.exceptions ?? [];
    genericHideDisabled = Boolean(payload.generichide);

    if (payload.css) appendStyle('min-shield-cosmetic', payload.css);
    if (payload.script) injectPageScript(payload.script);
    if (!genericHideDisabled) void scanGenericCosmetics();
  } catch {
    // Ignore transient navigation errors
  }
}

async function scanGenericCosmetics(): Promise<void> {
  if (genericHideDisabled || !document.body) return;
  const classSet = new Set<string>();
  const idSet = new Set<string>();

  const elements = document.querySelectorAll('[id], [class]');
  const limit = Math.min(elements.length, 600);
  for (let i = 0; i < limit; i++) {
    const el = elements[i];
    if (el.id) idSet.add(el.id);
    if (typeof el.className === 'string' && el.className) {
      for (const cls of el.className.split(/\s+/)) {
        if (cls) classSet.add(cls);
      }
    }
  }

  if (classSet.size === 0 && idSet.size === 0) return;

  try {
    const selectors = (await ipcRenderer.invoke(
      IPC.SHIELD_GET_HIDDEN_SELECTORS,
      [...classSet].slice(0, 400),
      [...idSet].slice(0, 200),
      cachedExceptions,
    )) as string[];

    const newSelectors: string[] = [];
    for (const sel of selectors) {
      if (!injectedGenericSelectors.has(sel)) {
        injectedGenericSelectors.add(sel);
        newSelectors.push(sel);
      }
    }

    if (newSelectors.length > 0) {
      if (!genericStyleEl) {
        genericStyleEl = document.createElement('style');
        genericStyleEl.id = 'min-shield-generic-cosmetic';
        (document.head || document.documentElement).appendChild(genericStyleEl);
      }
      genericStyleEl.textContent += `\n${newSelectors.join(', ')} { display: none !important; }`;
    }
  } catch {
    // Ignore
  }
}

// ============================================================================
// Reader Mode (Official @mozilla/readability inside Isolated Closed Shadow DOM)
// ============================================================================
let readerHost: HTMLDivElement | null = null;

function sanitizeHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  for (const dangerous of doc.querySelectorAll('script, iframe, object, embed, form, style')) {
    dangerous.remove();
  }
  for (const el of doc.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || (name === 'href' && attr.value.trim().toLowerCase().startsWith('javascript:'))) {
        el.removeAttribute(attr.name);
      }
    }
  }
  return doc.body.innerHTML;
}

function toggleReaderModeOverlay(): boolean {
  if (readerHost) {
    readerHost.remove();
    readerHost = null;
    document.documentElement.style.overflow = '';
    return false;
  }

  const clone = document.cloneNode(true) as Document;
  const article = new Readability(clone).parse();
  if (!article || !article.content) {
    return false;
  }

  const words = (article.textContent || '').trim().split(/\s+/).filter(Boolean).length;
  const readMins = Math.max(1, Math.round(words / 220));
  const cleanHtml = sanitizeHtml(article.content);

  readerHost = document.createElement('div');
  readerHost.id = 'min-reader-host';
  readerHost.style.cssText = 'position:fixed;inset:0;z-index:2147483646;';
  const shadow = readerHost.attachShadow({ mode: 'closed' });

  let theme: 'dark' | 'paper' | 'sepia' = 'dark';
  let font: 'serif' | 'sans' | 'mono' = 'serif';
  let fontSize = 18;

  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; }
    .wrap {
      position: fixed; inset: 0; overflow-y: auto;
      background: var(--r-bg); color: var(--r-fg);
      font-family: var(--r-font); font-size: var(--r-size);
      line-height: 1.78; transition: background 180ms ease, color 180ms ease;
    }
    .wrap[data-rtheme='dark'] { --r-bg: #151a20; --r-fg: #e5ebf1; --r-muted: #8b99a8; --r-border: rgba(255,255,255,0.09); --r-bar: rgba(21,26,32,0.92); --r-accent: #7da6b8; }
    .wrap[data-rtheme='paper'] { --r-bg: #faf8f4; --r-fg: #1d1b18; --r-muted: #6e675e; --r-border: rgba(0,0,0,0.09); --r-bar: rgba(250,248,244,0.94); --r-accent: #3e6e82; }
    .wrap[data-rtheme='sepia'] { --r-bg: #f3ead8; --r-fg: #2b2217; --r-muted: #786651; --r-border: rgba(65,45,20,0.12); --r-bar: rgba(243,234,216,0.94); --r-accent: #8c5a2b; }
    .bar {
      position: sticky; top: 0; z-index: 2;
      display: flex; align-items: center; justify-content: space-between;
      padding: 10px 24px; background: var(--r-bar); backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--r-border);
      font-family: 'Segoe UI Variable Text', system-ui, sans-serif; font-size: 12.5px;
    }
    .bar-group { display: flex; align-items: center; gap: 6px; }
    button {
      height: 28px; padding: 0 10px; border-radius: 6px; cursor: pointer;
      border: 1px solid var(--r-border); background: transparent; color: var(--r-fg);
      font: inherit;
    }
    button:hover, button.active { border-color: var(--r-accent); color: var(--r-accent); }
    article { max-width: 720px; margin: 44px auto 96px auto; padding: 0 24px; }
    h1 { font-size: 1.9em; line-height: 1.24; letter-spacing: -0.02em; margin: 0 0 12px 0; }
    .meta { font-family: 'Segoe UI Variable Text', system-ui, sans-serif; font-size: 13px; color: var(--r-muted); margin-bottom: 32px; padding-bottom: 18px; border-bottom: 1px solid var(--r-border); }
    .body img { max-width: 100%; height: auto; border-radius: 8px; margin: 18px 0; display: block; }
    .body a { color: var(--r-accent); text-decoration: underline; text-underline-offset: 3px; }
    .body pre, .body code { font-family: 'Cascadia Code', Consolas, monospace; font-size: 0.88em; }
    .body pre { padding: 14px; border-radius: 8px; overflow-x: auto; border: 1px solid var(--r-border); }
    .body blockquote { margin: 20px 0; padding: 4px 0 4px 18px; border-left: 2px solid var(--r-accent); color: var(--r-muted); }
  `;

  const wrap = document.createElement('div');
  wrap.className = 'wrap';
  wrap.dataset.rtheme = theme;
  wrap.style.setProperty('--r-font', "Georgia, 'Times New Roman', serif");
  wrap.style.setProperty('--r-size', `${fontSize}px`);

  const bar = document.createElement('div');
  bar.className = 'bar';
  bar.innerHTML = `
    <div class="bar-group">
      <strong style="letter-spacing:-0.01em">Min Reader</strong>
      <span style="color:var(--r-muted)">· ~${readMins} phút đọc</span>
    </div>
    <div class="bar-group">
      <button data-act="size-dec">A−</button>
      <button data-act="size-inc">A+</button>
      <button data-act="font-serif" class="active">Serif</button>
      <button data-act="font-sans">Sans</button>
      <button data-act="font-mono">Mono</button>
      <button data-act="theme-dark" class="active">Dark</button>
      <button data-act="theme-paper">Paper</button>
      <button data-act="theme-sepia">Sepia</button>
      <button data-act="close">Đóng (Esc)</button>
    </div>
  `;

  const artEl = document.createElement('article');
  const titleEl = document.createElement('h1');
  titleEl.textContent = article.title || document.title;
  const metaEl = document.createElement('div');
  metaEl.className = 'meta';
  metaEl.textContent = [article.siteName, article.byline, window.location.hostname].filter(Boolean).join(' · ');
  const bodyEl = document.createElement('div');
  bodyEl.className = 'body';
  bodyEl.innerHTML = cleanHtml;

  artEl.append(titleEl, metaEl, bodyEl);
  wrap.append(bar, artEl);
  shadow.append(style, wrap);

  bar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'close') {
      toggleReaderModeOverlay();
      return;
    }
    if (act === 'size-dec') {
      fontSize = Math.max(14, fontSize - 1);
      wrap.style.setProperty('--r-size', `${fontSize}px`);
    } else if (act === 'size-inc') {
      fontSize = Math.min(26, fontSize + 1);
      wrap.style.setProperty('--r-size', `${fontSize}px`);
    } else if (act?.startsWith('font-')) {
      font = act.replace('font-', '') as typeof font;
      const map = {
        serif: "Georgia, 'Times New Roman', serif",
        sans: "'Segoe UI Variable Text', system-ui, sans-serif",
        mono: "'Cascadia Code', Consolas, monospace",
      };
      wrap.style.setProperty('--r-font', map[font]);
      bar.querySelectorAll('[data-act^="font-"]').forEach((b) => b.classList.toggle('active', b === btn));
    } else if (act?.startsWith('theme-')) {
      theme = act.replace('theme-', '') as typeof theme;
      wrap.dataset.rtheme = theme;
      bar.querySelectorAll('[data-act^="theme-"]').forEach((b) => b.classList.toggle('active', b === btn));
    }
  });

  document.documentElement.style.overflow = 'hidden';
  document.documentElement.appendChild(readerHost);
  return true;
}

// ============================================================================
// Shield Visual Element Picker (Click any element to hide permanently)
// ============================================================================
let pickerCleanup: (() => void) | null = null;

function generateMinimalSelector(el: Element): string {
  if (el.id && /^[a-zA-Z][\w-]*$/.test(el.id)) {
    return `#${CSS.escape(el.id)}`;
  }
  const parts: string[] = [];
  let current: Element | null = el;
  let depth = 0;
  while (current && current.nodeType === 1 && current !== document.body && current !== document.documentElement && depth < 4) {
    let seg = current.tagName.toLowerCase();
    if (current.id && /^[a-zA-Z][\w-]*$/.test(current.id)) {
      parts.unshift(`#${CSS.escape(current.id)}`);
      break;
    }
    const classes = [...current.classList]
      .filter((c) => c && !c.startsWith('min-') && c.length < 36)
      .slice(0, 2);
    if (classes.length > 0) {
      seg += classes.map((c) => `.${CSS.escape(c)}`).join('');
    }
    parts.unshift(seg);
    current = current.parentElement;
    depth++;
  }
  return parts.join(' > ') || el.tagName.toLowerCase();
}

function startVisualElementPicker(): void {
  if (pickerCleanup) {
    pickerCleanup();
    pickerCleanup = null;
    return;
  }

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;border:2px solid #7DA6B8;background:rgba(125,166,184,0.18);border-radius:4px;pointer-events:none;transition:all 60ms ease;';
  const label = document.createElement('div');
  label.style.cssText =
    'position:fixed;top:12px;left:50%;transform:translateX(-50%);padding:7px 14px;border-radius:8px;background:#182028;color:#eef2f6;border:1px solid rgba(125,166,184,0.45);font:12px "Segoe UI Variable Text",system-ui,sans-serif;box-shadow:0 10px 28px rgba(0,0,0,0.45);pointer-events:none;';
  label.textContent = 'Min Element Picker — Bấm vào phần tử cần ẩn · Cuộn để chọn khối cha · Esc để hủy';
  host.append(box, label);
  document.documentElement.appendChild(host);

  let hovered: Element | null = null;

  const updateBox = (target: Element | null) => {
    if (!target || target === document.body || target === document.documentElement) return;
    hovered = target;
    const rect = target.getBoundingClientRect();
    box.style.left = `${rect.left}px`;
    box.style.top = `${rect.top}px`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
    label.textContent = `Ẩn: ${generateMinimalSelector(target)}  (Click để xác nhận · Esc hủy)`;
  };

  const onMove = (e: MouseEvent) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (el && !host.contains(el)) updateBox(el);
  };

  const onWheel = (e: WheelEvent) => {
    if (!hovered) return;
    e.preventDefault();
    if (e.deltaY < 0 && hovered.parentElement && hovered.parentElement !== document.body) {
      updateBox(hovered.parentElement);
    }
  };

  const onClick = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (hovered) {
      const selector = generateMinimalSelector(hovered);
      appendStyle('min-shield-picked', `${selector} { display: none !important; }`);
      ipcRenderer.send(IPC.PICKER_SAVE_SELECTOR, window.location.hostname.replace(/^www\./, ''), selector);
    }
    cleanup();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cleanup();
    }
  };

  const cleanup = () => {
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('wheel', onWheel, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('keydown', onKey, true);
    host.remove();
    pickerCleanup = null;
  };

  pickerCleanup = cleanup;
  window.addEventListener('mousemove', onMove, true);
  window.addEventListener('wheel', onWheel, { capture: true, passive: false });
  window.addEventListener('click', onClick, true);
  window.addEventListener('keydown', onKey, true);
}

// ============================================================================
// Shift + Click Peek Preview (Little Arc style)
// ============================================================================
window.addEventListener(
  'click',
  (ev) => {
    if (!ev.shiftKey || ev.ctrlKey || ev.altKey || ev.metaKey || ev.button !== 0) return;
    const anchor = (ev.target as HTMLElement | null)?.closest('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    const href = anchor.href;
    if (href && (href.startsWith('http://') || href.startsWith('https://'))) {
      ev.preventDefault();
      ev.stopPropagation();
      ipcRenderer.send(IPC.PEEK_OPEN, href);
    }
  },
  true,
);

// Esc closes Reader Mode overlay cleanly
window.addEventListener(
  'keydown',
  (ev) => {
    if (ev.key === 'Escape' && readerHost) {
      toggleReaderModeOverlay();
    }
  },
  true,
);

// ============================================================================
// Origin-Strict Password Vault Autofill & Save Capture (Isolated Shadow DOM)
// ============================================================================
let autofillHost: HTMLDivElement | null = null;

function dismissAutofillPopup(): void {
  if (autofillHost) {
    autofillHost.remove();
    autofillHost = null;
  }
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  proto?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function findUsernameInputForPassword(pwInput: HTMLInputElement): HTMLInputElement | null {
  const scope: ParentNode = pwInput.form || document;
  const inputs = [...scope.querySelectorAll('input')].filter((el) => {
    const t = (el.type || 'text').toLowerCase();
    return ['text', 'email', 'tel'].includes(t) && !el.disabled && !el.readOnly && el.offsetParent !== null;
  });
  const pwIdx = [...scope.querySelectorAll('input')].indexOf(pwInput);
  const allInputs = [...scope.querySelectorAll('input')];
  for (let i = pwIdx - 1; i >= 0; i--) {
    if (inputs.includes(allInputs[i])) return allInputs[i];
  }
  return inputs[0] ?? null;
}

async function maybeShowAutofillPopup(anchorInput: HTMLInputElement, pwInput: HTMLInputElement): Promise<void> {
  if (!window.location.href.startsWith('http://') && !window.location.href.startsWith('https://')) return;

  try {
    const matches = (await ipcRenderer.invoke(IPC.VAULT_MATCH_ORIGIN)) as Array<{
      id: string;
      username: string;
      title: string;
    }>;
    if (!matches || matches.length === 0) return;

    dismissAutofillPopup();
    const rect = anchorInput.getBoundingClientRect();
    autofillHost = document.createElement('div');
    autofillHost.style.cssText = `position:fixed;left:${Math.round(rect.left)}px;top:${Math.round(rect.bottom + 4)}px;z-index:2147483647;`;
    const shadow = autofillHost.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
      .box {
        min-width: ${Math.max(220, Math.round(rect.width))}px;
        max-width: 340px;
        background: #182028; color: #eef2f6;
        border: 1px solid rgba(125,166,184,0.42); border-radius: 9px;
        box-shadow: 0 14px 36px rgba(0,0,0,0.45); padding: 6px;
        font-family: 'Segoe UI Variable Text', system-ui, sans-serif; font-size: 12.5px;
      }
      .hdr { font-size: 10.5px; color: #8d9aa8; padding: 3px 8px 5px; letter-spacing: 0.03em; text-transform: uppercase; }
      button {
        width: 100%; text-align: left; padding: 7px 9px; border-radius: 6px;
        background: transparent; border: none; color: #eef2f6; cursor: pointer;
        display: flex; flex-direction: column; gap: 1px; font: inherit;
      }
      button:hover { background: rgba(125,166,184,0.20); }
      .sub { font-size: 11px; color: #8d9aa8; }
    `;

    const box = document.createElement('div');
    box.className = 'box';
    const hdr = document.createElement('div');
    hdr.className = 'hdr';
    hdr.textContent = 'Min Vault Autofill';
    box.appendChild(hdr);

    for (const m of matches.slice(0, 5)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = `<strong></strong><span class="sub"></span>`;
      btn.querySelector('strong')!.textContent = m.username || m.title;
      btn.querySelector('.sub')!.textContent = `${m.title} · ••••••••`;
      btn.addEventListener('mousedown', async (e) => {
        e.preventDefault();
        const creds = (await ipcRenderer.invoke(IPC.VAULT_AUTOFILL_REQUEST, m.id)) as {
          username: string;
          password: string;
        } | null;
        if (creds) {
          const userInput = findUsernameInputForPassword(pwInput);
          if (userInput && creds.username) setNativeInputValue(userInput, creds.username);
          setNativeInputValue(pwInput, creds.password);
        }
        dismissAutofillPopup();
      });
      box.appendChild(btn);
    }

    shadow.append(style, box);
    document.documentElement.appendChild(autofillHost);
  } catch {
    // Ignore
  }
}

window.addEventListener(
  'focusin',
  (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLInputElement)) {
      dismissAutofillPopup();
      return;
    }
    if (target.type === 'password') {
      void maybeShowAutofillPopup(target, target);
      return;
    }
    const formPw = target.form?.querySelector('input[type="password"]') as HTMLInputElement | null;
    if (formPw && ['text', 'email', 'tel'].includes((target.type || 'text').toLowerCase())) {
      void maybeShowAutofillPopup(target, formPw);
      return;
    }
    dismissAutofillPopup();
  },
  true,
);

window.addEventListener('scroll', dismissAutofillPopup, { passive: true });
window.addEventListener('click', (e) => {
  if (autofillHost && e.target !== autofillHost && !(e.target instanceof HTMLInputElement)) {
    dismissAutofillPopup();
  }
});

window.addEventListener(
  'submit',
  (ev) => {
    const form = ev.target;
    if (!(form instanceof HTMLFormElement)) return;
    const pwInput = form.querySelector('input[type="password"]') as HTMLInputElement | null;
    if (!pwInput || !pwInput.value) return;
    const userInput = findUsernameInputForPassword(pwInput);
    const username = userInput?.value?.trim() || '';
    if (!username) return;
    ipcRenderer.send(IPC.VAULT_CAPTURE_SUBMIT, document.title, username, pwInput.value);
  },
  true,
);

ipcRenderer.on(IPC.READER_TOGGLE, () => {
  toggleReaderModeOverlay();
});

ipcRenderer.on(IPC.PICKER_START, () => {
  startVisualElementPicker();
});

// Scroll & dirty form telemetry for Adaptive Eco Engine
let scrollTimer: ReturnType<typeof setTimeout> | null = null;
window.addEventListener(
  'scroll',
  () => {
    if (scrollTimer) return;
    scrollTimer = setTimeout(() => {
      scrollTimer = null;
      ipcRenderer.send(IPC.CONTENT_SCROLL_SYNC, Math.round(window.scrollY));
    }, 600);
  },
  { passive: true },
);

let formDirtySent = false;
window.addEventListener(
  'input',
  (ev) => {
    if (formDirtySent) return;
    const target = ev.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'TEXTAREA' ||
        target.isContentEditable ||
        (target.tagName === 'INPUT' &&
          !['search', 'checkbox', 'radio', 'button'].includes((target as HTMLInputElement).type)))
    ) {
      formDirtySent = true;
      ipcRenderer.send(IPC.CONTENT_FORM_DIRTY, true);
    }
  },
  { capture: true, passive: true },
);

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void applyCosmeticShield(), { once: true });
} else {
  void applyCosmeticShield();
}
