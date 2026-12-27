import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import { Trash2 } from 'lucide-solid';
import {
  DEFAULT_SETTINGS,
  extractHostname,
  getDict,
  type BrowserSnapshot,
  type HistoryEntry,
} from '@minbrowser/shared';

export const HistoryApp: Component = () => {
  const api = window.minInternal;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot | null>(null);
  const [query, setQuery] = createSignal('');
  const [entries, setEntries] = createSignal<HistoryEntry[]>([]);

  const settings = createMemo(() => snapshot()?.settings ?? DEFAULT_SETTINGS);
  const dict = createMemo(() => getDict(settings().locale));

  createEffect(() => {
    const s = settings();
    document.documentElement.dataset.theme = s.themePreset;
    document.documentElement.dataset.mode = s.colorMode === 'light' ? 'light' : 'dark';
  });

  createEffect(() => {
    const q = query();
    if (!api) return;
    void api.queryHistory(q, 150).then((rows) => setEntries(rows));
  });

  onMount(() => {
    if (!api) return;
    void api.getSnapshot().then((s) => setSnapshot(s));
    const off = api.onStateUpdated((s) => setSnapshot(s));
    onCleanup(off);
  });

  return (
    <div class="page-shell">
      <div class="page-container">
        <header class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
          <div>
            <h1>{dict().toolbar.history}</h1>
            <p class="tabular">{entries().length} items</p>
          </div>
          <button
            class="action-btn"
            onClick={async () => {
              if (!api) return;
              const cleared = await api.clearHistory();
              setEntries(cleared);
            }}
          >
            <Trash2 size={13} />
            <span>{dict().settings.historyClear}</span>
          </button>
        </header>

        <input
          class="history-search"
          type="text"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          placeholder={dict().settings.historySearch}
        />

        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
          <Show
            when={entries().length > 0}
            fallback={<p style={{ color: 'var(--text-muted)', padding: '24px 0' }}>{dict().settings.historyEmpty}</p>}
          >
            <For each={entries()}>
              {(entry) => (
                <button class="history-item" onClick={() => void api?.navigate(entry.url)}>
                  <div style={{ 'min-width': 0, flex: 1 }}>
                    <div style={{ 'font-weight': 500, overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                      {entry.title}
                    </div>
                    <div style={{ 'font-size': '11.5px', color: 'var(--text-muted)' }}>
                      {extractHostname(entry.url)}
                    </div>
                  </div>
                  <span class="tabular" style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
                    {new Date(entry.lastVisitedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </button>
              )}
            </For>
          </Show>
        </div>
      </div>
    </div>
  );
};
