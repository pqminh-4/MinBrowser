import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@minbrowser/shared'] })],
    build: {
      rollupOptions: {
        external: ['@minbrowser/adblock-native', 'node:sqlite'],
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@minbrowser/shared', '@mozilla/readability'] })],
    build: {
      isolatedEntries: true,
      rollupOptions: {
        input: {
          chrome: resolve(__dirname, 'src/preload/chrome.ts'),
          content: resolve(__dirname, 'src/preload/content.ts'),
          internal: resolve(__dirname, 'src/preload/internal.ts'),
          contextmenu: resolve(__dirname, 'src/preload/contextmenu.ts'),
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
        },
      },
    },
  },
  renderer: {
    plugins: [solid()],
    root: resolve(__dirname, 'src/renderer'),
    build: {
      outDir: resolve(__dirname, 'out/renderer'),
      rollupOptions: {
        input: {
          chrome: resolve(__dirname, 'src/renderer/chrome.html'),
          overlay: resolve(__dirname, 'src/renderer/overlay.html'),
          newtab: resolve(__dirname, 'src/renderer/newtab.html'),
          settings: resolve(__dirname, 'src/renderer/settings.html'),
          history: resolve(__dirname, 'src/renderer/history.html'),
          notes: resolve(__dirname, 'src/renderer/notes.html'),
          bookmarks: resolve(__dirname, 'src/renderer/bookmarks.html'),
          downloads: resolve(__dirname, 'src/renderer/downloads.html'),
          extensions: resolve(__dirname, 'src/renderer/extensions.html'),
          screenshot: resolve(__dirname, 'src/renderer/screenshot.html'),
          passwords: resolve(__dirname, 'src/renderer/passwords.html'),
          contextmenu: resolve(__dirname, 'src/renderer/contextmenu.html'),
        },
      },
    },
  },
});
