import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Lock,
  LayoutDashboard,
  FolderOpen,
  FolderPlus,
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
  ShieldAlert,
  AlertCircle,
  CheckCircle2,
  LayoutGrid,
  List,
  FileText,
  FileArchive,
  FileSpreadsheet,
  Image as ImageIcon,
  File as FileIcon,
  DatabaseBackup,
  Radio,
  Loader2,
  AlertTriangle,
  Folder,
  CloudUpload,
  ExternalLink
} from 'lucide-react';
import {
  ensureDriveAccessToken,
  listDriveVaultBackups,
  uploadVaultBackupToGoogleDrive,
  type DriveBackupListEntry,
  type DriveBackupResult
} from '../lib/vaultGoogleDriveBackup';
import {
  VaultItem,
  VaultFolder,
  VaultLink,
  VaultSettings,
  VaultRole,
  VaultBackupSnapshot,
  DEFAULT_VAULT_FOLDER,
  DEFAULT_SECRET_FOLDER,
  INVALID_PASSWORD_TEXT,
  formatBytes,
  formatCountdown,
  formatExactDate,
  formatShortDate,
  getItemTypeLabel,
  isImageItem,
  isPdfItem,
  upsertItemList,
  createClientRequestId,
  publishVaultBroadcast,
  subscribeVaultBroadcast,
  computeLocalSessionDeadline,
  VAULT_INACTIVITY_TIMEOUT_MS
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
  FolderFormModal,
  PasswordSettingsModal,
  ConfirmActionModal
} from './vault/VaultModals';

export interface AdminVaultManagerProps {
  adminKey?: string;
  currentTheme?: 'normal' | 'mono' | 'light';
}

type AdminTab = 'overview' | 'main' | 'secret' | 'trash' | 'backups';
type VaultScope = 'main' | 'secret';

function renderFileIcon(item: VaultItem, size = 22) {
  if (isImageItem(item)) return <ImageIcon size={size} />;
  if (isPdfItem(item)) return <FileText size={size} />;
  if (item.fileType === 'text') return <FileText size={size} />;
  if (item.fileType === 'zip') return <FileArchive size={size} />;
  if (item.fileType === 'xls' || item.fileType === 'xlsx') return <FileSpreadsheet size={size} />;
  return <FileIcon size={size} />;
}

export const AdminVaultManager: React.FC<AdminVaultManagerProps> = ({ adminKey, currentTheme = 'normal' }) => {
  const p = getVaultPalette(currentTheme, false);
  const ps = getVaultPalette(currentTheme, true);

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

  // Main Vault session
  const [vaultToken, setVaultToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [userRole, setUserRole] = useState<VaultRole>('admin');
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const expiresAtRef = useRef<number | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNeedsReload, setAuthNeedsReload] = useState(false);

  // Secret Vault session (strictly independent password!)
  const [secretToken, setSecretToken] = useState<string | null>(null);
  const secretTokenRef = useRef<string | null>(null);
  const [secretInitialized, setSecretInitialized] = useState<boolean>(true);
  const [secretExpiresAt, setSecretExpiresAt] = useState<number | null>(null);
  const secretExpiresAtRef = useRef<number | null>(null);
  const [secretRemainingSec, setSecretRemainingSec] = useState<number>(0);
  const [secretAuthError, setSecretAuthError] = useState<string | null>(null);
  const [secretOpening, setSecretOpening] = useState(false);

  const unlockRevealTimerRef = useRef<number | null>(null);
  const sourceIdRef = useRef<string>(createClientRequestId('admin_tab'));
  const mainStreamTicketRef = useRef<string | null>(null);
  const secretStreamTicketRef = useRef<string | null>(null);
  const mainRevisionRef = useRef<number>(0);
  const secretRevisionRef = useRef<number>(0);

  const [mainLiveState, setMainLiveState] = useState<'live' | 'connecting' | 'offline'>('connecting');
  const [secretLiveState, setSecretLiveState] = useState<'live' | 'connecting' | 'offline'>('offline');

  // Elevation form when logged in as viewer
  const [elevatePw, setElevatePw] = useState('');
  const [showElevatePw, setShowElevatePw] = useState(false);
  const [elevating, setElevating] = useState(false);
  const [elevateError, setElevateError] = useState<string | null>(null);

  // Navigation & data
  const [tab, setTab] = useState<AdminTab>('overview');
  const [trashScope, setTrashScope] = useState<VaultScope>('main');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [mainItems, setMainItems] = useState<VaultItem[]>([]);
  const [mainFolders, setMainFolders] = useState<VaultFolder[]>([]);
  const [selectedMainFolder, setSelectedMainFolder] = useState<string>('ALL');
  const [mainSearch, setMainSearch] = useState('');

  const [secretItems, setSecretItems] = useState<VaultItem[]>([]);
  const [secretFolders, setSecretFolders] = useState<VaultFolder[]>([]);
  const [selectedSecretFolder, setSelectedSecretFolder] = useState<string>('ALL');
  const [secretSearch, setSecretSearch] = useState('');

  const [refreshing, setRefreshing] = useState(false);
  const [dashboardRefreshTick, setDashboardRefreshTick] = useState(0);
  const [storageMode, setStorageMode] = useState<'firebase_cloud' | 'firebase_firestore' | 'persistent_local' | 'ephemeral_tmp' | null>(null);

  // Backups tab state
  const [snapshots, setSnapshots] = useState<VaultBackupSnapshot[]>([]);
  const [backupsMeta, setBackupsMeta] = useState<{ status: string; totalBytes: number; lastBackupAt: string | null; maxSnapshots: number }>({
    status: 'warning',
    totalBytes: 0,
    lastBackupAt: null,
    maxSnapshots: 20
  });
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [backupLabel, setBackupLabel] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [confirmRestoreSnap, setConfirmRestoreSnap] = useState<VaultBackupSnapshot | null>(null);
  const [restoringSnapId, setRestoringSnapId] = useState<string | null>(null);
  const [confirmDriveBackup, setConfirmDriveBackup] = useState(false);
  const [backingUpToDrive, setBackingUpToDrive] = useState(false);
  const [lastDriveBackup, setLastDriveBackup] = useState<DriveBackupResult | null>(null);
  const [driveBackups, setDriveBackups] = useState<DriveBackupListEntry[] | null>(null);
  const [loadingDriveBackups, setLoadingDriveBackups] = useState(false);

  // Modals (scope-aware!)
  const [editorState, setEditorState] = useState<{ scope: VaultScope; item: VaultItem | null } | null>(null);
  const [uploadScope, setUploadScope] = useState<VaultScope | null>(null);
  const [renameState, setRenameState] = useState<{ scope: VaultScope; item: VaultItem } | null>(null);
  const [folderModalState, setFolderModalState] = useState<{ scope: VaultScope; folder: VaultFolder | null } | null>(null);
  const [pwModalScope, setPwModalScope] = useState<VaultScope | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'item-trash'; scope: VaultScope; item: VaultItem }
    | { kind: 'item-permanent'; scope: VaultScope; item: VaultItem }
    | { kind: 'folder-trash'; scope: VaultScope; folder: VaultFolder }
    | { kind: 'folder-permanent'; scope: VaultScope; folder: VaultFolder }
    | { kind: 'empty-trash'; scope: VaultScope }
    | null
  >(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const notify = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setNotice({ type, message });
    setTimeout(() => setNotice((curr) => (curr?.message === message ? null : curr)), 4000);
  }, []);

  useEffect(() => { tokenRef.current = vaultToken; }, [vaultToken]);
  useEffect(() => { expiresAtRef.current = expiresAt; }, [expiresAt]);
  useEffect(() => { secretTokenRef.current = secretToken; }, [secretToken]);
  useEffect(() => { secretExpiresAtRef.current = secretExpiresAt; }, [secretExpiresAt]);

  useEffect(() => {
    return () => {
      if (unlockRevealTimerRef.current !== null) window.clearTimeout(unlockRevealTimerRef.current);
    };
  }, []);

  const fetchAuthStatus = useCallback(async () => {
    setBootLoading(true);
    const res = await vaultRequest('/api/vault/auth-status', { retry: true });
    if (res.ok && res.data) {
      setInitialized(Boolean(res.data.initialized));
      setAdminResetAvailable(Boolean(res.data.adminResetAvailable));
      setOwnerGoogleResetAvailable(res.data.ownerGoogleResetAvailable !== false);
      if (['firebase_cloud', 'firebase_firestore', 'ephemeral_tmp', 'persistent_local'].includes(res.data.storageMode)) {
        setStorageMode(res.data.storageMode);
      }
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

  const clearSecretSession = useCallback((reason?: string) => {
    setSecretToken(null);
    secretTokenRef.current = null;
    setSecretExpiresAt(null);
    secretExpiresAtRef.current = null;
    setSecretRemainingSec(0);
    setSecretItems([]);
    setSecretFolders([]);
    setSelectedSecretFolder('ALL');
    setSecretLiveState('offline');
    secretStreamTicketRef.current = null;
    if (reason) setSecretAuthError(reason);
  }, []);

  const clearSession = useCallback((reason?: string) => {
    if (unlockRevealTimerRef.current !== null) {
      window.clearTimeout(unlockRevealTimerRef.current);
      unlockRevealTimerRef.current = null;
    }
    setVaultToken(null);
    tokenRef.current = null;
    setExpiresAt(null);
    expiresAtRef.current = null;
    setRemainingSec(0);
    setUserRole('admin');
    setMainItems([]);
    setMainFolders([]);
    setSelectedMainFolder('ALL');
    setMainLiveState('offline');
    mainStreamTicketRef.current = null;
    clearSecretSession();
    if (reason) setAuthError(reason);
  }, [clearSecretSession]);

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
      const now = Date.now();
      const configuredMainMs = Math.max(1, Number(data.settings?.mainTimeoutMinutes) || vaultSettings.mainTimeoutMinutes || 5) * 60 * 1000;
      const exp = computeLocalSessionDeadline(data, configuredMainMs, 'main', now);
      setExpiresAt(exp);
      expiresAtRef.current = exp;
      setRemainingSec(Math.max(0, Math.ceil((exp - now) / 1000)));
      setAuthError(null);
      setAuthNeedsReload(false);
      setInitialized(true);
      if (Array.isArray(data.items)) setMainItems(data.items);
      if (Array.isArray(data.folders)) setMainFolders(data.folders);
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

  const applySecretAuthSuccess = useCallback((data: any, delayMs = 0) => {
    const commit = () => {
      const tok = data.privateToken || data.token;
      setSecretToken(tok);
      secretTokenRef.current = tok;
      const now = Date.now();
      const configuredSecretMs = Math.max(1, vaultSettings.secretTimeoutMinutes || 5) * 60 * 1000;
      const exp = computeLocalSessionDeadline(data, configuredSecretMs, 'main', now);
      setSecretExpiresAt(exp);
      secretExpiresAtRef.current = exp;
      setSecretRemainingSec(Math.max(0, Math.ceil((exp - now) / 1000)));
      setSecretAuthError(null);
      setSecretInitialized(true);
      if (Array.isArray(data.items)) setSecretItems(data.items);
      if (Array.isArray(data.folders)) setSecretFolders(data.folders);
      if (typeof data.revision === 'number') secretRevisionRef.current = data.revision;
      if (typeof data.streamTicket === 'string' && data.streamTicket) secretStreamTicketRef.current = data.streamTicket;
    };

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (delayMs > 0 && !reduceMotion) {
      window.setTimeout(commit, delayMs);
    } else {
      commit();
    }
  }, []);

  // Fixed 5-minute inactivity timer (mirrors PixelFixVault.tsx)
  const lastActivityRef = useRef<number>(Date.now());
  const lastPingRef = useRef<number>(0);
  const lastMouseSampleRef = useRef<number>(0);
  const pingInFlightRef = useRef<boolean>(false);

  const sendActivityPing = useCallback(async (force = false) => {
    const tok = tokenRef.current;
    if (!tok || pingInFlightRef.current) return;
    const now = Date.now();
    const mainLeft = expiresAtRef.current ? expiresAtRef.current - now : Infinity;
    const secretLeft = secretTokenRef.current && secretExpiresAtRef.current ? secretExpiresAtRef.current - now : Infinity;
    const urgent = mainLeft < 75_000 || secretLeft < 75_000;
    const minGap = urgent ? 2_000 : 15_000;
    if (!force && now - lastPingRef.current < minGap) return;
    if (!force && lastActivityRef.current <= lastPingRef.current) return;

    pingInFlightRef.current = true;
    lastPingRef.current = now;
    try {
      const res = await vaultRequest('/api/vault/session/ping', {
        method: 'POST',
        token: tok,
        privateToken: secretTokenRef.current,
        retry: false
      });
      if (res.status === 401) {
        clearSession('Session expired after inactivity. Please sign in again.');
        return;
      }
      if (res.ok && res.data) {
        if (res.data.token) {
          setVaultToken(res.data.token);
          tokenRef.current = res.data.token;
        }
        const ts = Date.now();
        const nextMainExp = computeLocalSessionDeadline(res.data, VAULT_INACTIVITY_TIMEOUT_MS, 'main', ts);
        setExpiresAt(nextMainExp);
        expiresAtRef.current = nextMainExp;
        setRemainingSec(Math.max(0, Math.ceil((nextMainExp - ts) / 1000)));
        let nextSecretExp: number | undefined;
        if (res.data.privateLocked) {
          clearSecretSession('Secret Vault locked after inactivity.');
        } else if (res.data.privateActive && secretTokenRef.current) {
          nextSecretExp = computeLocalSessionDeadline(res.data, VAULT_INACTIVITY_TIMEOUT_MS, 'secret', ts);
          setSecretExpiresAt(nextSecretExp);
          secretExpiresAtRef.current = nextSecretExp;
          setSecretRemainingSec(Math.max(0, Math.ceil((nextSecretExp - ts) / 1000)));
        }
        if (res.data.role === 'admin' || res.data.role === 'viewer') setUserRole(res.data.role);
        publishVaultBroadcast({
          sourceId: sourceIdRef.current,
          scope: 'vault',
          action: 'activity',
          expiresAt: nextMainExp,
          privateExpiresAt: nextSecretExp,
          timestamp: ts
        });
      }
    } finally {
      pingInFlightRef.current = false;
    }
  }, [clearSession, clearSecretSession]);

  const recordActivity = useCallback((force = false) => {
    const now = Date.now();
    lastActivityRef.current = now;
    const nextMainExp = now + VAULT_INACTIVITY_TIMEOUT_MS;
    if (expiresAtRef.current !== null && nextMainExp > expiresAtRef.current) {
      expiresAtRef.current = nextMainExp;
      setRemainingSec(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
    }
    if (secretTokenRef.current && secretExpiresAtRef.current !== null && nextMainExp > secretExpiresAtRef.current) {
      secretExpiresAtRef.current = nextMainExp;
      setSecretRemainingSec(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
    }
    void sendActivityPing(force);
  }, [sendActivityPing]);

  useEffect(() => {
    if (!vaultToken) return;
    lastActivityRef.current = Date.now();

    const onActivity = () => recordActivity(false);
    const onMouseMove = () => {
      const now = Date.now();
      if (now - lastMouseSampleRef.current < 1000) return;
      lastMouseSampleRef.current = now;
      recordActivity(false);
    };
    const checkExpiry = () => {
      const now = Date.now();
      if (expiresAtRef.current && now >= expiresAtRef.current) {
        clearSession('Session locked automatically after 5 minutes of inactivity.');
        return;
      }
      if (expiresAtRef.current) {
        setRemainingSec(Math.max(0, Math.ceil((expiresAtRef.current - now) / 1000)));
      }
      if (secretTokenRef.current && secretExpiresAtRef.current) {
        if (now >= secretExpiresAtRef.current) {
          clearSecretSession('Secret Vault locked automatically after 5 minutes of inactivity.');
        } else {
          setSecretRemainingSec(Math.max(0, Math.ceil((secretExpiresAtRef.current - now) / 1000)));
        }
      }
    };

    const windowEvents: Array<keyof WindowEventMap> = ['pointerdown', 'click', 'keydown', 'input', 'touchstart'];
    windowEvents.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true }));
    window.addEventListener('scroll', onActivity, { passive: true, capture: true });
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('focus', checkExpiry);
    window.addEventListener('pageshow', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);

    checkExpiry();
    const tick = setInterval(checkExpiry, 1000);
    return () => {
      windowEvents.forEach((ev) => window.removeEventListener(ev, onActivity));
      window.removeEventListener('scroll', onActivity, { capture: true });
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('focus', checkExpiry);
      window.removeEventListener('pageshow', checkExpiry);
      document.removeEventListener('visibilitychange', checkExpiry);
      clearInterval(tick);
    };
  }, [vaultToken, recordActivity, clearSession, clearSecretSession]);

  const refreshFiles = useCallback(async (scope: VaultScope, forceFull = true, passive = false) => {
    const tok = tokenRef.current;
    if (!tok) return;
    if (scope === 'secret' && !secretTokenRef.current) return;
    if (!passive) setRefreshing(true);
    const rev = scope === 'secret' ? secretRevisionRef.current : mainRevisionRef.current;
    const base = scope === 'secret' ? '/api/vault/private-folder' : '/api/vault';
    const url = !forceFull && rev > 0 ? `${base}/items?since=${rev}` : `${base}/items`;
    const res = await vaultRequest(url, {
      token: tok,
      privateToken: scope === 'secret' ? secretTokenRef.current : undefined,
      retry: true,
      passive
    });
    if (!passive) setRefreshing(false);
    if (res.status === 401) {
      if (scope === 'secret' && res.code === 'SECRET_VAULT_LOCKED') {
        clearSecretSession('Secret Vault session expired. Unlock again.');
      } else if (scope === 'main') {
        clearSession('Session expired. Please sign in again.');
      }
      return;
    }
    if (res.ok && res.data) {
      if (['firebase_cloud', 'firebase_firestore', 'ephemeral_tmp', 'persistent_local'].includes(res.data.storageMode)) {
        setStorageMode(res.data.storageMode);
      }
      const incomingRev = typeof res.data.revision === 'number' ? res.data.revision : 0;
      const currentRev = scope === 'secret' ? secretRevisionRef.current : mainRevisionRef.current;
      const isFresh = incomingRev === 0 || incomingRev >= currentRev;
      if (!res.data.unchanged && isFresh) {
        if (scope === 'secret') {
          if (Array.isArray(res.data.items)) setSecretItems(res.data.items);
          if (Array.isArray(res.data.folders)) setSecretFolders(res.data.folders);
        } else {
          if (Array.isArray(res.data.items)) setMainItems(res.data.items);
          if (Array.isArray(res.data.folders)) setMainFolders(res.data.folders);
        }
      }
      if (incomingRev > currentRev) {
        if (scope === 'secret') secretRevisionRef.current = incomingRev;
        else mainRevisionRef.current = incomingRev;
      }
      if (!passive && typeof res.data.expiresAt === 'number') {
        const now = Date.now();
        const serverNow = typeof res.data.serverTime === 'number' ? res.data.serverTime : now;
        const localExp = res.data.expiresAt - (serverNow - now);
        if (scope === 'secret') {
          setSecretExpiresAt(localExp);
          secretExpiresAtRef.current = localExp;
        } else {
          setExpiresAt(localExp);
          expiresAtRef.current = localExp;
        }
      }
    }
  }, [clearSession, clearSecretSession]);

  const loadBackups = useCallback(async () => {
    if (!tokenRef.current) return;
    setLoadingBackups(true);
    const res = await vaultRequest<{
      success: boolean;
      status: string;
      totalBackupBytes: number;
      lastBackupAt: string | null;
      maxSnapshots: number;
      snapshots: VaultBackupSnapshot[];
    }>('/api/vault/admin/backups', { token: tokenRef.current, retry: true });
    setLoadingBackups(false);
    if (res.status === 401) {
      clearSession('Session expired.');
      return;
    }
    if (res.ok && res.data) {
      setSnapshots(Array.isArray(res.data.snapshots) ? res.data.snapshots : []);
      setBackupsMeta({
        status: res.data.status || 'warning',
        totalBytes: res.data.totalBackupBytes || 0,
        lastBackupAt: res.data.lastBackupAt || null,
        maxSnapshots: res.data.maxSnapshots || 20
      });
    }
  }, [clearSession]);

  useEffect(() => {
    if (tab === 'backups' && vaultToken && userRole === 'admin') {
      void loadBackups();
    }
  }, [tab, vaultToken, userRole, loadBackups]);

  // Check Secret Vault init status when entering Secret Vault tab while locked
  const checkSecretOpen = useCallback(async () => {
    if (!tokenRef.current || secretTokenRef.current) return;
    setSecretOpening(true);
    const res = await vaultRequest('/api/vault/private-folder/open', {
      method: 'POST',
      token: tokenRef.current,
      retry: true
    });
    setSecretOpening(false);
    if (res.ok && res.data) {
      setSecretInitialized(Boolean(res.data.initialized));
    }
  }, []);

  useEffect(() => {
    if ((tab === 'secret' || (tab === 'trash' && trashScope === 'secret')) && vaultToken && userRole === 'admin' && !secretToken) {
      void checkSecretOpen();
    }
  }, [tab, trashScope, vaultToken, userRole, secretToken, checkSecretOpen]);

  // Live Main Vault SSE + BroadcastChannel + Adaptive Polling Fallback + Online Reconnect
  const isUnlocked = Boolean(vaultToken);
  useEffect(() => {
    if (!isUnlocked) return;
    let closed = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let backoffMs = 1500;

    const restartPoll = (ms: number) => {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        if (!closed && document.visibilityState === 'visible') {
          void refreshFiles('main', false, true);
        }
      }, ms);
    };

    const scheduleReconnect = () => {
      if (closed || reconnectTimer) return;
      const delay = backoffMs;
      backoffMs = Math.min(15000, Math.round(backoffMs * 1.7));
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!closed && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          void connectSse();
        } else if (!closed) {
          scheduleReconnect();
        }
      }, delay);
    };

    const connectSse = async () => {
      if (closed) return;
      setMainLiveState('connecting');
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
          setMainLiveState('offline');
          restartPoll(5000);
          scheduleReconnect();
          return;
        }
        ticket = res.data.ticket;
      }
      const lastMainId = mainRevisionRef.current > 0 ? `&lastEventId=${encodeURIComponent(String(mainRevisionRef.current))}` : '';
      es = new EventSource(`/api/vault/events?ticket=${encodeURIComponent(ticket)}${lastMainId}`, { withCredentials: true });
      es.addEventListener('connected', (ev: MessageEvent) => {
        backoffMs = 1500;
        setMainLiveState('live');
        restartPoll(15000);
        try {
          const payload = JSON.parse(ev.data);
          if (payload.needsFullSync || (typeof payload.revision === 'number' && payload.revision !== mainRevisionRef.current)) {
            void refreshFiles('main', Boolean(payload.needsFullSync), true);
            setDashboardRefreshTick((t) => t + 1);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:item_upsert', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < mainRevisionRef.current) return;
          if (payload.item) setMainItems((prev) => upsertItemList(prev, payload.item));
          if (typeof payload.revision === 'number' && payload.revision > mainRevisionRef.current) mainRevisionRef.current = payload.revision;
          setDashboardRefreshTick((t) => t + 1);
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:item_delete', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < mainRevisionRef.current) return;
          if (payload.id) setMainItems((prev) => prev.filter((it) => it.id !== payload.id));
          if (typeof payload.revision === 'number' && payload.revision > mainRevisionRef.current) mainRevisionRef.current = payload.revision;
          setDashboardRefreshTick((t) => t + 1);
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:items_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < mainRevisionRef.current) return;
          if (Array.isArray(payload.items)) setMainItems(payload.items);
          if (typeof payload.revision === 'number' && payload.revision > mainRevisionRef.current) mainRevisionRef.current = payload.revision;
          setDashboardRefreshTick((t) => t + 1);
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:folders_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < mainRevisionRef.current) return;
          if (Array.isArray(payload.folders)) setMainFolders(payload.folders);
          if (typeof payload.revision === 'number' && payload.revision > mainRevisionRef.current) mainRevisionRef.current = payload.revision;
          setDashboardRefreshTick((t) => t + 1);
        } catch { /* ignore */ }
      });
      es.addEventListener('session_locked', () => clearSession('Session locked or revoked. Please sign in again.'));
      es.onerror = () => {
        es?.close();
        es = null;
        setMainLiveState('offline');
        restartPoll(5000);
        scheduleReconnect();
      };
    };

    const unsub = subscribeVaultBroadcast(sourceIdRef.current, (msg) => {
      if (msg.action === 'activity') {
        if (typeof msg.expiresAt === 'number' && msg.expiresAt > (expiresAtRef.current || 0)) {
          setExpiresAt(msg.expiresAt);
          expiresAtRef.current = msg.expiresAt;
        }
        if (typeof msg.privateExpiresAt === 'number' && secretTokenRef.current && msg.privateExpiresAt > (secretExpiresAtRef.current || 0)) {
          setSecretExpiresAt(msg.privateExpiresAt);
          secretExpiresAtRef.current = msg.privateExpiresAt;
        }
        return;
      }
      if (msg.scope === 'vault') {
        if (msg.action === 'locked') clearSession('Vault locked from another tab.');
        else if (msg.action === 'upsert' && msg.item) setMainItems((prev) => upsertItemList(prev, msg.item!));
        else if (msg.action === 'delete' && msg.id) setMainItems((prev) => prev.filter((it) => it.id !== msg.id));
        else if (msg.action === 'folders' && msg.folders) setMainFolders(msg.folders);
        else if (msg.action === 'sync') void refreshFiles('main', false, true);
        setDashboardRefreshTick((t) => t + 1);
      } else if (msg.scope === 'private' && secretTokenRef.current) {
        if (msg.action === 'locked') clearSecretSession('Secret Vault locked from another tab.');
        else if (msg.action === 'upsert' && msg.item) setSecretItems((prev) => upsertItemList(prev, msg.item!));
        else if (msg.action === 'delete' && msg.id) setSecretItems((prev) => prev.filter((it) => it.id !== msg.id));
        else if (msg.action === 'folders' && msg.folders) setSecretFolders(msg.folders);
        else if (msg.action === 'sync') void refreshFiles('secret', false, true);
        setDashboardRefreshTick((t) => t + 1);
      }
    });

    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshFiles('main', false, true);
        if (secretTokenRef.current) void refreshFiles('secret', false, true);
        setDashboardRefreshTick((t) => t + 1);
        if (!es && !reconnectTimer) void connectSse();
      }
    };
    const onOnline = () => {
      backoffMs = 1500;
      void refreshFiles('main', false, true);
      if (secretTokenRef.current) void refreshFiles('secret', false, true);
      setDashboardRefreshTick((t) => t + 1);
      if (!reconnectTimer) void connectSse();
    };
    const onOffline = () => setMainLiveState('offline');

    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onFocus);
    restartPoll(8000);
    void connectSse();

    return () => {
      closed = true;
      es?.close();
      unsub();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [isUnlocked, clearSession, clearSecretSession, refreshFiles]);

  // Live Secret Vault SSE when unlocked inside Admin Panel + Adaptive Polling Fallback
  const isSecretUnlocked = Boolean(secretToken);
  useEffect(() => {
    if (!isUnlocked || !isSecretUnlocked) return;
    let closed = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let backoffMs = 1500;

    const restartPoll = (ms: number) => {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        if (!closed && secretTokenRef.current && document.visibilityState === 'visible') {
          void refreshFiles('secret', false, true);
        }
      }, ms);
    };

    const scheduleReconnect = () => {
      if (closed || reconnectTimer) return;
      const delay = backoffMs;
      backoffMs = Math.min(15000, Math.round(backoffMs * 1.7));
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!closed && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          void connectSse();
        } else if (!closed) {
          scheduleReconnect();
        }
      }, delay);
    };

    const connectSse = async () => {
      if (closed || !secretTokenRef.current) return;
      setSecretLiveState('connecting');
      es?.close();
      es = null;
      let ticket = secretStreamTicketRef.current;
      secretStreamTicketRef.current = null;
      if (!ticket) {
        const res = await vaultRequest('/api/vault/private-folder/stream-ticket', {
          method: 'POST',
          token: tokenRef.current,
          privateToken: secretTokenRef.current,
          retry: false,
          passive: true
        });
        if (closed) return;
        if (res.status === 401) {
          clearSecretSession('Secret Vault session expired.');
          return;
        }
        if (!res.ok || !res.data?.ticket) {
          setSecretLiveState('offline');
          restartPoll(5000);
          scheduleReconnect();
          return;
        }
        ticket = res.data.ticket;
      }
      const lastSecretId = secretRevisionRef.current > 0 ? `&lastEventId=${encodeURIComponent(String(secretRevisionRef.current))}` : '';
      es = new EventSource(`/api/vault/private-folder/events?ticket=${encodeURIComponent(ticket)}${lastSecretId}`, { withCredentials: true });
      es.addEventListener('connected', (ev: MessageEvent) => {
        backoffMs = 1500;
        setSecretLiveState('live');
        restartPoll(15000);
        try {
          const payload = JSON.parse(ev.data);
          if (payload.needsFullSync || (typeof payload.revision === 'number' && payload.revision !== secretRevisionRef.current)) {
            void refreshFiles('secret', Boolean(payload.needsFullSync), true);
            setDashboardRefreshTick((t) => t + 1);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('private:item_upsert', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < secretRevisionRef.current) return;
          if (payload.item) setSecretItems((prev) => upsertItemList(prev, payload.item));
          if (typeof payload.revision === 'number' && payload.revision > secretRevisionRef.current) secretRevisionRef.current = payload.revision;
          setDashboardRefreshTick((t) => t + 1);
        } catch { /* ignore */ }
      });
      es.addEventListener('private:item_delete', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < secretRevisionRef.current) return;
          if (payload.id) setSecretItems((prev) => prev.filter((it) => it.id !== payload.id));
          if (typeof payload.revision === 'number' && payload.revision > secretRevisionRef.current) secretRevisionRef.current = payload.revision;
          setDashboardRefreshTick((t) => t + 1);
        } catch { /* ignore */ }
      });
      es.addEventListener('private:items_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < secretRevisionRef.current) return;
          if (Array.isArray(payload.items)) setSecretItems(payload.items);
          if (typeof payload.revision === 'number' && payload.revision > secretRevisionRef.current) secretRevisionRef.current = payload.revision;
          setDashboardRefreshTick((t) => t + 1);
        } catch { /* ignore */ }
      });
      es.addEventListener('private:folders_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < secretRevisionRef.current) return;
          if (Array.isArray(payload.folders)) setSecretFolders(payload.folders);
          if (typeof payload.revision === 'number' && payload.revision > secretRevisionRef.current) secretRevisionRef.current = payload.revision;
          setDashboardRefreshTick((t) => t + 1);
        } catch { /* ignore */ }
      });
      const onSecretLocked = () => clearSecretSession('Secret Vault locked or revoked.');
      es.addEventListener('private_locked', onSecretLocked);
      es.addEventListener('session_locked', onSecretLocked);
      es.onerror = () => {
        es?.close();
        es = null;
        setSecretLiveState('offline');
        restartPoll(5000);
        scheduleReconnect();
      };
    };

    const onOnline = () => {
      backoffMs = 1500;
      if (secretTokenRef.current) void refreshFiles('secret', false, true);
      if (!reconnectTimer) void connectSse();
    };
    const onOffline = () => setSecretLiveState('offline');

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    restartPoll(8000);
    void connectSse();
    return () => {
      closed = true;
      es?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [isUnlocked, isSecretUnlocked, clearSecretSession, refreshFiles]);

  // Auth handlers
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
        : 'Vault Admin Console unlocked.'
    );
    return { ok: true };
  };

  const handleSetupPassword = async (password: string) => {
    const res = await vaultRequest('/api/vault/setup-password', { method: 'POST', body: { password }, retry: false });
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

  const handleSecretUnlock = async (password: string) => {
    const res = await vaultRequest('/api/vault/private-folder/auth', {
      method: 'POST',
      token: tokenRef.current,
      body: { password },
      retry: true
    });
    if (!res.ok || !res.data?.success || !res.data?.privateToken) {
      return {
        ok: false,
        error: extractVaultErrorMessage(res.errorMessage, INVALID_PASSWORD_TEXT),
        needsPageReload: res.needsPageReload,
        retryAfterSec: res.retryAfterSec
      };
    }
    applySecretAuthSuccess(res.data, 500);
    notify('success', 'Secret Vault unlocked inside Admin Console.');
    return { ok: true };
  };

  const handleSecretSetup = async (password: string) => {
    const res = await vaultRequest('/api/vault/private-folder/setup-password', {
      method: 'POST',
      token: tokenRef.current,
      body: { password },
      retry: false
    });
    if (!res.ok || !res.data?.success || !res.data?.privateToken) {
      return { ok: false, error: res.errorMessage, needsPageReload: res.needsPageReload };
    }
    applySecretAuthSuccess(res.data, 500);
    notify('success', 'Secret Vault password configured.');
    return { ok: true };
  };

  const handleLockSecret = async () => {
    if (tokenRef.current && secretTokenRef.current) {
      await vaultRequest('/api/vault/private-folder/lock', {
        method: 'POST',
        token: tokenRef.current,
        privateToken: secretTokenRef.current,
        retry: false
      }).catch(() => {});
    }
    publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'locked', timestamp: Date.now() });
    clearSecretSession();
    notify('info', 'Secret Vault locked.');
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
    publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'locked', timestamp: Date.now() });
    clearSession();
    notify('info', 'Vault locked.');
  };

  // Scope helpers for CRUD
  const apiBaseFor = (scope: VaultScope) => (scope === 'secret' ? '/api/vault/private-folder' : '/api/vault');
  const bcastScopeFor = (scope: VaultScope) => (scope === 'secret' ? 'private' : 'vault');
  const setItemsFor = (scope: VaultScope, updater: React.SetStateAction<VaultItem[]>) => {
    if (scope === 'secret') setSecretItems(updater);
    else setMainItems(updater);
  };
  const setFoldersFor = (scope: VaultScope, updater: React.SetStateAction<VaultFolder[]>) => {
    if (scope === 'secret') setSecretFolders(updater);
    else setMainFolders(updater);
  };
  const setRevFor = (scope: VaultScope, rev?: number) => {
    if (typeof rev !== 'number') return;
    if (scope === 'secret') {
      if (rev > secretRevisionRef.current) secretRevisionRef.current = rev;
    } else {
      if (rev > mainRevisionRef.current) mainRevisionRef.current = rev;
    }
  };

  const handleSaveDoc = async (scope: VaultScope, payload: {
    id?: string;
    name: string;
    description: string;
    folder: string;
    content: string;
    links: VaultLink[];
    expectedUpdatedAt?: string;
    forceOverwrite?: boolean;
  }) => {
    recordActivity(true);
    const res = await vaultRequest(`${apiBaseFor(scope)}/document`, {
      method: 'POST',
      token: tokenRef.current,
      privateToken: scope === 'secret' ? secretTokenRef.current : undefined,
      body: {
        ...payload,
        ...(payload.id ? {} : { clientRequestId: createClientRequestId('doc') })
      },
      retry: false
    });
    if (res.status === 409 && res.data?.serverItem) {
      return { ok: false, error: res.errorMessage, conflictItem: res.data.serverItem };
    }
    if (!res.ok || !res.data?.item) {
      return { ok: false, error: res.errorMessage || 'Backend did not confirm save. Please retry.' };
    }
    const isEphemeral = res.data?.storageMode === 'ephemeral_tmp' || res.data?.durable === false;
    if (['firebase_cloud', 'firebase_firestore', 'ephemeral_tmp', 'persistent_local'].includes(res.data?.storageMode)) {
      setStorageMode(res.data.storageMode);
    }
    setItemsFor(scope, (prev) => upsertItemList(prev, res.data.item));
    setRevFor(scope, res.data.revision);
    setDashboardRefreshTick((t) => t + 1);
    publishVaultBroadcast({
      sourceId: sourceIdRef.current,
      scope: bcastScopeFor(scope),
      action: 'upsert',
      item: res.data.item,
      timestamp: Date.now()
    });
    if (isEphemeral) {
      notify('error', 'Saved temporarily to /tmp only — NOT durable until cloud storage is connected.');
    } else {
      notify('success', payload.id ? 'Note saved to server.' : 'Note created.');
    }
    return { ok: true };
  };

  const handleRenameMove = async (scope: VaultScope, payload: { id: string; name: string; folder: string; description: string }) => {
    recordActivity(true);
    const currentList = scope === 'secret' ? secretItems : mainItems;
    const currentItem = currentList.find((it) => it.id === payload.id);
    const res = await vaultRequest(`${apiBaseFor(scope)}/items/${encodeURIComponent(payload.id)}`, {
      method: 'PATCH',
      token: tokenRef.current,
      privateToken: scope === 'secret' ? secretTokenRef.current : undefined,
      body: {
        name: payload.name,
        folder: payload.folder,
        description: payload.description,
        ...(currentItem?.updatedAt ? { expectedUpdatedAt: currentItem.updatedAt } : {}),
        clientRequestId: createClientRequestId('ren')
      },
      retry: false
    });
    if (res.status === 409 && res.data?.serverItem) {
      setItemsFor(scope, (prev) => upsertItemList(prev, res.data.serverItem));
      setDashboardRefreshTick((t) => t + 1);
      return { ok: false, error: 'Another device updated this item just now. Loaded the latest version — please review and save again.' };
    }
    if (!res.ok || !res.data?.item) {
      return { ok: false, error: res.errorMessage || 'Backend did not confirm update. Please retry.' };
    }
    const isEphemeral = res.data?.storageMode === 'ephemeral_tmp' || res.data?.durable === false;
    if (['firebase_cloud', 'firebase_firestore', 'ephemeral_tmp', 'persistent_local'].includes(res.data?.storageMode)) {
      setStorageMode(res.data.storageMode);
    }
    setItemsFor(scope, (prev) => upsertItemList(prev, res.data.item));
    setRevFor(scope, res.data.revision);
    setDashboardRefreshTick((t) => t + 1);
    publishVaultBroadcast({
      sourceId: sourceIdRef.current,
      scope: bcastScopeFor(scope),
      action: 'upsert',
      item: res.data.item,
      timestamp: Date.now()
    });
    if (isEphemeral) {
      notify('error', 'Updated temporarily in /tmp only — NOT durable until cloud storage is connected.');
    } else {
      notify('success', 'Item updated.');
    }
    return { ok: true };
  };

  const handleConfirmDriveBackup = async () => {
    setConfirmDriveBackup(false);
    setBackingUpToDrive(true);
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        source: 'TechVanta Vault Admin Backup',
        storageMode,
        mainRevision: mainRevisionRef.current,
        secretRevision: secretRevisionRef.current,
        mainFolders,
        mainItems,
        ...(secretToken ? { secretFolders, secretItems } : {})
      };
      const result = await uploadVaultBackupToGoogleDrive(
        payload,
        backupLabel.trim() || 'techvanta-vault-backup'
      );
      setLastDriveBackup(result);
      setDriveBackups((prev) =>
        prev
          ? [
              {
                id: result.fileId,
                name: result.fileName,
                size: result.sizeBytes,
                createdTime: result.createdAt,
                webViewLink: result.fileUrl
              },
              ...prev.filter((b) => b.id !== result.fileId)
            ]
          : null
      );
      notify('success', `Saved "${result.fileName}" to Google Drive (TechVanta Vault Backups).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Drive backup failed.';
      notify(
        'error',
        msg === 'DRIVE_AUTH_EXPIRED'
          ? 'Google Drive session expired. Click "Back up to Google Drive" again to reconnect.'
          : msg
      );
    } finally {
      setBackingUpToDrive(false);
    }
  };

  const handleLoadDriveBackups = async () => {
    setLoadingDriveBackups(true);
    try {
      const token = await ensureDriveAccessToken(false);
      const list = await listDriveVaultBackups(token);
      setDriveBackups(list);
      if (list.length === 0) {
        notify('info', 'No backups found in Google Drive folder "TechVanta Vault Backups" yet.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load Google Drive backups.';
      notify(
        'error',
        msg === 'DRIVE_AUTH_EXPIRED'
          ? 'Google Drive session expired. Sign in again to view Drive backups.'
          : msg
      );
    } finally {
      setLoadingDriveBackups(false);
    }
  };

  const handleSaveFolder = async (scope: VaultScope, payload: { id?: string; name: string; parentId: string | null; color: string }) => {
    recordActivity(true);
    const url = payload.id
      ? `${apiBaseFor(scope)}/folders/${encodeURIComponent(payload.id)}`
      : `${apiBaseFor(scope)}/folders`;
    const res = await vaultRequest(url, {
      method: payload.id ? 'PATCH' : 'POST',
      token: tokenRef.current,
      privateToken: scope === 'secret' ? secretTokenRef.current : undefined,
      body: {
        name: payload.name,
        parentId: payload.parentId,
        color: payload.color,
        ...(payload.id ? {} : { clientRequestId: createClientRequestId('fld') })
      },
      retry: false
    });
    if (!res.ok || !Array.isArray(res.data?.folders)) return { ok: false, error: res.errorMessage };
    setFoldersFor(scope, res.data.folders);
    if (Array.isArray(res.data.items)) setItemsFor(scope, res.data.items);
    setRevFor(scope, res.data.revision);
    setDashboardRefreshTick((t) => t + 1);
    publishVaultBroadcast({
      sourceId: sourceIdRef.current,
      scope: bcastScopeFor(scope),
      action: 'folders',
      folders: res.data.folders,
      timestamp: Date.now()
    });
    notify('success', payload.id ? 'Folder updated.' : 'Folder created.');
    return { ok: true };
  };

  const handleDownload = async (scope: VaultScope, item: VaultItem) => {
    if (!tokenRef.current) return;
    recordActivity(true);
    const base = apiBaseFor(scope);
    const privTok = scope === 'secret' ? secretTokenRef.current : undefined;
    const ticketRes = await vaultRequest(`${base}/download-ticket/${encodeURIComponent(item.id)}`, {
      method: 'POST',
      token: tokenRef.current,
      privateToken: privTok,
      retry: false
    });
    const url = ticketRes.ok && ticketRes.data?.url
      ? ticketRes.data.url
      : `${base}/download/${encodeURIComponent(item.id)}`;
    const blobRes = await fetchVaultBlob(url, tokenRef.current, privTok);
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

  const handleRestoreItem = async (scope: VaultScope, item: VaultItem) => {
    recordActivity(true);
    const res = await vaultRequest(`${apiBaseFor(scope)}/items/${encodeURIComponent(item.id)}/restore`, {
      method: 'POST',
      token: tokenRef.current,
      privateToken: scope === 'secret' ? secretTokenRef.current : undefined,
      retry: false
    });
    if (!res.ok || !res.data?.item) {
      notify('error', res.errorMessage || 'Could not restore item.');
      return;
    }
    setItemsFor(scope, (prev) => upsertItemList(prev, res.data.item));
    if (Array.isArray(res.data.folders)) setFoldersFor(scope, res.data.folders);
    setRevFor(scope, res.data.revision);
    publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: bcastScopeFor(scope), action: 'sync', timestamp: Date.now() });
    notify('success', `Restored "${item.name}".`);
  };

  const handleRestoreFolder = async (scope: VaultScope, folder: VaultFolder) => {
    recordActivity(true);
    const res = await vaultRequest(`${apiBaseFor(scope)}/folders/${encodeURIComponent(folder.id)}/restore`, {
      method: 'POST',
      token: tokenRef.current,
      privateToken: scope === 'secret' ? secretTokenRef.current : undefined,
      retry: false
    });
    if (!res.ok) {
      notify('error', res.errorMessage || 'Could not restore folder.');
      return;
    }
    if (Array.isArray(res.data?.folders)) setFoldersFor(scope, res.data.folders);
    if (Array.isArray(res.data?.items)) setItemsFor(scope, res.data.items);
    setRevFor(scope, res.data?.revision);
    publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: bcastScopeFor(scope), action: 'sync', timestamp: Date.now() });
    notify('success', `Restored folder "${folder.name}" and its contents.`);
  };

  const executeConfirmAction = async () => {
    if (!confirmAction) return;
    setActionBusy(true);
    recordActivity(true);
    const { scope } = confirmAction;
    const base = apiBaseFor(scope);
    const privTok = scope === 'secret' ? secretTokenRef.current : undefined;
    try {
      if (confirmAction.kind === 'item-trash') {
        const res = await vaultRequest(`${base}/items/${encodeURIComponent(confirmAction.item.id)}`, {
          method: 'DELETE',
          token: tokenRef.current,
          privateToken: privTok,
          retry: false
        });
        if (!res.ok) { notify('error', res.errorMessage || 'Could not move item to Trash.'); return; }
        if (res.data?.item) setItemsFor(scope, (prev) => upsertItemList(prev, res.data.item));
        setRevFor(scope, res.data?.revision);
        publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: bcastScopeFor(scope), action: 'sync', timestamp: Date.now() });
        notify('success', `"${confirmAction.item.name}" moved to Trash.`);
      } else if (confirmAction.kind === 'item-permanent') {
        const res = await vaultRequest(
          `${base}/items/${encodeURIComponent(confirmAction.item.id)}?permanent=true&confirmPermanent=true`,
          {
            method: 'DELETE',
            token: tokenRef.current,
            privateToken: privTok,
            headers: { 'x-vault-confirm-permanent': '1' },
            body: { confirmPermanent: true },
            retry: false
          }
        );
        if (!res.ok) { notify('error', res.errorMessage || 'Permanent deletion failed.'); return; }
        setItemsFor(scope, (prev) => prev.filter((it) => it.id !== confirmAction.item.id));
        setRevFor(scope, res.data?.revision);
        publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: bcastScopeFor(scope), action: 'delete', id: confirmAction.item.id, timestamp: Date.now() });
        notify('success', `"${confirmAction.item.name}" permanently deleted.`);
      } else if (confirmAction.kind === 'folder-trash') {
        const res = await vaultRequest(`${base}/folders/${encodeURIComponent(confirmAction.folder.id)}`, {
          method: 'DELETE',
          token: tokenRef.current,
          privateToken: privTok,
          retry: false
        });
        if (!res.ok) { notify('error', res.errorMessage || 'Could not move folder to Trash.'); return; }
        if (Array.isArray(res.data?.folders)) setFoldersFor(scope, res.data.folders);
        if (Array.isArray(res.data?.items)) setItemsFor(scope, res.data.items);
        setRevFor(scope, res.data?.revision);
        if (scope === 'main' && selectedMainFolder === confirmAction.folder.name) setSelectedMainFolder('ALL');
        if (scope === 'secret' && selectedSecretFolder === confirmAction.folder.name) setSelectedSecretFolder('ALL');
        publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: bcastScopeFor(scope), action: 'sync', timestamp: Date.now() });
        notify('success', `Folder "${confirmAction.folder.name}" moved to Trash.`);
      } else if (confirmAction.kind === 'folder-permanent') {
        const res = await vaultRequest(
          `${base}/folders/${encodeURIComponent(confirmAction.folder.id)}?permanent=true&confirmPermanent=true`,
          {
            method: 'DELETE',
            token: tokenRef.current,
            privateToken: privTok,
            headers: { 'x-vault-confirm-permanent': '1' },
            body: { confirmPermanent: true },
            retry: false
          }
        );
        if (!res.ok) { notify('error', res.errorMessage || 'Permanent folder deletion failed.'); return; }
        if (Array.isArray(res.data?.folders)) setFoldersFor(scope, res.data.folders);
        if (Array.isArray(res.data?.items)) setItemsFor(scope, res.data.items);
        setRevFor(scope, res.data?.revision);
        publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: bcastScopeFor(scope), action: 'sync', timestamp: Date.now() });
        notify('success', `Folder "${confirmAction.folder.name}" permanently deleted.`);
      } else if (confirmAction.kind === 'empty-trash') {
        const res = await vaultRequest(`${base}/trash/empty`, {
          method: 'POST',
          token: tokenRef.current,
          privateToken: privTok,
          headers: { 'x-vault-confirm-permanent': '1' },
          body: { confirmPermanent: true },
          retry: false
        });
        if (!res.ok) { notify('error', res.errorMessage || 'Could not empty Trash.'); return; }
        await refreshFiles(scope, true, false);
        publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: bcastScopeFor(scope), action: 'sync', timestamp: Date.now() });
        notify('success', `${scope === 'secret' ? 'Secret Vault' : 'Main Vault'} Trash emptied.`);
      }
    } finally {
      setActionBusy(false);
      setConfirmAction(null);
    }
  };

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingBackup(true);
    const label = backupLabel.trim() || 'Admin Manual Snapshot';
    const res = await vaultRequest<{ success: boolean; backup?: VaultBackupSnapshot }>('/api/vault/admin/backups', {
      method: 'POST',
      token: tokenRef.current,
      body: { label },
      retry: false
    });
    setCreatingBackup(false);
    if (!res.ok) {
      notify('error', res.errorMessage || 'Could not create backup snapshot.');
      return;
    }
    setBackupLabel('');
    notify('success', `Snapshot "${res.data?.backup?.label || label}" created.`);
    void loadBackups();
  };

  const handleRestoreSnapshot = async (snap: VaultBackupSnapshot) => {
    setRestoringSnapId(snap.id);
    const res = await vaultRequest(`/api/vault/admin/backups/${encodeURIComponent(snap.id)}/restore`, {
      method: 'POST',
      token: tokenRef.current,
      body: { confirmRestore: true },
      retry: false
    });
    setRestoringSnapId(null);
    setConfirmRestoreSnap(null);
    if (!res.ok) {
      notify('error', res.errorMessage || 'Could not restore snapshot.');
      return;
    }
    notify('success', `Restored snapshot "${snap.label}".`);
    await refreshFiles('main', true, false);
    if (secretTokenRef.current) await refreshFiles('secret', true, false);
    void loadBackups();
    setDashboardRefreshTick((t) => t + 1);
  };

  // Filtered lists
  const activeMainFolders = useMemo(() => mainFolders.filter((f) => !f.deletedAt), [mainFolders]);
  const trashedMainFolders = useMemo(() => mainFolders.filter((f) => Boolean(f.deletedAt)), [mainFolders]);
  const trashedMainItems = useMemo(() => mainItems.filter((it) => Boolean(it.deletedAt)), [mainItems]);

  const activeSecretFolders = useMemo(() => secretFolders.filter((f) => !f.deletedAt), [secretFolders]);
  const trashedSecretFolders = useMemo(() => secretFolders.filter((f) => Boolean(f.deletedAt)), [secretFolders]);
  const trashedSecretItems = useMemo(() => secretItems.filter((it) => Boolean(it.deletedAt)), [secretItems]);

  const filteredMainItems = useMemo(() => {
    const q = mainSearch.trim().toLowerCase();
    return mainItems.filter((it) => {
      if (it.deletedAt) return false;
      if (selectedMainFolder !== 'ALL' && (it.folder || DEFAULT_VAULT_FOLDER) !== selectedMainFolder) return false;
      if (!q) return true;
      return `${it.name} ${it.folder || ''} ${it.description || ''}`.toLowerCase().includes(q);
    });
  }, [mainItems, selectedMainFolder, mainSearch]);

  const filteredSecretItems = useMemo(() => {
    const q = secretSearch.trim().toLowerCase();
    return secretItems.filter((it) => {
      if (it.deletedAt) return false;
      if (selectedSecretFolder !== 'ALL' && (it.folder || DEFAULT_SECRET_FOLDER) !== selectedSecretFolder) return false;
      if (!q) return true;
      return `${it.name} ${it.folder || ''} ${it.description || ''}`.toLowerCase().includes(q);
    });
  }, [secretItems, selectedSecretFolder, secretSearch]);

  // Countdown badge styling
  const timerTone = (sec: number, isSecretTone: boolean) => {
    if (sec <= 20) return p.isMono ? 'border-white text-white bg-zinc-900' : p.isLight ? 'border-rose-300 text-rose-700 bg-rose-50' : 'border-rose-500/50 text-rose-300 bg-rose-500/15';
    if (sec <= 60) return p.isMono ? 'border-zinc-400 text-white bg-zinc-900' : p.isLight ? 'border-amber-300 text-amber-800 bg-amber-50' : 'border-amber-500/50 text-amber-300 bg-amber-500/15';
    return isSecretTone ? `${ps.border} ${ps.accentText} ${ps.subtleSurface}` : `${p.border} ${p.muted} ${p.subtleSurface}`;
  };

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
          subtitleOverride="Sign in with your Main Vault Administrator password to manage security, storage, Trash recovery, and backups."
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

  const renderBrowser = (scope: VaultScope) => {
    const isSec = scope === 'secret';
    const pal = isSec ? ps : p;
    const activeFolders = isSec ? activeSecretFolders : activeMainFolders;
    const listItems = isSec ? filteredSecretItems : filteredMainItems;
    const selectedFolder = isSec ? selectedSecretFolder : selectedMainFolder;
    const setSelectedFolder = isSec ? setSelectedSecretFolder : setSelectedMainFolder;
    const query = isSec ? secretSearch : mainSearch;
    const setQuery = isSec ? setSecretSearch : setMainSearch;
    const liveState = isSec ? secretLiveState : mainLiveState;
    const defaultFolder = isSec ? DEFAULT_SECRET_FOLDER : DEFAULT_VAULT_FOLDER;

    return (
      <div className="space-y-4">
        {/* Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-0 max-w-md">
            <div className="relative flex-1 min-w-0">
              <Search size={14} className={`absolute left-3 top-1/2 -translate-y-1/2 ${pal.subtle}`} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isSec ? 'Search Secret Vault...' : 'Search Main Vault...'}
                className={`w-full h-10 rounded-xl border pl-9 pr-3 text-xs outline-none ${pal.input}`}
              />
            </div>
            <span
              className={`h-10 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 shrink-0 ${pal.border} ${pal.subtleSurface} ${pal.muted}`}
              title={`Real-time sync: ${liveState}`}
            >
              <Radio
                size={12}
                className={
                  liveState === 'live'
                    ? pal.isMono ? 'text-white' : pal.isLight ? 'text-emerald-600' : 'text-emerald-400'
                    : pal.subtle
                }
              />
              <span className="hidden sm:inline capitalize">{liveState}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className={`flex items-center p-0.5 rounded-lg border ${pal.border} ${pal.subtleSurface}`}>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Square grid view"
                className={`w-8 h-8 rounded-md flex items-center justify-center cursor-pointer ${viewMode === 'grid' ? pal.navActive : pal.navIdle}`}
              >
                <LayoutGrid size={14} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="Table list view"
                className={`w-8 h-8 rounded-md flex items-center justify-center cursor-pointer ${viewMode === 'list' ? pal.navActive : pal.navIdle}`}
              >
                <List size={14} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setFolderModalState({ scope, folder: null })}
              className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${pal.secondaryBtn}`}
            >
              <FolderPlus size={14} /> Folder
            </button>
            <button
              type="button"
              onClick={() => setEditorState({ scope, item: null })}
              className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${pal.secondaryBtn}`}
            >
              <Plus size={14} /> Note
            </button>
            <button
              type="button"
              onClick={() => setUploadScope(scope)}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${pal.primaryBtn}`}
            >
              <Upload size={14} /> Upload
            </button>
            {isSec && (
              <>
                <button
                  type="button"
                  onClick={() => setPwModalScope('secret')}
                  className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${pal.secondaryBtn}`}
                >
                  <KeyRound size={13} /> Password
                </button>
                <button
                  type="button"
                  onClick={() => void handleLockSecret()}
                  className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${pal.dangerTextBtn}`}
                >
                  <Lock size={13} /> Lock
                </button>
              </>
            )}
          </div>
        </div>

        {/* Folder Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedFolder('ALL')}
            className={`h-8 px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              selectedFolder === 'ALL' ? pal.primaryBtn : pal.secondaryBtn
            }`}
          >
            All Folders ({(isSec ? secretItems : mainItems).filter((i) => !i.deletedAt).length})
          </button>
          {activeFolders.map((folder) => {
            const count = (isSec ? secretItems : mainItems).filter((i) => !i.deletedAt && (i.folder || defaultFolder) === folder.name).length;
            const active = selectedFolder === folder.name;
            return (
              <div
                key={folder.id}
                className={`inline-flex items-center rounded-lg border shrink-0 transition-colors ${active ? pal.navActive : pal.panelAlt}`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedFolder(folder.name)}
                  className="h-8 pl-2.5 pr-1.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Folder size={13} style={folder.color ? { color: folder.color } : undefined} />
                  <span className="max-w-[140px] truncate">{folder.name}</span>
                  <span className={`text-[10px] tabular-nums ${pal.subtle}`}>{count}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFolderModalState({ scope, folder })}
                  title="Edit folder"
                  className={`w-6 h-8 flex items-center justify-center cursor-pointer ${pal.muted} hover:opacity-100`}
                >
                  <Pencil size={11} />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction({ kind: 'folder-trash', scope, folder })}
                  title="Move folder to Trash"
                  className={`w-6 h-8 pr-1 flex items-center justify-center cursor-pointer ${pal.muted} ${pal.isMono ? '' : pal.isLight ? 'hover:text-rose-700' : 'hover:text-rose-400'}`}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            );
          })}
        </div>

        {/* Content: Square-Box Grid OR Non-Overlapping Table / Mobile Cards */}
        {listItems.length === 0 ? (
          <div className={`rounded-2xl border p-12 text-center space-y-2 ${pal.panelAlt}`}>
            <FolderOpen size={26} className={`mx-auto ${pal.subtle}`} />
            <div className={`text-sm font-medium ${pal.heading}`}>No active files or notes</div>
            <p className={`text-xs ${pal.muted}`}>Upload a file or create a note in this folder to get started.</p>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {listItems.map((item) => (
              <div
                key={item.id}
                className={`group aspect-square rounded-2xl border p-3.5 flex flex-col justify-between transition-all min-w-0 ${pal.panelAlt} hover:shadow-md`}
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className={`text-[10px] font-semibold uppercase tracking-wide truncate ${pal.accentText}`}>
                    {getItemTypeLabel(item)}
                  </span>
                  {item.encrypted && <ShieldCheck size={12} className={`shrink-0 ${pal.accentText}`} />}
                </div>

                <div className="flex flex-col items-center text-center gap-2 my-auto px-1 min-w-0">
                  <div className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${pal.accentIconBox}`}>
                    {renderFileIcon(item, 20)}
                  </div>
                  <div className={`text-xs font-semibold leading-snug line-clamp-2 break-words w-full ${pal.heading}`} title={item.name}>
                    {item.name}
                  </div>
                  <div className={`text-[10px] truncate w-full ${pal.muted}`}>
                    {item.folder || defaultFolder}
                  </div>
                </div>

                <div className={`pt-2 border-t flex items-center justify-between gap-1 ${pal.border}`}>
                  <span className={`text-[10px] tabular-nums truncate ${pal.subtle}`}>{formatBytes(item.sizeBytes)}</span>
                  <div className="inline-flex items-center gap-0.5 shrink-0">
                    <button type="button" onClick={() => void handleDownload(scope, item)} title="Download" className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${pal.muted} ${pal.hoverBg}`}>
                      <Download size={12} />
                    </button>
                    {item.fileType === 'text' && (
                      <button type="button" onClick={() => setEditorState({ scope, item })} title="Edit" className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${pal.muted} ${pal.hoverBg}`}>
                        <Pencil size={12} />
                      </button>
                    )}
                    <button type="button" onClick={() => setRenameState({ scope, item })} title="Rename / Move" className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${pal.muted} ${pal.hoverBg}`}>
                      <FolderOpen size={12} />
                    </button>
                    <button type="button" onClick={() => setConfirmAction({ kind: 'item-trash', scope, item })} title="Move to Trash" className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${pal.muted} ${pal.isMono ? '' : pal.isLight ? 'hover:text-rose-700' : 'hover:text-rose-400'} ${pal.hoverBg}`}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            {/* Mobile Stacked Cards */}
            <div className="md:hidden space-y-2.5">
              {listItems.map((item) => (
                <div key={item.id} className={`rounded-xl border p-3.5 space-y-2.5 ${pal.panelAlt}`}>
                  <div className="flex items-start gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${pal.accentIconBox}`}>
                      {renderFileIcon(item, 16)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={`text-sm font-semibold truncate ${pal.heading}`}>{item.name}</div>
                      <div className={`text-[11px] truncate mt-0.5 ${pal.muted}`}>
                        {item.folder || defaultFolder} · {formatBytes(item.sizeBytes)} · {formatShortDate(item.updatedAt)}
                      </div>
                    </div>
                  </div>
                  <div className={`flex items-center justify-end gap-1.5 pt-2 border-t ${pal.border}`}>
                    <button type="button" onClick={() => void handleDownload(scope, item)} className={`h-8 px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${pal.secondaryBtn}`}>
                      <Download size={12} /> Save
                    </button>
                    {item.fileType === 'text' && (
                      <button type="button" onClick={() => setEditorState({ scope, item })} className={`h-8 px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${pal.secondaryBtn}`}>
                        <Pencil size={12} /> Edit
                      </button>
                    )}
                    <button type="button" onClick={() => setRenameState({ scope, item })} className={`h-8 px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${pal.secondaryBtn}`}>
                      <FolderOpen size={12} /> Move
                    </button>
                    <button type="button" onClick={() => setConfirmAction({ kind: 'item-trash', scope, item })} className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${pal.dangerTextBtn}`}>
                      <Trash2 size={12} /> Trash
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Fixed-Layout Non-Overlapping Table */}
            <div className={`hidden md:block rounded-2xl border overflow-x-auto ${pal.panelAlt}`}>
              <table className="w-full min-w-[700px] text-left text-xs table-fixed">
                <thead className={`border-b ${pal.border} ${pal.tableHeadBg}`}>
                  <tr>
                    <th className="w-[38%] py-3 px-4 font-medium">Name</th>
                    <th className="w-[20%] py-3 px-3 font-medium">Folder</th>
                    <th className="w-[11%] py-3 px-3 font-medium">Size</th>
                    <th className="w-[15%] py-3 px-3 font-medium">Updated</th>
                    <th className="w-[16%] py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${pal.divider}`}>
                  {listItems.map((item) => (
                    <tr key={item.id} className={pal.tableRowHover}>
                      <td className="py-3 px-4 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`text-sm font-medium truncate ${pal.heading}`} title={item.name}>{item.name}</span>
                          {item.encrypted && <ShieldCheck size={12} className={`${pal.accentText} shrink-0`} />}
                        </div>
                        <div className={`text-[11px] ${pal.muted}`}>{getItemTypeLabel(item)}</div>
                      </td>
                      <td className={`py-3 px-3 truncate ${pal.muted}`} title={item.folder || defaultFolder}>
                        {item.folder || defaultFolder}
                      </td>
                      <td className={`py-3 px-3 tabular-nums whitespace-nowrap ${pal.muted}`}>{formatBytes(item.sizeBytes)}</td>
                      <td className={`py-3 px-3 tabular-nums whitespace-nowrap ${pal.subtle}`}>{formatShortDate(item.updatedAt)}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button type="button" onClick={() => void handleDownload(scope, item)} title="Download" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${pal.muted} ${pal.hoverBg}`}>
                            <Download size={14} />
                          </button>
                          {item.fileType === 'text' && (
                            <button type="button" onClick={() => setEditorState({ scope, item })} title="Edit" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${pal.muted} ${pal.hoverBg}`}>
                              <Pencil size={14} />
                            </button>
                          )}
                          <button type="button" onClick={() => setRenameState({ scope, item })} title="Rename / Move" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${pal.muted} ${pal.hoverBg}`}>
                            <FolderOpen size={14} />
                          </button>
                          <button type="button" onClick={() => setConfirmAction({ kind: 'item-trash', scope, item })} title="Move to Trash" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${pal.muted} ${pal.isMono ? '' : pal.isLight ? 'hover:text-rose-700' : 'hover:text-rose-400'} ${pal.hoverBg}`}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    );
  };

  const renderSecretGate = () => {
    if (secretOpening) {
      return (
        <div className={`rounded-2xl border p-12 text-center space-y-3 ${ps.panel}`}>
          <RefreshCw size={22} className={`mx-auto animate-spin ${ps.accentText}`} />
          <p className={`text-sm ${ps.muted}`}>Checking Secret Vault protection...</p>
        </div>
      );
    }
    return (
      <div className={`rounded-2xl overflow-hidden border ${ps.border}`}>
        <VaultAuthGate
          mode="private"
          embedded
          initialized={secretInitialized}
          adminResetAvailable={false}
          ownerGoogleResetAvailable={false}
          externalError={secretAuthError}
          titleOverride="Unlock Secret Vault"
          subtitleOverride="Secret Vault stays isolated even inside the Admin Panel. Enter your independent Secret Vault password to view, manage, or permanently delete Secret items."
          onUnlock={handleSecretUnlock}
          onSetupPassword={handleSecretSetup}
          currentTheme={currentTheme}
        />
      </div>
    );
  };

  const renderTrashTab = () => {
    const isSec = trashScope === 'secret';
    const tFolders = isSec ? trashedSecretFolders : trashedMainFolders;
    const tItems = isSec ? trashedSecretItems : trashedMainItems;
    const hasTrash = tFolders.length > 0 || tItems.length > 0;
    const defaultFolder = isSec ? DEFAULT_SECRET_FOLDER : DEFAULT_VAULT_FOLDER;

    return (
      <div className="space-y-4">
        <div className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${p.warningBox}`}>
          <div className="flex items-start gap-2.5 text-xs leading-relaxed">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>
              <strong>Permanent Deletion Control (Admin-Only):</strong> Deleted items stay in Trash permanently with no automatic cleanup. Restore items anytime, or explicitly confirm permanent deletion here.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className={`flex items-center p-0.5 rounded-lg border ${p.border} ${p.subtleSurface}`}>
              <button
                type="button"
                onClick={() => setTrashScope('main')}
                className={`h-8 px-3 rounded-md text-xs font-medium cursor-pointer ${trashScope === 'main' ? p.navActive : p.navIdle}`}
              >
                Main ({trashedMainFilesCount + trashedMainFolders.length})
              </button>
              <button
                type="button"
                onClick={() => setTrashScope('secret')}
                className={`h-8 px-3 rounded-md text-xs font-medium cursor-pointer ${trashScope === 'secret' ? ps.navActive : p.navIdle}`}
              >
                Secret {secretToken ? `(${trashedSecretItems.length + trashedSecretFolders.length})` : '(Locked)'}
              </button>
            </div>
            {(!isSec || secretToken) && hasTrash && (
              <button
                type="button"
                onClick={() => setConfirmAction({ kind: 'empty-trash', scope: trashScope })}
                className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${p.dangerBtn}`}
              >
                <Trash2 size={13} /> Empty Trash
              </button>
            )}
          </div>
        </div>

        {isSec && !secretToken ? (
          renderSecretGate()
        ) : !hasTrash ? (
          <div className={`rounded-2xl border p-12 text-center space-y-2 ${p.panelAlt}`}>
            <Trash2 size={26} className={`mx-auto ${p.subtle}`} />
            <div className={`text-sm font-medium ${p.heading}`}>{isSec ? 'Secret Vault' : 'Main Vault'} Trash is empty</div>
            <p className={`text-xs ${p.muted}`}>Files and folders deleted by users will appear here for safe recovery.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {tFolders.length > 0 && (
              <div className="space-y-2.5">
                <h3 className={`text-xs font-semibold uppercase tracking-wide ${p.muted}`}>Trashed Folders ({tFolders.length})</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {tFolders.map((folder) => (
                    <div key={folder.id} className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${p.panelAlt}`}>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <Folder size={15} className="shrink-0" style={folder.color ? { color: folder.color } : undefined} />
                          <span className={`text-sm font-medium truncate ${p.heading}`}>{folder.name}</span>
                        </div>
                        <div className={`text-[11px] mt-0.5 tabular-nums ${p.subtle}`}>
                          Deleted {formatShortDate(folder.deletedAt || undefined)}
                        </div>
                      </div>
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleRestoreFolder(trashScope, folder)}
                          className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${p.secondaryBtn}`}
                        >
                          <RotateCcw size={12} /> Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ kind: 'folder-permanent', scope: trashScope, folder })}
                          title="Permanently delete folder"
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer ${p.dangerTextBtn}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tItems.length > 0 && (
              <div className="space-y-2.5">
                <h3 className={`text-xs font-semibold uppercase tracking-wide ${p.muted}`}>Trashed Files & Notes ({tItems.length})</h3>
                <div className={`rounded-2xl border overflow-x-auto ${p.panelAlt}`}>
                  <table className="w-full min-w-[680px] text-left text-xs table-fixed">
                    <thead className={`border-b ${p.border} ${p.tableHeadBg}`}>
                      <tr>
                        <th className="w-[34%] py-3 px-4 font-medium">Name</th>
                        <th className="w-[20%] py-3 px-3 font-medium">Original Folder</th>
                        <th className="w-[11%] py-3 px-3 font-medium">Size</th>
                        <th className="w-[15%] py-3 px-3 font-medium">Deleted</th>
                        <th className="w-[20%] py-3 px-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${p.divider}`}>
                      {tItems.map((item) => (
                        <tr key={item.id} className={p.tableRowHover}>
                          <td className="py-3 px-4 min-w-0">
                            <div className={`text-sm font-medium truncate ${p.heading}`}>{item.name}</div>
                            <div className={`text-[11px] ${p.muted}`}>{getItemTypeLabel(item)}</div>
                          </td>
                          <td className={`py-3 px-3 truncate ${p.muted}`}>{item.originalFolder || item.folder || defaultFolder}</td>
                          <td className={`py-3 px-3 tabular-nums ${p.muted}`}>{formatBytes(item.sizeBytes)}</td>
                          <td className={`py-3 px-3 tabular-nums ${p.subtle}`}>{formatShortDate(item.deletedAt || undefined)}</td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleRestoreItem(trashScope, item)}
                                className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${p.secondaryBtn}`}
                              >
                                <RotateCcw size={12} /> Restore
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmAction({ kind: 'item-permanent', scope: trashScope, item })}
                                className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${p.dangerTextBtn}`}
                              >
                                <Trash2 size={12} /> Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderBackupsTab = () => (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`rounded-2xl border p-4 ${p.panelAlt}`}>
          <div className={`text-[11px] ${p.muted}`}>Snapshots Saved</div>
          <div className={`text-xl font-semibold tabular-nums mt-1 ${p.heading}`}>{snapshots.length} / {backupsMeta.maxSnapshots}</div>
        </div>
        <div className={`rounded-2xl border p-4 ${p.panelAlt}`}>
          <div className={`text-[11px] ${p.muted}`}>Total Snapshot Size</div>
          <div className={`text-xl font-semibold tabular-nums mt-1 ${p.heading}`}>{formatBytes(backupsMeta.totalBytes)}</div>
        </div>
        <div className={`rounded-2xl border p-4 ${p.panelAlt}`}>
          <div className={`text-[11px] ${p.muted}`}>Main Sync Stream</div>
          <div className={`text-base font-semibold capitalize mt-1 flex items-center gap-1.5 ${p.heading}`}>
            <Radio size={14} className={mainLiveState === 'live' ? (p.isLight ? 'text-emerald-600' : 'text-emerald-400') : p.subtle} />
            <span>{mainLiveState} (rev #{mainRevisionRef.current})</span>
          </div>
        </div>
        <div className={`rounded-2xl border p-4 ${ps.panel}`}>
          <div className={`text-[11px] ${ps.accentText}`}>Secret Sync Stream</div>
          <div className={`text-base font-semibold capitalize mt-1 flex items-center gap-1.5 ${ps.heading}`}>
            <Radio size={14} className={secretToken && secretLiveState === 'live' ? (p.isLight ? 'text-emerald-600' : 'text-emerald-400') : ps.subtle} />
            <span>{secretToken ? `${secretLiveState} (rev #${secretRevisionRef.current})` : 'Locked'}</span>
          </div>
        </div>
      </div>

      <form onSubmit={handleCreateBackup} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <input
          type="text"
          value={backupLabel}
          onChange={(e) => setBackupLabel(e.target.value)}
          placeholder="Snapshot label (e.g. weekly-verified-backup)"
          maxLength={48}
          className={`flex-1 h-10 rounded-xl border px-3.5 text-xs outline-none ${p.input}`}
        />
        <button
          type="submit"
          disabled={creatingBackup}
          className={`h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 ${p.primaryBtn}`}
        >
          {creatingBackup ? <Loader2 size={14} className="animate-spin" /> : <DatabaseBackup size={14} />}
          <span>{creatingBackup ? 'Creating...' : 'Create Backup Snapshot'}</span>
        </button>
        <button
          type="button"
          onClick={() => void loadBackups()}
          disabled={loadingBackups}
          className={`h-10 px-3.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
        >
          <RefreshCw size={13} className={loadingBackups ? 'animate-spin' : ''} /> Refresh
        </button>
      </form>

      {/* Off-site Google Drive Backup (uses existing Google Workspace OAuth, no extra API key) */}
      <div className={`rounded-2xl border p-4 space-y-3 ${p.panelAlt}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className={`text-xs font-semibold flex items-center gap-2 ${p.heading}`}>
              <CloudUpload size={15} className="shrink-0" />
              <span>Off-site Google Drive Backup</span>
            </div>
            <p className={`text-[11px] leading-relaxed ${p.muted}`}>
              Save a timestamped backup of {mainItems.length} main items{secretToken ? ` and ${secretItems.length} secret items` : ''} directly to a <strong>TechVanta Vault Backups</strong> folder in your Google Drive using your Google account sign-in (no extra API keys).
            </p>
            {lastDriveBackup && (
              <a
                href={lastDriveBackup.fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-1 text-[11px] font-medium hover:underline pt-0.5 ${p.isLight ? 'text-blue-700' : 'text-blue-400'}`}
              >
                <span>Last Drive backup: {lastDriveBackup.fileName} ({formatBytes(lastDriveBackup.sizeBytes)})</span>
                <ExternalLink size={11} />
              </a>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingDriveBackups}
              onClick={() => void handleLoadDriveBackups()}
              className={`h-10 px-3.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${p.secondaryBtn}`}
            >
              {loadingDriveBackups ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              <span>View Drive Backups</span>
            </button>
            <button
              type="button"
              disabled={backingUpToDrive}
              onClick={() => setConfirmDriveBackup(true)}
              className={`h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${p.primaryBtn}`}
            >
              {backingUpToDrive ? <Loader2 size={14} className="animate-spin" /> : <CloudUpload size={14} />}
              <span>{backingUpToDrive ? 'Uploading...' : 'Back up to Google Drive'}</span>
            </button>
          </div>
        </div>
        {driveBackups !== null && (
          <div className={`rounded-xl border divide-y ${p.border} ${p.divider}`}>
            {driveBackups.length === 0 ? (
              <div className={`px-3.5 py-3 text-[11px] ${p.subtle}`}>
                No saved backups in Google Drive yet. Click &ldquo;Back up to Google Drive&rdquo; to create your first off-site copy.
              </div>
            ) : (
              driveBackups.slice(0, 8).map((entry) => (
                <div key={entry.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-[11px]">
                  <div className="min-w-0">
                    <div className={`font-medium truncate ${p.heading}`}>{entry.name}</div>
                    <div className={p.subtle}>{formatExactDate(entry.createdTime)} · {formatBytes(entry.size)}</div>
                  </div>
                  {entry.webViewLink && (
                    <a
                      href={entry.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1 font-medium shrink-0 hover:underline ${p.isLight ? 'text-blue-700' : 'text-blue-400'}`}
                    >
                      <span>Open</span>
                      <ExternalLink size={11} />
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {confirmDriveBackup && (
        <div className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${p.infoBox}`}>
          <div className="text-xs leading-relaxed">
            <strong>Confirm Google Drive Upload:</strong> Sign in with your Google account and upload a JSON snapshot ({mainItems.length} main items{secretToken ? `, ${secretItems.length} secret items` : ''}, folders &amp; metadata) into <strong>TechVanta Vault Backups</strong>?
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={() => setConfirmDriveBackup(false)} className={`h-9 px-3 rounded-lg text-xs font-medium cursor-pointer ${p.secondaryBtn}`}>
              Cancel
            </button>
            <button type="button" onClick={() => void handleConfirmDriveBackup()} className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${p.primaryBtn}`}>
              Upload Backup
            </button>
          </div>
        </div>
      )}

      {confirmRestoreSnap && (
        <div className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${p.warningBox}`}>
          <div className="text-xs leading-relaxed">
            <strong>Confirm Snapshot Restore:</strong> Restore "{confirmRestoreSnap.label}" ({formatExactDate(confirmRestoreSnap.createdAt)})? A safety backup of your current state is saved automatically before restoring.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={() => setConfirmRestoreSnap(null)} disabled={Boolean(restoringSnapId)} className={`h-9 px-3 rounded-lg text-xs font-medium cursor-pointer ${p.secondaryBtn}`}>
              Cancel
            </button>
            <button type="button" onClick={() => void handleRestoreSnapshot(confirmRestoreSnap)} disabled={Boolean(restoringSnapId)} className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${p.warningBtn}`}>
              {restoringSnapId && <Loader2 size={12} className="animate-spin" />} Restore Now
            </button>
          </div>
        </div>
      )}

      <div className={`rounded-2xl border overflow-x-auto ${p.panelAlt}`}>
        <table className="w-full min-w-[660px] text-left text-xs table-fixed">
          <thead className={`border-b ${p.border} ${p.tableHeadBg}`}>
            <tr>
              <th className="w-[30%] py-3 px-4 font-medium">Snapshot Label</th>
              <th className="w-[22%] py-3 px-3 font-medium">Main / Secret Counts</th>
              <th className="w-[14%] py-3 px-3 font-medium">Checksum</th>
              <th className="w-[12%] py-3 px-3 font-medium">Size</th>
              <th className="w-[10%] py-3 px-3 font-medium">Age</th>
              <th className="w-[12%] py-3 px-4 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className={`divide-y ${p.divider}`}>
            {snapshots.length === 0 ? (
              <tr>
                <td colSpan={6} className={`py-10 text-center ${p.subtle}`}>
                  {loadingBackups ? 'Loading snapshots...' : 'No snapshots yet. Create your first verified backup snapshot above.'}
                </td>
              </tr>
            ) : (
              snapshots.map((snap) => (
                <tr key={snap.id} className={p.tableRowHover}>
                  <td className="py-3 px-4 min-w-0">
                    <div className={`font-semibold truncate ${p.heading}`}>{snap.label}</div>
                    <div className={`text-[10px] font-mono truncate ${p.subtle}`}>{snap.id}</div>
                  </td>
                  <td className={`py-3 px-3 tabular-nums ${p.muted}`}>
                    Main {snap.mainItems}f/{snap.mainFolders}d · Secret {snap.secretItems}f/{snap.secretFolders}d
                  </td>
                  <td className={`py-3 px-3 font-mono text-[11px] truncate ${p.subtle}`}>{snap.checksum.slice(0, 12)}</td>
                  <td className={`py-3 px-3 tabular-nums ${p.muted}`}>{formatBytes(snap.totalBytes)}</td>
                  <td className={`py-3 px-3 tabular-nums whitespace-nowrap ${p.subtle}`} title={formatExactDate(snap.createdAt)}>{formatShortDate(snap.createdAt)}</td>
                  <td className="py-3 px-4 text-right">
                    <button type="button" onClick={() => setConfirmRestoreSnap(snap)} className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${p.secondaryBtn}`}>
                      <RotateCcw size={12} /> Restore
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className={`text-[11px] leading-relaxed ${p.subtle}`}>
        <strong>Durability Notice:</strong> Snapshots are stored locally alongside encrypted vault blobs (`vault_data/.backups/snapshots/`) and protect against accidental deletion or bad edits. On ephemeral or cloud-container hosting, instance replacement can reset local disk — export or mirror backups to durable off-server storage for long-term disaster recovery.
      </p>
    </div>
  );

  const trashedMainFilesCount = trashedMainItems.length;
  const totalMainTrash = trashedMainFilesCount + trashedMainFolders.length;

  const activeModalScope: VaultScope = editorState?.scope || uploadScope || renameState?.scope || folderModalState?.scope || pwModalScope || 'main';
  const modalFolders = activeModalScope === 'secret' ? activeSecretFolders : activeMainFolders;
  const modalDefaultFolder = activeModalScope === 'secret' ? DEFAULT_SECRET_FOLDER : DEFAULT_VAULT_FOLDER;

  const confirmModalCopy = (() => {
    if (!confirmAction) return null;
    switch (confirmAction.kind) {
      case 'item-trash':
        return {
          title: 'Move Item to Trash?',
          message: `"${confirmAction.item.name}" will move to Trash with its metadata preserved. It will NOT be permanently deleted automatically.`,
          label: 'Move to Trash',
          tone: 'warning' as const
        };
      case 'item-permanent':
        return {
          title: 'Permanently Delete Item?',
          message: `"${confirmAction.item.name}" and its encrypted file blob will be permanently erased. This Admin action cannot be undone.`,
          label: 'Delete Permanently',
          tone: 'danger' as const
        };
      case 'folder-trash':
        return {
          title: 'Move Folder to Trash?',
          message: `"${confirmAction.folder.name}", its subfolders, and all contained files will move to Trash together so the structure can be restored intact.`,
          label: 'Move Folder to Trash',
          tone: 'warning' as const
        };
      case 'folder-permanent':
        return {
          title: 'Permanently Delete Folder?',
          message: `"${confirmAction.folder.name}" and everything inside it will be permanently erased. This Admin action cannot be undone.`,
          label: 'Delete Folder Permanently',
          tone: 'danger' as const
        };
      case 'empty-trash':
        return {
          title: `Empty ${confirmAction.scope === 'secret' ? 'Secret Vault' : 'Main Vault'} Trash?`,
          message: `All trashed files and folders inside ${confirmAction.scope === 'secret' ? 'Secret Vault' : 'Main Vault'} will be permanently deleted. This cannot be undone.`,
          label: 'Empty Trash Permanently',
          tone: 'danger' as const
        };
    }
  })();

  return (
    <div className={`rounded-2xl border p-4 sm:p-6 space-y-5 ${p.panel} ${p.monoFont}`}>
      {/* Header */}
      <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b ${p.border}`}>
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${p.accentIconBox}`}>
            <Lock size={18} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className={`text-lg font-semibold leading-tight truncate vault-font-display ${p.heading}`}>TechVanta Vault Admin</h2>
              <span className={`text-xs font-semibold shrink-0 ${p.accentText}`}>· Administrator</span>
            </div>
            <p className={`text-xs mt-0.5 ${p.muted}`}>Full control over Main Vault, Secret Vault, Trash recovery, security logs, and snapshots.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`h-9 px-2.5 rounded-lg border text-xs font-mono font-semibold tabular-nums inline-flex items-center gap-1.5 ${timerTone(remainingSec, false)}`}
            title="Main Vault session inactivity countdown"
          >
            <Clock size={13} />
            <span>{formatCountdown(remainingSec)}</span>
          </span>
          {secretToken && (
            <span
              className={`h-9 px-2.5 rounded-lg border text-xs font-mono font-semibold tabular-nums inline-flex items-center gap-1.5 ${timerTone(secretRemainingSec, true)}`}
              title="Secret Vault session inactivity countdown"
            >
              <ShieldAlert size={13} />
              <span>{formatCountdown(secretRemainingSec)}</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              void refreshFiles('main', false, false);
              if (secretToken) void refreshFiles('secret', false, false);
            }}
            className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Sync
          </button>
          <button
            type="button"
            onClick={() => setPwModalScope('main')}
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

      {storageMode === 'ephemeral_tmp' && (
        <div className={`px-4 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${p.warningBox}`}>
          <AlertCircle size={14} className="shrink-0" />
          <span>
            Vault storage is running in temporary mode (/tmp). Files saved here may reset after a server restart or redeploy until durable cloud storage is connected.
          </span>
        </div>
      )}

      {storageMode === 'persistent_local' && (
        <div className={`px-4 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${p.warningBox}`}>
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle size={14} className="shrink-0" />
            <span>
              Running on local server disk fallback — Firebase cloud sync is currently blocked by missing IAM permissions (<span className="font-mono">PERMISSION_DENIED</span>). Local disk does not sync across redeploys.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTab('backups')}
            className={`h-7 px-3 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0 ${p.warningBtn}`}
          >
            Open Backups &amp; Drive
          </button>
        </div>
      )}

      {notice && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${
            notice.type === 'success' ? p.successBox : notice.type === 'error' ? p.dangerBox : p.infoBox
          }`}
        >
          {notice.type === 'success' ? <CheckCircle2 size={14} className="shrink-0" /> : <AlertCircle size={14} className="shrink-0" />}
          <span>{notice.message}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="overflow-x-auto pb-1">
        <div className={`inline-flex items-center gap-1 p-1 rounded-xl border min-w-max ${p.border} ${p.subtleSurface}`}>
          {(
            [
              { id: 'overview', label: 'Security & Logs', icon: LayoutDashboard },
              { id: 'main', label: `Main Vault (${mainItems.filter((i) => !i.deletedAt).length})`, icon: FolderOpen },
              { id: 'secret', label: secretToken ? `Secret Vault (${secretItems.filter((i) => !i.deletedAt).length})` : 'Secret Vault', icon: ShieldAlert },
              { id: 'trash', label: `Trash & Recovery (${totalMainTrash})`, icon: Trash2 },
              { id: 'backups', label: 'Backups & Sync', icon: DatabaseBackup }
            ] as Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ size?: number }> }>
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`h-9 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
                tab === id ? (id === 'secret' ? ps.primaryBtn : p.primaryBtn) : p.navIdle
              }`}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content */}
      {tab === 'overview' && (
        <VaultDashboardPanel
          vaultToken={vaultToken}
          currentTheme={currentTheme}
          refreshTick={dashboardRefreshTick}
          onSettingsUpdated={handleSettingsUpdated}
          onSessionExpired={handleSessionExpired}
          onRestored={() => {
            void refreshFiles('main', true, false);
            if (secretTokenRef.current) void refreshFiles('secret', true, false);
            setDashboardRefreshTick((t) => t + 1);
          }}
          onOpenTrash={() => setTab('trash')}
          onOpenBackups={() => setTab('backups')}
          onNotify={notify}
        />
      )}
      {tab === 'main' && renderBrowser('main')}
      {tab === 'secret' && (secretToken ? renderBrowser('secret') : renderSecretGate())}
      {tab === 'trash' && renderTrashTab()}
      {tab === 'backups' && renderBackupsTab()}

      {/* Modals */}
      {editorState && (
        <DocumentEditorModal
          initialItem={editorState.item}
          isSecret={editorState.scope === 'secret'}
          currentTheme={currentTheme}
          folders={modalFolders}
          defaultFolder={modalFolders[0]?.name || modalDefaultFolder}
          onSave={(payload) => handleSaveDoc(editorState.scope, payload)}
          onClose={() => setEditorState(null)}
        />
      )}

      {uploadScope && (
        <FileUploadModal
          folders={modalFolders}
          isSecret={uploadScope === 'secret'}
          currentTheme={currentTheme}
          defaultFolder={modalFolders[0]?.name || modalDefaultFolder}
          apiBase={apiBaseFor(uploadScope)}
          vaultToken={vaultToken}
          privateToken={uploadScope === 'secret' ? secretToken : undefined}
          maxUploadMb={vaultSettings.maxUploadMb}
          defaultDuplicateMode={vaultSettings.defaultDuplicateMode}
          onItemUploaded={(item, revision) => {
            recordActivity(true);
            setItemsFor(uploadScope, (prev) => upsertItemList(prev, item));
            setRevFor(uploadScope, revision);
            publishVaultBroadcast({
              sourceId: sourceIdRef.current,
              scope: bcastScopeFor(uploadScope),
              action: 'upsert',
              item,
              timestamp: Date.now()
            });
          }}
          onClose={() => setUploadScope(null)}
        />
      )}

      {renameState && (
        <RenameMoveModal
          item={renameState.item}
          isSecret={renameState.scope === 'secret'}
          currentTheme={currentTheme}
          folders={modalFolders}
          onSave={(payload) => handleRenameMove(renameState.scope, payload)}
          onClose={() => setRenameState(null)}
        />
      )}

      {folderModalState && (
        <FolderFormModal
          initialFolder={folderModalState.folder}
          folders={modalFolders}
          isSecret={folderModalState.scope === 'secret'}
          currentTheme={currentTheme}
          onSave={(payload) => handleSaveFolder(folderModalState.scope, payload)}
          onClose={() => setFolderModalState(null)}
        />
      )}

      {pwModalScope && (
        <PasswordSettingsModal
          mode={pwModalScope === 'secret' ? 'private' : 'vault'}
          currentTheme={currentTheme}
          onChangePassword={async (cur, next) => {
            const url = pwModalScope === 'secret'
              ? '/api/vault/private-folder/change-password'
              : '/api/vault/change-password';
            const res = await vaultRequest(url, {
              method: 'POST',
              token: vaultToken,
              privateToken: pwModalScope === 'secret' ? secretToken : undefined,
              body: { currentPassword: cur, newPassword: next },
              retry: false
            });
            if (!res.ok) return { ok: false, error: res.errorMessage };
            if (pwModalScope === 'secret') {
              clearSecretSession('Secret Vault password updated. Unlock with your new password.');
            } else {
              clearSession('Main Vault password updated. Sign in with your new password.');
            }
            return { ok: true };
          }}
          onClose={() => setPwModalScope(null)}
        />
      )}

      {confirmAction && confirmModalCopy && (
        <ConfirmActionModal
          title={confirmModalCopy.title}
          message={confirmModalCopy.message}
          confirmLabel={confirmModalCopy.label}
          tone={confirmModalCopy.tone}
          isSecret={confirmAction.scope === 'secret'}
          isBusy={actionBusy}
          currentTheme={currentTheme}
          onConfirm={() => void executeConfirmAction()}
          onClose={() => { if (!actionBusy) setConfirmAction(null); }}
        />
      )}
    </div>
  );
};

export default AdminVaultManager;
