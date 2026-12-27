export const IPC = {
  // Snapshot & lifecycle
  GET_SNAPSHOT: 'min:get-snapshot',
  STATE_UPDATED: 'min:state-updated',

  // Window controls
  WIN_MINIMIZE: 'min:win-minimize',
  WIN_MAXIMIZE_TOGGLE: 'min:win-maximize-toggle',
  WIN_CLOSE: 'min:win-close',
  WIN_DEVTOOLS_ACTIVE: 'min:win-devtools-active',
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
  TAB_PRINT: 'min:tab-print',
  TAB_EXPORT_PDF: 'min:tab-export-pdf',
  TAB_ZOOM_IN: 'min:tab-zoom-in',
  TAB_ZOOM_OUT: 'min:tab-zoom-out',
  TAB_ZOOM_RESET: 'min:tab-zoom-reset',

  // Tab Groups
  TAB_GROUP_CREATE: 'min:tab-group-create',
  TAB_GROUP_TOGGLE_COLLAPSE: 'min:tab-group-toggle-collapse',
  TAB_GROUP_DELETE: 'min:tab-group-delete',
  TAB_SET_GROUP: 'min:tab-set-group',

  // Split View & Web Panels & Peek Preview
  SPLIT_TOGGLE: 'min:split-toggle',
  SPLIT_SET_RATIO: 'min:split-set-ratio',
  SPLIT_SWAP: 'min:split-swap',
  WEBPANEL_TOGGLE: 'min:webpanel-toggle',
  PEEK_OPEN: 'min:peek-open',
  PEEK_CLOSE: 'min:peek-close',
  PEEK_PROMOTE_TO_TAB: 'min:peek-promote-to-tab',
  PEEK_BACK: 'min:peek-back',
  PEEK_RELOAD: 'min:peek-reload',

  // Phase 3 Productivity & Media
  READER_TOGGLE: 'min:reader-toggle',
  DARK_MODE_TOGGLE: 'min:dark-mode-toggle',
  PIP_TOGGLE: 'min:pip-toggle',
  MEDIA_PLAY_PAUSE: 'min:media-play-pause',
  SCREENSHOT_CAPTURE: 'min:screenshot-capture',
  SCREENSHOT_GET_LATEST: 'min:screenshot-get-latest',
  SCREENSHOT_COPY_IMAGE: 'min:screenshot-copy-image',
  SCREENSHOT_SAVE_IMAGE: 'min:screenshot-save-image',
  PICKER_START: 'min:picker-start',
  PICKER_SAVE_SELECTOR: 'min:picker-save-selector',
  PICKER_DELETE_SELECTOR: 'min:picker-delete-selector',
  PICKER_LIST_SELECTORS: 'min:picker-list-selectors',

  // Phase 4: Encrypted Password Vault & Autofill
  VAULT_LIST: 'min:vault-list',
  VAULT_CREATE: 'min:vault-create',
  VAULT_REVEAL_PASSWORD: 'min:vault-reveal-password',
  VAULT_DELETE: 'min:vault-delete',
  VAULT_GENERATE_PASSWORD: 'min:vault-generate-password',
  VAULT_IMPORT_CHROME_CSV: 'min:vault-import-chrome-csv',
  VAULT_MATCH_ORIGIN: 'min:vault-match-origin',
  VAULT_AUTOFILL_REQUEST: 'min:vault-autofill-request',
  VAULT_CAPTURE_SUBMIT: 'min:vault-capture-submit',
  VAULT_RESPOND_SAVE_PROMPT: 'min:vault-respond-save-prompt',

  // Phase 4: E2EE Sync (Local Cloud Folder / WebDAV)
  SYNC_GET_CONFIG: 'min:sync-get-config',
  SYNC_UPDATE_CONFIG: 'min:sync-update-config',
  SYNC_PICK_FOLDER: 'min:sync-pick-folder',
  SYNC_RUN_NOW: 'min:sync-run-now',

  // Workspaces
  WORKSPACE_SWITCH: 'min:workspace-switch',
  WORKSPACE_CREATE: 'min:workspace-create',
  WORKSPACE_RENAME: 'min:workspace-rename',
  WORKSPACE_DELETE: 'min:workspace-delete',

  // Tab Group Updates & Bulk Tab Ops
  TAB_GROUP_UPDATE: 'min:tab-group-update',
  TAB_MOVE_WORKSPACE: 'min:tab-move-workspace',
  TAB_CLOSE_OTHERS: 'min:tab-close-others',
  TAB_CLOSE_BELOW: 'min:tab-close-below',
  SPEED_DIAL_UPDATE: 'min:speed-dial-update',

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
  OVERLAY_OPEN: 'min:overlay-open',
  OVERLAY_CLOSE: 'min:overlay-close',

  // Shield & Privacy
  SHIELD_TOGGLE_SITE: 'min:shield-toggle-site',
  SHIELD_UPDATE_FILTERS: 'min:shield-update-filters',
  SHIELD_GET_COSMETICS: 'min:shield-get-cosmetics',
  SHIELD_GET_HIDDEN_SELECTORS: 'min:shield-get-hidden-selectors',

  // Downloads
  DOWNLOAD_LIST: 'min:download-list',
  DOWNLOAD_PAUSE: 'min:download-pause',
  DOWNLOAD_RESUME: 'min:download-resume',
  DOWNLOAD_CANCEL: 'min:download-cancel',
  DOWNLOAD_OPEN_FILE: 'min:download-open-file',
  DOWNLOAD_SHOW_IN_FOLDER: 'min:download-show-in-folder',
  DOWNLOAD_REMOVE: 'min:download-remove',
  DOWNLOAD_CLEAR_COMPLETED: 'min:download-clear-completed',

  // Bookmarks
  BOOKMARK_LIST: 'min:bookmark-list',
  BOOKMARK_TOGGLE: 'min:bookmark-toggle',
  BOOKMARK_CREATE: 'min:bookmark-create',
  BOOKMARK_DELETE: 'min:bookmark-delete',

  // Extensions
  EXTENSION_LIST: 'min:extension-list',
  EXTENSION_INSTALL_UNPACKED: 'min:extension-install-unpacked',
  EXTENSION_INSTALL_CRX: 'min:extension-install-crx',
  EXTENSION_TOGGLE: 'min:extension-toggle',
  EXTENSION_REMOVE: 'min:extension-remove',
  EXTENSION_OPEN_POPUP: 'min:extension-open-popup',

  // Site Permissions
  PERMISSION_RESPOND: 'min:permission-respond',
  PERMISSION_LIST: 'min:permission-list',
  PERMISSION_REVOKE: 'min:permission-revoke',

  // Chrome / Edge / Brave Importer
  IMPORTER_DETECT: 'min:importer-detect',
  IMPORTER_RUN: 'min:importer-run',

  // Settings & Data
  SETTINGS_UPDATE: 'min:settings-update',
  SPEED_DIAL_LIST: 'min:speed-dial-list',
  SPEED_DIAL_ADD: 'min:speed-dial-add',
  SPEED_DIAL_REMOVE: 'min:speed-dial-remove',
  HISTORY_QUERY: 'min:history-query',
  HISTORY_CLEAR: 'min:history-clear',

  // Content script signals
  CONTENT_SCROLL_SYNC: 'min:content-scroll-sync',
  CONTENT_FORM_DIRTY: 'min:content-form-dirty',

  // Shortcuts broadcast from main -> chrome
  SHORTCUT_FOCUS_OMNIBOX: 'min:shortcut-focus-omnibox',
  SHORTCUT_TOGGLE_COMMAND_PALETTE: 'min:shortcut-toggle-command-palette',
  SHORTCUT_FIND_IN_PAGE: 'min:shortcut-find-in-page',
} as const;
