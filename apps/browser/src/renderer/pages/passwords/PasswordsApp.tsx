import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import { Check, Copy, Eye, EyeOff, KeyRound, Plus, Sparkles, Trash2, Upload } from 'lucide-solid';
import {
  DEFAULT_SETTINGS,
  extractHostname,
  getDict,
  type BrowserSnapshot,
  type VaultEntrySummary,
} from '@minbrowser/shared';

export const PasswordsApp: Component = () => {
  const api = window.minInternal;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot | null>(null);
  const [entries, setEntries] = createSignal<VaultEntrySummary[]>([]);
  const [query, setQuery] = createSignal('');
  const [adding, setAdding] = createSignal(false);
  const [siteInput, setSiteInput] = createSignal('');
  const [userInput, setUserInput] = createSignal('');
  const [passInput, setPassInput] = createSignal('');
  const [notesInput, setNotesInput] = createSignal('');
  const [revealedMap, setRevealedMap] = createSignal<Record<string, string>>({});
  const [toast, setToast] = createSignal<string | null>(null);

  const settings = createMemo(() => snapshot()?.settings ?? DEFAULT_SETTINGS);
  const dict = createMemo(() => getDict(settings().locale));

  createEffect(() => {
    const s = settings();
    document.documentElement.dataset.theme = s.themePreset;
    document.documentElement.dataset.mode = s.colorMode === 'light' ? 'light' : 'dark';
  });

  const refresh = async () => {
    if (!api) return;
    setEntries(await api.listVaultEntries());
  };

  onMount(() => {
    if (!api) return;
    void api.getSnapshot().then((s) => setSnapshot(s));
    void refresh();
    const off = api.onStateUpdated((s) => setSnapshot(s));
    onCleanup(off);
  });

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2400);
  };

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    if (!q) return entries();
    return entries().filter(
      (e) =>
        e.origin.toLowerCase().includes(q) ||
        e.title.toLowerCase().includes(q) ||
        e.username.toLowerCase().includes(q),
    );
  });

  const onAddSubmit = async (e: Event) => {
    e.preventDefault();
    if (!api || !siteInput().trim() || !passInput()) return;
    await api.createVaultEntry({
      urlOrOrigin: siteInput().trim(),
      username: userInput().trim(),
      password: passInput(),
      notes: notesInput().trim(),
    });
    setSiteInput('');
    setUserInput('');
    setPassInput('');
    setNotesInput('');
    setAdding(false);
    await refresh();
  };

  const onGenerate = async () => {
    if (!api) return;
    setPassInput(await api.generateStrongPassword(20));
  };

  const onImportCsv = async () => {
    if (!api) return;
    const res = await api.importChromePasswordsCsv();
    if (res.imported > 0) {
      await refresh();
      flashToast(`${dict().vault.importedPrefix} ${res.imported} ${dict().vault.entriesUnit}`);
    }
  };

  const toggleReveal = async (id: string) => {
    const cur = revealedMap();
    if (cur[id]) {
      const next = { ...cur };
      delete next[id];
      setRevealedMap(next);
      return;
    }
    if (!api) return;
    const pw = await api.revealVaultPassword(id);
    if (pw !== null) {
      setRevealedMap({ ...cur, [id]: pw });
    }
  };

  const copyPassword = async (id: string) => {
    if (!api) return;
    const pw = revealedMap()[id] ?? (await api.revealVaultPassword(id));
    if (pw) {
      await navigator.clipboard.writeText(pw);
      flashToast(dict().vault.copied);
    }
  };

  const copyUsername = async (username: string) => {
    await navigator.clipboard.writeText(username);
    flashToast(dict().vault.copied);
  };

  return (
    <div class="page-shell">
      <div class="page-container">
        <header class="page-header" style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-start', gap: '16px', 'flex-wrap': 'wrap' }}>
          <div>
            <h1>{dict().vault.title}</h1>
            <p>{dict().vault.subtitle}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button class="action-btn" onClick={onImportCsv}>
              <Upload size={14} />
              <span>{dict().vault.importCsv}</span>
            </button>
            <button class="action-btn" onClick={() => setAdding((v) => !v)}>
              <Plus size={14} />
              <span>{dict().vault.addEntry}</span>
            </button>
          </div>
        </header>

        <Show when={toast()}>
          <div class="metric-card" style={{ 'border-color': 'var(--border-accent)', color: 'var(--status-ok)', display: 'flex', 'align-items': 'center', gap: '8px' }}>
            <Check size={14} />
            <span>{toast()}</span>
          </div>
        </Show>

        <Show when={adding()}>
          <form class="card-section" onSubmit={onAddSubmit}>
            <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '10px' }}>
              <input
                class="history-search"
                type="text"
                placeholder={dict().vault.siteUrl}
                value={siteInput()}
                onInput={(e) => setSiteInput(e.currentTarget.value)}
                required
              />
              <input
                class="history-search"
                type="text"
                placeholder={dict().vault.username}
                value={userInput()}
                onInput={(e) => setUserInput(e.currentTarget.value)}
                required
              />
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                class="history-search tabular"
                style={{ flex: 1 }}
                type="text"
                placeholder={dict().vault.password}
                value={passInput()}
                onInput={(e) => setPassInput(e.currentTarget.value)}
                required
              />
              <button type="button" class="action-btn" style={{ height: '38px' }} onClick={onGenerate}>
                <Sparkles size={13} />
                <span>{dict().vault.generatePass}</span>
              </button>
              <button type="submit" class="action-btn" style={{ height: '38px' }}>
                {dict().newTab.save}
              </button>
            </div>
            <input
              class="history-search"
              type="text"
              placeholder={dict().vault.notes}
              value={notesInput()}
              onInput={(e) => setNotesInput(e.currentTarget.value)}
            />
          </form>
        </Show>

        <input
          class="history-search"
          type="text"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          placeholder={dict().vault.searchPlaceholder}
        />

        <Show
          when={filtered().length > 0}
          fallback={
            <div class="card-section" style={{ padding: '28px', 'align-items': 'center', 'text-align': 'center', gap: '10px' }}>
              <KeyRound size={26} color="var(--text-muted)" />
              <p style={{ color: 'var(--text-secondary)', 'max-width': '480px' }}>{dict().vault.empty}</p>
            </div>
          }
        >
          <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
            <For each={filtered()}>
              {(entry) => (
                <div class="history-item">
                  <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', flex: 1, 'min-width': 0 }}>
                    <div class="ext-icon-box" style={{ width: '34px', height: '34px' }}>
                      <KeyRound size={15} color="var(--accent)" />
                    </div>
                    <div style={{ 'min-width': 0, flex: 1 }}>
                      <div style={{ 'font-weight': 500 }}>
                        {entry.title}{' '}
                        <span style={{ 'font-size': '11.5px', color: 'var(--text-muted)', 'font-weight': 400 }}>
                          · {extractHostname(entry.origin)}
                        </span>
                      </div>
                      <div style={{ 'font-size': '12px', color: 'var(--text-secondary)', display: 'flex', gap: '12px', 'margin-top': '2px' }}>
                        <span>{entry.username}</span>
                        <span class="tabular" style={{ color: 'var(--text-muted)' }}>
                          {revealedMap()[entry.id] ?? '••••••••••••'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button
                      class="ghost-icon-btn"
                      title={dict().vault.copyUser}
                      onClick={() => void copyUsername(entry.username)}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      class="ghost-icon-btn"
                      title={revealedMap()[entry.id] ? dict().vault.hide : dict().vault.reveal}
                      onClick={() => void toggleReveal(entry.id)}
                    >
                      {revealedMap()[entry.id] ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    <button
                      class="chip-btn"
                      onClick={() => void copyPassword(entry.id)}
                    >
                      <KeyRound size={12} />
                      <span>{dict().vault.copyPass}</span>
                    </button>
                    <button
                      class="ghost-icon-btn"
                      title={dict().bookmarks.delete}
                      onClick={async () => {
                        if (!api) return;
                        setEntries(await api.deleteVaultEntry(entry.id));
                      }}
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
    </div>
  );
};
