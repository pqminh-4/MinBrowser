import { createMemo, createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import {
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-solid';
import { extractHostname, type VaultEntrySummary, type VaultStatus } from '@minbrowser/shared';
import {
  ConfirmDialog,
  CustomCheckbox,
  CustomSlider,
  EmptyState,
  SearchField,
  useToast,
} from '../shared/InternalComponents';
import { useInternalPage } from '../shared/useInternalPage';

const AUTO_HIDE_MS = 30_000;

export const PasswordsApp: Component = () => {
  const [entries, setEntries] = createSignal<VaultEntrySummary[]>([]);
  const [vaultStatus, setVaultStatus] = createSignal<VaultStatus>({ locked: false, dpapiAvailable: true });
  const [query, setQuery] = createSignal('');
  const [revealedMap, setRevealedMap] = createSignal<Record<string, string>>({});

  const [formOpen, setFormOpen] = createSignal(false);
  const [editingId, setEditingId] = createSignal<string | null>(null);
  const [siteInput, setSiteInput] = createSignal('');
  const [titleInput, setTitleInput] = createSignal('');
  const [userInput, setUserInput] = createSignal('');
  const [passInput, setPassInput] = createSignal('');
  const [showFormPass, setShowFormPass] = createSignal(false);
  const [notesInput, setNotesInput] = createSignal('');
  const [genLength, setGenLength] = createSignal(20);
  const [genSymbols, setGenSymbols] = createSignal(true);
  const [pendingDeleteId, setPendingDeleteId] = createSignal<string | null>(null);
  const [confirmExportOpen, setConfirmExportOpen] = createSignal(false);

  const toast = useToast(3200);
  const revealTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const refresh = async () => {
    try {
      const [status, list] = await Promise.all([api.getVaultStatus(), api.listVaultEntries()]);
      setVaultStatus(status);
      setEntries(list);
    } catch {
      // Ignore
    }
  };

  const { api, dict, numLocale } = useInternalPage((d) => d.vault.title);

  onMount(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    onCleanup(() => {
      window.removeEventListener('focus', onFocus);
      for (const t of revealTimers.values()) clearTimeout(t);
      revealTimers.clear();
    });
  });

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    if (!q) return entries();
    return entries().filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        e.origin.toLowerCase().includes(q) ||
        e.username.toLowerCase().includes(q) ||
        e.notes.toLowerCase().includes(q),
    );
  });

  const openAddForm = () => {
    setEditingId(null);
    setSiteInput('');
    setTitleInput('');
    setUserInput('');
    setPassInput('');
    setNotesInput('');
    setShowFormPass(false);
    setFormOpen(true);
  };

  const openEditForm = async (entry: VaultEntrySummary) => {
    setEditingId(entry.id);
    setSiteInput(entry.origin);
    setTitleInput(entry.title);
    setUserInput(entry.username);
    setNotesInput(entry.notes);
    setShowFormPass(false);
    const pw = await api.revealVaultPassword(entry.id).catch(() => null);
    setPassInput(pw ?? '');
    setFormOpen(true);
  };

  const onFormSubmit = async (e: Event) => {
    e.preventDefault();
    if (!siteInput().trim() || (!editingId() && !passInput())) return;
    try {
      const res = editingId()
        ? await api.updateVaultEntry(editingId()!, {
            urlOrOrigin: siteInput().trim(),
            title: titleInput().trim() || undefined,
            username: userInput().trim(),
            password: passInput() || undefined,
            notes: notesInput().trim(),
          })
        : await api.createVaultEntry({
            urlOrOrigin: siteInput().trim(),
            title: titleInput().trim() || undefined,
            username: userInput().trim(),
            password: passInput(),
            notes: notesInput().trim(),
          });

      if (!res) {
        toast.show(dict().common.invalidUrl, 'error');
        return;
      }

      setFormOpen(false);
      setEditingId(null);
      setSiteInput('');
      setTitleInput('');
      setUserInput('');
      setPassInput('');
      setNotesInput('');
      await refresh();
    } catch (err) {
      toast.show(err instanceof Error ? err.message : dict().common.actionFailed, 'error');
    }
  };

  const onGenerate = async () => {
    const pw = await api.generateStrongPassword({
      length: genLength(),
      symbols: genSymbols(),
      digits: true,
      uppercase: true,
    });
    setPassInput(pw);
    setShowFormPass(true);
  };

  const onImportCsv = async () => {
    try {
      const res = await api.importChromePasswordsCsv();
      if (res.imported > 0) {
        await refresh();
        toast.show(`${dict().vault.importedPrefix} ${res.imported} ${dict().vault.entriesUnit}`);
      } else {
        toast.show(dict().vault.importEmpty, 'info');
      }
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    }
  };

  const onConfirmExport = async () => {
    setConfirmExportOpen(false);
    try {
      const path = await api.exportVault();
      if (path) toast.show(`${dict().vault.exportedMsg}: ${path}`);
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    }
  };

  const hideRevealed = (id: string) => {
    const prevTimer = revealTimers.get(id);
    if (prevTimer) {
      clearTimeout(prevTimer);
      revealTimers.delete(id);
    }
    setRevealedMap((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const toggleReveal = async (id: string) => {
    if (revealedMap()[id]) {
      hideRevealed(id);
      return;
    }
    const pw = await api.revealVaultPassword(id).catch(() => null);
    if (pw) {
      setRevealedMap((prev) => ({ ...prev, [id]: pw }));
      const prevTimer = revealTimers.get(id);
      if (prevTimer) clearTimeout(prevTimer);
      revealTimers.set(id, setTimeout(() => hideRevealed(id), AUTO_HIDE_MS));
    }
  };

  const copyPassword = async (id: string) => {
    try {
      // Copy & 30s auto-clear happen inside Main Process so switching tabs never triggers Document NotFocused errors
      const res = await api.copyVaultPassword(id);
      if (res.authCanceled) {
        toast.show(dict().vault.authCanceled, 'error');
        return;
      }
      if (!res.ok) {
        toast.show(dict().common.copyFailed, 'error');
        return;
      }
      toast.show(dict().vault.copiedAutoClear);
    } catch {
      toast.show(dict().common.copyFailed, 'error');
    }
  };

  const copyUsername = async (username: string) => {
    try {
      await navigator.clipboard.writeText(username);
      toast.show(dict().vault.copied);
    } catch {
      toast.show(dict().common.copyFailed, 'error');
    }
  };

  const onConfirmDelete = async () => {
    const id = pendingDeleteId();
    setPendingDeleteId(null);
    if (!id) return;
    hideRevealed(id);
    setEntries(await api.deleteVaultEntry(id));
  };

  return (
    <div class="page-shell">
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1>{dict().vault.title}</h1>
            <p>{dict().vault.subtitle}</p>
          </div>
          <div class="page-header-actions">
            <button class="chip-btn" onClick={onImportCsv} disabled={vaultStatus().locked}>
              <Upload size={13} />
              <span>{dict().vault.importCsv}</span>
            </button>
            <button
              class="chip-btn"
              onClick={() => setConfirmExportOpen(true)}
              disabled={vaultStatus().locked || entries().length === 0}
            >
              <Download size={13} />
              <span>{dict().vault.exportJson}</span>
            </button>
            <button
              class="action-btn"
              onClick={() => (formOpen() ? setFormOpen(false) : openAddForm())}
              disabled={vaultStatus().locked}
            >
              <Plus size={14} />
              <span>{dict().vault.addEntry}</span>
            </button>
          </div>
        </div>

        <Show when={vaultStatus().locked}>
          <div class="banner-box error">
            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <Lock size={15} />
              <span>{dict().vault.lockedNotice}</span>
            </div>
          </div>
        </Show>

        <Show when={toast.message()}>
          <div class="banner-box" classList={{ error: toast.kind() === 'error', info: toast.kind() === 'info' }}>
            <span>{toast.message()}</span>
            <button class="ghost-icon-btn" onClick={toast.clear}>
              <X size={13} />
            </button>
          </div>
        </Show>

        <Show when={formOpen()}>
          <form class="card-section" onSubmit={onFormSubmit}>
            <div class="section-title">
              <KeyRound size={15} color="var(--accent)" />
              <span>{editingId() ? dict().vault.editEntry : dict().vault.addEntry}</span>
            </div>
            <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '10px' }}>
              <input
                class="text-input"
                type="text"
                placeholder={dict().vault.siteUrl}
                value={siteInput()}
                onInput={(e) => setSiteInput(e.currentTarget.value)}
                required
              />
              <input
                class="text-input"
                type="text"
                placeholder={dict().vault.siteTitle}
                value={titleInput()}
                onInput={(e) => setTitleInput(e.currentTarget.value)}
              />
              <input
                class="text-input"
                type="text"
                placeholder={dict().vault.username}
                value={userInput()}
                onInput={(e) => setUserInput(e.currentTarget.value)}
              />
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  class="text-input tabular"
                  style={{ flex: 1 }}
                  type={showFormPass() ? 'text' : 'password'}
                  placeholder={dict().vault.password}
                  value={passInput()}
                  onInput={(e) => setPassInput(e.currentTarget.value)}
                  required={!editingId()}
                />
                <button
                  type="button"
                  class="chip-btn"
                  style={{ height: '34px' }}
                  onClick={() => setShowFormPass(!showFormPass())}
                  title={showFormPass() ? dict().vault.hide : dict().vault.reveal}
                >
                  {showFormPass() ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
                <button
                  type="button"
                  class="chip-btn"
                  style={{ height: '34px' }}
                  onClick={() => void onGenerate()}
                  title={dict().vault.generatePass}
                >
                  <RefreshCw size={13} />
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', 'align-items': 'center', gap: '16px', 'flex-wrap': 'wrap', 'font-size': '12px', color: 'var(--text-secondary)' }}>
              <div style={{ display: 'inline-flex', 'align-items': 'center', gap: '8px' }}>
                <span class="tabular">{dict().vault.passwordLength}: {genLength()}</span>
                <CustomSlider min={12} max={40} value={genLength()} onChange={setGenLength} />
              </div>
              <CustomCheckbox checked={genSymbols()} onChange={setGenSymbols} label="!@#$%" />
            </div>

            <input
              class="text-input"
              type="text"
              placeholder={dict().vault.notes}
              value={notesInput()}
              onInput={(e) => setNotesInput(e.currentTarget.value)}
            />
            <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px' }}>
              <button type="button" class="chip-btn" onClick={() => setFormOpen(false)}>
                {dict().common.cancel}
              </button>
              <button type="submit" class="action-btn">
                {dict().common.save}
              </button>
            </div>
          </form>
        </Show>

        <SearchField
          placeholder={dict().vault.searchPlaceholder}
          value={query()}
          onInput={setQuery}
        />

        <Show
          when={filtered().length > 0}
          fallback={<EmptyState icon={<KeyRound size={18} />} message={dict().vault.empty} />}
        >
          <div class="hairline-group">
            <For each={filtered()}>
              {(entry) => (
                <div class="list-row">
                  <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'min-width': 0, flex: 1 }}>
                    <div class="list-icon-box">
                      <KeyRound size={15} color="var(--accent)" />
                    </div>
                    <div class="list-row-body">
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-wrap': 'wrap' }}>
                        <span class="list-row-title">{entry.title}</span>
                        <button
                          class="badge-pill"
                          style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
                          onClick={() => void api.createTab(entry.origin)}
                          title={entry.origin}
                        >
                          <span>{extractHostname(entry.origin)}</span>
                          <ExternalLink size={10} />
                        </button>
                        <Show when={entry.lastUsedAt}>
                          <span class="tabular" style={{ 'font-size': '10.5px', color: 'var(--text-muted)' }}>
                            {dict().vault.lastUsed}: {new Date(entry.lastUsedAt!).toLocaleDateString(numLocale())}
                          </span>
                        </Show>
                      </div>
                      <div class="list-row-meta tabular selectable">
                        <span>{entry.username || '—'}</span>
                        <span>·</span>
                        <span style={{ color: revealedMap()[entry.id] ? 'var(--accent-text)' : 'var(--text-muted)' }}>
                          {revealedMap()[entry.id] ?? '••••••••••••'}
                        </span>
                      </div>
                      <Show when={entry.notes}>
                        <div class="list-row-meta selectable">{entry.notes}</div>
                      </Show>
                    </div>
                  </div>

                  <div class="list-row-actions">
                    <button
                      class="ghost-icon-btn"
                      onClick={() => void copyUsername(entry.username)}
                      title={dict().vault.copyUser}
                      disabled={!entry.username}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      class="ghost-icon-btn"
                      onClick={() => void toggleReveal(entry.id)}
                      title={revealedMap()[entry.id] ? dict().vault.hide : dict().vault.reveal}
                      disabled={vaultStatus().locked}
                    >
                      {revealedMap()[entry.id] ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    <button
                      class="chip-btn"
                      onClick={() => void copyPassword(entry.id)}
                      title={dict().vault.copyPass}
                      disabled={vaultStatus().locked}
                    >
                      <KeyRound size={12} />
                      <span>{dict().vault.copyPass.split(' (')[0]}</span>
                    </button>
                    <button
                      class="ghost-icon-btn"
                      onClick={() => void openEditForm(entry)}
                      title={dict().common.edit}
                      disabled={vaultStatus().locked}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      class="ghost-icon-btn"
                      onClick={() => setPendingDeleteId(entry.id)}
                      title={dict().common.delete}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>

      <ConfirmDialog
        open={pendingDeleteId() !== null}
        title={dict().common.delete}
        message={dict().vault.confirmDelete}
        confirmLabel={dict().common.delete}
        cancelLabel={dict().common.cancel}
        danger={true}
        onConfirm={() => void onConfirmDelete()}
        onCancel={() => setPendingDeleteId(null)}
      />

      <ConfirmDialog
        open={confirmExportOpen()}
        title={dict().vault.exportJson}
        message={dict().vault.confirmExport}
        confirmLabel={dict().common.confirm}
        cancelLabel={dict().common.cancel}
        danger={true}
        onConfirm={() => void onConfirmExport()}
        onCancel={() => setConfirmExportOpen(false)}
      />
    </div>
  );
};
