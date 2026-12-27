import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type TabState } from '@minbrowser/shared';
import { computeEcoStats, selectTabsToHibernate } from './AdaptiveEcoEngine';

function makeTab(overrides: Partial<TabState>): TabState {
  return {
    id: 'tab-1',
    workspaceId: 'ws-work',
    groupId: null,
    url: 'https://example.com',
    title: 'Example',
    favicon: null,
    isPinned: false,
    isLoading: false,
    canGoBack: false,
    canGoForward: false,
    isAudioPlaying: false,
    isMuted: false,
    isHibernated: false,
    hibernatedAt: null,
    lastActiveAt: 0,
    scrollY: 0,
    memoryKB: 120_000,
    zoomFactor: 1.0,
    isBookmarked: false,
    isReaderMode: false,
    isDarkMode: false,
    shieldBlockedCount: 0,
    isShieldEnabled: true,
    ...overrides,
  };
}

describe('AdaptiveEcoEngine', () => {
  it('hibernates eligible idle tabs while protecting active, split, audio, pinned, dirty form, and internal tabs', () => {
    const now = 30 * 60 * 1000;
    const oldTime = 0;
    const recentTime = now - 2 * 60 * 1000;

    const tabs: TabState[] = [
      makeTab({ id: 'active', lastActiveAt: oldTime }),
      makeTab({ id: 'split', lastActiveAt: oldTime }),
      makeTab({ id: 'audio', lastActiveAt: oldTime, isAudioPlaying: true }),
      makeTab({ id: 'pinned', lastActiveAt: oldTime, isPinned: true }),
      makeTab({ id: 'dirty', lastActiveAt: oldTime, hasFormDirty: true }),
      makeTab({ id: 'internal', url: 'min://newtab', lastActiveAt: oldTime }),
      makeTab({ id: 'recent', lastActiveAt: recentTime }),
      makeTab({ id: 'already-sleeping', lastActiveAt: oldTime, isHibernated: true }),
      makeTab({ id: 'eligible-1', lastActiveAt: oldTime }),
      makeTab({ id: 'eligible-2', lastActiveAt: now - 15 * 60 * 1000 }),
    ];

    const selected = selectTabsToHibernate({
      tabs,
      activeTabId: 'active',
      splitTabId: 'split',
      settings: { ...DEFAULT_SETTINGS, ecoTimeoutMinutes: 12 },
      now,
    });

    expect(selected.map((t) => t.id)).toEqual(['eligible-1', 'eligible-2']);
  });

  it('returns empty list when ecoEnabled is false', () => {
    const selected = selectTabsToHibernate({
      tabs: [makeTab({ id: 'eligible', lastActiveAt: 0 })],
      activeTabId: null,
      splitTabId: null,
      settings: { ...DEFAULT_SETTINGS, ecoEnabled: false },
      now: 60 * 60 * 1000,
    });
    expect(selected).toEqual([]);
  });

  it('computes accurate RAM usage and saved RAM across active and hibernated tabs', () => {
    const tabs: TabState[] = [
      makeTab({ id: 't1', isHibernated: false }),
      makeTab({ id: 't2', isHibernated: true }),
      makeTab({ id: 't3', isHibernated: true }),
    ];
    const pidMap = new Map<number, string>([[200, 't1']]);
    const savedMap = new Map<string, number>([['t2', 180 * 1024]]); // t3 uses 95MB default

    const { stats, tabMemoryKB } = computeEcoStats(
      [
        { pid: 100, type: 'Browser', workingSetSizeKB: 50 * 1024 },
        { pid: 101, type: 'GPU', workingSetSizeKB: 40 * 1024 },
        { pid: 200, type: 'Tab', workingSetSizeKB: 150 * 1024 },
      ],
      tabs,
      pidMap,
      savedMap,
    );

    expect(stats.totalMemoryMB).toBe(240);
    expect(stats.shellMemoryMB).toBe(90);
    expect(stats.activeRendererCount).toBe(1);
    expect(stats.hibernatedTabCount).toBe(2);
    expect(stats.estimatedSavedMB).toBe(275);
    expect(tabMemoryKB.get('t1')).toBe(150 * 1024);
  });
});
