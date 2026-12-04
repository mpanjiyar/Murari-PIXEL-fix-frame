export interface VaultApiResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  rawText: string;
  networkError: boolean;
  errorMessage: string;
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

function looksLikeTransientGateway(status: number, data: any, rawText: string): boolean {
  if (data) return false;
  if ([502, 503, 504, 520, 521, 522, 524].includes(status)) return true;
  if (status === 500 && /warmup|starting|bad gateway|service unavailable|html/i.test(rawText.slice(0, 240))) {
    return true;
  }
  return false;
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

  const delays = retry ? [0, 600, 1400] : [0];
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

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (signal) {
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const headers: Record<string, string> = {
      Accept: 'application/json'
    };
    if (body !== undefined) {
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
        credentials: attempt === 1 ? 'same-origin' : 'include',
        cache: 'no-store',
        signal: controller.signal
      });

      const rawText = await response.text().catch(() => '');
      const data = parseJsonSafely(rawText) as T | null;

      const errorMessage =
        (data as any)?.error ||
        (response.ok
          ? ''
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
        errorMessage
      };
      lastResult = result;

      if (data || !looksLikeTransientGateway(response.status, data, rawText)) {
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
