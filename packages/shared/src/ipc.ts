export const IPC = {
  // Snapshot & lifecycle
  GET_SNAPSHOT: 'min:get-snapshot',
  STATE_UPDATED: 'min:state-updated',
  ECO_UPDATED: 'min:eco-updated',
  TAB_HOVER_THUMBNAIL: 'min:tab-hover-thumbnail',
  SIDEBAR_HOVER_EXPAND: 'min:sidebar-hover-expand',

  // Window controls
  WIN_MINIMIZE: 'min:win-minimize',
  WIN_MAXIMIZE_TOGGLE: 'min:win-maximize-toggle',
  WIN_CLOSE: 'min:win-close',
  WIN_DEVTOOLS_ACTIVE: 'min:win-devtools-active',
  WIN_NEW_NORMAL: 'min:win-new-normal',
  WIN_NEW_INCOGNITO: 'min:win-new-incognito',

  // Tabs & Navigation
  TAB_CREATE: 'min:tab-create',
  TAB_ACTIVATE: 'min:tab-activate',
  TAB_CLOSE: 'min:tab-close',
  TAB_PIN_TOGGLE: 'min:tab-pin-toggle',
  TAB_MUTE_TOGGLE: 'min:tab-mute-toggle',
  TAB_HIBERNATE: 'min:tab-hibernate',
  TAB_HIBERNATE_ALL_INACTIVE: 'min:tab-hibernate-all-inactive',
  TAB_NAVIGATE: 'min:tab-navigate',
  TAB_BACK: 'min:tab-back',
  TAB_FORWARD: 'min:tab-forward',
  TAB_RELOAD: 'min:tab-reload',
  TAB_STOP: 'min:tab-stop',
  TAB_DUPLICATE: 'min:tab-duplicate',
  TAB_REOPEN_CLOSED: 'min:tab-reopen-closed',
  TAB_REORDER: 'min:tab-reorder',
  TAB_PRINT: 'min:tab-print',
  TAB_EXPORT_PDF: 'min:tab-export-pdf',
  TAB_ZOOM_IN: 'min:tab-zoom-in',
  TAB_ZOOM_OUT: 'min:tab-zoom-out',
  TAB_ZOOM_RESET: 'min:tab-zoom-reset',

  // Tab Groups
  TAB_GROUP_CREATE: 'min:tab-group-create',
  TAB_GROUP_UPDATE: 'min:tab-group-update',
  TAB_GROUP_TOGGLE_COLLAPSE: 'min:tab-group-toggle-collapse',
  TAB_GROUP_DELETE: 'min:tab-group-delete',
  TAB_SET_GROUP: 'min:tab-set-group',

  // Split View & Web Panels & Peek Preview
  SPLIT_TOGGLE: 'min:split-toggle',
  SPLIT_SET_RATIO: 'min:split-set-ratio',
  SPLIT_SWAP: 'min:split-swap',
  WEBPANEL_TOGGLE: 'min:webpanel-toggle',
  WEBPANEL_ADD: 'min:webpanel-add',
  SIDE_PANEL_CLOSE: 'min:side-panel-close',
  PEEK_OPEN: 'min:peek-open',
  PEEK_CLOSE: 'min:peek-close',
  PEEK_PROMOTE_TO_TAB: 'min:peek-promote-to-tab',
  PEEK_BACK: 'min:peek-back',
  PEEK_RELOAD: 'min:peek-reload',

  // Productivity & Media
  READER_TOGGLE: 'min:reader-toggle',
  READER_STATE_CHANGED: 'min:reader-state-changed',
  DARK_MODE_TOGGLE: 'min:dark-mode-toggle',
  PIP_TOGGLE: 'min:pip-toggle',
  MEDIA_PLAY_PAUSE: 'min:media-play-pause',
  MEDIA_DISMISS: 'min:media-dismiss',
  SCREENSHOT_CAPTURE: 'min:screenshot-capture',
  SCREENSHOT_GET_LATEST: 'min:screenshot-get-latest',
  SCREENSHOT_COPY_IMAGE: 'min:screenshot-copy-image',
  SCREENSHOT_SAVE_IMAGE: 'min:screenshot-save-image',
  PICKER_START: 'min:picker-start',
  PICKER_SAVE_SELECTOR: 'min:picker-save-selector',
  PICKER_DELETE_SELECTOR: 'min:picker-delete-selector',

  // Encrypted Password Vault & Autofill
  VAULT_STATUS: 'min:vault-status',
  VAULT_LIST: 'min:vault-list',
  VAULT_CREATE: 'min:vault-create',
  VAULT_UPDATE: 'min:vault-update',
  VAULT_REVEAL_PASSWORD: 'min:vault-reveal-password',
  VAULT_COPY_PASSWORD: 'min:vault-copy-password',
  VAULT_DELETE: 'min:vault-delete',
  VAULT_GENERATE_PASSWORD: 'min:vault-generate-password',
  VAULT_IMPORT_CHROME_CSV: 'min:vault-import-chrome-csv',
  VAULT_EXPORT: 'min:vault-export',
  VAULT_MATCH_ORIGIN: 'min:vault-match-origin',
  VAULT_AUTOFILL_REQUEST: 'min:vault-autofill-request',
  VAULT_CAPTURE_SUBMIT: 'min:vault-capture-submit',
  VAULT_RESPOND_SAVE_PROMPT: 'min:vault-respond-save-prompt',

  // E2EE Sync (Local Cloud Folder / WebDAV)
  SYNC_GET_CONFIG: 'min:sync-get-config',
  SYNC_UPDATE_CONFIG: 'min:sync-update-config',
  SYNC_PICK_FOLDER: 'min:sync-pick-folder',
  SYNC_TEST_WEBDAV: 'min:sync-test-webdav',
  SYNC_RUN_NOW: 'min:sync-run-now',

  // Workspaces
  WORKSPACE_SWITCH: 'min:workspace-switch',
  WORKSPACE_CREATE: 'min:workspace-create',
  WORKSPACE_RENAME: 'min:workspace-rename',

  // Custom Mica Context Menu
  CONTEXT_MENU_SHOW_CHROME: 'min:context-menu-show-chrome',
  CONTEXT_MENU_RENDER: 'min:context-menu-render',
  CONTEXT_MENU_SELECT: 'min:context-menu-select',
  CONTEXT_MENU_DISMISS: 'min:context-menu-dismiss',
  CONTEXT_MENU_INLINE_PROMPT: 'min:context-menu-inline-prompt',

  // Find in Page
  FIND_OPEN: 'min:find-open',
  FIND_QUERY: 'min:find-query',
  FIND_NEXT: 'min:find-next',
  FIND_PREV: 'min:find-prev',
  FIND_CLOSE: 'min:find-close',

  // Omnibox & Overlay
  OMNIBOX_SUGGEST: 'min:omnibox-suggest',
  OMNIBOX_SUGGEST_REMOTE: 'min:omnibox-suggest-remote',
  OVERLAY_OPEN: 'min:overlay-open',
  OVERLAY_CLOSE: 'min:overlay-close',
  OVERLAY_RENDER: 'min:overlay-render',
  OVERLAY_CLOSED_NOTIFY: 'min:overlay-closed-notify',
  TAB_HOVER_SHOW: 'min:tab-hover-show',
  TAB_HOVER_HIDE: 'min:tab-hover-hide',

  // Shield & Privacy
  SHIELD_TOGGLE_SITE: 'min:shield-toggle-site',
  SHIELD_UPDATE_FILTERS: 'min:shield-update-filters',
  SHIELD_GET_COSMETICS: 'min:shield-get-cosmetics',
  SHIELD_GET_HIDDEN_SELECTORS: 'min:shield-get-hidden-selectors',
  SHIELD_GET_PAGE_INIT: 'min:shield-get-page-init',
  SHIELD_CUSTOM_LISTS_GET: 'min:shield-custom-lists-get',
  SHIELD_CUSTOM_LISTS_ADD: 'min:shield-custom-lists-add',
  SHIELD_CUSTOM_LISTS_TOGGLE: 'min:shield-custom-lists-toggle',
  SHIELD_CUSTOM_LISTS_REMOVE: 'min:shield-custom-lists-remove',
  SHIELD_CUSTOM_RULES_GET: 'min:shield-custom-rules-get',
  SHIELD_CUSTOM_RULES_ADD: 'min:shield-custom-rules-add',
  SHIELD_CUSTOM_RULES_REMOVE: 'min:shield-custom-rules-remove',
  PRIVACY_CLEAR_DATA: 'min:privacy-clear-data',
  SITE_RULES_LIST: 'min:site-rules-list',
  SITE_RULES_REMOVE_SHIELD: 'min:site-rules-remove-shield',
  SITE_RULES_RESET_ZOOM: 'min:site-rules-reset-zoom',
  SITE_RULES_REMOVE_DARK: 'min:site-rules-remove-dark',
  SITE_INFO_GET: 'min:site-info-get',
  SITE_INFO_CLEAR_COOKIES: 'min:site-info-clear-cookies',
  SITE_INFO_SET_PERMISSION: 'min:site-info-set-permission',
  SITE_INFO_TOGGLE_FORGETFUL: 'min:site-info-toggle-forgetful',
  SITE_INFO_TOGGLE_SCRIPTS: 'min:site-info-toggle-scripts',

  // Translation & Read Aloud
  TRANSLATE_TOGGLE_PAGE: 'min:translate-toggle-page',
  TRANSLATE_BATCH: 'min:translate-batch',
  TRANSLATE_STATE_CHANGED: 'min:translate-state-changed',
  TRANSLATE_SELECTION: 'min:translate-selection',
  READ_ALOUD_TOGGLE: 'min:read-aloud-toggle',
  READ_ALOUD_STATE_CHANGED: 'min:read-aloud-state-changed',

  // Collections & Reading List (Edge / Chrome)
  COLLECTION_LIST: 'min:collection-list',
  COLLECTION_CREATE: 'min:collection-create',
  COLLECTION_DELETE: 'min:collection-delete',
  COLLECTION_ITEMS_LIST: 'min:collection-items-list',
  COLLECTION_ITEM_ADD: 'min:collection-item-add',
  COLLECTION_ITEM_DELETE: 'min:collection-item-delete',
  COLLECTION_OPEN_ALL: 'min:collection-open-all',
  COLLECTION_EXPORT: 'min:collection-export',
  READING_LIST_GET: 'min:reading-list-get',
  READING_LIST_ADD: 'min:reading-list-add',
  READING_LIST_TOGGLE_READ: 'min:reading-list-toggle-read',
  READING_LIST_REMOVE: 'min:reading-list-remove',

  // Site Search, Task Manager, Safety Check, PWA App Mode
  SITE_SEARCH_LIST: 'min:site-search-list',
  SITE_SEARCH_ADD: 'min:site-search-add',
  SITE_SEARCH_REMOVE: 'min:site-search-remove',
  TASK_MANAGER_LIST: 'min:task-manager-list',
  TASK_MANAGER_KILL: 'min:task-manager-kill',
  SAFETY_CHECK_RUN: 'min:safety-check-run',
  PWA_INSTALL_CURRENT: 'min:pwa-install-current',
  PWA_LIST: 'min:pwa-list',
  PWA_LAUNCH: 'min:pwa-launch',
  PWA_REMOVE: 'min:pwa-remove',
  CLIPBOARD_WRITE_TEXT: 'min:clipboard-write-text',

  // Multi-Profile & Guest Mode (Separate OS Processes)
  PROFILE_LIST: 'min:profile-list',
  PROFILE_CREATE: 'min:profile-create',
  PROFILE_UPDATE: 'min:profile-update',
  PROFILE_DELETE: 'min:profile-delete',
  PROFILE_LAUNCH: 'min:profile-launch',
  PROFILE_LAUNCH_GUEST: 'min:profile-launch-guest',

  // AI Assistant Sidebar (Web-Authenticated Gemini / ChatGPT / Claude)
  AI_SIDEBAR_TOGGLE: 'min:ai-sidebar-toggle',
  AI_SIDEBAR_SET_PROVIDER: 'min:ai-sidebar-set-provider',
  AI_SIDEBAR_ACTION: 'min:ai-sidebar-action',
  AI_SIDEBAR_RELOAD: 'min:ai-sidebar-reload',
  AI_SIDEBAR_PROMOTE: 'min:ai-sidebar-promote',

  // Downloads
  DOWNLOAD_LIST: 'min:download-list',
  DOWNLOAD_PAUSE: 'min:download-pause',
  DOWNLOAD_RESUME: 'min:download-resume',
  DOWNLOAD_CANCEL: 'min:download-cancel',
  DOWNLOAD_RETRY: 'min:download-retry',
  DOWNLOAD_OPEN_FILE: 'min:download-open-file',
  DOWNLOAD_SHOW_IN_FOLDER: 'min:download-show-in-folder',
  DOWNLOAD_OPEN_FOLDER: 'min:download-open-folder',
  DOWNLOAD_PICK_DIR: 'min:download-pick-dir',
  DOWNLOAD_REMOVE: 'min:download-remove',
  DOWNLOAD_CLEAR_COMPLETED: 'min:download-clear-completed',

  // Bookmarks
  BOOKMARK_LIST: 'min:bookmark-list',
  BOOKMARK_TOGGLE: 'min:bookmark-toggle',
  BOOKMARK_CREATE: 'min:bookmark-create',
  BOOKMARK_UPDATE: 'min:bookmark-update',
  BOOKMARK_RENAME_FOLDER: 'min:bookmark-rename-folder',
  BOOKMARK_DELETE: 'min:bookmark-delete',
  BOOKMARK_EXPORT: 'min:bookmark-export',
  BOOKMARK_IMPORT_FILE: 'min:bookmark-import-file',

  // Extensions
  EXTENSION_LIST: 'min:extension-list',
  EXTENSION_INSTALL_UNPACKED: 'min:extension-install-unpacked',
  EXTENSION_INSTALL_CRX: 'min:extension-install-crx',
  EXTENSION_TOGGLE: 'min:extension-toggle',
  EXTENSION_UPDATE_FLAGS: 'min:extension-update-flags',
  EXTENSION_RELOAD: 'min:extension-reload',
  EXTENSION_REMOVE: 'min:extension-remove',
  EXTENSION_OPEN_POPUP: 'min:extension-open-popup',
  EXTENSION_OPEN_OPTIONS: 'min:extension-open-options',
  EXTENSION_OPEN_FOLDER: 'min:extension-open-folder',

  // Notes (SQLite-backed multi-note store)
  NOTES_LIST: 'min:notes-list',
  NOTES_CREATE: 'min:notes-create',
  NOTES_UPDATE: 'min:notes-update',
  NOTES_DELETE: 'min:notes-delete',
  NOTES_EXPORT: 'min:notes-export',
  NOTES_MIGRATE_LEGACY: 'min:notes-migrate-legacy',

  // Site Permissions
  PERMISSION_RESPOND: 'min:permission-respond',
  PERMISSION_LIST: 'min:permission-list',
  PERMISSION_REVOKE: 'min:permission-revoke',

  // Chrome / Edge / Brave Importer
  IMPORTER_DETECT: 'min:importer-detect',
  IMPORTER_RUN: 'min:importer-run',

  // Settings & Data
  SETTINGS_UPDATE: 'min:settings-update',
  SETTINGS_RESET: 'min:settings-reset',
  SPEED_DIAL_LIST: 'min:speed-dial-list',
  SPEED_DIAL_ADD: 'min:speed-dial-add',
  SPEED_DIAL_UPDATE: 'min:speed-dial-update',
  SPEED_DIAL_REMOVE: 'min:speed-dial-remove',
  SPEED_DIAL_REORDER: 'min:speed-dial-reorder',
  HISTORY_QUERY: 'min:history-query',
  HISTORY_DELETE: 'min:history-delete',
  HISTORY_CLEAR_RANGE: 'min:history-clear-range',
  HISTORY_CLEAR: 'min:history-clear',

  // Content script signals
  CONTENT_SCROLL_SYNC: 'min:content-scroll-sync',
  CONTENT_FORM_DIRTY: 'min:content-form-dirty',

  // OTA Auto-Updater (Ed25519 + SHA-256 verified)
  UPDATE_GET_STATE: 'min:update-get-state',
  UPDATE_CHECK: 'min:update-check',
  UPDATE_DOWNLOAD: 'min:update-download',
  UPDATE_INSTALL_NOW: 'min:update-install-now',
  UPDATE_STATE_CHANGED: 'min:update-state-changed',

  // Shortcuts broadcast from main -> chrome
  SHORTCUT_FOCUS_OMNIBOX: 'min:shortcut-focus-omnibox',
  SHORTCUT_TOGGLE_COMMAND_PALETTE: 'min:shortcut-toggle-command-palette',
  SHORTCUT_FIND_IN_PAGE: 'min:shortcut-find-in-page',
  SHORTCUT_TAB_SEARCH: 'min:shortcut-tab-search',
  SHORTCUT_TASK_MANAGER: 'min:shortcut-task-manager',
} as const;
