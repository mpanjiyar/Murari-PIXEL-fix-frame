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
 * Generates an ordered list of fast, CDN-backed fallback image URLs for a given source.
 * Prioritizes WebP resizing on Google CDN, falling back to Google Drive's thumbnail API
 * and standard JPEG endpoints before declaring failure.
 */
export const getImageFallbackChain = (rawUrl: string, width = 640): string[] => {
  if (!rawUrl || typeof rawUrl !== 'string') return [];
  const resolved = resolveGalleryImageUrl(rawUrl);

  // Local bundled asset, data URI, or blob URI — single direct hit
  if (
    resolved.startsWith('/') ||
    resolved.startsWith('data:') ||
    resolved.startsWith('blob:') ||
    !resolved.includes('http')
  ) {
    return [resolved];
  }

  const fileId = getDriveFileId(resolved);
  if (fileId) {
    if (BROKEN_DRIVE_ID_REPLACEMENTS[fileId]) {
      return [BROKEN_DRIVE_ID_REPLACEMENTS[fileId]];
    }
    return [
      `https://lh3.googleusercontent.com/d/${fileId}=w${width}-rw`,
      `https://drive.google.com/thumbnail?id=${fileId}&sz=w${width}`,
      `https://lh3.googleusercontent.com/d/${fileId}=w${width}`,
      `https://lh3.googleusercontent.com/d/${fileId}`,
    ];
  }

  // Unsplash optimization if an external Unsplash URL exists in user data
  if (resolved.includes('images.unsplash.com')) {
    try {
      const urlObj = new URL(resolved);
      urlObj.searchParams.set('w', String(width));
      urlObj.searchParams.set('auto', 'format');
      urlObj.searchParams.set('q', '80');
      const optimized = urlObj.toString();
      return optimized === resolved ? [resolved] : [optimized, resolved];
    } catch {
      return [resolved];
    }
  }

  // YouTube maxres fallback
  if (resolved.includes('maxresdefault.jpg')) {
    return [resolved, resolved.replace('maxresdefault.jpg', 'hqdefault.jpg')];
  }

  return [resolved];
};

/**
 * Builds a responsive srcSet string for primary CDN URLs only (attempt === 0).
 */
export const getResponsiveSrcSet = (rawUrl: string, maxWidth = 960): string | undefined => {
  const resolved = resolveGalleryImageUrl(rawUrl);
  const fileId = getDriveFileId(resolved);
  if (fileId && !BROKEN_DRIVE_ID_REPLACEMENTS[fileId]) {
    if (maxWidth <= 720) {
      return `https://lh3.googleusercontent.com/d/${fileId}=w400-rw 400w, https://lh3.googleusercontent.com/d/${fileId}=w640-rw 640w, https://lh3.googleusercontent.com/d/${fileId}=w900-rw 900w`;
    }
    return `https://lh3.googleusercontent.com/d/${fileId}=w800-rw 800w, https://lh3.googleusercontent.com/d/${fileId}=w1200-rw 1200w, https://lh3.googleusercontent.com/d/${fileId}=w1600-rw 1600w`;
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
