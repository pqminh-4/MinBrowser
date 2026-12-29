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
import { createStore, reconcile } from 'solid-js/store';
import { EyeOff, Pencil, Plus, Search, X } from 'lucide-solid';
import {
  extractHostname,
  formatFriendlyDate,
  normalizeUserUrl,
  type SpeedDialItem,
} from '@minbrowser/shared';
import nordicBgUrl from '../../assets/nordic-slate-bg.webp';
import { useInternalPage } from '../shared/useInternalPage';

const BRAND_GLYPHS: Record<string, string> = {
  'github.com': 'GH',
  'youtube.com': 'YT',
  'notion.so': 'N',
  'figma.com': 'F',
  'google.com': 'G',
  'vi.wikipedia.org': 'W',
  'reddit.com': 'R',
  'stackoverflow.com': 'SO',
};

export const NewTabApp: Component = () => {
  const [now, setNow] = createSignal(new Date());
  const [query, setQuery] = createSignal('');
  const [store, setStore] = createStore<{ speedDial: SpeedDialItem[] }>({ speedDial: [] });
  const [modalMode, setModalMode] = createSignal<'closed' | 'add' | 'edit'>('closed');
  const [editingId, setEditingId] = createSignal<string | null>(null);
  const [newTitle, setNewTitle] = createSignal('');
  const [newUrl, setNewUrl] = createSignal('');
  const [modalError, setModalError] = createSignal('');
  const [draggingId, setDraggingId] = createSignal<string | null>(null);
  const [dragOverId, setDragOverId] = createSignal<string | null>(null);
  const [failedFavicons, setFailedFavicons] = createSignal<Record<string, boolean>>({});

  let refreshSeq = 0;

  const refreshSpeedDial = async () => {
    const seq = ++refreshSeq;
    try {
      const list = await window.minInternal!.listSpeedDial();
      if (seq === refreshSeq) {
        setStore('speedDial', reconcile(list, { key: 'id' }));
      }
    } catch {
      // Ignore
    }
  };

  const { api, snapshot, settings, dict, numLocale, isIncognito } = useInternalPage(
    (d) => d.newTabTitle,
  );

  createEffect(() => {
    if (!settings().newTabShowClock || isIncognito()) return;
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 15_000);
    onCleanup(() => clearInterval(timer));
  });

  onMount(() => {
    void refreshSpeedDial();

    const offPrompt = api.onInlinePrompt((p) => {
      if (p.kind === 'edit-speed-dial') {
        setEditingId(p.id);
        setNewTitle(p.title);
        setNewUrl(p.url);
        setModalError('');
        setModalMode('edit');
      }
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && modalMode() !== 'closed') {
        e.preventDefault();
        setModalMode('closed');
      }
    };
    window.addEventListener('keydown', onKey);

    onCleanup(() => {
      offPrompt();
      window.removeEventListener('keydown', onKey);
    });
  });

  const timeString = createMemo(() => {
    const d = now();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });

  const dateString = createMemo(() => formatFriendlyDate(now(), settings().locale));

  const onSearchSubmit = (e: Event) => {
    e.preventDefault();
    const q = query().trim();
    if (!q) return;
    void api.navigate(q);
  };

  const openAddModal = () => {
    setEditingId(null);
    setNewTitle('');
    setNewUrl('');
    setModalError('');
    setModalMode('add');
  };

  const openEditModal = (item: SpeedDialItem) => {
    setEditingId(item.id);
    setNewTitle(item.title);
    setNewUrl(item.url);
    setModalError('');
    setModalMode('edit');
  };

  const onSaveShortcut = async (e: Event) => {
    e.preventDefault();
    const normalized = normalizeUserUrl(newUrl(), false);
    if (!normalized) {
      setModalError(dict().common.invalidUrl);
      return;
    }
    const title = newTitle().trim() || extractHostname(normalized);
    try {
      const res =
        modalMode() === 'edit' && editingId()
          ? await api.updateSpeedDial({ id: editingId()!, title, url: normalized })
          : await api.addSpeedDial({ title, url: normalized });
      if (!res.ok) {
        setModalError(dict().common.invalidUrl);
        return;
      }
      setStore('speedDial', reconcile(res.items, { key: 'id' }));
      setNewTitle('');
      setNewUrl('');
      setEditingId(null);
      setModalError('');
      setModalMode('closed');
    } catch {
      setModalError(dict().common.actionFailed);
    }
  };

  const onRemoveShortcut = async (e: Event, id: string) => {
    e.stopPropagation();
    const updated = await api.removeSpeedDial(id);
    setStore('speedDial', reconcile(updated, { key: 'id' }));
  };

  const onDropDial = async (targetId: string) => {
    const srcId = draggingId();
    setDraggingId(null);
    setDragOverId(null);
    if (!srcId || srcId === targetId) return;
    const ids = store.speedDial.map((x) => x.id);
    const fromIdx = ids.indexOf(srcId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved);
    const updated = await api.reorderSpeedDial(ids);
    setStore('speedDial', reconcile(updated, { key: 'id' }));
  };

  return (
    <div class="ntp-root" classList={{ 'has-wallpaper': !isIncognito() && settings().newTabWallpaper === 'nordic-mist' }}>
      <Show when={!isIncognito() && settings().newTabWallpaper === 'nordic-mist'}>
        <img class="ntp-backdrop-img" src={nordicBgUrl} alt="" />
        <div class="ntp-scrim" />
      </Show>
      <Show when={!isIncognito() && settings().newTabWallpaper === 'subtle-grain'}>
        <div class="ntp-grain" />
      </Show>

      <div class="ntp-content">
        <Show
          when={!isIncognito()}
          fallback={
            <div class="ntp-incognito-card">
              <EyeOff size={28} color="var(--text-secondary)" />
              <div class="ntp-incognito-title">{dict().newTab.incognitoTitle}</div>
              <div class="ntp-incognito-desc">{dict().newTab.incognitoDesc}</div>
            </div>
          }
        >
          <Show when={settings().newTabShowClock}>
            <div class="ntp-clock-block">
              <div class="ntp-clock">{timeString()}</div>
              <div class="ntp-date">{dateString()}</div>
            </div>
          </Show>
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
          <Show when={query().length > 0}>
            <button type="button" class="ntp-search-clear" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          </Show>
        </form>

        <Show when={!isIncognito() && settings().newTabShowSpeedDial}>
          <div class="ntp-dial-grid">
            <For each={store.speedDial}>
              {(item) => {
                const glyph = () =>
                  BRAND_GLYPHS[item.domain] ?? (item.title[0] || item.domain[0] || '•').toUpperCase();
                // Privacy-first: use strictly local cached favicons (zero outbound requests to google.com/s2/favicons)
                const faviconUrl = () => item.faviconDataUrl || '';
                const showFavicon = () => Boolean(faviconUrl()) && !failedFavicons()[item.id];

                return (
                  <div
                    class="ntp-dial-card"
                    classList={{ 'drag-over': dragOverId() === item.id }}
                    role="button"
                    tabIndex={0}
                    draggable={true}
                    onDragStart={(e) => {
                      setDraggingId(item.id);
                      e.dataTransfer?.setData('text/plain', item.id);
                    }}
                    onDragOver={(e) => {
                      if (!draggingId() || draggingId() === item.id) return;
                      e.preventDefault();
                      setDragOverId(item.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverId() === item.id) setDragOverId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      void onDropDial(item.id);
                    }}
                    onDragEnd={() => {
                      setDraggingId(null);
                      setDragOverId(null);
                    }}
                    onClick={() => void api.navigate(item.url)}
                    onMouseDown={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        void api.createTab(item.url);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      void api.showContextMenu({
                        kind: 'speed-dial',
                        itemId: item.id,
                        url: item.url,
                        title: item.title,
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void api.navigate(item.url);
                      }
                    }}
                    title={item.url}
                  >
                    <div class="ntp-dial-actions">
                      <button
                        type="button"
                        class="ntp-dial-act-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditModal(item);
                        }}
                        title={dict().newTab.editShortcut}
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        type="button"
                        class="ntp-dial-act-btn"
                        onClick={(e) => void onRemoveShortcut(e, item.id)}
                        title={dict().newTab.removeShortcut}
                      >
                        <X size={11} />
                      </button>
                    </div>
                    <div class="ntp-dial-icon">
                      <Show when={showFavicon()} fallback={glyph()}>
                        <img
                          src={faviconUrl()}
                          alt=""
                          onError={() => setFailedFavicons((prev) => ({ ...prev, [item.id]: true }))}
                        />
                      </Show>
                    </div>
                    <div class="ntp-dial-title">{item.title}</div>
                  </div>
                );
              }}
            </For>

            {/* Tasteful inline Add Shortcut tile inside the grid */}
            <button
              type="button"
              class="ntp-dial-card ntp-dial-add"
              onClick={openAddModal}
              title={dict().newTab.addShortcut}
            >
              <div class="ntp-dial-add-icon">
                <Plus size={15} />
              </div>
              <div class="ntp-dial-title">{dict().newTab.addShortcut}</div>
            </button>
          </div>
        </Show>
      </div>

      {/* Whisper-quiet Editorial Footer Line (zero corner pills!) */}
      <Show when={settings().newTabShowTelemetry && snapshot()}>
        {(snap) => (
          <button
            class="ntp-footer-whisper"
            onClick={() => void api.navigate('min://settings')}
            title={dict().toolbar.settings}
          >
            <span class="tabular">{snap().shield.totalBlocked.toLocaleString(numLocale())}</span>{' '}
            <span>{dict().newTab.adsBlocked}</span>
            <span class="ntp-footer-sep">·</span>
            <span>{dict().newTab.ramSaved}</span>{' '}
            <span class="tabular">{snap().eco.estimatedSavedMB} MB RAM</span>
          </button>
        )}
      </Show>

      {/* Add / Edit Shortcut Dialog */}
      <Show when={modalMode() !== 'closed'}>
        <div
          class="ntp-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalMode('closed');
          }}
        >
          <form class="ntp-modal" onSubmit={onSaveShortcut}>
            <div class="ntp-modal-title">
              {modalMode() === 'edit' ? dict().newTab.editShortcut : dict().newTab.addShortcut}
            </div>
            <label class="ntp-field">
              <span>{dict().newTab.shortcutTitle}</span>
              <input
                type="text"
                placeholder="Linear"
                value={newTitle()}
                onInput={(e) => setNewTitle(e.currentTarget.value)}
                autofocus
              />
            </label>
            <label class="ntp-field">
              <span>{dict().newTab.shortcutUrl}</span>
              <input
                type="text"
                placeholder="https://linear.app"
                value={newUrl()}
                onInput={(e) => {
                  setNewUrl(e.currentTarget.value);
                  setModalError('');
                }}
                required
              />
            </label>
            <Show when={modalError()}>
              <div class="ntp-modal-err">{modalError()}</div>
            </Show>
            <div class="ntp-modal-actions">
              <button type="button" class="btn-ghost" onClick={() => setModalMode('closed')}>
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
