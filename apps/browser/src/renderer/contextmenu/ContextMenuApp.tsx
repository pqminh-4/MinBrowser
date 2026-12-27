import { createEffect, createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Camera,
  Check,
  ChevronRight,
  Clipboard,
  Code2,
  Columns2,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileDown,
  Folder,
  Image,
  Languages,
  Layers,
  Link,
  Moon,
  Pencil,
  PictureInPicture2,
  Pin,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  Shield,
  Sparkles,
  Star,
  SunMoon,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-solid';
import type {
  ContextMenuIconName,
  ContextMenuItemDescriptor,
  ContextMenuRenderPayload,
} from '@minbrowser/shared';

function renderIcon(name?: ContextMenuIconName) {
  switch (name) {
    case 'arrow-left': return <ArrowLeft size={14} />;
    case 'arrow-right': return <ArrowRight size={14} />;
    case 'refresh': return <RefreshCw size={13} />;
    case 'plus': return <Plus size={14} />;
    case 'eye': return <Eye size={14} />;
    case 'eye-off': return <EyeOff size={14} />;
    case 'columns': return <Columns2 size={14} />;
    case 'copy': return <Copy size={13} />;
    case 'link': return <Link size={13} />;
    case 'image': return <Image size={14} />;
    case 'download': return <Download size={14} />;
    case 'pip': return <PictureInPicture2 size={14} />;
    case 'search': return <Search size={13} />;
    case 'languages': return <Languages size={14} />;
    case 'scissors': return <Scissors size={13} />;
    case 'clipboard': return <Clipboard size={13} />;
    case 'shield': return <Shield size={14} />;
    case 'crosshair': return <Crosshair size={14} />;
    case 'star': return <Star size={14} />;
    case 'book': return <BookOpen size={14} />;
    case 'sun-moon': return <SunMoon size={14} />;
    case 'camera': return <Camera size={14} />;
    case 'printer': return <Printer size={14} />;
    case 'file-down': return <FileDown size={14} />;
    case 'code': return <Code2 size={14} />;
    case 'terminal': return <Terminal size={14} />;
    case 'pin': return <Pin size={13} />;
    case 'moon': return <Moon size={13} />;
    case 'volume-x': return <VolumeX size={14} />;
    case 'volume-2': return <Volume2 size={14} />;
    case 'folder': return <Folder size={14} />;
    case 'layers': return <Layers size={14} />;
    case 'edit': return <Pencil size={13} />;
    case 'trash': return <Trash2 size={13} />;
    case 'x': return <X size={14} />;
    case 'rotate-ccw': return <RotateCcw size={13} />;
    case 'external-link': return <ExternalLink size={13} />;
    case 'check': return <Check size={14} />;
    case 'sparkles': return <Sparkles size={14} />;
    default: return null;
  }
}

function estimateSubHeight(items: ContextMenuItemDescriptor[]): number {
  let h = 14;
  for (const it of items) {
    if (it.type === 'separator') h += 9;
    else if (it.type === 'header') h += 24;
    else h += 31;
  }
  return h;
}

export const ContextMenuApp: Component = () => {
  const api = window.minContextMenu!;
  const [payload, setPayload] = createSignal<ContextMenuRenderPayload | null>(null);
  const [activeSubId, setActiveSubId] = createSignal<string | null>(null);
  const [subTop, setSubTop] = createSignal(10);
  const [focusedId, setFocusedId] = createSignal<string | null>(null);
  const [focusedSubId, setFocusedSubId] = createSignal<string | null>(null);

  const activeSubItems = () => {
    const p = payload();
    const id = activeSubId();
    if (!p || !id) return null;
    return p.items.find((i) => i.id === id)?.submenu ?? null;
  };

  createEffect(() => {
    const p = payload();
    if (!p) return;
    document.documentElement.dataset.theme = p.themePreset;
    document.documentElement.dataset.mode = p.colorMode;
  });

  onMount(() => {
    const off = api.onRender((next) => {
      setPayload(next);
      setActiveSubId(null);
      setFocusedId(null);
      setFocusedSubId(null);
    });

    const onKey = (e: KeyboardEvent) => {
      const p = payload();
      if (!p) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (activeSubId()) {
          setActiveSubId(null);
          setFocusedSubId(null);
        } else {
          api.dismiss();
        }
        return;
      }

      // Keyboard navigation inside active submenu when open
      const subItems = activeSubItems();
      if (subItems && focusedSubId() !== null) {
        const subClickable = subItems.filter((i) => i.type !== 'separator' && i.type !== 'header' && !i.disabled);
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setActiveSubId(null);
          setFocusedSubId(null);
          return;
        }
        if (!subClickable.length) return;
        const sIdx = subClickable.findIndex((i) => i.id === focusedSubId());
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setFocusedSubId(subClickable[(sIdx + 1) % subClickable.length].id);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setFocusedSubId(subClickable[(sIdx - 1 + subClickable.length) % subClickable.length].id);
        } else if (e.key === 'Enter' && sIdx >= 0) {
          e.preventDefault();
          api.select(subClickable[sIdx].id);
        }
        return;
      }

      const clickable = p.items.filter((i) => i.type !== 'separator' && i.type !== 'header' && !i.disabled);
      if (!clickable.length) return;
      const idx = clickable.findIndex((i) => i.id === focusedId());

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = clickable[(idx + 1) % clickable.length];
        setFocusedId(next.id);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = clickable[(idx - 1 + clickable.length) % clickable.length];
        setFocusedId(prev.id);
      } else if ((e.key === 'Enter' || e.key === 'ArrowRight') && idx >= 0) {
        const item = clickable[idx];
        if (item.submenu?.length) {
          e.preventDefault();
          setActiveSubId(item.id);
          const firstSub = item.submenu.find((s) => s.type !== 'separator' && s.type !== 'header' && !s.disabled);
          setFocusedSubId(firstSub?.id ?? null);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          api.select(item.id);
        }
      } else if (e.key === 'ArrowLeft') {
        setActiveSubId(null);
        setFocusedSubId(null);
      }
    };

    window.addEventListener('keydown', onKey);
    onCleanup(() => {
      off();
      window.removeEventListener('keydown', onKey);
    });
  });

  const renderMenuRow = (item: ContextMenuItemDescriptor, isSub: boolean) => {
    if (item.type === 'separator') return <div class="ctx-sep" />;
    if (item.type === 'header') return <div class="ctx-header">{item.label}</div>;

    return (
      <button
        class="ctx-item"
        classList={{
          danger: Boolean(item.danger),
          focused: isSub
            ? focusedSubId() === item.id
            : focusedId() === item.id || activeSubId() === item.id,
        }}
        disabled={Boolean(item.disabled)}
        onMouseEnter={(e) => {
          if (isSub) {
            setFocusedSubId(item.id);
            return;
          }
          setFocusedId(item.id);
          setFocusedSubId(null);
          if (item.submenu && item.submenu.length > 0) {
            setActiveSubId(item.id);
            const rect = e.currentTarget.getBoundingClientRect();
            const subH = estimateSubHeight(item.submenu);
            const maxTop = Math.max(8, window.innerHeight - subH - 10);
            setSubTop(Math.max(8, Math.min(maxTop, Math.round(rect.top) - 4)));
          } else {
            setActiveSubId(null);
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (item.disabled) return;
          if (item.submenu && item.submenu.length > 0) {
            setActiveSubId(item.id);
            return;
          }
          api.select(item.id);
        }}
      >
        <span class="ctx-icon">
          <Show when={item.dotColor} fallback={renderIcon(item.icon)}>
            <span class="ctx-dot" style={{ background: item.dotColor }} />
          </Show>
        </span>
        <span class="ctx-label">{item.label}</span>
        <Show when={item.checked}>
          <Check size={13} class="ctx-check" />
        </Show>
        <Show when={item.shortcut}>
          <span class="ctx-shortcut">{item.shortcut}</span>
        </Show>
        <Show when={item.submenu && item.submenu.length > 0}>
          <ChevronRight size={13} class="ctx-chevron" />
        </Show>
      </button>
    );
  };

  return (
    <div
      class="ctx-canvas"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) api.dismiss();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        api.dismiss();
      }}
    >
      <Show when={payload()}>
        {(p) => (
          <>
            <div
              class="ctx-panel"
              style={{ left: `${p().anchorX}px`, top: `${p().anchorY}px` }}
            >
              <For each={p().items}>{(item) => renderMenuRow(item, false)}</For>
            </div>

            <Show when={activeSubItems()}>
              {(subItems) => (
                <div
                  class="ctx-panel sub"
                  style={{
                    left: `${p().submenuSide === 'left' ? p().anchorX - 242 : p().anchorX + 290}px`,
                    top: `${subTop()}px`,
                  }}
                >
                  <For each={subItems()}>{(sub) => renderMenuRow(sub, true)}</For>
                </div>
              )}
            </Show>
          </>
        )}
      </Show>
    </div>
  );
};
