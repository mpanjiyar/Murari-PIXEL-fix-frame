import React from 'react';

const RELOAD_STORAGE_KEY = 'tv_chunk_reload_guard';
const RELOAD_COOLDOWN_MS = 30_000;

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /loading chunk [\w-]+ failed/i,
  /loading css chunk [\w-]+ failed/i,
  /unable to preload css/i,
  /expected a javascript-or-wasm module script/i,
  /unexpected token ['"]?<['"]/i,
  /mime type/i,
];

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const message =
    err instanceof Error
      ? `${err.name}: ${err.message}`
      : typeof err === 'string'
        ? err
        : String(err);
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

/**
 * Triggers at most ONE cache-busting reload per cooldown window when a stale
 * deployment hash causes a dynamic import to fail. Prevents infinite reload loops.
 */
export function attemptOneTimeChunkReload(reason?: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = sessionStorage.getItem(RELOAD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { ts?: number; path?: string };
      if (parsed?.ts && Date.now() - parsed.ts < RELOAD_COOLDOWN_MS) {
        return false;
      }
    }
    sessionStorage.setItem(
      RELOAD_STORAGE_KEY,
      JSON.stringify({ ts: Date.now(), path: window.location.pathname, reason: reason || 'chunk' })
    );
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears the reload guard once the app boots cleanly so future deploys can
 * also recover gracefully.
 */
export function clearChunkReloadGuard(): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = sessionStorage.getItem(RELOAD_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { ts?: number };
    if (parsed?.ts && Date.now() - parsed.ts > RELOAD_COOLDOWN_MS) {
      sessionStorage.removeItem(RELOAD_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in private mode
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retries a dynamic ES module import with short exponential backoff.
 * On persistent stale-chunk failures (e.g. right after a deploy), performs
 * a single guarded reload so users transparently get the latest bundle.
 */
export async function retryDynamicImport<T>(
  importer: () => Promise<T>,
  chunkName = 'module',
  maxRetries = 2
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const mod = await importer();
      return mod;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        const delay = attempt === 0 ? 350 : 900;
        await sleep(delay);
      }
    }
  }

  if (isChunkLoadError(lastError)) {
    const reloading = attemptOneTimeChunkReload(chunkName);
    if (reloading) {
      // Hold promise pending briefly while the browser reloads to avoid flashing an error UI
      return new Promise<T>(() => {});
    }
  }

  throw lastError;
}

/**
 * Drop-in replacement for React.lazy with automatic retry and stale-chunk recovery.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  chunkName = 'lazy-component'
): React.LazyExoticComponent<T> {
  return React.lazy(() => retryDynamicImport(importer, chunkName));
}
