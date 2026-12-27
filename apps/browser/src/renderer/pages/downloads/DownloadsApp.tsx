import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import { ExternalLink, FileDown, FolderOpen, Pause, Play, Trash2, X } from 'lucide-solid';
import {
  DEFAULT_SETTINGS,
  getDict,
  type BrowserSnapshot,
  type DownloadItemRecord,
} from '@minbrowser/shared';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export const DownloadsApp: Component = () => {
  const api = window.minInternal;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot | null>(null);
  const [downloads, setDownloads] = createSignal<DownloadItemRecord[]>([]);

  const settings = createMemo(() => snapshot()?.settings ?? DEFAULT_SETTINGS);
  const dict = createMemo(() => getDict(settings().locale));

  createEffect(() => {
    const s = settings();
    document.documentElement.dataset.theme = s.themePreset;
    document.documentElement.dataset.mode = s.colorMode === 'light' ? 'light' : 'dark';
  });

  onMount(() => {
    if (!api) return;
    void api.getSnapshot().then((s) => {
      setSnapshot(s);
      if (s?.downloads) setDownloads(s.downloads);
    });
    void api.listDownloads().then((rows) => setDownloads(rows));
    const off = api.onStateUpdated((s) => {
      setSnapshot(s);
      setDownloads(s.downloads);
    });
    onCleanup(off);
  });

  const statusLabel = (state: DownloadItemRecord['state']) => {
    const d = dict().downloads;
    switch (state) {
      case 'progressing':
        return d.statusProgressing;
      case 'paused':
        return d.statusPaused;
      case 'completed':
        return d.statusCompleted;
      case 'cancelled':
        return d.statusCancelled;
      default:
        return d.statusInterrupted;
    }
  };

  return (
    <div class="page-shell">
      <div class="page-container">
        <header class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
          <div>
            <h1>{dict().downloads.title}</h1>
            <p>{dict().downloads.subtitle}</p>
          </div>
          <button
            class="action-btn"
            onClick={() => void api?.clearCompletedDownloads()}
          >
            <Trash2 size={13} />
            <span>{dict().downloads.clearCompleted}</span>
          </button>
        </header>

        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '10px' }}>
          <Show
            when={downloads().length > 0}
            fallback={<p style={{ color: 'var(--text-muted)', padding: '24px 0' }}>{dict().downloads.empty}</p>}
          >
            <For each={downloads()}>
              {(dl) => {
                const pct = () =>
                  dl.totalBytes > 0 ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100)) : 0;

                return (
                  <div class="card-section" style={{ padding: '14px 16px', gap: '10px' }}>
                    <div style={{ display: 'flex', 'align-items': 'center', gap: '12px' }}>
                      <FileDown size={18} color="var(--accent)" />
                      <div style={{ flex: 1, 'min-width': 0 }}>
                        <div style={{ 'font-weight': 500, overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                          {dl.filename}
                        </div>
                        <div class="tabular" style={{ 'font-size': '11.5px', color: 'var(--text-muted)', 'margin-top': '2px' }}>
                          {statusLabel(dl.state)}
                          {' · '}
                          {formatBytes(dl.receivedBytes)}
                          {dl.totalBytes > 0 ? ` / ${formatBytes(dl.totalBytes)} (${pct()}%)` : ''}
                          {dl.state === 'progressing' && dl.speedBytesPerSec > 0
                            ? ` · ${formatBytes(dl.speedBytesPerSec)}/s`
                            : ''}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '6px' }}>
                        <Show when={dl.state === 'progressing'}>
                          <button class="ghost-icon-btn" title={dict().downloads.pause} onClick={() => void api?.pauseDownload(dl.id)}>
                            <Pause size={14} />
                          </button>
                        </Show>
                        <Show when={dl.state === 'paused'}>
                          <button class="ghost-icon-btn" title={dict().downloads.resume} onClick={() => void api?.resumeDownload(dl.id)}>
                            <Play size={14} />
                          </button>
                        </Show>
                        <Show when={dl.state === 'progressing' || dl.state === 'paused'}>
                          <button class="ghost-icon-btn" title={dict().downloads.cancel} onClick={() => void api?.cancelDownload(dl.id)}>
                            <X size={14} />
                          </button>
                        </Show>
                        <Show when={dl.state === 'completed'}>
                          <button class="ghost-icon-btn" title={dict().downloads.openFile} onClick={() => void api?.openDownloadFile(dl.id)}>
                            <ExternalLink size={14} />
                          </button>
                          <button class="ghost-icon-btn" title={dict().downloads.showInFolder} onClick={() => void api?.showDownloadInFolder(dl.id)}>
                            <FolderOpen size={14} />
                          </button>
                        </Show>
                        <button class="ghost-icon-btn" title="Remove" onClick={() => void api?.removeDownload(dl.id)}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <Show when={dl.state === 'progressing' || dl.state === 'paused'}>
                      <div class="progress-track">
                        <div class="progress-fill" style={{ width: `${pct()}%` }} />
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
