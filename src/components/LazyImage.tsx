import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { RefreshCw, Image as ImageIcon } from 'lucide-react';
import {
  getImageFallbackChain,
  getResponsiveSrcSet,
} from '../utils/galleryImageResolver';

interface LazyImageProps {
  src: string;
  alt: string;
  lowResSrc?: string;
  className?: string;
  placeholderClassName?: string;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
  id?: string;
  onError?: () => void;
  onLoad?: (dims: { naturalWidth: number; naturalHeight: number }) => void;
  style?: React.CSSProperties;
  isThumbnail?: boolean;
  priority?: boolean;
  /** When true, loads immediately without waiting for viewport intersection */
  eagerLoad?: boolean;
  targetWidth?: number;
  sizes?: string;
}

// Track successfully decoded URLs across renders so revisiting or filtering has zero flash
const globalLoadedImageCache = new Set<string>();

// Max time to wait on a single URL before advancing automatically to the next fallback
const ATTEMPT_STALL_TIMEOUT_MS = 5000;
const SHARED_OBSERVER_ROOT_MARGIN = '1400px 0px';

// Single shared module-level IntersectionObserver (eliminates creating 100s of observers for large galleries)
let sharedObserver: IntersectionObserver | null = null;
const observedCallbacks = new WeakMap<Element, () => void>();

function observeElementOnce(el: Element, onVisible: () => void): () => void {
  if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
    onVisible();
    return () => {};
  }

  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.intersectionRatio > 0) {
            const cb = observedCallbacks.get(entry.target);
            if (cb) {
              observedCallbacks.delete(entry.target);
              sharedObserver?.unobserve(entry.target);
              cb();
            }
          }
        }
      },
      {
        rootMargin: SHARED_OBSERVER_ROOT_MARGIN,
        threshold: 0.01,
      }
    );
  }

  observedCallbacks.set(el, onVisible);
  sharedObserver.observe(el);

  return () => {
    observedCallbacks.delete(el);
    sharedObserver?.unobserve(el);
  };
}

export const LazyImage: React.FC<LazyImageProps> = React.memo(
  ({
    src,
    alt,
    className = '',
    placeholderClassName = '',
    referrerPolicy = 'no-referrer',
    id,
    onError,
    onLoad,
    style,
    isThumbnail = true,
    priority = false,
    eagerLoad = false,
    targetWidth,
    sizes,
  }) => {
    const resolvedWidth = targetWidth ?? (isThumbnail ? 800 : 1400);

    const fallbackChain = useMemo(
      () => getImageFallbackChain(src, resolvedWidth),
      [src, resolvedWidth]
    );

    const primarySrc = fallbackChain[0] || src;
    const srcSetString = useMemo(
      () => (isThumbnail ? getResponsiveSrcSet(src, 800) : getResponsiveSrcSet(src, 1400)),
      [src, isThumbnail]
    );

    const isInitiallyCached = Boolean(
      primarySrc &&
        (globalLoadedImageCache.has(src) ||
          globalLoadedImageCache.has(primarySrc) ||
          primarySrc.startsWith('data:') ||
          primarySrc.startsWith('blob:'))
    );

    const shouldLoadImmediately = priority || eagerLoad || isInitiallyCached || !src;

    const [attempt, setAttempt] = useState(0);
    const [isInView, setIsInView] = useState(shouldLoadImmediately);
    const [isLoaded, setIsLoaded] = useState(isInitiallyCached);
    const [hasError, setHasError] = useState(!primarySrc);
    const [retryNonce, setRetryNonce] = useState(0);

    const autoRetriedRef = useRef(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);

    const currentSrc = fallbackChain[attempt] || primarySrc;

    // Reset cleanly when src or target width changes
    useEffect(() => {
      autoRetriedRef.current = false;
      const nextPrimary = fallbackChain[0] || src;
      const cached = Boolean(
        nextPrimary &&
          (globalLoadedImageCache.has(src) ||
            globalLoadedImageCache.has(nextPrimary) ||
            nextPrimary.startsWith('data:') ||
            nextPrimary.startsWith('blob:'))
      );
      setAttempt(0);
      setHasError(!nextPrimary);
      setIsLoaded(cached);
      if (priority || eagerLoad || cached || !nextPrimary) {
        setIsInView(true);
      }
    }, [src, fallbackChain, priority, eagerLoad]);

    // Shared wide-lookahead IntersectionObserver for offscreen images when not in eagerLoad mode
    useEffect(() => {
      if (isInView) return;

      const el = containerRef.current;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight + 1400 && rect.bottom > -1400) {
        setIsInView(true);
        return;
      }

      return observeElementOnce(el, () => {
        setIsInView(true);
      });
    }, [isInView, src]);

    const markLoaded = useCallback(
      (img: HTMLImageElement) => {
        globalLoadedImageCache.add(src);
        if (currentSrc) globalLoadedImageCache.add(currentSrc);
        setIsLoaded(true);
        setHasError(false);
        onLoad?.({
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
        });
      },
      [src, currentSrc, onLoad]
    );

    const advanceOrFail = useCallback(() => {
      setAttempt((prev) => {
        if (prev + 1 < fallbackChain.length) {
          return prev + 1;
        }
        // Perform one silent background retry for transient network hiccups before showing fallback UI
        if (!autoRetriedRef.current && fallbackChain.length > 0) {
          autoRetriedRef.current = true;
          window.setTimeout(() => {
            setHasError(false);
            setIsLoaded(false);
            setAttempt(0);
            setRetryNonce((n) => n + 1);
          }, 1200);
          return prev;
        }
        setHasError(true);
        setIsLoaded(true);
        onError?.();
        return prev;
      });
    }, [fallbackChain.length, onError]);

    // Callback ref catches already-complete cached images synchronously on mount with zero flash
    const handleImgRef = useCallback(
      (node: HTMLImageElement | null) => {
        imgRef.current = node;
        if (node && node.complete && node.naturalWidth > 0) {
          markLoaded(node);
        }
      },
      [markLoaded]
    );

    // Secondary sync check on attempt/src change
    useEffect(() => {
      if (!isInView || isLoaded || hasError) return;
      const imgEl = imgRef.current;
      if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
        markLoaded(imgEl);
      }
    }, [isInView, isLoaded, hasError, currentSrc, attempt, markLoaded]);

    // Fast stall watchdog: automatically advance if an upstream host hangs
    useEffect(() => {
      if (!isInView || isLoaded || hasError || !currentSrc) return;
      if (currentSrc.startsWith('data:') || currentSrc.startsWith('blob:')) return;

      const timer = window.setTimeout(() => {
        const imgEl = imgRef.current;
        if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
          markLoaded(imgEl);
        } else {
          advanceOrFail();
        }
      }, ATTEMPT_STALL_TIMEOUT_MS);

      return () => window.clearTimeout(timer);
    }, [isInView, isLoaded, hasError, currentSrc, attempt, retryNonce, markLoaded, advanceOrFail]);

    const handleLoad = useCallback(
      (e: React.SyntheticEvent<HTMLImageElement>) => {
        const img = e.currentTarget;
        if (img.naturalWidth === 0) {
          advanceOrFail();
          return;
        }
        markLoaded(img);
      },
      [advanceOrFail, markLoaded]
    );

    const handleImageError = useCallback(() => {
      advanceOrFail();
    }, [advanceOrFail]);

    const handleManualRetry = useCallback((e: React.MouseEvent) => {
      e.stopPropagation();
      autoRetriedRef.current = false;
      setHasError(false);
      setIsLoaded(false);
      setAttempt(0);
      setIsInView(true);
      setRetryNonce((n) => n + 1);
    }, []);

    // Apply cache-aligned srcSet on primary attempt only
    const activeSrcSet = attempt === 0 ? srcSetString : undefined;
    const resolvedSizes = activeSrcSet
      ? sizes ||
        (isThumbnail
          ? '(max-width: 480px) 96vw, (max-width: 768px) 48vw, (max-width: 1280px) 32vw, 24vw'
          : '(max-width: 768px) 100vw, 1200px')
      : undefined;

    return (
      <div
        ref={containerRef}
        id={id}
        className={`relative overflow-hidden w-full h-full bg-slate-200/50 dark:bg-zinc-900 ${placeholderClassName}`}
      >
        {/* Lightweight compositor-only shimmer placeholder while decoding */}
        {!isLoaded && !hasError && (
          <div
            aria-hidden="true"
            className="absolute inset-0 z-0 gallery-shimmer bg-gradient-to-br from-slate-200/80 via-slate-100/70 to-slate-200/80 dark:from-zinc-900 dark:via-zinc-800/80 dark:to-zinc-900 pointer-events-none"
          />
        )}

        {hasError ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 p-4 text-center bg-gradient-to-br from-slate-100 to-slate-200/80 dark:from-zinc-900 dark:to-zinc-950 select-none">
            <div className="w-10 h-10 rounded-full bg-black/5 dark:bg-white/5 flex items-center justify-center text-slate-400 dark:text-zinc-500">
              <ImageIcon size={18} />
            </div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
              Preview unavailable
            </span>
            <button
              type="button"
              onClick={handleManualRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-zinc-700 hover:border-brand hover:text-brand transition-colors cursor-pointer"
            >
              <RefreshCw size={11} />
              <span>Retry</span>
            </button>
          </div>
        ) : (
          isInView &&
          currentSrc && (
            <img
              ref={handleImgRef}
              key={`${currentSrc}-${attempt}-${retryNonce}`}
              src={currentSrc}
              srcSet={activeSrcSet}
              sizes={resolvedSizes}
              alt={alt}
              decoding="async"
              loading={priority || eagerLoad ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : 'auto'}
              referrerPolicy={referrerPolicy}
              onLoad={handleLoad}
              onError={handleImageError}
              style={style}
              className={`absolute inset-0 w-full h-full ${
                className.includes('object-') ? '' : 'object-cover'
              } ${className} transition-opacity duration-150 ease-out ${
                isLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )
        )}
      </div>
    );
  }
);

LazyImage.displayName = 'LazyImage';
