import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  type Component,
} from 'solid-js';
import { Plus, Search, X } from 'lucide-solid';
import {
  DEFAULT_SETTINGS,
  formatFriendlyDate,
  getDict,
  type BrowserSnapshot,
  type SpeedDialItem,
} from '@minbrowser/shared';
import nordicSlateBg from '../../assets/nordic-slate-bg.jpg';

const BRAND_GLYPHS: Record<string, string> = {
  'github.com': 'GH',
  'youtube.com': '▶',
  'notion.so': 'N',
  'figma.com': 'Fg',
  'google.com': 'G',
  'vi.wikipedia.org': 'W',
  'reddit.com': 'r/',
  'stackoverflow.com': 'SO',
};

export const NewTabApp: Component = () => {
  const api = window.minInternal;
  const [now, setNow] = createSignal(new Date());
  const [query, setQuery] = createSignal('');
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot | null>(null);
  const [dialItems, setDialItems] = createSignal<SpeedDialItem[]>([]);
  const [addingModal, setAddingModal] = createSignal(false);
  const [editingId, setEditingId] = createSignal<string | null>(null);
  const [newTitle, setNewTitle] = createSignal('');
  const [newUrl, setNewUrl] = createSignal('');

  const settings = createMemo(() => snapshot()?.settings ?? DEFAULT_SETTINGS);
  const dict = createMemo(() => getDict(settings().locale));

  createEffect(() => {
    const s = settings();
    const mode =
      s.colorMode === 'system'
        ? window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : s.colorMode;
    document.documentElement.dataset.theme = s.themePreset;
    document.documentElement.dataset.mode = mode;
  });

  onMount(() => {
    const tick = setInterval(() => setNow(new Date()), 1000);
    let offState: (() => void) | undefined;
    let offPrompt: (() => void) | undefined;

    if (api) {
      void api.getSnapshot().then((s) => setSnapshot(s));
      void api.listSpeedDial().then((items) => setDialItems(items));
      offState = api.onStateUpdated((next) => {
        setSnapshot(next);
        void api.listSpeedDial().then((items) => setDialItems(items));
      });
      offPrompt = api.onInlinePrompt((p) => {
        if (p.kind === 'edit-speed-dial') {
          setEditingId(p.id);
          setNewTitle(p.title);
          setNewUrl(p.url);
          setAddingModal(true);
        }
      });
    }

    onCleanup(() => {
      clearInterval(tick);
      offState?.();
      offPrompt?.();
    });
  });

  const formattedClock = createMemo(() => {
    const d = now();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  });

  const formattedDate = createMemo(() => formatFriendlyDate(now(), settings().locale));

  const onSearchSubmit = (e: Event) => {
    e.preventDefault();
    const q = query().trim();
    if (!q || !api) return;
    void api.navigate(q);
  };

  const onAddShortcut = async (e: Event) => {
    e.preventDefault();
    if (!api || !newUrl().trim()) return;
    const editId = editingId();
    const updated = editId
      ? await api.updateSpeedDial({
          id: editId,
          title: newTitle().trim(),
          url: newUrl().trim(),
        })
      : await api.addSpeedDial({
          title: newTitle().trim(),
          url: newUrl().trim(),
        });
    setDialItems(updated);
    setEditingId(null);
    setNewTitle('');
    setNewUrl('');
    setAddingModal(false);
  };

  const onRemoveShortcut = async (id: string, e: MouseEvent) => {
    e.stopPropagation();
    if (!api) return;
    const updated = await api.removeSpeedDial(id);
    setDialItems(updated);
  };

  const blockedCount = () => snapshot()?.shield.totalBlocked ?? 0;
  const savedMB = () => snapshot()?.eco.estimatedSavedMB ?? 0;

  return (
    <div class="ntp-root">
      {/* Backdrop layers */}
      <Show when={settings().newTabWallpaper === 'nordic-mist'}>
        <img class="ntp-backdrop-img" src={nordicSlateBg} alt="" />
        <div class="ntp-scrim" />
      </Show>
      <Show when={settings().newTabWallpaper === 'subtle-grain'}>
        <div class="ntp-grain" />
      </Show>

      <main class="ntp-content">
        <Show when={settings().newTabShowClock}>
          <div class="ntp-clock-block">
            <div class="ntp-clock">{formattedClock()}</div>
            <div class="ntp-date">{formattedDate()}</div>
          </div>
        </Show>

        <form class="ntp-search-form" onSubmit={onSearchSubmit}>
          <Search size={16} color="var(--text-muted)" />
          <input
            class="ntp-search-input"
            type="text"
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
            placeholder={dict().searchPlaceholder}
            autofocus
          />
          <span class="ntp-kbd">Ctrl+K</span>
        </form>

        <Show when={settings().newTabShowSpeedDial}>
          <section class="ntp-dial-grid">
            <For each={dialItems()}>
              {(item) => (
                <div
                  class="ntp-dial-card"
                  role="button"
                  tabIndex={0}
                  onClick={() => void api?.navigate(item.url)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    void api?.showContextMenu({
                      kind: 'speed-dial',
                      itemId: item.id,
                      url: item.url,
                      title: item.title,
                      x: e.clientX,
                      y: e.clientY,
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void api?.navigate(item.url);
                  }}
                >
                  <button
                    class="ntp-dial-del"
                    onClick={(e) => void onRemoveShortcut(item.id, e)}
                    title="Remove"
                  >
                    <X size={12} />
                  </button>
                  <div class="ntp-dial-icon">
                    {BRAND_GLYPHS[item.domain] ?? (item.title[0] || 'W').toUpperCase()}
                  </div>
                  <span class="ntp-dial-title">{item.title}</span>
                </div>
              )}
            </For>
          </section>
        </Show>
      </main>

      {/* Subtle bottom-left shortcut trigger symmetric with telemetry */}
      <Show when={settings().newTabShowSpeedDial && dialItems().length < 12}>
        <button
          class="ntp-add-corner"
          onClick={() => {
            setEditingId(null);
            setNewTitle('');
            setNewUrl('');
            setAddingModal(true);
          }}
        >
          <Plus size={13} />
          <span>{dict().newTab.addShortcut}</span>
        </button>
      </Show>

      {/* Whisper-quiet Shield + Eco Telemetry */}
      <Show when={settings().newTabShowTelemetry}>
        <button class="ntp-telemetry" onClick={() => void api?.navigate('min://settings')}>
          <span class="ntp-dot" />
          <span>
            {blockedCount().toLocaleString('vi-VN')} {dict().newTab.adsBlocked}
          </span>
          <span>·</span>
          <span>
            {dict().newTab.ramSaved} {savedMB()} MB RAM
          </span>
        </button>
      </Show>

      {/* Add Speed Dial Modal */}
      <Show when={addingModal()}>
        <div class="ntp-modal-backdrop" onClick={() => setAddingModal(false)}>
          <form class="ntp-modal" onClick={(e) => e.stopPropagation()} onSubmit={onAddShortcut}>
            <div style={{ 'font-size': '15px', 'font-weight': 600 }}>
              {editingId() ? dict().contextMenu.editShortcutTitle : dict().newTab.addShortcut}
            </div>
            <label class="ntp-field">
              <span>{dict().newTab.shortcutTitle}</span>
              <input
                type="text"
                value={newTitle()}
                onInput={(e) => setNewTitle(e.currentTarget.value)}
                placeholder="Linear"
              />
            </label>
            <label class="ntp-field">
              <span>{dict().newTab.shortcutUrl}</span>
              <input
                type="text"
                value={newUrl()}
                onInput={(e) => setNewUrl(e.currentTarget.value)}
                placeholder="https://linear.app"
                required
              />
            </label>
            <div class="ntp-modal-actions">
              <button type="button" class="btn-ghost" onClick={() => setAddingModal(false)}>
                {dict().newTab.cancel}
              </button>
              <button type="submit" class="btn-accent">
                {dict().newTab.save}
              </button>
            </div>
          </form>
        </div>
      </Show>
    </div>
  );
};
