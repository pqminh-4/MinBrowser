import { afterEach, describe, expect, it, vi } from 'vitest';
import { ForgetfulBrowsingManager } from './ForgetfulBrowsing';

describe('ForgetfulBrowsingManager (Brave Forgetful Browsing)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('clears storage only after the last tab of a forgetful domain closes and grace delay elapses', () => {
    vi.useFakeTimers();
    const cleared: string[] = [];
    const fakeSession = {} as never;

    const mgr = new ForgetfulBrowsingManager({
      isForgetfulDomain: (d) => d === 'shop.example',
      clearOriginStorage: async (_ses, origin) => {
        cleared.push(origin);
      },
      graceDelayMs: 5000,
    });

    // Two tabs open on shop.example
    mgr.trackTabNavigation('tab-1', fakeSession, 'https://shop.example/cart');
    mgr.trackTabNavigation('tab-2', fakeSession, 'https://shop.example/item/1');

    // Closing tab-1 must NOT clear because tab-2 is still open on shop.example
    mgr.onTabClosed('tab-1');
    vi.advanceTimersByTime(6000);
    expect(cleared).toEqual([]);

    // Closing tab-2 schedules cleanup; navigating back within 5s cancels it
    mgr.onTabClosed('tab-2');
    vi.advanceTimersByTime(2000);
    expect(cleared).toEqual([]);
    mgr.trackTabNavigation('tab-3', fakeSession, 'https://shop.example/home');
    vi.advanceTimersByTime(6000);
    expect(cleared).toEqual([]);

    // Now navigate tab-3 away to another domain -> after 5s, shop.example is wiped
    mgr.trackTabNavigation('tab-3', fakeSession, 'https://news.example/');
    vi.advanceTimersByTime(5000);
    expect(cleared).toEqual(['https://shop.example']);

    mgr.dispose();
  });
});
