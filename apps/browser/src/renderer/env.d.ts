/// <reference types="vite/client" />
import type { MinChromeApi } from '../preload/chrome';
import type { MinContextMenuApi } from '../preload/contextmenu';
import type { MinInternalApi } from '../preload/internal';

declare global {
  interface Window {
    minBrowser?: MinChromeApi;
    minInternal?: MinInternalApi;
    minContextMenu?: MinContextMenuApi;
  }
}

export {};
