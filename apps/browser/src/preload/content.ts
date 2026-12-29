import { Readability } from '@mozilla/readability';
import { ipcRenderer, webFrame } from 'electron';
import { IPC, type Locale } from '@minbrowser/shared';

// Execute Anti-Fingerprinting Farbling & GPC in main world synchronously at document_start
// BEFORE any page script runs (bypasses strict CSP & Trusted Types cleanly).
try {
  const href = window.location?.href || '';
  if (href.startsWith('http://') || href.startsWith('https://')) {
    const initScript = ipcRenderer.sendSync(IPC.SHIELD_GET_PAGE_INIT, href) as string;
    if (initScript) {
      void webFrame.executeJavaScript(initScript, true);
    }
  }
} catch {
  // Ignore on restricted frames
}

interface CosmeticPayload {
  css: string;
  exceptions: string[];
  generichide: boolean;
}

const injectedGenericSelectors = new Set<string>();
const pickedSelectors = new Set<string>();
let genericStyleEl: HTMLStyleElement | null = null;
let cachedExceptions: string[] = [];
let genericHideDisabled = true;
let genericScanTimer: ReturnType<typeof setTimeout> | null = null;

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

async function applyCosmeticShield(): Promise<void> {
  const url = window.location.href;
  if (!url.startsWith('http://') && !url.startsWith('https://')) return;

  try {
    const payload = (await ipcRenderer.invoke(IPC.SHIELD_GET_COSMETICS, url)) as CosmeticPayload;
    cachedExceptions = payload.exceptions ?? [];
    genericHideDisabled = Boolean(payload.generichide);

    if (payload.css) appendStyle('min-shield-cosmetic', payload.css);
    if (!genericHideDisabled) {
      void scanGenericCosmetics();
      startGenericCosmeticsObserver();
    }
  } catch {
    // Ignore transient navigation errors
  }
}

const seenCosmeticClasses = new Set<string>();
const seenCosmeticIds = new Set<string>();
const pendingCosmeticClasses = new Set<string>();
const pendingCosmeticIds = new Set<string>();

function collectElementClassIds(root: Element, classTarget: Set<string>, idTarget: Set<string>, limit: number): void {
  let count = 0;
  const inspect = (el: Element) => {
    if (el.id && !seenCosmeticIds.has(el.id)) {
      seenCosmeticIds.add(el.id);
      idTarget.add(el.id);
    }
    if (typeof el.className === 'string' && el.className) {
      for (const cls of el.className.split(/\s+/)) {
        if (cls && !seenCosmeticClasses.has(cls)) {
          seenCosmeticClasses.add(cls);
          classTarget.add(cls);
        }
      }
    }
    count += 1;
  };
  inspect(root);
  if (count >= limit) return;
  const descendants = root.querySelectorAll('[id], [class]');
  const max = Math.min(descendants.length, limit - count);
  for (let i = 0; i < max; i++) {
    inspect(descendants[i]);
  }
}

async function flushGenericCosmetics(classes: string[], ids: string[]): Promise<void> {
  if (genericHideDisabled || (classes.length === 0 && ids.length === 0)) return;
  try {
    const selectors = (await ipcRenderer.invoke(
      IPC.SHIELD_GET_HIDDEN_SELECTORS,
      classes.slice(0, 600),
      ids.slice(0, 300),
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

async function scanGenericCosmetics(): Promise<void> {
  if (genericHideDisabled || !document.body) return;
  const classSet = new Set<string>();
  const idSet = new Set<string>();
  collectElementClassIds(document.body, classSet, idSet, 1500);
  await flushGenericCosmetics([...classSet], [...idSet]);
}

function startGenericCosmeticsObserver(): void {
  if (!document.body) return;
  const obs = new MutationObserver((mutations) => {
    if (genericHideDisabled || document.hidden) return;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          collectElementClassIds(node as Element, pendingCosmeticClasses, pendingCosmeticIds, 250);
        }
      }
    }
    if (pendingCosmeticClasses.size === 0 && pendingCosmeticIds.size === 0) return;
    if (genericScanTimer) return;
    genericScanTimer = setTimeout(() => {
      genericScanTimer = null;
      const classes = [...pendingCosmeticClasses];
      const ids = [...pendingCosmeticIds];
      pendingCosmeticClasses.clear();
      pendingCosmeticIds.clear();
      void flushGenericCosmetics(classes, ids);
    }, 900);
  });
  obs.observe(document.body, { childList: true, subtree: true });
}

// ============================================================================
// Reader Mode (Official @mozilla/readability inside Isolated Closed Shadow DOM)
// Strict Allowlist HTML Sanitizer (eliminates XSS via svg/math/src/javascript:)
// ============================================================================
const ALLOWED_READER_TAGS = new Set([
  'ARTICLE', 'SECTION', 'DIV', 'P', 'BR', 'HR',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'UL', 'OL', 'LI', 'DL', 'DT', 'DD',
  'BLOCKQUOTE', 'PRE', 'CODE', 'SPAN', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'INS', 'MARK', 'SMALL', 'SUB', 'SUP', 'ABBR', 'TIME', 'CITE', 'Q',
  'A', 'IMG', 'FIGURE', 'FIGCAPTION', 'PICTURE', 'SOURCE',
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'CAPTION',
]);

const ALLOWED_ATTRS_BY_TAG: Record<string, Set<string>> = {
  A: new Set(['href', 'title']),
  IMG: new Set(['src', 'alt', 'title', 'width', 'height']),
  SOURCE: new Set(['srcset', 'type', 'media']),
  TH: new Set(['colspan', 'rowspan']),
  TD: new Set(['colspan', 'rowspan']),
  TIME: new Set(['datetime']),
  ABBR: new Set(['title']),
};

function isSafeReaderUrl(raw: string, allowDataImage = false): boolean {
  // Strip ASCII control characters and whitespace that can bypass naive prefix checks
  const cleaned = raw.replace(/[\u0000-\u0020\u007F]+/g, '').toLowerCase();
  if (!cleaned) return false;
  if (cleaned.startsWith('http://') || cleaned.startsWith('https://') || cleaned.startsWith('mailto:') || cleaned.startsWith('#') || cleaned.startsWith('/')) {
    return true;
  }
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(cleaned)) {
    return true;
  }
  return false;
}

function sanitizeReaderHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  const sanitizeNode = (node: Node): void => {
    const children = [...node.childNodes];
    for (const child of children) {
      if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.tagName.toUpperCase();

      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED' || tag === 'SVG' || tag === 'MATH' || tag === 'BASE' || tag === 'META' || tag === 'LINK' || tag === 'FORM' || tag === 'TEMPLATE') {
        el.remove();
        continue;
      }

      if (!ALLOWED_READER_TAGS.has(tag)) {
        // Unwrap unknown benign wrappers while sanitizing descendants
        sanitizeNode(el);
        while (el.firstChild) {
          el.parentNode?.insertBefore(el.firstChild, el);
        }
        el.remove();
        continue;
      }

      const allowedAttrs = ALLOWED_ATTRS_BY_TAG[tag] ?? new Set<string>();
      for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase();
        if (!allowedAttrs.has(name)) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (name === 'href') {
          if (!isSafeReaderUrl(attr.value, false)) {
            el.removeAttribute(attr.name);
          } else {
            el.setAttribute('rel', 'noopener noreferrer');
          }
        } else if (name === 'src') {
          if (!isSafeReaderUrl(attr.value, tag === 'IMG')) {
            el.removeAttribute(attr.name);
          }
        } else if (name === 'srcset') {
          const safeParts = attr.value
            .split(',')
            .map((part) => part.trim())
            .filter((part) => {
              const urlPart = part.split(/\s+/)[0] ?? '';
              return isSafeReaderUrl(urlPart, true);
            });
          if (safeParts.length === 0) el.removeAttribute(attr.name);
          else el.setAttribute('srcset', safeParts.join(', '));
        }
      }

      sanitizeNode(el);
    }
  };

  sanitizeNode(doc.body);
  return doc.body.innerHTML;
}

let readerHost: HTMLDivElement | null = null;
let currentReaderBlocks: string[] = [];

function closeReaderModeOverlay(): void {
  if (!readerHost) return;
  readerHost.remove();
  readerHost = null;
  currentReaderBlocks = [];
  document.documentElement.style.overflow = '';
  ipcRenderer.send(IPC.READER_STATE_CHANGED, false);
}

function toggleReaderModeOverlay(locale: Locale = 'vi'): boolean {
  if (readerHost) {
    closeReaderModeOverlay();
    return false;
  }

  const clone = document.cloneNode(true) as Document;
  const article = new Readability(clone).parse();
  if (!article || !article.content) {
    ipcRenderer.send(IPC.READER_STATE_CHANGED, false);
    return false;
  }

  // Extract clean text blocks from parsed article so Read Aloud can read inside closed Shadow DOM
  const parsedDoc = new DOMParser().parseFromString(article.content, 'text/html');
  const extractedBlocks: string[] = [];
  if (article.title?.trim()) extractedBlocks.push(article.title.trim());
  for (const el of parsedDoc.querySelectorAll('h1, h2, h3, p, li, blockquote')) {
    const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (t.length >= 15) extractedBlocks.push(t.slice(0, 1200));
    if (extractedBlocks.length >= 200) break;
  }
  currentReaderBlocks = extractedBlocks;

  const words = (article.textContent || '').trim().split(/\s+/).filter(Boolean).length;
  const readMins = Math.max(1, Math.round(words / 220));
  const cleanHtml = sanitizeReaderHtml(article.content);
  const isVi = locale === 'vi';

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
  const readTimeLabel = isVi ? `· ~${readMins} phút đọc` : `· ~${readMins} min read`;
  const closeLabel = isVi ? 'Đóng (Esc)' : 'Close (Esc)';
  bar.innerHTML = `
    <div class="bar-group">
      <strong style="letter-spacing:-0.01em">Min Reader</strong>
      <span style="color:var(--r-muted)">${readTimeLabel}</span>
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
      <button data-act="close">${closeLabel}</button>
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
      closeReaderModeOverlay();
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
  ipcRenderer.send(IPC.READER_STATE_CHANGED, true);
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

function startVisualElementPicker(locale: Locale = 'vi'): void {
  if (pickerCleanup) {
    pickerCleanup();
    pickerCleanup = null;
    return;
  }

  const isVi = locale === 'vi';
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;border:2px solid #7DA6B8;background:rgba(125,166,184,0.18);border-radius:4px;pointer-events:none;transition:all 60ms ease;';
  const label = document.createElement('div');
  label.style.cssText =
    'position:fixed;top:12px;left:50%;transform:translateX(-50%);padding:7px 14px;border-radius:8px;background:#182028;color:#eef2f6;border:1px solid rgba(125,166,184,0.45);font:12px "Segoe UI Variable Text",system-ui,sans-serif;box-shadow:0 10px 28px rgba(0,0,0,0.45);pointer-events:none;';
  label.textContent = isVi
    ? 'Min Element Picker — Bấm vào phần tử cần ẩn · Cuộn để chọn khối cha · Esc để hủy'
    : 'Min Element Picker — Click element to hide · Scroll up for parent · Esc to cancel';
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
    const sel = generateMinimalSelector(target);
    label.textContent = isVi
      ? `Ẩn: ${sel}  (Click để xác nhận · Esc hủy)`
      : `Hide: ${sel}  (Click to confirm · Esc cancel)`;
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
      pickedSelectors.add(selector);
      const css = [...pickedSelectors].map((s) => `${s} { display: none !important; }`).join('\n');
      appendStyle('min-shield-picked', css);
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
      ev.preventDefault();
      closeReaderModeOverlay();
    }
  },
  true,
);

// ============================================================================
// Origin-Strict Password Vault Autofill & Save Capture (Isolated Shadow DOM)
// ============================================================================
let autofillHost: HTMLDivElement | null = null;
let autofillKeyCleanup: (() => void) | null = null;
let lastCapturedCredKey = '';

function dismissAutofillPopup(): void {
  if (autofillKeyCleanup) {
    autofillKeyCleanup();
    autofillKeyCleanup = null;
  }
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
  const allInputs = [...scope.querySelectorAll('input')];
  const candidates = allInputs.filter((el) => {
    const t = (el.type || 'text').toLowerCase();
    return ['text', 'email', 'tel'].includes(t) && !el.disabled && !el.readOnly && el.offsetParent !== null;
  });
  const pwIdx = allInputs.indexOf(pwInput);
  for (let i = pwIdx - 1; i >= 0; i--) {
    if (candidates.includes(allInputs[i])) return allInputs[i];
  }
  return candidates[0] ?? null;
}

function tryCaptureCredentials(scope: ParentNode): void {
  const pwInput = scope.querySelector('input[type="password"]') as HTMLInputElement | null;
  if (!pwInput || !pwInput.value) return;
  const userInput = findUsernameInputForPassword(pwInput);
  const username = userInput?.value?.trim() || '';
  if (!username) return;

  const dedupeKey = `${window.location.origin}|${username}|${pwInput.value.length}`;
  if (dedupeKey === lastCapturedCredKey) return;
  lastCapturedCredKey = dedupeKey;
  setTimeout(() => {
    if (lastCapturedCredKey === dedupeKey) lastCapturedCredKey = '';
  }, 5000);

  ipcRenderer.send(IPC.VAULT_CAPTURE_SUBMIT, document.title, username, pwInput.value);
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
    const visibleMatches = matches.slice(0, 5);
    const rect = anchorInput.getBoundingClientRect();
    const popupW = Math.min(340, Math.max(220, Math.round(rect.width)));
    const estH = 38 + visibleMatches.length * 44;

    // Clamp cleanly inside viewport (flip above input if bottom overflows)
    const clampedLeft = Math.max(8, Math.min(window.innerWidth - popupW - 8, Math.round(rect.left)));
    const clampedTop =
      rect.bottom + 4 + estH > window.innerHeight - 8 && rect.top - estH - 4 > 8
        ? Math.round(rect.top - estH - 4)
        : Math.max(8, Math.min(window.innerHeight - estH - 8, Math.round(rect.bottom + 4)));

    autofillHost = document.createElement('div');
    autofillHost.style.cssText = `position:fixed;left:${clampedLeft}px;top:${clampedTop}px;z-index:2147483647;`;
    const shadow = autofillHost.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
      .box {
        width: ${popupW}px;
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
      button:hover, button.active { background: rgba(125,166,184,0.22); }
      .sub { font-size: 11px; color: #8d9aa8; }
    `;

    const box = document.createElement('div');
    box.className = 'box';
    const hdr = document.createElement('div');
    hdr.className = 'hdr';
    hdr.textContent = 'Min Vault Autofill';
    box.appendChild(hdr);

    const buttons: HTMLButtonElement[] = [];
    let selectedIdx = 0;

    const applyMatch = async (id: string) => {
      try {
        const creds = (await ipcRenderer.invoke(IPC.VAULT_AUTOFILL_REQUEST, id)) as {
          username: string;
          password: string;
        } | null;
        if (creds) {
          const userInput = findUsernameInputForPassword(pwInput);
          if (userInput && creds.username) setNativeInputValue(userInput, creds.username);
          setNativeInputValue(pwInput, creds.password);
        }
      } catch {
        // Ignore
      } finally {
        dismissAutofillPopup();
      }
    };

    const syncHighlight = () => {
      buttons.forEach((b, i) => b.classList.toggle('active', i === selectedIdx));
    };

    for (const [idx, m] of visibleMatches.entries()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const strong = document.createElement('strong');
      strong.textContent = m.username || m.title;
      const sub = document.createElement('span');
      sub.className = 'sub';
      sub.textContent = `${m.title} · ••••••••`;
      btn.append(strong, sub);
      btn.addEventListener('mouseenter', () => {
        selectedIdx = idx;
        syncHighlight();
      });
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        void applyMatch(m.id);
      });
      buttons.push(btn);
      box.appendChild(btn);
    }

    syncHighlight();
    shadow.append(style, box);
    document.documentElement.appendChild(autofillHost);

    const onKeyDown = (e: KeyboardEvent) => {
      if (!autofillHost) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        dismissAutofillPopup();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedIdx = (selectedIdx + 1) % visibleMatches.length;
        syncHighlight();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedIdx = (selectedIdx - 1 + visibleMatches.length) % visibleMatches.length;
        syncHighlight();
      } else if (e.key === 'Enter' && e.altKey) {
        e.preventDefault();
        void applyMatch(visibleMatches[selectedIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    autofillKeyCleanup = () => window.removeEventListener('keydown', onKeyDown, true);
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
    const formPw = (target.form || document).querySelector('input[type="password"]') as HTMLInputElement | null;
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
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  if (autofillHost && !path.includes(autofillHost) && !(e.target instanceof HTMLInputElement)) {
    dismissAutofillPopup();
  }

  // SPA login capture: strictly trigger only on genuine submit/login buttons (ignore password-eye/toggle/clear buttons)
  const btn = (e.target as HTMLElement | null)?.closest('button, input[type="submit"], [role="button"]') as HTMLElement | null;
  if (btn) {
    const tag = btn.tagName.toLowerCase();
    const btnType = (btn.getAttribute('type') || '').toLowerCase();
    const labelText = [
      btn.textContent || '',
      btn.getAttribute('aria-label') || '',
      btn.getAttribute('title') || '',
      btn.getAttribute('name') || '',
      btn.className && typeof btn.className === 'string' ? btn.className : '',
    ]
      .join(' ')
      .toLowerCase();

    const isUtilityToggle =
      /\b(show|hide|reveal|toggle|eye|visibility|clear|reset|cancel|close|back|forgot|resend)\b|hiện|ẩn|xóa|hủy|quên/.test(
        labelText,
      );
    const isExplicitSubmit =
      (tag === 'input' && btnType === 'submit') ||
      (tag === 'button' && (btnType === 'submit' || (btnType === '' && Boolean(btn.closest('form')))));
    const isAuthActionLabel =
      /\b(sign\s*in|log\s*in|login|signin|submit|continue|next|register|sign\s*up|create\s*account)\b|đăng\s*nhập|đăng\s*ký|tiếp\s*tục/.test(
        labelText,
      );

    if (!isUtilityToggle && (isExplicitSubmit || isAuthActionLabel)) {
      const form = btn.closest('form');
      tryCaptureCredentials(form || document);
    }
  }
}, true);

window.addEventListener(
  'submit',
  (ev) => {
    const form = ev.target;
    if (!(form instanceof HTMLFormElement)) return;
    tryCaptureCredentials(form);
    if (formDirtySent) {
      formDirtySent = false;
      ipcRenderer.send(IPC.CONTENT_FORM_DIRTY, false);
    }
  },
  true,
);

window.addEventListener(
  'reset',
  () => {
    if (formDirtySent) {
      formDirtySent = false;
      ipcRenderer.send(IPC.CONTENT_FORM_DIRTY, false);
    }
  },
  true,
);

ipcRenderer.on(IPC.READER_TOGGLE, (_e, locale?: Locale) => {
  toggleReaderModeOverlay(locale ?? 'vi');
});

ipcRenderer.on(IPC.PICKER_START, (_e, locale?: Locale) => {
  startVisualElementPicker(locale ?? 'vi');
});

// ---------------- Built-in Page Translation (Chrome style) ----------------
let pageTranslated = false;
let translatingInFlight = false;
const originalTextNodes = new WeakMap<Text, string>();
const translatedNodes: Text[] = [];

function collectTranslatableTextNodes(): Text[] {
  const visible: Text[] = [];
  const rest: Text[] = [];
  const root = document.body;
  if (!root) return [];
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'TEXTAREA', 'INPUT', 'SELECT', 'SVG', 'MATH']);
  const vh = window.innerHeight || 900;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (SKIP_TAGS.has(parent.tagName) || parent.closest('#min-reader-host, #min-tts-bar, #min-translate-popup')) {
        return NodeFilter.FILTER_REJECT;
      }
      const txt = node.nodeValue?.trim() ?? '';
      if (txt.length < 2 || /^[\d\s.,:;!?+\-*/=()[\]{}<>/@#$%^&|~`"'\\]+$/.test(txt)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let cur: Node | null;
  let total = 0;
  while ((cur = walker.nextNode()) && total < 1500) {
    const textNode = cur as Text;
    const rect = textNode.parentElement?.getBoundingClientRect();
    if (rect && rect.bottom >= 0 && rect.top <= vh * 1.5) {
      visible.push(textNode);
    } else {
      rest.push(textNode);
    }
    total += 1;
  }
  return [...visible, ...rest];
}

async function toggleFullPageTranslate(targetLang: string): Promise<void> {
  if (translatingInFlight) return;
  if (pageTranslated) {
    for (const node of translatedNodes.splice(0)) {
      const orig = originalTextNodes.get(node);
      if (orig !== undefined && node.isConnected) {
        node.nodeValue = orig;
      }
    }
    pageTranslated = false;
    ipcRenderer.send(IPC.TRANSLATE_STATE_CHANGED, false);
    return;
  }

  const nodes = collectTranslatableTextNodes();
  if (nodes.length === 0) return;

  translatingInFlight = true;
  try {
    const CHUNK = 60;
    for (let i = 0; i < nodes.length; i += CHUNK) {
      const slice = nodes.slice(i, i + CHUNK);
      const texts = slice.map((n) => n.nodeValue ?? '');
      const translated = (await ipcRenderer.invoke(IPC.TRANSLATE_BATCH, texts, targetLang)) as string[];
      for (let j = 0; j < slice.length; j++) {
        const node = slice[j];
        const nextText = translated[j];
        if (nextText && node.isConnected) {
          if (!originalTextNodes.has(node)) {
            originalTextNodes.set(node, node.nodeValue ?? '');
          }
          node.nodeValue = nextText;
          translatedNodes.push(node);
        }
      }
    }
    pageTranslated = true;
    ipcRenderer.send(IPC.TRANSLATE_STATE_CHANGED, true);
  } catch {
    // Ignore network error
  } finally {
    translatingInFlight = false;
  }
}

function showSelectionTranslatePopup(payload: { original: string; translated: string; locale: Locale }): void {
  document.getElementById('min-translate-popup')?.remove();
  const box = document.createElement('div');
  box.id = 'min-translate-popup';
  Object.assign(box.style, {
    position: 'fixed',
    right: '20px',
    bottom: '20px',
    zIndex: '2147483646',
    maxWidth: '380px',
    width: 'calc(100vw - 40px)',
    background: '#1B222A',
    color: '#EEF2F6',
    border: '1px solid rgba(255,255,255,0.14)',
    borderRadius: '12px',
    padding: '14px 16px',
    boxShadow: '0 14px 40px rgba(0,0,0,0.45)',
    fontFamily: "'Segoe UI Variable Text', system-ui, sans-serif",
    fontSize: '13.5px',
    lineHeight: '1.5',
  });

  const head = document.createElement('div');
  Object.assign(head.style, { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' });
  const title = document.createElement('strong');
  title.textContent = payload.locale === 'vi' ? 'Bản dịch nhanh' : 'Quick Translation';
  title.style.fontSize = '12.5px';
  title.style.color = '#7DA6B8';

  const closeBtn = document.createElement('button');
  closeBtn.textContent = '×';
  Object.assign(closeBtn.style, {
    background: 'transparent',
    border: 'none',
    color: '#98A6B5',
    fontSize: '18px',
    cursor: 'pointer',
    lineHeight: '1',
  });
  closeBtn.onclick = () => box.remove();
  head.append(title, closeBtn);

  const translatedEl = document.createElement('div');
  translatedEl.textContent = payload.translated;
  translatedEl.style.marginBottom = '10px';
  translatedEl.style.whiteSpace = 'pre-wrap';

  const footer = document.createElement('div');
  Object.assign(footer.style, { display: 'flex', justifyContent: 'flex-end' });
  const copyBtn = document.createElement('button');
  copyBtn.textContent = payload.locale === 'vi' ? 'Sao chép' : 'Copy';
  Object.assign(copyBtn.style, {
    background: 'rgba(125,166,184,0.2)',
    color: '#EEF2F6',
    border: '1px solid rgba(125,166,184,0.45)',
    borderRadius: '6px',
    padding: '4px 10px',
    fontSize: '12px',
    cursor: 'pointer',
  });
  copyBtn.onclick = () => {
    void navigator.clipboard?.writeText(payload.translated).catch(() => {});
    copyBtn.textContent = payload.locale === 'vi' ? 'Đã sao chép ✓' : 'Copied ✓';
  };
  footer.append(copyBtn);

  box.append(head, translatedEl, footer);
  document.documentElement.appendChild(box);
}

ipcRenderer.on(IPC.TRANSLATE_TOGGLE_PAGE, (_e, payload?: { targetLang?: string }) => {
  void toggleFullPageTranslate(payload?.targetLang || 'vi');
});

ipcRenderer.on(
  IPC.TRANSLATE_SELECTION,
  (_e, payload: { original: string; translated: string; locale: Locale }) => {
    showSelectionTranslatePopup(payload);
  },
);

// ---------------- Built-in Read Aloud TTS (Edge style, System Web Speech API) ----------------
let readAloudActive = false;
let readAloudPaused = false;
let readAloudRate = 1.0;
let readAloudIndex = 0;
let readAloudLocale: Locale = 'vi';
let readAloudGeneration = 0;
let readAloudBlocks: Array<{ el: HTMLElement | null; text: string }> = [];
let readAloudVoiceUri = '';
let highlightedEl: HTMLElement | null = null;
let voicesListenerAttached = false;

function clearReadAloudHighlight(): void {
  if (highlightedEl) {
    highlightedEl.style.outline = '';
    highlightedEl.style.backgroundColor = '';
    highlightedEl = null;
  }
}

function stopReadAloud(): void {
  readAloudGeneration += 1;
  readAloudActive = false;
  readAloudPaused = false;
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // Ignore
  }
  clearReadAloudHighlight();
  document.getElementById('min-tts-bar')?.remove();
  ipcRenderer.send(IPC.READ_ALOUD_STATE_CHANGED, false);
}

function collectReadAloudBlocks(): Array<{ el: HTMLElement | null; text: string }> {
  // When Reader Mode is active inside closed Shadow DOM, read directly from parsed article blocks
  if (readerHost && currentReaderBlocks.length > 0) {
    return currentReaderBlocks.map((text) => ({ el: null, text }));
  }

  const root = document.querySelector('article, main, [role="main"]') || document.body;
  if (!root) return [];

  const blocks: Array<{ el: HTMLElement | null; text: string }> = [];
  const candidates = root.querySelectorAll<HTMLElement>('h1, h2, h3, p, li, blockquote');
  for (const el of candidates) {
    if (el.closest('#min-tts-bar, #min-translate-popup, nav, header, footer')) continue;
    const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
    if (text.length >= 20) {
      blocks.push({ el, text: text.slice(0, 1200) });
    }
    if (blocks.length >= 160) break;
  }
  if (blocks.length === 0) {
    const raw = (root.textContent || '').replace(/\s+/g, ' ').trim();
    if (raw.length >= 10) {
      for (let i = 0; i < Math.min(raw.length, 6000); i += 400) {
        blocks.push({ el: null, text: raw.slice(i, i + 400) });
      }
    }
  }
  return blocks;
}

function ensureVoicesChangedListener(): void {
  if (voicesListenerAttached || !window.speechSynthesis) return;
  voicesListenerAttached = true;
  window.speechSynthesis.addEventListener('voiceschanged', () => {
    if (readAloudActive) {
      renderReadAloudBar(readAloudLocale);
    }
  });
}

function speakBlockAt(idx: number, locale: Locale): void {
  if (!readAloudActive || !window.speechSynthesis) return;
  if (idx < 0 || idx >= readAloudBlocks.length) {
    stopReadAloud();
    return;
  }
  readAloudLocale = locale;
  readAloudIndex = idx;
  readAloudPaused = false;
  const myGen = ++readAloudGeneration;
  const block = readAloudBlocks[idx];
  window.speechSynthesis.cancel();
  clearReadAloudHighlight();

  if (block.el && block.el.isConnected) {
    highlightedEl = block.el;
    block.el.style.outline = '2px solid rgba(125,166,184,0.85)';
    block.el.style.backgroundColor = 'rgba(125,166,184,0.14)';
    block.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const utter = new SpeechSynthesisUtterance(block.text);
  utter.rate = readAloudRate;
  const voices = window.speechSynthesis.getVoices();
  const chosen =
    (readAloudVoiceUri ? voices.find((v) => v.voiceURI === readAloudVoiceUri) : null) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(document.documentElement.lang?.slice(0, 2).toLowerCase() || locale)) ||
    voices[0];
  if (chosen) utter.voice = chosen;

  utter.onend = () => {
    if (myGen !== readAloudGeneration) return;
    if (readAloudActive && !readAloudPaused) {
      speakBlockAt(readAloudIndex + 1, locale);
    }
  };
  utter.onerror = (ev) => {
    if (myGen !== readAloudGeneration) return;
    const errCode = (ev as SpeechSynthesisErrorEvent | undefined)?.error;
    if (errCode === 'interrupted' || errCode === 'canceled') return;
    if (readAloudActive && !readAloudPaused) {
      speakBlockAt(readAloudIndex + 1, locale);
    }
  };

  ensureVoicesChangedListener();
  window.speechSynthesis.speak(utter);
  renderReadAloudBar(locale);
}

function renderReadAloudBar(locale: Locale): void {
  let bar = document.getElementById('min-tts-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'min-tts-bar';
    Object.assign(bar.style, {
      position: 'fixed',
      top: '14px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '2147483647',
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      padding: '8px 14px',
      borderRadius: '999px',
      background: 'rgba(22, 28, 35, 0.96)',
      color: '#EEF2F6',
      border: '1px solid rgba(125,166,184,0.45)',
      boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
      fontFamily: "'Segoe UI Variable Text', system-ui, sans-serif",
      fontSize: '12.5px',
    });
    document.documentElement.appendChild(bar);
  }
  bar.textContent = '';

  const mkBtn = (label: string, onClick: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    Object.assign(b.style, {
      background: 'rgba(255,255,255,0.08)',
      color: '#EEF2F6',
      border: '1px solid rgba(255,255,255,0.12)',
      borderRadius: '6px',
      padding: '3px 9px',
      fontSize: '12px',
      cursor: 'pointer',
    });
    b.onclick = onClick;
    return b;
  };

  const status = document.createElement('span');
  status.textContent = `${locale === 'vi' ? 'Đọc to' : 'Read Aloud'} (${readAloudIndex + 1}/${readAloudBlocks.length})`;
  status.style.color = '#7DA6B8';
  status.style.fontWeight = '600';

  const prevBtn = mkBtn('⏮', () => speakBlockAt(Math.max(0, readAloudIndex - 1), locale));
  const toggleBtn = mkBtn(readAloudPaused ? '▶' : '⏸', () => {
    if (!window.speechSynthesis) return;
    if (readAloudPaused) {
      readAloudPaused = false;
      window.speechSynthesis.resume();
    } else {
      readAloudPaused = true;
      window.speechSynthesis.pause();
    }
    renderReadAloudBar(locale);
  });
  const nextBtn = mkBtn('⏭', () => speakBlockAt(readAloudIndex + 1, locale));

  const rateSel = document.createElement('select');
  Object.assign(rateSel.style, {
    background: '#1C242D',
    color: '#EEF2F6',
    border: '1px solid rgba(255,255,255,0.15)',
    borderRadius: '6px',
    padding: '3px 6px',
    fontSize: '12px',
  });
  for (const r of [0.75, 1.0, 1.25, 1.5, 1.75, 2.0]) {
    const opt = document.createElement('option');
    opt.value = String(r);
    opt.textContent = `${r}x`;
    if (r === readAloudRate) opt.selected = true;
    rateSel.appendChild(opt);
  }
  rateSel.onchange = () => {
    readAloudRate = Number(rateSel.value) || 1.0;
    speakBlockAt(readAloudIndex, locale);
  };

  const voices = window.speechSynthesis?.getVoices() ?? [];
  const voiceSel = document.createElement('select');
  Object.assign(voiceSel.style, {
    background: '#1C242D',
    color: '#EEF2F6',
    border: '1px solid rgba(255,255,255,0.15)',
    borderRadius: '6px',
    padding: '3px 6px',
    fontSize: '12px',
    maxWidth: '150px',
  });
  for (const v of voices.slice(0, 30)) {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    if (v.voiceURI === readAloudVoiceUri) opt.selected = true;
    voiceSel.appendChild(opt);
  }
  voiceSel.onchange = () => {
    readAloudVoiceUri = voiceSel.value;
    speakBlockAt(readAloudIndex, locale);
  };

  const stopBtn = mkBtn('✕', () => stopReadAloud());
  bar.append(status, prevBtn, toggleBtn, nextBtn, rateSel, voiceSel, stopBtn);
}

ipcRenderer.on(IPC.READ_ALOUD_TOGGLE, (_e, payload?: { locale?: Locale }) => {
  const locale = payload?.locale ?? 'vi';
  if (readAloudActive) {
    stopReadAloud();
    return;
  }
  if (!('speechSynthesis' in window)) return;
  readAloudBlocks = collectReadAloudBlocks();
  if (readAloudBlocks.length === 0) return;
  readAloudActive = true;
  readAloudPaused = false;
  ipcRenderer.send(IPC.READ_ALOUD_STATE_CHANGED, true);
  speakBlockAt(0, locale);
});

window.addEventListener('beforeunload', () => {
  if (readAloudActive) {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // Ignore
    }
  }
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

const resetFormDirtyOnNav = () => {
  if (formDirtySent) {
    formDirtySent = false;
    ipcRenderer.send(IPC.CONTENT_FORM_DIRTY, false);
  }
};
window.addEventListener('popstate', resetFormDirtyOnNav);
window.addEventListener('hashchange', resetFormDirtyOnNav);

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void applyCosmeticShield(), { once: true });
} else {
  void applyCosmeticShield();
}
