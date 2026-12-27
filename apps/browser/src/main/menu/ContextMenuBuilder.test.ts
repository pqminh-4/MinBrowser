import { describe, expect, it, vi } from 'vitest';
import {
  buildTabContextMenu,
  buildTextFragmentUrl,
  buildWebPageContextMenu,
} from './ContextMenuBuilder';

describe('ContextMenuBuilder', () => {
  it('builds valid text fragment highlight URLs stripping old hash', () => {
    expect(buildTextFragmentUrl('https://example.com/post#top', '  Hello   World  ')).toBe(
      'https://example.com/post#:~:text=Hello%20World',
    );
  });

  it('builds smart context-aware Web Page menu for links, images, spellcheck, and MinBrowser tools submenu', () => {
    const onPeek = vi.fn();
    const onCopyText = vi.fn();
    const built = buildWebPageContextMenu(
      {
        x: 100,
        y: 100,
        linkURL: 'https://example.com/article?utm_source=fb&id=7',
        srcURL: 'https://example.com/photo.png',
        mediaType: 'image',
        selectionText: 'MinBrowser',
        isEditable: false,
        misspelledWord: 'browsr',
        dictionarySuggestions: ['browser'],
        pageURL: 'https://example.com/',
      },
      {
        locale: 'vi',
        canGoBack: true,
        canGoForward: false,
        isBookmarked: false,
        isReaderMode: false,
        isDarkMode: false,
        cleanUrl: () => 'https://example.com/article?id=7',
        onReplaceMisspelling: vi.fn(),
        onAddToDictionary: vi.fn(),
        onOpenNewTab: vi.fn(),
        onOpenPeek: onPeek,
        onOpenSplitView: vi.fn(),
        onOpenIncognito: vi.fn(),
        onCopyText,
        onCopyImage: vi.fn(),
        onSaveImage: vi.fn(),
        onVideoPip: vi.fn(),
        onCut: vi.fn(),
        onCopy: vi.fn(),
        onPaste: vi.fn(),
        onSelectAll: vi.fn(),
        onBack: vi.fn(),
        onForward: vi.fn(),
        onReload: vi.fn(),
        onToggleBookmark: vi.fn(),
        onBlockElement: vi.fn(),
        onToggleReader: vi.fn(),
        onToggleSmartDark: vi.fn(),
        onScreenshot: vi.fn(),
        onPrint: vi.fn(),
        onExportPdf: vi.fn(),
        onSaveHtml: vi.fn(),
        onViewSource: vi.fn(),
        onInspect: vi.fn(),
      },
    );

    const ids = built.items.map((i) => i.id);
    expect(ids).toContain('spell-0');
    expect(ids).toContain('link-peek');
    expect(ids).toContain('img-copy');
    expect(ids).toContain('sel-translate');
    expect(ids).toContain('page-block-el');
    expect(ids).toContain('page-tools');

    built.actions.get('link-peek')?.();
    expect(onPeek).toHaveBeenCalledWith('https://example.com/article?utm_source=fb&id=7');

    built.actions.get('link-copy')?.();
    expect(onCopyText).toHaveBeenCalledWith('https://example.com/article?id=7');
  });

  it('builds Tab context menu with group and workspace submenus', () => {
    const onMoveWorkspace = vi.fn();
    const built = buildTabContextMenu({
      locale: 'en',
      tab: {
        id: 't1',
        workspaceId: 'ws-work',
        groupId: null,
        url: 'https://github.com',
        title: 'GitHub',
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
        memoryKB: 0,
        zoomFactor: 1,
        isBookmarked: false,
        isReaderMode: false,
        isDarkMode: false,
        shieldBlockedCount: 0,
        isShieldEnabled: true,
      },
      isActive: false,
      workspaceTabsCount: 3,
      hasTabsBelow: true,
      hasClosedTabs: true,
      groups: [{ id: 'g1', workspaceId: 'ws-work', name: 'Dev', color: '#7DA6B8', collapsed: false }],
      workspaces: [
        { id: 'ws-work', name: 'Work', icon: 'briefcase', accentColor: '#7DA6B8', partition: 'persist:ws-work', sortOrder: 0 },
        { id: 'ws-personal', name: 'Personal', icon: 'user', accentColor: '#9AA899', partition: 'persist:ws-personal', sortOrder: 1 },
      ],
      cleanUrl: (u) => u,
      onDuplicate: vi.fn(),
      onTogglePin: vi.fn(),
      onHibernate: vi.fn(),
      onWake: vi.fn(),
      onToggleMute: vi.fn(),
      onOpenSplitWith: vi.fn(),
      onCopyUrl: vi.fn(),
      onSetGroup: vi.fn(),
      onCreateGroup: vi.fn(),
      onMoveWorkspace,
      onClose: vi.fn(),
      onCloseOthers: vi.fn(),
      onCloseBelow: vi.fn(),
      onReopenClosed: vi.fn(),
    });

    const wsSub = built.items.find((i) => i.id === 'tab-ws-sub')?.submenu;
    expect(wsSub?.length).toBe(1);
    built.actions.get('ws-move-ws-personal')?.();
    expect(onMoveWorkspace).toHaveBeenCalledWith('ws-personal');
  });
});
