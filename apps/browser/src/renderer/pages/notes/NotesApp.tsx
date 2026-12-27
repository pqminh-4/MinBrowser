import {
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  type Component,
  type JSX,
} from 'solid-js';
import { Download, Eye, Pencil, Plus, Trash2 } from 'lucide-solid';
import type { NoteRecord } from '@minbrowser/shared';
import { ConfirmDialog } from '../shared/InternalComponents';
import { useInternalPage } from '../shared/useInternalPage';

const LEGACY_STORAGE_KEY = 'minbrowser:scratchpad';

/**
 * Pure JSX inline Markdown formatter (bold, italic, inline code) — zero raw innerHTML / zero XSS risk.
 */
function renderInlineMarkdown(line: string): JSX.Element[] {
  const tokens: JSX.Element[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > lastIdx) tokens.push(line.slice(lastIdx, m.index));
    const tok = m[0];
    if (tok.startsWith('`')) {
      tokens.push(<code>{tok.slice(1, -1)}</code>);
    } else if (tok.startsWith('**')) {
      tokens.push(<strong>{tok.slice(2, -2)}</strong>);
    } else {
      tokens.push(<em>{tok.slice(1, -1)}</em>);
    }
    lastIdx = m.index + tok.length;
  }
  if (lastIdx < line.length) tokens.push(line.slice(lastIdx));
  return tokens;
}

function renderSafeMarkdownBlocks(content: string): JSX.Element[] {
  const lines = content.split(/\r?\n/);
  const blocks: JSX.Element[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      blocks.push(
        <pre>
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      i++;
      continue;
    }

    if (/^###\s+/.test(line)) {
      blocks.push(<h3>{renderInlineMarkdown(line.replace(/^###\s+/, ''))}</h3>);
    } else if (/^##\s+/.test(line)) {
      blocks.push(<h2>{renderInlineMarkdown(line.replace(/^##\s+/, ''))}</h2>);
    } else if (/^#\s+/.test(line)) {
      blocks.push(<h1>{renderInlineMarkdown(line.replace(/^#\s+/, ''))}</h1>);
    } else if (/^>\s?/.test(line)) {
      blocks.push(<blockquote>{renderInlineMarkdown(line.replace(/^>\s?/, ''))}</blockquote>);
    } else if (/^[-*]\s+/.test(line)) {
      const listItems: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        listItems.push(lines[i].replace(/^[-*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul>
          {listItems.map((it) => (
            <li>{renderInlineMarkdown(it)}</li>
          ))}
        </ul>,
      );
      continue;
    } else if (line.trim()) {
      blocks.push(<p>{renderInlineMarkdown(line)}</p>);
    }
    i++;
  }
  return blocks;
}

export const NotesApp: Component = () => {
  const [notes, setNotes] = createSignal<NoteRecord[]>([]);
  const [activeId, setActiveId] = createSignal<string | null>(null);
  const [search, setSearch] = createSignal('');
  const [mode, setMode] = createSignal<'edit' | 'preview'>('edit');
  const [draftTitle, setDraftTitle] = createSignal('');
  const [draftContent, setDraftContent] = createSignal('');
  const [pendingDeleteId, setPendingDeleteId] = createSignal<string | null>(null);

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let dirtyLocal = false;

  const { api, dict, numLocale, isIncognito } = useInternalPage(
    (d) => d.notes.title,
    () => {
      // Live sync between Notes Web Panel and full min://notes tab when idle
      if (!dirtyLocal && !isIncognito()) {
        void loadNotes(false);
      }
    },
  );

  const selectNote = (note: NoteRecord | null) => {
    setActiveId(note?.id ?? null);
    setDraftTitle(note?.title ?? '');
    setDraftContent(note?.content ?? '');
    dirtyLocal = false;
  };

  const loadNotes = async (migrateIfNeeded: boolean) => {
    if (isIncognito()) {
      if (notes().length === 0) {
        const mem: NoteRecord = {
          id: 'incognito-mem-1',
          title: '',
          content: '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        setNotes([mem]);
        selectNote(mem);
      }
      return;
    }

    try {
      let list = await api.listNotes();
      if (migrateIfNeeded && list.length === 0) {
        try {
          const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
          if (legacy && legacy.trim()) {
            list = await api.migrateLegacyNote(legacy);
            localStorage.removeItem(LEGACY_STORAGE_KEY);
          }
        } catch {
          // Ignore storage access error
        }
      }
      setNotes(list);
      const curId = activeId();
      const matched = list.find((n) => n.id === curId) ?? list[0] ?? null;
      if (matched) {
        if (matched.id !== curId || !dirtyLocal) {
          selectNote(matched);
        }
      } else {
        selectNote(null);
      }
    } catch {
      // Ignore transient IPC error
    }
  };

  onMount(() => {
    void loadNotes(true);
    onCleanup(() => {
      if (saveTimer) clearTimeout(saveTimer);
    });
  });

  const filteredNotes = createMemo(() => {
    const q = search().trim().toLowerCase();
    if (!q) return notes();
    return notes().filter(
      (n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q),
    );
  });

  const wordCount = createMemo(() => {
    const t = draftContent().trim();
    return t ? t.split(/\s+/).filter(Boolean).length : 0;
  });

  const handleCreate = async () => {
    if (isIncognito()) {
      const mem: NoteRecord = {
        id: `incog-${Date.now()}`,
        title: '',
        content: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setNotes((prev) => [mem, ...prev]);
      selectNote(mem);
      setMode('edit');
      return;
    }

    const created = await api.createNote('', '');
    if (created) {
      setNotes((prev) => [created, ...prev]);
      selectNote(created);
      setMode('edit');
    }
  };

  const scheduleSave = (title: string, content: string) => {
    const id = activeId();
    if (!id) return;
    dirtyLocal = true;

    if (isIncognito()) {
      setNotes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, title, content, updatedAt: Date.now() } : n)),
      );
      dirtyLocal = false;
      return;
    }

    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void api.updateNote(id, { title, content }).then((updated) => {
        dirtyLocal = false;
        if (updated) {
          setNotes((prev) => prev.map((n) => (n.id === id ? updated : n)));
        }
      });
    }, 280);
  };

  const confirmDelete = async () => {
    const id = pendingDeleteId();
    setPendingDeleteId(null);
    if (!id) return;
    if (isIncognito()) {
      const next = notes().filter((n) => n.id !== id);
      setNotes(next);
      selectNote(next[0] ?? null);
      return;
    }
    const list = await api.deleteNote(id);
    setNotes(list);
    selectNote(list[0] ?? null);
  };

  const handleExport = () => {
    void api.exportNote(draftTitle() || dict().notes.untitled, draftContent());
  };

  return (
    <div class="notes-shell">
      <aside class="notes-sidebar">
        <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '8px' }}>
          <strong style={{ 'font-size': '13.5px' }}>{dict().notes.title}</strong>
          <button class="action-btn" style={{ height: '28px', padding: '0 9px' }} onClick={() => void handleCreate()}>
            <Plus size={13} />
            <span>{dict().notes.newNote}</span>
          </button>
        </div>

        <input
          class="history-search"
          style={{ height: '30px', 'font-size': '12px', padding: '0 10px' }}
          type="text"
          placeholder={dict().notes.searchPlaceholder}
          value={search()}
          onInput={(e) => setSearch(e.currentTarget.value)}
        />

        <div class="notes-list">
          <For each={filteredNotes()}>
            {(note) => (
              <button
                class="note-list-item"
                classList={{ active: activeId() === note.id }}
                onClick={() => selectNote(note)}
              >
                <div style={{ 'font-size': '12.5px', 'font-weight': 500, overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                  {note.title.trim() || dict().notes.untitled}
                </div>
                <div class="tabular" style={{ 'font-size': '10.5px', color: 'var(--text-muted)' }}>
                  {new Date(note.updatedAt).toLocaleString(numLocale(), {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </button>
            )}
          </For>
        </div>
      </aside>

      <main class="notes-editor-col">
        <Show when={isIncognito()}>
          <div class="banner-box info" style={{ padding: '7px 11px', 'font-size': '11.5px' }}>
            <span>{dict().notes.incognitoBanner}</span>
          </div>
        </Show>

        <Show
          when={activeId()}
          fallback={
            <div style={{ flex: 1, display: 'flex', 'flex-direction': 'column', 'align-items': 'center', 'justify-content': 'center', gap: '12px', color: 'var(--text-muted)', 'text-align': 'center' }}>
              <span>{dict().notes.empty}</span>
              <button class="action-btn" onClick={() => void handleCreate()}>
                <Plus size={14} />
                <span>{dict().notes.newNote}</span>
              </button>
            </div>
          }
        >
          <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '8px', 'flex-wrap': 'wrap' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button class="chip-btn" classList={{ active: mode() === 'edit' }} onClick={() => setMode('edit')}>
                <Pencil size={12} />
                <span>{dict().notes.editMode}</span>
              </button>
              <button class="chip-btn" classList={{ active: mode() === 'preview' }} onClick={() => setMode('preview')}>
                <Eye size={12} />
                <span>{dict().notes.previewMode}</span>
              </button>
            </div>

            <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
              <span class="tabular" style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
                {wordCount()} {dict().notes.wordsUnit} · {draftContent().length} {dict().notes.charsUnit}
              </span>
              <button class="ghost-icon-btn" onClick={handleExport} title={dict().notes.exportNote}>
                <Download size={13} />
              </button>
              <button
                class="ghost-icon-btn"
                onClick={() => setPendingDeleteId(activeId())}
                title={dict().common.delete}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          <input
            class="notes-title-input"
            type="text"
            placeholder={dict().notes.titlePlaceholder}
            value={draftTitle()}
            onInput={(e) => {
              const v = e.currentTarget.value;
              setDraftTitle(v);
              scheduleSave(v, draftContent());
            }}
          />

          <Show
            when={mode() === 'edit'}
            fallback={<div class="notes-preview">{renderSafeMarkdownBlocks(draftContent())}</div>}
          >
            <textarea
              class="notes-area"
              value={draftContent()}
              onInput={(e) => {
                const v = e.currentTarget.value;
                setDraftContent(v);
                scheduleSave(draftTitle(), v);
              }}
              placeholder={dict().notes.bodyPlaceholder}
            />
          </Show>
        </Show>
      </main>

      <ConfirmDialog
        open={pendingDeleteId() !== null}
        title={dict().common.delete}
        message={dict().notes.confirmDelete}
        confirmLabel={dict().common.delete}
        cancelLabel={dict().common.cancel}
        danger={true}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPendingDeleteId(null)}
      />
    </div>
  );
};
