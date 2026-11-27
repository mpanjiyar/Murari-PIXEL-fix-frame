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
  targetWidth?: number;
  sizes?: string;
}

// Track successfully decoded URLs across renders so revisiting or filtering has zero flash
const globalLoadedImageCache = new Set<string>();

// Max time to wait on a single URL before advancing to the next fallback candidate
const ATTEMPT_STALL_TIMEOUT_MS = 8000;
const INTERSECTION_LOOKAHEAD_PX = 350;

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
    targetWidth,
    sizes,
  }) => {
    const resolvedWidth = targetWidth ?? (isThumbnail ? 720 : 1400);

    const fallbackChain = useMemo(
      () => getImageFallbackChain(src, resolvedWidth),
      [src, resolvedWidth]
    );

    const primarySrc = fallbackChain[0] || src;
    const srcSetString = useMemo(
      () => (isThumbnail ? getResponsiveSrcSet(src, 720) : getResponsiveSrcSet(src, 1600)),
      [src, isThumbnail]
    );

    const isInitiallyCached = Boolean(
      primarySrc &&
        (globalLoadedImageCache.has(src) ||
          globalLoadedImageCache.has(primarySrc) ||
          primarySrc.startsWith('data:') ||
          primarySrc.startsWith('blob:'))
    );

    const [attempt, setAttempt] = useState(0);
    const [isInView, setIsInView] = useState(priority || isInitiallyCached || !src);
    const [isLoaded, setIsLoaded] = useState(isInitiallyCached);
    const [hasError, setHasError] = useState(!primarySrc);
    const [retryNonce, setRetryNonce] = useState(0);

    const containerRef = useRef<HTMLDivElement>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);

    const currentSrc = fallbackChain[attempt] || primarySrc;

    // Reset cleanly when src or target width changes
    useEffect(() => {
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
      if (priority || cached || !nextPrimary) {
        setIsInView(true);
      }
    }, [src, fallbackChain, priority]);

    // IntersectionObserver defers offscreen image rendering until approaching the viewport
    useEffect(() => {
      if (isInView) return;

      if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
        setIsInView(true);
        return;
      }

      const el = containerRef.current;
      if (!el) return;

      // Immediately reveal if already within lookahead range on mount
      const rect = el.getBoundingClientRect();
      if (
        rect.top < window.innerHeight + INTERSECTION_LOOKAHEAD_PX &&
        rect.bottom > -INTERSECTION_LOOKAHEAD_PX
      ) {
        setIsInView(true);
        return;
      }

      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting || entry.intersectionRatio > 0) {
              setIsInView(true);
              observer.unobserve(el);
              observer.disconnect();
              break;
            }
          }
        },
        {
          rootMargin: `${INTERSECTION_LOOKAHEAD_PX}px 0px`,
          threshold: 0.01,
        }
      );

      observer.observe(el);
      return () => {
        observer.unobserve(el);
        observer.disconnect();
      };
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
        setHasError(true);
        setIsLoaded(true);
        onError?.();
        return prev;
      });
    }, [fallbackChain.length, onError]);

    // Callback ref catches already-complete cached images immediately on mount without waiting a frame
    const handleImgRef = useCallback(
      (node: HTMLImageElement | null) => {
        imgRef.current = node;
        if (node && node.complete && node.naturalWidth > 0) {
          markLoaded(node);
        }
      },
      [markLoaded]
    );

    // Secondary sync check on attempt/src change in case browser finished decoding synchronously
    useEffect(() => {
      if (!isInView || isLoaded || hasError) return;
      const imgEl = imgRef.current;
      if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
        markLoaded(imgEl);
      }
    }, [isInView, isLoaded, hasError, currentSrc, attempt, markLoaded]);

    // Stall watchdog: if an upstream host hangs silently, advance automatically to the next fallback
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
      setHasError(false);
      setIsLoaded(false);
      setAttempt(0);
      setIsInView(true);
      setRetryNonce((n) => n + 1);
    }, []);

    // Only apply srcSet on primary attempt so fallbacks switch endpoints cleanly
    const activeSrcSet = attempt === 0 ? srcSetString : undefined;
    const resolvedSizes = activeSrcSet
      ? sizes ||
        (isThumbnail
          ? '(max-width: 480px) 100vw, (max-width: 768px) 50vw, (max-width: 1280px) 33vw, 25vw'
          : '(max-width: 768px) 100vw, 1200px')
      : undefined;

    return (
      <div
        ref={containerRef}
        id={id}
        className={`relative overflow-hidden w-full h-full bg-slate-200/50 dark:bg-zinc-900 ${placeholderClassName}`}
      >
        {/* Lightweight compositor-only shimmer placeholder while image decodes */}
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-zinc-700 hover:border-[#FF5500] hover:text-[#FF5500] transition-colors cursor-pointer"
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
              loading={priority ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : 'auto'}
              referrerPolicy={referrerPolicy}
              onLoad={handleLoad}
              onError={handleImageError}
              style={style}
              className={`absolute inset-0 w-full h-full ${
                className.includes('object-') ? '' : 'object-cover'
              } ${className} transition-opacity duration-200 ease-out ${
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
