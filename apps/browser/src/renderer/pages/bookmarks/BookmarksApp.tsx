import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import { Bookmark, Folder, Plus, Trash2 } from 'lucide-solid';
import {
  DEFAULT_SETTINGS,
  extractHostname,
  getDict,
  type BookmarkEntry,
  type BrowserSnapshot,
} from '@minbrowser/shared';

export const BookmarksApp: Component = () => {
  const api = window.minInternal;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot | null>(null);
  const [items, setItems] = createSignal<BookmarkEntry[]>([]);
  const [query, setQuery] = createSignal('');
  const [folder, setFolder] = createSignal('__ALL__');
  const [adding, setAdding] = createSignal(false);
  const [titleInput, setTitleInput] = createSignal('');
  const [urlInput, setUrlInput] = createSignal('');
  const [folderInput, setFolderInput] = createSignal('Bookmarks');

  const settings = createMemo(() => snapshot()?.settings ?? DEFAULT_SETTINGS);
  const dict = createMemo(() => getDict(settings().locale));

  createEffect(() => {
    const s = settings();
    document.documentElement.dataset.theme = s.themePreset;
    document.documentElement.dataset.mode = s.colorMode === 'light' ? 'light' : 'dark';
  });

  onMount(() => {
    if (!api) return;
    void api.getSnapshot().then((s) => setSnapshot(s));
    void api.listBookmarks().then((rows) => setItems(rows));
    const off = api.onStateUpdated((s) => {
      setSnapshot(s);
      void api.listBookmarks().then((rows) => setItems(rows));
    });
    onCleanup(off);
  });

  const folders = createMemo(() => {
    const set = new Set<string>();
    for (const b of items()) set.add(b.folder || 'Bookmarks');
    return [...set];
  });

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    const f = folder();
    return items().filter((b) => {
      if (f !== '__ALL__' && b.folder !== f) return false;
      if (!q) return true;
      return b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q);
    });
  });

  const onCreate = async (e: Event) => {
    e.preventDefault();
    if (!api || !urlInput().trim()) return;
    const next = await api.createBookmark({
      title: titleInput().trim() || urlInput().trim(),
      url: urlInput().trim(),
      folder: folderInput().trim() || 'Bookmarks',
    });
    setItems(next);
    setTitleInput('');
    setUrlInput('');
    setAdding(false);
  };

  return (
    <div class="page-shell">
      <div class="page-container">
        <header class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
          <div>
            <h1>{dict().bookmarks.title}</h1>
            <p>{dict().bookmarks.subtitle}</p>
          </div>
          <button class="action-btn" onClick={() => setAdding((v) => !v)}>
            <Plus size={14} />
            <span>{dict().bookmarks.addTitle}</span>
          </button>
        </header>

        <Show when={adding()}>
          <form class="card-section" onSubmit={onCreate}>
            <div style={{ display: 'grid', 'grid-template-columns': '1fr 1.3fr 0.7fr auto', gap: '8px' }}>
              <input
                class="history-search"
                type="text"
                placeholder={dict().newTab.shortcutTitle}
                value={titleInput()}
                onInput={(e) => setTitleInput(e.currentTarget.value)}
              />
              <input
                class="history-search"
                type="text"
                placeholder={dict().newTab.shortcutUrl}
                value={urlInput()}
                onInput={(e) => setUrlInput(e.currentTarget.value)}
                required
              />
              <input
                class="history-search"
                type="text"
                placeholder={dict().bookmarks.folderLabel}
                value={folderInput()}
                onInput={(e) => setFolderInput(e.currentTarget.value)}
              />
              <button type="submit" class="action-btn" style={{ height: '38px' }}>
                {dict().newTab.save}
              </button>
            </div>
          </form>
        </Show>

        <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap', 'align-items': 'center' }}>
          <button
            class="chip-btn"
            classList={{ active: folder() === '__ALL__' }}
            onClick={() => setFolder('__ALL__')}
          >
            {dict().bookmarks.folderAll} ({items().length})
          </button>
          <For each={folders()}>
            {(f) => (
              <button
                class="chip-btn"
                classList={{ active: folder() === f }}
                onClick={() => setFolder(f)}
              >
                <Folder size={12} />
                <span>{f}</span>
              </button>
            )}
          </For>
        </div>

        <input
          class="history-search"
          type="text"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          placeholder={dict().bookmarks.searchPlaceholder}
        />

        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
          <Show
            when={filtered().length > 0}
            fallback={<p style={{ color: 'var(--text-muted)', padding: '24px 0' }}>{dict().bookmarks.empty}</p>}
          >
            <For each={filtered()}>
              {(bm) => (
                <div
                  class="history-item"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    void api?.showContextMenu({
                      kind: 'bookmark',
                      bookmarkId: bm.id,
                      url: bm.url,
                      title: bm.title,
                      x: e.clientX,
                      y: e.clientY,
                    });
                  }}
                >
                  <button
                    style={{ flex: 1, display: 'flex', 'align-items': 'center', gap: '10px', 'text-align': 'left', 'min-width': 0 }}
                    onClick={() => void api?.navigate(bm.url)}
                  >
                    <Bookmark size={14} color="var(--accent)" />
                    <div style={{ 'min-width': 0, flex: 1 }}>
                      <div style={{ 'font-weight': 500, overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                        {bm.title}
                      </div>
                      <div style={{ 'font-size': '11.5px', color: 'var(--text-muted)' }}>
                        {extractHostname(bm.url)} · {bm.folder}
                      </div>
                    </div>
                  </button>
                  <button
                    class="ghost-icon-btn"
                    title={dict().bookmarks.delete}
                    onClick={async () => {
                      if (!api) return;
                      const next = await api.deleteBookmark(bm.id);
                      setItems(next);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </For>
          </Show>
        </div>
      </div>
    </div>
  );
};
