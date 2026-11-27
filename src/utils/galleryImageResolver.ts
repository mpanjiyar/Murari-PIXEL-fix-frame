import sacredWeddingRitualsImg from '../assets/images/gallery_sacred_wedding_rituals_1795795124168.jpg';
import guwahatiPreweddingImg from '../assets/images/gallery_guwahati_prewedding_1795795122548.jpg';
import bridalChadarEntryImg from '../assets/images/gallery_bridal_chadar_entry_1795795125673.jpg';
import { GalleryItem } from '../types';

export const LOCAL_GALLERY_ASSETS = {
  sacredWeddingRituals: sacredWeddingRitualsImg,
  guwahatiPrewedding: guwahatiPreweddingImg,
  bridalChadarEntry: bridalChadarEntryImg,
};

/**
 * Known Google Drive file IDs that are restricted/private and return an HTML login
 * page instead of an image. Mapping them directly to bundled high-res assets guarantees
 * zero broken photos even when older records are hydrated from Firestore or localStorage.
 */
const BROKEN_DRIVE_ID_REPLACEMENTS: Record<string, string> = {
  '10-HoXkMa_X3axop53ogpiPEyDv_w3Nbn': sacredWeddingRitualsImg,
  '1NDzHguseCZyHVR57bnsOwtdu8kuZTa9n': guwahatiPreweddingImg,
  '1NZ5KZgS7OnNAlh-2LK73Z5vFxQEXqHBF': bridalChadarEntryImg,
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
  match = url.match(/drive\.google\.com\/file\/d\/([^/&#?=]+)/);
  if (match && match[1]) return match[1];

  return null;
};

/**
 * Resolves known broken Google Drive URLs to bundled local assets, and normalizes
 * standard Drive share links to clean direct image URLs.
 */
export const resolveGalleryImageUrl = (url: string): string => {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  const fileId = getDriveFileId(trimmed);
  if (fileId) {
    if (BROKEN_DRIVE_ID_REPLACEMENTS[fileId]) {
      return BROKEN_DRIVE_ID_REPLACEMENTS[fileId];
    }
    return `https://lh3.googleusercontent.com/d/${fileId}`;
  }
  return trimmed;
};

const clampWidth = (width: number): number => {
  if (!Number.isFinite(width)) return 720;
  return Math.min(Math.max(Math.round(width), 320), 1600);
};

/**
 * Generates an ordered list of fast, resilient image URLs for a given source.
 * Uses the same-origin caching `/api/image-proxy` endpoint first for Google Drive
 * and external third-party hosts (eliminating browser 429 rate-limits, hotlink/Referer
 * blocks, and CORS issues), with automatic direct CDN fallbacks.
 */
export const getImageFallbackChain = (rawUrl: string, width = 720): string[] => {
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

  const w = clampWidth(width);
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

  // YouTube thumbnails: direct CDN first with hqdefault fallback
  if (resolved.includes('img.youtube.com/vi/')) {
    const chain = [resolved];
    if (resolved.includes('maxresdefault.jpg')) {
      chain.push(resolved.replace('maxresdefault.jpg', 'hqdefault.jpg'));
    }
    chain.push(`/api/image-proxy?url=${encodeURIComponent(resolved)}`);
    return chain;
  }

  // Unsplash optimization with proxy fallback
  if (resolved.includes('images.unsplash.com')) {
    try {
      const urlObj = new URL(resolved);
      urlObj.searchParams.set('w', String(w));
      urlObj.searchParams.set('auto', 'format');
      urlObj.searchParams.set('q', '80');
      const optimized = urlObj.toString();
      return [
        optimized,
        `/api/image-proxy?url=${encodeURIComponent(optimized)}`,
        resolved,
      ];
    } catch {
      return [resolved, `/api/image-proxy?url=${encodeURIComponent(resolved)}`];
    }
  }

  // External third-party image hosts (Pinterest, WordPress blogs, Google thumbnails, etc.)
  // Serve via same-origin caching proxy first to avoid hotlink/Referer blocks, falling back to direct URL
  return [
    `/api/image-proxy?url=${encodeURIComponent(resolved)}`,
    resolved,
  ];
};

/**
 * Builds a responsive srcSet string for primary proxied Drive URLs only (attempt === 0).
 */
export const getResponsiveSrcSet = (rawUrl: string, maxWidth = 960): string | undefined => {
  const resolved = resolveGalleryImageUrl(rawUrl);
  const fileId = getDriveFileId(resolved);
  if (fileId && !BROKEN_DRIVE_ID_REPLACEMENTS[fileId]) {
    const encodedId = encodeURIComponent(fileId);
    if (maxWidth <= 720) {
      return `/api/image-proxy?driveId=${encodedId}&w=440 440w, /api/image-proxy?driveId=${encodedId}&w=720 720w, /api/image-proxy?driveId=${encodedId}&w=960 960w`;
    }
    return `/api/image-proxy?driveId=${encodedId}&w=800 800w, /api/image-proxy?driveId=${encodedId}&w=1200 1200w, /api/image-proxy?driveId=${encodedId}&w=1600 1600w`;
  }
  return undefined;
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
