import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { Bookmark, Download, Folder, Globe, Pencil, Plus, Trash2, Upload, X } from 'lucide-solid';
import { extractHostname, normalizeUserUrl, type BookmarkEntry } from '@minbrowser/shared';
import { ConfirmDialog, useToast } from '../shared/InternalComponents';
import { useInternalPage } from '../shared/useInternalPage';

export const BookmarksApp: Component = () => {
  const [store, setStore] = createStore<{ items: BookmarkEntry[] }>({ items: [] });
  const [query, setQuery] = createSignal('');
  const [folder, setFolder] = createSignal('__ALL__');
  const [newTitle, setNewTitle] = createSignal('');
  const [newUrl, setNewUrl] = createSignal('');
  const [newFolder, setNewFolder] = createSignal('Bookmarks');
  const [adding, setAdding] = createSignal(false);

  const [editing, setEditing] = createSignal<{ id: string; title: string; url: string; folder: string } | null>(null);
  const [renamingFolder, setRenamingFolder] = createSignal<{ oldName: string; nextName: string } | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = createSignal<string | null>(null);
  const [draggingId, setDraggingId] = createSignal<string | null>(null);

  const toast = useToast(3200);
  let lastRefreshSeq = 0;

  const refresh = async () => {
    const seq = ++lastRefreshSeq;
    try {
      const list = await window.minInternal!.listBookmarks();
      if (seq === lastRefreshSeq) {
        setStore('items', reconcile(list, { key: 'id' }));
      }
    } catch {
      // Ignore transient IPC error
    }
  };

  const { api, dict } = useInternalPage((d) => d.bookmarks.title);

  onMount(() => {
    void refresh();
    const offPrompt = api.onInlinePrompt((p) => {
      if (p.kind === 'edit-bookmark') {
        const match = store.items.find((b) => b.id === p.id);
        setEditing({
          id: p.id,
          title: p.title,
          url: p.url,
          folder: match?.folder || 'Bookmarks',
        });
      }
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditing(null);
        setRenamingFolder(null);
        setPendingDeleteId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => {
      offPrompt();
      window.removeEventListener('keydown', onKey);
    });
  });

  const normalizedFolder = (b: BookmarkEntry) => b.folder.trim() || 'Bookmarks';

  const folderCounts = createMemo(() => {
    const map = new Map<string, number>();
    for (const b of store.items) {
      const f = normalizedFolder(b);
      map.set(f, (map.get(f) ?? 0) + 1);
    }
    return map;
  });

  const folders = createMemo(() => [...folderCounts().keys()].sort((a, b) => a.localeCompare(b)));

  // Reset active folder filter cleanly if deleting the last bookmark removed that folder
  createEffect(() => {
    const cur = folder();
    if (cur !== '__ALL__' && !folderCounts().has(cur)) {
      setFolder('__ALL__');
    }
  });

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    const f = folder();
    return store.items.filter((b) => {
      if (f !== '__ALL__' && normalizedFolder(b) !== f) return false;
      if (!q) return true;
      return b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q);
    });
  });

  const onCreate = async (e: Event) => {
    e.preventDefault();
    const normalized = normalizeUserUrl(newUrl(), false);
    if (!normalized) {
      toast.show(dict().common.invalidUrl, 'error');
      return;
    }
    try {
      const res = await api.createBookmark({
        title: newTitle().trim() || extractHostname(normalized),
        url: normalized,
        folder: newFolder().trim() || 'Bookmarks',
      });
      if (!res.ok) {
        toast.show(dict().common.invalidUrl, 'error');
        return;
      }
      setStore('items', reconcile(res.bookmarks, { key: 'id' }));
      if (res.existed) toast.show(dict().bookmarks.duplicateNotice, 'info');
      setNewTitle('');
      setNewUrl('');
      setAdding(false);
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    }
  };

  const onSaveEdit = async (e: Event) => {
    e.preventDefault();
    const cur = editing();
    if (!cur) return;
    const normalized = normalizeUserUrl(cur.url, false);
    if (!normalized) {
      toast.show(dict().common.invalidUrl, 'error');
      return;
    }
    try {
      const res = await api.updateBookmark(cur.id, {
        title: cur.title.trim() || extractHostname(normalized),
        url: normalized,
        folder: cur.folder.trim() || 'Bookmarks',
      });
      if (!res.ok) {
        toast.show(dict().common.invalidUrl, 'error');
        return;
      }
      setStore('items', reconcile(res.bookmarks, { key: 'id' }));
      setEditing(null);
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    }
  };

  const onConfirmDelete = async () => {
    const id = pendingDeleteId();
    setPendingDeleteId(null);
    if (!id) return;
    try {
      const list = await api.deleteBookmark(id);
      setStore('items', reconcile(list, { key: 'id' }));
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    }
  };

  const onDropOntoFolder = async (targetFolder: string) => {
    const id = draggingId();
    setDraggingId(null);
    if (!id) return;
    try {
      const res = await api.updateBookmark(id, { folder: targetFolder });
      if (res.ok) setStore('items', reconcile(res.bookmarks, { key: 'id' }));
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    }
  };

  const onExport = async () => {
    try {
      const path = await api.exportBookmarks();
      if (path) toast.show(`${dict().bookmarks.exportedNotice}: ${path}`);
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    }
  };

  const onImport = async () => {
    try {
      const res = await api.importBookmarksFile();
      setStore('items', reconcile(res.bookmarks, { key: 'id' }));
      if (res.imported > 0) {
        toast.show(`${dict().bookmarks.importedNotice}: +${res.imported}`);
      }
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    }
  };

  return (
    <div class="page-shell">
      <div class="page-container">
        <div class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-end', gap: '12px', 'flex-wrap': 'wrap' }}>
          <div>
            <h1>{dict().bookmarks.title}</h1>
            <p>{dict().bookmarks.subtitle}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
            <button class="chip-btn" onClick={onImport}>
              <Upload size={13} />
              <span>{dict().bookmarks.importFile}</span>
            </button>
            <button class="chip-btn" onClick={onExport} disabled={store.items.length === 0}>
              <Download size={13} />
              <span>{dict().bookmarks.exportHtml}</span>
            </button>
            <button class="action-btn" onClick={() => setAdding(!adding())}>
              <Plus size={14} />
              <span>{dict().bookmarks.addTitle}</span>
            </button>
          </div>
        </div>

        <Show when={toast.message()}>
          <div class="banner-box" classList={{ error: toast.kind() === 'error', info: toast.kind() === 'info' }}>
            <span>{toast.message()}</span>
            <button class="ghost-icon-btn" onClick={toast.clear}>
              <X size={13} />
            </button>
          </div>
        </Show>

        <Show when={adding()}>
          <form class="card-section" onSubmit={onCreate}>
            <div style={{ display: 'grid', 'grid-template-columns': '1fr 1.4fr 0.7fr auto', gap: '8px' }}>
              <input
                class="history-search"
                style={{ height: '34px' }}
                type="text"
                placeholder={dict().newTab.shortcutTitle}
                value={newTitle()}
                onInput={(e) => setNewTitle(e.currentTarget.value)}
              />
              <input
                class="history-search"
                style={{ height: '34px' }}
                type="text"
                placeholder={dict().newTab.shortcutUrl}
                value={newUrl()}
                onInput={(e) => setNewUrl(e.currentTarget.value)}
                required
              />
              <input
                class="history-search"
                style={{ height: '34px' }}
                type="text"
                placeholder={dict().bookmarks.folderLabel}
                value={newFolder()}
                onInput={(e) => setNewFolder(e.currentTarget.value)}
              />
              <button type="submit" class="action-btn" style={{ height: '34px' }}>
                {dict().common.save}
              </button>
            </div>
          </form>
        </Show>

        {/* Folder Filter Chips (drop bookmarks here to move folders) */}
        <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap', 'align-items': 'center' }}>
          <button
            class="chip-btn"
            classList={{ active: folder() === '__ALL__' }}
            onClick={() => setFolder('__ALL__')}
          >
            {dict().bookmarks.folderAll} ({store.items.length})
          </button>
          <For each={folders()}>
            {(f) => (
              <button
                class="chip-btn"
                classList={{ active: folder() === f }}
                onClick={() => setFolder(f)}
                onDblClick={() => setRenamingFolder({ oldName: f, nextName: f })}
                onDragOver={(e) => {
                  if (draggingId()) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  void onDropOntoFolder(f);
                }}
                title={`${f} (${dict().bookmarks.renameFolder}: double-click)`}
              >
                <Folder size={12} />
                <span>{f}</span>
                <span class="tabular" style={{ opacity: 0.7 }}>({folderCounts().get(f) ?? 0})</span>
              </button>
            )}
          </For>
        </div>

        <input
          class="history-search"
          type="text"
          placeholder={dict().bookmarks.searchPlaceholder}
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />

        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
          <Show
            when={filtered().length > 0}
            fallback={
              <div style={{ padding: '44px 0', 'text-align': 'center', color: 'var(--text-muted)' }}>
                {dict().bookmarks.empty}
              </div>
            }
          >
            <For each={filtered()}>
              {(bm) => (
                <div
                  class="history-item"
                  draggable={true}
                  onDragStart={() => setDraggingId(bm.id)}
                  onDragEnd={() => setDraggingId(null)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    void api.showContextMenu({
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
                    style={{ flex: 1, 'min-width': 0, 'text-align': 'left', display: 'flex', 'align-items': 'center', gap: '10px' }}
                    onClick={() => void api.navigate(bm.url)}
                    onMouseDown={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        void api.createTab(bm.url);
                      }
                    }}
                  >
                    <Show
                      when={bm.favicon}
                      fallback={<Bookmark size={14} color="var(--accent)" style={{ 'flex-shrink': 0 }} />}
                    >
                      <img
                        src={bm.favicon!}
                        alt=""
                        style={{ width: '16px', height: '16px', 'object-fit': 'contain', 'border-radius': '3px', 'flex-shrink': 0 }}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    </Show>
                    <div style={{ 'min-width': 0 }}>
                      <div style={{ 'font-weight': 500, overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                        {bm.title}
                      </div>
                      <div style={{ 'font-size': '11.5px', color: 'var(--text-muted)', display: 'flex', 'align-items': 'center', gap: '6px' }}>
                        <Globe size={11} />
                        <span style={{ overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                          {extractHostname(bm.url)} · {normalizedFolder(bm)}
                        </span>
                      </div>
                    </div>
                  </button>

                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button
                      class="ghost-icon-btn"
                      onClick={() =>
                        setEditing({ id: bm.id, title: bm.title, url: bm.url, folder: normalizedFolder(bm) })
                      }
                      title={dict().common.edit}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      class="ghost-icon-btn"
                      onClick={() => setPendingDeleteId(bm.id)}
                      title={dict().bookmarks.delete}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              )}
            </For>
          </Show>
        </div>
      </div>

      {/* Edit Bookmark Modal */}
      <Show when={editing()}>
        {(ed) => (
          <div class="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setEditing(null); }}>
            <form class="modal-card" onSubmit={onSaveEdit}>
              <div style={{ 'font-size': '15px', 'font-weight': 600 }}>{dict().bookmarks.editTitle}</div>
              <input
                class="history-search"
                style={{ height: '36px' }}
                type="text"
                placeholder={dict().newTab.shortcutTitle}
                value={ed().title}
                onInput={(e) => setEditing({ ...ed(), title: e.currentTarget.value })}
                required
              />
              <input
                class="history-search"
                style={{ height: '36px' }}
                type="text"
                placeholder={dict().newTab.shortcutUrl}
                value={ed().url}
                onInput={(e) => setEditing({ ...ed(), url: e.currentTarget.value })}
                required
              />
              <input
                class="history-search"
                style={{ height: '36px' }}
                type="text"
                placeholder={dict().bookmarks.folderLabel}
                value={ed().folder}
                onInput={(e) => setEditing({ ...ed(), folder: e.currentTarget.value })}
              />
              <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px' }}>
                <button type="button" class="chip-btn" onClick={() => setEditing(null)}>
                  {dict().common.cancel}
                </button>
                <button type="submit" class="action-btn">
                  {dict().common.save}
                </button>
              </div>
            </form>
          </div>
        )}
      </Show>

      {/* Rename Folder Modal */}
      <Show when={renamingFolder()}>
        {(rf) => (
          <div class="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setRenamingFolder(null); }}>
            <form
              class="modal-card"
              onSubmit={async (e) => {
                e.preventDefault();
                const cur = renamingFolder();
                if (!cur || !cur.nextName.trim()) return;
                const list = await api.renameBookmarkFolder(cur.oldName, cur.nextName.trim());
                setStore('items', reconcile(list, { key: 'id' }));
                if (folder() === cur.oldName) setFolder(cur.nextName.trim());
                setRenamingFolder(null);
              }}
            >
              <div style={{ 'font-size': '15px', 'font-weight': 600 }}>{dict().bookmarks.renameFolder}</div>
              <input
                class="history-search"
                style={{ height: '36px' }}
                type="text"
                value={rf().nextName}
                onInput={(e) => setRenamingFolder({ ...rf(), nextName: e.currentTarget.value })}
                autofocus
              />
              <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px' }}>
                <button type="button" class="chip-btn" onClick={() => setRenamingFolder(null)}>
                  {dict().common.cancel}
                </button>
                <button type="submit" class="action-btn">
                  {dict().common.save}
                </button>
              </div>
            </form>
          </div>
        )}
      </Show>

      <ConfirmDialog
        open={pendingDeleteId() !== null}
        title={dict().bookmarks.delete}
        message={dict().bookmarks.confirmDelete}
        confirmLabel={dict().common.delete}
        cancelLabel={dict().common.cancel}
        danger={true}
        onConfirm={() => void onConfirmDelete()}
        onCancel={() => setPendingDeleteId(null)}
      />
    </div>
  );
};
