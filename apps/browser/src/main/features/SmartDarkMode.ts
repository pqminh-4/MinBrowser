/**
 * Lightweight, GPU-accelerated Smart Dark Mode CSS engine.
 * Inverts bright light-mode web pages to calm Nordic Slate darkness while
 * re-inverting photos, videos, canvas, and embedded media so colors stay true.
 */
export const SMART_DARK_STYLE_ID = 'min-smart-dark-mode-css';

export const SMART_DARK_CSS = `
html[data-min-smart-dark='1'] {
  filter: invert(0.91) hue-rotate(180deg) contrast(0.96) brightness(0.97) !important;
  background-color: #14181e !important;
}

html[data-min-smart-dark='1'] img,
html[data-min-smart-dark='1'] video,
html[data-min-smart-dark='1'] picture,
html[data-min-smart-dark='1'] canvas,
html[data-min-smart-dark='1'] svg image,
html[data-min-smart-dark='1'] iframe,
html[data-min-smart-dark='1'] [style*='background-image'] {
  filter: invert(1) hue-rotate(180deg) !important;
}

html[data-min-smart-dark='1'] img img,
html[data-min-smart-dark='1'] [style*='background-image'] img {
  filter: none !important;
}
`;

export function buildToggleSmartDarkScript(enable: boolean): string {
  const escapedCss = JSON.stringify(SMART_DARK_CSS);
  const id = JSON.stringify(SMART_DARK_STYLE_ID);
  if (!enable) {
    return `(() => {
      document.documentElement.removeAttribute('data-min-smart-dark');
      const el = document.getElementById(${id});
      if (el) el.remove();
      return false;
    })();`;
  }
  return `(() => {
    let el = document.getElementById(${id});
    if (!el) {
      el = document.createElement('style');
      el.id = ${id};
      el.textContent = ${escapedCss};
      (document.head || document.documentElement).appendChild(el);
    }
    document.documentElement.setAttribute('data-min-smart-dark', '1');
    return true;
  })();`;
}
