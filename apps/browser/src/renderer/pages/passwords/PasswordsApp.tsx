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
import { ConfirmDialog, useToast } from '../shared/InternalComponents';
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
  let clipboardTimer: ReturnType<typeof setTimeout> | null = null;

  const refresh = async () => {
    try {
      const [status, list] = await Promise.all([api.getVaultStatus(), api.listVaultEntries()]);
      setVaultStatus(status);
      setEntries(list);
    } catch {
      // Ignore transient IPC error
    }
  };

  const { api, dict, numLocale } = useInternalPage(
    (d) => d.vault.title,
    () => {
      // Refresh vault entries live when saved from Save Password banner or E2EE Sync
      void api.listVaultEntries().then(setEntries).catch(() => {});
    },
  );

  onMount(() => {
    void refresh();
    onCleanup(() => {
      for (const t of revealTimers.values()) clearTimeout(t);
      revealTimers.clear();
      if (clipboardTimer) clearTimeout(clipboardTimer);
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
      // Functional update eliminates concurrent reveal race condition
      setRevealedMap((prev) => ({ ...prev, [id]: pw }));
      const prevTimer = revealTimers.get(id);
      if (prevTimer) clearTimeout(prevTimer);
      revealTimers.set(
        id,
        setTimeout(() => hideRevealed(id), AUTO_HIDE_MS),
      );
    }
  };

  const copyPassword = async (id: string) => {
    try {
      const pw = revealedMap()[id] ?? (await api.revealVaultPassword(id));
      if (!pw) return;
      await navigator.clipboard.writeText(pw);
      toast.show(dict().vault.copiedAutoClear);

      if (clipboardTimer) clearTimeout(clipboardTimer);
      clipboardTimer = setTimeout(() => {
        clipboardTimer = null;
        void navigator.clipboard
          .readText()
          .then((current) => {
            if (current === pw) return navigator.clipboard.writeText('');
            return undefined;
          })
          .catch(() => {});
      }, AUTO_HIDE_MS);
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
    const updated = await api.deleteVaultEntry(id);
    setEntries(updated);
  };

  return (
    <div class="page-shell">
      <div class="page-container">
        <div class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-end', gap: '12px', 'flex-wrap': 'wrap' }}>
          <div>
            <h1>{dict().vault.title}</h1>
            <p>{dict().vault.subtitle}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
            <button class="chip-btn" style={{ height: '32px' }} onClick={onImportCsv} disabled={vaultStatus().locked}>
              <Upload size={13} />
              <span>{dict().vault.importCsv}</span>
            </button>
            <button
              class="chip-btn"
              style={{ height: '32px' }}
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
                class="history-search"
                style={{ height: '34px' }}
                type="text"
                placeholder={dict().vault.siteUrl}
                value={siteInput()}
                onInput={(e) => setSiteInput(e.currentTarget.value)}
                required
              />
              <input
                class="history-search"
                style={{ height: '34px' }}
                type="text"
                placeholder={dict().vault.siteTitle}
                value={titleInput()}
                onInput={(e) => setTitleInput(e.currentTarget.value)}
              />
              <input
                class="history-search"
                style={{ height: '34px' }}
                type="text"
                placeholder={dict().vault.username}
                value={userInput()}
                onInput={(e) => setUserInput(e.currentTarget.value)}
              />
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  class="history-search tabular"
                  style={{ height: '34px', flex: 1 }}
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

            <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'flex-wrap': 'wrap', 'font-size': '12px', color: 'var(--text-secondary)' }}>
              <label style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}>
                <span>{dict().vault.passwordLength}: {genLength()}</span>
                <input
                  type="range"
                  min={12}
                  max={40}
                  value={genLength()}
                  onInput={(e) => setGenLength(Number(e.currentTarget.value))}
                />
              </label>
              <label style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={genSymbols()}
                  onChange={(e) => setGenSymbols(e.currentTarget.checked)}
                />
                <span>!@#$%</span>
              </label>
            </div>

            <input
              class="history-search"
              style={{ height: '34px' }}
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

        <input
          class="history-search"
          type="text"
          placeholder={dict().vault.searchPlaceholder}
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />

        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
          <Show
            when={filtered().length > 0}
            fallback={
              <div class="card-section" style={{ 'text-align': 'center', padding: '42px 24px', color: 'var(--text-secondary)' }}>
                {dict().vault.empty}
              </div>
            }
          >
            <For each={filtered()}>
              {(entry) => (
                <div class="card-section" style={{ padding: '14px 16px', gap: '8px' }}>
                  <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '12px' }}>
                    <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'min-width': 0 }}>
                      <div class="ext-icon-box" style={{ width: '34px', height: '34px' }}>
                        <KeyRound size={15} color="var(--accent)" />
                      </div>
                      <div style={{ 'min-width': 0 }}>
                        <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-wrap': 'wrap' }}>
                          <span style={{ 'font-weight': 600 }}>{entry.title}</span>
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
                        <div class="tabular selectable" style={{ 'font-size': '12px', color: 'var(--text-secondary)', 'margin-top': '2px' }}>
                          {entry.username || '—'} ·{' '}
                          <span style={{ color: revealedMap()[entry.id] ? 'var(--accent-text)' : 'var(--text-muted)' }}>
                            {revealedMap()[entry.id] ?? '••••••••••••'}
                          </span>
                        </div>
                        <Show when={entry.notes}>
                          <div class="selectable" style={{ 'font-size': '11.5px', color: 'var(--text-muted)', 'margin-top': '3px' }}>
                            {entry.notes}
                          </div>
                        </Show>
                      </div>
                    </div>

                    <div style={{ display: 'flex', 'align-items': 'center', gap: '4px', 'flex-shrink': 0 }}>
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
                </div>
              )}
            </For>
          </Show>
        </div>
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
