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
