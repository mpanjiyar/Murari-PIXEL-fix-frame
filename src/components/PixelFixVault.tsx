import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Lock,
  Unlock,
  Shield,
  Folder,
  FolderPlus,
  FileText,
  File as FileIcon,
  Image as ImageIcon,
  Archive,
  Search,
  Plus,
  Upload,
  Download,
  Edit3,
  Trash2,
  FolderInput,
  Eye,
  Clock,
  RefreshCw,
  ArrowLeft,
  Menu,
  X,
  LayoutGrid,
  List,
  Link as LinkIcon,
  ExternalLink,
  KeyRound,
  AlertCircle,
  Check,
  WifiOff,
  Pencil
} from 'lucide-react';
import {
  VaultItem,
  VaultFolder,
  VaultLink,
  SyncStatus,
  VAULT_INACTIVITY_TIMEOUT_MS,
  PRIVATE_FOLDER_KEY,
  TECH_LINKS_KEY,
  DEFAULT_VAULT_FOLDER,
  DEFAULT_PRIVATE_SUBFOLDER,
  INVALID_PASSWORD_TEXT,
  formatCountdown,
  formatBytes,
  formatShortDate,
  upsertItemList,
  isSafeExternalUrl,
  isImageItem,
  isPdfItem,
  isTextItem,
  getItemTypeLabel,
  createClientRequestId,
  publishVaultBroadcast,
  subscribeVaultBroadcast
} from './vault/vaultTypes';
import { vaultRequest, fetchVaultBlob, extractVaultErrorMessage } from './vault/vaultApi';
import { VaultAuthGate } from './vault/VaultAuthGate';

// Lazy-load modals so the Vault login gate and workspace open immediately with minimal JS
const ItemPreviewModal = React.lazy(() => import('./vault/VaultModals').then((m) => ({ default: m.ItemPreviewModal })));
const DocumentEditorModal = React.lazy(() => import('./vault/VaultModals').then((m) => ({ default: m.DocumentEditorModal })));
const FileUploadModal = React.lazy(() => import('./vault/VaultModals').then((m) => ({ default: m.FileUploadModal })));
const RenameMoveModal = React.lazy(() => import('./vault/VaultModals').then((m) => ({ default: m.RenameMoveModal })));
const FolderFormModal = React.lazy(() => import('./vault/VaultModals').then((m) => ({ default: m.FolderFormModal })));
const PasswordSettingsModal = React.lazy(() => import('./vault/VaultModals').then((m) => ({ default: m.PasswordSettingsModal })));
const ConfirmDeleteModal = React.lazy(() => import('./vault/VaultModals').then((m) => ({ default: m.ConfirmDeleteModal })));

export type { VaultItem, VaultFolder, VaultLink };

export interface PixelFixVaultProps {
  isOpen: boolean;
  onClose: () => void;
  currentTheme?: 'normal' | 'mono' | 'light' | string;
  isFullScreenPage?: boolean;
  onBackToWebsite?: () => void;
  onSessionTimeout?: () => void;
  isEmbeddedTab?: boolean;
}

type TypeFilter = 'all' | 'text' | 'files' | 'images' | 'pdf';

export const PixelFixVault: React.FC<PixelFixVaultProps> = ({
  isOpen,
  onClose,
  isFullScreenPage = false,
  onBackToWebsite,
  onSessionTimeout,
  isEmbeddedTab = false
}) => {
  const tabSourceIdRef = useRef<string>(createClientRequestId('tab'));

  // Auth initialization flags (optimistic defaults so UI renders immediately without waiting)
  const [vaultInitialized, setVaultInitialized] = useState<boolean>(true);
  const [privateInitialized, setPrivateInitialized] = useState<boolean>(true);
  const [adminResetAvailable, setAdminResetAvailable] = useState<boolean>(true);
  const [ownerGoogleResetAvailable, setOwnerGoogleResetAvailable] = useState<boolean>(true);

  // Strict in-memory tokens (NEVER persisted in browser storage)
  const [vaultToken, setVaultToken] = useState<string | null>(null);
  const vaultTokenRef = useRef<string | null>(null);
  const initialVaultStreamTicketRef = useRef<string | null>(null);
  const [vaultLockReason, setVaultLockReason] = useState<string | null>(null);
  const [vaultNeedsReload, setVaultNeedsReload] = useState<boolean>(false);

  const [privateToken, setPrivateToken] = useState<string | null>(null);
  const privateTokenRef = useRef<string | null>(null);
  const initialPrivateStreamTicketRef = useRef<string | null>(null);
  const [privateLockReason, setPrivateLockReason] = useState<string | null>(null);

  // Main Vault data
  const [items, setItems] = useState<VaultItem[]>([]);
  const [folders, setFolders] = useState<VaultFolder[]>([]);
  const [isLoadingVault, setIsLoadingVault] = useState<boolean>(false);
  const vaultRevisionRef = useRef<number>(0);
  const vaultItemsCountRef = useRef<number>(0);

  // Private Folder data (strictly isolated)
  const [privateItems, setPrivateItems] = useState<VaultItem[]>([]);
  const [privateFolders, setPrivateFolders] = useState<VaultFolder[]>([]);
  const [isLoadingPrivate, setIsLoadingPrivate] = useState<boolean>(false);
  const privateRevisionRef = useRef<number>(0);
  const privateItemsCountRef = useRef<number>(0);

  // Navigation & Filters
  const [activeView, setActiveView] = useState<string>('ALL');
  const [activePrivateFolder, setActivePrivateFolder] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);

  // Sync & Session status
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('live');
  const [remainingSeconds, setRemainingSeconds] = useState<number>(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
  const deadlineRef = useRef<number>(0);
  const lastPingRef = useRef<number>(0);
  const isPingingRef = useRef<boolean>(false);

  // Modals & Toast
  const [previewItem, setPreviewItem] = useState<VaultItem | null>(null);
  const [editorState, setEditorState] = useState<{ open: boolean; item: VaultItem | null }>({ open: false, item: null });
  const [uploadOpen, setUploadOpen] = useState<boolean>(false);
  const [renameMoveItem, setRenameMoveItem] = useState<VaultItem | null>(null);
  const [folderModalState, setFolderModalState] = useState<{ open: boolean; folder: VaultFolder | null }>({
    open: false,
    folder: null
  });
  const [passwordModalMode, setPasswordModalMode] = useState<'vault' | 'private' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<
    { kind: 'item'; item: VaultItem } | { kind: 'folder'; folder: VaultFolder } | null
  >(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const isInPrivateSection = activeView === PRIVATE_FOLDER_KEY;
  const isInLinksSection = activeView === TECH_LINKS_KEY;

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    vaultItemsCountRef.current = items.length;
  }, [items.length]);

  useEffect(() => {
    privateItemsCountRef.current = privateItems.length;
  }, [privateItems.length]);

  // Load non-sensitive auth initialization flags
  useEffect(() => {
    if (!isOpen && !isFullScreenPage && !isEmbeddedTab) return;
    let active = true;
    vaultRequest('/api/vault/auth-status', { method: 'GET', retry: true })
      .then((res) => {
        if (!active) return;
        if (res.needsPageReload) {
          setVaultLockReason(res.errorMessage);
          setVaultNeedsReload(true);
          return;
        }
        if (!res.ok || !res.data?.success) return;
        setVaultNeedsReload(false);
        setVaultInitialized(Boolean(res.data.initialized));
        setPrivateInitialized(Boolean(res.data.privateInitialized));
        setAdminResetAvailable(Boolean(res.data.adminResetAvailable));
        if (typeof res.data.ownerGoogleResetAvailable === 'boolean') {
          setOwnerGoogleResetAvailable(res.data.ownerGoogleResetAvailable);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, isFullScreenPage, isEmbeddedTab]);

  // Lock Private Folder only
  const lockPrivateFolder = useCallback((reason?: string, notifyServer = true) => {
    const activeVaultTok = vaultTokenRef.current;
    const activePrivTok = privateTokenRef.current;
    privateTokenRef.current = null;
    privateRevisionRef.current = 0;
    privateItemsCountRef.current = 0;
    setPrivateToken(null);
    setPrivateItems([]);
    setPrivateFolders([]);
    setActivePrivateFolder('ALL');
    if (reason) setPrivateLockReason(reason);

    if (notifyServer && activeVaultTok && activePrivTok) {
      fetch('/api/vault/private-folder/lock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeVaultTok}`,
          'x-private-folder-token': activePrivTok
        },
        body: JSON.stringify({ privateToken: activePrivTok }),
        keepalive: true
      }).catch(() => {});
    }
  }, []);

  // Lock entire Vault (and Private Folder)
  const lockVault = useCallback(
    (reason?: string, isTimeout = false) => {
      const activeVaultTok = vaultTokenRef.current;
      vaultTokenRef.current = null;
      privateTokenRef.current = null;
      deadlineRef.current = 0;
      vaultRevisionRef.current = 0;
      privateRevisionRef.current = 0;
      vaultItemsCountRef.current = 0;
      privateItemsCountRef.current = 0;

      if (activeVaultTok) {
        fetch('/api/vault/lock', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeVaultTok}`
          },
          body: JSON.stringify({ token: activeVaultTok }),
          keepalive: true
        }).catch(() => {});
      }

      setVaultToken(null);
      setPrivateToken(null);
      setItems([]);
      setFolders([]);
      setPrivateItems([]);
      setPrivateFolders([]);
      setPreviewItem(null);
      setEditorState({ open: false, item: null });
      setUploadOpen(false);
      setRenameMoveItem(null);
      setFolderModalState({ open: false, folder: null });
      setPasswordModalMode(null);
      setDeleteTarget(null);
      setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
      setSyncStatus('live');
      if (reason) setVaultLockReason(reason);
      if (isTimeout && onSessionTimeout) {
        onSessionTimeout();
      }
    },
    [onSessionTimeout]
  );

  // Keepalive ping that silently refreshes HMAC tokens in refs without resetting effects
  const pingSession = useCallback(
    async (force = false) => {
      const tok = vaultTokenRef.current;
      if (!tok || isPingingRef.current) return;
      const now = Date.now();
      if (!force && now - lastPingRef.current < 25000) return;

      isPingingRef.current = true;
      lastPingRef.current = now;
      try {
        const res = await vaultRequest('/api/vault/session/ping', {
          method: 'POST',
          token: tok,
          privateToken: privateTokenRef.current,
          retry: false
        });
        if (res.status === 401 && res.data?.code === 'VAULT_AUTH_REQUIRED') {
          lockVault('Vault session expired. Please sign in again.', true);
          return;
        }
        if (res.ok && res.data?.success) {
          if (typeof res.data.token === 'string' && res.data.token) {
            vaultTokenRef.current = res.data.token;
          }
          if (typeof res.data.privateToken === 'string' && res.data.privateToken) {
            privateTokenRef.current = res.data.privateToken;
          } else if (privateTokenRef.current && res.data.privateActive === false) {
            lockPrivateFolder('Private Folder session expired. Please unlock again.', false);
          }
          if (typeof res.data.expiresIn === 'number') {
            deadlineRef.current = Date.now() + res.data.expiresIn * 1000;
            setRemainingSeconds(Math.max(0, Math.ceil(res.data.expiresIn)));
          }
        }
      } finally {
        isPingingRef.current = false;
      }
    },
    [lockVault, lockPrivateFolder]
  );

  // Fetch Main Vault items + folders (supports lightweight ?since=<rev> delta check)
  const fetchVaultData = useCallback(
    async (deltaOnly = false): Promise<boolean> => {
      const tok = vaultTokenRef.current;
      if (!tok) return false;
      if (!deltaOnly) {
        setIsLoadingVault(true);
        setSyncStatus('syncing');
      }
      try {
        const useDelta = deltaOnly && vaultRevisionRef.current > 0 && vaultItemsCountRef.current > 0;
        const url = useDelta ? `/api/vault/items?since=${vaultRevisionRef.current}` : '/api/vault/items';
        const res = await vaultRequest(url, { method: 'GET', token: tok, retry: !deltaOnly });

        if (res.status === 401 && res.data?.code === 'VAULT_AUTH_REQUIRED') {
          lockVault('Vault session expired. Please sign in again.', true);
          return false;
        }
        if (!res.ok || !res.data?.success) {
          if (!deltaOnly) setSyncStatus('offline');
          return false;
        }

        if (typeof res.data.revision === 'number') {
          vaultRevisionRef.current = res.data.revision;
        }
        if (!res.data.unchanged) {
          if (Array.isArray(res.data.items)) {
            vaultItemsCountRef.current = res.data.items.length;
            setItems(res.data.items);
          }
          if (Array.isArray(res.data.folders)) {
            setFolders(res.data.folders);
          }
        }
        setSyncStatus('live');
        return true;
      } finally {
        if (!deltaOnly) setIsLoadingVault(false);
      }
    },
    [lockVault]
  );

  // Fetch Private Folder items + folders (supports lightweight ?since=<rev> delta check)
  const fetchPrivateData = useCallback(
    async (deltaOnly = false): Promise<boolean> => {
      const tok = vaultTokenRef.current;
      const pTok = privateTokenRef.current;
      if (!tok || !pTok) return false;
      if (!deltaOnly) setIsLoadingPrivate(true);
      try {
        const useDelta = deltaOnly && privateRevisionRef.current > 0 && privateItemsCountRef.current > 0;
        const url = useDelta
          ? `/api/vault/private-folder/items?since=${privateRevisionRef.current}`
          : '/api/vault/private-folder/items';
        const res = await vaultRequest(url, { method: 'GET', token: tok, privateToken: pTok, retry: !deltaOnly });

        if (res.status === 401) {
          if (res.data?.code === 'VAULT_AUTH_REQUIRED') {
            lockVault('Vault session expired. Please sign in again.', true);
          } else {
            lockPrivateFolder('Private Folder session expired. Please unlock again.', false);
          }
          return false;
        }
        if (!res.ok || !res.data?.success) {
          return false;
        }
        if (typeof res.data.revision === 'number') {
          privateRevisionRef.current = res.data.revision;
        }
        if (!res.data.unchanged) {
          if (Array.isArray(res.data.items)) {
            privateItemsCountRef.current = res.data.items.length;
            setPrivateItems(res.data.items);
          }
          if (Array.isArray(res.data.folders)) {
            setPrivateFolders(res.data.folders);
          }
        }
        return true;
      } finally {
        if (!deltaOnly) setIsLoadingPrivate(false);
      }
    },
    [lockVault, lockPrivateFolder]
  );

  // Wall-clock 5-minute inactivity countdown clock
  useEffect(() => {
    if (!vaultToken) return;
    let locked = false;
    if (!deadlineRef.current || deadlineRef.current <= Date.now()) {
      deadlineRef.current = Date.now() + VAULT_INACTIVITY_TIMEOUT_MS;
    }
    setRemainingSeconds(Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000)));

    const triggerTimeout = () => {
      if (locked) return;
      locked = true;
      lockVault('Vault locked automatically after 5 minutes of inactivity.', true);
    };

    const handleActivity = () => {
      if (locked) return;
      const now = Date.now();
      if (deadlineRef.current > 0 && now >= deadlineRef.current) {
        triggerTimeout();
        return;
      }
      deadlineRef.current = now + VAULT_INACTIVITY_TIMEOUT_MS;
      setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
      void pingSession(false);
    };

    const timer = setInterval(() => {
      if (locked || !deadlineRef.current) return;
      const diffMs = deadlineRef.current - Date.now();
      if (diffMs <= 0) {
        setRemainingSeconds(0);
        triggerTimeout();
        return;
      }
      setRemainingSeconds(Math.ceil(diffMs / 1000));
    }, 250);

    const events: Array<keyof WindowEventMap> = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach((evt) => window.addEventListener(evt, handleActivity, { passive: true }));

    return () => {
      clearInterval(timer);
      events.forEach((evt) => window.removeEventListener(evt, handleActivity));
    };
  }, [vaultToken, lockVault, pingSession]);

  // Instant cross-tab synchronization via BroadcastChannel
  useEffect(() => {
    if (!vaultToken) return;
    return subscribeVaultBroadcast(tabSourceIdRef.current, (msg) => {
      if (msg.scope === 'vault') {
        if (typeof msg.revision === 'number') vaultRevisionRef.current = Math.max(vaultRevisionRef.current, msg.revision);
        if (msg.action === 'upsert' && msg.item) {
          setItems((prev) => upsertItemList(prev, msg.item!));
        } else if (msg.action === 'delete' && msg.id) {
          setItems((prev) => prev.filter((it) => it.id !== msg.id));
        } else if (msg.action === 'folders' && Array.isArray(msg.folders)) {
          setFolders(msg.folders);
        } else if (msg.action === 'sync') {
          void fetchVaultData(true);
        }
      } else if (msg.scope === 'private' && privateTokenRef.current) {
        if (typeof msg.revision === 'number') privateRevisionRef.current = Math.max(privateRevisionRef.current, msg.revision);
        if (msg.action === 'upsert' && msg.item) {
          setPrivateItems((prev) => upsertItemList(prev, msg.item!));
        } else if (msg.action === 'delete' && msg.id) {
          setPrivateItems((prev) => prev.filter((it) => it.id !== msg.id));
        } else if (msg.action === 'folders' && Array.isArray(msg.folders)) {
          setPrivateFolders(msg.folders);
        } else if (msg.action === 'sync') {
          void fetchPrivateData(true);
        }
      }
    });
  }, [vaultToken, fetchVaultData, fetchPrivateData]);

  // Resilient Main Vault SSE + Adaptive Delta Fallback Sync
  useEffect(() => {
    if (!vaultToken) return;

    let cancelled = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let sseOpen = false;
    let attempt = 0;
    let pollFailures = 0;

    const closeSse = () => {
      sseOpen = false;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (es) {
        try {
          es.close();
        } catch {}
        es = null;
      }
    };

    const stopPoll = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const startPoll = () => {
      if (pollTimer || cancelled) return;
      pollTimer = setInterval(async () => {
        if (cancelled || sseOpen || !vaultTokenRef.current || document.hidden) return;
        const ok = await fetchVaultData(true);
        if (cancelled) return;
        if (ok) {
          pollFailures = 0;
          setSyncStatus('live');
        } else {
          pollFailures += 1;
          if (pollFailures >= 2 || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
            setSyncStatus('offline');
          }
        }
      }, 3500);
    };

    const scheduleReconnect = () => {
      if (cancelled || !vaultTokenRef.current) return;
      startPoll();
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('offline');
      }
      const delay = Math.min(20000, 1500 * Math.pow(2, attempt));
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        void connect(true);
      }, delay);
    };

    const connect = async (isReconnect: boolean) => {
      if (cancelled || !vaultTokenRef.current) return;
      closeSse();

      let ticket = !isReconnect ? initialVaultStreamTicketRef.current : null;
      if (ticket) {
        initialVaultStreamTicketRef.current = null;
      } else {
        const ticketRes = await vaultRequest('/api/vault/stream-ticket', {
          method: 'POST',
          token: vaultTokenRef.current,
          retry: true
        });
        if (cancelled) return;

        if (ticketRes.status === 401 && ticketRes.data?.code === 'VAULT_AUTH_REQUIRED') {
          lockVault('Vault session expired. Please sign in again.', true);
          return;
        }
        if (!ticketRes.ok || !ticketRes.data?.ticket) {
          scheduleReconnect();
          return;
        }
        ticket = ticketRes.data.ticket;
      }

      const source = new EventSource(`/api/vault/events?ticket=${encodeURIComponent(ticket)}`, {
        withCredentials: true
      });
      es = source;

      source.addEventListener('connected', () => {
        attempt = 0;
        pollFailures = 0;
        sseOpen = true;
        stopPoll();
        setSyncStatus('live');
        if (isReconnect) {
          void fetchVaultData(true);
        }
      });

      source.addEventListener('vault:item_upsert', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload?.revision === 'number') vaultRevisionRef.current = payload.revision;
          if (payload?.item) {
            setItems((prev) => upsertItemList(prev, payload.item));
            setPreviewItem((cur) => (cur && cur.id === payload.item.id ? payload.item : cur));
          }
        } catch {}
      });

      source.addEventListener('vault:item_delete', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload?.revision === 'number') vaultRevisionRef.current = payload.revision;
          if (payload?.id) {
            setItems((prev) => prev.filter((it) => it.id !== payload.id));
            setPreviewItem((cur) => (cur && cur.id === payload.id ? null : cur));
          }
        } catch {}
      });

      source.addEventListener('vault:items_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload?.revision === 'number') vaultRevisionRef.current = payload.revision;
          if (Array.isArray(payload?.items)) setItems(payload.items);
        } catch {}
      });

      source.addEventListener('vault:folders_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload?.revision === 'number') vaultRevisionRef.current = payload.revision;
          if (Array.isArray(payload?.folders)) setFolders(payload.folders);
        } catch {}
      });

      source.addEventListener('session_locked', () => {
        closeSse();
        stopPoll();
        lockVault('Vault session was locked or expired.', true);
      });

      source.onerror = () => {
        if (cancelled) return;
        closeSse();
        scheduleReconnect();
      };
    };

    void connect(false);

    const onOnline = () => {
      if (cancelled || !vaultTokenRef.current) return;
      attempt = 0;
      pollFailures = 0;
      setSyncStatus('syncing');
      void fetchVaultData(true);
      void connect(true);
    };

    const onOffline = () => {
      if (!cancelled) setSyncStatus('offline');
    };

    const onVisibility = () => {
      if (!document.hidden && !cancelled && vaultTokenRef.current) {
        void fetchVaultData(true);
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
      closeSse();
      stopPoll();
    };
  }, [vaultToken, fetchVaultData, lockVault]);

  // Resilient Private Folder SSE + Adaptive Delta Fallback Sync
  useEffect(() => {
    if (!vaultToken || !privateToken) return;

    let cancelled = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let sseOpen = false;
    let attempt = 0;

    const closeSse = () => {
      sseOpen = false;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (es) {
        try {
          es.close();
        } catch {}
        es = null;
      }
    };

    const stopPoll = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const startPoll = () => {
      if (pollTimer || cancelled) return;
      pollTimer = setInterval(() => {
        if (cancelled || sseOpen || !vaultTokenRef.current || !privateTokenRef.current || document.hidden) return;
        void fetchPrivateData(true);
      }, 3500);
    };

    const scheduleReconnect = () => {
      if (cancelled || !vaultTokenRef.current || !privateTokenRef.current) return;
      startPoll();
      const delay = Math.min(20000, 1500 * Math.pow(2, attempt));
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        void connect(true);
      }, delay);
    };

    const connect = async (isReconnect: boolean) => {
      if (cancelled || !vaultTokenRef.current || !privateTokenRef.current) return;
      closeSse();

      let ticket: string | null = null;
      if (!isReconnect && initialPrivateStreamTicketRef.current) {
        ticket = initialPrivateStreamTicketRef.current;
        initialPrivateStreamTicketRef.current = null;
      }

      if (!ticket) {
        const ticketRes = await vaultRequest('/api/vault/private-folder/stream-ticket', {
          method: 'POST',
          token: vaultTokenRef.current,
          privateToken: privateTokenRef.current,
          retry: true
        });
        if (cancelled) return;

        if (ticketRes.status === 401) {
          if (ticketRes.data?.code === 'VAULT_AUTH_REQUIRED') {
            lockVault('Vault session expired. Please sign in again.', true);
          } else {
            lockPrivateFolder('Private Folder session expired. Please unlock again.', false);
          }
          return;
        }
        if (!ticketRes.ok || !ticketRes.data?.ticket) {
          scheduleReconnect();
          return;
        }
        ticket = ticketRes.data.ticket;
      }

      const source = new EventSource(
        `/api/vault/private-folder/events?ticket=${encodeURIComponent(ticket)}`,
        { withCredentials: true }
      );
      es = source;

      source.addEventListener('connected', () => {
        attempt = 0;
        sseOpen = true;
        stopPoll();
        if (isReconnect) void fetchPrivateData(true);
      });

      source.addEventListener('private:item_upsert', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload?.revision === 'number') privateRevisionRef.current = payload.revision;
          if (payload?.item) {
            setPrivateItems((prev) => upsertItemList(prev, payload.item));
            setPreviewItem((cur) => (cur && cur.id === payload.item.id ? payload.item : cur));
          }
        } catch {}
      });

      source.addEventListener('private:item_delete', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload?.revision === 'number') privateRevisionRef.current = payload.revision;
          if (payload?.id) {
            setPrivateItems((prev) => prev.filter((it) => it.id !== payload.id));
            setPreviewItem((cur) => (cur && cur.id === payload.id ? null : cur));
          }
        } catch {}
      });

      source.addEventListener('private:items_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload?.revision === 'number') privateRevisionRef.current = payload.revision;
          if (Array.isArray(payload?.items)) setPrivateItems(payload.items);
        } catch {}
      });

      source.addEventListener('private:folders_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload?.revision === 'number') privateRevisionRef.current = payload.revision;
          if (Array.isArray(payload?.folders)) setPrivateFolders(payload.folders);
        } catch {}
      });

      source.addEventListener('session_locked', () => {
        closeSse();
        stopPoll();
        lockPrivateFolder('Private Folder session was locked.', false);
      });

      source.onerror = () => {
        if (cancelled) return;
        closeSse();
        scheduleReconnect();
      };
    };

    void connect(false);

    return () => {
      cancelled = true;
      closeSse();
      stopPoll();
    };
  }, [vaultToken, privateToken, fetchPrivateData, lockVault, lockPrivateFolder]);

  // =========================================================================
  // AUTH HANDLERS
  // =========================================================================
  const applyVaultAuthSuccess = (data: any) => {
    if (Array.isArray(data.items)) {
      vaultItemsCountRef.current = data.items.length;
      setItems(data.items);
    }
    if (Array.isArray(data.folders)) {
      setFolders(data.folders);
    }
    if (typeof data.revision === 'number') {
      vaultRevisionRef.current = data.revision;
    }
    const ttlSeconds = typeof data.expiresIn === 'number' ? data.expiresIn : Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000);
    deadlineRef.current = Date.now() + ttlSeconds * 1000;
    lastPingRef.current = Date.now();
    setRemainingSeconds(ttlSeconds);
    setVaultInitialized(true);
    setVaultLockReason(null);
    setSyncStatus('live');
    initialVaultStreamTicketRef.current = typeof data.streamTicket === 'string' ? data.streamTicket : null;
    vaultTokenRef.current = data.token;
    setVaultToken(data.token);
  };

  const applyPrivateAuthSuccess = (data: any) => {
    if (Array.isArray(data.items)) {
      privateItemsCountRef.current = data.items.length;
      setPrivateItems(data.items);
    }
    if (Array.isArray(data.folders)) {
      setPrivateFolders(data.folders);
    }
    if (typeof data.revision === 'number') {
      privateRevisionRef.current = data.revision;
    }
    setPrivateInitialized(true);
    setPrivateLockReason(null);
    initialPrivateStreamTicketRef.current = typeof data.streamTicket === 'string' ? data.streamTicket : null;
    privateTokenRef.current = data.privateToken;
    setPrivateToken(data.privateToken);
  };

  const handleUnlockVault = async (password: string): Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }> => {
    const res = await vaultRequest('/api/vault/auth', {
      method: 'POST',
      body: { password },
      retry: true
    });
    if (res.needsPageReload) {
      return { ok: false, error: res.errorMessage, needsPageReload: true };
    }
    if (res.status === 428 || res.data?.code === 'VAULT_UNINITIALIZED') {
      setVaultInitialized(false);
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, 'Please create a Vault password to continue.') };
    }
    if (res.status === 401 && (res.data?.code === 'INVALID_VAULT_PASSWORD' || res.data?.error === INVALID_PASSWORD_TEXT)) {
      return { ok: false, error: INVALID_PASSWORD_TEXT };
    }
    if (res.status === 403 || res.status === 401) {
      return {
        ok: false,
        error: extractVaultErrorMessage(
          res.data?.error,
          "This device's browser session could not reach the Vault server. Tap Refresh Page and try again."
        ),
        needsPageReload: true
      };
    }
    if (!res.ok || !res.data?.success || !res.data?.token) {
      return { ok: false, error: extractVaultErrorMessage(res.data?.error || res.errorMessage, 'Unable to unlock Vault right now.') };
    }
    setVaultNeedsReload(false);
    applyVaultAuthSuccess(res.data);
    return { ok: true };
  };

  const handleSetupVaultPassword = async (password: string): Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }> => {
    const res = await vaultRequest('/api/vault/setup-password', {
      method: 'POST',
      body: { password },
      retry: true
    });
    if (res.needsPageReload) {
      return { ok: false, error: res.errorMessage, needsPageReload: true };
    }
    if (!res.ok || !res.data?.success || !res.data?.token) {
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Could not configure Vault password.') };
    }
    setVaultNeedsReload(false);
    applyVaultAuthSuccess(res.data);
    return { ok: true };
  };

  const handleAdminResetVaultPassword = async (adminKey: string, newPassword: string): Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }> => {
    const res = await vaultRequest('/api/vault/admin-reset-password', {
      method: 'POST',
      body: { adminKey, target: 'vault', newPassword },
      retry: true
    });
    if (res.needsPageReload) {
      return { ok: false, error: res.errorMessage, needsPageReload: true };
    }
    if (!res.ok || !res.data?.success || !res.data?.token) {
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Could not reset Vault password.') };
    }
    setVaultNeedsReload(false);
    applyVaultAuthSuccess(res.data);
    showToast('success', 'Vault password reset successfully.');
    return { ok: true };
  };

  const performOwnerGoogleReset = async (
    target: 'vault' | 'private',
    newPassword: string
  ): Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }> => {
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
        token: target === 'private' ? vaultTokenRef.current : null,
        body: { idToken, target, newPassword },
        retry: true
      });
      if (res.needsPageReload) {
        return { ok: false, error: res.errorMessage, needsPageReload: true };
      }
      if (!res.ok || !res.data?.success) {
        return {
          ok: false,
          error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Google owner verification failed.')
        };
      }
      if (target === 'private') {
        if (res.data.privateToken) applyPrivateAuthSuccess(res.data);
        showToast('success', 'Private Folder password reset successfully.');
        return { ok: true };
      }
      if (!res.data.token) {
        return { ok: false, error: 'Password updated, please sign in with your new password.' };
      }
      setVaultNeedsReload(false);
      applyVaultAuthSuccess(res.data);
      showToast('success', 'Vault password reset successfully.');
      return { ok: true };
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        return { ok: false, error: 'Google sign-in window was closed. Please try again.' };
      }
      if (err?.code === 'auth/popup-blocked') {
        return { ok: false, error: 'Popup was blocked by your browser. Please allow popups or use Admin Key reset.' };
      }
      return { ok: false, error: extractVaultErrorMessage(err, 'Could not complete Google owner verification.') };
    }
  };

  const handleOwnerGoogleResetVaultPassword = (newPassword: string) =>
    performOwnerGoogleReset('vault', newPassword);

  const handleOwnerGoogleResetPrivatePassword = (newPassword: string) =>
    performOwnerGoogleReset('private', newPassword);

  const handleUnlockPrivateFolder = async (password: string): Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }> => {
    const tok = vaultTokenRef.current;
    if (!tok) return { ok: false, error: 'Main Vault session is required.' };
    const res = await vaultRequest('/api/vault/private-folder/auth', {
      method: 'POST',
      token: tok,
      body: { password },
      retry: true
    });
    if (res.needsPageReload) {
      return { ok: false, error: res.errorMessage, needsPageReload: true };
    }
    if (res.status === 428 || res.data?.code === 'PRIVATE_FOLDER_UNINITIALIZED') {
      setPrivateInitialized(false);
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, 'Please set a Private Folder password.') };
    }
    if (res.status === 401) {
      if (res.data?.code === 'VAULT_AUTH_REQUIRED') {
        lockVault('Vault session expired. Please sign in again.', true);
        return { ok: false, error: 'Vault session expired.' };
      }
      if (res.data?.code === 'INVALID_PRIVATE_PASSWORD' || res.data?.error === INVALID_PASSWORD_TEXT) {
        return { ok: false, error: INVALID_PASSWORD_TEXT };
      }
      return {
        ok: false,
        error: extractVaultErrorMessage(res.data?.error, 'Session check failed. Tap Refresh Page and try again.'),
        needsPageReload: true
      };
    }
    if (!res.ok || !res.data?.success || !res.data?.privateToken) {
      return { ok: false, error: extractVaultErrorMessage(res.data?.error || res.errorMessage, 'Unable to unlock Private Folder.') };
    }
    applyPrivateAuthSuccess(res.data);
    return { ok: true };
  };

  const handleSetupPrivatePassword = async (password: string): Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }> => {
    const tok = vaultTokenRef.current;
    if (!tok) return { ok: false, error: 'Main Vault session is required.' };
    const res = await vaultRequest('/api/vault/private-folder/setup-password', {
      method: 'POST',
      token: tok,
      body: { password },
      retry: false
    });
    if (res.needsPageReload) {
      return { ok: false, error: res.errorMessage, needsPageReload: true };
    }
    if (!res.ok || !res.data?.success || !res.data?.privateToken) {
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Could not configure password.') };
    }
    applyPrivateAuthSuccess(res.data);
    return { ok: true };
  };

  const handleAdminResetPrivatePassword = async (adminKey: string, newPassword: string): Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }> => {
    const res = await vaultRequest('/api/vault/admin-reset-password', {
      method: 'POST',
      token: vaultTokenRef.current,
      body: { adminKey, target: 'private', newPassword },
      retry: false
    });
    if (res.needsPageReload) {
      return { ok: false, error: res.errorMessage, needsPageReload: true };
    }
    if (!res.ok || !res.data?.success) {
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Could not reset password.') };
    }
    if (res.data.privateToken) {
      applyPrivateAuthSuccess(res.data);
    }
    showToast('success', 'Private Folder password reset successfully.');
    return { ok: true };
  };

  // =========================================================================
  // CRUD HANDLERS (SHARED BETWEEN MAIN VAULT & PRIVATE FOLDER)
  // =========================================================================
  const handleSaveDocument = async (payload: {
    id?: string;
    name: string;
    description: string;
    folder: string;
    content: string;
    links: VaultLink[];
    isProtected?: boolean;
    expectedUpdatedAt?: string;
    forceOverwrite?: boolean;
    clientRequestId: string;
  }): Promise<{ ok: boolean; error?: string; conflictItem?: VaultItem }> => {
    const tok = vaultTokenRef.current;
    if (!tok) return { ok: false, error: 'Session expired. Please sign in again.' };

    const isPriv = isInPrivateSection;
    const url = isPriv ? '/api/vault/private-folder/document' : '/api/vault/document';

    setSyncStatus('syncing');
    const res = await vaultRequest(url, {
      method: 'POST',
      token: tok,
      privateToken: isPriv ? privateTokenRef.current : null,
      body: payload,
      retry: true
    });

    if (res.status === 409 && res.data?.code === 'SYNC_CONFLICT' && res.data?.serverItem) {
      setSyncStatus('live');
      return {
        ok: false,
        error: extractVaultErrorMessage(res.data.error, 'A newer version exists on the server.'),
        conflictItem: res.data.serverItem
      };
    }

    if (res.status === 401) {
      if (res.data?.code === 'VAULT_AUTH_REQUIRED') {
        lockVault('Vault session expired. Please sign in again.', true);
      } else if (isPriv) {
        lockPrivateFolder('Private Folder session expired.', false);
      }
      return { ok: false, error: 'Session expired.' };
    }

    if (!res.ok || !res.data?.success || !res.data?.item) {
      setSyncStatus(res.networkError ? 'offline' : 'live');
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Could not save document.') };
    }

    const savedItem: VaultItem = res.data.item;
    if (isPriv) {
      if (typeof res.data.revision === 'number') privateRevisionRef.current = res.data.revision;
      setPrivateItems((prev) => upsertItemList(prev, savedItem));
    } else {
      if (typeof res.data.revision === 'number') vaultRevisionRef.current = res.data.revision;
      setItems((prev) => upsertItemList(prev, savedItem));
    }
    setPreviewItem((cur) => (cur && cur.id === savedItem.id ? savedItem : cur));
    publishVaultBroadcast({
      sourceId: tabSourceIdRef.current,
      scope: isPriv ? 'private' : 'vault',
      action: 'upsert',
      item: savedItem,
      revision: res.data.revision,
      timestamp: Date.now()
    });
    setSyncStatus('live');
    showToast('success', payload.id ? 'Document updated.' : 'Document created.');
    return { ok: true };
  };

  const handleUploadFile = async (payload: {
    fileName: string;
    name: string;
    description: string;
    folder: string;
    mimeType: string;
    base64Data: string;
    clientRequestId: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const tok = vaultTokenRef.current;
    if (!tok) return { ok: false, error: 'Session expired.' };

    const isPriv = isInPrivateSection;
    const url = isPriv ? '/api/vault/private-folder/upload' : '/api/vault/upload';

    setSyncStatus('syncing');
    const res = await vaultRequest(url, {
      method: 'POST',
      token: tok,
      privateToken: isPriv ? privateTokenRef.current : null,
      body: payload,
      timeoutMs: 60000,
      retry: true
    });

    if (res.status === 401) {
      if (res.data?.code === 'VAULT_AUTH_REQUIRED') lockVault('Vault session expired.', true);
      else if (isPriv) lockPrivateFolder('Private Folder session expired.', false);
      return { ok: false, error: 'Session expired.' };
    }
    if (!res.ok || !res.data?.success || !res.data?.item) {
      setSyncStatus(res.networkError ? 'offline' : 'live');
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Upload failed.') };
    }

    const uploaded: VaultItem = res.data.item;
    if (isPriv) {
      if (typeof res.data.revision === 'number') privateRevisionRef.current = res.data.revision;
      setPrivateItems((prev) => upsertItemList(prev, uploaded));
    } else {
      if (typeof res.data.revision === 'number') vaultRevisionRef.current = res.data.revision;
      setItems((prev) => upsertItemList(prev, uploaded));
    }
    publishVaultBroadcast({
      sourceId: tabSourceIdRef.current,
      scope: isPriv ? 'private' : 'vault',
      action: 'upsert',
      item: uploaded,
      revision: res.data.revision,
      timestamp: Date.now()
    });
    setSyncStatus('live');
    showToast('success', `Uploaded ${uploaded.name}`);
    return { ok: true };
  };

  const handleDownloadItem = async (item: VaultItem) => {
    const tok = vaultTokenRef.current;
    if (!tok) return;
    const isPriv = isInPrivateSection;
    const url = isPriv
      ? `/api/vault/private-folder/download/${encodeURIComponent(item.id)}`
      : `/api/vault/download/${encodeURIComponent(item.id)}`;
    try {
      const res = await fetchVaultBlob(url, tok, isPriv ? privateTokenRef.current : null);
      if (!res.ok || !res.blob) {
        showToast('error', 'Download failed. Please try again.');
        return;
      }
      const objectUrl = URL.createObjectURL(res.blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = item.originalFileName || (isTextItem(item) ? `${item.name}.txt` : item.name);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch {
      showToast('error', 'Download failed. Check your connection.');
    }
  };

  const handleRenameMoveItem = async (payload: { name: string; folder: string; description: string }) => {
    const tok = vaultTokenRef.current;
    if (!tok || !renameMoveItem) return { ok: false, error: 'Missing item or session.' };
    const isPriv = isInPrivateSection;
    const url = isPriv
      ? `/api/vault/private-folder/items/${encodeURIComponent(renameMoveItem.id)}`
      : `/api/vault/items/${encodeURIComponent(renameMoveItem.id)}`;

    setSyncStatus('syncing');
    const res = await vaultRequest(url, {
      method: 'PATCH',
      token: tok,
      privateToken: isPriv ? privateTokenRef.current : null,
      body: payload,
      retry: true
    });
    if (!res.ok || !res.data?.success || !res.data?.item) {
      setSyncStatus(res.networkError ? 'offline' : 'live');
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Could not update item.') };
    }
    const updated: VaultItem = res.data.item;
    if (isPriv) {
      if (typeof res.data.revision === 'number') privateRevisionRef.current = res.data.revision;
      setPrivateItems((prev) => upsertItemList(prev, updated));
    } else {
      if (typeof res.data.revision === 'number') vaultRevisionRef.current = res.data.revision;
      setItems((prev) => upsertItemList(prev, updated));
    }
    setPreviewItem((cur) => (cur && cur.id === updated.id ? updated : cur));
    publishVaultBroadcast({
      sourceId: tabSourceIdRef.current,
      scope: isPriv ? 'private' : 'vault',
      action: 'upsert',
      item: updated,
      revision: res.data.revision,
      timestamp: Date.now()
    });
    setSyncStatus('live');
    showToast('success', 'Item updated.');
    return { ok: true };
  };

  const handleSaveFolder = async (payload: { name: string; color: string; clientRequestId: string }) => {
    const tok = vaultTokenRef.current;
    if (!tok) return { ok: false, error: 'Session expired.' };
    const isPriv = isInPrivateSection;
    const editing = folderModalState.folder;
    const base = isPriv ? '/api/vault/private-folder/folders' : '/api/vault/folders';
    const url = editing ? `${base}/${encodeURIComponent(editing.id)}` : base;

    setSyncStatus('syncing');
    const res = await vaultRequest(url, {
      method: editing ? 'PATCH' : 'POST',
      token: tok,
      privateToken: isPriv ? privateTokenRef.current : null,
      body: payload,
      retry: true
    });
    if (!res.ok || !res.data?.success) {
      setSyncStatus(res.networkError ? 'offline' : 'live');
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Could not save folder.') };
    }
    if (isPriv) {
      if (typeof res.data.revision === 'number') privateRevisionRef.current = res.data.revision;
      if (Array.isArray(res.data.folders)) setPrivateFolders(res.data.folders);
      if (Array.isArray(res.data.items)) setPrivateItems(res.data.items);
      if (editing && activePrivateFolder === editing.name) setActivePrivateFolder(payload.name);
    } else {
      if (typeof res.data.revision === 'number') vaultRevisionRef.current = res.data.revision;
      if (Array.isArray(res.data.folders)) setFolders(res.data.folders);
      if (Array.isArray(res.data.items)) setItems(res.data.items);
      if (editing && activeView === editing.name) setActiveView(payload.name);
    }
    publishVaultBroadcast({
      sourceId: tabSourceIdRef.current,
      scope: isPriv ? 'private' : 'vault',
      action: 'sync',
      revision: res.data.revision,
      timestamp: Date.now()
    });
    setSyncStatus('live');
    showToast('success', editing ? 'Folder updated.' : 'Folder created.');
    return { ok: true };
  };

  const handleConfirmDelete = async (): Promise<{ ok: boolean; error?: string }> => {
    const tok = vaultTokenRef.current;
    if (!tok || !deleteTarget) return { ok: false, error: 'Nothing selected.' };
    const isPriv = isInPrivateSection;

    setSyncStatus('syncing');
    if (deleteTarget.kind === 'item') {
      const id = deleteTarget.item.id;
      const url = isPriv
        ? `/api/vault/private-folder/items/${encodeURIComponent(id)}`
        : `/api/vault/items/${encodeURIComponent(id)}`;
      const res = await vaultRequest(url, {
        method: 'DELETE',
        token: tok,
        privateToken: isPriv ? privateTokenRef.current : null,
        retry: true
      });
      if (!res.ok || !res.data?.success) {
        setSyncStatus(res.networkError ? 'offline' : 'live');
        return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Could not delete item.') };
      }
      if (isPriv) {
        if (typeof res.data.revision === 'number') privateRevisionRef.current = res.data.revision;
        setPrivateItems((prev) => prev.filter((it) => it.id !== id));
      } else {
        if (typeof res.data.revision === 'number') vaultRevisionRef.current = res.data.revision;
        setItems((prev) => prev.filter((it) => it.id !== id));
      }
      setPreviewItem((cur) => (cur && cur.id === id ? null : cur));
      publishVaultBroadcast({
        sourceId: tabSourceIdRef.current,
        scope: isPriv ? 'private' : 'vault',
        action: 'delete',
        id,
        revision: res.data.revision,
        timestamp: Date.now()
      });
      setSyncStatus('live');
      showToast('success', 'Item deleted.');
      return { ok: true };
    }

    // Folder deletion
    const folder = deleteTarget.folder;
    const url = isPriv
      ? `/api/vault/private-folder/folders/${encodeURIComponent(folder.id)}`
      : `/api/vault/folders/${encodeURIComponent(folder.id)}`;
    const res = await vaultRequest(url, {
      method: 'DELETE',
      token: tok,
      privateToken: isPriv ? privateTokenRef.current : null,
      retry: true
    });
    if (!res.ok || !res.data?.success) {
      setSyncStatus(res.networkError ? 'offline' : 'live');
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Could not delete folder.') };
    }
    if (isPriv) {
      if (typeof res.data.revision === 'number') privateRevisionRef.current = res.data.revision;
      if (Array.isArray(res.data.folders)) setPrivateFolders(res.data.folders);
      if (Array.isArray(res.data.items)) setPrivateItems(res.data.items);
      if (activePrivateFolder === folder.name) setActivePrivateFolder('ALL');
    } else {
      if (typeof res.data.revision === 'number') vaultRevisionRef.current = res.data.revision;
      if (Array.isArray(res.data.folders)) setFolders(res.data.folders);
      if (Array.isArray(res.data.items)) setItems(res.data.items);
      if (activeView === folder.name) setActiveView('ALL');
    }
    publishVaultBroadcast({
      sourceId: tabSourceIdRef.current,
      scope: isPriv ? 'private' : 'vault',
      action: 'sync',
      revision: res.data.revision,
      timestamp: Date.now()
    });
    setSyncStatus('live');
    showToast('success', 'Folder deleted. Items were safely preserved.');
    return { ok: true };
  };

  const handleChangePassword = async (currentPassword: string, newPassword: string) => {
    const tok = vaultTokenRef.current;
    if (!tok || !passwordModalMode) return { ok: false, error: 'Session expired.' };
    const isPriv = passwordModalMode === 'private';
    const url = isPriv ? '/api/vault/private-folder/change-password' : '/api/vault/change-password';
    const res = await vaultRequest(url, {
      method: 'POST',
      token: tok,
      privateToken: isPriv ? privateTokenRef.current : null,
      body: { currentPassword, newPassword },
      retry: false
    });
    if (!res.ok || !res.data?.success) {
      return { ok: false, error: extractVaultErrorMessage(res.data?.error, res.errorMessage || 'Could not change password.') };
    }
    setTimeout(() => {
      if (isPriv) {
        lockPrivateFolder('Private Folder password changed. Please sign in with your new password.', false);
      } else {
        lockVault('Vault password changed. Please sign in with your new password.', false);
      }
    }, 850);
    return { ok: true, message: res.data.message };
  };

  // =========================================================================
  // DERIVED DATA & FILTERING
  // =========================================================================
  const activeDataset = isInPrivateSection ? privateItems : items;
  const activeFolders = isInPrivateSection ? privateFolders : folders;

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      const f = item.folder || DEFAULT_VAULT_FOLDER;
      map.set(f, (map.get(f) || 0) + 1);
    }
    return map;
  }, [items]);

  const privateFolderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of privateItems) {
      const f = item.folder || DEFAULT_PRIVATE_SUBFOLDER;
      map.set(f, (map.get(f) || 0) + 1);
    }
    return map;
  }, [privateItems]);

  const aggregatedLinks = useMemo(() => {
    const result: Array<{ title: string; url: string; sourceName: string; folder: string }> = [];
    for (const item of items) {
      if (!Array.isArray(item.links)) continue;
      for (const link of item.links) {
        if (link && isSafeExternalUrl(link.url)) {
          result.push({
            title: link.title || link.url,
            url: link.url,
            sourceName: item.name,
            folder: item.folder || DEFAULT_VAULT_FOLDER
          });
        }
      }
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return result;
    return result.filter(
      (entry) =>
        entry.title.toLowerCase().includes(q) ||
        entry.url.toLowerCase().includes(q) ||
        entry.sourceName.toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeDataset.filter((item) => {
      if (isInPrivateSection) {
        if (activePrivateFolder !== 'ALL' && (item.folder || DEFAULT_PRIVATE_SUBFOLDER) !== activePrivateFolder) {
          return false;
        }
      } else if (activeView !== 'ALL' && activeView !== TECH_LINKS_KEY) {
        if ((item.folder || DEFAULT_VAULT_FOLDER) !== activeView) {
          return false;
        }
      }

      if (typeFilter === 'text' && !isTextItem(item)) return false;
      if (typeFilter === 'images' && !isImageItem(item)) return false;
      if (typeFilter === 'pdf' && !isPdfItem(item)) return false;
      if (typeFilter === 'files' && isTextItem(item)) return false;

      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q)) ||
        (item.folder && item.folder.toLowerCase().includes(q)) ||
        (item.originalFileName && item.originalFileName.toLowerCase().includes(q)) ||
        (item.content && item.content.toLowerCase().includes(q))
      );
    });
  }, [activeDataset, isInPrivateSection, activePrivateFolder, activeView, typeFilter, searchQuery]);

  const totalStorageBytes = useMemo(
    () => activeDataset.reduce((sum, item) => sum + (item.sizeBytes || 0), 0),
    [activeDataset]
  );

  const defaultTargetFolder = isInPrivateSection
    ? activePrivateFolder !== 'ALL'
      ? activePrivateFolder
      : privateFolders[0]?.name || DEFAULT_PRIVATE_SUBFOLDER
    : activeView !== 'ALL' && activeView !== TECH_LINKS_KEY && activeView !== PRIVATE_FOLDER_KEY
      ? activeView
      : folders[0]?.name || DEFAULT_VAULT_FOLDER;

  if (!isOpen && !isFullScreenPage && !isEmbeddedTab) {
    return null;
  }

  const handleExit = () => {
    if (onBackToWebsite) onBackToWebsite();
    else onClose();
  };

  const renderItemIcon = (item: VaultItem) => {
    if (isTextItem(item)) return <FileText size={16} className="text-sky-400 shrink-0" />;
    if (isImageItem(item)) return <ImageIcon size={16} className="text-emerald-400 shrink-0" />;
    if (isPdfItem(item)) return <FileIcon size={16} className="text-rose-400 shrink-0" />;
    if (item.fileType === 'zip') return <Archive size={16} className="text-amber-400 shrink-0" />;
    return <FileIcon size={16} className="text-slate-400 shrink-0" />;
  };

  const containerClasses = isEmbeddedTab
    ? 'w-full min-h-[680px] rounded-xl border border-white/10 bg-[#080a0f] text-slate-100 overflow-hidden flex flex-col'
    : 'fixed inset-0 z-[100] bg-[#080a0f] text-slate-100 flex flex-col overflow-hidden';

  // Locked state: clean focused Vault Auth Gate
  if (!vaultToken) {
    return (
      <div className={containerClasses}>
        <VaultAuthGate
          mode="vault"
          initialized={vaultInitialized}
          adminResetAvailable={adminResetAvailable}
          ownerGoogleResetAvailable={ownerGoogleResetAvailable}
          externalError={vaultLockReason}
          externalNeedsReload={vaultNeedsReload}
          onUnlock={handleUnlockVault}
          onSetupPassword={handleSetupVaultPassword}
          onAdminResetPassword={handleAdminResetVaultPassword}
          onOwnerGoogleReset={handleOwnerGoogleResetVaultPassword}
          onBack={isEmbeddedTab ? undefined : handleExit}
          onClose={isEmbeddedTab ? undefined : handleExit}
          embedded={isEmbeddedTab}
        />
      </div>
    );
  }

  const isCurrentLoading = isInPrivateSection ? isLoadingPrivate : isLoadingVault;
  const activeHeading = isInPrivateSection
    ? activePrivateFolder === 'ALL'
      ? 'Private Folder'
      : activePrivateFolder
    : isInLinksSection
      ? 'Tech Links'
      : activeView === 'ALL'
        ? 'All Files & Documents'
        : activeView;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0b0d14]">
      <div className="p-3 space-y-1">
        <button
          type="button"
          onClick={() => {
            setActiveView('ALL');
            setMobileSidebarOpen(false);
          }}
          className={`w-full h-10 px-3 rounded-lg text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
            activeView === 'ALL'
              ? 'bg-white/10 text-white'
              : 'text-slate-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <Folder size={15} className="text-[#FF5500] shrink-0" />
            <span className="truncate">All Files</span>
          </span>
          <span className="text-[11px] text-slate-400 tabular-nums">{items.length}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveView(PRIVATE_FOLDER_KEY);
            setMobileSidebarOpen(false);
          }}
          className={`w-full h-10 px-3 rounded-lg text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
            isInPrivateSection
              ? 'bg-rose-500/15 text-rose-200 border border-rose-500/25'
              : 'text-slate-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            {privateToken ? (
              <Unlock size={15} className="text-rose-400 shrink-0" />
            ) : (
              <Shield size={15} className="text-rose-400 shrink-0" />
            )}
            <span className="truncate">Private Folder</span>
          </span>
          <span className="text-[11px] text-slate-400 tabular-nums">
            {privateToken ? privateItems.length : 'Locked'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveView(TECH_LINKS_KEY);
            setMobileSidebarOpen(false);
          }}
          className={`w-full h-10 px-3 rounded-lg text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
            isInLinksSection
              ? 'bg-white/10 text-white'
              : 'text-slate-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <LinkIcon size={15} className="text-sky-400 shrink-0" />
            <span className="truncate">Tech Links</span>
          </span>
          <span className="text-[11px] text-slate-400 tabular-nums">{aggregatedLinks.length}</span>
        </button>
      </div>

      {/* Folder List */}
      <div className="px-3 pt-3 pb-1 flex items-center justify-between border-t border-white/10">
        <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
          {isInPrivateSection && privateToken ? 'Private Folders' : 'Folders'}
        </span>
        {(!isInPrivateSection || privateToken) && (
          <button
            type="button"
            onClick={() => setFolderModalState({ open: true, folder: null })}
            title="Create new folder"
            className="w-7 h-7 rounded-md text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
          >
            <FolderPlus size={14} />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-0.5">
        {isInPrivateSection && privateToken ? (
          <>
            <button
              type="button"
              onClick={() => {
                setActivePrivateFolder('ALL');
                setMobileSidebarOpen(false);
              }}
              className={`w-full h-9 px-2.5 rounded-lg text-xs flex items-center justify-between transition-colors cursor-pointer ${
                activePrivateFolder === 'ALL'
                  ? 'bg-white/10 text-white font-medium'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <span className="truncate">All Private Items</span>
              <span className="text-[11px] text-slate-500 tabular-nums">{privateItems.length}</span>
            </button>
            {privateFolders.map((folder) => {
              const isSelected = activePrivateFolder === folder.name;
              const isDefault = folder.name === DEFAULT_PRIVATE_SUBFOLDER;
              const count = privateFolderCounts.get(folder.name) || 0;
              return (
                <div
                  key={folder.id}
                  className={`group flex items-center gap-1 rounded-lg transition-colors ${
                    isSelected ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActivePrivateFolder(folder.name);
                      setMobileSidebarOpen(false);
                    }}
                    className="flex-1 h-9 px-2.5 text-xs flex items-center justify-between gap-2 min-w-0 cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: folder.color || '#F43F5E' }}
                      />
                      <span className="truncate">{folder.name}</span>
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums shrink-0">{count}</span>
                  </button>
                  {!isDefault && (
                    <div className="hidden group-hover:flex items-center pr-1">
                      <button
                        type="button"
                        onClick={() => setFolderModalState({ open: true, folder })}
                        aria-label={`Rename ${folder.name}`}
                        className="w-6 h-6 rounded text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'folder', folder })}
                        aria-label={`Delete ${folder.name}`}
                        className="w-6 h-6 rounded text-slate-400 hover:text-rose-400 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </>
        ) : (
          folders.map((folder) => {
            const isSelected = activeView === folder.name;
            const isCore = folder.name === DEFAULT_VAULT_FOLDER || folder.name === '00 – Private & Confidential';
            const count = folderCounts.get(folder.name) || 0;
            return (
              <div
                key={folder.id}
                className={`group flex items-center gap-1 rounded-lg transition-colors ${
                  isSelected ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveView(folder.name);
                    setMobileSidebarOpen(false);
                  }}
                  className="flex-1 h-9 px-2.5 text-xs flex items-center justify-between gap-2 min-w-0 cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: folder.color || '#FF5500' }}
                    />
                    <span className="truncate">{folder.name}</span>
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums shrink-0">{count}</span>
                </button>
                {!isCore && (
                  <div className="hidden group-hover:flex items-center pr-1">
                    <button
                      type="button"
                      onClick={() => setFolderModalState({ open: true, folder })}
                      aria-label={`Rename ${folder.name}`}
                      className="w-6 h-6 rounded text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ kind: 'folder', folder })}
                      aria-label={`Delete ${folder.name}`}
                      className="w-6 h-6 rounded text-slate-400 hover:text-rose-400 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Sidebar Footer */}
      <div className="p-3 border-t border-white/10 space-y-2">
        <button
          type="button"
          onClick={() => {
            setPasswordModalMode(isInPrivateSection && privateToken ? 'private' : 'vault');
            setMobileSidebarOpen(false);
          }}
          className="w-full h-9 px-3 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-white/5 flex items-center gap-2 transition-colors cursor-pointer"
        >
          <KeyRound size={14} />
          <span>{isInPrivateSection && privateToken ? 'Private Password' : 'Vault Password'}</span>
        </button>
        <div className="px-3 text-[11px] text-slate-500 tabular-nums">
          {activeDataset.length} item{activeDataset.length === 1 ? '' : 's'} · {formatBytes(totalStorageBytes)}
        </div>
      </div>
    </div>
  );

  return (
    <div className={containerClasses}>
      {/* Compact Top Workspace Bar */}
      <header className="h-14 px-3 sm:px-4 border-b border-white/10 bg-[#0b0d14] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen((v) => !v)}
            aria-label="Toggle folders menu"
            className="lg:hidden w-9 h-9 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:bg-white/5 flex items-center justify-center cursor-pointer shrink-0"
          >
            {mobileSidebarOpen ? <X size={18} /> : <Menu size={18} />}
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#FF5500]/15 border border-[#FF5500]/30 text-[#FF5500] flex items-center justify-center shrink-0">
              <Lock size={15} />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-white truncate">TechVanta Vault</h1>
            </div>
          </div>

          {/* Honest, calm sync state */}
          <div className="hidden md:flex items-center gap-1.5 pl-2 border-l border-white/10 text-xs shrink-0 whitespace-nowrap">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                syncStatus === 'live'
                  ? 'bg-emerald-400'
                  : syncStatus === 'syncing'
                    ? 'bg-sky-400'
                    : 'bg-rose-400'
              }`}
            />
            <span
              className={
                syncStatus === 'live'
                  ? 'text-slate-300'
                  : syncStatus === 'syncing'
                    ? 'text-sky-300'
                    : 'text-rose-300'
              }
            >
              {syncStatus === 'live' ? 'Live Sync' : syncStatus === 'syncing' ? 'Syncing' : 'Offline'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Wall-clock 5-min session timer */}
          <button
            type="button"
            onClick={() => void pingSession(true)}
            title="Inactivity auto-lock countdown — click to reset to 05:00"
            className={`h-9 px-2.5 rounded-lg border text-xs font-mono font-medium tabular-nums flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              remainingSeconds <= 30
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                : remainingSeconds <= 60
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-[#080a0f] border-white/10 text-slate-300 hover:border-white/20'
            }`}
          >
            <Clock size={13} />
            <span>{formatCountdown(remainingSeconds)}</span>
          </button>

          {(!isInPrivateSection || privateToken) && !isInLinksSection && (
            <>
              <button
                type="button"
                onClick={() => setEditorState({ open: true, item: null })}
                className={`h-9 px-2.5 sm:px-3.5 rounded-lg text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  isInPrivateSection ? 'bg-rose-600 hover:bg-rose-500' : 'bg-[#FF5500] hover:bg-[#e84d00]'
                }`}
              >
                <Plus size={15} />
                <span className="hidden sm:inline">New Doc</span>
              </button>

              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="h-9 px-2.5 sm:px-3 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Upload size={14} />
                <span className="hidden sm:inline">Upload</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => lockVault()}
            title="Lock Vault"
            className="h-9 px-2.5 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:bg-white/5 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Lock size={14} />
            <span className="hidden md:inline">Lock</span>
          </button>

          {!isEmbeddedTab && (
            <button
              type="button"
              onClick={handleExit}
              title="Back to website"
              className="h-9 px-2.5 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:bg-white/5 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft size={14} />
              <span className="hidden md:inline">Website</span>
            </button>
          )}
        </div>
      </header>

      {/* Low-time warning banner (<= 60s) */}
      {remainingSeconds > 0 && remainingSeconds <= 60 && (
        <div
          role="status"
          aria-live="polite"
          className={`px-4 py-2 border-b text-xs flex items-center justify-between gap-3 shrink-0 ${
            remainingSeconds <= 30
              ? 'bg-rose-500/15 border-rose-500/30 text-rose-200'
              : 'bg-amber-500/15 border-amber-500/30 text-amber-200'
          }`}
        >
          <span>
            Vault locks automatically in <strong className="tabular-nums">{formatCountdown(remainingSeconds)}</strong> due to inactivity.
          </span>
          <button
            type="button"
            onClick={() => void pingSession(true)}
            className="h-7 px-3 rounded-md bg-white/15 hover:bg-white/25 text-white font-medium cursor-pointer shrink-0"
          >
            Stay Active
          </button>
        </div>
      )}

      {/* Offline recovery banner */}
      {syncStatus === 'offline' && (
        <div className="px-4 py-2 border-b border-rose-500/25 bg-rose-500/10 text-rose-200 text-xs flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <WifiOff size={14} className="shrink-0" />
            <span>Connection interrupted. Changes will resume syncing when you reconnect.</span>
          </div>
          <button
            type="button"
            onClick={() => {
              void fetchVaultData(false);
              if (privateTokenRef.current) void fetchPrivateData(false);
            }}
            className="h-7 px-3 rounded-md bg-white/10 hover:bg-white/20 text-white font-medium flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RefreshCw size={12} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-64 border-r border-white/10 shrink-0">{sidebarContent}</aside>

        {/* Mobile Drawer Sidebar */}
        {mobileSidebarOpen && (
          <div className="lg:hidden fixed inset-0 top-14 z-[110] flex">
            <div className="w-72 max-w-[82vw] h-full border-r border-white/10 shadow-2xl">{sidebarContent}</div>
            <div
              className="flex-1 bg-black/60"
              onClick={() => setMobileSidebarOpen(false)}
            />
          </div>
        )}

        {/* Content Viewport */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-[#080a0f]">
          {isInPrivateSection && !privateToken ? (
            <div className="flex-1 overflow-y-auto">
              <VaultAuthGate
                mode="private"
                initialized={privateInitialized}
                adminResetAvailable={adminResetAvailable}
                ownerGoogleResetAvailable={ownerGoogleResetAvailable}
                externalError={privateLockReason}
                onUnlock={handleUnlockPrivateFolder}
                onSetupPassword={handleSetupPrivatePassword}
                onAdminResetPassword={handleAdminResetPrivatePassword}
                onOwnerGoogleReset={handleOwnerGoogleResetPrivatePassword}
                onBack={() => setActiveView('ALL')}
              />
            </div>
          ) : (
            <>
              {/* Workspace Toolbar */}
              <div className="px-4 sm:px-6 py-4 border-b border-white/10 space-y-3 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-semibold text-white truncate">{activeHeading}</h2>
                    <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                      {isInLinksSection
                        ? `${aggregatedLinks.length} saved link${aggregatedLinks.length === 1 ? '' : 's'}`
                        : `${visibleItems.length} of ${activeDataset.length} item${activeDataset.length === 1 ? '' : 's'}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {isInPrivateSection && privateToken && (
                      <button
                        type="button"
                        onClick={() => lockPrivateFolder()}
                        className="h-9 px-3 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <Lock size={13} />
                        <span>Lock Private</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (isInPrivateSection) void fetchPrivateData(false);
                        else void fetchVaultData(false);
                      }}
                      title="Refresh items"
                      className="w-9 h-9 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <RefreshCw size={14} className={isCurrentLoading ? 'animate-spin' : ''} />
                    </button>

                    {!isInLinksSection && (
                      <div className="flex items-center rounded-lg border border-white/10 bg-[#0b0d14] p-0.5">
                        <button
                          type="button"
                          onClick={() => setViewMode('list')}
                          aria-label="List view"
                          className={`w-8 h-8 rounded-md flex items-center justify-center cursor-pointer ${
                            viewMode === 'list' ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <List size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewMode('grid')}
                          aria-label="Grid view"
                          className={`w-8 h-8 rounded-md flex items-center justify-center cursor-pointer ${
                            viewMode === 'grid' ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <LayoutGrid size={15} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="relative flex-1">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={
                        isInLinksSection
                          ? 'Search links by title, URL, or source document...'
                          : 'Search by title, folder, filename, or text content...'
                      }
                      className="w-full h-10 bg-[#0f111a] border border-white/10 focus:border-white/25 rounded-lg pl-9 pr-8 text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition-colors"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {!isInLinksSection && (
                    <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'text', label: 'Text' },
                          { id: 'files', label: 'Files' },
                          { id: 'images', label: 'Images' },
                          { id: 'pdf', label: 'PDF' }
                        ] as Array<{ id: TypeFilter; label: string }>
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setTypeFilter(tab.id)}
                          className={`h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            typeFilter === tab.id
                              ? 'bg-white/12 text-white'
                              : 'text-slate-400 hover:text-white hover:bg-white/5'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Scrollable Content List / Grid */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {isInLinksSection ? (
                  aggregatedLinks.length === 0 ? (
                    <div className="max-w-md mx-auto py-16 text-center space-y-2">
                      <LinkIcon size={28} className="mx-auto text-slate-600" />
                      <p className="text-sm font-medium text-slate-300">No saved links found</p>
                      <p className="text-xs text-slate-500">
                        Attach reference URLs to any text document to collect them here.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#0f111a]">
                      {aggregatedLinks.map((entry, idx) => (
                        <div
                          key={`${entry.url}_${idx}`}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.02]"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-white truncate">{entry.title}</p>
                            <p className="text-xs text-slate-400 truncate mt-0.5">
                              {entry.sourceName} · {entry.folder}
                            </p>
                          </div>
                          <a
                            href={entry.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-9 px-3 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 shrink-0"
                          >
                            <span>Open</span>
                            <ExternalLink size={13} />
                          </a>
                        </div>
                      ))}
                    </div>
                  )
                ) : isCurrentLoading && activeDataset.length === 0 ? (
                  <div className="space-y-2.5">
                    {[1, 2, 3, 4].map((n) => (
                      <div key={n} className="h-16 rounded-xl bg-[#0f111a] border border-white/10 animate-pulse" />
                    ))}
                  </div>
                ) : visibleItems.length === 0 ? (
                  <div className="max-w-md mx-auto py-16 text-center space-y-4">
                    <FileText size={32} className="mx-auto text-slate-600" />
                    <div>
                      <p className="text-sm font-medium text-slate-200">
                        {searchQuery || typeFilter !== 'all' ? 'No matching items' : 'This folder is empty'}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        {searchQuery || typeFilter !== 'all'
                          ? 'Try clearing your search or switching file filters.'
                          : 'Create a text document or upload files to get started.'}
                      </p>
                    </div>
                    {!searchQuery && typeFilter === 'all' && (
                      <div className="flex items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setEditorState({ open: true, item: null })}
                          className="h-10 px-4 rounded-lg bg-[#FF5500] hover:bg-[#e84d00] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus size={14} />
                          <span>New Document</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setUploadOpen(true)}
                          className="h-10 px-4 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload size={14} />
                          <span>Upload File</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : viewMode === 'list' ? (
                  <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#0f111a]">
                    {visibleItems.map((item) => (
                      <div
                        key={item.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.025] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="w-9 h-9 rounded-lg bg-[#080a0f] border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                            {renderItemIcon(item)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-white truncate">{item.name}</span>
                              {item.isProtected && !isInPrivateSection && (
                                <Lock size={12} className="text-amber-400 shrink-0" />
                              )}
                            </div>
                            <p className="text-xs text-slate-400 truncate mt-0.5 tabular-nums">
                              {item.folder || (isInPrivateSection ? DEFAULT_PRIVATE_SUBFOLDER : DEFAULT_VAULT_FOLDER)} ·{' '}
                              {getItemTypeLabel(item)} · {formatBytes(item.sizeBytes)} · {formatShortDate(item.updatedAt)}
                            </p>
                            {item.description && (
                              <p className="text-xs text-slate-500 truncate mt-0.5">{item.description}</p>
                            )}
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0 pl-12 sm:pl-0">
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            title="View"
                            className="w-9 h-9 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                          >
                            <Eye size={15} />
                          </button>
                          {isTextItem(item) && (
                            <button
                              type="button"
                              onClick={() => setEditorState({ open: true, item })}
                              title="Edit document"
                              className="w-9 h-9 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                            >
                              <Edit3 size={15} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDownloadItem(item)}
                            title="Download"
                            className="w-9 h-9 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                          >
                            <Download size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenameMoveItem(item)}
                            title="Rename or Move"
                            className="w-9 h-9 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                          >
                            <FolderInput size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ kind: 'item', item })}
                            title="Delete"
                            className="w-9 h-9 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                    {visibleItems.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl bg-[#0f111a] border border-white/10 hover:border-white/20 p-4 flex flex-col justify-between gap-3 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className="text-left space-y-2 cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="w-9 h-9 rounded-lg bg-[#080a0f] border border-white/10 flex items-center justify-center shrink-0">
                              {renderItemIcon(item)}
                            </div>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {formatShortDate(item.updatedAt)}
                            </span>
                          </div>
                          <div>
                            <h3 className="text-sm font-medium text-white line-clamp-1">{item.name}</h3>
                            <p className="text-xs text-slate-400 truncate mt-0.5 tabular-nums">
                              {item.folder || DEFAULT_VAULT_FOLDER} · {getItemTypeLabel(item)} · {formatBytes(item.sizeBytes)}
                            </p>
                          </div>
                          {item.description && (
                            <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">{item.description}</p>
                          )}
                        </button>

                        <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            className="h-8 px-2.5 rounded-md text-xs font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
                          >
                            Open
                          </button>
                          <div className="flex items-center gap-0.5">
                            {isTextItem(item) && (
                              <button
                                type="button"
                                onClick={() => setEditorState({ open: true, item })}
                                title="Edit"
                                className="w-8 h-8 rounded-md text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                              >
                                <Edit3 size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDownloadItem(item)}
                              title="Download"
                              className="w-8 h-8 rounded-md text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                            >
                              <Download size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenameMoveItem(item)}
                              title="Rename / Move"
                              className="w-8 h-8 rounded-md text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                            >
                              <FolderInput size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: 'item', item })}
                              title="Delete"
                              className="w-8 h-8 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-[140] px-4 py-2.5 rounded-lg bg-[#151826] border border-white/15 shadow-xl text-xs text-white flex items-center gap-2">
          {toast.type === 'success' ? (
            <Check size={14} className="text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle size={14} className="text-rose-400 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Modals (lazy-loaded on demand so Vault opens instantly) */}
      <React.Suspense fallback={null}>
        {previewItem && vaultTokenRef.current && (
          <ItemPreviewModal
            item={previewItem}
            isPrivate={isInPrivateSection}
            token={vaultTokenRef.current}
            privateToken={privateTokenRef.current}
            onClose={() => setPreviewItem(null)}
            onEdit={(item) => {
              setPreviewItem(null);
              setEditorState({ open: true, item });
            }}
            onDownload={(item) => void handleDownloadItem(item)}
            onRenameMove={(item) => {
              setPreviewItem(null);
              setRenameMoveItem(item);
            }}
            onDelete={(item) => {
              setPreviewItem(null);
              setDeleteTarget({ kind: 'item', item });
            }}
          />
        )}

        {editorState.open && (
          <DocumentEditorModal
            initialItem={editorState.item}
            folders={activeFolders}
            defaultFolder={defaultTargetFolder}
            isPrivate={isInPrivateSection}
            onClose={() => setEditorState({ open: false, item: null })}
            onSave={handleSaveDocument}
          />
        )}

        {uploadOpen && (
          <FileUploadModal
            folders={activeFolders}
            defaultFolder={defaultTargetFolder}
            isPrivate={isInPrivateSection}
            onClose={() => setUploadOpen(false)}
            onUploadFile={handleUploadFile}
          />
        )}

        {renameMoveItem && (
          <RenameMoveModal
            item={renameMoveItem}
            folders={activeFolders}
            defaultFolder={defaultTargetFolder}
            onClose={() => setRenameMoveItem(null)}
            onSubmit={handleRenameMoveItem}
          />
        )}

        {folderModalState.open && (
          <FolderFormModal
            existingFolder={folderModalState.folder}
            isPrivate={isInPrivateSection}
            onClose={() => setFolderModalState({ open: false, folder: null })}
            onSubmit={handleSaveFolder}
          />
        )}

        {passwordModalMode && (
          <PasswordSettingsModal
            mode={passwordModalMode}
            onClose={() => setPasswordModalMode(null)}
            onChangePassword={handleChangePassword}
          />
        )}

        {deleteTarget && (
          <ConfirmDeleteModal
            title={deleteTarget.kind === 'item' ? 'Delete Item' : 'Delete Folder'}
            description={
              deleteTarget.kind === 'item'
                ? `Permanently delete "${deleteTarget.item.name}"? This action cannot be undone.`
                : `Delete folder "${deleteTarget.folder.name}"? All files inside will be safely moved to the default folder.`
            }
            onClose={() => setDeleteTarget(null)}
            onConfirm={handleConfirmDelete}
          />
        )}
      </React.Suspense>
    </div>
  );
};

export default PixelFixVault;
