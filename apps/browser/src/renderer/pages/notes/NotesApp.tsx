import { createEffect, createSignal, onCleanup, onMount, type Component } from 'solid-js';
import { DEFAULT_SETTINGS, type BrowserSnapshot } from '@minbrowser/shared';

const STORAGE_KEY = 'minbrowser.scratchpad.v1';

export const NotesApp: Component = () => {
  const api = window.minInternal;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot | null>(null);
  const [text, setText] = createSignal(localStorage.getItem(STORAGE_KEY) ?? '');

  createEffect(() => {
    const s = snapshot()?.settings ?? DEFAULT_SETTINGS;
    document.documentElement.dataset.theme = s.themePreset;
    document.documentElement.dataset.mode = s.colorMode === 'light' ? 'light' : 'dark';
  });

  onMount(() => {
    if (!api) return;
    void api.getSnapshot().then((s) => setSnapshot(s));
    const off = api.onStateUpdated((s) => setSnapshot(s));
    onCleanup(off);
  });

  const handleInput = (val: string) => {
    setText(val);
    localStorage.setItem(STORAGE_KEY, val);
  };

  return (
    <div style={{ width: '100%', height: '100%', background: 'var(--bg-canvas)', padding: '18px' }}>
      <div style={{ 'font-size': '13px', 'font-weight': 600, 'margin-bottom': '12px', color: 'var(--text-secondary)' }}>
        Min Scratchpad
      </div>
      <textarea
        class="notes-area"
        value={text()}
        onInput={(e) => handleInput(e.currentTarget.value)}
        placeholder="Ghi chú nhanh tại đây... (tự động lưu cục bộ)"
      />
    </div>
  );
};
