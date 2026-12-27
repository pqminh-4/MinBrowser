import { createEffect, createMemo, createSignal, onCleanup, onMount, Show, type Component } from 'solid-js';
import {
  ArrowUpRight,
  Check,
  Copy,
  Crop,
  Download,
  EyeOff,
  Pencil,
  RotateCcw,
  Square,
  Undo2,
} from 'lucide-solid';
import {
  DEFAULT_SETTINGS,
  getDict,
  type BrowserSnapshot,
  type ScreenshotCapturePayload,
} from '@minbrowser/shared';

type Tool = 'arrow' | 'rect' | 'pen' | 'blur' | 'crop';

const SWATCHES = ['#E64A19', '#7DA6B8', '#F3F5F7', '#181A1F'];

export const ScreenshotApp: Component = () => {
  const api = window.minInternal;
  const [snapshot, setSnapshot] = createSignal<BrowserSnapshot | null>(null);
  const [capture, setCapture] = createSignal<ScreenshotCapturePayload | null>(null);
  const [tool, setTool] = createSignal<Tool>('arrow');
  const [color, setColor] = createSignal(SWATCHES[0]);
  const [statusMsg, setStatusMsg] = createSignal<string | null>(null);
  const [undoCount, setUndoCount] = createSignal(0);

  const settings = createMemo(() => snapshot()?.settings ?? DEFAULT_SETTINGS);
  const dict = createMemo(() => getDict(settings().locale));

  let canvasRef: HTMLCanvasElement | undefined;
  const historyStack: ImageData[] = [];
  let baseImage: HTMLImageElement | null = null;
  let drawing = false;
  let startX = 0;
  let startY = 0;
  let preStrokeSnapshot: ImageData | null = null;

  createEffect(() => {
    const s = settings();
    document.documentElement.dataset.theme = s.themePreset;
    document.documentElement.dataset.mode = s.colorMode === 'light' ? 'light' : 'dark';
  });

  const drawBaseImage = (img: HTMLImageElement) => {
    if (!canvasRef) return;
    canvasRef.width = img.naturalWidth;
    canvasRef.height = img.naturalHeight;
    const ctx = canvasRef.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.clearRect(0, 0, canvasRef.width, canvasRef.height);
    ctx.drawImage(img, 0, 0);
    historyStack.length = 0;
    setUndoCount(0);
  };

  onMount(() => {
    if (!api) return;
    void api.getSnapshot().then((s) => setSnapshot(s));
    void api.getLatestScreenshot().then((shot) => {
      if (!shot) return;
      setCapture(shot);
      const img = new Image();
      img.onload = () => {
        baseImage = img;
        drawBaseImage(img);
      };
      img.src = shot.dataUrl;
    });

    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    const off = api.onStateUpdated((s) => setSnapshot(s));
    onCleanup(() => {
      off();
      window.removeEventListener('keydown', onKey);
    });
  });

  const canvasCoords = (e: MouseEvent) => {
    const c = canvasRef!;
    const rect = c.getBoundingClientRect();
    const scaleX = c.width / rect.width;
    const scaleY = c.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const pushHistory = () => {
    if (!canvasRef) return;
    const ctx = canvasRef.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    historyStack.push(ctx.getImageData(0, 0, canvasRef.width, canvasRef.height));
    if (historyStack.length > 20) historyStack.shift();
    setUndoCount(historyStack.length);
  };

  const handleUndo = () => {
    if (!canvasRef || historyStack.length === 0) return;
    const prev = historyStack.pop()!;
    canvasRef.width = prev.width;
    canvasRef.height = prev.height;
    const ctx = canvasRef.getContext('2d', { willReadFrequently: true });
    ctx?.putImageData(prev, 0, 0);
    setUndoCount(historyStack.length);
  };

  const handleReset = () => {
    if (baseImage) drawBaseImage(baseImage);
  };

  const drawArrow = (ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) => {
    const headLen = 16;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.strokeStyle = color();
    ctx.fillStyle = color();
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  };

  const applyPixelBlur = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
    const rx = Math.max(0, Math.floor(Math.min(x, x + w)));
    const ry = Math.max(0, Math.floor(Math.min(y, y + h)));
    const rw = Math.min(ctx.canvas.width - rx, Math.floor(Math.abs(w)));
    const rh = Math.min(ctx.canvas.height - ry, Math.floor(Math.abs(h)));
    if (rw < 4 || rh < 4) return;

    const block = 12;
    const imgData = ctx.getImageData(rx, ry, rw, rh);
    const data = imgData.data;

    for (let by = 0; by < rh; by += block) {
      for (let bx = 0; bx < rw; bx += block) {
        let r = 0, g = 0, b = 0, count = 0;
        for (let py = by; py < Math.min(by + block, rh); py++) {
          for (let px = bx; px < Math.min(bx + block, rw); px++) {
            const idx = (py * rw + px) * 4;
            r += data[idx];
            g += data[idx + 1];
            b += data[idx + 2];
            count++;
          }
        }
        r = Math.round(r / count);
        g = Math.round(g / count);
        b = Math.round(b / count);
        for (let py = by; py < Math.min(by + block, rh); py++) {
          for (let px = bx; px < Math.min(bx + block, rw); px++) {
            const idx = (py * rw + px) * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
          }
        }
      }
    }
    ctx.putImageData(imgData, rx, ry);
  };

  const onMouseDown = (e: MouseEvent) => {
    if (!canvasRef) return;
    const ctx = canvasRef.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    pushHistory();
    preStrokeSnapshot = ctx.getImageData(0, 0, canvasRef.width, canvasRef.height);
    const pt = canvasCoords(e);
    startX = pt.x;
    startY = pt.y;
    drawing = true;

    if (tool() === 'pen') {
      ctx.strokeStyle = color();
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(startX, startY);
    }
  };

  const onMouseMove = (e: MouseEvent) => {
    if (!drawing || !canvasRef) return;
    const ctx = canvasRef.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const pt = canvasCoords(e);

    if (tool() === 'pen') {
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      return;
    }

    if (preStrokeSnapshot) {
      ctx.putImageData(preStrokeSnapshot, 0, 0);
    }

    const w = pt.x - startX;
    const h = pt.y - startY;

    if (tool() === 'arrow') {
      drawArrow(ctx, startX, startY, pt.x, pt.y);
    } else if (tool() === 'rect') {
      ctx.strokeStyle = color();
      ctx.lineWidth = 3.5;
      ctx.strokeRect(startX, startY, w, h);
    } else if (tool() === 'blur') {
      applyPixelBlur(ctx, startX, startY, w, h);
    } else if (tool() === 'crop') {
      ctx.save();
      ctx.strokeStyle = '#7DA6B8';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(startX, startY, w, h);
      ctx.restore();
    }
  };

  const onMouseUp = (e: MouseEvent) => {
    if (!drawing || !canvasRef) return;
    drawing = false;
    const ctx = canvasRef.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const pt = canvasCoords(e);

    if (tool() === 'crop' && preStrokeSnapshot) {
      ctx.putImageData(preStrokeSnapshot, 0, 0);
      const rx = Math.max(0, Math.floor(Math.min(startX, pt.x)));
      const ry = Math.max(0, Math.floor(Math.min(startY, pt.y)));
      const rw = Math.min(canvasRef.width - rx, Math.floor(Math.abs(pt.x - startX)));
      const rh = Math.min(canvasRef.height - ry, Math.floor(Math.abs(pt.y - startY)));
      if (rw >= 24 && rh >= 24) {
        const cropped = ctx.getImageData(rx, ry, rw, rh);
        canvasRef.width = rw;
        canvasRef.height = rh;
        ctx.putImageData(cropped, 0, 0);
      }
    }
    preStrokeSnapshot = null;
  };

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 2200);
  };

  const handleCopy = async () => {
    if (!api || !canvasRef) return;
    const ok = await api.copyScreenshotImage(canvasRef.toDataURL('image/png'));
    if (ok) flashStatus(dict().screenshot.copied);
  };

  const handleSave = async () => {
    if (!api || !canvasRef) return;
    const saved = await api.saveScreenshotImage(
      canvasRef.toDataURL('image/png'),
      capture()?.pageTitle ?? 'minbrowser-screenshot',
    );
    if (saved) flashStatus(dict().screenshot.saved);
  };

  return (
    <div class="shot-root">
      <header class="shot-toolbar">
        <div class="shot-group">
          <strong style={{ 'font-size': '13.5px', 'margin-right': '8px' }}>{dict().screenshot.title}</strong>

          <button class="shot-tool-btn" classList={{ active: tool() === 'arrow' }} onClick={() => setTool('arrow')}>
            <ArrowUpRight size={14} />
            <span>{dict().screenshot.toolArrow}</span>
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'rect' }} onClick={() => setTool('rect')}>
            <Square size={13} />
            <span>{dict().screenshot.toolRect}</span>
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'pen' }} onClick={() => setTool('pen')}>
            <Pencil size={13} />
            <span>{dict().screenshot.toolPen}</span>
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'blur' }} onClick={() => setTool('blur')}>
            <EyeOff size={13} />
            <span>{dict().screenshot.toolBlur}</span>
          </button>
          <button class="shot-tool-btn" classList={{ active: tool() === 'crop' }} onClick={() => setTool('crop')}>
            <Crop size={13} />
            <span>{dict().screenshot.toolSelect}</span>
          </button>

          <div style={{ display: 'flex', gap: '5px', 'margin-left': '8px' }}>
            {SWATCHES.map((sw) => (
              <button
                class="color-dot"
                classList={{ active: color() === sw }}
                style={{ background: sw }}
                onClick={() => setColor(sw)}
              />
            ))}
          </div>
        </div>

        <div class="shot-group">
          <Show when={statusMsg()}>
            <span style={{ color: 'var(--status-ok)', 'font-size': '12px', display: 'inline-flex', 'align-items': 'center', gap: '4px', 'margin-right': '6px' }}>
              <Check size={14} />
              {statusMsg()}
            </span>
          </Show>
          <button class="shot-tool-btn" onClick={handleUndo} disabled={undoCount() === 0}>
            <Undo2 size={14} />
            <span>{dict().screenshot.undo}</span>
          </button>
          <button class="shot-tool-btn" onClick={handleReset}>
            <RotateCcw size={13} />
            <span>{dict().screenshot.reset}</span>
          </button>
          <button class="shot-tool-btn active" onClick={handleCopy}>
            <Copy size={13} />
            <span>{dict().screenshot.copyClipboard}</span>
          </button>
          <button class="shot-tool-btn active" onClick={handleSave}>
            <Download size={13} />
            <span>{dict().screenshot.savePng}</span>
          </button>
        </div>
      </header>

      <main class="shot-stage">
        <Show
          when={capture()}
          fallback={<p style={{ color: 'var(--text-muted)', 'margin-top': '80px' }}>{dict().screenshot.empty}</p>}
        >
          <canvas
            ref={canvasRef}
            class="shot-canvas"
            onMouseDown={onMouseDown}
            onMouseMove={onMouseMove}
            onMouseUp={onMouseUp}
          />
        </Show>
      </main>
    </div>
  );
};
