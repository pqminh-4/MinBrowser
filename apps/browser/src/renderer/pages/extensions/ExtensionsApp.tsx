import { createSignal, For, onMount, Show, type Component } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FolderOpen,
  Package,
  Puzzle,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from 'lucide-solid';
import type { ExtensionRecord } from '@minbrowser/shared';
import { ConfirmDialog, ToggleSwitch } from '../shared/InternalComponents';
import { useInternalPage } from '../shared/useInternalPage';

export const ExtensionsApp: Component = () => {
  const [store, setStore] = createStore<{ items: ExtensionRecord[] }>({ items: [] });
  const [errorMsg, setErrorMsg] = createSignal('');
  const [busyId, setBusyId] = createSignal<string | null>(null);
  const [expandedId, setExpandedId] = createSignal<string | null>(null);
  const [pendingRemoveId, setPendingRemoveId] = createSignal<string | null>(null);

  const { api, dict, isIncognito } = useInternalPage(
    (d) => d.extensions.title,
    (snap) => {
      setStore('items', reconcile(snap.extensions, { key: 'id' }));
    },
  );

  const refresh = async () => {
    try {
      const list = await api.listExtensions();
      setStore('items', reconcile(list, { key: 'id' }));
    } catch {
      // Ignore
    }
  };

  onMount(() => {
    void refresh();
  });

  const handleInstallCrx = async () => {
    setErrorMsg('');
    try {
      await api.installCrxExtension();
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInstallUnpacked = async () => {
    setErrorMsg('');
    try {
      await api.installUnpackedExtension();
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const runExtOp = async (id: string, fn: () => Promise<unknown>) => {
    if (busyId() === id) return;
    setBusyId(id);
    setErrorMsg('');
    try {
      await fn();
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const confirmRemove = async () => {
    const id = pendingRemoveId();
    setPendingRemoveId(null);
    if (!id) return;
    await runExtOp(id, () => api.removeExtension(id));
  };

  return (
    <div class="page-shell">
      <div class="page-container">
        <div class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-end', gap: '12px', 'flex-wrap': 'wrap' }}>
          <div>
            <h1>{dict().extensions.title}</h1>
            <p>{dict().extensions.subtitle}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button class="action-btn" onClick={handleInstallCrx}>
              <Package size={14} />
              <span>{dict().extensions.installCrx}</span>
            </button>
            <button class="chip-btn" style={{ height: '32px' }} onClick={handleInstallUnpacked}>
              <FolderOpen size={14} />
              <span>{dict().extensions.installUnpacked}</span>
            </button>
          </div>
        </div>

        <Show when={isIncognito()}>
          <div class="banner-box info">
            <span>{dict().extensions.incognitoNotice}</span>
          </div>
        </Show>

        <Show when={errorMsg()}>
          <div class="banner-box error">
            <span>{errorMsg()}</span>
            <button class="ghost-icon-btn" onClick={() => setErrorMsg('')}>
              <X size={13} />
            </button>
          </div>
        </Show>

        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '10px' }}>
          <Show
            when={store.items.length > 0}
            fallback={
              <div class="card-section" style={{ 'text-align': 'center', padding: '42px 24px', color: 'var(--text-secondary)' }}>
                {dict().extensions.empty}
              </div>
            }
          >
            <For each={store.items}>
              {(ext) => {
                const isExpanded = () => expandedId() === ext.id;
                const isBusy = () => busyId() === ext.id;

                return (
                  <div class="card-section" style={{ padding: '16px 18px', gap: '12px' }}>
                    <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '14px' }}>
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'min-width': 0 }}>
                        <div class="ext-icon-box">
                          <Show when={ext.iconDataUrl} fallback={<Puzzle size={18} color="var(--accent)" />}>
                            <img src={ext.iconDataUrl!} alt="" style={{ width: '24px', height: '24px', 'object-fit': 'contain' }} />
                          </Show>
                        </div>
                        <div style={{ 'min-width': 0 }}>
                          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-wrap': 'wrap' }}>
                            <span style={{ 'font-weight': 600 }}>{ext.name}</span>
                            <span class="tabular" style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
                              v{ext.version}
                            </span>
                            <span class="badge-pill">MV{ext.manifestVersion}</span>
                            <span class="badge-pill">{ext.source.toUpperCase()}</span>
                            <span class="badge-pill" classList={{ ok: ext.enabled }}>
                              {ext.enabled ? dict().extensions.enabled : dict().extensions.disabled}
                            </span>
                          </div>
                          <div style={{ 'font-size': '12px', color: 'var(--text-secondary)', 'margin-top': '2px' }}>
                            {ext.description || ext.path}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'flex-shrink': 0 }}>
                        <Show when={ext.enabled && ext.popupPath}>
                          <button class="chip-btn" onClick={() => void api.openExtensionPopup(ext.id)}>
                            <ExternalLink size={12} />
                            <span>{dict().extensions.openPopup}</span>
                          </button>
                        </Show>
                        <Show when={ext.enabled && ext.optionsPage}>
                          <button class="chip-btn" onClick={() => void api.openExtensionOptions(ext.id)}>
                            <Settings size={12} />
                            <span>{dict().extensions.openOptions}</span>
                          </button>
                        </Show>
                        <button
                          class="ghost-icon-btn"
                          onClick={() => void runExtOp(ext.id, () => api.reloadExtension(ext.id))}
                          disabled={isBusy()}
                          title={dict().extensions.reload}
                        >
                          <RefreshCw size={13} />
                        </button>
                        <button
                          class="ghost-icon-btn"
                          onClick={() => setExpandedId(isExpanded() ? null : ext.id)}
                          title={dict().extensions.details}
                        >
                          {isExpanded() ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>
                        <ToggleSwitch
                          checked={ext.enabled}
                          disabled={isBusy()}
                          label={ext.enabled ? dict().extensions.enabled : dict().extensions.disabled}
                          onToggle={() => void runExtOp(ext.id, () => api.toggleExtension(ext.id))}
                        />
                        <button
                          class="ghost-icon-btn"
                          onClick={() => setPendingRemoveId(ext.id)}
                          disabled={isBusy()}
                          title={dict().extensions.remove}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <Show when={isExpanded()}>
                      <div style={{ 'border-top': '1px solid var(--border-hairline)', 'padding-top': '12px', display: 'flex', 'flex-direction': 'column', gap: '10px', 'font-size': '12px' }}>
                        <div class="setting-row" style={{ padding: '4px 0', border: 'none' }}>
                          <div>
                            <div class="setting-label">{dict().extensions.allowFileAccess}</div>
                          </div>
                          <ToggleSwitch
                            checked={ext.allowFileAccess}
                            disabled={isBusy()}
                            onToggle={() =>
                              void runExtOp(ext.id, () =>
                                api.updateExtensionFlags(ext.id, { allowFileAccess: !ext.allowFileAccess }),
                              )
                            }
                          />
                        </div>
                        <div class="setting-row" style={{ padding: '4px 0' }}>
                          <div>
                            <div class="setting-label">{dict().extensions.allowInIncognito}</div>
                          </div>
                          <ToggleSwitch
                            checked={ext.allowInIncognito}
                            disabled={isBusy()}
                            onToggle={() =>
                              void runExtOp(ext.id, () =>
                                api.updateExtensionFlags(ext.id, { allowInIncognito: !ext.allowInIncognito }),
                              )
                            }
                          />
                        </div>
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', gap: '8px' }}>
                          <span class="tabular selectable" style={{ color: 'var(--text-muted)', overflow: 'hidden', 'text-overflow': 'ellipsis' }}>
                            {ext.path}
                          </span>
                          <button class="chip-btn" onClick={() => void api.openExtensionFolder(ext.id)}>
                            <FolderOpen size={12} />
                            <span>{dict().extensions.openFolder}</span>
                          </button>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)', 'margin-bottom': '4px' }}>
                            {dict().extensions.permissionsLabel}:
                          </div>
                          <Show
                            when={ext.permissions.length > 0 || ext.hostPermissions.length > 0}
                            fallback={<span style={{ color: 'var(--text-muted)' }}>{dict().extensions.noPermissions}</span>}
                          >
                            <div style={{ display: 'flex', 'flex-wrap': 'wrap', gap: '5px' }}>
                              <For each={[...ext.permissions, ...ext.hostPermissions]}>
                                {(perm) => <span class="badge-pill tabular">{perm}</span>}
                              </For>
                            </div>
                          </Show>
                        </div>
                      </div>
                    </Show>
                  </div>
                );
              }}
            </For>
          </Show>
        </div>
      </div>

      <ConfirmDialog
        open={pendingRemoveId() !== null}
        title={dict().extensions.remove}
        message={dict().extensions.confirmRemove}
        confirmLabel={dict().extensions.remove}
        cancelLabel={dict().common.cancel}
        danger={true}
        onConfirm={() => void confirmRemove()}
        onCancel={() => setPendingRemoveId(null)}
      />
    </div>
  );
};
