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
import { ConfirmDialog, EmptyState, ToggleSwitch } from '../shared/InternalComponents';
import { useInternalPage } from '../shared/useInternalPage';

export const ExtensionsApp: Component = () => {
  const [store, setStore] = createStore<{ items: ExtensionRecord[] }>({ items: [] });
  const [errorMsg, setErrorMsg] = createSignal('');
  const [busyId, setBusyId] = createSignal<string | null>(null);
  const [expandedId, setExpandedId] = createSignal<string | null>(null);
  const [pendingRemoveId, setPendingRemoveId] = createSignal<string | null>(null);

  const { api, dict, isIncognito } = useInternalPage(
    (d) => d.extensions.title,
    (snap) => setStore('items', reconcile(snap.extensions, { key: 'id' })),
  );

  const refresh = async () => {
    try {
      setStore('items', reconcile(await api.listExtensions(), { key: 'id' }));
    } catch {
      // Ignore
    }
  };

  onMount(() => void refresh());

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
        <div class="page-header">
          <div>
            <h1>{dict().extensions.title}</h1>
            <p>{dict().extensions.subtitle}</p>
          </div>
          <div class="page-header-actions">
            <button class="action-btn" onClick={handleInstallCrx}>
              <Package size={14} />
              <span>{dict().extensions.installCrx}</span>
            </button>
            <button class="chip-btn" onClick={handleInstallUnpacked}>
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

        <Show
          when={store.items.length > 0}
          fallback={<EmptyState icon={<Puzzle size={18} />} message={dict().extensions.empty} />}
        >
          <div class="hairline-group">
            <For each={store.items}>
              {(ext) => {
                const isExpanded = () => expandedId() === ext.id;
                const isBusy = () => busyId() === ext.id;

                return (
                  <div class="list-row" style={{ 'flex-direction': 'column', 'align-items': 'stretch', gap: '12px' }}>
                    <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '14px' }}>
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'min-width': 0 }}>
                        <div class="ext-icon-box">
                          <Show when={ext.iconDataUrl} fallback={<Puzzle size={18} color="var(--accent)" />}>
                            <img src={ext.iconDataUrl!} alt="" style={{ width: '22px', height: '22px', 'object-fit': 'contain' }} />
                          </Show>
                        </div>
                        <div class="list-row-body">
                          <div style={{ display: 'flex', 'align-items': 'center', gap: '7px', 'flex-wrap': 'wrap' }}>
                            <span class="list-row-title">{ext.name}</span>
                            <span class="tabular" style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
                              v{ext.version} · MV{ext.manifestVersion}
                            </span>
                            <span class="badge-pill" classList={{ ok: ext.enabled }}>
                              {ext.enabled ? dict().extensions.enabled : dict().extensions.disabled}
                            </span>
                          </div>
                          <div class="list-row-meta">{ext.description || ext.path}</div>
                        </div>
                      </div>

                      <div class="list-row-actions">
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
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
                          <span class="setting-label">{dict().extensions.allowFileAccess}</span>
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
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
                          <span class="setting-label">{dict().extensions.allowInIncognito}</span>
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
                          <div style={{ color: 'var(--text-muted)', 'margin-bottom': '6px' }}>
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
          </div>
        </Show>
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
