import { createEffect, createMemo, createSignal, For, onCleanup, Show, type Component } from 'solid-js';
import { ExternalLink, Globe, Trash2 } from 'lucide-solid';
import { extractHostname, type HistoryEntry } from '@minbrowser/shared';
import { ConfirmDialog } from '../shared/InternalComponents';
import { useInternalPage } from '../shared/useInternalPage';

const PAGE_SIZE = 100;

export const HistoryApp: Component = () => {
  const [query, setQuery] = createSignal('');
  const [entries, setEntries] = createSignal<HistoryEntry[]>([]);
  const [hasMore, setHasMore] = createSignal(false);
  const [clearRange, setClearRange] = createSignal<'1h' | '24h' | '7d' | 'all'>('24h');
  const [confirmClearOpen, setConfirmClearOpen] = createSignal(false);

  let reqSeq = 0;

  const { api, dict, numLocale } = useInternalPage((d) => d.history.title);

  const fetchHistory = async (q: string, offset = 0, append = false) => {
    const seq = ++reqSeq;
    try {
      const list = await api.queryHistory(q, PAGE_SIZE, offset);
      if (seq !== reqSeq) return;
      setHasMore(list.length === PAGE_SIZE);
      if (append) {
        setEntries((prev) => [...prev, ...list]);
      } else {
        setEntries(list);
      }
    } catch {
      // Ignore transient query failure
    }
  };

  // Debounced search with monotonic request guard
  createEffect(() => {
    const q = query();
    const timer = setTimeout(() => {
      void fetchHistory(q, 0, false);
    }, q ? 140 : 0);
    onCleanup(() => clearTimeout(timer));
  });

  const groupedEntries = createMemo(() => {
    const d = dict().history;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 86_400_000;
    const startOf7Days = startOfToday - 7 * 86_400_000;

    const groups: Array<{ key: string; label: string; items: HistoryEntry[] }> = [
      { key: 'today', label: d.today, items: [] },
      { key: 'yesterday', label: d.yesterday, items: [] },
      { key: 'last7', label: d.last7Days, items: [] },
      { key: 'older', label: d.older, items: [] },
    ];

    for (const item of entries()) {
      if (item.lastVisitedAt >= startOfToday) groups[0].items.push(item);
      else if (item.lastVisitedAt >= startOfYesterday) groups[1].items.push(item);
      else if (item.lastVisitedAt >= startOf7Days) groups[2].items.push(item);
      else groups[3].items.push(item);
    }

    return groups.filter((g) => g.items.length > 0);
  });

  const formatDateTime = (ts: number) =>
    new Date(ts).toLocaleString(numLocale(), {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const deleteOne = async (id: number) => {
    await api.deleteHistoryEntry(id);
    setEntries((prev) => prev.filter((e) => e.id !== id));
  };

  const executeClearRange = async () => {
    const range = clearRange();
    if (range === 'all') {
      setConfirmClearOpen(true);
      return;
    }
    const now = Date.now();
    const since =
      range === '1h' ? now - 3_600_000 : range === '24h' ? now - 86_400_000 : now - 7 * 86_400_000;
    await api.clearHistoryRange(since);
    await fetchHistory(query(), 0, false);
  };

  const confirmClearAll = async () => {
    setConfirmClearOpen(false);
    await api.clearHistory();
    setEntries([]);
    setHasMore(false);
  };

  return (
    <div class="page-shell">
      <div class="page-container">
        <div class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-end', gap: '12px', 'flex-wrap': 'wrap' }}>
          <div>
            <h1>{dict().history.title}</h1>
            <p class="tabular">
              {entries().length.toLocaleString(numLocale())} {dict().common.itemsUnit}
            </p>
          </div>

          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
            <select
              class="select-input"
              value={clearRange()}
              onChange={(e) => setClearRange(e.currentTarget.value as '1h' | '24h' | '7d' | 'all')}
            >
              <option value="1h">{dict().history.clearRange1h}</option>
              <option value="24h">{dict().history.clearRange24h}</option>
              <option value="7d">{dict().history.clearRange7d}</option>
              <option value="all">{dict().history.clearRangeAll}</option>
            </select>
            <button
              class="action-btn danger"
              onClick={() => void executeClearRange()}
              disabled={entries().length === 0}
            >
              <Trash2 size={14} />
              <span>{dict().history.clearRangeAction}</span>
            </button>
          </div>
        </div>

        <input
          class="history-search"
          type="text"
          placeholder={dict().settings.historySearch}
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />

        <Show
          when={groupedEntries().length > 0}
          fallback={
            <div style={{ padding: '44px 0', 'text-align': 'center', color: 'var(--text-muted)' }}>
              {dict().settings.historyEmpty}
            </div>
          }
        >
          <For each={groupedEntries()}>
            {(group) => (
              <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                <div style={{ 'font-size': '11.5px', 'font-weight': 600, color: 'var(--text-muted)', 'text-transform': 'uppercase', 'letter-spacing': '0.04em', padding: '4px 4px 2px' }}>
                  {group.label}
                </div>
                <For each={group.items}>
                  {(entry) => (
                    <div class="history-item">
                      <button
                        style={{ flex: 1, 'min-width': 0, 'text-align': 'left', display: 'flex', 'align-items': 'center', gap: '10px' }}
                        onClick={() => void api.navigate(entry.url)}
                        onMouseDown={(e) => {
                          if (e.button === 1) {
                            e.preventDefault();
                            void api.createTab(entry.url);
                          }
                        }}
                      >
                        <Show
                          when={entry.favicon}
                          fallback={<Globe size={14} color="var(--text-muted)" style={{ 'flex-shrink': 0 }} />}
                        >
                          <img
                            src={entry.favicon!}
                            alt=""
                            style={{ width: '16px', height: '16px', 'object-fit': 'contain', 'border-radius': '3px', 'flex-shrink': 0 }}
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        </Show>
                        <div style={{ 'min-width': 0 }}>
                          <div style={{ 'font-weight': 500, overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                            {entry.title}
                          </div>
                          <div style={{ 'font-size': '11.5px', color: 'var(--text-muted)', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                            {extractHostname(entry.url)} · {entry.url}
                          </div>
                        </div>
                      </button>

                      <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-shrink': 0 }}>
                        <span class="badge-pill tabular">
                          {entry.visitCount} {dict().history.visitsUnit}
                        </span>
                        <span class="tabular" style={{ 'font-size': '11.5px', color: 'var(--text-muted)' }}>
                          {formatDateTime(entry.lastVisitedAt)}
                        </span>
                        <button
                          class="ghost-icon-btn"
                          onClick={() => void api.createTab(entry.url)}
                          title={dict().history.openInNewTab}
                        >
                          <ExternalLink size={13} />
                        </button>
                        <button
                          class="ghost-icon-btn"
                          onClick={() => void deleteOne(entry.id)}
                          title={dict().common.delete}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            )}
          </For>

          <Show when={hasMore()}>
            <div style={{ display: 'flex', 'justify-content': 'center', 'padding-top': '8px' }}>
              <button
                class="chip-btn"
                onClick={() => void fetchHistory(query(), entries().length, true)}
              >
                {dict().history.loadMore}
              </button>
            </div>
          </Show>
        </Show>
      </div>

      <ConfirmDialog
        open={confirmClearOpen()}
        title={dict().settings.historyClear}
        message={dict().history.confirmClearAll}
        confirmLabel={dict().common.delete}
        cancelLabel={dict().common.cancel}
        danger={true}
        onConfirm={() => void confirmClearAll()}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
};
