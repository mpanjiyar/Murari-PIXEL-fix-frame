/**
 * Pure client-side image decoding, progressive resizing, compression,
 * format capability probing, and zero-dependency STORE ZIP bundling.
 *
 * Intentionally free of React, Firebase, or app-entry imports so the
 * Photo Resizer module stays isolated and lightweight.
 */

export type SupportedOutputMime =
  | 'image/jpeg'
  | 'image/webp'
  | 'image/png'
  | 'image/avif';

export type FitMode = 'contain' | 'cover' | 'stretch';

export interface FormatCapabilities {
  jpeg: boolean;
  png: boolean;
  webp: boolean;
  avif: boolean;
}

export interface ResizePreset {
  id: string;
  name: string;
  width: number;
  height: number;
  ratioLabel: string;
  description: string;
  quality?: number;
  fitMode?: FitMode;
}

export interface ProcessImageOptions {
  targetWidth: number;
  targetHeight: number;
  fitMode: FitMode;
  format: SupportedOutputMime;
  /** 1 to 100 (ignored for lossless PNG). */
  quality: number;
  /** Fill color used behind transparent pixels when encoding to JPEG. */
  matteColor?: string;
}

export interface ProcessedImageResult {
  blob: Blob;
  width: number;
  height: number;
  /** Actual MIME returned by the browser encoder (may differ if fallback occurred). */
  mime: string;
  /** True when the browser could not encode the requested format and fell back. */
  formatFallback: boolean;
  /** True when dimensions were clamped to respect safe browser canvas memory limits. */
  clamped: boolean;
  /** Elapsed processing time in milliseconds. */
  elapsedMs: number;
}

export interface DecodedImageSource {
  width: number;
  height: number;
  drawTo: (
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ) => void;
  dispose: () => void;
}

export interface SizeDelta {
  diffBytes: number;
  /** Positive percentage means smaller file; negative means larger file. */
  percentSaved: number;
  isSmaller: boolean;
  isLarger: boolean;
  label: string;
}

export const MAX_FILE_SIZE_BYTES = 40 * 1024 * 1024; // 40 MB
export const MAX_DIMENSION_PX = 8000;
export const MIN_DIMENSION_PX = 16;

export const RESIZE_PRESETS: ResizePreset[] = [
  {
    id: 'original',
    name: 'Original Dimensions',
    width: 0,
    height: 0,
    ratioLabel: 'Native',
    description: 'Keep pixel size and compress only',
  },
  {
    id: 'uhd_4k',
    name: '4K UHD',
    width: 3840,
    height: 2160,
    ratioLabel: '16:9',
    description: 'Crisp display & print delivery',
    fitMode: 'contain',
  },
  {
    id: 'fhd_1080',
    name: 'Full HD Web',
    width: 1920,
    height: 1080,
    ratioLabel: '16:9',
    description: 'Fast hero banners & galleries',
    fitMode: 'contain',
  },
  {
    id: 'ig_square',
    name: 'Instagram Post',
    width: 1080,
    height: 1080,
    ratioLabel: '1:1',
    description: 'Standard square feed format',
    fitMode: 'cover',
  },
  {
    id: 'ig_portrait',
    name: 'Instagram Portrait',
    width: 1080,
    height: 1350,
    ratioLabel: '4:5',
    description: 'Tall vertical feed frame',
    fitMode: 'cover',
  },
  {
    id: 'ig_story',
    name: 'Story / Reel Cover',
    width: 1080,
    height: 1920,
    ratioLabel: '9:16',
    description: 'Full-screen vertical display',
    fitMode: 'cover',
  },
  {
    id: 'yt_thumb',
    name: 'YouTube Thumbnail',
    width: 1280,
    height: 720,
    ratioLabel: '16:9',
    description: 'Optimized video cover size',
    fitMode: 'cover',
  },
  {
    id: 'fb_cover',
    name: 'Facebook Cover',
    width: 820,
    height: 312,
    ratioLabel: '2.6:1',
    description: 'Profile banner dimensions',
    fitMode: 'cover',
  },
  {
    id: 'x_header',
    name: 'X Header',
    width: 1500,
    height: 500,
    ratioLabel: '3:1',
    description: 'Wide top profile banner',
    fitMode: 'cover',
  },
  {
    id: 'avatar_tiny',
    name: 'Email Avatar',
    width: 128,
    height: 128,
    ratioLabel: '1:1',
    description: 'Compact profile icon',
    quality: 82,
    fitMode: 'cover',
  },
  {
    id: 'ultra_compact',
    name: 'Ultra-Compact',
    width: 160,
    height: 160,
    ratioLabel: 'Thumb',
    description: 'Aggressive small preview (~2–5 KB)',
    quality: 22,
    fitMode: 'contain',
  },
];

let cachedCapabilities: FormatCapabilities | null = null;

/**
 * Returns conservative maximum canvas pixel area to prevent silent blank outputs
 * on mobile Safari / iOS (which caps canvas backing stores around 16.7 MP).
 */
export function getSafeCanvasPixelLimit(): number {
  if (typeof navigator === 'undefined') return 16_777_216;
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /^((?!chrome|android).)*safari/i.test(ua);
  const isMobile = /Android|Mobi/i.test(ua);
  if (isIOS) return 12_582_912; // ~12 MP safe headroom below 16.7 MP cap
  if (isSafari || isMobile) return 16_777_216; // ~16.7 MP
  return 33_554_432; // ~33.5 MP on desktop Chromium/Firefox
}

export function clampDimensions(
  width: number,
  height: number,
  maxArea = getSafeCanvasPixelLimit()
): { width: number; height: number; clamped: boolean } {
  let w = Math.round(Number.isFinite(width) ? width : MIN_DIMENSION_PX);
  let h = Math.round(Number.isFinite(height) ? height : MIN_DIMENSION_PX);
  let clamped = false;

  if (w < 1) {
    w = 1;
    clamped = true;
  }
  if (h < 1) {
    h = 1;
    clamped = true;
  }
  if (w > MAX_DIMENSION_PX) {
    const scale = MAX_DIMENSION_PX / w;
    w = MAX_DIMENSION_PX;
    h = Math.max(1, Math.round(h * scale));
    clamped = true;
  }
  if (h > MAX_DIMENSION_PX) {
    const scale = MAX_DIMENSION_PX / h;
    h = MAX_DIMENSION_PX;
    w = Math.max(1, Math.round(w * scale));
    clamped = true;
  }

  const area = w * h;
  if (area > maxArea && maxArea > 0) {
    const scale = Math.sqrt(maxArea / area);
    w = Math.max(1, Math.floor(w * scale));
    h = Math.max(1, Math.floor(h * scale));
    clamped = true;
  }

  return { width: w, height: h, clamped };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  const decimals = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[unitIdx]}`;
}

export function computeSizeDelta(originalBytes: number, optimizedBytes: number): SizeDelta {
  if (!Number.isFinite(originalBytes) || originalBytes <= 0 || !Number.isFinite(optimizedBytes) || optimizedBytes <= 0) {
    return {
      diffBytes: 0,
      percentSaved: 0,
      isSmaller: false,
      isLarger: false,
      label: '—',
    };
  }
  const diffBytes = originalBytes - optimizedBytes;
  const pct = (diffBytes / originalBytes) * 100;
  const roundedPct = Math.abs(pct) < 0.5 && diffBytes !== 0 ? (diffBytes > 0 ? 1 : -1) : Math.round(pct);

  if (diffBytes > 0) {
    return {
      diffBytes,
      percentSaved: Math.abs(roundedPct),
      isSmaller: true,
      isLarger: false,
      label: `${Math.abs(roundedPct)}% smaller`,
    };
  }
  if (diffBytes < 0) {
    return {
      diffBytes,
      percentSaved: -Math.abs(roundedPct),
      isSmaller: false,
      isLarger: true,
      label: `${Math.abs(roundedPct)}% larger`,
    };
  }
  return {
    diffBytes: 0,
    percentSaved: 0,
    isSmaller: false,
    isLarger: false,
    label: 'Same size',
  };
}

export function mimeToExtension(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/avif':
      return 'avif';
    default:
      return 'jpg';
  }
}

export function mimeToLabel(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return 'JPEG';
    case 'image/png':
      return 'PNG';
    case 'image/webp':
      return 'WebP';
    case 'image/avif':
      return 'AVIF';
    default:
      return mime.replace('image/', '').toUpperCase();
  }
}

export function getOutputFilename(originalName: string, mime: string, suffix = '-optimized'): string {
  const safeName = (originalName || 'image').trim();
  const dotIdx = safeName.lastIndexOf('.');
  const baseRaw = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName;
  const base = baseRaw.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'image';
  const ext = mimeToExtension(mime);
  return `${base}${suffix}.${ext}`;
}

export function isHeicLikeFile(file: File): boolean {
  const lower = (file.name || '').toLowerCase();
  return (
    file.type === 'image/heic' ||
    file.type === 'image/heif' ||
    lower.endsWith('.heic') ||
    lower.endsWith('.heif')
  );
}

export function isAcceptedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  const lower = (file.name || '').toLowerCase();
  return /\.(jpe?g|png|webp|avif|gif|bmp|svg|heic|heif)$/i.test(lower);
}

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

function createWorkCanvas(width: number, height: number): {
  canvas: AnyCanvas;
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  isOffscreen: boolean;
} {
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const off = new OffscreenCanvas(width, height);
      const offCtx = off.getContext('2d');
      if (offCtx) {
        return { canvas: off, ctx: offCtx, isOffscreen: true };
      }
    } catch {
      // Fallback to HTMLCanvasElement below
    }
  }
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  const ctx = el.getContext('2d');
  if (!ctx) {
    throw new Error('This browser could not initialize a 2D image canvas.');
  }
  return { canvas: el, ctx, isOffscreen: false };
}

function disposeWorkCanvas(canvas: AnyCanvas): void {
  if (typeof HTMLCanvasElement !== 'undefined' && canvas instanceof HTMLCanvasElement) {
    canvas.width = 0;
    canvas.height = 0;
  } else if ('width' in canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function canvasToBlobSafe(
  canvas: AnyCanvas,
  mime: string,
  quality?: number
): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas) {
    return canvas.convertToBlob({
      type: mime,
      quality,
    });
  }
  const htmlCanvas = canvas as HTMLCanvasElement;
  return new Promise<Blob>((resolve, reject) => {
    try {
      htmlCanvas.toBlob(
        (blob) => {
          if (blob && blob.size > 0) {
            resolve(blob);
          } else {
            reject(new Error('Image encoding returned an empty file.'));
          }
        },
        mime,
        quality
      );
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Image encoding failed.'));
    }
  });
}

async function testEncoderSupport(mime: SupportedOutputMime): Promise<boolean> {
  try {
    const { canvas, ctx } = createWorkCanvas(2, 2);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 2, 2);
    const blob = await canvasToBlobSafe(canvas, mime, 0.8);
    disposeWorkCanvas(canvas);
    return Boolean(blob && blob.size > 0 && blob.type === mime);
  } catch {
    return false;
  }
}

/**
 * Probes actual browser canvas encoder support for JPEG, PNG, WebP, and AVIF.
 */
export async function probeFormatSupport(): Promise<FormatCapabilities> {
  if (cachedCapabilities) return cachedCapabilities;
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') {
    return { jpeg: true, png: true, webp: false, avif: false };
  }
  const [webp, avif] = await Promise.all([
    testEncoderSupport('image/webp'),
    testEncoderSupport('image/avif'),
  ]);
  cachedCapabilities = {
    jpeg: true,
    png: true,
    webp,
    avif,
  };
  return cachedCapabilities;
}

/**
 * Safely decodes an image File with EXIF orientation respected when supported.
 * Always cleans up temporary Object URLs and ImageBitmaps via `dispose()`.
 */
export async function decodeImageFile(file: File): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          width: bitmap.width,
          height: bitmap.height,
          drawTo: (ctx, dx, dy, dw, dh) => {
            ctx.drawImage(bitmap, dx, dy, dw, dh);
          },
          dispose: () => {
            try {
              bitmap.close();
            } catch {
              // ignore
            }
          },
        };
      }
      bitmap.close();
    } catch {
      // Fall through to HTMLImageElement decoding
    }
  }

  // Fallback: Object URL + HTMLImageElement (much lower memory than FileReader DataURL)
  const tempUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = 'async';
      el.onload = () => {
        if (el.naturalWidth > 0 && el.naturalHeight > 0) {
          resolve(el);
        } else {
          reject(new Error('Image has invalid dimensions.'));
        }
      };
      el.onerror = () => {
        reject(
          new Error(
            isHeicLikeFile(file)
              ? 'This browser cannot decode HEIC/HEIF photos directly. Try converting to JPEG or PNG first.'
              : 'Could not decode this image file. It may be corrupted or in an unsupported format.'
          )
        );
      };
      el.src = tempUrl;
    });

    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      drawTo: (ctx, dx, dy, dw, dh) => {
        ctx.drawImage(img, dx, dy, dw, dh);
      },
      dispose: () => {
        img.src = '';
        URL.revokeObjectURL(tempUrl);
      },
    };
  } catch (err) {
    URL.revokeObjectURL(tempUrl);
    throw err;
  }
}

/**
 * Computes source/destination draw rectangle for `contain`, `cover`, or `stretch`.
 */
function computeDrawRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  fitMode: FitMode
): { dx: number; dy: number; dw: number; dh: number } {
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
  // contain
  if (srcRatio > dstRatio) {
    const dw = dstW;
    const dh = dstW / srcRatio;
    return { dx: 0, dy: (dstH - dh) / 2, dw, dh };
  }
  const dh = dstH;
  const dw = dstH * srcRatio;
  return { dx: (dstW - dw) / 2, dy: 0, dw, dh };
}

/**
 * Progressive step-down resize produces noticeably sharper photography results
 * when shrinking images by more than 2x compared to a single-pass drawImage.
 */
function renderStepDownIfNeeded(
  src: DecodedImageSource,
  targetDrawW: number,
  targetDrawH: number
): AnyCanvas | null {
  const ratio = Math.max(src.width / targetDrawW, src.height / targetDrawH);
  if (ratio <= 2.1) return null;

  let curW = Math.max(1, Math.round(src.width / 2));
  let curH = Math.max(1, Math.round(src.height / 2));
  let { canvas: curCanvas, ctx: curCtx } = createWorkCanvas(curW, curH);
  curCtx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in curCtx) {
    curCtx.imageSmoothingQuality = 'high';
  }
  src.drawTo(curCtx, 0, 0, curW, curH);

  let steps = 0;
  while (curW * 0.5 > targetDrawW * 1.15 && curH * 0.5 > targetDrawH * 1.15 && steps < 4) {
    const nextW = Math.max(1, Math.round(curW * 0.5));
    const nextH = Math.max(1, Math.round(curH * 0.5));
    const next = createWorkCanvas(nextW, nextH);
    next.ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in next.ctx) {
      next.ctx.imageSmoothingQuality = 'high';
    }
    next.ctx.drawImage(curCanvas as CanvasImageSource, 0, 0, nextW, nextH);
    disposeWorkCanvas(curCanvas);
    curCanvas = next.canvas;
    curCtx = next.ctx;
    curW = nextW;
    curH = nextH;
    steps += 1;
  }

  return curCanvas;
}

/**
 * Processes an image File into a resized & compressed Blob completely client-side.
 */
export async function processImageFile(
  file: File,
  options: ProcessImageOptions
): Promise<ProcessedImageResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const decoded = await decodeImageFile(file);
  let intermediateCanvas: AnyCanvas | null = null;
  let finalCanvas: AnyCanvas | null = null;

  try {
    const clampedDims = clampDimensions(options.targetWidth, options.targetHeight);
    let outW = clampedDims.width;
    let outH = clampedDims.height;

    // For `contain` mode when caller passes a bounding box, trim transparent letterbox
    // bars so the output dimensions match the actual resized photograph cleanly.
    if (options.fitMode === 'contain') {
      const srcRatio = decoded.width / decoded.height;
      const boxRatio = outW / outH;
      if (srcRatio > boxRatio) {
        outH = Math.max(1, Math.round(outW / srcRatio));
      } else {
        outW = Math.max(1, Math.round(outH * srcRatio));
      }
    }

    const work = createWorkCanvas(outW, outH);
    finalCanvas = work.canvas;
    const ctx = work.ctx;
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) {
      ctx.imageSmoothingQuality = 'high';
    }

    // JPEG does not support alpha transparency; fill with clean matte so transparent
    // logos/PNGs don't render with solid black backgrounds.
    if (options.format === 'image/jpeg') {
      ctx.fillStyle = options.matteColor || '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);
    } else {
      ctx.clearRect(0, 0, outW, outH);
    }

    const rect = computeDrawRect(
      decoded.width,
      decoded.height,
      outW,
      outH,
      options.fitMode
    );

    intermediateCanvas = renderStepDownIfNeeded(decoded, rect.dw, rect.dh);
    if (intermediateCanvas) {
      ctx.drawImage(
        intermediateCanvas as CanvasImageSource,
        rect.dx,
        rect.dy,
        rect.dw,
        rect.dh
      );
    } else {
      decoded.drawTo(ctx, rect.dx, rect.dy, rect.dw, rect.dh);
    }

    const normalizedQuality =
      options.format === 'image/png'
        ? undefined
        : Math.max(0.01, Math.min(1, options.quality / 100));

    let blob = await canvasToBlobSafe(finalCanvas, options.format, normalizedQuality);
    let actualMime = blob.type || options.format;
    let formatFallback = actualMime !== options.format;

    // Extra safety if browser returned a blank or mismatched type on AVIF/WebP
    if (!blob || blob.size === 0) {
      blob = await canvasToBlobSafe(finalCanvas, 'image/jpeg', normalizedQuality ?? 0.85);
      actualMime = blob.type || 'image/jpeg';
      formatFallback = actualMime !== options.format;
    }

    const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

    return {
      blob,
      width: outW,
      height: outH,
      mime: actualMime,
      formatFallback,
      clamped: clampedDims.clamped,
      elapsedMs: Math.max(1, Math.round(endedAt - startedAt)),
    };
  } finally {
    decoded.dispose();
    if (intermediateCanvas) disposeWorkCanvas(intermediateCanvas);
    if (finalCanvas) disposeWorkCanvas(finalCanvas);
  }
}

/* -------------------------------------------------------------------------- */
/*  Pure-TS CRC32 + STORE (.zip) Archive Builder (zero extra dependencies)    */
/* -------------------------------------------------------------------------- */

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
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = (year << 9) | (month << 5) | day;
  view.setUint16(offset, dosTime, true);
  view.setUint16(offset + 2, dosDate, true);
}

function deduplicateZipName(rawName: string, seen: Set<string>): string {
  const clean = rawName.replace(/[\\/]+/g, '_').trim() || 'image.jpg';
  if (!seen.has(clean.toLowerCase())) {
    seen.add(clean.toLowerCase());
    return clean;
  }
  const dotIdx = clean.lastIndexOf('.');
  const base = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
  const ext = dotIdx > 0 ? clean.slice(dotIdx) : '';
  let counter = 2;
  while (counter < 10_000) {
    const candidate = `${base}-${counter}${ext}`;
    if (!seen.has(candidate.toLowerCase())) {
      seen.add(candidate.toLowerCase());
      return candidate;
    }
    counter += 1;
  }
  return `${base}-${Date.now()}${ext}`;
}

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

/**
 * Packs already-compressed images (JPEG/WebP/PNG/AVIF) into a valid STORE .zip
 * archive without re-compressing or importing heavy zip libraries.
 */
export function buildStoreZip(entries: ZipEntryInput[]): Blob {
  const encoder = new TextEncoder();
  const now = new Date();
  const seenNames = new Set<string>();

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const uniqueName = deduplicateZipName(entry.name, seenNames);
    const nameBytes = encoder.encode(uniqueName);
    const payload = entry.data;
    const checksum = crc32(payload);

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed to extract (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // Compression method: STORE
    writeDosDateTime(lv, 10, now);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, payload.length, true); // Compressed size
    lv.setUint32(22, payload.length, true); // Uncompressed size
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // Extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, payload);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    writeDosDateTime(cv, 12, now);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, payload.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // Extra length
    cv.setUint16(32, 0, true); // Comment length
    cv.setUint16(34, 0, true); // Disk number
    cv.setUint16(36, 0, true); // Internal attrs
    cv.setUint32(38, 0, true); // External attrs
    cv.setUint32(42, offset, true); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + payload.length;
  }

  let centralSize = 0;
  for (const part of centralParts) {
    centralSize += part.length;
  }

  // End of central directory record (22 bytes)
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

  const allParts: BlobPart[] = [...localParts, ...centralParts, eocd].map(
    (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
  );
  return new Blob(allParts, { type: 'application/zip' });
}
