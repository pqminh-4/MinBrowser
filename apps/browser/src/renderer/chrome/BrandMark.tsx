import type { Component } from 'solid-js';

export const BrandMark: Component<{ size?: number }> = (props) => {
  const s = () => props.size ?? 17;
  return (
    <svg width={s()} height={s()} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3.75 18.25V5.75L12 13L20.25 5.75V18.25"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M12 13V18.75"
        stroke="var(--accent)"
        stroke-width="2"
        stroke-linecap="round"
      />
    </svg>
  );
};
