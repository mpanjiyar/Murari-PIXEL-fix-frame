export interface VaultApiResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  rawText: string;
  networkError: boolean;
  errorMessage: string;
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
}

export function extractVaultErrorMessage(value: unknown, fallback = ''): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || fallback;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim()) {
      return obj.message.trim();
    }
    if (typeof obj.error === 'string' && obj.error.trim()) {
      return obj.error.trim();
    }
    if (obj.error && typeof obj.error === 'object') {
      const nested = extractVaultErrorMessage(obj.error, '');
      if (nested) return nested;
    }
    if (typeof obj.code === 'string' && obj.code.trim()) {
      return `Server error (${obj.code.trim()}). Please try again.`;
    }
  }
  return fallback;
}

function parseJsonSafely(rawText: string): any | null {
  const trimmed = rawText.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return null;
  }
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
    // Non-fatal warmup probe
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
    signal
  } = options;

  const delays = retry ? [0, 250, 750] : [0];
  let lastResult: VaultApiResult<T> | null = null;
  let lastNetworkError = false;

  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt] > 0) {
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
    if (signal?.aborted) {
      return {
        ok: false,
        status: 0,
        data: null,
        rawText: '',
        networkError: true,
        errorMessage: 'Request cancelled.'
      };
    }

    // Warm up proxy/container before retrying a failed or redirected request
    if (attempt === 1 && !url.includes('/api/vault/health')) {
      await warmUpVaultProxy(signal);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (signal) {
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    // On retry for unauthenticated POST (e.g. login), use preflight-free text/plain JSON for strict mobile proxies/webviews
    const useSimplePreflightFreePost =
      attempt >= 1 && method === 'POST' && body !== undefined && !token && !privateToken;

    const headers: Record<string, string> = useSimplePreflightFreePost
      ? { 'Content-Type': 'text/plain;charset=UTF-8' }
      : { Accept: 'application/json' };

    if (!useSimplePreflightFreePost && body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (privateToken) {
      headers['x-private-folder-token'] = privateToken;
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

      const parsedErrorText = extractVaultErrorMessage((data as any)?.error, '');
      const errorMessage =
        parsedErrorText ||
        (isSessionGate
          ? "This device's browser session needs a quick refresh before signing in. Tap Refresh Page and try again."
          : response.ok
            ? data
              ? ''
              : 'Received an unexpected server response. Please refresh the page and try again.'
            : response.status === 401
              ? 'Authentication required.'
              : response.status >= 500
                ? 'Server error. Please try again.'
                : 'Request failed. Please try again.');

      const result: VaultApiResult<T> = {
        ok: response.ok && Boolean(data),
        status: response.status,
        data,
        rawText,
        networkError: false,
        errorMessage,
        ...(isSessionGate ? { needsPageReload: true } : {})
      };
      lastResult = result;

      if (data || (!isSessionGate && !looksLikeTransientGateway(response.status, data, rawText))) {
        return result;
      }
    } catch (err: any) {
      if (signal?.aborted) {
        return {
          ok: false,
          status: 0,
          data: null,
          rawText: '',
          networkError: true,
          errorMessage: 'Request cancelled.'
        };
      }
      lastNetworkError = true;
    } finally {
      clearTimeout(timer);
      if (signal) {
        signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  if (lastResult) {
    return lastResult;
  }

  return {
    ok: false,
    status: 0,
    data: null,
    rawText: '',
    networkError: lastNetworkError,
    errorMessage:
      typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'You appear to be offline. Check your connection and try again.'
        : 'Unable to reach the Vault server right now. Please try again.'
  };
}

export async function fetchVaultBlob(
  url: string,
  token: string,
  privateToken?: string | null
): Promise<{ ok: boolean; blob: Blob | null; status: number; contentType: string }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`
  };
  if (privateToken) {
    headers['x-private-folder-token'] = privateToken;
  }
  const response = await fetch(url, {
    method: 'GET',
    headers,
    credentials: 'include',
    cache: 'no-store'
  });
  if (!response.ok) {
    return { ok: false, blob: null, status: response.status, contentType: '' };
  }
  const blob = await response.blob();
  return {
    ok: true,
    blob,
    status: response.status,
    contentType: response.headers.get('content-type') || blob.type || 'application/octet-stream'
  };
}
