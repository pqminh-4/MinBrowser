import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import { ExternalLink, FolderPlus, PackagePlus, Puzzle, Trash2 } from 'lucide-solid';
import {
  DEFAULT_SETTINGS,
  getDict,
  type BrowserSnapshot,
  type ExtensionRecord,
} from '@minbrowser/shared';

export const ExtensionsApp: Component = () => {
  const api = window.minInternal;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot | null>(null);
  const [extensions, setExtensions] = createSignal<ExtensionRecord[]>([]);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);

  const settings = createMemo(() => snapshot()?.settings ?? DEFAULT_SETTINGS);
  const dict = createMemo(() => getDict(settings().locale));

  createEffect(() => {
    const s = settings();
    document.documentElement.dataset.theme = s.themePreset;
    document.documentElement.dataset.mode = s.colorMode === 'light' ? 'light' : 'dark';
  });

  const refresh = async () => {
    if (!api) return;
    setExtensions(await api.listExtensions());
  };

  onMount(() => {
    if (!api) return;
    void api.getSnapshot().then((s) => setSnapshot(s));
    void refresh();
    const off = api.onStateUpdated((s) => {
      setSnapshot(s);
      setExtensions(s.extensions);
    });
    onCleanup(off);
  });

  const handleInstallCrx = async () => {
    if (!api) return;
    setErrorMsg(null);
    try {
      await api.installCrxExtension();
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInstallUnpacked = async () => {
    if (!api) return;
    setErrorMsg(null);
    try {
      await api.installUnpackedExtension();
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div class="page-shell">
      <div class="page-container">
        <header class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-start', gap: '16px', 'flex-wrap': 'wrap' }}>
          <div>
            <h1>{dict().extensions.title}</h1>
            <p>{dict().extensions.subtitle}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button class="action-btn" onClick={handleInstallCrx}>
              <PackagePlus size={14} />
              <span>{dict().extensions.installCrx}</span>
            </button>
            <button class="action-btn" onClick={handleInstallUnpacked}>
              <FolderPlus size={14} />
              <span>{dict().extensions.installUnpacked}</span>
            </button>
          </div>
        </header>

        <Show when={errorMsg()}>
          <div class="card-section" style={{ 'border-color': 'var(--status-danger)', color: 'var(--status-danger)', padding: '12px 16px' }}>
            {errorMsg()}
          </div>
        </Show>

        <Show
          when={extensions().length > 0}
          fallback={
            <div class="card-section" style={{ padding: '28px', 'align-items': 'center', 'text-align': 'center', gap: '10px' }}>
              <Puzzle size={26} color="var(--text-muted)" />
              <p style={{ color: 'var(--text-secondary)', 'max-width': '480px' }}>{dict().extensions.empty}</p>
            </div>
          }
        >
          <div style={{ display: 'grid', 'grid-template-columns': 'repeat(auto-fill, minmax(340px, 1fr))', gap: '12px' }}>
            <For each={extensions()}>
              {(ext) => (
                <div class="card-section" style={{ padding: '16px', gap: '12px' }}>
                  <div style={{ display: 'flex', 'align-items': 'center', gap: '12px' }}>
                    <div class="ext-icon-box">
                      <Show when={ext.iconDataUrl} fallback={<Puzzle size={18} color="var(--accent)" />}>
                        <img src={ext.iconDataUrl!} alt="" style={{ width: '24px', height: '24px', 'object-fit': 'contain' }} />
                      </Show>
                    </div>
                    <div style={{ flex: 1, 'min-width': 0 }}>
                      <div style={{ 'font-weight': 600, display: 'flex', 'align-items': 'center', gap: '6px' }}>
                        <span style={{ overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                          {ext.name}
                        </span>
                        <span class="badge-pill tabular">v{ext.version}</span>
                        <span class="badge-pill">{ext.source.toUpperCase()}</span>
                      </div>
                      <div style={{ 'font-size': '11.5px', color: 'var(--text-muted)', 'margin-top': '2px', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                        {ext.description || ext.path}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', 'padding-top': '8px', 'border-top': '1px solid var(--border-hairline)' }}>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <Show when={ext.enabled && (ext.popupPath || ext.optionsPage)}>
                        <button class="chip-btn" onClick={() => void api?.openExtensionPopup(ext.id)}>
                          <ExternalLink size={12} />
                          <span>{dict().extensions.openPopup}</span>
                        </button>
                      </Show>
                      <button
                        class="chip-btn"
                        onClick={async () => {
                          if (!api) return;
                          setExtensions(await api.removeExtension(ext.id));
                        }}
                      >
                        <Trash2 size={12} />
                        <span>{dict().extensions.remove}</span>
                      </button>
                    </div>

                    <button
                      class="toggle-btn"
                      classList={{ on: ext.enabled }}
                      onClick={async () => {
                        if (!api) return;
                        await api.toggleExtension(ext.id);
                        await refresh();
                      }}
                    >
                      <span />
                    </button>
                  </div>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  );
};
