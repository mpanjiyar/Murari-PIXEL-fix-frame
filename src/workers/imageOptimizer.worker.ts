/// <reference lib="webworker" />

/**
 * Dedicated background Web Worker for Photo Resizer & Image Optimizer.
 * Runs decoding, progressive downscaling, OffscreenCanvas encoding,
 * thumbnail generation, and STORE ZIP archiving completely off the main thread
 * so mouse movement, scrolling, and UI interactions never freeze.
 */

export type WorkerRequest =
  | {
      type: 'probe';
      id: number;
    }
  | {
      type: 'process';
      id: number;
      file: File;
      targetWidth: number;
      targetHeight: number;
      fitMode: 'contain' | 'cover' | 'stretch';
      format: 'image/jpeg' | 'image/webp' | 'image/png' | 'image/avif';
      quality: number;
      matteColor?: string;
      maxArea: number;
    }
  | {
      type: 'thumbnail';
      id: number;
      file: File;
      maxSide: number;
    }
  | {
      type: 'zip';
      id: number;
      entries: Array<{ name: string; buffer: ArrayBuffer }>;
    };

export type WorkerResponse =
  | {
      type: 'probe_result';
      id: number;
      capabilities: { jpeg: boolean; png: boolean; webp: boolean; avif: boolean };
    }
  | {
      type: 'process_result';
      id: number;
      blob: Blob;
      width: number;
      height: number;
      mime: string;
      formatFallback: boolean;
      clamped: boolean;
      elapsedMs: number;
    }
  | {
      type: 'thumbnail_result';
      id: number;
      blob: Blob;
      origWidth: number;
      origHeight: number;
    }
  | {
      type: 'zip_result';
      id: number;
      blob: Blob;
    }
  | {
      type: 'error';
      id: number;
      message: string;
      unsupportedOffscreen?: boolean;
    };

const MAX_DIMENSION_PX = 8000;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeDosDateTime(view: DataView, offset: number, date: Date): void {
  const year = Math.max(1980, date.getFullYear()) - 1980;
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = (year << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  view.setUint16(offset, dosTime, true);
  view.setUint16(offset + 2, dosDate, true);
}

function deduplicateName(rawName: string, seen: Set<string>): string {
  const clean = rawName.replace(/[\\/]+/g, '_').trim() || 'image.jpg';
  if (!seen.has(clean.toLowerCase())) {
    seen.add(clean.toLowerCase());
    return clean;
  }
  const dotIdx = clean.lastIndexOf('.');
  const base = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
  const ext = dotIdx > 0 ? clean.slice(dotIdx) : '';
  for (let n = 2; n < 10_000; n++) {
    const candidate = `${base}-${n}${ext}`;
    if (!seen.has(candidate.toLowerCase())) {
      seen.add(candidate.toLowerCase());
      return candidate;
    }
  }
  return `${base}-${Date.now()}${ext}`;
}

function clampDims(
  width: number,
  height: number,
  maxArea: number
): { width: number; height: number; clamped: boolean } {
  let w = Math.max(1, Math.round(Number.isFinite(width) ? width : 16));
  let h = Math.max(1, Math.round(Number.isFinite(height) ? height : 16));
  let clamped = false;
  if (w > MAX_DIMENSION_PX) {
    const s = MAX_DIMENSION_PX / w;
    w = MAX_DIMENSION_PX;
    h = Math.max(1, Math.round(h * s));
    clamped = true;
  }
  if (h > MAX_DIMENSION_PX) {
    const s = MAX_DIMENSION_PX / h;
    h = MAX_DIMENSION_PX;
    w = Math.max(1, Math.round(w * s));
    clamped = true;
  }
  if (maxArea > 0 && w * h > maxArea) {
    const s = Math.sqrt(maxArea / (w * h));
    w = Math.max(1, Math.floor(w * s));
    h = Math.max(1, Math.floor(h * s));
    clamped = true;
  }
  return { width: w, height: h, clamped };
}

function computeDrawRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  fitMode: 'contain' | 'cover' | 'stretch'
) {
  if (fitMode === 'stretch') {
    return { dx: 0, dy: 0, dw: dstW, dh: dstH };
  }
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;
  if (fitMode === 'cover') {
    if (srcRatio > dstRatio) {
      const dh = dstH;
      const dw = dstH * srcRatio;
      return { dx: (dstW - dw) / 2, dy: 0, dw, dh };
    }
    const dw = dstW;
    const dh = dstW / srcRatio;
    return { dx: 0, dy: (dstH - dh) / 2, dw, dh };
  }
  if (srcRatio > dstRatio) {
    const dw = dstW;
    const dh = dstW / srcRatio;
    return { dx: 0, dy: (dstH - dh) / 2, dw, dh };
  }
  const dh = dstH;
  const dw = dstH * srcRatio;
  return { dx: (dstW - dw) / 2, dy: 0, dw, dh };
}

function hasOffscreen(): boolean {
  return typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function';
}

async function testEncoder(mime: 'image/webp' | 'image/avif'): Promise<boolean> {
  if (!hasOffscreen()) return false;
  try {
    const off = new OffscreenCanvas(2, 2);
    const ctx = off.getContext('2d');
    if (!ctx) return false;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 2, 2);
    const blob = await off.convertToBlob({ type: mime, quality: 0.8 });
    off.width = 0;
    off.height = 0;
    return Boolean(blob && blob.size > 0 && blob.type === mime);
  } catch {
    return false;
  }
}

function buildZip(entries: Array<{ name: string; buffer: ArrayBuffer }>): Blob {
  const encoder = new TextEncoder();
  const now = new Date();
  const seen = new Set<string>();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(deduplicateName(entry.name, seen));
    const payload = new Uint8Array(entry.buffer);
    const checksum = crc32(payload);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    writeDosDateTime(lv, 10, now);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, payload.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);
    localParts.push(lh, payload);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    writeDosDateTime(cv, 12, now);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, payload.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);
    offset += lh.length + payload.length;
  }

  let centralSize = 0;
  for (const c of centralParts) centralSize += c.length;
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const parts: BlobPart[] = [...localParts, ...centralParts, eocd].map(
    (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
  );
  return new Blob(parts, { type: 'application/zip' });
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'probe') {
      if (!hasOffscreen()) {
        self.postMessage({
          type: 'error',
          id: msg.id,
          message: 'OffscreenCanvas unavailable in worker.',
          unsupportedOffscreen: true,
        } satisfies WorkerResponse);
        return;
      }
      const [webp, avif] = await Promise.all([
        testEncoder('image/webp'),
        testEncoder('image/avif'),
      ]);
      self.postMessage({
        type: 'probe_result',
        id: msg.id,
        capabilities: { jpeg: true, png: true, webp, avif },
      } satisfies WorkerResponse);
      return;
    }

    if (msg.type === 'zip') {
      const blob = buildZip(msg.entries);
      self.postMessage({ type: 'zip_result', id: msg.id, blob } satisfies WorkerResponse);
      return;
    }

    if (!hasOffscreen()) {
      self.postMessage({
        type: 'error',
        id: msg.id,
        message: 'OffscreenCanvas unavailable in worker.',
        unsupportedOffscreen: true,
      } satisfies WorkerResponse);
      return;
    }

    if (msg.type === 'thumbnail') {
      const bitmap = await createImageBitmap(msg.file, {
        imageOrientation: 'from-image',
      });
      const origW = bitmap.width;
      const origH = bitmap.height;
      try {
        const scale = Math.min(1, msg.maxSide / Math.max(origW, origH));
        const tw = Math.max(1, Math.round(origW * scale));
        const th = Math.max(1, Math.round(origH * scale));
        const canvas = new OffscreenCanvas(tw, th);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Could not initialize thumbnail canvas.');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
        ctx.drawImage(bitmap, 0, 0, tw, th);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
        canvas.width = 0;
        canvas.height = 0;
        self.postMessage({
          type: 'thumbnail_result',
          id: msg.id,
          blob,
          origWidth: origW,
          origHeight: origH,
        } satisfies WorkerResponse);
      } finally {
        bitmap.close();
      }
      return;
    }

    if (msg.type === 'process') {
      const started = performance.now();
      const bitmap = await createImageBitmap(msg.file, {
        imageOrientation: 'from-image',
      });
      let stepCanvas: OffscreenCanvas | null = null;
      let outCanvas: OffscreenCanvas | null = null;
      try {
        const clampedDims = clampDims(msg.targetWidth, msg.targetHeight, msg.maxArea);
        let outW = clampedDims.width;
        let outH = clampedDims.height;

        if (msg.fitMode === 'contain') {
          const srcRatio = bitmap.width / bitmap.height;
          const boxRatio = outW / outH;
          if (srcRatio > boxRatio) {
            outH = Math.max(1, Math.round(outW / srcRatio));
          } else {
            outW = Math.max(1, Math.round(outH * srcRatio));
          }
        }

        const rect = computeDrawRect(bitmap.width, bitmap.height, outW, outH, msg.fitMode);

        // Progressive multi-step downscale off the main thread for sharp output
        const downRatio = Math.max(bitmap.width / rect.dw, bitmap.height / rect.dh);
        if (downRatio > 2.1) {
          let cw = Math.max(1, Math.round(bitmap.width / 2));
          let ch = Math.max(1, Math.round(bitmap.height / 2));
          stepCanvas = new OffscreenCanvas(cw, ch);
          const sCtx = stepCanvas.getContext('2d');
          if (sCtx) {
            sCtx.imageSmoothingEnabled = true;
            sCtx.imageSmoothingQuality = 'high';
            sCtx.drawImage(bitmap, 0, 0, cw, ch);
            let steps = 0;
            while (cw * 0.5 > rect.dw * 1.15 && ch * 0.5 > rect.dh * 1.15 && steps < 4) {
              const nw = Math.max(1, Math.round(cw * 0.5));
              const nh = Math.max(1, Math.round(ch * 0.5));
              const next = new OffscreenCanvas(nw, nh);
              const nCtx = next.getContext('2d');
              if (!nCtx) break;
              nCtx.imageSmoothingEnabled = true;
              nCtx.imageSmoothingQuality = 'high';
              nCtx.drawImage(stepCanvas, 0, 0, nw, nh);
              stepCanvas.width = 0;
              stepCanvas.height = 0;
              stepCanvas = next;
              cw = nw;
              ch = nh;
              steps += 1;
            }
          }
        }

        outCanvas = new OffscreenCanvas(outW, outH);
        const ctx = outCanvas.getContext('2d');
        if (!ctx) throw new Error('Could not initialize worker canvas.');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        if (msg.format === 'image/jpeg') {
          ctx.fillStyle = msg.matteColor || '#FFFFFF';
          ctx.fillRect(0, 0, outW, outH);
        } else {
          ctx.clearRect(0, 0, outW, outH);
        }

        if (stepCanvas) {
          ctx.drawImage(stepCanvas, rect.dx, rect.dy, rect.dw, rect.dh);
        } else {
          ctx.drawImage(bitmap, rect.dx, rect.dy, rect.dw, rect.dh);
        }

        const q = msg.format === 'image/png' ? undefined : Math.max(0.01, Math.min(1, msg.quality / 100));
        let blob = await outCanvas.convertToBlob({ type: msg.format, quality: q });
        let actualMime = blob.type || msg.format;
        if (!blob || blob.size === 0) {
          blob = await outCanvas.convertToBlob({ type: 'image/jpeg', quality: q ?? 0.85 });
          actualMime = blob.type || 'image/jpeg';
        }

        self.postMessage({
          type: 'process_result',
          id: msg.id,
          blob,
          width: outW,
          height: outH,
          mime: actualMime,
          formatFallback: actualMime !== msg.format,
          clamped: clampedDims.clamped,
          elapsedMs: Math.max(1, Math.round(performance.now() - started)),
        } satisfies WorkerResponse);
      } finally {
        bitmap.close();
        if (stepCanvas) {
          stepCanvas.width = 0;
          stepCanvas.height = 0;
        }
        if (outCanvas) {
          outCanvas.width = 0;
          outCanvas.height = 0;
        }
      }
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      id: msg.id,
      message: err instanceof Error ? err.message : 'Worker image processing failed.',
    } satisfies WorkerResponse);
  }
};
