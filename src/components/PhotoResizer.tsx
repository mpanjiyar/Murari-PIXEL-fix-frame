import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Check,
  Columns2,
  Download,
  Image as ImageIcon,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  SplitSquareHorizontal,
  Trash2,
  Unlock,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  clampDimensions,
  computeSizeDelta,
  FitMode,
  formatBytes,
  FormatCapabilities,
  getOutputFilename,
  isAcceptedImageFile,
  isHeicLikeFile,
  MAX_DIMENSION_PX,
  MAX_FILE_SIZE_BYTES,
  mimeToLabel,
  MIN_DIMENSION_PX,
  RESIZE_PRESETS,
  SupportedOutputMime,
} from '../lib/imageOptimizer';
import {
  buildZipOffThread,
  createThumbnailOffThread,
  probeFormatSupportFast,
  processImageOffThread,
} from '../lib/imageWorkerClient';

export interface PhotoResizerProps {
  currentTheme: 'normal' | 'mono' | 'light';
}

type ResizeMode = 'dimensions' | 'percent' | 'presets';
type PreviewMode = 'compare' | 'side' | 'output';
type ItemStatus = 'pending' | 'processing' | 'ready' | 'error';

interface QueueItem {
  id: string;
  file: File;
  name: string;
  originalUrl: string;
  thumbUrl?: string;
  originalSize: number;
  originalWidth: number;
  originalHeight: number;
  status: ItemStatus;
  error?: string;
  optimizedBlob?: Blob;
  optimizedUrl?: string;
  optimizedSize?: number;
  optimizedWidth?: number;
  optimizedHeight?: number;
  outputMime?: string;
  formatFallback?: boolean;
  clamped?: boolean;
  elapsedMs?: number;
}

const DEFAULT_FORMAT: SupportedOutputMime = 'image/webp';
const DEFAULT_QUALITY = 82;
const DEFAULT_PERCENT = 100;

const FORMAT_OPTIONS: Array<{
  mime: SupportedOutputMime;
  label: string;
  note: string;
}> = [
  { mime: 'image/webp', label: 'WebP', note: 'Smallest web photos' },
  { mime: 'image/jpeg', label: 'JPEG', note: 'Universal photo format' },
  { mime: 'image/png', label: 'PNG', note: 'Lossless & transparency' },
  { mime: 'image/avif', label: 'AVIF', note: 'Next-gen compression' },
];

function createItemId(): string {
  return `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Delay revocation slightly so Safari/Firefox finish initiating the save stream.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 4000);
}

export function PhotoResizer({ currentTheme }: PhotoResizerProps) {
  const isLight = currentTheme === 'light';
  const isMono = currentTheme === 'mono';

  // Capabilities
  const [capabilities, setCapabilities] = useState<FormatCapabilities>({
    jpeg: true,
    png: true,
    webp: true,
    avif: false,
  });

  // Queue state
  const [items, setItems] = useState<QueueItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);

  // Resize & compression settings
  const [resizeMode, setResizeMode] = useState<ResizeMode>('dimensions');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('original');
  const [widthInput, setWidthInput] = useState<number>(1920);
  const [heightInput, setHeightInput] = useState<number>(1080);
  const [percent, setPercent] = useState<number>(DEFAULT_PERCENT);
  const [aspectLocked, setAspectLocked] = useState<boolean>(true);
  const [fitMode, setFitMode] = useState<FitMode>('contain');
  const [format, setFormat] = useState<SupportedOutputMime>(DEFAULT_FORMAT);
  const [quality, setQuality] = useState<number>(DEFAULT_QUALITY);

  // Preview state
  const [previewMode, setPreviewMode] = useState<PreviewMode>('compare');
  const [splitPos, setSplitPos] = useState<number>(50);
  const [zoomFull, setZoomFull] = useState<boolean>(false);

  // Batch progress
  const [isBatchRunning, setIsBatchRunning] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [batchDone, setBatchDone] = useState<number>(0);
  const [batchTotal, setBatchTotal] = useState<number>(0);
  const [downloadFeedback, setDownloadFeedback] = useState<string>('');

  // Refs for cleanup & race safety
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addMoreInputRef = useRef<HTMLInputElement>(null);
  const compareStageRef = useRef<HTMLDivElement>(null);
  const isMountedRef = useRef<boolean>(true);
  const trackedUrlsRef = useRef<Set<string>>(new Set());
  const itemsRef = useRef<QueueItem[]>([]);
  const activeRunTokenRef = useRef<number>(0);
  const batchCancelRef = useRef<boolean>(false);
  const lastPresetRef = useRef<string>('original');
  const dragDepthRef = useRef<number>(0);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const registerUrl = useCallback((url: string) => {
    trackedUrlsRef.current.add(url);
    return url;
  }, []);

  const revokeUrl = useCallback((url?: string) => {
    if (!url) return;
    if (trackedUrlsRef.current.has(url)) {
      trackedUrlsRef.current.delete(url);
    }
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }, []);

  // Probe real browser encoder support on mount & clean up all URLs on unmount
  useEffect(() => {
    isMountedRef.current = true;
    probeFormatSupportFast()
      .then((caps) => {
        if (!isMountedRef.current) return;
        setCapabilities(caps);
        if (!caps.webp) {
          setFormat((prev) => (prev === 'image/webp' ? 'image/jpeg' : prev));
        }
      })
      .catch(() => {});

    return () => {
      isMountedRef.current = false;
      batchCancelRef.current = true;
      trackedUrlsRef.current.forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      });
      trackedUrlsRef.current.clear();
    };
  }, []);

  const activeItem = useMemo(
    () => items.find((item) => item.id === activeId) || items[0] || null,
    [items, activeId]
  );

  // Sync numeric width/height when user switches active photo in dimensions mode
  const syncDimensionsToItem = useCallback((item: QueueItem) => {
    if (item.originalWidth > 0 && item.originalHeight > 0) {
      setWidthInput(item.originalWidth);
      setHeightInput(item.originalHeight);
    }
  }, []);

  const computeTargetDimensionsForItem = useCallback(
    (item: QueueItem): { width: number; height: number; fitMode: FitMode } => {
      const origW = item.originalWidth || widthInput || 1200;
      const origH = item.originalHeight || heightInput || 1200;

      if (resizeMode === 'percent') {
        const scale = Math.max(0.05, Math.min(4, percent / 100));
        const clamped = clampDimensions(origW * scale, origH * scale);
        return { width: clamped.width, height: clamped.height, fitMode: 'contain' };
      }

      if (resizeMode === 'presets') {
        const preset = RESIZE_PRESETS.find((p) => p.id === selectedPresetId);
        if (!preset || preset.id === 'original' || preset.width === 0 || preset.height === 0) {
          return { width: origW, height: origH, fitMode: 'contain' };
        }
        return {
          width: preset.width,
          height: preset.height,
          fitMode: preset.fitMode || fitMode,
        };
      }

      // dimensions mode
      const reqW = Math.max(MIN_DIMENSION_PX, Math.min(MAX_DIMENSION_PX, widthInput || origW));
      const reqH = Math.max(MIN_DIMENSION_PX, Math.min(MAX_DIMENSION_PX, heightInput || origH));
      if (aspectLocked && items.length > 1 && item.id !== activeItem?.id) {
        // Scale secondary batch images proportionally by the active width target
        const ratio = origW / origH;
        const clamped = clampDimensions(reqW, reqW / ratio);
        return { width: clamped.width, height: clamped.height, fitMode: 'contain' };
      }
      return {
        width: reqW,
        height: reqH,
        fitMode: aspectLocked ? 'contain' : fitMode,
      };
    },
    [
      resizeMode,
      percent,
      selectedPresetId,
      widthInput,
      heightInput,
      aspectLocked,
      fitMode,
      items.length,
      activeItem?.id,
    ]
  );

  // Add one or more image files safely
  const ingestFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList || []);
      if (files.length === 0) return;

      const rejectedReasons: string[] = [];
      const acceptedItems: QueueItem[] = [];

      for (const file of files) {
        if (!isAcceptedImageFile(file)) {
          rejectedReasons.push(`${file.name}: unsupported file type`);
          continue;
        }
        if (file.size === 0) {
          rejectedReasons.push(`${file.name}: file is empty`);
          continue;
        }
        if (file.size > MAX_FILE_SIZE_BYTES) {
          rejectedReasons.push(
            `${file.name}: exceeds ${formatBytes(MAX_FILE_SIZE_BYTES)} limit`
          );
          continue;
        }

        let decodedW = 0;
        let decodedH = 0;
        let thumbUrl: string | undefined;
        let decodeError: string | undefined;

        try {
          const thumb = await createThumbnailOffThread(file, 160);
          decodedW = thumb.width;
          decodedH = thumb.height;
          if (thumb.blob) {
            thumbUrl = registerUrl(URL.createObjectURL(thumb.blob));
          }
        } catch (err) {
          decodeError =
            err instanceof Error
              ? err.message
              : isHeicLikeFile(file)
                ? 'This browser cannot decode HEIC photos directly. Convert to JPEG or PNG first.'
                : 'Could not read image dimensions.';
        }

        if (decodeError) {
          rejectedReasons.push(`${file.name}: ${decodeError}`);
          continue;
        }

        const originalUrl = registerUrl(URL.createObjectURL(file));
        acceptedItems.push({
          id: createItemId(),
          file,
          name: file.name || `pasted-image-${Date.now()}.png`,
          originalUrl,
          thumbUrl,
          originalSize: file.size,
          originalWidth: decodedW,
          originalHeight: decodedH,
          status: 'pending',
        });
      }

      if (!isMountedRef.current) {
        acceptedItems.forEach((it) => {
          revokeUrl(it.originalUrl);
          revokeUrl(it.thumbUrl);
        });
        return;
      }

      if (rejectedReasons.length > 0) {
        setUploadNotice(
          rejectedReasons.length === 1
            ? rejectedReasons[0]
            : `${rejectedReasons.length} files skipped — ${rejectedReasons[0]}`
        );
      } else {
        setUploadNotice('');
      }

      if (acceptedItems.length > 0) {
        const hadItems = itemsRef.current.length > 0;
        setItems((prev) => [...prev, ...acceptedItems]);
        if (!hadItems) {
          const first = acceptedItems[0];
          setActiveId(first.id);
          syncDimensionsToItem(first);
          setSelectedPresetId('original');
          setPercent(100);
          setZoomFull(false);
        }
      }
    },
    [registerUrl, revokeUrl, syncDimensionsToItem]
  );

  // Global clipboard paste support (Ctrl+V / Cmd+V) when mounted
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const clipItems = e.clipboardData?.items;
      if (!clipItems) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < clipItems.length; i++) {
        const ci = clipItems[i];
        if (ci.kind === 'file' && ci.type.startsWith('image/')) {
          const file = ci.getAsFile();
          if (file) pastedFiles.push(file);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        ingestFiles(pastedFiles);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [ingestFiles]);

  // Process a single queue item and store its output blob safely
  const optimizeSingleItem = useCallback(
    async (
      item: QueueItem,
      isCancelled?: () => boolean
    ): Promise<QueueItem | null> => {
      const target = computeTargetDimensionsForItem(item);
      if (!isCancelled?.()) {
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, status: 'processing', error: undefined } : it
          )
        );
      }

      try {
        const result = await processImageOffThread(item.file, {
          targetWidth: target.width,
          targetHeight: target.height,
          fitMode: target.fitMode,
          format,
          quality,
        });

        if (isCancelled?.() || !isMountedRef.current) {
          return null;
        }

        const nextUrl = registerUrl(URL.createObjectURL(result.blob));
        let updated: QueueItem | null = null;

        setItems((prev) =>
          prev.map((it) => {
            if (it.id !== item.id) return it;
            if (it.optimizedUrl) revokeUrl(it.optimizedUrl);
            updated = {
              ...it,
              status: 'ready',
              error: undefined,
              optimizedBlob: result.blob,
              optimizedUrl: nextUrl,
              optimizedSize: result.blob.size,
              optimizedWidth: result.width,
              optimizedHeight: result.height,
              outputMime: result.mime,
              formatFallback: result.formatFallback,
              clamped: result.clamped,
              elapsedMs: result.elapsedMs,
            };
            return updated;
          })
        );

        return (
          updated || {
            ...item,
            status: 'ready',
            error: undefined,
            optimizedBlob: result.blob,
            optimizedUrl: nextUrl,
            optimizedSize: result.blob.size,
            optimizedWidth: result.width,
            optimizedHeight: result.height,
            outputMime: result.mime,
            formatFallback: result.formatFallback,
            clamped: result.clamped,
            elapsedMs: result.elapsedMs,
          }
        );
      } catch (err) {
        if (isCancelled?.() || !isMountedRef.current) {
          return null;
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Optimization failed for this image.';
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, status: 'error', error: message } : it
          )
        );
        return null;
      }
    },
    [computeTargetDimensionsForItem, format, quality, registerUrl, revokeUrl]
  );

  // Mark non-active items as pending whenever settings change so batch export knows to re-run them
  const settingsSignature = `${resizeMode}|${selectedPresetId}|${widthInput}|${heightInput}|${percent}|${aspectLocked}|${fitMode}|${format}|${quality}`;
  const prevSettingsRef = useRef<string>(settingsSignature);

  useEffect(() => {
    if (prevSettingsRef.current === settingsSignature) return;
    prevSettingsRef.current = settingsSignature;
    if (itemsRef.current.length === 0) return;

    setItems((prev) =>
      prev.map((it) =>
        it.id === activeItem?.id ? it : { ...it, status: it.status === 'error' ? 'error' : 'pending' }
      )
    );
  }, [settingsSignature, activeItem?.id]);

  // Auto-optimize the active item with short debounce and cancellation token
  useEffect(() => {
    if (!activeItem) return;
    if (isBatchRunning) return;

    const token = activeRunTokenRef.current + 1;
    activeRunTokenRef.current = token;

    const timer = setTimeout(() => {
      if (activeRunTokenRef.current !== token || !isMountedRef.current) return;
      optimizeSingleItem(activeItem, () => activeRunTokenRef.current !== token);
    }, 150);

    return () => {
      clearTimeout(timer);
    };
  }, [
    activeItem?.id,
    activeItem?.file,
    settingsSignature,
    isBatchRunning,
    optimizeSingleItem,
  ]);

  // Dimension handlers with aspect lock
  const handleWidthChange = (rawVal: string) => {
    const parsed = parseInt(rawVal, 10);
    if (!Number.isFinite(parsed)) {
      setWidthInput(MIN_DIMENSION_PX);
      return;
    }
    const clampedW = Math.max(1, Math.min(MAX_DIMENSION_PX, parsed));
    setWidthInput(clampedW);
    if (aspectLocked && activeItem && activeItem.originalWidth > 0 && activeItem.originalHeight > 0) {
      const ratio = activeItem.originalWidth / activeItem.originalHeight;
      setHeightInput(Math.max(1, Math.min(MAX_DIMENSION_PX, Math.round(clampedW / ratio))));
    }
  };

  const handleHeightChange = (rawVal: string) => {
    const parsed = parseInt(rawVal, 10);
    if (!Number.isFinite(parsed)) {
      setHeightInput(MIN_DIMENSION_PX);
      return;
    }
    const clampedH = Math.max(1, Math.min(MAX_DIMENSION_PX, parsed));
    setHeightInput(clampedH);
    if (aspectLocked && activeItem && activeItem.originalWidth > 0 && activeItem.originalHeight > 0) {
      const ratio = activeItem.originalWidth / activeItem.originalHeight;
      setWidthInput(Math.max(1, Math.min(MAX_DIMENSION_PX, Math.round(clampedH * ratio))));
    }
  };

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    lastPresetRef.current = presetId;
    const preset = RESIZE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (preset.quality) {
      setQuality(preset.quality);
    }
    if (preset.fitMode) {
      setFitMode(preset.fitMode);
    }
    if (preset.width > 0 && preset.height > 0) {
      setWidthInput(preset.width);
      setHeightInput(preset.height);
    } else if (activeItem) {
      syncDimensionsToItem(activeItem);
    }
  };

  const handleSwitchActive = (item: QueueItem) => {
    setActiveId(item.id);
    if (resizeMode === 'dimensions') {
      syncDimensionsToItem(item);
    }
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((it) => it.id === id);
      if (target) {
        revokeUrl(target.originalUrl);
        revokeUrl(target.thumbUrl);
        revokeUrl(target.optimizedUrl);
      }
      const next = prev.filter((it) => it.id !== id);
      if (activeId === id) {
        const nextActive = next[0] || null;
        setActiveId(nextActive ? nextActive.id : null);
        if (nextActive && resizeMode === 'dimensions') {
          syncDimensionsToItem(nextActive);
        }
      }
      return next;
    });
  };

  const handleClearAll = () => {
    batchCancelRef.current = true;
    activeRunTokenRef.current += 1;
    itemsRef.current.forEach((it) => {
      revokeUrl(it.originalUrl);
      revokeUrl(it.thumbUrl);
      revokeUrl(it.optimizedUrl);
    });
    setItems([]);
    setActiveId(null);
    setUploadNotice('');
    setDownloadFeedback('');
    setIsBatchRunning(false);
    setBatchDone(0);
    setBatchTotal(0);
  };

  const handleResetSettings = () => {
    setResizeMode('dimensions');
    setSelectedPresetId('original');
    setPercent(DEFAULT_PERCENT);
    setAspectLocked(true);
    setFitMode('contain');
    setFormat(capabilities.webp ? 'image/webp' : 'image/jpeg');
    setQuality(DEFAULT_QUALITY);
    setZoomFull(false);
    if (activeItem) {
      syncDimensionsToItem(activeItem);
    }
  };

  const handleOptimizeAll = async (): Promise<QueueItem[]> => {
    const snapshot = [...itemsRef.current];
    if (snapshot.length === 0) return [];
    batchCancelRef.current = false;
    activeRunTokenRef.current += 1;
    setIsBatchRunning(true);
    setBatchTotal(snapshot.length);
    setBatchDone(0);
    setDownloadFeedback('');

    const completed: QueueItem[] = [];
    try {
      for (let i = 0; i < snapshot.length; i++) {
        if (batchCancelRef.current || !isMountedRef.current) break;
        const result = await optimizeSingleItem(
          snapshot[i],
          () => batchCancelRef.current
        );
        if (result) completed.push(result);
        if (isMountedRef.current) setBatchDone(i + 1);
        await yieldToMainThread();
      }
    } finally {
      if (isMountedRef.current) {
        setIsBatchRunning(false);
      }
    }
    return completed;
  };

  const handleDownloadActive = () => {
    if (!activeItem?.optimizedBlob) return;
    const filename = getOutputFilename(
      activeItem.name,
      activeItem.outputMime || format
    );
    triggerBlobDownload(activeItem.optimizedBlob, filename);
    setDownloadFeedback(`Saved ${filename}`);
    setTimeout(() => {
      if (isMountedRef.current) setDownloadFeedback('');
    }, 3000);
  };

  const handleDownloadAllZip = async () => {
    if (itemsRef.current.length === 0 || isZipping) return;
    setIsZipping(true);
    setDownloadFeedback('');
    try {
      const needsProcessing = itemsRef.current.some(
        (it) => it.status !== 'ready' || !it.optimizedBlob
      );
      const sourceList = needsProcessing ? await handleOptimizeAll() : itemsRef.current;
      const readyItems = sourceList.filter((it) => it.optimizedBlob && it.optimizedBlob.size > 0);
      if (readyItems.length === 0) {
        setDownloadFeedback('No optimized images available to archive.');
        return;
      }

      if (readyItems.length === 1 && readyItems[0].optimizedBlob) {
        const filename = getOutputFilename(
          readyItems[0].name,
          readyItems[0].outputMime || format
        );
        triggerBlobDownload(readyItems[0].optimizedBlob, filename);
        setDownloadFeedback(`Saved ${filename}`);
        return;
      }

      const entries = await Promise.all(
        readyItems.map(async (it) => {
          const buf = await it.optimizedBlob!.arrayBuffer();
          return {
            name: getOutputFilename(it.name, it.outputMime || format),
            data: new Uint8Array(buf),
          };
        })
      );

      const zipBlob = await buildZipOffThread(entries);
      const zipName = `pixel-frame-optimized-${entries.length}.zip`;
      triggerBlobDownload(zipBlob, zipName);
      setDownloadFeedback(`Downloaded ${entries.length} images in ${zipName}`);
    } catch {
      setDownloadFeedback('Could not create the ZIP download. Try saving images individually.');
    } finally {
      if (isMountedRef.current) {
        setIsZipping(false);
        setTimeout(() => {
          if (isMountedRef.current) setDownloadFeedback('');
        }, 4000);
      }
    }
  };

  // Drag-and-drop handlers using depth counter to prevent flicker on child elements
  const onDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      ingestFiles(e.dataTransfer.files);
    }
  };

  // Interactive before/after split pointer handler
  const updateSplitFromClientX = (clientX: number) => {
    const el = compareStageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPos(Math.max(2, Math.min(98, pct)));
  };

  const handleComparePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    updateSplitFromClientX(e.clientX);
  };

  const handleComparePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 && e.pointerType === 'mouse') return;
    if (e.pointerType === 'mouse' && !e.currentTarget.hasPointerCapture?.(e.pointerId)) return;
    updateSplitFromClientX(e.clientX);
  };

  // Derived theme tokens (strictly 60-30-10 neutral + single brand accent)
  const shellClass = isLight
    ? 'bg-white border-slate-200 text-slate-900'
    : isMono
      ? 'bg-zinc-950 border-white/15 text-zinc-100'
      : 'bg-[#0C0C0F] border-white/10 text-zinc-100';

  const dividerClass = isLight ? 'border-slate-200' : isMono ? 'border-white/15' : 'border-white/10';
  const stageClass = isLight ? 'bg-slate-100' : isMono ? 'bg-zinc-900' : 'bg-[#141418]';
  const mutedText = isLight ? 'text-slate-500' : 'text-zinc-400';
  const strongText = isLight ? 'text-slate-900' : 'text-white';
  const controlSurface = isLight
    ? 'bg-slate-50 border-slate-200 text-slate-900 hover:bg-slate-100'
    : 'bg-white/5 border-white/10 text-zinc-100 hover:bg-white/10';
  const primaryBtn = isMono
    ? 'bg-white hover:bg-zinc-200 text-black'
    : 'bg-brand hover:bg-brand-hover text-white';
  const activeTabBtn = isMono
    ? 'bg-white text-black border-white'
    : isLight
      ? 'bg-slate-900 text-white border-slate-900'
      : 'bg-white text-zinc-950 border-white';
  const inactiveTabBtn = isLight
    ? 'bg-transparent text-slate-600 border-slate-200 hover:bg-slate-50'
    : 'bg-transparent text-zinc-400 border-white/10 hover:text-white hover:bg-white/5';

  // Active item summary stats
  const activeDelta = useMemo(() => {
    if (!activeItem?.optimizedSize) return null;
    return computeSizeDelta(activeItem.originalSize, activeItem.optimizedSize);
  }, [activeItem?.originalSize, activeItem?.optimizedSize]);

  const readyCount = items.filter((it) => it.status === 'ready').length;
  const totalOriginalBytes = items.reduce((acc, it) => acc + it.originalSize, 0);
  const totalOptimizedBytes = items.reduce(
    (acc, it) => acc + (it.optimizedSize || 0),
    0
  );
  const batchReadyDelta =
    readyCount > 1 && readyCount === items.length
      ? computeSizeDelta(totalOriginalBytes, totalOptimizedBytes)
      : null;

  const isLossless = format === 'image/png';
  const showFitSelector =
    (resizeMode === 'dimensions' && !aspectLocked) ||
    (resizeMode === 'presets' && selectedPresetId !== 'original');

  const checkerStyle: React.CSSProperties = isLight
    ? {
        backgroundImage:
          'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
        backgroundSize: '16px 16px',
        backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
      }
    : {
        backgroundImage:
          'linear-gradient(45deg, #1f1f24 25%, transparent 25%), linear-gradient(-45deg, #1f1f24 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1f1f24 75%), linear-gradient(-45deg, transparent 75%, #1f1f24 75%)',
        backgroundSize: '16px 16px',
        backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
      };

  return (
    <div
      className={`w-full rounded-2xl border overflow-hidden ${shellClass}`}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        aria-label="Upload images to resize and optimize"
        onChange={(e) => {
          if (e.target.files?.length) ingestFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={addMoreInputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        aria-label="Add more images to batch queue"
        onChange={(e) => {
          if (e.target.files?.length) ingestFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Minimalist studio header bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b ${dividerClass}`}
      >
        <div className="min-w-0">
          <h3 className={`text-base sm:text-lg font-semibold tracking-tight ${strongText}`}>
            Photo Resizer & Optimizer
          </h3>
          <p className={`text-xs mt-0.5 ${mutedText}`}>
            Resize, convert, and compress single or batch photos right in your browser. Nothing is uploaded.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {items.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => addMoreInputRef.current?.click()}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${controlSurface}`}
              >
                <Plus size={14} />
                <span>Add Photos</span>
              </button>
              <button
                type="button"
                onClick={handleResetSettings}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${controlSurface}`}
                title="Reset resize and compression settings"
              >
                <RotateCcw size={13} />
                <span className="hidden sm:inline">Reset</span>
              </button>
              <button
                type="button"
                onClick={handleClearAll}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                  isLight
                    ? 'bg-transparent border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-600 hover:border-red-200'
                    : 'bg-transparent border-white/10 text-zinc-400 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/20'
                }`}
                title="Remove all images"
              >
                <Trash2 size={13} />
                <span className="hidden sm:inline">Clear</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline validation alert */}
      {uploadNotice && (
        <div
          role="alert"
          className={`flex items-start justify-between gap-3 px-4 sm:px-6 py-3 border-b text-xs ${dividerClass} ${
            isLight
              ? 'bg-amber-50 text-amber-800'
              : 'bg-amber-500/10 text-amber-300'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span className="break-words">{uploadNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setUploadNotice('')}
            aria-label="Dismiss notice"
            className="shrink-0 p-1 rounded hover:bg-black/10 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* EMPTY STATE: Crisp dropzone */}
      {items.length === 0 ? (
        <div className="p-5 sm:p-8">
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`w-full min-h-[280px] sm:min-h-[320px] rounded-xl border border-dashed flex flex-col items-center justify-center text-center gap-4 px-6 py-10 transition-colors cursor-pointer ${
              isDragging
                ? isMono
                  ? 'border-white bg-white/10'
                  : 'border-brand bg-brand/10'
                : isLight
                  ? 'border-slate-300 bg-slate-50/70 hover:bg-slate-50 hover:border-slate-400'
                  : 'border-white/20 bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/30'
            }`}
          >
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center border ${
                isDragging
                  ? isMono
                    ? 'bg-white text-black border-white'
                    : 'bg-brand text-white border-brand'
                  : isLight
                    ? 'bg-white border-slate-200 text-slate-700'
                    : 'bg-white/5 border-white/10 text-zinc-200'
              }`}
            >
              <Upload size={22} />
            </div>

            <div className="space-y-1.5 max-w-md">
              <p className={`text-sm sm:text-base font-semibold ${strongText}`}>
                {isDragging ? 'Drop your photos here' : 'Drop photos, paste from clipboard, or browse'}
              </p>
              <p className={`text-xs leading-relaxed ${mutedText}`}>
                Supports JPEG, PNG, WebP, GIF, and AVIF up to {formatBytes(MAX_FILE_SIZE_BYTES)} per image. Add multiple files for batch resizing and ZIP download.
              </p>
            </div>

            <span
              className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-lg text-xs font-semibold transition-colors ${primaryBtn}`}
            >
              <ImageIcon size={15} />
              <span>Select Photos</span>
            </span>

            <p className={`text-[11px] font-mono ${mutedText}`}>
              Tip: press Ctrl+V or Cmd+V anytime to paste a screenshot
            </p>
          </div>
        </div>
      ) : (
        /* ACTIVE WORKSPACE: Preview Stage + Controls Rail */
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* LEFT: Preview & Queue (7 cols desktop) */}
          <div className={`lg:col-span-7 xl:col-span-8 flex flex-col border-b lg:border-b-0 lg:border-r ${dividerClass} min-w-0`}>
            {/* Preview toolbar */}
            <div className={`flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b ${dividerClass}`}>
              <div className="inline-flex items-center rounded-lg p-0.5 border gap-0.5" style={{ borderColor: isLight ? '#e2e8f0' : 'rgba(255,255,255,0.1)' }}>
                {(
                  [
                    { id: 'compare', label: 'Compare', icon: SplitSquareHorizontal },
                    { id: 'side', label: 'Side by side', icon: Columns2 },
                    { id: 'output', label: 'Result', icon: ZoomIn },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPreviewMode(id)}
                    className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 sm:px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      previewMode === id
                        ? isLight
                          ? 'bg-slate-900 text-white'
                          : isMono
                            ? 'bg-white text-black'
                            : 'bg-white/15 text-white'
                        : isLight
                          ? 'text-slate-600 hover:text-slate-900'
                          : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Icon size={13} />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-xs tabular-nums">
                {previewMode === 'output' && (
                  <button
                    type="button"
                    onClick={() => setZoomFull((z) => !z)}
                    className={`min-h-[34px] px-3 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${controlSurface}`}
                  >
                    {zoomFull ? 'Fit frame' : '100% pixels'}
                  </button>
                )}
                {activeItem?.status === 'processing' && (
                  <span className={`inline-flex items-center gap-1.5 text-xs ${mutedText}`}>
                    <RefreshCw size={12} className="animate-spin" />
                    <span>Optimizing…</span>
                  </span>
                )}
                {activeItem?.status === 'ready' && activeItem.elapsedMs && (
                  <span className={`text-[11px] font-mono ${mutedText}`}>
                    {activeItem.elapsedMs} ms
                  </span>
                )}
              </div>
            </div>

            {/* Canvas / Image Preview Stage */}
            <div
              className={`relative w-full min-h-[300px] sm:min-h-[400px] flex items-center justify-center p-4 sm:p-6 overflow-auto ${stageClass}`}
            >
              {isDragging && (
                <div
                  className={`absolute inset-3 z-20 rounded-xl border-2 border-dashed flex items-center justify-center backdrop-blur-xs pointer-events-none ${
                    isMono
                      ? 'border-white bg-black/70 text-white'
                      : 'border-brand bg-black/65 text-white'
                  }`}
                >
                  <p className="text-sm font-semibold">Drop to add more photos</p>
                </div>
              )}

              {activeItem?.status === 'error' ? (
                <div className="max-w-sm text-center space-y-2 p-6">
                  <AlertCircle size={24} className="mx-auto text-amber-400" />
                  <p className={`text-sm font-semibold ${strongText}`}>
                    Could not optimize {activeItem.name}
                  </p>
                  <p className={`text-xs ${mutedText}`}>{activeItem.error}</p>
                  <button
                    type="button"
                    onClick={() => optimizeSingleItem(activeItem)}
                    className={`mt-2 inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg text-xs font-semibold cursor-pointer ${primaryBtn}`}
                  >
                    <RefreshCw size={13} />
                    <span>Retry image</span>
                  </button>
                </div>
              ) : activeItem && previewMode === 'compare' ? (
                <div className="w-full flex flex-col items-center gap-3">
                  <div
                    ref={compareStageRef}
                    onPointerDown={handleComparePointerDown}
                    onPointerMove={handleComparePointerMove}
                    className="relative max-w-full max-h-[420px] rounded-lg overflow-hidden select-none touch-none border"
                    style={{
                      ...checkerStyle,
                      borderColor: isLight ? '#cbd5e1' : 'rgba(255,255,255,0.12)',
                      aspectRatio:
                        activeItem.originalWidth && activeItem.originalHeight
                          ? `${activeItem.originalWidth} / ${activeItem.originalHeight}`
                          : undefined,
                      width:
                        activeItem.originalWidth >= activeItem.originalHeight
                          ? 'min(100%, 680px)'
                          : 'auto',
                      height:
                        activeItem.originalHeight > activeItem.originalWidth
                          ? 'min(420px, 65vh)'
                          : 'auto',
                    }}
                  >
                    {/* Optimized background layer */}
                    <img
                      src={activeItem.optimizedUrl || activeItem.originalUrl}
                      alt={`Optimized preview of ${activeItem.name}`}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="w-full h-full object-contain block pointer-events-none"
                    />

                    {/* Original clipped layer */}
                    <div
                      className="absolute inset-0 overflow-hidden pointer-events-none"
                      style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
                    >
                      <img
                        src={activeItem.originalUrl}
                        alt={`Original ${activeItem.name}`}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        className="w-full h-full object-contain block"
                      />
                    </div>

                    {/* Split divider line */}
                    <div
                      className="absolute top-0 bottom-0 w-px bg-white shadow-[0_0_8px_rgba(0,0,0,0.6)] pointer-events-none"
                      style={{ left: `${splitPos}%` }}
                    >
                      <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-8 h-8 rounded-full bg-white text-zinc-900 shadow-lg flex items-center justify-center border border-black/15">
                        <SplitSquareHorizontal size={14} />
                      </div>
                    </div>

                    {/* Corner labels */}
                    <span className="absolute top-2.5 left-2.5 px-2 py-1 rounded bg-black/65 text-white text-[10px] font-medium tracking-wide pointer-events-none backdrop-blur-xs">
                      Original
                    </span>
                    <span className="absolute top-2.5 right-2.5 px-2 py-1 rounded bg-black/65 text-white text-[10px] font-medium tracking-wide pointer-events-none backdrop-blur-xs">
                      {activeItem.outputMime ? mimeToLabel(activeItem.outputMime) : 'Output'}
                    </span>

                    {/* Keyboard-accessible slider control */}
                    <input
                      type="range"
                      min={2}
                      max={98}
                      value={Math.round(splitPos)}
                      onChange={(e) => setSplitPos(Number(e.target.value))}
                      aria-label="Compare original and optimized image"
                      className="sr-only"
                    />
                  </div>
                  <p className={`text-[11px] ${mutedText}`}>
                    Drag across the photo to compare original vs. optimized quality
                  </p>
                </div>
              ) : activeItem && previewMode === 'side' ? (
                <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <figure className="space-y-2 min-w-0">
                    <div
                      className="aspect-4/3 rounded-lg overflow-hidden border flex items-center justify-center"
                      style={{
                        ...checkerStyle,
                        borderColor: isLight ? '#cbd5e1' : 'rgba(255,255,255,0.12)',
                      }}
                    >
                      <img
                        src={activeItem.originalUrl}
                        alt={`Original ${activeItem.name}`}
                        referrerPolicy="no-referrer"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                    <figcaption className={`flex items-center justify-between text-[11px] tabular-nums ${mutedText}`}>
                      <span>Original</span>
                      <span>
                        {activeItem.originalWidth}×{activeItem.originalHeight} · {formatBytes(activeItem.originalSize)}
                      </span>
                    </figcaption>
                  </figure>

                  <figure className="space-y-2 min-w-0">
                    <div
                      className="aspect-4/3 rounded-lg overflow-hidden border flex items-center justify-center"
                      style={{
                        ...checkerStyle,
                        borderColor: isLight ? '#cbd5e1' : 'rgba(255,255,255,0.12)',
                      }}
                    >
                      <img
                        src={activeItem.optimizedUrl || activeItem.originalUrl}
                        alt={`Optimized ${activeItem.name}`}
                        referrerPolicy="no-referrer"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                    <figcaption className={`flex items-center justify-between text-[11px] tabular-nums ${mutedText}`}>
                      <span>
                        {activeItem.outputMime ? mimeToLabel(activeItem.outputMime) : 'Output'}
                      </span>
                      <span>
                        {activeItem.optimizedWidth || activeItem.originalWidth}×
                        {activeItem.optimizedHeight || activeItem.originalHeight} ·{' '}
                        {activeItem.optimizedSize ? formatBytes(activeItem.optimizedSize) : '—'}
                      </span>
                    </figcaption>
                  </figure>
                </div>
              ) : activeItem ? (
                <div
                  className={`rounded-lg overflow-hidden border ${
                    zoomFull ? 'max-w-none max-h-[520px] overflow-auto' : 'max-w-full max-h-[420px]'
                  }`}
                  style={{
                    ...checkerStyle,
                    borderColor: isLight ? '#cbd5e1' : 'rgba(255,255,255,0.12)',
                  }}
                >
                  <img
                    src={activeItem.optimizedUrl || activeItem.originalUrl}
                    alt={`Optimized output for ${activeItem.name}`}
                    referrerPolicy="no-referrer"
                    className={
                      zoomFull
                        ? 'max-w-none block'
                        : 'max-w-full max-h-[420px] object-contain block'
                    }
                  />
                </div>
              ) : null}
            </div>

            {/* Honest Comparison Strip */}
            {activeItem && (
              <div className={`px-4 sm:px-5 py-3.5 border-t ${dividerClass} flex flex-wrap items-center justify-between gap-3`}>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs tabular-nums min-w-0">
                  <div>
                    <span className={`block text-[10px] uppercase tracking-wider ${mutedText}`}>Original</span>
                    <span className={`font-medium ${strongText}`}>
                      {activeItem.originalWidth}×{activeItem.originalHeight} px · {formatBytes(activeItem.originalSize)}
                    </span>
                  </div>
                  <div className={`hidden sm:block h-7 w-px ${isLight ? 'bg-slate-200' : 'bg-white/10'}`} />
                  <div>
                    <span className={`block text-[10px] uppercase tracking-wider ${mutedText}`}>
                      Optimized {activeItem.outputMime ? `(${mimeToLabel(activeItem.outputMime)})` : ''}
                    </span>
                    <span className={`font-semibold ${strongText}`}>
                      {activeItem.optimizedSize
                        ? `${activeItem.optimizedWidth}×${activeItem.optimizedHeight} px · ${formatBytes(activeItem.optimizedSize)}`
                        : 'Calculating…'}
                    </span>
                  </div>
                </div>

                {activeDelta && (
                  <div
                    className={`text-xs font-semibold tabular-nums ${
                      activeDelta.isSmaller
                        ? isLight
                          ? 'text-emerald-700'
                          : 'text-emerald-400'
                        : activeDelta.isLarger
                          ? isLight
                            ? 'text-amber-700'
                            : 'text-amber-400'
                          : mutedText
                    }`}
                  >
                    {activeDelta.label}
                    {activeDelta.isLarger && (
                      <span className={`ml-1.5 font-normal ${mutedText}`}>
                        — try WebP or lower quality
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Honest fallback / clamp notices */}
            {(activeItem?.formatFallback || activeItem?.clamped) && (
              <div
                className={`px-4 sm:px-5 py-2.5 border-t text-[11px] ${dividerClass} ${
                  isLight ? 'bg-amber-50 text-amber-800' : 'bg-amber-500/10 text-amber-300'
                }`}
              >
                {activeItem.formatFallback && (
                  <p>
                    This browser cannot encode {mimeToLabel(format)}, so it saved as{' '}
                    {mimeToLabel(activeItem.outputMime || 'image/png')}.
                  </p>
                )}
                {activeItem.clamped && (
                  <p>
                    Output dimensions were capped automatically to stay within safe browser canvas memory.
                  </p>
                )}
              </div>
            )}

            {/* Multi-image Batch Queue Strip */}
            {items.length > 0 && (
              <div className={`border-t ${dividerClass} px-4 sm:px-5 py-3.5`}>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium">
                    <Layers size={13} className={mutedText} />
                    <span className={strongText}>
                      Queue ({items.length})
                    </span>
                    {batchReadyDelta && (
                      <span
                        className={`text-[11px] tabular-nums ${
                          batchReadyDelta.isSmaller
                            ? isLight
                              ? 'text-emerald-700'
                              : 'text-emerald-400'
                            : mutedText
                        }`}
                      >
                        · {formatBytes(totalOriginalBytes)} → {formatBytes(totalOptimizedBytes)} ({batchReadyDelta.label})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => addMoreInputRef.current?.click()}
                    className={`text-xs font-medium cursor-pointer ${
                      isMono
                        ? 'text-white hover:underline'
                        : 'text-brand hover:underline'
                    }`}
                  >
                    + Add more
                  </button>
                </div>

                <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
                  {items.map((it) => {
                    const isActive = it.id === activeItem?.id;
                    const delta = it.optimizedSize
                      ? computeSizeDelta(it.originalSize, it.optimizedSize)
                      : null;
                    return (
                      <div
                        key={it.id}
                        className={`group relative shrink-0 w-[164px] rounded-lg border p-2 transition-colors flex items-center gap-2.5 cursor-pointer ${
                          isActive
                            ? isMono
                              ? 'border-white bg-white/10'
                              : isLight
                                ? 'border-brand bg-brand/5'
                                : 'border-brand bg-brand/10'
                            : isLight
                              ? 'border-slate-200 bg-white hover:bg-slate-50'
                              : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.06]'
                        }`}
                        onClick={() => handleSwitchActive(it)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSwitchActive(it);
                          }
                        }}
                      >
                        <img
                          src={it.thumbUrl || it.originalUrl}
                          alt={it.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded object-cover shrink-0 bg-black/20"
                        />
                        <div className="min-w-0 flex-1">
                          <p className={`text-[11px] font-medium truncate ${strongText}`}>
                            {it.name}
                          </p>
                          <p className={`text-[10px] tabular-nums truncate ${mutedText}`}>
                            {it.status === 'processing'
                              ? 'Optimizing…'
                              : it.status === 'error'
                                ? 'Error'
                                : it.status === 'ready' && delta
                                  ? `${formatBytes(it.optimizedSize || 0)} · ${delta.label}`
                                  : `Pending · ${formatBytes(it.originalSize)}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveItem(it.id);
                          }}
                          aria-label={`Remove ${it.name}`}
                          className={`absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full border flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer ${
                            isLight
                              ? 'bg-white border-slate-300 text-slate-600 hover:text-red-600'
                              : 'bg-zinc-900 border-white/20 text-zinc-300 hover:text-red-400'
                          }`}
                        >
                          <X size={11} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: Controls & Export Rail (5 cols desktop) */}
          <div className="lg:col-span-5 xl:col-span-4 flex flex-col justify-between min-w-0">
            <div className="p-4 sm:p-5 space-y-5">
              {/* 1. Resize Mode Selector */}
              <div className="space-y-3">
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal size={14} className={mutedText} />
                  <h4 className={`text-xs font-semibold uppercase tracking-wider ${strongText}`}>
                    Resize Mode
                  </h4>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'dimensions', label: 'Pixels' },
                      { id: 'percent', label: 'Percent' },
                      { id: 'presets', label: 'Presets' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        setResizeMode(mode.id);
                        if (mode.id === 'dimensions' && activeItem) {
                          syncDimensionsToItem(activeItem);
                        }
                      }}
                      className={`min-h-[40px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        resizeMode === mode.id ? activeTabBtn : inactiveTabBtn
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                {/* Mode body: Dimensions */}
                {resizeMode === 'dimensions' && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                      <label className="space-y-1 min-w-0">
                        <span className={`block text-[11px] font-medium ${mutedText}`}>
                          Width (px)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={MAX_DIMENSION_PX}
                          value={widthInput}
                          onChange={(e) => handleWidthChange(e.target.value)}
                          className={`w-full min-h-[42px] px-3 rounded-lg border text-sm tabular-nums outline-none transition-colors ${
                            isLight
                              ? 'bg-slate-50 border-slate-200 focus:border-slate-500 text-slate-900'
                              : 'bg-white/5 border-white/10 focus:border-white/35 text-white'
                          }`}
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => setAspectLocked((prev) => !prev)}
                        aria-label={aspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                        title={aspectLocked ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                        className={`min-h-[42px] w-[42px] rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                          aspectLocked
                            ? isMono
                              ? 'bg-white text-black border-white'
                              : 'bg-brand/15 text-brand border-brand/40'
                            : controlSurface
                        }`}
                      >
                        {aspectLocked ? <Lock size={15} /> : <Unlock size={15} />}
                      </button>

                      <label className="space-y-1 min-w-0">
                        <span className={`block text-[11px] font-medium ${mutedText}`}>
                          Height (px)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={MAX_DIMENSION_PX}
                          value={heightInput}
                          onChange={(e) => handleHeightChange(e.target.value)}
                          className={`w-full min-h-[42px] px-3 rounded-lg border text-sm tabular-nums outline-none transition-colors ${
                            isLight
                              ? 'bg-slate-50 border-slate-200 focus:border-slate-500 text-slate-900'
                              : 'bg-white/5 border-white/10 focus:border-white/35 text-white'
                          }`}
                        />
                      </label>
                    </div>
                    {activeItem && (
                      <div className="flex items-center justify-between text-[11px] tabular-nums">
                        <span className={mutedText}>
                          Source: {activeItem.originalWidth} × {activeItem.originalHeight} px
                        </span>
                        <button
                          type="button"
                          onClick={() => syncDimensionsToItem(activeItem)}
                          className={`font-medium cursor-pointer ${
                            isMono ? 'text-white hover:underline' : 'text-brand hover:underline'
                          }`}
                        >
                          Use original
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Mode body: Percentage */}
                {resizeMode === 'percent' && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-4 gap-1.5">
                      {[25, 50, 75, 100].map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setPercent(val)}
                          className={`min-h-[38px] rounded-lg border text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                            percent === val ? activeTabBtn : inactiveTabBtn
                          }`}
                        >
                          {val}%
                        </button>
                      ))}
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className={mutedText}>Scale factor</span>
                        <span className={`font-semibold ${strongText}`}>{percent}%</span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={200}
                        step={5}
                        value={percent}
                        onChange={(e) => setPercent(Number(e.target.value))}
                        aria-label="Resize percentage"
                        className="w-full accent-brand cursor-pointer"
                      />
                    </div>
                    {activeItem && (
                      <p className={`text-[11px] tabular-nums ${mutedText}`}>
                        Target: {Math.max(1, Math.round(activeItem.originalWidth * (percent / 100)))} ×{' '}
                        {Math.max(1, Math.round(activeItem.originalHeight * (percent / 100)))} px
                      </p>
                    )}
                  </div>
                )}

                {/* Mode body: Presets */}
                {resizeMode === 'presets' && (
                  <div className="grid grid-cols-2 gap-1.5 max-h-[220px] overflow-y-auto pr-0.5 pt-1">
                    {RESIZE_PRESETS.map((preset) => {
                      const active = selectedPresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectPreset(preset.id)}
                          className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? isMono
                                ? 'bg-white text-black border-white'
                                : isLight
                                  ? 'bg-brand/10 border-brand text-slate-900'
                                  : 'bg-brand/15 border-brand text-white'
                              : isLight
                                ? 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                                : 'bg-white/[0.02] border-white/10 hover:bg-white/[0.06] text-zinc-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-semibold truncate">
                              {preset.name}
                            </span>
                          </div>
                          <p
                            className={`text-[10px] tabular-nums mt-0.5 ${
                              active && isMono ? 'text-zinc-700' : mutedText
                            }`}
                          >
                            {preset.width > 0
                              ? `${preset.width}×${preset.height}`
                              : 'Keep source size'}{' '}
                            · {preset.ratioLabel}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Fit / Fill / Stretch when ratio may differ */}
                {showFitSelector && (
                  <div className={`pt-2 border-t ${dividerClass} space-y-1.5`}>
                    <span className={`block text-[11px] font-medium ${mutedText}`}>
                      Framing
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'contain', label: 'Fit' },
                          { id: 'cover', label: 'Fill Crop' },
                          { id: 'stretch', label: 'Stretch' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setFitMode(opt.id)}
                          className={`min-h-[34px] rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                            fitMode === opt.id ? activeTabBtn : inactiveTabBtn
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className={`h-px w-full ${isLight ? 'bg-slate-200' : 'bg-white/10'}`} />

              {/* 2. Output Format */}
              <div className="space-y-2.5">
                <h4 className={`text-xs font-semibold uppercase tracking-wider ${strongText}`}>
                  Output Format
                </h4>
                <div className="grid grid-cols-2 gap-1.5">
                  {FORMAT_OPTIONS.map((opt) => {
                    const supported =
                      opt.mime === 'image/jpeg'
                        ? capabilities.jpeg
                        : opt.mime === 'image/png'
                          ? capabilities.png
                          : opt.mime === 'image/webp'
                            ? capabilities.webp
                            : capabilities.avif;
                    const active = format === opt.mime;
                    return (
                      <button
                        key={opt.mime}
                        type="button"
                        disabled={!supported}
                        onClick={() => setFormat(opt.mime)}
                        title={
                          supported
                            ? opt.note
                            : `${opt.label} encoding is not supported by this browser.`
                        }
                        className={`text-left px-3 py-2.5 rounded-lg border transition-colors ${
                          !supported
                            ? 'opacity-45 cursor-not-allowed border-dashed'
                            : 'cursor-pointer'
                        } ${
                          active
                            ? activeTabBtn
                            : isLight
                              ? 'border-slate-200 bg-white hover:bg-slate-50 text-slate-900'
                              : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.06] text-zinc-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold">{opt.label}</span>
                          {active && <Check size={12} />}
                        </div>
                        <span
                          className={`block text-[10px] mt-0.5 ${
                            active
                              ? isLight
                                ? 'text-slate-300'
                                : 'text-zinc-600'
                              : mutedText
                          }`}
                        >
                          {supported ? opt.note : 'Browser unsupported'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Compression Quality */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <h4 className={`text-xs font-semibold uppercase tracking-wider ${strongText}`}>
                    Quality
                  </h4>
                  <span className={`font-semibold ${strongText}`}>
                    {isLossless ? 'Lossless' : `${quality}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={quality}
                  disabled={isLossless}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  aria-label="Compression quality"
                  className={`w-full accent-brand ${
                    isLossless ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                />
                <p className={`text-[11px] ${mutedText}`}>
                  {isLossless
                    ? 'PNG is lossless. Resize dimensions or switch to WebP/JPEG to shrink file size further.'
                    : quality >= 85
                      ? 'High fidelity for portraits, products, and portfolio uploads.'
                      : quality >= 65
                        ? 'Balanced size and clarity for websites and social sharing.'
                        : 'Strong compression for thumbnails and fast-loading previews.'}
                </p>
              </div>
            </div>

            {/* Action / Download Footer */}
            <div className={`p-4 sm:p-5 border-t ${dividerClass} space-y-2.5`}>
              {isBatchRunning && (
                <div className="space-y-1.5 pb-1">
                  <div className={`flex items-center justify-between text-[11px] tabular-nums ${mutedText}`}>
                    <span>Processing batch…</span>
                    <span>
                      {batchDone} / {batchTotal}
                    </span>
                  </div>
                  <div className={`h-1.5 w-full rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-white/10'}`}>
                    <div
                      className={`h-full transition-all duration-150 ${isMono ? 'bg-white' : 'bg-brand'}`}
                      style={{
                        width: `${batchTotal > 0 ? Math.round((batchDone / batchTotal) * 100) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={!activeItem?.optimizedBlob || activeItem.status === 'processing' || isBatchRunning}
                onClick={handleDownloadActive}
                className={`w-full min-h-[44px] px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${primaryBtn}`}
              >
                <Download size={15} />
                <span>
                  Download Current
                  {activeItem?.optimizedSize ? ` (${formatBytes(activeItem.optimizedSize)})` : ''}
                </span>
              </button>

              {items.length > 1 && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isBatchRunning || isZipping}
                    onClick={handleOptimizeAll}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${controlSurface}`}
                  >
                    <RefreshCw size={13} className={isBatchRunning ? 'animate-spin' : ''} />
                    <span>Optimize All</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBatchRunning || isZipping}
                    onClick={handleDownloadAllZip}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${controlSurface}`}
                  >
                    <Archive size={13} />
                    <span>{isZipping ? 'Packing…' : `All (${items.length}) ZIP`}</span>
                  </button>
                </div>
              )}

              {downloadFeedback && (
                <p
                  role="status"
                  className={`text-[11px] text-center font-medium ${
                    isLight ? 'text-emerald-700' : 'text-emerald-400'
                  }`}
                >
                  {downloadFeedback}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default PhotoResizer;
