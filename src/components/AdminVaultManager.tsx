import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Lock,
  LayoutDashboard,
  FolderOpen,
  Search,
  Upload,
  Plus,
  Download,
  Pencil,
  Trash2,
  RotateCcw,
  KeyRound,
  LogOut,
  RefreshCw,
  Clock,
  ShieldCheck,
  AlertCircle,
  CheckCircle2
} from 'lucide-react';
import {
  VaultItem,
  VaultFolder,
  VaultLink,
  VaultSettings,
  VaultRole,
  DEFAULT_VAULT_FOLDER,
  INVALID_PASSWORD_TEXT,
  formatBytes,
  formatShortDate,
  getItemTypeLabel,
  upsertItemList,
  createClientRequestId,
  publishVaultBroadcast,
  subscribeVaultBroadcast
} from './vault/vaultTypes';
import { vaultRequest, fetchVaultBlob, extractVaultErrorMessage } from './vault/vaultApi';
import { getVaultPalette } from './vault/vaultTheme';
import { VaultAuthGate } from './vault/VaultAuthGate';
import { VaultDashboardPanel } from './vault/VaultDashboardPanel';
import { PasswordToggleButton } from './vault/PasswordToggleButton';
import {
  DocumentEditorModal,
  FileUploadModal,
  RenameMoveModal,
  PasswordSettingsModal,
  ConfirmActionModal
} from './vault/VaultModals';

export interface AdminVaultManagerProps {
  adminKey?: string;
  currentTheme?: 'normal' | 'mono' | 'light';
}

export const AdminVaultManager: React.FC<AdminVaultManagerProps> = ({ adminKey, currentTheme = 'normal' }) => {
  const p = getVaultPalette(currentTheme, false);

  const [bootLoading, setBootLoading] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [adminResetAvailable, setAdminResetAvailable] = useState(false);
  const [ownerGoogleResetAvailable, setOwnerGoogleResetAvailable] = useState(true);
  const [vaultSettings, setVaultSettings] = useState<VaultSettings>({
    mainTimeoutMinutes: 5,
    secretTimeoutMinutes: 5,
    maxUploadMb: 50,
    defaultDuplicateMode: 'rename'
  });

  const [vaultToken, setVaultToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [userRole, setUserRole] = useState<VaultRole>('admin');
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNeedsReload, setAuthNeedsReload] = useState(false);
  const unlockRevealTimerRef = useRef<number | null>(null);
  const sourceIdRef = useRef<string>(createClientRequestId('admin_tab'));
  const mainStreamTicketRef = useRef<string | null>(null);
  const mainRevisionRef = useRef<number>(0);

  // Elevation form when logged in as viewer
  const [elevatePw, setElevatePw] = useState('');
  const [showElevatePw, setShowElevatePw] = useState(false);
  const [elevating, setElevating] = useState(false);
  const [elevateError, setElevateError] = useState<string | null>(null);

  const [tab, setTab] = useState<'overview' | 'files'>('overview');
  const [items, setItems] = useState<VaultItem[]>([]);
  const [folders, setFolders] = useState<VaultFolder[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showTrash, setShowTrash] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [editorItem, setEditorItem] = useState<VaultItem | null | undefined>(undefined);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [renameItem, setRenameItem] = useState<VaultItem | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [confirmItem, setConfirmItem] = useState<VaultItem | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const notify = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setNotice({ type, message });
    setTimeout(() => setNotice((curr) => (curr?.message === message ? null : curr)), 3500);
  }, []);

  useEffect(() => {
    tokenRef.current = vaultToken;
  }, [vaultToken]);

  useEffect(() => {
    return () => {
      if (unlockRevealTimerRef.current !== null) {
        window.clearTimeout(unlockRevealTimerRef.current);
      }
    };
  }, []);

  const fetchAuthStatus = useCallback(async () => {
    setBootLoading(true);
    const res = await vaultRequest('/api/vault/auth-status', { retry: true });
    if (res.ok && res.data) {
      setInitialized(Boolean(res.data.initialized));
      setAdminResetAvailable(Boolean(res.data.adminResetAvailable));
      setOwnerGoogleResetAvailable(res.data.ownerGoogleResetAvailable !== false);
      setAuthError(null);
      setAuthNeedsReload(false);
    } else {
      setAuthError(res.errorMessage || 'Unable to reach Vault server. Please retry.');
      setAuthNeedsReload(Boolean(res.needsPageReload));
    }
    setBootLoading(false);
  }, []);

  useEffect(() => {
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  const clearSession = useCallback((reason?: string) => {
    if (unlockRevealTimerRef.current !== null) {
      window.clearTimeout(unlockRevealTimerRef.current);
      unlockRevealTimerRef.current = null;
    }
    setVaultToken(null);
    tokenRef.current = null;
    setExpiresAt(null);
    setUserRole('admin');
    setItems([]);
    setFolders([]);
    if (reason) setAuthError(reason);
  }, []);

  const handleSettingsUpdated = useCallback((s: Partial<VaultSettings>) => {
    setVaultSettings((prev) => ({ ...prev, ...s }));
  }, []);

  const handleSessionExpired = useCallback(() => {
    clearSession('Session expired. Please sign in again.');
  }, [clearSession]);

  const applyAuthSuccess = useCallback((data: any, delayMs = 0) => {
    const commit = () => {
      setVaultToken(data.token);
      tokenRef.current = data.token;
      setUserRole(data.role === 'viewer' ? 'viewer' : 'admin');
      const exp = typeof data.expiresAt === 'number'
        ? data.expiresAt
        : Date.now() + ((Number(data.expiresIn) || 300) * 1000);
      setExpiresAt(exp);
      setAuthError(null);
      setAuthNeedsReload(false);
      setInitialized(true);
      if (Array.isArray(data.items)) setItems(data.items);
      if (Array.isArray(data.folders)) setFolders(data.folders);
      if (typeof data.revision === 'number') mainRevisionRef.current = data.revision;
      if (typeof data.streamTicket === 'string' && data.streamTicket) mainStreamTicketRef.current = data.streamTicket;
      if (data.settings) setVaultSettings((prev) => ({ ...prev, ...data.settings }));
    };

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (delayMs > 0 && !reduceMotion) {
      if (unlockRevealTimerRef.current !== null) window.clearTimeout(unlockRevealTimerRef.current);
      unlockRevealTimerRef.current = window.setTimeout(() => {
        unlockRevealTimerRef.current = null;
        commit();
      }, delayMs);
    } else {
      commit();
    }
  }, []);

  // Activity-gated keepalive: only extends session after genuine user interaction (never defeats 5-min idle auto-lock)
  const lastActivityRef = useRef<number>(Date.now());
  const lastPingRef = useRef<number>(0);
  const pingInFlightRef = useRef<boolean>(false);
  useEffect(() => {
    if (!vaultToken || !expiresAt) return;
    lastActivityRef.current = Date.now();
    const sendActivityPing = async () => {
      const now = Date.now();
      if (pingInFlightRef.current) return;
      if (now - lastPingRef.current < 25_000) return;
      if (lastActivityRef.current <= lastPingRef.current) return;
      pingInFlightRef.current = true;
      lastPingRef.current = now;
      try {
        const res = await vaultRequest('/api/vault/session/ping', {
          method: 'POST',
          token: tokenRef.current,
          retry: false
        });
        if (res.status === 401) {
          clearSession('Session expired. Please sign in again.');
          return;
        }
        if (res.ok && res.data?.token) {
          setVaultToken(res.data.token);
          tokenRef.current = res.data.token;
          if (typeof res.data.expiresAt === 'number') setExpiresAt(res.data.expiresAt);
          if (res.data.role === 'admin' || res.data.role === 'viewer') setUserRole(res.data.role);
        }
      } finally {
        pingInFlightRef.current = false;
      }
    };
    const onActivity = () => {
      lastActivityRef.current = Date.now();
      void sendActivityPing();
    };
    const evts: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    evts.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true }));
    const expiryCheck = setInterval(() => {
      if (expiresAt && Date.now() >= expiresAt) {
        clearSession('Session locked automatically after inactivity.');
      }
    }, 5_000);
    return () => {
      evts.forEach((ev) => window.removeEventListener(ev, onActivity));
      clearInterval(expiryCheck);
    };
  }, [vaultToken, expiresAt, clearSession]);

  const refreshFiles = useCallback(async (forceFull = true, passive = false) => {
    if (!tokenRef.current) return;
    if (!passive) setRefreshing(true);
    const rev = mainRevisionRef.current;
    const url = !forceFull && rev > 0 ? `/api/vault/items?since=${rev}` : '/api/vault/items';
    const res = await vaultRequest(url, { token: tokenRef.current, retry: true, passive });
    if (!passive) setRefreshing(false);
    if (res.status === 401) {
      clearSession('Session expired. Please sign in again.');
      return;
    }
    if (res.ok && res.data) {
      if (!res.data.unchanged) {
        if (Array.isArray(res.data.items)) setItems(res.data.items);
        if (Array.isArray(res.data.folders)) setFolders(res.data.folders);
      }
      if (typeof res.data.revision === 'number') mainRevisionRef.current = res.data.revision;
      if (typeof res.data.expiresAt === 'number') setExpiresAt(res.data.expiresAt);
    }
  }, [clearSession]);

  // Live Main Vault SSE + BroadcastChannel + focus sync inside Admin Panel
  const isUnlocked = Boolean(vaultToken);
  useEffect(() => {
    if (!isUnlocked) return;
    let closed = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let backoffMs = 1500;

    const scheduleReconnect = () => {
      if (closed || reconnectTimer) return;
      const delay = backoffMs;
      backoffMs = Math.min(15000, Math.round(backoffMs * 1.7));
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!closed) void connectSse();
      }, delay);
    };

    const connectSse = async () => {
      if (closed) return;
      es?.close();
      es = null;
      let ticket = mainStreamTicketRef.current;
      mainStreamTicketRef.current = null;
      if (!ticket) {
        const res = await vaultRequest('/api/vault/stream-ticket', {
          method: 'POST',
          token: tokenRef.current,
          retry: false,
          passive: true
        });
        if (closed) return;
        if (res.status === 401) {
          clearSession('Session expired. Please sign in again.');
          return;
        }
        if (!res.ok || !res.data?.ticket) {
          scheduleReconnect();
          return;
        }
        ticket = res.data.ticket;
      }
      es = new EventSource(`/api/vault/events?ticket=${encodeURIComponent(ticket)}`, { withCredentials: true });
      es.addEventListener('connected', (ev: MessageEvent) => {
        backoffMs = 1500;
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision !== mainRevisionRef.current) {
            void refreshFiles(false, true);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:item_upsert', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload.item) setItems((prev) => upsertItemList(prev, payload.item));
          if (typeof payload.revision === 'number') mainRevisionRef.current = payload.revision;
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:item_delete', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload.id) setItems((prev) => prev.filter((it) => it.id !== payload.id));
          if (typeof payload.revision === 'number') mainRevisionRef.current = payload.revision;
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:items_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (Array.isArray(payload.items)) setItems(payload.items);
          if (typeof payload.revision === 'number') mainRevisionRef.current = payload.revision;
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:folders_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (Array.isArray(payload.folders)) setFolders(payload.folders);
          if (typeof payload.revision === 'number') mainRevisionRef.current = payload.revision;
        } catch { /* ignore */ }
      });
      es.addEventListener('session_locked', () => clearSession('Session locked or revoked. Please sign in again.'));
      es.onerror = () => {
        es?.close();
        es = null;
        scheduleReconnect();
      };
    };

    const unsub = subscribeVaultBroadcast(sourceIdRef.current, (msg) => {
      if (msg.scope !== 'vault') return;
      if (msg.action === 'locked') clearSession('Vault locked from another tab.');
      else if (msg.action === 'upsert' && msg.item) setItems((prev) => upsertItemList(prev, msg.item!));
      else if (msg.action === 'delete' && msg.id) setItems((prev) => prev.filter((it) => it.id !== msg.id));
      else if (msg.action === 'folders' && msg.folders) setFolders(msg.folders);
      else if (msg.action === 'sync') void refreshFiles(false, true);
    });

    const onFocus = () => {
      if (document.visibilityState === 'visible') void refreshFiles(false, true);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    void connectSse();

    return () => {
      closed = true;
      es?.close();
      unsub();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [isUnlocked, clearSession, refreshFiles]);

  const handleUnlock = async (password: string) => {
    const res = await vaultRequest('/api/vault/auth', { method: 'POST', body: { password }, retry: true });
    if (!res.ok || !res.data?.success || !res.data?.token) {
      const fallback = res.code === 'INVALID_VAULT_PASSWORD'
        ? INVALID_PASSWORD_TEXT
        : 'Unable to unlock Main Vault right now. Please try again.';
      return {
        ok: false,
        error: extractVaultErrorMessage(res.errorMessage, fallback),
        needsPageReload: res.needsPageReload,
        retryAfterSec: res.retryAfterSec
      };
    }
    applyAuthSuccess(res.data, 620);
    notify(
      'success',
      res.data.role === 'viewer'
        ? 'Signed in with read-only viewer access.'
        : 'Vault admin console unlocked.'
    );
    return { ok: true };
  };

  const handleSetupPassword = async (password: string) => {
    const res = await vaultRequest('/api/vault/setup-password', {
      method: 'POST',
      body: { password },
      retry: false
    });
    if (!res.ok || !res.data?.success || !res.data?.token) {
      return { ok: false, error: res.errorMessage, needsPageReload: res.needsPageReload };
    }
    applyAuthSuccess(res.data, 620);
    notify('success', 'Main Vault password created.');
    return { ok: true };
  };

  const handleAdminReset = async (key: string, newPassword: string) => {
    const res = await vaultRequest('/api/vault/admin-reset-password', {
      method: 'POST',
      body: { adminKey: key || adminKey || '', target: 'vault', newPassword },
      retry: false
    });
    if (!res.ok || !res.data?.success || !res.data?.token) {
      setAuthNeedsReload(Boolean(res.needsPageReload));
      return { ok: false, error: res.errorMessage, needsPageReload: res.needsPageReload };
    }
    applyAuthSuccess(res.data, 500);
    notify('success', 'Main Vault password reset.');
    return { ok: true };
  };

  const handleOwnerGoogleReset = async (newPassword: string) => {
    try {
      const [{ auth }, { GoogleAuthProvider, signInWithPopup }] = await Promise.all([
        import('../firebase'),
        import('firebase/auth')
      ]);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const credential = await signInWithPopup(auth, provider);
      const idToken = await credential.user.getIdToken(true);
      const res = await vaultRequest('/api/vault/owner-reset-password', {
        method: 'POST',
        body: { idToken, target: 'vault', newPassword },
        retry: true
      });
      if (!res.ok || !res.data?.success || !res.data?.token) {
        setAuthNeedsReload(Boolean(res.needsPageReload));
        return { ok: false, error: res.errorMessage, needsPageReload: res.needsPageReload };
      }
      applyAuthSuccess(res.data, 500);
      notify('success', 'Main Vault password reset via owner verification.');
      return { ok: true };
    } catch {
      return { ok: false, error: 'Google sign-in was cancelled or failed. Try again or use Admin Key.' };
    }
  };

  const handleElevate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenRef.current || !elevatePw.trim()) return;
    setElevating(true);
    setElevateError(null);
    const res = await vaultRequest('/api/vault/admin/elevate', {
      method: 'POST',
      token: tokenRef.current,
      body: { password: elevatePw.trim() },
      retry: false
    });
    setElevating(false);
    if (!res.ok || !res.data?.token) {
      setElevateError(res.errorMessage || INVALID_PASSWORD_TEXT);
      return;
    }
    setElevatePw('');
    setShowElevatePw(false);
    applyAuthSuccess(res.data, 0);
    notify('success', 'Elevated to Administrator access.');
  };

  const handleLock = async () => {
    if (tokenRef.current) {
      await vaultRequest('/api/vault/lock', { method: 'POST', token: tokenRef.current, retry: false }).catch(() => {});
    }
    clearSession();
    notify('info', 'Vault locked.');
  };

  const handleSaveDoc = async (payload: {
    id?: string;
    name: string;
    description: string;
    folder: string;
    content: string;
    links: VaultLink[];
    expectedUpdatedAt?: string;
    forceOverwrite?: boolean;
  }) => {
    const res = await vaultRequest('/api/vault/document', {
      method: 'POST',
      token: tokenRef.current,
      body: payload,
      retry: false
    });
    if (res.status === 409 && res.data?.serverItem) return { ok: false, error: res.errorMessage, conflictItem: res.data.serverItem };
    if (!res.ok || !res.data?.item) return { ok: false, error: res.errorMessage };
    setItems((prev) => upsertItemList(prev, res.data.item));
    if (typeof res.data.revision === 'number') mainRevisionRef.current = res.data.revision;
    publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'upsert', item: res.data.item, timestamp: Date.now() });
    notify('success', payload.id ? 'Note updated.' : 'Note created.');
    return { ok: true };
  };

  const handleRenameMove = async (payload: { id: string; name: string; folder: string; description: string }) => {
    const res = await vaultRequest(`/api/vault/items/${encodeURIComponent(payload.id)}`, {
      method: 'PATCH',
      token: tokenRef.current,
      body: { name: payload.name, folder: payload.folder, description: payload.description },
      retry: false
    });
    if (!res.ok || !res.data?.item) return { ok: false, error: res.errorMessage };
    setItems((prev) => upsertItemList(prev, res.data.item));
    if (typeof res.data.revision === 'number') mainRevisionRef.current = res.data.revision;
    publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'upsert', item: res.data.item, timestamp: Date.now() });
    notify('success', 'Item updated.');
    return { ok: true };
  };

  const handleDownload = async (item: VaultItem) => {
    if (!tokenRef.current) return;
    const ticketRes = await vaultRequest(`/api/vault/download-ticket/${encodeURIComponent(item.id)}`, {
      method: 'POST',
      token: tokenRef.current,
      retry: false
    });
    if (ticketRes.status === 403) {
      notify('error', ticketRes.errorMessage || 'Downloads are disabled for this session.');
      return;
    }
    const url = ticketRes.ok && ticketRes.data?.url
      ? ticketRes.data.url
      : `/api/vault/download/${encodeURIComponent(item.id)}`;
    const blobRes = await fetchVaultBlob(url, tokenRef.current);
    if (!blobRes.ok || !blobRes.blob) {
      notify('error', 'Download failed.');
      return;
    }
    const objUrl = URL.createObjectURL(blobRes.blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = item.originalFileName || item.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 1500);
  };

  const handleDeleteConfirm = async (item: VaultItem) => {
    const permanent = Boolean(item.deletedAt);
    const res = await vaultRequest(
      `/api/vault/items/${encodeURIComponent(item.id)}${permanent ? '?permanent=true' : ''}`,
      { method: 'DELETE', token: tokenRef.current, retry: false }
    );
    if (!res.ok) {
      notify('error', res.errorMessage || 'Action failed.');
      return;
    }
    if (typeof res.data?.revision === 'number') mainRevisionRef.current = res.data.revision;
    if (permanent) {
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'delete', id: item.id, timestamp: Date.now() });
      notify('success', 'Item permanently deleted.');
    } else if (res.data?.item) {
      setItems((prev) => upsertItemList(prev, res.data.item));
      publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'upsert', item: res.data.item, timestamp: Date.now() });
      notify('success', 'Moved to Trash.');
    }
  };

  const handleRestore = async (item: VaultItem) => {
    const res = await vaultRequest(`/api/vault/items/${encodeURIComponent(item.id)}/restore`, {
      method: 'POST',
      token: tokenRef.current,
      retry: false
    });
    if (!res.ok || !res.data?.item) {
      notify('error', res.errorMessage || 'Could not restore item.');
      return;
    }
    setItems((prev) => upsertItemList(prev, res.data.item));
    if (typeof res.data.revision === 'number') mainRevisionRef.current = res.data.revision;
    publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'upsert', item: res.data.item, timestamp: Date.now() });
    notify('success', 'Item restored.');
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (showTrash ? !it.deletedAt : Boolean(it.deletedAt)) return false;
      if (!q) return true;
      return `${it.name} ${it.folder || ''} ${it.description || ''}`.toLowerCase().includes(q);
    });
  }, [items, searchQuery, showTrash]);

  if (bootLoading) {
    return (
      <div className={`rounded-2xl border p-12 text-center space-y-3 ${p.panel}`}>
        <RefreshCw size={22} className={`mx-auto animate-spin ${p.accentText}`} />
        <p className={`text-sm ${p.muted}`}>Checking Vault security status...</p>
      </div>
    );
  }

  if (!vaultToken) {
    return (
      <div className={`rounded-2xl overflow-hidden border ${p.border}`}>
        <VaultAuthGate
          mode="vault"
          embedded
          initialized={initialized}
          adminResetAvailable={adminResetAvailable}
          ownerGoogleResetAvailable={ownerGoogleResetAvailable}
          externalError={authError}
          externalNeedsReload={authNeedsReload}
          titleOverride="Vault Admin Access"
          subtitleOverride="Sign in with your Main Vault Administrator password to manage security, permissions, and storage."
          onUnlock={handleUnlock}
          onSetupPassword={handleSetupPassword}
          onAdminResetPassword={handleAdminReset}
          onOwnerGoogleReset={handleOwnerGoogleReset}
          currentTheme={currentTheme}
        />
      </div>
    );
  }

  if (userRole !== 'admin') {
    return (
      <div className={`rounded-2xl border p-6 sm:p-8 max-w-lg mx-auto space-y-5 ${p.panel} ${p.monoFont}`}>
        <div className="flex items-start gap-3">
          <div className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${p.accentIconBox}`}>
            <Lock size={19} />
          </div>
          <div>
            <h2 className={`text-base font-semibold ${p.heading}`}>Administrator Access Required</h2>
            <p className={`text-xs mt-1 leading-relaxed ${p.muted}`}>
              This session is currently signed in with read-only Viewer permissions. Enter the Main Vault Administrator password to unlock the Admin Panel.
            </p>
          </div>
        </div>
        {elevateError && (
          <div role="alert" className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${p.dangerBox}`}>
            <AlertCircle size={14} className="shrink-0" />
            <span>{elevateError}</span>
          </div>
        )}
        <form onSubmit={handleElevate} className="space-y-3">
          <div className="relative">
            <input
              type={showElevatePw ? 'text' : 'password'}
              value={elevatePw}
              onChange={(e) => { setElevatePw(e.target.value); setElevateError(null); }}
              placeholder="Enter Administrator password"
              autoComplete="off"
              disabled={elevating}
              className={`w-full h-11 rounded-xl border pl-3.5 pr-11 text-sm outline-none ${p.input}`}
            />
            <PasswordToggleButton
              visible={showElevatePw}
              onToggle={() => setShowElevatePw((v) => !v)}
              accent={p.isMono ? 'mono' : p.isLight ? 'brand' : 'electric'}
              isLight={p.isLight}
            />
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleLock()}
              className={`h-10 px-4 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
            >
              <LogOut size={14} /> Sign Out
            </button>
            <button
              type="submit"
              disabled={elevating || !elevatePw.trim()}
              className={`flex-1 h-10 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${p.primaryBtn}`}
            >
              <ShieldCheck size={14} /> {elevating ? 'Verifying...' : 'Unlock Admin Panel'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className={`rounded-2xl border p-4 sm:p-6 space-y-5 ${p.panel} ${p.monoFont}`}>
      {/* Header */}
      <div className={`flex flex-wrap items-center justify-between gap-3 pb-4 border-b ${p.border}`}>
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${p.accentIconBox}`}>
            <Lock size={18} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className={`text-lg font-semibold leading-tight truncate vault-font-display ${p.heading}`}>TechVanta Vault Admin</h2>
              <span className={`text-xs font-medium shrink-0 ${p.accentText}`}>· Admin</span>
            </div>
            <p className={`text-xs ${p.muted}`}>Storage overview, permissions, sync status, and Main Vault management.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshFiles()}
            className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setPwOpen(true)}
            className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
          >
            <KeyRound size={13} /> Password
          </button>
          <button
            type="button"
            onClick={() => void handleLock()}
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.dangerTextBtn}`}
          >
            <LogOut size={13} /> Lock
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${
            notice.type === 'success' ? p.successBox : notice.type === 'error' ? p.dangerBox : p.infoBox
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 size={14} className="shrink-0" />
          ) : (
            <AlertCircle size={14} className="shrink-0" />
          )}
          <span>{notice.message}</span>
        </div>
      )}

      {/* Tabs */}
      <div className={`flex items-center gap-1 p-1 rounded-xl border w-fit ${p.border} ${p.subtleSurface}`}>
        <button
          type="button"
          onClick={() => setTab('overview')}
          className={`h-9 px-4 rounded-lg text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${
            tab === 'overview' ? p.primaryBtn : p.navIdle
          }`}
        >
          <LayoutDashboard size={14} /> Security & Logs
        </button>
        <button
          type="button"
          onClick={() => setTab('files')}
          className={`h-9 px-4 rounded-lg text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${
            tab === 'files' ? p.primaryBtn : p.navIdle
          }`}
        >
          <FolderOpen size={14} /> Main Vault Files
        </button>
      </div>

      {tab === 'overview' ? (
        <VaultDashboardPanel
          vaultToken={vaultToken}
          currentTheme={currentTheme}
          onSettingsUpdated={handleSettingsUpdated}
          onSessionExpired={handleSessionExpired}
          onNotify={notify}
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search size={14} className={`absolute left-3 top-1/2 -translate-y-1/2 ${p.subtle}`} />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Main Vault..."
                className={`w-full h-10 rounded-xl border pl-9 pr-3 text-xs outline-none ${p.input}`}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowTrash((v) => !v)}
                className={`h-9 px-3 rounded-lg border text-xs font-medium cursor-pointer ${
                  showTrash ? p.warningBox : p.secondaryBtn
                }`}
              >
                {showTrash ? 'Viewing Trash' : 'View Trash'}
              </button>
              <button
                type="button"
                onClick={() => void refreshFiles()}
                className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${p.secondaryBtn}`}
                aria-label="Refresh files"
              >
                <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
              </button>
              <button
                type="button"
                onClick={() => setEditorItem(null)}
                className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
              >
                <Plus size={14} /> Note
              </button>
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${p.primaryBtn}`}
              >
                <Upload size={14} /> Upload
              </button>
            </div>
          </div>

          <div className={`rounded-2xl border overflow-x-auto ${p.panelAlt}`}>
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${p.border} ${p.tableHeadBg}`}>
                <tr>
                  <th className="py-3 px-4 font-medium">Item</th>
                  <th className="py-3 px-3 font-medium hidden md:table-cell">Folder</th>
                  <th className="py-3 px-3 font-medium hidden sm:table-cell">Size</th>
                  <th className="py-3 px-3 font-medium hidden lg:table-cell">Updated</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${p.divider}`}>
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={`py-10 text-center ${p.subtle}`}>
                      {showTrash ? 'Trash is empty.' : 'No matching items found.'}
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => (
                    <tr key={item.id} className={p.tableRowHover}>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2 min-w-0 max-w-xs">
                          <span className={`text-sm font-medium truncate ${p.heading}`}>{item.name}</span>
                          {item.encrypted && <ShieldCheck size={12} className={`${p.accentText} shrink-0`} />}
                        </div>
                        <div className={`text-[11px] ${p.muted}`}>{getItemTypeLabel(item)}</div>
                      </td>
                      <td className={`py-3 px-3 hidden md:table-cell truncate max-w-[140px] ${p.muted}`}>
                        {item.folder || DEFAULT_VAULT_FOLDER}
                      </td>
                      <td className={`py-3 px-3 hidden sm:table-cell tabular-nums ${p.muted}`}>{formatBytes(item.sizeBytes)}</td>
                      <td className={`py-3 px-3 hidden lg:table-cell tabular-nums ${p.subtle}`}>{formatShortDate(item.updatedAt)}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {showTrash ? (
                            <button type="button" onClick={() => void handleRestore(item)} title="Restore" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.isMono ? '' : p.isLight ? 'text-emerald-700' : 'text-emerald-400'} ${p.hoverBg}`}>
                              <RotateCcw size={14} />
                            </button>
                          ) : (
                            <>
                              <button type="button" onClick={() => void handleDownload(item)} title="Download" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}>
                                <Download size={14} />
                              </button>
                              {item.fileType === 'text' && (
                                <button type="button" onClick={() => setEditorItem(item)} title="Edit" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}>
                                  <Pencil size={14} />
                                </button>
                              )}
                              <button type="button" onClick={() => setRenameItem(item)} title="Rename / Move" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}>
                                <FolderOpen size={14} />
                              </button>
                            </>
                          )}
                          <button type="button" onClick={() => setConfirmItem(item)} title={showTrash ? 'Delete Forever' : 'Move to Trash'} className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.isMono ? '' : p.isLight ? 'hover:text-rose-700' : 'hover:text-rose-400'} ${p.hoverBg}`}>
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
        </div>
      )}

      {editorItem !== undefined && (
        <DocumentEditorModal
          initialItem={editorItem}
          currentTheme={currentTheme}
          folders={folders}
          defaultFolder={folders[0]?.name || DEFAULT_VAULT_FOLDER}
          onSave={handleSaveDoc}
          onClose={() => setEditorItem(undefined)}
        />
      )}

      {uploadOpen && (
        <FileUploadModal
          folders={folders}
          currentTheme={currentTheme}
          defaultFolder={folders[0]?.name || DEFAULT_VAULT_FOLDER}
          apiBase="/api/vault"
          vaultToken={vaultToken}
          maxUploadMb={vaultSettings.maxUploadMb}
          defaultDuplicateMode={vaultSettings.defaultDuplicateMode}
          onItemUploaded={(item, revision) => {
            setItems((prev) => upsertItemList(prev, item));
            if (typeof revision === 'number') mainRevisionRef.current = revision;
            publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'upsert', item, timestamp: Date.now() });
          }}
          onClose={() => setUploadOpen(false)}
        />
      )}

      {renameItem && (
        <RenameMoveModal
          item={renameItem}
          currentTheme={currentTheme}
          folders={folders}
          onSave={handleRenameMove}
          onClose={() => setRenameItem(null)}
        />
      )}

      {pwOpen && (
        <PasswordSettingsModal
          mode="vault"
          currentTheme={currentTheme}
          onChangePassword={async (cur, next) => {
            const res = await vaultRequest('/api/vault/change-password', {
              method: 'POST',
              token: vaultToken,
              body: { currentPassword: cur, newPassword: next },
              retry: false
            });
            if (!res.ok) return { ok: false, error: res.errorMessage };
            clearSession('Password updated. Sign in with your new password.');
            return { ok: true };
          }}
          onClose={() => setPwOpen(false)}
        />
      )}

      {confirmItem && (
        <ConfirmActionModal
          title={confirmItem.deletedAt ? 'Delete Forever?' : 'Move to Trash?'}
          currentTheme={currentTheme}
          message={
            confirmItem.deletedAt
              ? `"${confirmItem.name}" will be permanently removed.`
              : `"${confirmItem.name}" will move to Trash where it can be restored later.`
          }
          confirmLabel={confirmItem.deletedAt ? 'Delete Forever' : 'Move to Trash'}
          tone="danger"
          onConfirm={() => {
            const target = confirmItem;
            setConfirmItem(null);
            void handleDeleteConfirm(target);
          }}
          onClose={() => setConfirmItem(null)}
        />
      )}
    </div>
  );
};

export default AdminVaultManager;
