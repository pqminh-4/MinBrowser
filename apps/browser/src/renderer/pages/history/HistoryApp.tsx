import { createEffect, createMemo, createSignal, For, onCleanup, Show, type Component } from 'solid-js';
import { Clock, ExternalLink, Globe, Trash2 } from 'lucide-solid';
import { extractHostname, type HistoryEntry } from '@minbrowser/shared';
import { ConfirmDialog, CustomSelect, EmptyState, SearchField } from '../shared/InternalComponents';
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
      setEntries(append ? (prev) => [...prev, ...list] : list);
    } catch {
      // Ignore
    }
  };

  createEffect(() => {
    const q = query();
    const timer = setTimeout(() => void fetchHistory(q, 0, false), q ? 140 : 0);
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
        <div class="page-header">
          <div>
            <h1>{dict().history.title}</h1>
            <p class="tabular">
              {entries().length.toLocaleString(numLocale())} {dict().common.itemsUnit}
            </p>
          </div>

          <div class="page-header-actions">
            <CustomSelect<'1h' | '24h' | '7d' | 'all'>
              value={clearRange()}
              options={[
                { value: '1h', label: dict().history.clearRange1h },
                { value: '24h', label: dict().history.clearRange24h },
                { value: '7d', label: dict().history.clearRange7d },
                { value: 'all', label: dict().history.clearRangeAll },
              ]}
              onChange={setClearRange}
              style={{ 'min-width': '146px' }}
            />
            <button
              class="action-btn danger"
              onClick={() => void executeClearRange()}
              disabled={entries().length === 0}
            >
              <Trash2 size={13} />
              <span>{dict().history.clearRangeAction}</span>
            </button>
          </div>
        </div>

        <SearchField
          placeholder={dict().settings.historySearch}
          value={query()}
          onInput={setQuery}
        />

        <Show
          when={groupedEntries().length > 0}
          fallback={<EmptyState icon={<Clock size={18} />} message={dict().settings.historyEmpty} />}
        >
          <For each={groupedEntries()}>
            {(group) => (
              <div class="section-block">
                <div class="ui-group-label">{group.label}</div>
                <div class="hairline-group">
                  <For each={group.items}>
                    {(entry) => (
                      <div class="list-row">
                        <button
                          class="list-row-clickable"
                          onClick={() => void api.navigate(entry.url)}
                          onMouseDown={(e) => {
                            if (e.button === 1) {
                              e.preventDefault();
                              void api.createTab(entry.url);
                            }
                          }}
                        >
                          <div class="list-icon-box">
                            <Show when={entry.favicon} fallback={<Globe size={14} />}>
                              <img
                                src={entry.favicon!}
                                alt=""
                                style={{ width: '16px', height: '16px', 'object-fit': 'contain', 'border-radius': '3px' }}
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                }}
                              />
                            </Show>
                          </div>
                          <div class="list-row-body">
                            <div class="list-row-title">{entry.title}</div>
                            <div class="list-row-meta">
                              <span>{extractHostname(entry.url)}</span>
                              <span>·</span>
                              <span>{entry.url}</span>
                            </div>
                          </div>
                        </button>

                        <div class="list-row-actions">
                          <span class="badge-pill tabular">
                            {entry.visitCount} {dict().history.visitsUnit}
                          </span>
                          <span class="tabular" style={{ 'font-size': '11.5px', color: 'var(--text-muted)', 'margin': '0 4px' }}>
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
              </div>
            )}
          </For>

          <Show when={hasMore()}>
            <div style={{ display: 'flex', 'justify-content': 'center' }}>
              <button class="chip-btn" onClick={() => void fetchHistory(query(), entries().length, true)}>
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
