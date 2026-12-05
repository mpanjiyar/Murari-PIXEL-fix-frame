import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Lock,
  Unlock,
  KeyRound,
  FileText,
  Upload,
  Plus,
  Search,
  Download,
  Trash2,
  Edit,
  ExternalLink,
  ShieldCheck,
  RefreshCw,
  FolderOpen,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  HardDrive,
  Copy,
  Clock,
  Sparkles,
  Link as LinkIcon,
  X,
  Check,
  Eye,
  Activity,
  Layers,
  Mail
} from 'lucide-react';
import {
  VaultItem,
  VaultLink,
  createClientRequestId,
  publishVaultBroadcast,
  subscribeVaultBroadcast
} from './vault/vaultTypes';
import { extractVaultErrorMessage } from './vault/vaultApi';

interface AdminVaultManagerProps {
  adminKey?: string;
  currentTheme?: 'normal' | 'mono' | 'light';
}

const VAULT_CATEGORIES = [
  'All',
  'Repair Notes',
  'Drivers & Utilities',
  'System Manuals',
  'Licenses & Invoices',
  'Credentials & Keys',
  'General'
];

const ADMIN_VAULT_INACTIVITY_MS = 5 * 60 * 1000;

function sanitizeAdminPasswordInput(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .replace(/\u00A0/g, ' ')
    .normalize('NFC')
    .trim();
}

function formatAdminCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const ADMIN_INVALID_PASSWORD_TEXT = 'Incorrect Password. Please Try Again.';

async function parseAdminJson(res: Response): Promise<{ data: any; rawText: string }> {
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return { data: null, rawText };
  }
  try {
    return { data: JSON.parse(trimmed), rawText };
  } catch {
    return { data: null, rawText };
  }
}

async function safeAdminFetch(
  url: string,
  init: RequestInit = {},
  retryWarmup = true
): Promise<{ res: Response; data: any; rawText: string; needsPageReload?: boolean }> {
  const attemptDelays = retryWarmup ? [0, 600, 1400] : [0];
  let lastError: any = null;
  let lastResult: { res: Response; data: any; rawText: string; needsPageReload?: boolean } | null = null;

  for (let i = 0; i < attemptDelays.length; i++) {
    if (attemptDelays[i] > 0) {
      await new Promise((r) => setTimeout(r, attemptDelays[i]));
    }
    if (i === 1 && !url.includes('/api/vault/health')) {
      try {
        await fetch('/api/vault/health', { method: 'GET', credentials: 'include', cache: 'no-store' });
      } catch {
        // non-fatal warmup
      }
    }
    const creds: RequestCredentials = i === 2 ? 'same-origin' : 'include';
    const baseHeaders = (init.headers || {}) as Record<string, string>;
    const hasAuthHeader = Boolean(baseHeaders.Authorization || baseHeaders.authorization || baseHeaders['x-private-folder-token']);
    const useSimplePost = i >= 1 && (init.method || 'GET').toUpperCase() === 'POST' && Boolean(init.body) && !hasAuthHeader;
    const headers = useSimplePost ? { 'Content-Type': 'text/plain;charset=UTF-8' } : init.headers;
    try {
      const res = await fetch(url, {
        ...init,
        headers,
        credentials: creds,
        cache: 'no-store'
      });
      const parsed = await parseAdminJson(res);
      const snippet = parsed.rawText.slice(0, 400);
      const isSessionGate =
        !parsed.data &&
        (res.redirected ||
          /__cookie_check/i.test(res.url || '') ||
          /__cookie_check/i.test(snippet) ||
          (res.ok && /^\s*(<!doctype\s+html|<html[\s>])/i.test(snippet)));
      lastResult = { res, ...parsed, ...(isSessionGate ? { needsPageReload: true } : {}) };
      const looksLikeTransientProxy =
        !parsed.data &&
        (isSessionGate ||
          res.status === 500 ||
          res.status === 502 ||
          res.status === 503 ||
          res.status === 504 ||
          res.status === 520 ||
          res.status === 521 ||
          res.status === 522 ||
          res.status === 524 ||
          /warmup|bad gateway|service unavailable|starting/i.test(parsed.rawText.slice(0, 200)));
      if (parsed.data || !looksLikeTransientProxy) {
        return lastResult;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      lastError = err;
    }
  }

  if (lastResult) return lastResult;
  throw lastError || new Error('Network error');
}

function upsertAdminVaultItem(list: VaultItem[], incoming: VaultItem): VaultItem[] {
  const idx = list.findIndex((it) => it.id === incoming.id);
  if (idx === -1) return [incoming, ...list];
  const next = [...list];
  next[idx] = incoming;
  return next;
}

export const AdminVaultManager: React.FC<AdminVaultManagerProps> = ({
  adminKey,
  currentTheme = 'normal'
}) => {
  const [items, setItems] = useState<VaultItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [stats, setStats] = useState<any>(null);

  // Modals & Editors
  const [activeModal, setActiveModal] = useState<'none' | 'edit_doc' | 'create_doc' | 'upload_file' | 'change_password' | 'manage_access'>('none');
  const [editingItem, setEditingItem] = useState<VaultItem | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<VaultItem | null>(null);

  // Doc form state
  const [docName, setDocName] = useState('');
  const [docDescription, setDocDescription] = useState('');
  const [docCategory, setDocCategory] = useState('Repair Notes');
  const [docContent, setDocContent] = useState('');
  const [docLinks, setDocLinks] = useState<VaultLink[]>([]);
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Upload file state
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadBase64, setUploadBase64] = useState<string | null>(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploadCat, setUploadCat] = useState('Drivers & Utilities');
  const [isUploading, setIsUploading] = useState(false);

  // Strict in-memory Vault Bearer token (never persisted in storage)
  const [vaultToken, setVaultToken] = useState<string | null>(null);
  const vaultTokenRef = useRef<string | null>(null);
  const [vaultUnlockInput, setVaultUnlockInput] = useState('');
  const vaultUnlockInputRef = useRef<HTMLInputElement | null>(null);
  const [showAdminVaultPassword, setShowAdminVaultPassword] = useState(false);
  const [vaultUnlockError, setVaultUnlockError] = useState<string | null>(null);
  const [isUnlockingVault, setIsUnlockingVault] = useState(false);
  const [adminResetAvailable, setAdminResetAvailable] = useState(false);
  const [showAdminKeyReset, setShowAdminKeyReset] = useState(false);
  const [resetAdminKeyInput, setResetAdminKeyInput] = useState('');
  const [resetNewVaultPw, setResetNewVaultPw] = useState('');
  const [resetConfirmVaultPw, setResetConfirmVaultPw] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);
  const [isResettingVaultPw, setIsResettingVaultPw] = useState(false);
  const [resetVaultPwError, setResetVaultPwError] = useState<string | null>(null);
  const [liveSyncStatus, setLiveSyncStatus] = useState<'connected' | 'connecting' | 'offline'>('offline');
  const [remainingSeconds, setRemainingSeconds] = useState<number>(Math.round(ADMIN_VAULT_INACTIVITY_MS / 1000));
  const deadlineRef = useRef<number>(0);
  const lastPingRef = useRef<number>(0);
  const isPingingRef = useRef<boolean>(false);
  const adminTabIdRef = useRef<string>(createClientRequestId('admin_tab'));
  const adminRevisionRef = useRef<number>(0);
  const itemsCountRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    safeAdminFetch('/api/vault/auth-status', { method: 'GET' }, false)
      .then(({ res, data }) => {
        if (!active || !res.ok || !data?.success) return;
        setAdminResetAvailable(Boolean(data.adminResetAvailable));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    vaultTokenRef.current = vaultToken;
  }, [vaultToken]);

  useEffect(() => {
    itemsCountRef.current = items.length;
  }, [items.length]);

  // Password change state
  const [currentVaultPassword, setCurrentVaultPassword] = useState('');
  const [newVaultPassword, setNewVaultPassword] = useState('');
  const [confirmVaultPassword, setConfirmVaultPassword] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // Recovery email state
  const [recoveryEmail, setRecoveryEmail] = useState('Mpanjiyar100@gmail.com');
  const [newRecoveryEmailInput, setNewRecoveryEmailInput] = useState('');
  const [isUpdatingRecoveryEmail, setIsUpdatingRecoveryEmail] = useState(false);

  // Headers (strictly Bearer session token from freshest ref)
  const getHeaders = useCallback(() => {
    const activeToken = vaultTokenRef.current || vaultToken;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (activeToken) {
      headers['Authorization'] = `Bearer ${activeToken}`;
    }
    return headers;
  }, [vaultToken]);

  const handleLockAdminVault = useCallback((reason?: string) => {
    const activeToken = vaultTokenRef.current;
    vaultTokenRef.current = null;
    deadlineRef.current = 0;
    if (activeToken) {
      fetch('/api/vault/lock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`
        },
        body: JSON.stringify({ token: activeToken }),
        keepalive: true
      }).catch(() => {});
    }
    setVaultToken(null);
    setItems([]);
    setStats(null);
    setLiveSyncStatus('offline');
    setActiveModal('none');
    setRemainingSeconds(Math.round(ADMIN_VAULT_INACTIVITY_MS / 1000));
    if (reason) {
      setVaultUnlockError(reason);
    }
  }, []);

  const pingAdminSession = useCallback(async (force = false) => {
    const activeToken = vaultTokenRef.current;
    if (!activeToken || isPingingRef.current) return;
    const now = Date.now();
    if (!force && now - lastPingRef.current < 25000) return;

    isPingingRef.current = true;
    lastPingRef.current = now;
    try {
      const { res, data } = await safeAdminFetch(
        '/api/vault/session/ping',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`
          }
        },
        false
      );
      if (res.status === 401 && data?.code === 'VAULT_AUTH_REQUIRED') {
        handleLockAdminVault('Vault session expired. Please enter the Vault password again.');
        return;
      }
      if (data?.success && typeof data.expiresIn === 'number') {
        if (typeof data.token === 'string' && data.token) {
          vaultTokenRef.current = data.token;
        }
        const nextDeadline = Date.now() + data.expiresIn * 1000;
        deadlineRef.current = nextDeadline;
        setRemainingSeconds(Math.max(0, Math.ceil(data.expiresIn)));
      }
    } catch {
      // Keep local countdown running smoothly on transient hiccups
    } finally {
      isPingingRef.current = false;
    }
  }, [handleLockAdminVault]);

  const handleUnlockAdminVault = async (e: React.FormEvent) => {
    e.preventDefault();
    const domPw = vaultUnlockInputRef.current?.value;
    const rawPw = typeof domPw === 'string' && domPw.length > 0 ? domPw : vaultUnlockInput;
    const cleanedPassword = sanitizeAdminPasswordInput(rawPw);
    if (!cleanedPassword) {
      setVaultUnlockError('Please enter your Vault password.');
      return;
    }
    setIsUnlockingVault(true);
    setVaultUnlockError(null);
    try {
      const { res, data, needsPageReload } = await safeAdminFetch(
        '/api/vault/auth',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: cleanedPassword })
        },
        true
      );
      if (needsPageReload) {
        setVaultUnlockError("This device's browser session needs a quick refresh before signing in. Please reload the page and try again.");
        return;
      }
      if (!data) {
        setVaultUnlockError('Unable to reach the Vault server right now. Please refresh the page and try again.');
        return;
      }
      if (res.status === 401 && (data.code === 'INVALID_VAULT_PASSWORD' || data.error === ADMIN_INVALID_PASSWORD_TEXT)) {
        setVaultUnlockError(ADMIN_INVALID_PASSWORD_TEXT);
        return;
      }
      if (!res.ok || !data.success || !data.token) {
        setVaultUnlockError(
          extractVaultErrorMessage(data.error, 'Unable to unlock Vault right now. Please refresh the page and try again.')
        );
        return;
      }
      if (Array.isArray(data.items)) {
        itemsCountRef.current = data.items.length;
        setItems(data.items);
      }
      if (typeof data.revision === 'number') {
        adminRevisionRef.current = data.revision;
      }
      const ttlSeconds = typeof data.expiresIn === 'number' ? data.expiresIn : Math.round(ADMIN_VAULT_INACTIVITY_MS / 1000);
      deadlineRef.current = Date.now() + ttlSeconds * 1000;
      lastPingRef.current = Date.now();
      setRemainingSeconds(ttlSeconds);
      setLiveSyncStatus('connected');
      vaultTokenRef.current = data.token;
      setVaultToken(data.token);
      setVaultUnlockInput('');
    } catch {
      setVaultUnlockError('Unable to reach the Vault server right now. Please try again.');
    } finally {
      setIsUnlockingVault(false);
    }
  };

  const handleAdminVaultReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedKey = sanitizeAdminPasswordInput(resetAdminKeyInput);
    const cleanedNew = sanitizeAdminPasswordInput(resetNewVaultPw);
    const cleanedConfirm = sanitizeAdminPasswordInput(resetConfirmVaultPw);

    if (!cleanedKey) {
      setResetVaultPwError('Please enter your Admin Key.');
      return;
    }
    if (cleanedNew.length < 8) {
      setResetVaultPwError('New password must be at least 8 characters long.');
      return;
    }
    if (cleanedNew !== cleanedConfirm) {
      setResetVaultPwError('New passwords do not match.');
      return;
    }

    setIsResettingVaultPw(true);
    setResetVaultPwError(null);
    try {
      const { res, data } = await safeAdminFetch(
        '/api/vault/admin-reset-password',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            adminKey: cleanedKey,
            target: 'vault',
            newPassword: cleanedNew
          })
        },
        true
      );
      if (!res.ok || !data?.success || !data?.token) {
        setResetVaultPwError(
          extractVaultErrorMessage(data?.error, 'Could not reset Vault password. Please check your Admin Key.')
        );
        return;
      }
      if (Array.isArray(data.items)) {
        itemsCountRef.current = data.items.length;
        setItems(data.items);
      }
      if (typeof data.revision === 'number') {
        adminRevisionRef.current = data.revision;
      }
      const ttlSeconds = typeof data.expiresIn === 'number' ? data.expiresIn : Math.round(ADMIN_VAULT_INACTIVITY_MS / 1000);
      deadlineRef.current = Date.now() + ttlSeconds * 1000;
      lastPingRef.current = Date.now();
      setRemainingSeconds(ttlSeconds);
      setLiveSyncStatus('connected');
      vaultTokenRef.current = data.token;
      setVaultToken(data.token);
      setShowAdminKeyReset(false);
      setResetAdminKeyInput('');
      setResetNewVaultPw('');
      setResetConfirmVaultPw('');
      setResetVaultPwError(null);
      setVaultUnlockError(null);
    } catch {
      setResetVaultPwError('Unable to reach server while resetting password. Please try again.');
    } finally {
      setIsResettingVaultPw(false);
    }
  };

  // Fetch Items & Stats strictly when authenticated with Vault token
  const fetchData = useCallback(
    async (deltaOnly = false): Promise<boolean> => {
      if (!vaultTokenRef.current) {
        setItems([]);
        setStats(null);
        setIsLoading(false);
        return false;
      }
      if (!deltaOnly) setIsLoading(true);
      try {
        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${vaultTokenRef.current}`
        };
        const shouldUseDelta = deltaOnly && adminRevisionRef.current > 0 && itemsCountRef.current > 0;
        const itemsUrl = shouldUseDelta
          ? `/api/vault/items?since=${adminRevisionRef.current}`
          : '/api/vault/items';

        const [itemsResult, statsResult, recResult] = await Promise.all([
          safeAdminFetch(itemsUrl, { headers }, !deltaOnly).catch(() => null),
          deltaOnly ? Promise.resolve(null) : safeAdminFetch('/api/vault/stats', { headers }, false).catch(() => null),
          deltaOnly ? Promise.resolve(null) : safeAdminFetch('/api/vault/recovery-info', { headers }, false).catch(() => null)
        ]);

        if (itemsResult && itemsResult.res.status === 401 && itemsResult.data?.code === 'VAULT_AUTH_REQUIRED') {
          vaultTokenRef.current = null;
          itemsCountRef.current = 0;
          setVaultToken(null);
          setItems([]);
          setStats(null);
          setVaultUnlockError('Vault session expired. Please enter the Vault password again.');
          return false;
        }

        let ok = false;
        if (itemsResult && itemsResult.res.ok && itemsResult.data?.success) {
          ok = true;
          setLiveSyncStatus('connected');
          if (typeof itemsResult.data.revision === 'number') {
            adminRevisionRef.current = itemsResult.data.revision;
          }
          if (!itemsResult.data.unchanged && Array.isArray(itemsResult.data.items)) {
            itemsCountRef.current = itemsResult.data.items.length;
            setItems(itemsResult.data.items);
          }
        }

        if (statsResult && statsResult.res.ok && statsResult.data?.success) {
          setStats(statsResult.data.stats);
        }

        if (recResult && recResult.res.ok && recResult.data?.success && recResult.data.recoveryEmail) {
          setRecoveryEmail(recResult.data.recoveryEmail);
        }
        return ok;
      } catch (e) {
        console.warn('[Admin Vault] Failed to load Vault items:', e);
        return false;
      } finally {
        if (!deltaOnly) setIsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (vaultToken) {
      void fetchData(false);
    } else {
      itemsCountRef.current = 0;
      setItems([]);
      setStats(null);
      setIsLoading(false);
    }
  }, [vaultToken, fetchData]);

  // Wall-clock digital session countdown & server-synced keepalive (5 min inactivity auto-lock)
  useEffect(() => {
    if (!vaultToken) return;
    let locked = false;
    if (!deadlineRef.current || deadlineRef.current <= Date.now()) {
      deadlineRef.current = Date.now() + ADMIN_VAULT_INACTIVITY_MS;
    }
    setRemainingSeconds(Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000)));

    const triggerTimeoutLock = () => {
      if (locked) return;
      locked = true;
      handleLockAdminVault('Vault locked automatically after 5 minutes of inactivity.');
    };

    const onActivity = () => {
      if (locked) return;
      const now = Date.now();
      if (deadlineRef.current > 0 && now >= deadlineRef.current) {
        triggerTimeoutLock();
        return;
      }
      deadlineRef.current = now + ADMIN_VAULT_INACTIVITY_MS;
      setRemainingSeconds(Math.round(ADMIN_VAULT_INACTIVITY_MS / 1000));
      void pingAdminSession(false);
    };

    const tick = setInterval(() => {
      if (locked || !deadlineRef.current) return;
      const diffMs = deadlineRef.current - Date.now();
      if (diffMs <= 0) {
        setRemainingSeconds(0);
        triggerTimeoutLock();
        return;
      }
      setRemainingSeconds(Math.ceil(diffMs / 1000));
    }, 250);

    const events: Array<keyof WindowEventMap> = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach((evt) => window.addEventListener(evt, onActivity, { passive: true }));

    return () => {
      clearInterval(tick);
      events.forEach((evt) => window.removeEventListener(evt, onActivity));
    };
  }, [vaultToken, handleLockAdminVault, pingAdminSession]);

  // Hybrid Real-Time Main Vault Synchronization (SSE primary + lightweight delta REST fallback)
  useEffect(() => {
    if (!vaultToken) {
      setLiveSyncStatus('offline');
      return;
    }

    let cancelled = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let deltaPollTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;
    let sseOpen = false;
    let consecutivePollFailures = 0;

    const cleanupStream = () => {
      sseOpen = false;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (eventSource) {
        try {
          eventSource.close();
        } catch {}
        eventSource = null;
      }
    };

    const stopDeltaPolling = () => {
      if (deltaPollTimer) {
        clearInterval(deltaPollTimer);
        deltaPollTimer = null;
      }
    };

    const startDeltaPolling = () => {
      if (deltaPollTimer || cancelled) return;
      deltaPollTimer = setInterval(async () => {
        if (cancelled || sseOpen || !vaultTokenRef.current || document.hidden) return;
        const ok = await fetchData(true);
        if (cancelled) return;
        if (ok) {
          consecutivePollFailures = 0;
          setLiveSyncStatus('connected');
        } else {
          consecutivePollFailures += 1;
          if (consecutivePollFailures >= 2) {
            setLiveSyncStatus('offline');
          }
        }
      }, 4500);
    };

    const scheduleReconnect = () => {
      if (cancelled || !vaultTokenRef.current) return;
      startDeltaPolling();
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setLiveSyncStatus('offline');
      }
      const delay = Math.min(20000, 1500 * Math.pow(2, attempt));
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        void connect(true);
      }, delay);
    };

    const connect = async (isReconnect: boolean) => {
      if (cancelled || !vaultTokenRef.current) return;
      cleanupStream();

      try {
        const { res: ticketRes, data: ticketData } = await safeAdminFetch(
          '/api/vault/stream-ticket',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${vaultTokenRef.current}`
            }
          },
          true
        );
        if (ticketRes.status === 401 || ticketRes.status === 403) {
          handleLockAdminVault('Vault session expired. Please enter the Vault password again.');
          return;
        }
        if (!ticketRes.ok || !ticketData?.success || !ticketData?.ticket) {
          scheduleReconnect();
          return;
        }
        if (cancelled) return;

        const es = new EventSource(`/api/vault/events?ticket=${encodeURIComponent(ticketData.ticket)}`, {
          withCredentials: true
        });
        eventSource = es;

        es.addEventListener('connected', () => {
          attempt = 0;
          consecutivePollFailures = 0;
          sseOpen = true;
          stopDeltaPolling();
          setLiveSyncStatus('connected');
          if (isReconnect) {
            void fetchData(true);
          }
        });

        es.addEventListener('vault:item_upsert', (ev: MessageEvent) => {
          try {
            const payload = JSON.parse(ev.data);
            if (typeof payload?.revision === 'number') adminRevisionRef.current = payload.revision;
            if (payload?.item) {
              setItems((prev) => upsertAdminVaultItem(prev, payload.item));
            }
          } catch {}
        });

        es.addEventListener('vault:item_delete', (ev: MessageEvent) => {
          try {
            const payload = JSON.parse(ev.data);
            if (typeof payload?.revision === 'number') adminRevisionRef.current = payload.revision;
            if (payload?.id) {
              setItems((prev) => prev.filter((it) => it.id !== payload.id));
            }
          } catch {}
        });

        es.addEventListener('vault:items_sync', (ev: MessageEvent) => {
          try {
            const payload = JSON.parse(ev.data);
            if (typeof payload?.revision === 'number') adminRevisionRef.current = payload.revision;
            if (Array.isArray(payload?.items)) {
              setItems(payload.items);
            }
          } catch {}
        });

        es.addEventListener('session_locked', () => {
          cleanupStream();
          stopDeltaPolling();
          handleLockAdminVault('Vault session was locked or expired.');
        });

        es.onerror = () => {
          if (cancelled) return;
          cleanupStream();
          scheduleReconnect();
        };
      } catch {
        scheduleReconnect();
      }
    };

    void connect(false);

    const onOnline = () => {
      if (!cancelled && vaultTokenRef.current) {
        attempt = 0;
        consecutivePollFailures = 0;
        void fetchData(true);
        void connect(true);
      }
    };

    const onOffline = () => {
      if (!cancelled) setLiveSyncStatus('offline');
    };

    const unsubscribeBroadcast = subscribeVaultBroadcast(adminTabIdRef.current, (msg) => {
      if (msg.scope !== 'vault' || cancelled) return;
      if (typeof msg.revision === 'number') adminRevisionRef.current = Math.max(adminRevisionRef.current, msg.revision);
      if (msg.action === 'upsert' && msg.item) {
        setItems((prev) => upsertAdminVaultItem(prev, msg.item!));
      } else if (msg.action === 'delete' && msg.id) {
        setItems((prev) => prev.filter((it) => it.id !== msg.id));
      } else if (msg.action === 'sync') {
        void fetchData(true);
      }
    });

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      cancelled = true;
      unsubscribeBroadcast();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      cleanupStream();
      stopDeltaPolling();
    };
  }, [vaultToken, fetchData, handleLockAdminVault]);

  // Format bytes
  const formatBytes = (bytes: number): string => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
  };

  const dynamicCategories = Array.from(
    new Set([
      ...VAULT_CATEGORIES,
      ...items.map((it) => it.category).filter((c): c is string => Boolean(c && c.trim()))
    ])
  );

  // Filter items
  const filteredItems = items.filter((item) => {
    const matchesCat = selectedCategory === 'All' || item.category === selectedCategory;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      item.name.toLowerCase().includes(q) ||
      (item.description && item.description.toLowerCase().includes(q)) ||
      (item.content && item.content.toLowerCase().includes(q));
    return matchesCat && matchesSearch;
  });

  // Open Create Doc
  const handleOpenCreate = () => {
    setEditingItem(null);
    setDocName('');
    setDocDescription('');
    setDocCategory('Repair Notes');
    setDocContent('');
    setDocLinks([]);
    setFeedbackMsg(null);
    setActiveModal('create_doc');
  };

  // Open Edit Doc
  const handleOpenEdit = (item: VaultItem) => {
    setEditingItem(item);
    setDocName(item.name);
    setDocDescription(item.description);
    setDocCategory(item.category || 'General');
    setDocContent(item.content || '');
    setDocLinks(item.links ? [...item.links] : []);
    setFeedbackMsg(null);
    setActiveModal('edit_doc');
  };

  // Save Doc
  const handleSaveDoc = async () => {
    if (!docName.trim()) {
      setFeedbackMsg({ type: 'error', text: 'Document name is required.' });
      return;
    }
    setIsSaving(true);
    setFeedbackMsg(null);

    try {
      const { res, data } = await safeAdminFetch(
        '/api/vault/document',
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({
            id: editingItem?.id,
            name: docName.trim(),
            description: docDescription.trim(),
            category: docCategory,
            content: docContent,
            links: docLinks,
            expectedUpdatedAt: editingItem?.updatedAt,
            clientRequestId: createClientRequestId('adm_doc')
          })
        },
        true
      );

      if (res.ok && data?.success) {
        if (typeof data.revision === 'number') adminRevisionRef.current = data.revision;
        if (data.item) {
          setItems((prev) => upsertAdminVaultItem(prev, data.item));
          publishVaultBroadcast({
            sourceId: adminTabIdRef.current,
            scope: 'vault',
            action: 'upsert',
            item: data.item,
            revision: data.revision,
            timestamp: Date.now()
          });
        }
        setFeedbackMsg({ type: 'success', text: 'Document saved successfully.' });
        setTimeout(() => {
          setActiveModal('none');
          void fetchData(false);
        }, 700);
      } else {
        setFeedbackMsg({
          type: 'error',
          text: extractVaultErrorMessage(data?.error, 'Failed to save document. Please try again.')
        });
      }
    } catch {
      setFeedbackMsg({ type: 'error', text: 'Network connection issue. Please try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  // Commit Upload
  const handleCommitUpload = async () => {
    if (!uploadFile || !uploadBase64) return;
    setIsUploading(true);
    setFeedbackMsg(null);

    try {
      const { res, data } = await safeAdminFetch(
        '/api/vault/upload',
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({
            name: uploadName.trim() || uploadFile.name,
            fileName: uploadFile.name,
            description: uploadDesc.trim(),
            category: uploadCat,
            mimeType: uploadFile.type,
            base64Data: uploadBase64,
            clientRequestId: createClientRequestId('adm_upl')
          })
        },
        true
      );

      if (res.ok && data?.success) {
        if (typeof data.revision === 'number') adminRevisionRef.current = data.revision;
        if (data.item) {
          setItems((prev) => upsertAdminVaultItem(prev, data.item));
          publishVaultBroadcast({
            sourceId: adminTabIdRef.current,
            scope: 'vault',
            action: 'upsert',
            item: data.item,
            revision: data.revision,
            timestamp: Date.now()
          });
        }
        setFeedbackMsg({ type: 'success', text: 'File uploaded into vault.' });
        setTimeout(() => {
          setActiveModal('none');
          setUploadFile(null);
          setUploadBase64(null);
          void fetchData(false);
        }, 700);
      } else {
        setFeedbackMsg({
          type: 'error',
          text: extractVaultErrorMessage(data?.error, 'Failed to upload file. Please try again.')
        });
      }
    } catch {
      setFeedbackMsg({ type: 'error', text: 'Network error uploading file.' });
    } finally {
      setIsUploading(false);
    }
  };

  // Download (Bearer-authenticated Blob download)
  const handleDownload = async (item: VaultItem) => {
    const tok = vaultTokenRef.current || vaultToken;
    if (!tok) return;
    try {
      const res = await fetch(`/api/vault/download/${encodeURIComponent(item.id)}`, {
        headers: { Authorization: `Bearer ${tok}` }
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.originalFileName || (item.fileType === 'text' ? `${item.name}.txt` : item.name);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error(e);
    }
  };

  // Delete
  const handleDelete = async () => {
    if (!deleteCandidate) return;
    const targetId = deleteCandidate.id;
    try {
      const res = await fetch(`/api/vault/items/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
        headers: getHeaders()
      });
      if (res.ok) {
        setDeleteCandidate(null);
        setItems((prev) => prev.filter((it) => it.id !== targetId));
        publishVaultBroadcast({
          sourceId: adminTabIdRef.current,
          scope: 'vault',
          action: 'delete',
          id: targetId,
          timestamp: Date.now()
        });
        void fetchData(true);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Change Password
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentVaultPassword.trim()) {
      setFeedbackMsg({ type: 'error', text: 'Current Vault password is required.' });
      return;
    }
    if (newVaultPassword.trim().length < 8) {
      setFeedbackMsg({ type: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newVaultPassword !== confirmVaultPassword) {
      setFeedbackMsg({ type: 'error', text: 'Passwords do not match.' });
      return;
    }

    setIsUpdatingPassword(true);
    setFeedbackMsg(null);

    try {
      const res = await fetch('/api/vault/change-password', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: getHeaders(),
        body: JSON.stringify({
          currentPassword: currentVaultPassword,
          newPassword: newVaultPassword
        })
      });

      const rawText = await res.text();
      let data: any = null;
      if (rawText.trim().startsWith('{')) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = null;
        }
      }
      if (res.ok && data?.success) {
        setFeedbackMsg({ type: 'success', text: 'Vault password updated! Locking session...' });
        setTimeout(() => {
          setActiveModal('none');
          setCurrentVaultPassword('');
          setNewVaultPassword('');
          setConfirmVaultPassword('');
          setVaultToken(null);
        }, 1400);
      } else {
        setFeedbackMsg({
          type: 'error',
          text: extractVaultErrorMessage(
            data?.error,
            res.status === 401 || res.status === 403 ? 'Current Vault password is incorrect.' : 'Failed to change password.'
          )
        });
      }
    } catch (e) {
      setFeedbackMsg({ type: 'error', text: 'Network error updating password.' });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // Update recovery email
  const handleUpdateRecoveryEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRecoveryEmailInput.trim() || !newRecoveryEmailInput.includes('@')) {
      setFeedbackMsg({ type: 'error', text: 'Please enter a valid recovery email address.' });
      return;
    }

    setIsUpdatingRecoveryEmail(true);
    setFeedbackMsg(null);

    try {
      const { res, data } = await safeAdminFetch(
        '/api/vault/recovery-email',
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({ newEmail: newRecoveryEmailInput.trim() })
        },
        true
      );
      if (res.ok && data?.success) {
        setRecoveryEmail(newRecoveryEmailInput.trim());
        setFeedbackMsg({ type: 'success', text: data.message });
        setTimeout(() => {
          setActiveModal('none');
        }, 1200);
      } else {
        setFeedbackMsg({
          type: 'error',
          text: extractVaultErrorMessage(data?.error, 'Failed to update recovery email.')
        });
      }
    } catch {
      setFeedbackMsg({ type: 'error', text: 'Network connection issue.' });
    } finally {
      setIsUpdatingRecoveryEmail(false);
    }
  };

  if (!vaultToken) {
    return (
      <div className="p-6 sm:p-8 rounded-2xl bg-[#14141E] border border-white/10 max-w-md mx-auto space-y-5 text-left">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FF5500]/15 border border-[#FF5500]/30 flex items-center justify-center text-[#FF5500]">
            <Lock size={18} />
          </div>
          <div>
            <h2 className="text-sm font-black text-white uppercase tracking-wider font-mono">
              Unlock Private Vault
            </h2>
            <p className="text-xs text-slate-400">
              Enter the Vault password to manage Vault documents.
            </p>
          </div>
        </div>

        {vaultUnlockError && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2 font-mono">
            <AlertCircle size={14} className="shrink-0" />
            <span>{vaultUnlockError}</span>
          </div>
        )}

        {!showAdminKeyReset ? (
          <form onSubmit={handleUnlockAdminVault} className="space-y-3">
            <div className="relative">
              <input
                ref={vaultUnlockInputRef}
                type={showAdminVaultPassword ? 'text' : 'password'}
                value={vaultUnlockInput}
                onChange={(e) => {
                  setVaultUnlockInput(e.target.value);
                  setVaultUnlockError(null);
                }}
                placeholder="Enter Vault password..."
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full bg-[#0d0e17] border border-white/15 focus:border-[#FF5500] rounded-xl pl-3.5 pr-10 py-2.5 text-xs text-white outline-none font-mono"
              />
              <button
                type="button"
                onClick={() => setShowAdminVaultPassword((prev) => !prev)}
                aria-label={showAdminVaultPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <Eye size={15} />
              </button>
            </div>
            <button
              type="submit"
              disabled={isUnlockingVault}
              className="w-full py-2.5 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-mono font-bold uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Unlock size={14} />
              <span>{isUnlockingVault ? 'Verifying...' : 'Unlock Vault Manager'}</span>
            </button>

            {adminResetAvailable && (
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowAdminKeyReset(true);
                    setResetAdminKeyInput('');
                    setResetNewVaultPw('');
                    setResetConfirmVaultPw('');
                    setResetVaultPwError(null);
                    setVaultUnlockError(null);
                  }}
                  className="text-[11px] font-mono text-slate-400 hover:text-[#FF5500] underline underline-offset-4 transition-colors cursor-pointer"
                >
                  Forgot password? Reset with Admin Key
                </button>
              </div>
            )}
          </form>
        ) : (
          <form onSubmit={handleAdminVaultReset} className="space-y-3">
            {resetVaultPwError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2 font-mono">
                <AlertCircle size={14} className="shrink-0" />
                <span>{resetVaultPwError}</span>
              </div>
            )}
            <div className="relative">
              <input
                type={showResetPw ? 'text' : 'password'}
                value={resetAdminKeyInput}
                onChange={(e) => {
                  setResetAdminKeyInput(e.target.value);
                  setResetVaultPwError(null);
                }}
                placeholder="Enter Admin Key..."
                autoComplete="off"
                disabled={isResettingVaultPw}
                className="w-full bg-[#0d0e17] border border-white/15 focus:border-[#FF5500] rounded-xl pl-3.5 pr-10 py-2.5 text-xs text-white outline-none font-mono"
              />
              <button
                type="button"
                onClick={() => setShowResetPw((prev) => !prev)}
                aria-label={showResetPw ? 'Hide passwords' : 'Show passwords'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <Eye size={15} />
              </button>
            </div>
            <input
              type={showResetPw ? 'text' : 'password'}
              value={resetNewVaultPw}
              onChange={(e) => {
                setResetNewVaultPw(e.target.value);
                setResetVaultPwError(null);
              }}
              placeholder="New Vault password (min 8 chars)..."
              autoComplete="new-password"
              disabled={isResettingVaultPw}
              className="w-full bg-[#0d0e17] border border-white/15 focus:border-[#FF5500] rounded-xl px-3.5 py-2.5 text-xs text-white outline-none font-mono"
            />
            <input
              type={showResetPw ? 'text' : 'password'}
              value={resetConfirmVaultPw}
              onChange={(e) => {
                setResetConfirmVaultPw(e.target.value);
                setResetVaultPwError(null);
              }}
              placeholder="Confirm new Vault password..."
              autoComplete="new-password"
              disabled={isResettingVaultPw}
              className="w-full bg-[#0d0e17] border border-white/15 focus:border-[#FF5500] rounded-xl px-3.5 py-2.5 text-xs text-white outline-none font-mono"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowAdminKeyReset(false);
                  setResetVaultPwError(null);
                }}
                className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-mono font-bold cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={isResettingVaultPw}
                className="flex-1 py-2.5 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-mono font-bold uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <KeyRound size={14} />
                <span>{isResettingVaultPw ? 'Resetting...' : 'Reset & Unlock'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Pre-logout warning banner when <= 60s remain */}
      {remainingSeconds > 0 && remainingSeconds <= 60 && (
        <div
          role="status"
          aria-live="polite"
          className={`px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs font-mono ${
            remainingSeconds <= 30
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
              : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertCircle size={14} className={remainingSeconds <= 30 ? 'text-rose-400 shrink-0' : 'text-amber-400 shrink-0'} />
            <span>
              Admin Vault session locks automatically in <strong className="tabular-nums">{formatAdminCountdown(remainingSeconds)}</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void pingAdminSession(true)}
            className="px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-bold text-[11px] uppercase cursor-pointer"
          >
            Stay Active
          </button>
        </div>
      )}

      {/* Top Banner & Stats */}
      <div className="p-6 rounded-2xl bg-[#14141E] border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="w-8 h-8 rounded-lg bg-[#FF5500]/10 border border-[#FF5500]/20 flex items-center justify-center text-[#FF5500]">
              <Lock size={16} />
            </span>
            <h2 className="text-lg font-black text-white uppercase tracking-wider font-mono">
              TechVanta Vault Master Control Desk
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  liveSyncStatus === 'connected' ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
              />
              <span className={liveSyncStatus === 'connected' ? 'text-emerald-400' : 'text-rose-300'}>
                {liveSyncStatus === 'connected' ? 'Live Sync' : 'Offline'}
              </span>
            </span>
            <button
              type="button"
              onClick={() => void pingAdminSession(true)}
              title="Auto-logout inactivity countdown — click to extend"
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-[11px] font-mono font-bold tabular-nums cursor-pointer ${
                remainingSeconds <= 30
                  ? 'bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse'
                  : remainingSeconds <= 60
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-[#0b0c14] border-emerald-500/30 text-emerald-300'
              }`}
            >
              <Clock size={11} />
              <span>{formatAdminCountdown(remainingSeconds)}</span>
            </button>
          </div>
          <p className="text-xs text-slate-400">
            Create, Edit, Upload, Rename, Move, Download, and Delete documents with real-time synchronization.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleOpenCreate}
            className="px-3.5 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer shadow-[0_2px_15px_rgba(255,85,0,0.3)]"
          >
            <Plus size={14} />
            <span>+ Create Document</span>
          </button>

          <button
            onClick={() => {
              setUploadFile(null);
              setUploadBase64(null);
              setUploadName('');
              setUploadDesc('');
              setFeedbackMsg(null);
              setActiveModal('upload_file');
            }}
            className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer"
          >
            <Upload size={14} />
            <span>Upload File</span>
          </button>

          <button
            onClick={() => {
              setNewVaultPassword('');
              setConfirmVaultPassword('');
              setFeedbackMsg(null);
              setActiveModal('change_password');
            }}
            className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer"
          >
            <KeyRound size={14} />
            <span>Reset Passcode</span>
          </button>

          <button
            onClick={() => {
              setNewRecoveryEmailInput(recoveryEmail);
              setFeedbackMsg(null);
              setActiveModal('manage_access');
            }}
            className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer"
          >
            <Mail size={14} />
            <span>Recovery Email</span>
          </button>

          <button
            type="button"
            onClick={() => handleLockAdminVault()}
            className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 hover:text-white text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer"
          >
            <Lock size={14} />
            <span>Lock Vault</span>
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-[#14141E] border border-white/5 space-y-1">
            <span className="text-[10px] font-mono text-slate-500 uppercase">Total Files</span>
            <div className="text-xl font-black text-white font-mono">{stats.totalItems}</div>
          </div>
          <div className="p-4 rounded-xl bg-[#14141E] border border-white/5 space-y-1">
            <span className="text-[10px] font-mono text-slate-500 uppercase">Storage Used</span>
            <div className="text-xl font-black text-cyan-400 font-mono">{stats.totalBytesFormatted}</div>
          </div>
          <div className="p-4 rounded-xl bg-[#14141E] border border-white/5 space-y-1">
            <span className="text-[10px] font-mono text-slate-500 uppercase">Active Sessions</span>
            <div className="text-xl font-black text-emerald-400 font-mono">{stats.activeTokensCount}</div>
          </div>
          <div className="p-4 rounded-xl bg-[#14141E] border border-white/5 space-y-1">
            <span className="text-[10px] font-mono text-slate-500 uppercase">Security State</span>
            <div className="text-xs font-bold text-white flex items-center gap-1 mt-1">
              <ShieldCheck size={14} className="text-emerald-400" />
              <span>Scrypt Hashed</span>
            </div>
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="p-4 rounded-xl bg-[#14141E] border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search vault items..."
            className="w-full bg-[#181824] border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-white outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto">
          {dynamicCategories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-[#FF5500] text-white'
                  : 'bg-white/5 text-slate-400 hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Items Table */}
      <div className="border border-white/10 rounded-2xl overflow-hidden bg-[#14141E]">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#101018] text-slate-400 font-mono text-[10px] uppercase border-b border-white/5">
            <tr>
              <th className="py-3 px-4">Item Name</th>
              <th className="py-3 px-3">Category</th>
              <th className="py-3 px-3">Type</th>
              <th className="py-3 px-3">Size</th>
              <th className="py-3 px-3">Updated</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5 text-slate-300">
            {isLoading ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-500 font-mono">
                  Loading vault catalog...
                </td>
              </tr>
            ) : filteredItems.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-500 font-mono">
                  No vault items found.
                </td>
              </tr>
            ) : (
              filteredItems.map((item) => (
                <tr key={item.id} className="hover:bg-white/5 transition-colors">
                  <td className="py-3 px-4">
                    <div className="font-bold text-white">{item.name}</div>
                    <div className="text-[10px] text-slate-400 truncate max-w-xs">{item.description}</div>
                  </td>
                  <td className="py-3 px-3">
                    <span className="bg-white/5 px-2 py-0.5 rounded text-[10px] font-mono text-[#FF5500]">
                      {item.category}
                    </span>
                  </td>
                  <td className="py-3 px-3 font-mono uppercase text-[10px] text-slate-400">
                    {item.fileType}
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-400">{formatBytes(item.sizeBytes)}</td>
                  <td className="py-3 px-3 text-slate-500 font-mono text-[10px]">
                    {new Date(item.updatedAt).toLocaleDateString()}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => handleOpenEdit(item)}
                        className="p-1.5 rounded hover:bg-white/10 text-slate-300 hover:text-white"
                        title="Edit / Rename / Move"
                      >
                        <Edit size={14} />
                      </button>
                      <button
                        onClick={() => handleDownload(item)}
                        className="p-1.5 rounded hover:bg-white/10 text-slate-300 hover:text-emerald-400"
                        title="Download"
                      >
                        <Download size={14} />
                      </button>
                      <button
                        onClick={() => setDeleteCandidate(item)}
                        className="p-1.5 rounded hover:bg-rose-500/10 text-slate-400 hover:text-rose-400"
                        title="Delete"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* MODAL: CREATE / EDIT DOC */}
      {(activeModal === 'create_doc' || activeModal === 'edit_doc') && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-[#14141E] border border-white/10 rounded-2xl flex flex-col max-h-[90vh] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
              <h3 className="text-sm font-bold text-white uppercase font-mono">
                {editingItem ? 'Edit / Move Document' : 'Create Vault Document'}
              </h3>
              <button onClick={() => setActiveModal('none')} className="text-slate-400 hover:text-white">
                <X size={16} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {feedbackMsg && (
                <div
                  className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                    feedbackMsg.type === 'success'
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                  }`}
                >
                  {feedbackMsg.type === 'success' ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                  <span>{feedbackMsg.text}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">File Name</label>
                  <input
                    type="text"
                    value={docName}
                    onChange={(e) => setDocName(e.target.value)}
                    placeholder="Document Title..."
                    className="w-full bg-[#181824] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">Category</label>
                  <select
                    value={docCategory}
                    onChange={(e) => setDocCategory(e.target.value)}
                    className="w-full bg-[#181824] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  >
                    {dynamicCategories.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">Description</label>
                <input
                  type="text"
                  value={docDescription}
                  onChange={(e) => setDocDescription(e.target.value)}
                  placeholder="Short description..."
                  className="w-full bg-[#181824] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">Content</label>
                <textarea
                  rows={8}
                  value={docContent}
                  onChange={(e) => setDocContent(e.target.value)}
                  placeholder="Document content..."
                  className="w-full bg-[#181824] border border-white/10 rounded-xl p-3 text-xs text-white font-mono leading-relaxed outline-none"
                />
              </div>

              {/* Links */}
              <div className="space-y-2 p-3 bg-black/40 rounded-xl border border-white/5">
                <span className="text-[11px] font-bold text-white uppercase font-mono">Attached Links</span>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newLinkTitle}
                    onChange={(e) => setNewLinkTitle(e.target.value)}
                    placeholder="Link Label (e.g. Google Drive Repo)"
                    className="bg-[#181824] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                  <input
                    type="url"
                    value={newLinkUrl}
                    onChange={(e) => setNewLinkUrl(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="bg-[#181824] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!newLinkUrl) return;
                    setDocLinks([...docLinks, { title: newLinkTitle || newLinkUrl, url: newLinkUrl, status: 'valid' }]);
                    setNewLinkTitle('');
                    setNewLinkUrl('');
                  }}
                  className="px-3 py-1 bg-white/10 hover:bg-white/15 rounded text-xs text-white"
                >
                  Add Link
                </button>
                {docLinks.map((l, i) => (
                  <div key={i} className="flex items-center justify-between text-xs text-cyan-400 bg-white/5 p-1.5 rounded">
                    <span>{l.title} ({l.url})</span>
                    <button onClick={() => setDocLinks(docLinks.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-rose-400">
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/10 flex items-center justify-end gap-2">
              <button
                onClick={() => setActiveModal('none')}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveDoc}
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-[#FF5500] text-white text-xs font-bold uppercase cursor-pointer"
              >
                {isSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: UPLOAD FILE */}
      {activeModal === 'upload_file' && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#14141E] border border-white/10 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-sm font-bold text-white uppercase font-mono">Upload File to Vault</h3>
              <button onClick={() => setActiveModal('none')} className="text-slate-400 hover:text-white">
                <X size={16} />
              </button>
            </div>

            {feedbackMsg && (
              <div
                className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                  feedbackMsg.type === 'success'
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                    : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                }`}
              >
                {feedbackMsg.type === 'success' ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                <span>{feedbackMsg.text}</span>
              </div>
            )}

            <input
              type="file"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  const f = e.target.files[0];
                  setUploadFile(f);
                  setUploadName(f.name);
                  const reader = new FileReader();
                  reader.onload = () => setUploadBase64(reader.result as string);
                  reader.readAsDataURL(f);
                }
              }}
              className="w-full text-xs text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[#FF5500] file:text-white hover:file:bg-[#FF4400]"
            />

            {uploadFile && (
              <div className="space-y-3 pt-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">File Name</label>
                  <input
                    type="text"
                    value={uploadName}
                    onChange={(e) => setUploadName(e.target.value)}
                    className="w-full bg-[#181824] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">Category</label>
                  <select
                    value={uploadCat}
                    onChange={(e) => setUploadCat(e.target.value)}
                    className="w-full bg-[#181824] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  >
                    {dynamicCategories.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">Description</label>
                  <input
                    type="text"
                    value={uploadDesc}
                    onChange={(e) => setUploadDesc(e.target.value)}
                    className="w-full bg-[#181824] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
                  />
                </div>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-white/10">
              <button
                onClick={() => setActiveModal('none')}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleCommitUpload}
                disabled={!uploadFile || !uploadBase64 || isUploading}
                className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold uppercase cursor-pointer disabled:opacity-50"
              >
                {isUploading ? 'Uploading...' : 'Save File'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: RESET PASSCODE */}
      {activeModal === 'change_password' && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#14141E] border border-white/10 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-sm font-bold text-white uppercase font-mono">Reset Vault Passcode</h3>
              <button onClick={() => setActiveModal('none')} className="text-slate-400 hover:text-white">
                <X size={16} />
              </button>
            </div>

            {feedbackMsg && (
              <div
                className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                  feedbackMsg.type === 'success'
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                    : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                }`}
              >
                {feedbackMsg.type === 'success' ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                <span>{feedbackMsg.text}</span>
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">Current Vault Password</label>
                <input
                  type="password"
                  required
                  value={currentVaultPassword}
                  onChange={(e) => setCurrentVaultPassword(e.target.value)}
                  placeholder="Enter current Vault password..."
                  className="w-full bg-[#181824] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">New Password</label>
                <input
                  type="password"
                  required
                  value={newVaultPassword}
                  onChange={(e) => setNewVaultPassword(e.target.value)}
                  placeholder="Min 8 characters..."
                  className="w-full bg-[#181824] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">Confirm Password</label>
                <input
                  type="password"
                  required
                  value={confirmVaultPassword}
                  onChange={(e) => setConfirmVaultPassword(e.target.value)}
                  placeholder="Confirm..."
                  className="w-full bg-[#181824] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingPassword}
                  className="px-5 py-2 rounded-xl bg-[#FF5500] text-white text-xs font-bold uppercase cursor-pointer disabled:opacity-50"
                >
                  {isUpdatingPassword ? 'Updating...' : 'Update Passcode'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: MANAGE RECOVERY EMAIL */}
      {activeModal === 'manage_access' && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#14141E] border border-white/10 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Mail className="text-[#FF5500]" size={16} />
                <h3 className="text-sm font-bold text-white uppercase font-mono">Vault Recovery Email Account</h3>
              </div>
              <button onClick={() => setActiveModal('none')} className="text-slate-400 hover:text-white">
                <X size={16} />
              </button>
            </div>

            {feedbackMsg && (
              <div
                className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                  feedbackMsg.type === 'success'
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                    : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                }`}
              >
                {feedbackMsg.type === 'success' ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                <span>{feedbackMsg.text}</span>
              </div>
            )}

            <form onSubmit={handleUpdateRecoveryEmail} className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase text-slate-400 font-mono">
                  Registered Recovery Email Address
                </label>
                <input
                  type="email"
                  required
                  value={newRecoveryEmailInput}
                  onChange={(e) => setNewRecoveryEmailInput(e.target.value)}
                  placeholder="e.g. Mpanjiyar100@gmail.com"
                  className="w-full bg-[#181824] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white outline-none font-mono"
                />
                <p className="text-[10px] text-slate-500 font-mono">
                  When a technician or administrator forgets the Vault passcode, recovery OTP codes will be verified against and dispatched to this email.
                </p>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingRecoveryEmail}
                  className="px-5 py-2 rounded-xl bg-[#FF5500] text-white text-xs font-bold uppercase cursor-pointer disabled:opacity-50"
                >
                  {isUpdatingRecoveryEmail ? 'Saving...' : 'Save Email'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRM */}
      {deleteCandidate && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#14141E] border border-rose-500/30 rounded-2xl p-6 text-center space-y-4">
            <Trash2 size={24} className="text-rose-500 mx-auto" />
            <div>
              <h4 className="text-sm font-bold text-white">Delete Item?</h4>
              <p className="text-xs text-slate-400 font-mono mt-1">{deleteCandidate.name}</p>
            </div>
            <div className="flex items-center justify-center gap-2">
              <button
                onClick={() => setDeleteCandidate(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                className="px-5 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold uppercase"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default AdminVaultManager;
