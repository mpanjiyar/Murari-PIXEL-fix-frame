/**
 * Main-thread client for the off-thread OffscreenCanvas image optimizer Web Worker.
 * Automatically falls back to the main-thread canvas pipeline if the browser
 * does not support Workers or OffscreenCanvas inside workers.
 */

import {
  buildStoreZip,
  decodeImageFile,
  FormatCapabilities,
  getSafeCanvasPixelLimit,
  probeFormatSupport as probeMainThread,
  processImageFile as processMainThread,
  ProcessedImageResult,
  ProcessImageOptions,
} from './imageOptimizer';
import type { WorkerRequest, WorkerResponse } from '../workers/imageOptimizer.worker';

interface PendingJob {
  resolve: (value: WorkerResponse) => void;
  reject: (reason?: unknown) => void;
}

let workerInstance: Worker | null = null;
let workerFailed = false;
let nextRequestId = 1;
const pendingJobs = new Map<number, PendingJob>();

function getWorker(): Worker | null {
  if (workerFailed || typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (workerInstance) return workerInstance;

  try {
    const w = new Worker(
      new URL('../workers/imageOptimizer.worker.ts', import.meta.url),
      { type: 'module' }
    );
    w.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const job = pendingJobs.get(msg.id);
      if (!job) return;
      pendingJobs.delete(msg.id);
      job.resolve(msg);
    };
    w.onerror = () => {
      workerFailed = true;
      workerInstance = null;
      pendingJobs.forEach((job) => {
        job.reject(new Error('WORKER_UNAVAILABLE'));
      });
      pendingJobs.clear();
    };
    workerInstance = w;
    return w;
  } catch {
    workerFailed = true;
    return null;
  }
}

type DistributiveOmit<T, K extends keyof any> = T extends any ? Omit<T, K> : never;
type WorkerPayload = DistributiveOmit<WorkerRequest, 'id'>;

function sendWorkerRequest(
  payload: WorkerPayload,
  transfer?: Transferable[]
): Promise<WorkerResponse> {
  const worker = getWorker();
  if (!worker) {
    return Promise.reject(new Error('WORKER_UNAVAILABLE'));
  }
  const id = nextRequestId++;
  return new Promise<WorkerResponse>((resolve, reject) => {
    pendingJobs.set(id, { resolve, reject });
    try {
      const fullMsg = { ...payload, id } as WorkerRequest;
      if (transfer && transfer.length > 0) {
        worker.postMessage(fullMsg, transfer);
      } else {
        worker.postMessage(fullMsg);
      }
    } catch (err) {
      pendingJobs.delete(id);
      reject(err);
    }
  });
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function probeFormatSupportFast(): Promise<FormatCapabilities> {
  try {
    const res = await sendWorkerRequest({ type: 'probe' });
    if (res.type === 'probe_result') return res.capabilities;
    if (res.type === 'error' && res.unsupportedOffscreen) {
      workerFailed = true;
    }
  } catch {
    // Fallback below
  }
  return probeMainThread();
}

export async function createThumbnailOffThread(
  file: File,
  maxSide = 160
): Promise<{ blob: Blob | null; width: number; height: number }> {
  try {
    const res = await sendWorkerRequest({
      type: 'thumbnail',
      file,
      maxSide,
    });
    if (res.type === 'thumbnail_result') {
      return { blob: res.blob, width: res.origWidth, height: res.origHeight };
    }
    if (res.type === 'error') {
      if (res.unsupportedOffscreen) workerFailed = true;
      else throw new Error(res.message);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg !== 'WORKER_UNAVAILABLE' && !workerFailed) {
      // Allow decode fallback below for unsupported HEIC/edge cases
    }
  }

  // Fallback decode on main thread
  await yieldFrame();
  const decoded = await decodeImageFile(file);
  const origW = decoded.width;
  const origH = decoded.height;
  try {
    const scale = Math.min(1, maxSide / Math.max(origW, origH));
    const tw = Math.max(1, Math.round(origW * scale));
    const th = Math.max(1, Math.round(origH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { blob: null, width: origW, height: origH };
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    decoded.drawTo(ctx, 0, 0, tw, th);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.72)
    );
    canvas.width = 0;
    canvas.height = 0;
    return { blob, width: origW, height: origH };
  } finally {
    decoded.dispose();
  }
}

export async function processImageOffThread(
  file: File,
  options: ProcessImageOptions
): Promise<ProcessedImageResult> {
  try {
    const res = await sendWorkerRequest({
      type: 'process',
      file,
      targetWidth: options.targetWidth,
      targetHeight: options.targetHeight,
      fitMode: options.fitMode,
      format: options.format,
      quality: options.quality,
      matteColor: options.matteColor,
      maxArea: getSafeCanvasPixelLimit(),
    });
    if (res.type === 'process_result') {
      return {
        blob: res.blob,
        width: res.width,
        height: res.height,
        mime: res.mime,
        formatFallback: res.formatFallback,
        clamped: res.clamped,
        elapsedMs: res.elapsedMs,
      };
    }
    if (res.type === 'error') {
      if (res.unsupportedOffscreen) {
        workerFailed = true;
      } else {
        throw new Error(res.message);
      }
    }
  } catch (err) {
    if (!workerFailed && err instanceof Error && err.message !== 'WORKER_UNAVAILABLE') {
      throw err;
    }
  }

  await yieldFrame();
  return processMainThread(file, options);
}

export async function buildZipOffThread(
  entries: Array<{ name: string; data: Uint8Array }>
): Promise<Blob> {
  try {
    const transferableEntries = entries.map((e) => {
      const copy = e.data.buffer.slice(e.data.byteOffset, e.data.byteOffset + e.data.byteLength) as ArrayBuffer;
      return { name: e.name, buffer: copy };
    });
    const transfers = transferableEntries.map((e) => e.buffer);
    const res = await sendWorkerRequest(
      { type: 'zip', entries: transferableEntries },
      transfers
    );
    if (res.type === 'zip_result') return res.blob;
  } catch {
    // Fallback below
  }
  await yieldFrame();
  return buildStoreZip(entries);
}
