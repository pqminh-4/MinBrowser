import { createSignal, For, onCleanup, onMount, Show, type Component, type JSX } from 'solid-js';
import { Check, ChevronDown, Search, X } from 'lucide-solid';
import '../styles/ui.css';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

export const CustomSelect = <T extends string = string>(props: {
  value: T;
  options: ReadonlyArray<SelectOption<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
  class?: string;
  style?: JSX.CSSProperties;
  ariaLabel?: string;
}) => {
  const [open, setOpen] = createSignal(false);
  const [focusIdx, setFocusIdx] = createSignal(-1);
  let wrapRef: HTMLDivElement | undefined;

  const selectedOption = () => props.options.find((o) => o.value === props.value);

  onMount(() => {
    const onDocDown = (e: MouseEvent) => {
      if (open() && wrapRef && !wrapRef.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocDown);
    onCleanup(() => window.removeEventListener('mousedown', onDocDown));
  });

  const handleKeyDown = (e: KeyboardEvent) => {
    if (props.disabled) return;
    if (e.key === 'Escape') {
      if (open()) {
        e.preventDefault();
        setOpen(false);
      }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open()) {
        const curIdx = props.options.findIndex((o) => o.value === props.value);
        setFocusIdx(Math.max(0, curIdx));
        setOpen(true);
      } else {
        const opt = props.options[focusIdx()];
        if (opt) props.onChange(opt.value);
        setOpen(false);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open()) {
        const curIdx = props.options.findIndex((o) => o.value === props.value);
        setFocusIdx(Math.max(0, curIdx));
        setOpen(true);
      } else {
        setFocusIdx((i) => (i + 1) % props.options.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open()) {
        setFocusIdx((i) => (i - 1 + props.options.length) % props.options.length);
      }
    }
  };

  return (
    <div ref={wrapRef} class={`ui-select-wrap ${props.class ?? ''}`} style={props.style}>
      <button
        type="button"
        class="ui-select-trigger"
        disabled={props.disabled}
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-label={props.ariaLabel}
        onClick={() => {
          if (props.disabled) return;
          const next = !open();
          if (next) {
            const curIdx = props.options.findIndex((o) => o.value === props.value);
            setFocusIdx(Math.max(0, curIdx));
          }
          setOpen(next);
        }}
        onKeyDown={handleKeyDown}
      >
        <span class="ui-select-label">{selectedOption()?.label ?? props.value}</span>
        <ChevronDown size={14} class="ui-select-chevron" />
      </button>

      <Show when={open()}>
        <div class="ui-select-menu" role="listbox">
          <For each={props.options}>
            {(opt, idx) => (
              <button
                type="button"
                role="option"
                aria-selected={opt.value === props.value}
                class="ui-select-option"
                classList={{
                  selected: opt.value === props.value,
                  focused: focusIdx() === idx(),
                }}
                onMouseEnter={() => setFocusIdx(idx())}
                onClick={() => {
                  props.onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span style={{ overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                  {opt.label}
                </span>
                <Show when={opt.value === props.value}>
                  <Check size={13} color="var(--accent)" />
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
};

export const SegmentedControl = <T extends string = string>(props: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string; icon?: JSX.Element }>;
  onChange: (value: T) => void;
  full?: boolean;
  class?: string;
}) => (
  <div class={`ui-segmented ${props.full ? 'full' : ''} ${props.class ?? ''}`} role="tablist">
    <For each={props.options}>
      {(opt) => (
        <button
          type="button"
          role="tab"
          aria-selected={props.value === opt.value}
          class="ui-seg-btn"
          classList={{ active: props.value === opt.value }}
          onClick={() => props.onChange(opt.value)}
        >
          <Show when={opt.icon}>{opt.icon}</Show>
          <span>{opt.label}</span>
        </button>
      )}
    </For>
  </div>
);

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
    class="ui-toggle"
    classList={{ on: props.checked }}
    onClick={props.onToggle}
  >
    <span class="ui-toggle-thumb" />
  </button>
);

export const CustomCheckbox: Component<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}> = (props) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={props.checked}
    class="ui-checkbox-label"
    onClick={() => props.onChange(!props.checked)}
  >
    <span class="ui-checkbox-box" classList={{ checked: props.checked }} aria-hidden="true">
      <Show when={props.checked}>
        <Check size={11} stroke-width={2.6} />
      </Show>
    </span>
    <span>{props.label}</span>
  </button>
);

export const CustomSlider: Component<{
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  width?: string;
}> = (props) => (
  <input
    type="range"
    class="ui-slider"
    min={props.min}
    max={props.max}
    step={props.step ?? 1}
    value={props.value}
    style={{ width: props.width ?? '110px' }}
    onInput={(e) => props.onChange(Number(e.currentTarget.value))}
  />
);

export const SearchField: Component<{
  value: string;
  onInput: (value: string) => void;
  placeholder: string;
  width?: string;
  height?: string;
  autofocus?: boolean;
}> = (props) => (
  <div class="ui-search-wrap" style={props.width ? { width: props.width } : undefined}>
    <span class="ui-search-icon">
      <Search size={14} />
    </span>
    <input
      type="text"
      class="ui-search-input"
      style={props.height ? { height: props.height } : undefined}
      placeholder={props.placeholder}
      value={props.value}
      autofocus={props.autofocus}
      onInput={(e) => props.onInput(e.currentTarget.value)}
    />
    <Show when={props.value.length > 0}>
      <button
        type="button"
        class="ui-search-clear"
        onClick={() => props.onInput('')}
        aria-label="Clear"
      >
        <X size={13} />
      </button>
    </Show>
  </div>
);

export const EmptyState: Component<{
  icon?: JSX.Element;
  message: string;
  action?: JSX.Element;
}> = (props) => (
  <div class="ui-empty-state">
    <Show when={props.icon}>
      <div class="ui-empty-icon">{props.icon}</div>
    </Show>
    <div class="ui-empty-title">{props.message}</div>
    <Show when={props.action}>{props.action}</Show>
  </div>
);
