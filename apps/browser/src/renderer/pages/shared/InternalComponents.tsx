import { createEffect, createSignal, onCleanup, Show, type Component } from 'solid-js';
export {
  CustomCheckbox,
  CustomSelect,
  CustomSlider,
  EmptyState,
  SearchField,
  SegmentedControl,
  ToggleSwitch,
  type SelectOption,
} from '../../components/UiPrimitives';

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
}> = (props) => {
  let cancelBtnRef: HTMLButtonElement | undefined;

  createEffect(() => {
    if (!props.open) return;
    queueMicrotask(() => cancelBtnRef?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        props.onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  return (
    <Show when={props.open}>
      <div
        class="modal-backdrop"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onCancel();
        }}
      >
        <div class="modal-card" role="dialog" aria-modal="true">
          <div style={{ 'font-size': '15px', 'font-weight': 600 }}>{props.title}</div>
          <div style={{ 'font-size': '13px', color: 'var(--text-secondary)', 'line-height': 1.5 }}>
            {props.message}
          </div>
          <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px', 'margin-top': '4px' }}>
            <button ref={cancelBtnRef} type="button" class="chip-btn" onClick={props.onCancel}>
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
};
