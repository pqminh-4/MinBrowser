import {
  buildLinkToHighlightUrl,
  buildSearchUrl,
  getDict,
  GROUP_COLOR_SWATCHES,
  type ContextMenuItemDescriptor,
  type Locale,
  type SearchEngineId,
  type TabGroup,
  type TabState,
  type WebPanelItem,
  type Workspace,
} from '@minbrowser/shared';

export { GROUP_COLOR_SWATCHES };

export interface BuiltMenu {
  items: ContextMenuItemDescriptor[];
  actions: Map<string, () => void>;
}

export interface WebContextParams {
  x: number;
  y: number;
  linkURL: string;
  srcURL: string;
  mediaType: string;
  selectionText: string;
  isEditable: boolean;
  misspelledWord: string;
  dictionarySuggestions: string[];
  pageURL: string;
}

export interface WebContextCallbacks {
  locale: Locale;
  searchEngine?: SearchEngineId;
  canGoBack: boolean;
  canGoForward: boolean;
  isBookmarked: boolean;
  isReaderMode: boolean;
  isDarkMode: boolean;
  cleanUrl: (raw: string) => string;
  onReplaceMisspelling: (word: string) => void;
  onAddToDictionary: (word: string) => void;
  onOpenNewTab: (url: string, activate: boolean) => void;
  onOpenPeek: (url: string) => void;
  onOpenSplitView: (url: string) => void;
  onOpenIncognito: (url: string) => void;
  onCopyText: (text: string) => void;
  onCopyImage: () => void;
  onSaveImage: (url: string) => void;
  onVideoPip: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onSelectAll: () => void;
  onBack: () => void;
  onForward: () => void;
  onReload: () => void;
  onToggleBookmark: () => void;
  onAddToReadingList?: () => void;
  onSaveToCollections?: (selectionText?: string) => void;
  onAskAiSelection?: (selectionText: string) => void;
  onTranslateSelection?: (selectionText: string) => void;
  onToggleTranslatePage?: () => void;
  onToggleReadAloud?: () => void;
  onShowQrCode?: () => void;
  onBlockElement: () => void;
  onToggleReader: () => void;
  onToggleSmartDark: () => void;
  onScreenshot: (mode: 'visible' | 'fullpage') => void;
  onPrint: () => void;
  onExportPdf: () => void;
  onSaveHtml: () => void;
  onViewSource: () => void;
  onInspect: () => void;
}

export function buildTextFragmentUrl(pageUrl: string, selectionText: string): string {
  return (
    buildLinkToHighlightUrl(pageUrl, selectionText) ??
    `${pageUrl.split('#')[0]}#:~:text=${encodeURIComponent(selectionText.trim().replace(/\s+/g, ' ').slice(0, 140))}`
  );
}

export function buildWebPageContextMenu(params: WebContextParams, cb: WebContextCallbacks): BuiltMenu {
  const d = getDict(cb.locale);
  const cm = d.contextMenu;
  const items: ContextMenuItemDescriptor[] = [];
  const actions = new Map<string, () => void>();

  const addItem = (desc: ContextMenuItemDescriptor, fn?: () => void) => {
    items.push(desc);
    if (fn) actions.set(desc.id, fn);
  };
  const addSep = () => {
    if (items.length > 0 && items[items.length - 1].type !== 'separator') {
      items.push({ id: `sep-${items.length}`, type: 'separator' });
    }
  };

  // 1. Spellcheck suggestions on misspelled editable words
  if (params.misspelledWord) {
    for (const [idx, suggestion] of params.dictionarySuggestions.slice(0, 3).entries()) {
      addItem(
        { id: `spell-${idx}`, label: suggestion, icon: 'check' },
        () => cb.onReplaceMisspelling(suggestion),
      );
    }
    addItem(
      { id: 'spell-add', label: `${cm.addToDict}: "${params.misspelledWord}"`, icon: 'plus' },
      () => cb.onAddToDictionary(params.misspelledWord),
    );
    addSep();
  }

  // 2. Link actions
  if (params.linkURL) {
    const cleanLink = cb.cleanUrl(params.linkURL);
    addItem({ id: 'link-newtab', label: cm.openNewTab, icon: 'plus' }, () => cb.onOpenNewTab(params.linkURL, true));
    addItem({ id: 'link-bg', label: cm.openBgTab, icon: 'layers' }, () => cb.onOpenNewTab(params.linkURL, false));
    addItem({ id: 'link-peek', label: cm.openPeek, shortcut: 'Shift+Click', icon: 'eye' }, () => cb.onOpenPeek(params.linkURL));
    addItem({ id: 'link-split', label: cm.openSplitView, icon: 'columns' }, () => cb.onOpenSplitView(params.linkURL));
    addItem({ id: 'link-incog', label: cm.openIncognito, icon: 'eye-off' }, () => cb.onOpenIncognito(params.linkURL));
    addItem({ id: 'link-copy', label: cm.copyCleanUrl, icon: 'link' }, () => cb.onCopyText(cleanLink));
    addSep();
  }

  // 3. Image & Video actions
  if (params.mediaType === 'image' && params.srcURL) {
    addItem({ id: 'img-copy', label: cm.copyImage, icon: 'copy' }, cb.onCopyImage);
    addItem({ id: 'img-save', label: cm.saveImage, icon: 'download' }, () => cb.onSaveImage(params.srcURL));
    addItem({ id: 'img-open', label: cm.openImageNewTab, icon: 'image' }, () => cb.onOpenNewTab(params.srcURL, true));
    addItem({ id: 'img-url', label: cm.copyImageUrl, icon: 'link' }, () => cb.onCopyText(params.srcURL));
    addSep();
  } else if (params.mediaType === 'video') {
    addItem({ id: 'vid-pip', label: cm.videoPip, shortcut: 'Alt+P', icon: 'pip' }, cb.onVideoPip);
    if (params.srcURL) {
      addItem({ id: 'vid-url', label: cm.copyVideoUrl, icon: 'link' }, () => cb.onCopyText(params.srcURL));
    }
    addSep();
  }

  // 4. Text selection & editable inputs
  const sel = params.selectionText?.trim() ?? '';
  if (params.isEditable) {
    addItem({ id: 'edit-cut', label: cm.cut, shortcut: 'Ctrl+X', icon: 'scissors', disabled: !sel }, cb.onCut);
    addItem({ id: 'edit-copy', label: cm.copy, shortcut: 'Ctrl+C', icon: 'copy', disabled: !sel }, cb.onCopy);
    addItem({ id: 'edit-paste', label: cm.paste, shortcut: 'Ctrl+V', icon: 'clipboard' }, cb.onPaste);
    addItem({ id: 'edit-all', label: cm.selectAll, shortcut: 'Ctrl+A', icon: 'check' }, cb.onSelectAll);
    addSep();
  } else if (sel) {
    const shortSel = sel.length > 22 ? `${sel.slice(0, 22)}…` : sel;
    addItem({ id: 'sel-copy', label: cm.copy, shortcut: 'Ctrl+C', icon: 'copy' }, cb.onCopy);
    addItem(
      { id: 'sel-search', label: `${cm.searchFor} "${shortSel}"`, icon: 'search' },
      () => cb.onOpenNewTab(buildSearchUrl(sel, cb.searchEngine ?? 'google'), true),
    );
    addItem(
      { id: 'sel-translate', label: d.translate.contextMenuSelection, icon: 'languages' },
      () => {
        if (cb.onTranslateSelection) {
          cb.onTranslateSelection(sel);
        } else {
          cb.onOpenNewTab(
            `https://translate.google.com/?sl=auto&tl=${cb.locale === 'vi' ? 'vi' : 'en'}&text=${encodeURIComponent(sel.slice(0, 600))}`,
            true,
          );
        }
      },
    );
    if (cb.onAskAiSelection) {
      addItem(
        { id: 'sel-ask-ai', label: d.aiSidebar.contextMenuAsk, icon: 'sparkles' },
        () => cb.onAskAiSelection!(sel),
      );
    }
    if (cb.onSaveToCollections) {
      addItem(
        { id: 'sel-collection', label: d.contextExtra.addToCollections, icon: 'folder' },
        () => cb.onSaveToCollections!(sel),
      );
    }
    if (params.pageURL.startsWith('http')) {
      addItem(
        { id: 'sel-frag', label: cm.copyTextFragment, icon: 'link' },
        () => cb.onCopyText(buildTextFragmentUrl(params.pageURL, sel)),
      );
    }
    addSep();
  }

  // 5. Navigation & MinBrowser Core Actions
  if (!params.linkURL && !params.isEditable && !sel && params.mediaType === 'none') {
    addItem({ id: 'nav-back', label: d.toolbar.back, shortcut: 'Alt+←', icon: 'arrow-left', disabled: !cb.canGoBack }, cb.onBack);
    addItem({ id: 'nav-fwd', label: d.toolbar.forward, shortcut: 'Alt+→', icon: 'arrow-right', disabled: !cb.canGoForward }, cb.onForward);
    addItem({ id: 'nav-reload', label: d.toolbar.reload, shortcut: 'Ctrl+R', icon: 'refresh' }, cb.onReload);
    addSep();
  }

  const isPublicHttp = params.pageURL.startsWith('http://') || params.pageURL.startsWith('https://');
  if (isPublicHttp) {
    addItem(
      {
        id: 'page-bookmark',
        label: cb.isBookmarked ? d.toolbar.bookmarkRemove : d.toolbar.bookmarkAdd,
        icon: 'star',
        checked: cb.isBookmarked,
      },
      cb.onToggleBookmark,
    );
    addItem({ id: 'page-block-el', label: cm.blockElement, icon: 'crosshair' }, cb.onBlockElement);

    const toolsSub: ContextMenuItemDescriptor[] = [
      { id: 'tool-reader', label: d.toolbar.readerMode, shortcut: 'Alt+R', icon: 'book', checked: cb.isReaderMode },
      { id: 'tool-read-aloud', label: d.readAloud.tooltip, icon: 'volume-2' },
      { id: 'tool-translate', label: d.translate.tooltip, icon: 'languages' },
      { id: 'tool-dark', label: d.toolbar.smartDark, shortcut: 'Alt+D', icon: 'sun-moon', checked: cb.isDarkMode },
      { id: 'tool-sep1', type: 'separator' },
      { id: 'tool-readlist', label: d.contextExtra.addToReadingList, icon: 'book' },
      { id: 'tool-collection', label: d.contextExtra.addToCollections, icon: 'folder' },
      { id: 'tool-qr', label: d.contextExtra.showQrCode, icon: 'sparkles' },
      { id: 'tool-sep1b', type: 'separator' },
      { id: 'tool-shot-vis', label: d.screenshot.captureVisible, shortcut: 'Ctrl+Shift+X', icon: 'camera' },
      { id: 'tool-shot-full', label: d.screenshot.captureFullPage, icon: 'camera' },
      { id: 'tool-sep2', type: 'separator' },
      { id: 'tool-print', label: d.toolbar.print, shortcut: 'Ctrl+P', icon: 'printer' },
      { id: 'tool-pdf', label: d.commandPalette.actionExportPdf, icon: 'file-down' },
      { id: 'tool-html', label: cm.savePageHtml, icon: 'download' },
      { id: 'tool-source', label: cm.viewSource, shortcut: 'Ctrl+U', icon: 'code' },
    ];
    actions.set('tool-reader', cb.onToggleReader);
    if (cb.onToggleReadAloud) actions.set('tool-read-aloud', cb.onToggleReadAloud);
    if (cb.onToggleTranslatePage) actions.set('tool-translate', cb.onToggleTranslatePage);
    actions.set('tool-dark', cb.onToggleSmartDark);
    if (cb.onAddToReadingList) actions.set('tool-readlist', cb.onAddToReadingList);
    if (cb.onSaveToCollections) actions.set('tool-collection', () => cb.onSaveToCollections!());
    if (cb.onShowQrCode) actions.set('tool-qr', cb.onShowQrCode);
    actions.set('tool-shot-vis', () => cb.onScreenshot('visible'));
    actions.set('tool-shot-full', () => cb.onScreenshot('fullpage'));
    actions.set('tool-print', cb.onPrint);
    actions.set('tool-pdf', cb.onExportPdf);
    actions.set('tool-html', cb.onSaveHtml);
    actions.set('tool-source', cb.onViewSource);

    items.push({ id: 'page-tools', label: cm.minTools, icon: 'sparkles', submenu: toolsSub });
    addSep();
  }

  addItem({ id: 'dev-inspect', label: cm.inspectElement, shortcut: 'F12', icon: 'terminal' }, cb.onInspect);
  return { items, actions };
}

export interface TabContextCallbacks {
  locale: Locale;
  tab: TabState;
  isActive: boolean;
  workspaceTabsCount: number;
  hasTabsBelow: boolean;
  hasClosedTabs: boolean;
  groups: TabGroup[];
  workspaces: Workspace[];
  cleanUrl: (raw: string) => string;
  onDuplicate: () => void;
  onTogglePin: () => void;
  onHibernate: () => void;
  onWake: () => void;
  onToggleMute: () => void;
  onOpenSplitWith: () => void;
  onCopyUrl: (url: string) => void;
  onSetGroup: (groupId: string | null) => void;
  onCreateGroup: () => void;
  onMoveWorkspace: (workspaceId: string) => void;
  onClose: () => void;
  onCloseOthers: () => void;
  onCloseBelow: () => void;
  onReopenClosed: () => void;
}

export function buildTabContextMenu(cb: TabContextCallbacks): BuiltMenu {
  const d = getDict(cb.locale);
  const cm = d.contextMenu;
  const items: ContextMenuItemDescriptor[] = [];
  const actions = new Map<string, () => void>();
  const addItem = (desc: ContextMenuItemDescriptor, fn?: () => void) => {
    items.push(desc);
    if (fn) actions.set(desc.id, fn);
  };

  addItem({ id: 'tab-dup', label: cm.duplicateTab, icon: 'copy' }, cb.onDuplicate);
  addItem(
    { id: 'tab-pin', label: cb.tab.isPinned ? d.sidebar.unpinTab : d.sidebar.pinTab, icon: 'pin' },
    cb.onTogglePin,
  );
  if (cb.tab.isHibernated) {
    addItem({ id: 'tab-wake', label: d.sidebar.wakeTab, icon: 'moon' }, cb.onWake);
  } else if (!cb.isActive && !cb.tab.url.startsWith('min://')) {
    addItem({ id: 'tab-sleep', label: d.sidebar.sleepTab, icon: 'moon' }, cb.onHibernate);
  }
  addItem(
    {
      id: 'tab-mute',
      label: cb.tab.isMuted ? d.sidebar.unmuteTab : d.sidebar.muteTab,
      icon: cb.tab.isMuted ? 'volume-2' : 'volume-x',
    },
    cb.onToggleMute,
  );
  if (!cb.isActive) {
    addItem({ id: 'tab-split', label: cm.openSplitView, icon: 'columns' }, cb.onOpenSplitWith);
  }
  addItem({ id: 'tab-copy-url', label: cm.copyCleanUrl, icon: 'link' }, () => cb.onCopyUrl(cb.cleanUrl(cb.tab.url)));

  items.push({ id: 'sep-1', type: 'separator' });

  // Group submenu
  const groupSub: ContextMenuItemDescriptor[] = [
    { id: 'grp-new', label: cm.createNewGroup, icon: 'plus' },
  ];
  actions.set('grp-new', cb.onCreateGroup);
  if (cb.groups.length > 0) {
    groupSub.push({ id: 'grp-sep', type: 'separator' });
    for (const g of cb.groups) {
      const id = `grp-set-${g.id}`;
      groupSub.push({ id, label: g.name, dotColor: g.color, checked: cb.tab.groupId === g.id });
      actions.set(id, () => cb.onSetGroup(g.id));
    }
  }
  if (cb.tab.groupId) {
    groupSub.push({ id: 'grp-sep2', type: 'separator' });
    groupSub.push({ id: 'grp-remove', label: cm.removeFromGroup, icon: 'x' });
    actions.set('grp-remove', () => cb.onSetGroup(null));
  }
  items.push({ id: 'tab-group-sub', label: cm.moveToGroup, icon: 'folder', submenu: groupSub });

  // Move to Workspace submenu
  const otherWorkspaces = cb.workspaces.filter((w) => w.id !== cb.tab.workspaceId);
  if (otherWorkspaces.length > 0) {
    const wsSub: ContextMenuItemDescriptor[] = otherWorkspaces.map((w) => {
      const id = `ws-move-${w.id}`;
      actions.set(id, () => cb.onMoveWorkspace(w.id));
      return { id, label: w.name, dotColor: w.accentColor };
    });
    items.push({ id: 'tab-ws-sub', label: cm.moveToWorkspace, icon: 'layers', submenu: wsSub });
  }

  items.push({ id: 'sep-2', type: 'separator' });
  addItem({ id: 'tab-close', label: d.sidebar.closeTab, shortcut: 'Ctrl+W', icon: 'x' }, cb.onClose);
  addItem(
    { id: 'tab-close-others', label: cm.closeOtherTabs, icon: 'x', disabled: cb.workspaceTabsCount <= 1 },
    cb.onCloseOthers,
  );
  addItem(
    { id: 'tab-close-below', label: cm.closeTabsBelow, icon: 'x', disabled: !cb.hasTabsBelow },
    cb.onCloseBelow,
  );
  addItem(
    { id: 'tab-reopen', label: cm.reopenClosedTab, shortcut: 'Ctrl+Shift+T', icon: 'rotate-ccw', disabled: !cb.hasClosedTabs },
    cb.onReopenClosed,
  );

  return { items, actions };
}

export function buildWorkspaceContextMenu(opts: {
  locale: Locale;
  workspace: Workspace;
  canDelete: boolean;
  onNewTab: () => void;
  onRename: () => void;
  onSleepAll: () => void;
  onDelete: () => void;
}): BuiltMenu {
  const cm = getDict(opts.locale).contextMenu;
  const items: ContextMenuItemDescriptor[] = [
    { id: 'ws-newtab', label: cm.newTabInWorkspace, icon: 'plus' },
    { id: 'ws-rename', label: cm.renameWorkspace, icon: 'edit' },
    { id: 'ws-sleep', label: cm.sleepWorkspaceTabs, icon: 'moon' },
    { id: 'ws-sep', type: 'separator' },
    { id: 'ws-del', label: cm.deleteWorkspace, icon: 'trash', danger: true, disabled: !opts.canDelete },
  ];
  const actions = new Map<string, () => void>([
    ['ws-newtab', opts.onNewTab],
    ['ws-rename', opts.onRename],
    ['ws-sleep', opts.onSleepAll],
    ['ws-del', opts.onDelete],
  ]);
  return { items, actions };
}

export function buildTabGroupContextMenu(opts: {
  locale: Locale;
  group: TabGroup;
  onNewTab: () => void;
  onRename: () => void;
  onRecolor: (color: string) => void;
  onSleepGroup: () => void;
  onUngroup: () => void;
  onCloseGroup: () => void;
}): BuiltMenu {
  const cm = getDict(opts.locale).contextMenu;
  const actions = new Map<string, () => void>();
  const colorSub: ContextMenuItemDescriptor[] = GROUP_COLOR_SWATCHES.map((sw, idx) => {
    const id = `grp-color-${idx}`;
    actions.set(id, () => opts.onRecolor(sw.color));
    return { id, label: sw.name, dotColor: sw.color, checked: opts.group.color === sw.color };
  });

  const items: ContextMenuItemDescriptor[] = [
    { id: 'g-newtab', label: cm.newTabInGroup, icon: 'plus' },
    { id: 'g-rename', label: cm.renameGroup, icon: 'edit' },
    { id: 'g-color', label: cm.recolorGroup, icon: 'sparkles', submenu: colorSub },
    { id: 'g-sleep', label: cm.sleepWorkspaceTabs, icon: 'moon' },
    { id: 'g-sep', type: 'separator' },
    { id: 'g-ungroup', label: cm.ungroupTabs, icon: 'folder' },
    { id: 'g-close', label: cm.closeGroupTabs, icon: 'trash', danger: true },
  ];
  actions.set('g-newtab', opts.onNewTab);
  actions.set('g-rename', opts.onRename);
  actions.set('g-sleep', opts.onSleepGroup);
  actions.set('g-ungroup', opts.onUngroup);
  actions.set('g-close', opts.onCloseGroup);
  return { items, actions };
}

export function buildShortcutContextMenu(opts: {
  locale: Locale;
  url: string;
  allowEdit: boolean;
  onOpenNewTab: () => void;
  onOpenIncognito: () => void;
  onCopyUrl: () => void;
  onEdit?: () => void;
  onDelete: () => void;
}): BuiltMenu {
  const cm = getDict(opts.locale).contextMenu;
  const items: ContextMenuItemDescriptor[] = [
    { id: 'sc-open', label: cm.openNewTab, icon: 'plus' },
    { id: 'sc-incog', label: cm.openIncognito, icon: 'eye-off' },
    { id: 'sc-copy', label: cm.copyCleanUrl, icon: 'link' },
    { id: 'sc-sep', type: 'separator' },
  ];
  const actions = new Map<string, () => void>([
    ['sc-open', opts.onOpenNewTab],
    ['sc-incog', opts.onOpenIncognito],
    ['sc-copy', opts.onCopyUrl],
  ]);

  if (opts.allowEdit && opts.onEdit) {
    items.push({ id: 'sc-edit', label: cm.editShortcut, icon: 'edit' });
    actions.set('sc-edit', opts.onEdit);
  }
  items.push({ id: 'sc-del', label: cm.deleteShortcut, icon: 'trash', danger: true });
  actions.set('sc-del', opts.onDelete);

  return { items, actions };
}

export function buildWebPanelContextMenu(opts: {
  locale: Locale;
  panel: WebPanelItem;
  onToggle: () => void;
  onReload: () => void;
  onOpenAsTab: () => void;
  onDelete?: () => void;
}): BuiltMenu {
  const cm = getDict(opts.locale).contextMenu;
  const items: ContextMenuItemDescriptor[] = [
    { id: 'wp-toggle', label: `${cm.togglePanel}: ${opts.panel.title}`, icon: 'layers' },
    { id: 'wp-reload', label: cm.reloadPanel, icon: 'refresh' },
    { id: 'wp-tab', label: cm.openPanelAsTab, icon: 'external-link' },
  ];
  const actions = new Map<string, () => void>([
    ['wp-toggle', opts.onToggle],
    ['wp-reload', opts.onReload],
    ['wp-tab', opts.onOpenAsTab],
  ]);
  if (opts.onDelete) {
    items.push({ id: 'wp-sep', type: 'separator' });
    items.push({ id: 'wp-del', label: cm.deletePanel, icon: 'trash', danger: true });
    actions.set('wp-del', opts.onDelete);
  }
  return { items, actions };
}

export function buildOmniboxContextMenu(opts: {
  locale: Locale;
  hasUrl: boolean;
  clipboardText: string;
  onCopyClean: () => void;
  onCopyRaw?: () => void;
  onPasteAndGo: () => void;
  onFocusEdit?: () => void;
}): BuiltMenu {
  const cm = getDict(opts.locale).contextMenu;
  const clipPreview = opts.clipboardText.trim();
  const items: ContextMenuItemDescriptor[] = [
    { id: 'omni-copy', label: cm.copyCleanUrl, shortcut: 'Ctrl+C', icon: 'link', disabled: !opts.hasUrl },
  ];
  const actions = new Map<string, () => void>([['omni-copy', opts.onCopyClean]]);

  if (opts.onCopyRaw) {
    items.push({ id: 'omni-copy-raw', label: cm.copyRawUrl, icon: 'copy', disabled: !opts.hasUrl });
    actions.set('omni-copy-raw', opts.onCopyRaw);
  }
  items.push({
    id: 'omni-paste-go',
    label: cm.pasteAndGo,
    icon: 'clipboard',
    disabled: !clipPreview,
  });
  actions.set('omni-paste-go', opts.onPasteAndGo);

  if (opts.onFocusEdit) {
    items.push({ id: 'omni-sep', type: 'separator' });
    items.push({ id: 'omni-edit', label: cm.selectAll, shortcut: 'Ctrl+L', icon: 'edit' });
    actions.set('omni-edit', opts.onFocusEdit);
  }

  return { items, actions };
}
