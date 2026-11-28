import sacredWeddingRitualsImg from '../assets/images/gallery_sacred_wedding_rituals_1795795124168.webp';
import guwahatiPreweddingImg from '../assets/images/gallery_guwahati_prewedding_1795795122548.webp';
import bridalChadarEntryImg from '../assets/images/gallery_bridal_chadar_entry_1795795125673.webp';
import { GalleryItem } from '../types';

export const LOCAL_GALLERY_ASSETS = {
  sacredWeddingRituals: sacredWeddingRitualsImg,
  guwahatiPrewedding: guwahatiPreweddingImg,
  bridalChadarEntry: bridalChadarEntryImg,
};

/**
 * Known Google Drive file IDs that are restricted/private and return an HTML login
 * page instead of an image. Mapping them directly to bundled WebP assets guarantees
 * zero broken photos even when older records are hydrated from Firestore or localStorage.
 */
const BROKEN_DRIVE_ID_REPLACEMENTS: Record<string, string> = {
  '10-HoXkMa_X3axop53ogpiPEyDv_w3Nbn': sacredWeddingRitualsImg,
  '1NDzHguseCZyHVR57bnsOwtdu8kuZTa9n': guwahatiPreweddingImg,
  '1NZ5KZgS7OnNAlh-2LK73Z5vFxQEXqHBF': bridalChadarEntryImg,
};

/**
 * Canonical width tiers matching server-side cache keys (480 / 800 / 1400).
 * Quantizing prevents cache fragmentation across varying device pixel ratios.
 */
export const quantizeImageWidth = (width: number): 480 | 800 | 1400 => {
  if (!Number.isFinite(width) || width <= 0) return 800;
  if (width <= 560) return 480;
  if (width <= 1040) return 800;
  return 1400;
};

/**
 * Extracts a clean Google Drive file ID from any Drive or lh3 URL format,
 * cleanly stripping any trailing sizing parameters (=w600, =s1000-rw, etc.).
 */
export const getDriveFileId = (url: string): string | null => {
  if (!url || typeof url !== 'string') return null;

  // Match lh3.googleusercontent.com/d/{id} or /u/0/d/{id} (stopping before =, /, &, #, ?)
  let match = url.match(/lh3\.googleusercontent\.com\/(?:u\/\d+\/)?d\/([^/&#?=]+)/);
  if (match && match[1]) return match[1];

  // Match drive.google.com/thumbnail?id={id} or drive.google.com/uc?id={id} or open?id={id}
  match = url.match(/(?:drive|docs)\.google\.com\/(?:thumbnail|uc|open)[^#]*[?&]id=([^/&#?=]+)/);
  if (match && match[1]) return match[1];

  // Match drive.google.com/file/d/{id}
  match = url.match(/drive\.google\.com\/(?:u\/\d+\/)?file\/d\/([^/&#?=]+)/);
  if (match && match[1]) return match[1];

  return null;
};

/**
 * Resolves known broken Google Drive URLs to bundled local WebP assets,
 * repairs protocol-relative or Dropbox share links, and normalizes Drive URLs.
 */
export const resolveGalleryImageUrl = (url: string): string => {
  if (!url || typeof url !== 'string') return url;
  let trimmed = url.trim();
  if (!trimmed) return trimmed;

  // Normalize protocol-relative URLs
  if (trimmed.startsWith('//')) {
    trimmed = `https:${trimmed}`;
  }

  // Normalize Dropbox share links to direct raw media links
  if (trimmed.includes('dropbox.com/') && trimmed.includes('dl=0')) {
    trimmed = trimmed.replace('dl=0', 'raw=1');
  }

  const fileId = getDriveFileId(trimmed);
  if (fileId) {
    if (BROKEN_DRIVE_ID_REPLACEMENTS[fileId]) {
      return BROKEN_DRIVE_ID_REPLACEMENTS[fileId];
    }
    return `https://lh3.googleusercontent.com/d/${fileId}`;
  }

  return trimmed;
};

/**
 * Generates an ordered list of fast, resilient image URLs for a given source.
 * Routes Google Drive and external third-party hosts through the caching/WebP-optimizing
 * `/api/image-proxy` endpoint first (with canonical width tiers), with automatic direct
 * CDN fallbacks if ever needed.
 */
export const getImageFallbackChain = (rawUrl: string, width = 800): string[] => {
  if (!rawUrl || typeof rawUrl !== 'string') return [];
  const resolved = resolveGalleryImageUrl(rawUrl);
  if (!resolved) return [];

  // Local bundled asset, data URI, blob URI, or already-proxied path — single direct hit
  if (
    resolved.startsWith('/') ||
    resolved.startsWith('data:') ||
    resolved.startsWith('blob:') ||
    !resolved.startsWith('http')
  ) {
    return [resolved];
  }

  const w = quantizeImageWidth(width);
  const fileId = getDriveFileId(resolved);
  if (fileId) {
    if (BROKEN_DRIVE_ID_REPLACEMENTS[fileId]) {
      return [BROKEN_DRIVE_ID_REPLACEMENTS[fileId]];
    }
    return [
      `/api/image-proxy?driveId=${encodeURIComponent(fileId)}&w=${w}`,
      `https://lh3.googleusercontent.com/d/${fileId}=w${w}-rw`,
      `https://drive.google.com/thumbnail?id=${fileId}&sz=w${w}`,
      `https://lh3.googleusercontent.com/d/${fileId}`,
    ];
  }

  // YouTube thumbnails: direct CDN first with hqdefault + proxy fallback
  if (resolved.includes('img.youtube.com/vi/')) {
    const chain = [resolved];
    if (resolved.includes('maxresdefault.jpg')) {
      chain.push(resolved.replace('maxresdefault.jpg', 'hqdefault.jpg'));
    }
    chain.push(`/api/image-proxy?url=${encodeURIComponent(resolved)}&w=${w}`);
    return chain;
  }

  // Unsplash CDN: optimized WebP directly with proxy fallback
  if (resolved.includes('images.unsplash.com')) {
    try {
      const urlObj = new URL(resolved);
      urlObj.searchParams.set('w', String(w));
      urlObj.searchParams.set('auto', 'format');
      urlObj.searchParams.set('q', '80');
      const optimized = urlObj.toString();
      return [
        optimized,
        `/api/image-proxy?url=${encodeURIComponent(optimized)}&w=${w}`,
        resolved,
      ];
    } catch {
      return [resolved, `/api/image-proxy?url=${encodeURIComponent(resolved)}&w=${w}`];
    }
  }

  // External third-party image hosts (Pinterest, WordPress, Google thumbnails, etc.)
  // Serve via same-origin caching + WebP-optimizing proxy first to avoid hotlink blocks & huge raw files
  return [
    `/api/image-proxy?url=${encodeURIComponent(resolved)}&w=${w}`,
    resolved,
  ];
};

/**
 * Builds a cache-aligned responsive srcSet string using canonical server widths (480 / 800 / 1400).
 */
export const getResponsiveSrcSet = (rawUrl: string, maxWidth = 800): string | undefined => {
  const resolved = resolveGalleryImageUrl(rawUrl);
  if (!resolved || !resolved.startsWith('http')) return undefined;

  const fileId = getDriveFileId(resolved);
  if (fileId && !BROKEN_DRIVE_ID_REPLACEMENTS[fileId]) {
    const encodedId = encodeURIComponent(fileId);
    if (maxWidth <= 800) {
      return `/api/image-proxy?driveId=${encodedId}&w=480 480w, /api/image-proxy?driveId=${encodedId}&w=800 800w`;
    }
    return `/api/image-proxy?driveId=${encodedId}&w=800 800w, /api/image-proxy?driveId=${encodedId}&w=1400 1400w`;
  }

  // External URLs proxied through server optimizer also benefit from 480w / 800w responsive tiers
  if (!resolved.includes('img.youtube.com') && !resolved.includes('images.unsplash.com')) {
    const encodedUrl = encodeURIComponent(resolved);
    if (maxWidth <= 800) {
      return `/api/image-proxy?url=${encodedUrl}&w=480 480w, /api/image-proxy?url=${encodedUrl}&w=800 800w`;
    }
    return `/api/image-proxy?url=${encodedUrl}&w=800 800w, /api/image-proxy?url=${encodedUrl}&w=1400 1400w`;
  }

  return undefined;
};

// Track already-prewarmed URL keys per session so we never issue duplicate prewarm calls
const prewarmedSessionKeys = new Set<string>();

/**
 * Sends a lightweight background prewarm request to the server so gallery images
 * are already fetched, WebP-optimized, and cached in RAM/disk before the user scrolls to them.
 */
export const prewarmGalleryImages = (items: Array<{ imageUrl?: string }>, width: 480 | 800 | 1400 = 800): void => {
  if (typeof window === 'undefined' || !Array.isArray(items) || items.length === 0) return;

  const payload: Array<{ driveId?: string; url?: string; w: number }> = [];
  for (const item of items) {
    if (!item?.imageUrl) continue;
    const resolved = resolveGalleryImageUrl(item.imageUrl);
    if (!resolved || !resolved.startsWith('http')) continue;

    const fileId = getDriveFileId(resolved);
    if (fileId && !BROKEN_DRIVE_ID_REPLACEMENTS[fileId]) {
      const key = `d:${fileId}:${width}`;
      if (!prewarmedSessionKeys.has(key)) {
        prewarmedSessionKeys.add(key);
        payload.push({ driveId: fileId, w: width });
      }
    } else if (!resolved.includes('img.youtube.com')) {
      const key = `u:${resolved}:${width}`;
      if (!prewarmedSessionKeys.has(key)) {
        prewarmedSessionKeys.add(key);
        payload.push({ url: resolved, w: width });
      }
    }
    if (payload.length >= 60) break;
  }

  if (payload.length === 0) return;

  fetch('/api/image-proxy/prewarm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: payload }),
    keepalive: true,
  }).catch(() => {
    // Silent background optimization — never interrupts UI
  });
};

/**
 * Normalizes an array of GalleryItem objects hydrated from Firestore or localStorage,
 * ensuring every image URL is clean and broken Drive IDs are repaired automatically.
 */
export const normalizeGalleryItems = (items: GalleryItem[]): GalleryItem[] => {
  if (!Array.isArray(items)) return [];
  return items.map((item) => ({
    ...item,
    imageUrl: resolveGalleryImageUrl(item.imageUrl),
  }));
};

/**
 * Normalizes an array of Instagram posts hydrated from Firestore, API, or localStorage,
 * repairing known restricted Drive links automatically.
 */
export const normalizeInstagramPosts = <T extends { imageUrl?: string; permalink?: string }>(
  posts: T[]
): T[] => {
  if (!Array.isArray(posts)) return [];
  return posts.map((post) => ({
    ...post,
    imageUrl: post.imageUrl ? resolveGalleryImageUrl(post.imageUrl) : post.imageUrl,
    permalink: post.permalink || 'https://www.instagram.com/mpanjiyar1',
  }));
};
