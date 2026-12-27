import { createSignal, For, onCleanup, onMount, Show, type Component } from 'solid-js';
import {
  ArrowUpRight,
  Camera,
  Check,
  Circle,
  Copy,
  Crop,
  Download,
  EyeOff,
  Highlighter,
  Minus,
  Pencil,
  Redo2,
  RotateCcw,
  Square,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-solid';
import type { ScreenshotCapturePayload } from '@minbrowser/shared';
import { useToast } from '../shared/InternalComponents';
import { useInternalPage } from '../shared/useInternalPage';

type ToolId = 'crop' | 'arrow' | 'rect' | 'ellipse' | 'line' | 'pen' | 'highlighter' | 'text' | 'blur';

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Annotation =
  | { kind: 'arrow'; x1: number; y1: number; x2: number; y2: number; color: string; size: number }
  | { kind: 'rect'; x1: number; y1: number; x2: number; y2: number; color: string; size: number }
  | { kind: 'ellipse'; x1: number; y1: number; x2: number; y2: number; color: string; size: number }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; size: number }
  | { kind: 'pen'; points: Array<{ x: number; y: number }>; color: string; size: number }
  | { kind: 'highlighter'; points: Array<{ x: number; y: number }>; color: string; size: number }
  | { kind: 'text'; x: number; y: number; text: string; color: string; size: number }
  | { kind: 'blur'; x: number; y: number; w: number; h: number; blockSize: number };

interface EditorSnapshot {
  annotations: Annotation[];
  crop: CropRect | null;
}

const SWATCHES = ['#e65445', '#d4a66a', '#7da6b8', '#7fb299', '#eef2f6', '#182028'];
const MAX_HISTORY = 40;

export const ScreenshotApp: Component = () => {
  const [capture, setCapture] = createSignal<ScreenshotCapturePayload | null>(null);
  const [tool, setTool] = createSignal<ToolId>('arrow');
  const [color, setColor] = createSignal(SWATCHES[0]);
  const [strokeScale, setStrokeScale] = createSignal(4);
  const [saveFormat, setSaveFormat] = createSignal<'png' | 'jpeg' | 'webp'>('png');
  const [zoom, setZoom] = createSignal<'fit' | number>('fit');
  const [capturing, setCapturing] = createSignal(false);

  const [annotations, setAnnotations] = createSignal<Annotation[]>([]);
  const [appliedCrop, setAppliedCrop] = createSignal<CropRect | null>(null);
  const [pendingCrop, setPendingCrop] = createSignal<CropRect | null>(null);
  const [textDraft, setTextDraft] = createSignal<{ x: number; y: number; cssX: number; cssY: number; value: string } | null>(null);

  const [undoCount, setUndoCount] = createSignal(0);
  const [redoCount, setRedoCount] = createSignal(0);

  const toast = useToast(2500);
  const { api, dict } = useInternalPage((d) => d.screenshot.title);

  let canvasRef: HTMLCanvasElement | undefined;
  let sourceImage: HTMLImageElement | null = null;
  let undoStack: EditorSnapshot[] = [];
  let redoStack: EditorSnapshot[] = [];

  let isDrawing = false;
  let activeDraft: Annotation | null = null;
  let cropDragStart: { x: number; y: number } | null = null;
  let blurDragStart: { x: number; y: number } | null = null;
  let mounted = true;

  const pushUndo = () => {
    undoStack.push({
      annotations: annotations().map((a) =>
        a.kind === 'pen' || a.kind === 'highlighter' ? { ...a, points: [...a.points] } : { ...a },
      ),
      crop: appliedCrop() ? { ...appliedCrop()! } : null,
    });
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
    setUndoCount(undoStack.length);
    setRedoCount(0);
  };

  const getScaleMultiplier = (): number => {
    if (!canvasRef) return 1;
    const base = Math.max(canvasRef.width, canvasRef.height);
    return Math.max(1, Math.min(3, base / 1400));
  };

  const renderCanvas = () => {
    const canvas = canvasRef;
    if (!canvas || !sourceImage) return;
    const crop = appliedCrop();
    const sx = crop ? crop.x : 0;
    const sy = crop ? crop.y : 0;
    const sw = crop ? crop.w : sourceImage.naturalWidth;
    const sh = crop ? crop.h : sourceImage.naturalHeight;

    if (canvas.width !== sw || canvas.height !== sh) {
      canvas.width = sw;
      canvas.height = sh;
    }

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.clearRect(0, 0, sw, sh);
    ctx.drawImage(sourceImage, sx, sy, sw, sh, 0, 0, sw, sh);

    const drawAnnotation = (ann: Annotation) => {
      ctx.save();
      if (ann.kind === 'blur') {
        const bx = Math.max(0, Math.floor(ann.x));
        const by = Math.max(0, Math.floor(ann.y));
        const bw = Math.min(sw - bx, Math.floor(ann.w));
        const bh = Math.min(sh - by, Math.floor(ann.h));
        if (bw > 4 && bh > 4) {
          // Fast GPU-assisted pixelation via offscreen downsample instead of slow JS per-pixel loop
          const block = Math.max(6, ann.blockSize);
          const smallW = Math.max(1, Math.ceil(bw / block));
          const smallH = Math.max(1, Math.ceil(bh / block));
          const tmp = document.createElement('canvas');
          tmp.width = smallW;
          tmp.height = smallH;
          const tctx = tmp.getContext('2d');
          if (tctx) {
            tctx.imageSmoothingEnabled = true;
            tctx.drawImage(canvas, bx, by, bw, bh, 0, 0, smallW, smallH);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(tmp, 0, 0, smallW, smallH, bx, by, bw, bh);
          }
        }
        ctx.restore();
        return;
      }

      ctx.strokeStyle = ann.color;
      ctx.fillStyle = ann.color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (ann.kind === 'rect') {
        ctx.lineWidth = ann.size;
        ctx.strokeRect(
          Math.min(ann.x1, ann.x2),
          Math.min(ann.y1, ann.y2),
          Math.abs(ann.x2 - ann.x1),
          Math.abs(ann.y2 - ann.y1),
        );
      } else if (ann.kind === 'ellipse') {
        ctx.lineWidth = ann.size;
        const cx = (ann.x1 + ann.x2) / 2;
        const cy = (ann.y1 + ann.y2) / 2;
        const rx = Math.abs(ann.x2 - ann.x1) / 2;
        const ry = Math.abs(ann.y2 - ann.y1) / 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ann.kind === 'line') {
        ctx.lineWidth = ann.size;
        ctx.beginPath();
        ctx.moveTo(ann.x1, ann.y1);
        ctx.lineTo(ann.x2, ann.y2);
        ctx.stroke();
      } else if (ann.kind === 'arrow') {
        ctx.lineWidth = ann.size;
        const angle = Math.atan2(ann.y2 - ann.y1, ann.x2 - ann.x1);
        const headLen = Math.max(14, ann.size * 4.5);
        ctx.beginPath();
        ctx.moveTo(ann.x1, ann.y1);
        ctx.lineTo(ann.x2, ann.y2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(ann.x2, ann.y2);
        ctx.lineTo(ann.x2 - headLen * Math.cos(angle - Math.PI / 6), ann.y2 - headLen * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(ann.x2, ann.y2);
        ctx.lineTo(ann.x2 - headLen * Math.cos(angle + Math.PI / 6), ann.y2 - headLen * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      } else if (ann.kind === 'pen' || ann.kind === 'highlighter') {
        if (ann.points.length < 2) {
          ctx.restore();
          return;
        }
        ctx.globalAlpha = ann.kind === 'highlighter' ? 0.36 : 1;
        ctx.lineWidth = ann.kind === 'highlighter' ? ann.size * 4 : ann.size;
        ctx.beginPath();
        ctx.moveTo(ann.points[0].x, ann.points[0].y);
        for (let i = 1; i < ann.points.length; i++) {
          ctx.lineTo(ann.points[i].x, ann.points[i].y);
        }
        ctx.stroke();
      } else if (ann.kind === 'text') {
        const fontSize = Math.max(16, Math.round(ann.size * 5.2));
        ctx.font = `600 ${fontSize}px "Segoe UI Variable Text", system-ui, sans-serif`;
        ctx.textBaseline = 'top';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 4;
        ctx.fillText(ann.text, ann.x, ann.y);
      }
      ctx.restore();
    };

    for (const ann of annotations()) drawAnnotation(ann);
    if (activeDraft) drawAnnotation(activeDraft);

    // Draw interactive pending crop box overlay
    const pc = pendingCrop();
    if (pc && pc.w > 4 && pc.h > 4) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fillRect(0, 0, sw, pc.y);
      ctx.fillRect(0, pc.y + pc.h, sw, sh - (pc.y + pc.h));
      ctx.fillRect(0, pc.y, pc.x, pc.h);
      ctx.fillRect(pc.x + pc.w, pc.y, sw - (pc.x + pc.w), pc.h);

      ctx.strokeStyle = '#7da6b8';
      ctx.lineWidth = Math.max(2, getScaleMultiplier() * 2);
      ctx.setLineDash([8, 5]);
      ctx.strokeRect(pc.x, pc.y, pc.w, pc.h);

      // Corner handles
      ctx.setLineDash([]);
      ctx.fillStyle = '#eef2f6';
      const hs = Math.max(8, Math.round(getScaleMultiplier() * 8));
      const corners = [
        [pc.x, pc.y],
        [pc.x + pc.w, pc.y],
        [pc.x, pc.y + pc.h],
        [pc.x + pc.w, pc.y + pc.h],
      ];
      for (const [cx, cy] of corners) {
        ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
      }
      ctx.restore();
    }
  };

  const loadCaptureData = (shot: ScreenshotCapturePayload) => {
    setCapture(shot);
    setAnnotations([]);
    setAppliedCrop(null);
    setPendingCrop(null);
    setTextDraft(null);
    undoStack = [];
    redoStack = [];
    setUndoCount(0);
    setRedoCount(0);

    const img = new Image();
    img.onload = () => {
      if (!mounted) return;
      sourceImage = img;
      renderCanvas();
    };
    img.onerror = () => {
      if (!mounted) return;
      toast.show(dict().common.actionFailed, 'error');
    };
    img.src = shot.dataUrl;
  };

  const handleUndo = () => {
    const prev = undoStack.pop();
    if (!prev) return;
    redoStack.push({
      annotations: annotations(),
      crop: appliedCrop(),
    });
    setAnnotations(prev.annotations);
    setAppliedCrop(prev.crop);
    setPendingCrop(null);
    setUndoCount(undoStack.length);
    setRedoCount(redoStack.length);
    renderCanvas();
  };

  const handleRedo = () => {
    const next = redoStack.pop();
    if (!next) return;
    undoStack.push({
      annotations: annotations(),
      crop: appliedCrop(),
    });
    setAnnotations(next.annotations);
    setAppliedCrop(next.crop);
    setPendingCrop(null);
    setUndoCount(undoStack.length);
    setRedoCount(redoStack.length);
    renderCanvas();
  };

  const handleReset = () => {
    if (!sourceImage) return;
    if (annotations().length === 0 && !appliedCrop()) return;
    // Reset is undoable!
    pushUndo();
    setAnnotations([]);
    setAppliedCrop(null);
    setPendingCrop(null);
    setTextDraft(null);
    renderCanvas();
  };

  const applyPendingCrop = () => {
    const pc = pendingCrop();
    if (!pc || pc.w < 24 || pc.h < 24) {
      setPendingCrop(null);
      renderCanvas();
      return;
    }
    pushUndo();
    const cur = appliedCrop();
    const nextCrop: CropRect = {
      x: (cur?.x ?? 0) + Math.round(pc.x),
      y: (cur?.y ?? 0) + Math.round(pc.y),
      w: Math.round(pc.w),
      h: Math.round(pc.h),
    };
    // Shift existing annotations into cropped coordinate space
    const dx = Math.round(pc.x);
    const dy = Math.round(pc.y);
    setAnnotations((prev) =>
      prev.map((a) => {
        if (a.kind === 'pen' || a.kind === 'highlighter') {
          return { ...a, points: a.points.map((pt) => ({ x: pt.x - dx, y: pt.y - dy })) };
        }
        if (a.kind === 'text') return { ...a, x: a.x - dx, y: a.y - dy };
        if (a.kind === 'blur') return { ...a, x: a.x - dx, y: a.y - dy };
        return { ...a, x1: a.x1 - dx, y1: a.y1 - dy, x2: a.x2 - dx, y2: a.y2 - dy };
      }),
    );
    setAppliedCrop(nextCrop);
    setPendingCrop(null);
    renderCanvas();
  };

  const canvasCoords = (e: MouseEvent): { x: number; y: number } => {
    const canvas = canvasRef!;
    const rect = canvas.getBoundingClientRect();
    const rw = Math.max(1, rect.width);
    const rh = Math.max(1, rect.height);
    return {
      x: Math.max(0, Math.min(canvas.width, ((e.clientX - rect.left) * canvas.width) / rw)),
      y: Math.max(0, Math.min(canvas.height, ((e.clientY - rect.top) * canvas.height) / rh)),
    };
  };

  const onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0 || !canvasRef || !sourceImage) return;
    const pt = canvasCoords(e);

    if (tool() === 'text') {
      const rect = canvasRef.getBoundingClientRect();
      setTextDraft({
        x: pt.x,
        y: pt.y,
        cssX: Math.max(4, e.clientX - rect.left),
        cssY: Math.max(4, e.clientY - rect.top),
        value: '',
      });
      return;
    }

    isDrawing = true;
    const scaledSize = strokeScale() * getScaleMultiplier();

    if (tool() === 'crop') {
      cropDragStart = pt;
      setPendingCrop({ x: pt.x, y: pt.y, w: 0, h: 0 });
      return;
    }

    if (tool() === 'pen' || tool() === 'highlighter') {
      activeDraft = { kind: tool() as 'pen' | 'highlighter', points: [pt], color: color(), size: scaledSize };
    } else if (tool() === 'blur') {
      blurDragStart = pt;
      activeDraft = { kind: 'blur', x: pt.x, y: pt.y, w: 0, h: 0, blockSize: Math.round(scaledSize * 3.5) };
    } else {
      activeDraft = {
        kind: tool() as 'arrow' | 'rect' | 'ellipse' | 'line',
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        color: color(),
        size: scaledSize,
      };
    }
  };

  const onWindowMouseMove = (e: MouseEvent) => {
    if (!isDrawing || !canvasRef || !sourceImage) return;
    const pt = canvasCoords(e);

    if (tool() === 'crop' && cropDragStart) {
      setPendingCrop({
        x: Math.min(cropDragStart.x, pt.x),
        y: Math.min(cropDragStart.y, pt.y),
        w: Math.abs(pt.x - cropDragStart.x),
        h: Math.abs(pt.y - cropDragStart.y),
      });
      renderCanvas();
      return;
    }

    if (!activeDraft) return;
    if (activeDraft.kind === 'pen' || activeDraft.kind === 'highlighter') {
      activeDraft.points.push(pt);
    } else if (activeDraft.kind === 'blur') {
      if (blurDragStart) {
        activeDraft = {
          kind: 'blur',
          x: Math.min(blurDragStart.x, pt.x),
          y: Math.min(blurDragStart.y, pt.y),
          w: Math.abs(pt.x - blurDragStart.x),
          h: Math.abs(pt.y - blurDragStart.y),
          blockSize: activeDraft.blockSize,
        };
      }
    } else if (activeDraft.kind !== 'text') {
      activeDraft.x2 = pt.x;
      activeDraft.y2 = pt.y;
    }
    renderCanvas();
  };

  const onWindowMouseUp = () => {
    if (!isDrawing) return;
    isDrawing = false;

    if (tool() === 'crop') {
      cropDragStart = null;
      const pc = pendingCrop();
      if (!pc || pc.w < 24 || pc.h < 24) {
        setPendingCrop(null);
      }
      renderCanvas();
      return;
    }

    if (activeDraft) {
      const draft = activeDraft;
      activeDraft = null;
      blurDragStart = null;
      const isMeaningful =
        draft.kind === 'pen' || draft.kind === 'highlighter'
          ? draft.points.length >= 2
          : draft.kind === 'blur'
            ? draft.w >= 8 && draft.h >= 8
            : draft.kind === 'text'
              ? Boolean(draft.text.trim())
              : Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) >= 4;

      if (isMeaningful) {
        pushUndo();
        setAnnotations((prev) => [...prev, draft]);
      }
      renderCanvas();
    }
  };

  const commitTextDraft = () => {
    const td = textDraft();
    setTextDraft(null);
    if (!td || !td.value.trim()) return;
    pushUndo();
    setAnnotations((prev) => [
      ...prev,
      {
        kind: 'text',
        x: td.x,
        y: td.y,
        text: td.value.trim(),
        color: color(),
        size: strokeScale() * getScaleMultiplier(),
      },
    ]);
    renderCanvas();
  };

  onMount(() => {
    void api.getLatestScreenshot().then((shot) => {
      if (shot && mounted) loadCaptureData(shot);
    });

    const onKey = (e: KeyboardEvent) => {
      if (textDraft()) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Enter' && pendingCrop()) {
        e.preventDefault();
        applyPendingCrop();
      } else if (e.key === 'Escape' && pendingCrop()) {
        e.preventDefault();
        setPendingCrop(null);
        renderCanvas();
      }
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);

    onCleanup(() => {
      mounted = false;
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    });
  });

  const exportDataUrl = (): string | null => {
    if (!canvasRef) return null;
    // Render cleanly without pending crop dashed overlay before export
    const savedCrop = pendingCrop();
    if (savedCrop) {
      setPendingCrop(null);
      renderCanvas();
    }
    const mime =
      saveFormat() === 'jpeg' ? 'image/jpeg' : saveFormat() === 'webp' ? 'image/webp' : 'image/png';
    const dataUrl = canvasRef.toDataURL(mime, 0.92);
    if (savedCrop) {
      setPendingCrop(savedCrop);
      renderCanvas();
    }
    return dataUrl;
  };

  const handleCopy = async () => {
    const dataUrl = exportDataUrl();
    if (!dataUrl) return;
    try {
      const ok = await api.copyScreenshotImage(dataUrl);
      toast.show(ok ? dict().screenshot.copied : dict().common.copyFailed, ok ? 'info' : 'error');
    } catch {
      toast.show(dict().common.copyFailed, 'error');
    }
  };

  const handleSave = async () => {
    const dataUrl = exportDataUrl();
    if (!dataUrl) return;
    try {
      const savedPath = await api.saveScreenshotImage(
        dataUrl,
        capture()?.pageTitle ?? 'minbrowser-screenshot',
        saveFormat(),
      );
      if (savedPath) toast.show(`${dict().screenshot.saved} (${savedPath})`);
    } catch {
      toast.show(dict().screenshot.saveFailed, 'error');
    }
  };

  const handleNewCapture = async (mode: 'visible' | 'fullpage') => {
    if (capturing()) return;
    setCapturing(true);
    try {
      const shot = await api.captureScreenshot(mode);
      if (shot) loadCaptureData(shot);
    } catch {
      toast.show(dict().common.actionFailed, 'error');
    } finally {
      setCapturing(false);
    }
  };

  const canvasStyle = () => {
    const z = zoom();
    if (z === 'fit') return { 'max-width': '100%', height: 'auto' };
    const w = canvasRef?.width ?? capture()?.width ?? 800;
    return { width: `${Math.round(w * z)}px`, height: 'auto', 'max-width': 'none' };
  };

  const hasImage = () => Boolean(capture());

  return (
    <div class="shot-root">
      <header class="shot-toolbar">
        <div class="shot-group">
          <strong style={{ 'font-size': '13.5px', 'margin-right': '4px' }}>{dict().screenshot.title}</strong>
          <button
            class="shot-tool-btn"
            disabled={capturing()}
            onClick={() => void handleNewCapture('visible')}
          >
            <Camera size={13} />
            <span>{dict().screenshot.captureVisible}</span>
          </button>
          <button
            class="shot-tool-btn"
            disabled={capturing()}
            onClick={() => void handleNewCapture('fullpage')}
          >
            <Camera size={13} />
            <span>{dict().screenshot.captureFullPage}</span>
          </button>
        </div>

        <div class="shot-group">
          <button class="shot-tool-btn" classList={{ active: tool() === 'crop' }} onClick={() => setTool('crop')} title={dict().screenshot.toolSelect}>
            <Crop size={13} />
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'arrow' }} onClick={() => setTool('arrow')} title={dict().screenshot.toolArrow}>
            <ArrowUpRight size={14} />
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'rect' }} onClick={() => setTool('rect')} title={dict().screenshot.toolRect}>
            <Square size={13} />
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'ellipse' }} onClick={() => setTool('ellipse')} title={dict().screenshot.toolEllipse}>
            <Circle size={13} />
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'line' }} onClick={() => setTool('line')} title={dict().screenshot.toolLine}>
            <Minus size={13} />
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'pen' }} onClick={() => setTool('pen')} title={dict().screenshot.toolPen}>
            <Pencil size={13} />
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'highlighter' }} onClick={() => setTool('highlighter')} title={dict().screenshot.toolHighlighter}>
            <Highlighter size={13} />
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'text' }} onClick={() => setTool('text')} title={dict().screenshot.toolText}>
            <Type size={13} />
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'blur' }} onClick={() => setTool('blur')} title={dict().screenshot.toolBlur}>
            <EyeOff size={13} />
          </button>

          <div style={{ display: 'flex', 'align-items': 'center', gap: '5px', 'margin-left': '4px' }}>
            <For each={SWATCHES}>
              {(sw) => (
                <button
                  class="color-dot"
                  classList={{ active: color() === sw }}
                  style={{ background: sw }}
                  onClick={() => setColor(sw)}
                />
              )}
            </For>
          </div>

          <label style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px', 'font-size': '11px', color: 'var(--text-muted)', 'margin-left': '4px' }}>
            <span>{dict().screenshot.strokeSize}</span>
            <input
              type="range"
              min={2}
              max={12}
              value={strokeScale()}
              style={{ width: '64px' }}
              onInput={(e) => setStrokeScale(Number(e.currentTarget.value))}
            />
          </label>
        </div>

        <div class="shot-group">
          <button class="shot-tool-btn" onClick={handleUndo} disabled={undoCount() === 0} title={`${dict().screenshot.undo} (Ctrl+Z)`}>
            <Undo2 size={13} />
          </button>
          <button class="shot-tool-btn" onClick={handleRedo} disabled={redoCount() === 0} title={`${dict().screenshot.redo} (Ctrl+Y)`}>
            <Redo2 size={13} />
          </button>
          <button class="shot-tool-btn" onClick={handleReset} disabled={!hasImage()} title={dict().screenshot.reset}>
            <RotateCcw size={13} />
          </button>

          <button
            class="shot-tool-btn"
            disabled={!hasImage()}
            onClick={() => setZoom((z) => (z === 'fit' ? 0.75 : Math.max(0.25, Math.round((z - 0.25) * 100) / 100)))}
            title={dict().screenshot.zoomOut}
          >
            <ZoomOut size={13} />
          </button>
          <button
            class="shot-tool-btn"
            disabled={!hasImage()}
            onClick={() => setZoom((z) => (z === 'fit' ? 1 : 'fit'))}
            title={dict().screenshot.zoomFit}
          >
            <span class="tabular">{zoom() === 'fit' ? dict().screenshot.zoomFit : `${Math.round((zoom() as number) * 100)}%`}</span>
          </button>
          <button
            class="shot-tool-btn"
            disabled={!hasImage()}
            onClick={() => setZoom((z) => (z === 'fit' ? 1.25 : Math.min(3, Math.round((z + 0.25) * 100) / 100)))}
            title={dict().screenshot.zoomIn}
          >
            <ZoomIn size={13} />
          </button>

          <select
            class="select-input"
            style={{ height: '30px', 'font-size': '11.5px' }}
            value={saveFormat()}
            onChange={(e) => setSaveFormat(e.currentTarget.value as 'png' | 'jpeg' | 'webp')}
          >
            <option value="png">PNG</option>
            <option value="jpeg">JPEG</option>
            <option value="webp">WebP</option>
          </select>

          <button class="shot-tool-btn" onClick={() => void handleCopy()} disabled={!hasImage()}>
            <Copy size={13} />
            <span>{dict().screenshot.copyClipboard}</span>
          </button>
          <button class="action-btn" style={{ height: '30px' }} onClick={() => void handleSave()} disabled={!hasImage()}>
            <Download size={13} />
            <span>{dict().screenshot.savePng}</span>
          </button>
        </div>
      </header>

      <Show when={capture() || pendingCrop() || toast.message()}>
        <div class="shot-meta-bar">
          <div class="selectable" style={{ overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
            <Show when={capture()}>
              {(c) => (
                <span class="tabular">
                  {appliedCrop() ? `${appliedCrop()!.w}×${appliedCrop()!.h}` : `${c().width}×${c().height}`} px · {c().pageTitle}
                  {c().pageUrl ? ` · ${c().pageUrl}` : ''}
                </span>
              )}
            </Show>
          </div>
          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-shrink': 0 }}>
            <Show when={pendingCrop()}>
              {(pc) => (
                <>
                  <span class="badge-pill tabular">
                    {Math.round(pc().w)}×{Math.round(pc().h)} px
                  </span>
                  <button class="action-btn" style={{ height: '26px', padding: '0 10px' }} onClick={applyPendingCrop}>
                    <Check size={12} />
                    <span>{dict().screenshot.applyCrop}</span>
                  </button>
                  <button
                    class="chip-btn"
                    style={{ height: '26px' }}
                    onClick={() => {
                      setPendingCrop(null);
                      renderCanvas();
                    }}
                  >
                    <X size={12} />
                    <span>{dict().screenshot.cancelCrop}</span>
                  </button>
                </>
              )}
            </Show>
            <Show when={toast.message()}>
              <span style={{ color: toast.kind() === 'error' ? 'var(--status-danger)' : 'var(--accent-text)', 'font-weight': 500 }}>
                {toast.message()}
              </span>
            </Show>
          </div>
        </div>
      </Show>

      <div class="shot-stage">
        <Show
          when={capture()}
          fallback={
            <div style={{ color: 'var(--text-muted)', padding: '64px 24px', 'text-align': 'center' }}>
              {dict().screenshot.empty}
            </div>
          }
        >
          <div class="shot-canvas-wrap">
            <canvas
              ref={canvasRef}
              class="shot-canvas"
              style={canvasStyle()}
              onMouseDown={onMouseDown}
            />
            <Show when={textDraft()}>
              {(td) => (
                <input
                  class="shot-text-input"
                  style={{ left: `${td().cssX}px`, top: `${td().cssY}px` }}
                  type="text"
                  placeholder={dict().screenshot.textPrompt}
                  value={td().value}
                  onInput={(e) => setTextDraft({ ...td(), value: e.currentTarget.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitTextDraft();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setTextDraft(null);
                    }
                  }}
                  onBlur={commitTextDraft}
                  autofocus
                />
              )}
            </Show>
          </div>
        </Show>
      </div>
    </div>
  );
};
