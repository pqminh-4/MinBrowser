import { createMemo, createSignal, For, onMount, Show, type Component } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import {
  Download,
  ExternalLink,
  FolderOpen,
  Pause,
  Play,
  RotateCw,
  Trash2,
  X,
} from 'lucide-solid';
import { extractHostname, type DownloadItemRecord } from '@minbrowser/shared';
import { useToast } from '../shared/InternalComponents';
import { useInternalPage } from '../shared/useInternalPage';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatEta(received: number, total: number, speed: number): string {
  if (!total || total <= received || !speed || speed <= 0) return '';
  const secs = Math.ceil((total - received) / speed);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s`;
}

export const DownloadsApp: Component = () => {
  const [store, setStore] = createStore<{ items: DownloadItemRecord[] }>({ items: [] });
  const [query, setQuery] = createSignal('');
  const [filter, setFilter] = createSignal<'all' | 'active' | 'completed' | 'failed'>('all');
  const toast = useToast(3000);

  let lastSig = '';

  const refreshFullList = async () => {
    try {
      const list = await window.minInternal!.listDownloads();
      setStore('items', reconcile(list, { key: 'id' }));
    } catch {
      // Ignore
    }
  };

  // Only re-fetch full 100-item download list when snapshot download summary actually changes
  const { api, dict, numLocale } = useInternalPage(
    (d) => d.downloads.title,
    (snap) => {
      const sig = `${snap.activeDownloadsCount}:${snap.downloads.map((d) => `${d.id}:${d.state}:${d.receivedBytes}`).join('|')}`;
      if (sig !== lastSig) {
        lastSig = sig;
        void refreshFullList();
      }
    },
  );

  onMount(() => {
    void refreshFullList();
  });

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    const f = filter();
    return store.items.filter((dl) => {
      if (f === 'active' && dl.state !== 'progressing' && dl.state !== 'paused') return false;
      if (f === 'completed' && dl.state !== 'completed') return false;
      if (f === 'failed' && dl.state !== 'cancelled' && dl.state !== 'interrupted') return false;
      if (!q) return true;
      return dl.filename.toLowerCase().includes(q) || dl.url.toLowerCase().includes(q);
    });
  });

  const stateLabel = (state: DownloadItemRecord['state']) => {
    const d = dict().downloads;
    switch (state) {
      case 'progressing': return d.statusProgressing;
      case 'paused': return d.statusPaused;
      case 'completed': return d.statusCompleted;
      case 'cancelled': return d.statusCancelled;
      case 'interrupted': return d.statusInterrupted;
    }
  };

  const handleOpenFile = async (id: string) => {
    const res = await api.openDownloadFile(id);
    if (!res.ok && res.missing) {
      toast.show(dict().downloads.fileMissing, 'error');
      void refreshFullList();
    }
  };

  const handleShowFolder = async (id: string) => {
    const res = await api.showDownloadInFolder(id);
    if (!res.ok && res.missing) {
      toast.show(dict().downloads.fileMissing, 'error');
      void refreshFullList();
    }
  };

  return (
    <div class="page-shell">
      <div class="page-container">
        <div class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-end', gap: '12px', 'flex-wrap': 'wrap' }}>
          <div>
            <h1>{dict().downloads.title}</h1>
            <p>{dict().downloads.subtitle}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button class="chip-btn" onClick={() => void api.openDownloadsFolder()}>
              <FolderOpen size={13} />
              <span>{dict().downloads.openDownloadsFolder}</span>
            </button>
            <button
              class="action-btn"
              onClick={() => void api.clearCompletedDownloads().then(refreshFullList)}
              disabled={store.items.length === 0}
            >
              <Trash2 size={14} />
              <span>{dict().downloads.clearCompleted}</span>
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

        <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
          <For each={['all', 'active', 'completed', 'failed'] as const}>
            {(f) => (
              <button class="chip-btn" classList={{ active: filter() === f }} onClick={() => setFilter(f)}>
                {f === 'all'
                  ? dict().downloads.filterAll
                  : f === 'active'
                    ? dict().downloads.filterActive
                    : f === 'completed'
                      ? dict().downloads.filterCompleted
                      : dict().downloads.filterFailed}
              </button>
            )}
          </For>
        </div>

        <input
          class="history-search"
          type="text"
          placeholder={dict().downloads.searchPlaceholder}
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />

        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '10px' }}>
          <Show
            when={filtered().length > 0}
            fallback={
              <div style={{ padding: '44px 0', 'text-align': 'center', color: 'var(--text-muted)' }}>
                {dict().downloads.empty}
              </div>
            }
          >
            <For each={filtered()}>
              {(dl) => {
                const isIndeterminate = () =>
                  (dl.state === 'progressing' || dl.state === 'paused') && dl.totalBytes <= 0;
                const pct = () =>
                  dl.totalBytes > 0 ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100)) : 0;
                const eta = () =>
                  dl.state === 'progressing' ? formatEta(dl.receivedBytes, dl.totalBytes, dl.speedBytesPerSec) : '';
                const fileMissing = () => dl.state === 'completed' && dl.fileExists === false;

                return (
                  <div class="card-section" style={{ padding: '14px 16px', gap: '10px' }}>
                    <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '12px' }}>
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '10px', 'min-width': 0 }}>
                        <Download size={16} color="var(--accent)" style={{ 'flex-shrink': 0 }} />
                        <div style={{ 'min-width': 0 }}>
                          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                            <span
                              class="selectable"
                              style={{
                                'font-weight': 500,
                                overflow: 'hidden',
                                'text-overflow': 'ellipsis',
                                'white-space': 'nowrap',
                                'text-decoration': fileMissing() ? 'line-through' : 'none',
                              }}
                            >
                              {dl.filename}
                            </span>
                            <Show when={fileMissing()}>
                              <span class="badge-pill danger">{dict().downloads.fileMissing}</span>
                            </Show>
                          </div>
                          <div class="tabular" style={{ 'font-size': '11.5px', color: 'var(--text-muted)', 'margin-top': '2px' }}>
                            {stateLabel(dl.state)} · {extractHostname(dl.url)} · {formatBytes(dl.receivedBytes)}
                            {dl.totalBytes > 0 ? ` / ${formatBytes(dl.totalBytes)} (${pct()}%)` : ''}
                            {dl.state === 'progressing' && dl.speedBytesPerSec > 0
                              ? ` · ${formatBytes(dl.speedBytesPerSec)}/s${eta() ? ` · ${eta()}` : ''}`
                              : ''}
                            {dl.completedAt
                              ? ` · ${new Date(dl.completedAt).toLocaleString(numLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                              : ''}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'flex-shrink': 0 }}>
                        <Show when={dl.state === 'progressing'}>
                          <button class="ghost-icon-btn" onClick={() => void api.pauseDownload(dl.id)} title={dict().downloads.pause}>
                            <Pause size={14} />
                          </button>
                        </Show>
                        <Show when={dl.state === 'paused'}>
                          <button class="ghost-icon-btn" onClick={() => void api.resumeDownload(dl.id)} title={dict().downloads.resume}>
                            <Play size={14} />
                          </button>
                        </Show>
                        <Show when={dl.state === 'progressing' || dl.state === 'paused'}>
                          <button class="ghost-icon-btn" onClick={() => void api.cancelDownload(dl.id)} title={dict().downloads.cancel}>
                            <X size={14} />
                          </button>
                        </Show>
                        <Show when={dl.state === 'cancelled' || dl.state === 'interrupted'}>
                          <button
                            class="chip-btn"
                            onClick={() => void api.retryDownload(dl.id)}
                            title={dict().downloads.retry}
                          >
                            <RotateCw size={12} />
                            <span>{dict().downloads.retry}</span>
                          </button>
                        </Show>
                        <Show when={dl.state === 'completed' && !fileMissing()}>
                          <button class="chip-btn" onClick={() => void handleOpenFile(dl.id)}>
                            <ExternalLink size={12} />
                            <span>{dict().downloads.openFile}</span>
                          </button>
                          <button class="ghost-icon-btn" onClick={() => void handleShowFolder(dl.id)} title={dict().downloads.showInFolder}>
                            <FolderOpen size={14} />
                          </button>
                        </Show>
                        <button
                          class="ghost-icon-btn"
                          onClick={() => void api.removeDownload(dl.id).then(refreshFullList)}
                          title={dict().downloads.remove}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <Show when={dl.state === 'progressing' || dl.state === 'paused'}>
                      <div class="progress-track">
                        <div
                          class="progress-fill"
                          classList={{ indeterminate: isIndeterminate() }}
                          style={isIndeterminate() ? undefined : { width: `${pct()}%` }}
                        />
                      </div>
                    </Show>
                  </div>
                );
              }}
            </For>
          </Show>
        </div>
      </div>
    </div>
  );
};
