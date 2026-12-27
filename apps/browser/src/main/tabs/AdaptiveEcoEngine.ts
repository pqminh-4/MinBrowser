import type { BrowserSettings, EcoStats, TabState } from '@minbrowser/shared';

export interface EcoEvaluationContext {
  tabs: TabState[];
  activeTabId: string | null;
  splitTabId: string | null;
  settings: BrowserSettings;
  now: number;
}

/**
 * Pure, deterministic evaluator deciding which background tabs should enter
 * hibernation to free Chromium renderer RAM without disrupting user work.
 */
export function selectTabsToHibernate(ctx: EcoEvaluationContext): TabState[] {
  const { tabs, activeTabId, splitTabId, settings, now } = ctx;
  if (!settings.ecoEnabled) return [];

  const timeoutMs = Math.max(1, settings.ecoTimeoutMinutes) * 60 * 1000;
  const candidates: TabState[] = [];

  for (const tab of tabs) {
    if (tab.isHibernated) continue;
    if (tab.id === activeTabId || tab.id === splitTabId) continue;
    if (tab.url.startsWith('min://')) continue;
    if (settings.ecoProtectPinned && tab.isPinned) continue;
    if (settings.ecoProtectAudio && tab.isAudioPlaying) continue;
    if (tab.hasFormDirty || tab.hasActiveMediaCapture) continue;

    if (now - tab.lastActiveAt >= timeoutMs) {
      candidates.push(tab);
    }
  }

  return candidates;
}

export interface ProcessMetricSample {
  pid: number;
  type: string;
  workingSetSizeKB: number;
}

export function computeEcoStats(
  metrics: ProcessMetricSample[],
  tabs: TabState[],
  pidToTabId: Map<number, string>,
  hibernatedSavedKB: Map<string, number>,
): { stats: EcoStats; tabMemoryKB: Map<string, number> } {
  let totalKB = 0;
  let shellKB = 0;
  const tabMemoryKB = new Map<string, number>();

  for (const m of metrics) {
    totalKB += m.workingSetSizeKB;
    const tabId = pidToTabId.get(m.pid);
    if (tabId) {
      tabMemoryKB.set(tabId, (tabMemoryKB.get(tabId) ?? 0) + m.workingSetSizeKB);
    } else if (m.type !== 'Tab') {
      shellKB += m.workingSetSizeKB;
    }
  }

  let activeRendererCount = 0;
  let hibernatedTabCount = 0;
  let estimatedSavedKB = 0;

  for (const tab of tabs) {
    if (tab.isHibernated) {
      hibernatedTabCount += 1;
      estimatedSavedKB += hibernatedSavedKB.get(tab.id) ?? 95 * 1024;
    } else {
      activeRendererCount += 1;
    }
  }

  return {
    stats: {
      totalMemoryMB: Math.round(totalKB / 1024),
      shellMemoryMB: Math.round(shellKB / 1024),
      activeRendererCount,
      hibernatedTabCount,
      estimatedSavedMB: Math.round(estimatedSavedKB / 1024),
    },
    tabMemoryKB,
  };
}
