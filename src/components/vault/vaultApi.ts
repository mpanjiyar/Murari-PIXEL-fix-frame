export interface VaultApiResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  rawText: string;
  networkError: boolean;
  errorMessage: string;
  code?: string;
  retryAfterSec?: number;
  needsPageReload?: boolean;
}

export interface VaultRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  token?: string | null;
  privateToken?: string | null;
  body?: unknown;
  timeoutMs?: number;
  retry?: boolean;
  signal?: AbortSignal;
  passive?: boolean;
  headers?: Record<string, string>;
}

export function extractVaultErrorMessage(value: unknown, fallback = ''): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || fallback;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
    if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
    if (obj.error && typeof obj.error === 'object') {
      const nested = extractVaultErrorMessage(obj.error, '');
      if (nested) return nested;
    }
    if (typeof obj.code === 'string' && obj.code.trim()) {
      return `Unable to complete request (${obj.code.trim()}). Please retry.`;
    }
  }
  return fallback;
}

function parseJsonSafely(rawText: string): any | null {
  const trimmed = rawText.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function looksLikeSessionGateHtml(response: Response, data: any, rawText: string): boolean {
  if (data) return false;
  const snippet = rawText.slice(0, 400);
  if (response.redirected) return true;
  if (typeof response.url === 'string' && /__cookie_check/i.test(response.url)) return true;
  if (/__cookie_check/i.test(snippet)) return true;
  if (response.ok && /^\s*(<!doctype\s+html|<html[\s>])/i.test(snippet)) return true;
  return false;
}

function looksLikeTransientGateway(status: number, data: any, rawText: string): boolean {
  if (data) return false;
  if ([502, 503, 504, 520, 521, 522, 524].includes(status)) return true;
  if (status === 500 && /warmup|starting|bad gateway|service unavailable|html/i.test(rawText.slice(0, 240))) {
    return true;
  }
  return false;
}

async function warmUpVaultProxy(signal?: AbortSignal): Promise<void> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const onAbort = () => controller.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    try {
      await fetch('/api/vault/health', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  } catch {
    // non-fatal warmup
  }
}

export async function vaultRequest<T = any>(
  url: string,
  options: VaultRequestOptions = {}
): Promise<VaultApiResult<T>> {
  const {
    method = 'GET',
    token,
    privateToken,
    body,
    timeoutMs = 20000,
    retry = true,
    signal,
    passive = false,
    headers: extraHeaders
  } = options;

  const delays = retry ? [0, 300, 900] : [0];
  let lastResult: VaultApiResult<T> | null = null;
  let lastNetworkError = false;

  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt] > 0) {
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
    if (signal?.aborted) {
      return { ok: false, status: 0, data: null, rawText: '', networkError: true, errorMessage: 'Request cancelled.' };
    }
    if (attempt === 1 && !url.includes('/api/vault/health')) {
      await warmUpVaultProxy(signal);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });

    const useSimplePost = attempt >= 1 && method === 'POST' && body !== undefined && !token && !privateToken;
    const headers: Record<string, string> = useSimplePost
      ? { 'Content-Type': 'text/plain;charset=UTF-8' }
      : { Accept: 'application/json' };
    if (!useSimplePost && body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (privateToken) {
      headers['x-private-folder-token'] = privateToken;
      headers['x-secret-vault-token'] = privateToken;
    }
    if (passive) headers['x-vault-passive'] = '1';
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) {
        if (v !== undefined) headers[k] = v;
      }
    }

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: attempt === 2 ? 'same-origin' : 'include',
        cache: 'no-store',
        signal: controller.signal
      });

      const rawText = await response.text().catch(() => '');
      const data = parseJsonSafely(rawText) as T | null;
      const isSessionGate = looksLikeSessionGateHtml(response, data, rawText);
      const parsedErrorText = extractVaultErrorMessage((data as any)?.message || (data as any)?.error, '');
      const retryAfterSec = typeof (data as any)?.retryAfterSec === 'number' ? (data as any).retryAfterSec : undefined;
      const code = typeof (data as any)?.code === 'string' ? (data as any).code : undefined;

      const errorMessage =
        parsedErrorText ||
        (isSessionGate
          ? 'Your browser session needs a quick refresh. Reload this page and try again.'
          : response.ok
            ? data
              ? ''
              : 'Received an unexpected server response. Please refresh and retry.'
            : response.status === 401
              ? 'Authentication required.'
              : response.status === 404
                ? 'Vault endpoint could not be reached. Please refresh the page and try again.'
                : response.status === 429
                  ? 'Too many attempts. Please wait briefly and try again.'
                  : response.status >= 500
                    ? 'Vault service is temporarily unavailable. Please retry.'
                    : 'Request could not be completed. Please try again.');

      const result: VaultApiResult<T> = {
        ok: response.ok && Boolean(data),
        status: response.status,
        data,
        rawText,
        networkError: false,
        errorMessage,
        ...(code ? { code } : {}),
        ...(retryAfterSec !== undefined ? { retryAfterSec } : {}),
        ...(isSessionGate ? { needsPageReload: true } : {})
      };
      lastResult = result;

      if (data || (!isSessionGate && !looksLikeTransientGateway(response.status, data, rawText))) {
        return result;
      }
    } catch {
      if (signal?.aborted) {
        return { ok: false, status: 0, data: null, rawText: '', networkError: true, errorMessage: 'Request cancelled.' };
      }
      lastNetworkError = true;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
  }

  if (lastResult) return lastResult;
  return {
    ok: false,
    status: 0,
    data: null,
    rawText: '',
    networkError: lastNetworkError,
    errorMessage:
      typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'You are offline. Changes will sync once your connection returns.'
        : 'Unable to reach the Vault server right now. Please try again.'
  };
}

/**
 * Progress-tracked upload using XMLHttpRequest with cancellation support.
 */
export function uploadVaultFileWithProgress(
  url: string,
  payload: Record<string, unknown>,
  options: {
    token: string;
    privateToken?: string | null;
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  }
): Promise<VaultApiResult<any>> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('Authorization', `Bearer ${options.token}`);
    if (options.privateToken) {
      xhr.setRequestHeader('x-private-folder-token', options.privateToken);
      xhr.setRequestHeader('x-secret-vault-token', options.privateToken);
    }

    const onAbort = () => xhr.abort();
    if (options.signal) {
      if (options.signal.aborted) {
        resolve({ ok: false, status: 0, data: null, rawText: '', networkError: true, errorMessage: 'Upload cancelled.' });
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && options.onProgress) {
        options.onProgress(Math.min(98, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    const cleanup = () => {
      if (options.signal) options.signal.removeEventListener('abort', onAbort);
    };

    xhr.onload = () => {
      cleanup();
      const rawText = xhr.responseText || '';
      const data = parseJsonSafely(rawText);
      const ok = xhr.status >= 200 && xhr.status < 300 && Boolean(data?.success);
      if (ok && options.onProgress) options.onProgress(100);
      resolve({
        ok,
        status: xhr.status,
        data,
        rawText,
        networkError: false,
        code: typeof data?.code === 'string' ? data.code : undefined,
        errorMessage: ok ? '' : extractVaultErrorMessage(data?.message || data?.error, 'Upload failed. Please retry.')
      });
    };

    xhr.onerror = () => {
      cleanup();
      resolve({
        ok: false,
        status: 0,
        data: null,
        rawText: '',
        networkError: true,
        errorMessage:
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'You are offline. Reconnect and retry the upload.'
            : 'Network interruption during upload. Please retry.'
      });
    };

    xhr.onabort = () => {
      cleanup();
      resolve({ ok: false, status: 0, data: null, rawText: '', networkError: true, errorMessage: 'Upload cancelled.' });
    };

    xhr.send(JSON.stringify(payload));
  });
}

const CHUNK_THRESHOLD_BYTES = 2.5 * 1024 * 1024;
const UPLOAD_CHUNK_SIZE_BYTES = 2 * 1024 * 1024;
const CHECKSUM_MAX_BYTES = 25 * 1024 * 1024;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = str.indexOf(',');
      resolve(commaIdx >= 0 ? str.slice(commaIdx + 1) : str);
    };
    reader.onerror = () => reject(new Error('Could not read file data.'));
    reader.readAsDataURL(blob);
  });
}

async function computeFileSha256Hex(file: File): Promise<string | undefined> {
  if (file.size > CHECKSUM_MAX_BYTES) return undefined;
  if (typeof crypto === 'undefined' || !crypto.subtle) return undefined;
  try {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  } catch {
    return undefined;
  }
}

/**
 * Reliable upload helper:
 * - Files <= 2.5 MB use single-request XHR upload with progress.
 * - Larger files use chunked init -> chunk (2 MB binary chunks) -> complete so
 *   serverless/proxy body limits cannot break uploads.
 * - Always sends persistent clientRequestId so retries never create duplicates.
 */
export async function uploadVaultFileChunked(
  apiBase: string,
  file: File,
  meta: {
    name?: string;
    description?: string;
    folder?: string;
    duplicateMode?: string;
    clientRequestId: string;
  },
  options: {
    token: string;
    privateToken?: string | null;
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  }
): Promise<VaultApiResult<any>> {
  const expectedChecksum = await computeFileSha256Hex(file);
  if (options.signal?.aborted) {
    return { ok: false, status: 0, data: null, rawText: '', networkError: true, errorMessage: 'Upload cancelled.' };
  }

  if (file.size <= CHUNK_THRESHOLD_BYTES) {
    const base64Data = await blobToBase64(file);
    if (options.signal?.aborted) {
      return { ok: false, status: 0, data: null, rawText: '', networkError: true, errorMessage: 'Upload cancelled.' };
    }
    return uploadVaultFileWithProgress(
      `${apiBase}/upload`,
      {
        name: meta.name || file.name,
        fileName: file.name,
        description: meta.description || '',
        folder: meta.folder,
        mimeType: file.type || 'application/octet-stream',
        base64Data,
        duplicateMode: meta.duplicateMode,
        clientRequestId: meta.clientRequestId,
        ...(expectedChecksum ? { expectedChecksum } : {})
      },
      options
    );
  }

  const totalChunks = Math.max(1, Math.ceil(file.size / UPLOAD_CHUNK_SIZE_BYTES));
  const initRes = await vaultRequest<{ success: boolean; uploadId?: string; alreadyCompleted?: boolean; item?: any; revision?: number; replaced?: boolean; skipped?: boolean }>(
    `${apiBase}/upload/init`,
    {
      method: 'POST',
      token: options.token,
      privateToken: options.privateToken,
      signal: options.signal,
      headers: { 'x-client-request-id': meta.clientRequestId },
      body: {
        name: meta.name || file.name,
        fileName: file.name,
        description: meta.description || '',
        folder: meta.folder,
        mimeType: file.type || 'application/octet-stream',
        totalSize: file.size,
        totalChunks,
        duplicateMode: meta.duplicateMode,
        clientRequestId: meta.clientRequestId,
        ...(expectedChecksum ? { expectedChecksum } : {})
      }
    }
  );

  if (!initRes.ok) return initRes;
  if (initRes.data?.alreadyCompleted && initRes.data?.item) {
    options.onProgress?.(100);
    return initRes;
  }
  const uploadId = initRes.data?.uploadId;
  if (!uploadId) {
    return { ok: false, status: 500, data: null, rawText: '', networkError: false, errorMessage: 'Server did not return an upload ID.' };
  }

  const cancelRemote = () => {
    void vaultRequest(`${apiBase}/upload/${encodeURIComponent(uploadId)}`, {
      method: 'DELETE',
      token: options.token,
      privateToken: options.privateToken,
      retry: false
    }).catch(() => {});
  };

  for (let idx = 0; idx < totalChunks; idx++) {
    if (options.signal?.aborted) {
      cancelRemote();
      return { ok: false, status: 0, data: null, rawText: '', networkError: true, errorMessage: 'Upload cancelled.' };
    }
    const start = idx * UPLOAD_CHUNK_SIZE_BYTES;
    const end = Math.min(file.size, start + UPLOAD_CHUNK_SIZE_BYTES);
    const chunkBase64 = await blobToBase64(file.slice(start, end));

    let chunkOk = false;
    let lastChunkRes: VaultApiResult<any> | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, attempt * 600));
      }
      if (options.signal?.aborted) {
        cancelRemote();
        return { ok: false, status: 0, data: null, rawText: '', networkError: true, errorMessage: 'Upload cancelled.' };
      }
      const res = await vaultRequest(`${apiBase}/upload/chunk`, {
        method: 'POST',
        token: options.token,
        privateToken: options.privateToken,
        signal: options.signal,
        retry: false,
        timeoutMs: 30000,
        body: { uploadId, chunkIndex: idx, base64Data: chunkBase64 }
      });
      lastChunkRes = res;
      if (res.ok) {
        chunkOk = true;
        break;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        break;
      }
    }

    if (!chunkOk) {
      cancelRemote();
      return lastChunkRes || { ok: false, status: 0, data: null, rawText: '', networkError: true, errorMessage: 'Failed to upload file chunk.' };
    }
    options.onProgress?.(Math.min(95, Math.round(((idx + 1) / totalChunks) * 94)));
  }

  const completeRes = await vaultRequest(`${apiBase}/upload/complete`, {
    method: 'POST',
    token: options.token,
    privateToken: options.privateToken,
    signal: options.signal,
    timeoutMs: 45000,
    headers: { 'x-client-request-id': meta.clientRequestId },
    body: {
      uploadId,
      clientRequestId: meta.clientRequestId,
      ...(expectedChecksum ? { expectedChecksum } : {})
    }
  });
  if (completeRes.ok && completeRes.data?.success) {
    options.onProgress?.(100);
  }
  return completeRes;
}

export async function fetchVaultBlob(
  url: string,
  token: string,
  privateToken?: string | null
): Promise<{ ok: boolean; blob: Blob | null; status: number; contentType: string; checksum: string | null }> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (privateToken) {
    headers['x-private-folder-token'] = privateToken;
    headers['x-secret-vault-token'] = privateToken;
  }
  const response = await fetch(url, {
    method: 'GET',
    headers,
    credentials: 'include',
    cache: 'no-store'
  });
  if (!response.ok) {
    return { ok: false, blob: null, status: response.status, contentType: '', checksum: null };
  }
  const blob = await response.blob();
  return {
    ok: true,
    blob,
    status: response.status,
    contentType: response.headers.get('content-type') || blob.type || 'application/octet-stream',
    checksum: response.headers.get('x-vault-checksum')
  };
}
