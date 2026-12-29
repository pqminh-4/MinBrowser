import { createEffect, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import {
  DEFAULT_SETTINGS,
  getDict,
  type BrowserSnapshot,
  type TranslationDict,
} from '@minbrowser/shared';

export function useInternalPage(
  getTitle: (dict: TranslationDict) => string,
  onSnapshotUpdate?: (snap: BrowserSnapshot) => void,
) {
  const api = window.minInternal!;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot | null>(null);
  const [systemPrefersLight, setSystemPrefersLight] = createSignal(
    window.matchMedia('(prefers-color-scheme: light)').matches,
  );

  const settings = createMemo(() => snapshot()?.settings ?? DEFAULT_SETTINGS);
  const dict = createMemo(() => getDict(settings().locale));
  const numLocale = createMemo(() => (settings().locale === 'vi' ? 'vi-VN' : 'en-US'));
  const isIncognito = createMemo(() => Boolean(snapshot()?.isIncognito));
  const resolvedMode = createMemo<'dark' | 'light'>(() => {
    const s = settings();
    if (isIncognito()) return 'dark';
    return s.colorMode === 'system' ? (systemPrefersLight() ? 'light' : 'dark') : s.colorMode;
  });

  createEffect(() => {
    const s = settings();
    const incog = isIncognito();

    document.documentElement.dataset.theme = incog ? 'quiet-architectural' : s.themePreset;
    document.documentElement.dataset.mode = resolvedMode();
    document.documentElement.lang = s.locale;
    document.title = `${getTitle(dict())} — MinBrowser`;
  });

  onMount(() => {
    const mql = window.matchMedia('(prefers-color-scheme: light)');
    const onThemeChange = (e: MediaQueryListEvent) => setSystemPrefersLight(e.matches);
    mql.addEventListener('change', onThemeChange);

    void api
      .getSnapshot()
      .then((initial) => {
        if (initial) {
          setSnapshot(initial);
          onSnapshotUpdate?.(initial);
        }
      })
      .catch(() => {});

    const off = api.onStateUpdated((next) => {
      setSnapshot(next);
      onSnapshotUpdate?.(next);
    });

    onCleanup(() => {
      mql.removeEventListener('change', onThemeChange);
      off();
    });
  });

  return {
    api,
    snapshot,
    settings,
    dict,
    numLocale,
    isIncognito,
    resolvedMode,
  };
}
