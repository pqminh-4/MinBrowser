/**
 * Lightweight, zero-API-key Google Translate GTX batch translator running in the Main Process
 * (avoids page CORS issues, only invoked explicitly when the user clicks Translate).
 */

const SEPARATOR = '\n<<<MIN_TR_SEP>>>\n';
const MAX_BATCH_CHARS = 2400;

async function translateSingleChunk(text: string, targetLang: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const params = new URLSearchParams({
      client: 'gtx',
      sl: 'auto',
      tl: targetLang || 'vi',
      dt: 't',
      q: text,
    });
    const res = await fetch(`https://translate.googleapis.com/translate_a/single?${params.toString()}`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as unknown[];
    const segments = Array.isArray(json[0]) ? (json[0] as unknown[][]) : [];
    return segments
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('');
  } finally {
    clearTimeout(timer);
  }
}

export async function translateTextBatch(texts: string[], targetLang: string): Promise<string[]> {
  if (texts.length === 0) return [];
  const results = new Array<string>(texts.length);

  // Group texts into size-bounded batches
  const batches: Array<Array<{ idx: number; text: string }>> = [];
  let current: Array<{ idx: number; text: string }> = [];
  let currentLen = 0;

  for (let i = 0; i < texts.length; i++) {
    const clean = texts[i];
    if (!clean || !clean.trim()) {
      results[i] = clean;
      continue;
    }
    if (current.length > 0 && (currentLen + clean.length + SEPARATOR.length > MAX_BATCH_CHARS || current.length >= 25)) {
      batches.push(current);
      current = [];
      currentLen = 0;
    }
    current.push({ idx: i, text: clean });
    currentLen += clean.length + SEPARATOR.length;
  }
  if (current.length > 0) batches.push(current);

  for (const batch of batches) {
    if (batch.length === 1) {
      try {
        results[batch[0].idx] = await translateSingleChunk(batch[0].text, targetLang);
      } catch {
        results[batch[0].idx] = batch[0].text;
      }
      continue;
    }

    const joined = batch.map((b) => b.text).join(SEPARATOR);
    try {
      const translated = await translateSingleChunk(joined, targetLang);
      const parts = translated.split(/\s*<<<\s*MIN_TR_SEP\s*>>>\s*/i);
      if (parts.length === batch.length) {
        for (let k = 0; k < batch.length; k++) {
          results[batch[k].idx] = parts[k].trim() || batch[k].text;
        }
        continue;
      }
    } catch {
      // Fallback per-item below
    }

    // Fallback: translate individually if delimiter was altered
    for (const item of batch) {
      try {
        results[item.idx] = await translateSingleChunk(item.text, targetLang);
      } catch {
        results[item.idx] = item.text;
      }
    }
  }

  return results;
}

export async function translateSingleText(text: string, targetLang: string): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return translateSingleChunk(trimmed.slice(0, 3000), targetLang);
}
