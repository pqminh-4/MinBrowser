import { writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { app, clipboard, ClipboardItem, dialog, nativeImage, type WebContents } from 'electron';
import type { Locale, ScreenshotCapturePayload } from '@minbrowser/shared';

const MAX_FULLPAGE_HEIGHT = 12_000;

export class ScreenshotTool {
  private latestCapture: ScreenshotCapturePayload | null = null;

  public getLatest(): ScreenshotCapturePayload | null {
    return this.latestCapture;
  }

  public async capture(
    wc: WebContents,
    mode: 'visible' | 'fullpage',
    pageTitle: string,
    pageUrl: string,
  ): Promise<ScreenshotCapturePayload> {
    if (mode === 'fullpage') {
      const cdpCapture = await this.tryFullPageCdp(wc, pageTitle, pageUrl);
      if (cdpCapture) {
        this.latestCapture = cdpCapture;
        return cdpCapture;
      }
    }

    // Fast visible viewport capture (and graceful fallback if debugger is busy)
    const img = await wc.capturePage();
    const size = img.getSize();
    const payload: ScreenshotCapturePayload = {
      id: `shot-${Date.now()}`,
      dataUrl: img.toDataURL(),
      width: size.width,
      height: size.height,
      pageTitle: pageTitle || 'MinBrowser Screenshot',
      pageUrl,
      mode: 'visible',
      capturedAt: Date.now(),
    };
    this.latestCapture = payload;
    return payload;
  }

  private async tryFullPageCdp(
    wc: WebContents,
    pageTitle: string,
    pageUrl: string,
  ): Promise<ScreenshotCapturePayload | null> {
    if (wc.debugger.isAttached()) {
      return null;
    }

    try {
      wc.debugger.attach('1.3');
      const metrics = (await wc.debugger.sendCommand('Page.getLayoutMetrics')) as {
        cssContentSize?: { width: number; height: number };
        contentSize?: { width: number; height: number };
      };
      const contentSize = metrics.cssContentSize ?? metrics.contentSize;
      if (!contentSize || contentSize.width <= 0 || contentSize.height <= 0) {
        return null;
      }

      const width = Math.min(4096, Math.ceil(contentSize.width));
      const height = Math.min(MAX_FULLPAGE_HEIGHT, Math.ceil(contentSize.height));

      const shot = (await wc.debugger.sendCommand('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        fromSurface: true,
        clip: {
          x: 0,
          y: 0,
          width,
          height,
          scale: 1,
        },
      })) as { data?: string };

      if (!shot?.data) return null;

      return {
        id: `shot-${Date.now()}`,
        dataUrl: `data:image/png;base64,${shot.data}`,
        width,
        height,
        pageTitle: pageTitle || 'MinBrowser Full-Page Capture',
        pageUrl,
        mode: 'fullpage',
        capturedAt: Date.now(),
      };
    } catch {
      return null;
    } finally {
      try {
        if (wc.debugger.isAttached()) {
          wc.debugger.detach();
        }
      } catch {
        // Ignore
      }
    }
  }

  public async copyDataUrlToClipboard(dataUrl: string): Promise<boolean> {
    try {
      const img = nativeImage.createFromDataURL(dataUrl);
      if (img.isEmpty()) return false;
      const pngBytes = new Uint8Array(img.toPNG());
      const item = new ClipboardItem({ 'image/png': new Blob([pngBytes], { type: 'image/png' }) });
      await clipboard.write([item]);
      return true;
    } catch {
      return false;
    }
  }

  public async saveDataUrlToFile(
    dataUrl: string,
    suggestedTitle: string,
    format: 'png' | 'jpeg' | 'webp' = 'png',
    locale: Locale = 'vi',
  ): Promise<string | null> {
    const safeName = (suggestedTitle || 'minbrowser-screenshot')
      .replace(/[<>:"/\\|?*]+/g, '_')
      .slice(0, 56);
    const ext = format === 'jpeg' ? 'jpg' : format;
    const res = await dialog.showSaveDialog({
      title: locale === 'vi' ? 'Lưu ảnh chụp màn hình' : 'Save Screenshot',
      defaultPath: join(app.getPath('pictures'), `${safeName}-${Date.now()}.${ext}`),
      filters: [
        { name: 'PNG Image', extensions: ['png'] },
        { name: 'JPEG Image', extensions: ['jpg', 'jpeg'] },
        { name: 'WebP Image', extensions: ['webp'] },
      ],
    });
    if (res.canceled || !res.filePath) return null;

    try {
      const chosenExt = extname(res.filePath).toLowerCase();
      if (chosenExt === '.webp' && dataUrl.startsWith('data:image/webp;base64,')) {
        const b64 = dataUrl.slice('data:image/webp;base64,'.length);
        writeFileSync(res.filePath, Buffer.from(b64, 'base64'));
      } else if ((chosenExt === '.jpg' || chosenExt === '.jpeg') && dataUrl.startsWith('data:image/jpeg;base64,')) {
        const b64 = dataUrl.slice('data:image/jpeg;base64,'.length);
        writeFileSync(res.filePath, Buffer.from(b64, 'base64'));
      } else {
        const img = nativeImage.createFromDataURL(dataUrl);
        if (img.isEmpty()) return null;
        const buf = chosenExt === '.jpg' || chosenExt === '.jpeg' ? img.toJPEG(92) : img.toPNG();
        writeFileSync(res.filePath, buf);
      }
      return res.filePath;
    } catch (err) {
      console.warn('[Screenshot] Save failed:', err);
      return null;
    }
  }
}
