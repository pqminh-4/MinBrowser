import { createSignal, onCleanup, Show, type Component } from 'solid-js';

export const ToggleSwitch: Component<{
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  label?: string;
}> = (props) => (
  <button
    type="button"
    role="switch"
    aria-checked={props.checked}
    aria-label={props.label}
    title={props.label}
    disabled={props.disabled}
    class="toggle-btn"
    classList={{ on: props.checked }}
    onClick={props.onToggle}
  >
    <span />
  </button>
);

export function useToast(durationMs = 2600) {
  const [message, setMessage] = createSignal('');
  const [kind, setKind] = createSignal<'info' | 'error'>('info');
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clear = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    setMessage('');
  };

  const show = (msg: string, level: 'info' | 'error' = 'info') => {
    if (timer) clearTimeout(timer);
    setKind(level);
    setMessage(msg);
    timer = setTimeout(() => {
      timer = null;
      setMessage('');
    }, durationMs);
  };

  onCleanup(() => {
    if (timer) clearTimeout(timer);
  });

  return { message, kind, show, clear };
}

export const ConfirmDialog: Component<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = (props) => (
  <Show when={props.open}>
    <div
      class="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') props.onCancel();
      }}
    >
      <div class="modal-card" role="dialog" aria-modal="true">
        <div style={{ 'font-size': '15px', 'font-weight': 600 }}>{props.title}</div>
        <div style={{ 'font-size': '13px', color: 'var(--text-secondary)', 'line-height': 1.5 }}>
          {props.message}
        </div>
        <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px', 'margin-top': '4px' }}>
          <button type="button" class="chip-btn" onClick={props.onCancel}>
            {props.cancelLabel}
          </button>
          <button
            type="button"
            class="action-btn"
            classList={{ danger: Boolean(props.danger) }}
            onClick={props.onConfirm}
          >
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  </Show>
);
