import type { Component } from 'solid-js';

export const BrandMark: Component<{ size?: number }> = (props) => {
  const s = () => props.size ?? 18;
  return (
    <svg width={s()} height={s()} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3.5 18.5V5.5L12 13.2L20.5 5.5V18.5"
        stroke="currentColor"
        stroke-width="2.1"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M12 13.2V19"
        stroke="var(--accent)"
        stroke-width="2.1"
        stroke-linecap="round"
      />
    </svg>
  );
};
