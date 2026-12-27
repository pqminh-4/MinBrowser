export interface FilterListSource {
  id: string;
  name: string;
  url: string;
  category: 'ads' | 'privacy' | 'annoyances' | 'vietnam' | 'youtube';
}

export const FILTER_LIST_SOURCES: FilterListSource[] = [
  {
    id: 'easylist',
    name: 'EasyList',
    url: 'https://easylist.to/easylist/easylist.txt',
    category: 'ads',
  },
  {
    id: 'easyprivacy',
    name: 'EasyPrivacy',
    url: 'https://easylist.to/easylist/easyprivacy.txt',
    category: 'privacy',
  },
  {
    id: 'ublock-filters',
    name: 'uBlock Origin Filters',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt',
    category: 'ads',
  },
  {
    id: 'ublock-quick-fixes',
    name: 'uBlock Quick Fixes (YouTube)',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/quick-fixes.txt',
    category: 'youtube',
  },
  {
    id: 'peter-lowe',
    name: "Peter Lowe's Ad & Tracking List",
    url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext',
    category: 'privacy',
  },
  {
    id: 'fanboy-cookie',
    name: 'Fanboy Cookie Monsters',
    url: 'https://secure.fanboy.co.nz/fanboy-cookiemonster.txt',
    category: 'annoyances',
  },
  {
    id: 'abpvn',
    name: 'ABPVN (Vietnam)',
    url: 'https://raw.githubusercontent.com/abpvn/abpvn/master/filter/abpvn.txt',
    category: 'vietnam',
  },
];

/**
 * Bundled zero-latency rules active from millisecond 0 (works offline too)
 * before full community lists finish downloading & caching to FlatBuffers.
 */
export const BUILTIN_BASELINE_RULES: string[] = [
  // Global ad & tracking giants
  '||doubleclick.net^',
  '||googlesyndication.com^',
  '||googleadservices.com^',
  '||googletagservices.com^',
  '||google-analytics.com^',
  '||googletagmanager.com/gtag/js^$third-party',
  '||adservice.google.com^',
  '||adservice.google.com.vn^',
  '||pagead2.googlesyndication.com^',
  '||tpc.googlesyndication.com^',
  '||ads.youtube.com^',
  '||youtube.com/api/stats/ads^',
  '||youtube.com/pagead/^',
  '||youtube.com/ptracking^',
  '||youtube.com/get_midroll_info^',
  '||connect.facebook.net/*/fbevents.js^',
  '||an.facebook.com^',
  '||pixel.facebook.com^',
  '||ads.twitter.com^',
  '||analytics.twitter.com^',
  '||ads-api.tiktok.com^',
  '||analytics.tiktok.com^',
  '||taboola.com^',
  '||outbrain.com^',
  '||mgid.com^',
  '||criteo.com^',
  '||criteo.net^',
  '||pubmatic.com^',
  '||rubiconproject.com^',
  '||openx.net^',
  '||adnxs.com^',
  '||amazon-adsystem.com^',
  '||scorecardresearch.com^',
  '||quantserve.com^',
  '||hotjar.com^',
  '||mixpanel.com^',
  '||segment.io^',
  '||clarity.ms^',
  '||popads.net^',
  '||popcash.net^',
  '||propellerads.com^',
  // Vietnam major ad networks (ABPVN baseline)
  '||admicro.vn^',
  '||vcmedia.vn/ads^',
  '||eclick.vn^',
  '||adtima.vn^',
  '||ants.vn^',
  '||urekamedia.vn^',
  '||ambientdigital.com.vn^',
  '||novanet.vn^',
  '||polyad.net^',
  '||adbro.me^',
  '||blueseed.tv^',
  '||logging.admicro.vn^',
  '||lg1.logging.admicro.vn^',
  '||media1.admicro.vn^',
  // High-confidence cosmetic selectors (YouTube & Vietnamese news sites)
  'youtube.com###player-ads',
  'youtube.com##ytd-ad-slot-renderer',
  'youtube.com##ytd-in-feed-ad-layout-renderer',
  'youtube.com##ytd-promoted-sparkles-web-renderer',
  'youtube.com##ytd-display-ad-renderer',
  'youtube.com##ytd-companion-slot-renderer',
  'youtube.com##.ytp-ad-module',
  'youtube.com##.ytp-ad-overlay-container',
  'youtube.com###masthead-ad',
  'vnexpress.net##.ads_top',
  'vnexpress.net##.box-ads',
  'vnexpress.net##[id^="sis_"]',
  'dantri.com.vn##.dt-ads',
  'dantri.com.vn##[id^="admzone"]',
  'kenh14.vn##[id^="admzone"]',
  'thanhnien.vn##.ads-box',
  'tuoitre.vn##.ads-banner',
];

/**
 * Low-CPU YouTube ad-skipper & anti-adblock mitigation scriptlet injected via
 * main-world `webContents.executeJavaScript(..., true)` so Trusted Types / CSP never block it.
 * Uses a throttled MutationObserver and pauses completely when the tab is hidden.
 */
export const YOUTUBE_SHIELD_SCRIPT = `
(() => {
  if (window.__minYtShieldActive) return;
  window.__minYtShieldActive = true;

  if (!document.getElementById('min-yt-shield-css')) {
    const hideStyle = document.createElement('style');
    hideStyle.id = 'min-yt-shield-css';
    hideStyle.textContent = \`
      ytd-ad-slot-renderer,
      ytd-in-feed-ad-layout-renderer,
      ytd-promoted-sparkles-web-renderer,
      ytd-promoted-video-renderer,
      ytd-display-ad-renderer,
      ytd-companion-slot-renderer,
      ytd-banner-promo-renderer,
      #player-ads,
      #masthead-ad,
      .ytp-ad-overlay-container,
      .ytp-ad-text-overlay,
      ytd-enforcement-message-view-model,
      tp-yt-paper-dialog:has(ytd-enforcement-message-view-model) {
        display: none !important;
      }
    \`;
    (document.head || document.documentElement).appendChild(hideStyle);
  }

  let scheduled = false;
  let wasMutedByShield = false;

  const runSkipCheck = () => {
    scheduled = false;
    if (document.hidden) return;

    const player = document.querySelector('#movie_player');
    const video = document.querySelector('video.html5-main-video');
    if (player && player.classList.contains('ad-showing') && video) {
      if (!video.muted) {
        video.muted = true;
        wasMutedByShield = true;
      }
      if (Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = video.duration;
      }
      video.playbackRate = 16;
    } else if (wasMutedByShield && video) {
      video.muted = false;
      video.playbackRate = 1;
      wasMutedByShield = false;
    }

    const skipBtn = document.querySelector(
      '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button'
    );
    if (skipBtn instanceof HTMLElement) {
      skipBtn.click();
    }

    const enforcement = document.querySelector('ytd-enforcement-message-view-model');
    if (enforcement) {
      const dialog = enforcement.closest('tp-yt-paper-dialog');
      if (dialog instanceof HTMLElement) dialog.remove();
      const backdrop = document.querySelector('tp-yt-iron-overlay-backdrop');
      if (backdrop instanceof HTMLElement) backdrop.remove();
      if (video && video.paused) video.play().catch(() => {});
    }
  };

  const scheduleCheck = () => {
    if (scheduled || document.hidden) return;
    scheduled = true;
    setTimeout(runSkipCheck, 150);
  };

  const observer = new MutationObserver(scheduleCheck);
  const root = document.body || document.documentElement;
  if (root) {
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) scheduleCheck();
  });
  runSkipCheck();
})();
`;

/**
 * Clean non-intrusive CSS hiding common cookie consent banners when enabled.
 */
export const COOKIE_BANNER_CSS = `
#onetrust-banner-sdk,
#onetrust-consent-sdk,
.onetrust-pc-dark-filter,
#CybotCookiebotDialog,
#CybotCookiebotDialogBodyUnderlay,
.cc-window.cc-banner,
#cookie-law-info-bar,
.qc-cmp2-container,
[id*="sp_message_container_"],
.fc-consent-root {
  display: none !important;
}
`;
