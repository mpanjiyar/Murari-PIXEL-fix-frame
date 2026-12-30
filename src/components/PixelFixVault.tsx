import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Lock,
  ShieldAlert,
  ShieldCheck,
  FolderOpen,
  FolderPlus,
  FolderArchive,
  FileText,
  FileImage,
  FileSpreadsheet,
  FileArchive,
  File as FileIcon,
  Upload,
  Plus,
  Search,
  LayoutGrid,
  List,
  Trash2,
  RotateCcw,
  Download,
  Eye,
  Pencil,
  MoreVertical,
  ArrowLeft,
  Menu,
  X,
  RefreshCw,
  LogOut,
  KeyRound,
  LayoutDashboard,
  Link2,
  ChevronRight,
  ChevronDown,
  Wifi,
  WifiOff,
  Loader2,
  Clock,
  CheckCircle2,
  AlertCircle,
  ArrowUpDown,
  ExternalLink
} from 'lucide-react';
import {
  VaultItem,
  VaultFolder,
  VaultLink,
  VaultSettings,
  VaultRole,
  SyncStatus,
  SortField,
  SortDirection,
  QueuedOfflineOp,
  SECRET_VAULT_KEY,
  TRASH_VIEW_KEY,
  DASHBOARD_VIEW_KEY,
  TECH_LINKS_KEY,
  DEFAULT_VAULT_FOLDER,
  DEFAULT_SECRET_FOLDER,
  INVALID_PASSWORD_TEXT,
  buildFolderBreadcrumbs,
  buildFolderTree,
  formatBytes,
  formatCountdown,
  formatShortDate,
  getItemTypeLabel,
  isImageItem,
  isSafeExternalUrl,
  upsertItemList,
  createClientRequestId,
  VAULT_INACTIVITY_TIMEOUT_MS,
  publishVaultBroadcast,
  subscribeVaultBroadcast,
  publishVaultActivityTs,
  readVaultActivityTs,
  subscribeVaultActivityTs,
  computeLocalSessionDeadline,
  clampRemoteActivityTs
} from './vault/vaultTypes';
import {
  vaultRequest,
  fetchVaultBlob,
  extractVaultErrorMessage
} from './vault/vaultApi';
import { getVaultPalette } from './vault/vaultTheme';
import { VaultAuthGate } from './vault/VaultAuthGate';
import { PasswordToggleButton } from './vault/PasswordToggleButton';
import {
  ItemPreviewModal,
  DocumentEditorModal,
  FileUploadModal,
  RenameMoveModal,
  FolderFormModal,
  PasswordSettingsModal,
  ConfirmActionModal
} from './vault/VaultModals';
import { VaultDashboardPanel } from './vault/VaultDashboardPanel';

export interface PixelFixVaultProps {
  isOpen: boolean;
  onClose: () => void;
  currentTheme?: string;
  isFullScreenPage?: boolean;
  onBackToWebsite?: () => void;
  onSessionTimeout?: (reason?: string) => void;
  isEmbeddedTab?: boolean;
}

interface ToastMessage {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

type ConfirmState = {
  title: string;
  message: string;
  confirmLabel: string;
  tone: 'danger' | 'warning' | 'primary';
  action: () => Promise<void>;
};

const PAGE_SIZE = 24;

function getFileIcon(item: VaultItem, isSecret: boolean, isMono: boolean, isLight = false) {
  if (isMono) {
    if (isImageItem(item)) return <FileImage size={18} className="text-zinc-300 shrink-0" />;
    if (item.fileType === 'xls' || item.fileType === 'xlsx') return <FileSpreadsheet size={18} className="text-zinc-300 shrink-0" />;
    if (item.fileType === 'zip') return <FileArchive size={18} className="text-zinc-300 shrink-0" />;
    if (item.fileType === 'text' || item.fileType === 'pdf') return <FileText size={18} className="text-zinc-200 shrink-0" />;
    return <FileIcon size={18} className="text-zinc-400 shrink-0" />;
  }
  const accent = isSecret
    ? isLight ? 'text-violet-600' : 'text-violet-400'
    : isLight ? 'text-brand' : 'text-sky-400';
  if (isImageItem(item)) return <FileImage size={18} className={`${isLight ? 'text-cyan-600' : 'text-cyan-400'} shrink-0`} />;
  switch (item.fileType) {
    case 'text': return <FileText size={18} className={`${accent} shrink-0`} />;
    case 'pdf': return <FileText size={18} className={`${isLight ? 'text-rose-600' : 'text-rose-400'} shrink-0`} />;
    case 'xls':
    case 'xlsx': return <FileSpreadsheet size={18} className={`${isLight ? 'text-emerald-600' : 'text-emerald-400'} shrink-0`} />;
    case 'zip': return <FileArchive size={18} className={`${isLight ? 'text-amber-600' : 'text-amber-400'} shrink-0`} />;
    default: return <FileIcon size={18} className={`${isLight ? 'text-slate-500' : 'text-slate-400'} shrink-0`} />;
  }
}

async function computeBlobSha256(blob: Blob): Promise<string | null> {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    const buffer = await blob.arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

export const PixelFixVault: React.FC<PixelFixVaultProps> = ({
  isOpen,
  onClose,
  currentTheme = 'normal',
  isFullScreenPage = false,
  onBackToWebsite,
  onSessionTimeout,
  isEmbeddedTab = false
}) => {
  const sourceIdRef = useRef<string>(createClientRequestId('tab'));

  // Auth / bootstrap state
  const [bootLoading, setBootLoading] = useState(true);
  const [mainInitialized, setMainInitialized] = useState(true);
  const [secretInitialized, setSecretInitialized] = useState(false);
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
  const vaultTokenRef = useRef<string | null>(null);
  const [userRole, setUserRole] = useState<VaultRole>('admin');
  const [allowDownload, setAllowDownload] = useState<boolean>(true);
  const [vaultExpiresAt, setVaultExpiresAt] = useState<number | null>(null);
  const vaultExpiresAtRef = useRef<number | null>(null);
  const keepaliveInFlightRef = useRef<boolean>(false);
  const lastUserActivityRef = useRef<number>(Date.now());
  const mainWarnedLowRef = useRef<boolean>(false);
  const secretWarnedLowRef = useRef<boolean>(false);
  const mainTimeoutMsRef = useRef<number>(VAULT_INACTIVITY_TIMEOUT_MS);
  const secretTimeoutMsRef = useRef<number>(VAULT_INACTIVITY_TIMEOUT_MS);
  const [vaultRemainingSec, setVaultRemainingSec] = useState(0);
  const [mainAuthError, setMainAuthError] = useState<string | null>(null);
  const [mainNeedsReload, setMainNeedsReload] = useState(false);
  const mainRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mainStreamTicketRef = useRef<string | null>(null);
  const secretStreamTicketRef = useRef<string | null>(null);
  const lastFocusSyncRef = useRef<number>(0);
  const [storageMode, setStorageMode] = useState<'firebase_cloud' | 'firebase_firestore' | 'persistent_local' | 'ephemeral_tmp' | null>(null);
  const [sseReconnectNonce, setSseReconnectNonce] = useState(0);

  // Admin elevation modal (for viewer sessions)
  const [elevateModalOpen, setElevateModalOpen] = useState(false);
  const [elevatePw, setElevatePw] = useState('');
  const [showElevatePw, setShowElevatePw] = useState(false);
  const [elevating, setElevating] = useState(false);
  const [elevateError, setElevateError] = useState<string | null>(null);

  // Secret Vault session
  const [privateToken, setPrivateToken] = useState<string | null>(null);
  const privateTokenRef = useRef<string | null>(null);
  const [privateExpiresAt, setPrivateExpiresAt] = useState<number | null>(null);
  const privateExpiresAtRef = useRef<number | null>(null);
  const [secretRemainingSec, setSecretRemainingSec] = useState(0);
  const [secretAuthError, setSecretAuthError] = useState<string | null>(null);
  const [secretNeedsReload, setSecretNeedsReload] = useState(false);
  const [secretGateKey, setSecretGateKey] = useState(0);
  const secretRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const secretUnlockedAtRef = useRef<number>(0);
  const vaultRootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (mainRevealTimerRef.current) {
        clearTimeout(mainRevealTimerRef.current);
        mainRevealTimerRef.current = null;
      }
      if (secretRevealTimerRef.current) {
        clearTimeout(secretRevealTimerRef.current);
        secretRevealTimerRef.current = null;
      }
    };
  }, []);

  // Data state (strictly separated)
  const [mainItems, setMainItems] = useState<VaultItem[]>([]);
  const [mainFolders, setMainFolders] = useState<VaultFolder[]>([]);
  const [mainRevision, setMainRevision] = useState<number>(0);
  const mainRevisionRef = useRef<number>(0);

  const [secretItems, setSecretItems] = useState<VaultItem[]>([]);
  const [secretFolders, setSecretFolders] = useState<VaultFolder[]>([]);
  const [secretRevision, setSecretRevision] = useState<number>(0);
  const secretRevisionRef = useRef<number>(0);
  const mainSyncInFlightRef = useRef<boolean>(false);
  const secretSyncInFlightRef = useRef<boolean>(false);

  // Navigation & view state
  const [activeView, setActiveView] = useState<string>('ALL');
  const [activeSecretFolder, setActiveSecretFolder] = useState<string>('ALL');
  const [secretTrashMode, setSecretTrashMode] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Search, filter, sort, layout, pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'text' | 'docs' | 'images' | 'archive'>('all');
  const [sortField, setSortField] = useState<SortField>('updatedAt');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Sync & offline queue
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'live'
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<QueuedOfflineOp[]>([]);
  const offlineQueueRef = useRef<QueuedOfflineOp[]>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Modals
  const [previewItem, setPreviewItem] = useState<VaultItem | null>(null);
  const [editorItem, setEditorItem] = useState<VaultItem | null | undefined>(undefined);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [renameItem, setRenameItem] = useState<VaultItem | null>(null);
  const [folderModal, setFolderModal] = useState<{ open: boolean; initial?: VaultFolder | null; parentId?: string | null }>({ open: false });
  const [passwordModalMode, setPasswordModalMode] = useState<'vault' | 'private' | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(1);

  const showToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  useEffect(() => { vaultTokenRef.current = vaultToken; }, [vaultToken]);
  useEffect(() => { vaultExpiresAtRef.current = vaultExpiresAt; }, [vaultExpiresAt]);
  useEffect(() => { privateTokenRef.current = privateToken; }, [privateToken]);
  useEffect(() => { privateExpiresAtRef.current = privateExpiresAt; }, [privateExpiresAt]);
  useEffect(() => { mainRevisionRef.current = mainRevision; }, [mainRevision]);
  useEffect(() => { secretRevisionRef.current = secretRevision; }, [secretRevision]);
  useEffect(() => { offlineQueueRef.current = offlineQueue; }, [offlineQueue]);
  useEffect(() => {
    mainTimeoutMsRef.current = Math.max(1, vaultSettings.mainTimeoutMinutes || 5) * 60 * 1000;
    secretTimeoutMsRef.current = Math.max(1, vaultSettings.secretTimeoutMinutes || 5) * 60 * 1000;
  }, [vaultSettings.mainTimeoutMinutes, vaultSettings.secretTimeoutMinutes]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    setOpenMenuId(null);
  }, [activeView, activeSecretFolder, secretTrashMode, searchQuery, typeFilter, sortField, sortDir]);

  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenuId]);

  const isMainUnlocked = Boolean(vaultToken);
  const isSecretView = activeView === SECRET_VAULT_KEY;
  const isSecretUnlocked = Boolean(privateToken);
  const isSecretScopeActive = isSecretView && isSecretUnlocked;
  const isMainTrash = activeView === TRASH_VIEW_KEY;
  const isDashboard = activeView === DASHBOARD_VIEW_KEY;
  const isLinksView = activeView === TECH_LINKS_KEY;
  const currentApiBase = isSecretScopeActive ? '/api/vault/private-folder' : '/api/vault';

  const isAdmin = userRole === 'admin';
  const canDownload = isAdmin || allowDownload;

  // Active theme palette synced with TechVanta theme + electric-blue Main Vault dark mode
  const p = getVaultPalette(currentTheme, isSecretView);
  const pMain = getVaultPalette(currentTheme, false);

  const fetchAuthStatus = useCallback(async () => {
    setBootLoading(true);
    setMainAuthError(null);
    try {
      const res = await vaultRequest('/api/vault/auth-status', { retry: true });
      if (res.ok && res.data) {
        setMainInitialized(Boolean(res.data.initialized));
        setSecretInitialized(Boolean(res.data.secretInitialized));
        setAdminResetAvailable(Boolean(res.data.adminResetAvailable));
        setOwnerGoogleResetAvailable(res.data.ownerGoogleResetAvailable !== false);
        if (['firebase_cloud', 'firebase_firestore', 'ephemeral_tmp', 'persistent_local'].includes(res.data.storageMode)) {
          setStorageMode(res.data.storageMode);
        }
        setMainAuthError(null);
        setMainNeedsReload(false);
      } else {
        setMainAuthError(res.errorMessage || 'Unable to reach the Vault server right now.');
        setMainNeedsReload(Boolean(res.needsPageReload));
      }
    } finally {
      setBootLoading(false);
    }
  }, []);

  const refreshAuthStatusSilent = useCallback(async () => {
    try {
      const res = await vaultRequest('/api/vault/auth-status', { retry: false });
      if (res.ok && res.data) {
        setMainInitialized(Boolean(res.data.initialized));
        setSecretInitialized(Boolean(res.data.secretInitialized));
        setAdminResetAvailable(Boolean(res.data.adminResetAvailable));
        setOwnerGoogleResetAvailable(res.data.ownerGoogleResetAvailable !== false);
        if (['firebase_cloud', 'firebase_firestore', 'ephemeral_tmp', 'persistent_local'].includes(res.data.storageMode)) {
          setStorageMode(res.data.storageMode);
        }
      }
    } catch {
      // non-fatal background refresh
    }
  }, []);

  useEffect(() => {
    if (!isOpen && !isEmbeddedTab && !isFullScreenPage) return;
    void fetchAuthStatus();
  }, [fetchAuthStatus, isEmbeddedTab, isFullScreenPage, isOpen]);

  const clearSecretSession = useCallback((reason?: string, notify = false) => {
    if (secretRevealTimerRef.current) {
      clearTimeout(secretRevealTimerRef.current);
      secretRevealTimerRef.current = null;
    }
    setPrivateToken(null);
    privateTokenRef.current = null;
    secretStreamTicketRef.current = null;
    setPrivateExpiresAt(null);
    privateExpiresAtRef.current = null;
    setSecretRemainingSec(0);
    setSecretItems([]);
    setSecretFolders([]);
    setSecretRevision(0);
    secretRevisionRef.current = 0;
    setSecretTrashMode(false);
    setActiveSecretFolder('ALL');
    setPreviewItem((prev) => (prev && prev.category === 'Secret Vault' ? null : prev));
    if (notify && reason) showToast('info', reason);
  }, [showToast]);

  const clearMainSession = useCallback((reason?: string, triggeredTimeout = false) => {
    if (mainRevealTimerRef.current) {
      clearTimeout(mainRevealTimerRef.current);
      mainRevealTimerRef.current = null;
    }
    clearSecretSession();
    setVaultToken(null);
    vaultTokenRef.current = null;
    mainStreamTicketRef.current = null;
    setUserRole('admin');
    setAllowDownload(true);
    setVaultExpiresAt(null);
    vaultExpiresAtRef.current = null;
    setVaultRemainingSec(0);
    setMainItems([]);
    setMainFolders([]);
    setMainRevision(0);
    mainRevisionRef.current = 0;
    setPreviewItem(null);
    setEditorItem(undefined);
    setUploadOpen(false);
    setRenameItem(null);
    setFolderModal({ open: false });
    setPasswordModalMode(null);
    setElevateModalOpen(false);
    setConfirmState(null);
    setActiveView('ALL');
    if (reason) setMainAuthError(reason);
    if (triggeredTimeout) onSessionTimeout?.(reason);
  }, [clearSecretSession, onSessionTimeout]);

  const handleDashboardSettingsUpdated = useCallback((s: Partial<VaultSettings>) => {
    setVaultSettings((prev) => ({ ...prev, ...s }));
  }, []);

  const handleDashboardSessionExpired = useCallback(() => {
    clearMainSession('Your Vault session expired. Please sign in again.', true);
  }, [clearMainSession]);

  const applyMainAuthSuccess = useCallback((data: any) => {
    setVaultToken(data.token);
    vaultTokenRef.current = data.token;
    const resolvedRole: VaultRole = data.role === 'viewer' ? 'viewer' : 'admin';
    setUserRole(resolvedRole);
    setAllowDownload(
      resolvedRole === 'admin'
        ? true
        : typeof data.permissions?.allowDownload === 'boolean'
          ? data.permissions.allowDownload
          : true
    );
    const now = Date.now();
    const configuredMainMs = Math.max(1, Number(data.settings?.mainTimeoutMinutes) || vaultSettings.mainTimeoutMinutes || 5) * 60 * 1000;
    const exp = computeLocalSessionDeadline(data, configuredMainMs, 'main', now);
    setVaultExpiresAt(exp);
    vaultExpiresAtRef.current = exp;
    setVaultRemainingSec(Math.max(0, Math.round((exp - now) / 1000)));
    lastUserActivityRef.current = now;
    publishVaultActivityTs('main', now);
    mainWarnedLowRef.current = false;
    setMainInitialized(true);
    setMainAuthError(null);
    setMainNeedsReload(false);
    if (Array.isArray(data.items)) setMainItems(data.items);
    if (Array.isArray(data.folders)) setMainFolders(data.folders);
    if (typeof data.revision === 'number') {
      mainRevisionRef.current = data.revision;
      setMainRevision(data.revision);
    }
    if (typeof data.streamTicket === 'string' && data.streamTicket) {
      mainStreamTicketRef.current = data.streamTicket;
    }
    if (data.settings) setVaultSettings((prev) => ({ ...prev, ...data.settings }));
    if (resolvedRole === 'viewer') setActiveView('ALL');
    setSyncStatus('live');
  }, []);

  const applySecretAuthSuccess = useCallback((data: any) => {
    const now = Date.now();
    secretUnlockedAtRef.current = now;
    lastUserActivityRef.current = now;
    publishVaultActivityTs('secret', now);
    secretWarnedLowRef.current = false;
    setPrivateToken(data.privateToken);
    privateTokenRef.current = data.privateToken;
    const configuredSecretMs = Math.max(1, vaultSettings.secretTimeoutMinutes || 5) * 60 * 1000;
    const exp = computeLocalSessionDeadline(data, configuredSecretMs, 'main', now);
    setPrivateExpiresAt(exp);
    privateExpiresAtRef.current = exp;
    setSecretRemainingSec(Math.max(0, Math.round((exp - now) / 1000)));
    setSecretInitialized(true);
    setSecretAuthError(null);
    setSecretNeedsReload(false);
    setActiveSecretFolder('ALL');
    setSecretTrashMode(false);
    if (Array.isArray(data.items)) setSecretItems(data.items);
    if (Array.isArray(data.folders)) setSecretFolders(data.folders);
    if (typeof data.revision === 'number') {
      secretRevisionRef.current = data.revision;
      setSecretRevision(data.revision);
    }
    if (typeof data.streamTicket === 'string' && data.streamTicket) {
      secretStreamTicketRef.current = data.streamTicket;
    }
  }, []);

  const syncMainVault = useCallback(async (forceFull = false, passive = false) => {
    const token = vaultTokenRef.current;
    if (!token) return;
    if (passive && mainSyncInFlightRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSyncStatus('offline');
      return;
    }
    mainSyncInFlightRef.current = true;
    if (!passive) {
      setIsSyncing(true);
      setSyncStatus('syncing');
    }
    try {
      const rev = mainRevisionRef.current;
      const url = !forceFull && rev > 0 ? `/api/vault/items?since=${rev}` : '/api/vault/items';
      const res = await vaultRequest(url, { token, retry: true, passive });
      if (res.status === 401) {
        if (passive) {
          const verifyRes = await vaultRequest('/api/vault/verify-token', {
            method: 'GET',
            token,
            retry: false,
            passive: true
          });
          if (verifyRes.ok && verifyRes.data?.valid) return;
        }
        clearMainSession('Your Vault session expired. Please sign in again.', true);
        return;
      }
      if (!res.ok || !res.data) {
        setSyncStatus(res.networkError ? 'offline' : 'live');
        return;
      }
      if (['firebase_cloud', 'firebase_firestore', 'ephemeral_tmp', 'persistent_local'].includes(res.data.storageMode)) {
        setStorageMode(res.data.storageMode);
      }
      const incomingRev = typeof res.data.revision === 'number' ? res.data.revision : 0;
      const isFreshRevision = incomingRev === 0 || incomingRev >= mainRevisionRef.current;
      if (!res.data.unchanged && isFreshRevision) {
        if (Array.isArray(res.data.items)) setMainItems(res.data.items);
        if (Array.isArray(res.data.folders)) setMainFolders(res.data.folders);
      }
      if (incomingRev > mainRevisionRef.current) {
        mainRevisionRef.current = incomingRev;
        setMainRevision(incomingRev);
      }
      if (!passive && typeof res.data.expiresAt === 'number') {
        const serverNow = typeof res.data.serverTime === 'number' ? res.data.serverTime : Date.now();
        const offset = serverNow - Date.now();
        const localExp = res.data.expiresAt - offset;
        vaultExpiresAtRef.current = localExp;
        setVaultExpiresAt(localExp);
        setVaultRemainingSec(Math.max(0, Math.round((localExp - Date.now()) / 1000)));
      }
      setSyncStatus('live');
    } finally {
      mainSyncInFlightRef.current = false;
      if (!passive) setIsSyncing(false);
    }
  }, [clearMainSession]);

  const syncSecretVault = useCallback(async (forceFull = false, passive = false) => {
    const token = vaultTokenRef.current;
    const sToken = privateTokenRef.current;
    if (!token || !sToken) return;
    if (passive && secretSyncInFlightRef.current) return;
    secretSyncInFlightRef.current = true;
    try {
      const rev = secretRevisionRef.current;
      const url = !forceFull && rev > 0
        ? `/api/vault/private-folder/items?since=${rev}`
        : '/api/vault/private-folder/items';
      const res = await vaultRequest(url, { token, privateToken: sToken, retry: true, passive });
      if (res.status === 401) {
        if (res.code === 'VAULT_AUTH_REQUIRED') {
          clearMainSession('Your Vault session expired. Please sign in again.', true);
        } else {
          clearSecretSession('Secret Vault session expired. Enter password to unlock.', true);
        }
        return;
      }
      if (res.status === 403) {
        clearSecretSession('Administrator access is required for Secret Vault.', true);
        return;
      }
      if (res.ok && res.data) {
        const incomingRev = typeof res.data.revision === 'number' ? res.data.revision : 0;
        const isFreshRevision = incomingRev === 0 || incomingRev >= secretRevisionRef.current;
        if (!res.data.unchanged && isFreshRevision) {
          if (Array.isArray(res.data.items)) setSecretItems(res.data.items);
          if (Array.isArray(res.data.folders)) setSecretFolders(res.data.folders);
        }
        if (incomingRev > secretRevisionRef.current) {
          secretRevisionRef.current = incomingRev;
          setSecretRevision(incomingRev);
        }
        if (!passive && typeof res.data.expiresAt === 'number') {
          const serverNow = typeof res.data.serverTime === 'number' ? res.data.serverTime : Date.now();
          const localExp = res.data.expiresAt - (serverNow - Date.now());
          privateExpiresAtRef.current = localExp;
          setPrivateExpiresAt(localExp);
          setSecretRemainingSec(Math.max(0, Math.round((localExp - Date.now()) / 1000)));
        }
      }
    } finally {
      secretSyncInFlightRef.current = false;
    }
  }, [clearMainSession, clearSecretSession]);

  const flushOfflineQueue = useCallback(async () => {
    const pending = offlineQueueRef.current;
    if (pending.length === 0 || !vaultTokenRef.current) return;
    const remaining: QueuedOfflineOp[] = [];
    let syncedCount = 0;

    for (const op of pending) {
      if (op.scope === 'secret' && !privateTokenRef.current) {
        remaining.push(op);
        continue;
      }
      const res = await vaultRequest(op.url, {
        method: op.method,
        token: vaultTokenRef.current,
        privateToken: op.scope === 'secret' ? privateTokenRef.current : undefined,
        body: op.body,
        retry: false
      });
      if (res.ok) syncedCount += 1;
      else if (res.networkError) remaining.push(op);
      else showToast('error', `Queued action failed (${op.label}): ${res.errorMessage}`);
    }
    setOfflineQueue(remaining);
    if (syncedCount > 0) {
      showToast('success', `Synced ${syncedCount} offline change${syncedCount === 1 ? '' : 's'}.`);
      void syncMainVault(true);
      if (privateTokenRef.current) void syncSecretVault(true);
    }
  }, [showToast, syncMainVault, syncSecretVault]);

  useEffect(() => {
    const handleOnline = () => {
      setSyncStatus('syncing');
      setSseReconnectNonce((n) => n + 1);
      void flushOfflineQueue().then(() => {
        void syncMainVault(true);
        if (privateTokenRef.current) void syncSecretVault(true);
      });
    };
    const handleOffline = () => setSyncStatus('offline');
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [flushOfflineQueue, syncMainVault, syncSecretVault]);

  // Single stable 1Hz timestamp-based inactivity countdown for BOTH Main Vault and Secret Vault.
  // Never depends on changing expiresAt state, so the interval is never destroyed/recreated on pings.
  useEffect(() => {
    if (!isMainUnlocked) return;
    const tick = () => {
      const now = Date.now();
      const vExp = vaultExpiresAtRef.current;
      if (vExp) {
        const vLeft = Math.max(0, Math.round((vExp - now) / 1000));
        setVaultRemainingSec(vLeft);
        if (vLeft > 60) {
          mainWarnedLowRef.current = false;
        } else if (vLeft > 0 && !mainWarnedLowRef.current) {
          mainWarnedLowRef.current = true;
          showToast('info', 'Vault will auto-lock in under 1 minute of inactivity.');
        }
        if (vLeft <= 0) {
          clearMainSession('Vault locked automatically after 5 minutes of inactivity.', true);
          return;
        }
      }
      const sExp = privateExpiresAtRef.current;
      if (privateTokenRef.current && sExp) {
        const sLeft = Math.max(0, Math.round((sExp - now) / 1000));
        setSecretRemainingSec(sLeft);
        if (sLeft > 60) {
          secretWarnedLowRef.current = false;
        } else if (sLeft > 0 && !secretWarnedLowRef.current) {
          secretWarnedLowRef.current = true;
          showToast('info', 'Secret Vault will auto-lock in under 1 minute of inactivity.');
        }
        if (sLeft <= 0) {
          clearSecretSession('Secret Vault locked automatically after 5 minutes of inactivity.', true);
        }
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    const onResume = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    window.addEventListener('pageshow', onResume);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('pageshow', onResume);
    };
  }, [isMainUnlocked, clearMainSession, clearSecretSession, showToast]);

  // Activity-gated keepalive: ONLY extends expiry on genuine user interaction.
  // Bypasses the normal 15s throttle when <75s remain so an active user is NEVER prematurely logged out.
  // Syncs local clock-skew-safe expiry timestamps across browser tabs.
  const lastPingRef = useRef<number>(0);
  const lastMouseSampleRef = useRef<number>(0);
  const sendActivityPingRef = useRef<(force?: boolean) => Promise<void>>(async () => {});

  const recordUserActivity = useCallback((force = false) => {
    const now = Date.now();
    lastUserActivityRef.current = now;
    publishVaultActivityTs('main', now);
    if (privateTokenRef.current) publishVaultActivityTs('secret', now);
    // Immediately reset local countdown deadline so active users always see a fresh 5:00
    const nextMainExp = now + mainTimeoutMsRef.current;
    if (vaultExpiresAtRef.current !== null && nextMainExp > vaultExpiresAtRef.current) {
      vaultExpiresAtRef.current = nextMainExp;
      mainWarnedLowRef.current = false;
      setVaultRemainingSec(Math.round(mainTimeoutMsRef.current / 1000));
    }
    if (privateTokenRef.current && privateExpiresAtRef.current !== null) {
      const nextSecretExp = now + secretTimeoutMsRef.current;
      if (nextSecretExp > privateExpiresAtRef.current) {
        privateExpiresAtRef.current = nextSecretExp;
        secretWarnedLowRef.current = false;
        setSecretRemainingSec(Math.round(secretTimeoutMsRef.current / 1000));
      }
    }
    void sendActivityPingRef.current(force);
  }, []);

  // Synchronize activity timestamps across browser tabs (stores clamped timestamp only, never tokens)
  useEffect(() => {
    if (!isMainUnlocked) return;
    const syncFromRemoteTs = (rawRemoteTs: number) => {
      const remoteTs = clampRemoteActivityTs(rawRemoteTs);
      if (remoteTs <= lastUserActivityRef.current) return;
      lastUserActivityRef.current = remoteTs;
      const nextMainExp = remoteTs + mainTimeoutMsRef.current;
      if (vaultExpiresAtRef.current === null || nextMainExp > vaultExpiresAtRef.current) {
        vaultExpiresAtRef.current = nextMainExp;
        const left = Math.max(0, Math.round((nextMainExp - Date.now()) / 1000));
        if (left > 60) mainWarnedLowRef.current = false;
        setVaultRemainingSec(left);
      }
      if (privateTokenRef.current && privateExpiresAtRef.current !== null) {
        const nextSecretExp = remoteTs + secretTimeoutMsRef.current;
        if (nextSecretExp > privateExpiresAtRef.current) {
          privateExpiresAtRef.current = nextSecretExp;
          const sLeft = Math.max(0, Math.round((nextSecretExp - Date.now()) / 1000));
          if (sLeft > 60) secretWarnedLowRef.current = false;
          setSecretRemainingSec(sLeft);
        }
      }
    };
    const existingTs = readVaultActivityTs('main');
    if (existingTs > lastUserActivityRef.current) syncFromRemoteTs(existingTs);
    return subscribeVaultActivityTs('main', syncFromRemoteTs);
  }, [isMainUnlocked]);

  useEffect(() => {
    if (!isMainUnlocked) return;
    lastUserActivityRef.current = Date.now();
    lastPingRef.current = Date.now();

    const sendActivityPing = async (force = false) => {
      const now = Date.now();
      if (keepaliveInFlightRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      const vLeftMs = (vaultExpiresAtRef.current ?? Infinity) - now;
      const sLeftMs = privateTokenRef.current && privateExpiresAtRef.current
        ? privateExpiresAtRef.current - now
        : Infinity;
      const nearExpiry = vLeftMs < 75_000 || sLeftMs < 75_000;
      const minGapMs = force || nearExpiry ? 2_000 : 15_000;

      if (now - lastPingRef.current < minGapMs) return;
      if (!force && lastUserActivityRef.current <= lastPingRef.current) return;

      keepaliveInFlightRef.current = true;
      lastPingRef.current = now;
      try {
        const res = await vaultRequest('/api/vault/session/ping', {
          method: 'POST',
          token: vaultTokenRef.current,
          privateToken: privateTokenRef.current,
          retry: false
        });
        if (res.status === 401) {
          // Confirm server really invalidated this token before locking out
          const verifyRes = await vaultRequest('/api/vault/verify-token', {
            method: 'GET',
            token: vaultTokenRef.current,
            retry: false,
            passive: true
          });
          if (verifyRes.ok && verifyRes.data?.valid) return;
          const inactive = (vaultExpiresAtRef.current ?? Infinity) <= Date.now();
          clearMainSession(
            inactive
              ? 'Vault locked automatically after 5 minutes of inactivity.'
              : 'Your Vault session was invalidated on the server. Please sign in again.',
            true
          );
          return;
        }
        if (res.ok && res.data) {
          const ts = Date.now();
          if (res.data.token) {
            setVaultToken(res.data.token);
            vaultTokenRef.current = res.data.token;
          }
          if (res.data.role === 'admin' || res.data.role === 'viewer') {
            setUserRole(res.data.role);
            if (typeof res.data.allowDownload === 'boolean') {
              setAllowDownload(res.data.role === 'admin' ? true : res.data.allowDownload);
            }
          }
          const localVExp = computeLocalSessionDeadline(res.data, mainTimeoutMsRef.current, 'main', ts);
          setVaultExpiresAt(localVExp);
          vaultExpiresAtRef.current = localVExp;
          setVaultRemainingSec(Math.max(0, Math.round((localVExp - ts) / 1000)));
          if ((localVExp - ts) > 60_000) mainWarnedLowRef.current = false;

          let localSExp: number | undefined;
          if (res.data.privateActive && res.data.privateToken) {
            setPrivateToken(res.data.privateToken);
            privateTokenRef.current = res.data.privateToken;
            localSExp = computeLocalSessionDeadline(res.data, secretTimeoutMsRef.current, 'secret', ts);
            setPrivateExpiresAt(localSExp);
            privateExpiresAtRef.current = localSExp;
            setSecretRemainingSec(Math.max(0, Math.round((localSExp - ts) / 1000)));
            if ((localSExp - ts) > 60_000) secretWarnedLowRef.current = false;
          } else if (
            privateTokenRef.current &&
            res.data.privateActive === false &&
            ts - secretUnlockedAtRef.current > 5000
          ) {
            clearSecretSession('Secret Vault locked after inactivity.', true);
          }
          publishVaultBroadcast({
            sourceId: sourceIdRef.current,
            scope: 'vault',
            action: 'activity',
            expiresAt: localVExp,
            privateExpiresAt: localSExp,
            timestamp: ts
          });
        }
      } finally {
        keepaliveInFlightRef.current = false;
      }
    };

    sendActivityPingRef.current = sendActivityPing;

    const handleDiscreteActivity = () => {
      recordUserActivity(false);
    };
    const handlePointerMove = () => {
      const now = Date.now();
      if (now - lastMouseSampleRef.current < 1_000) return;
      lastMouseSampleRef.current = now;
      recordUserActivity(false);
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'click', 'keydown', 'input', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, handleDiscreteActivity, { passive: true, capture: true }));
    window.addEventListener('mousemove', handlePointerMove, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, handleDiscreteActivity, true));
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('pointermove', handlePointerMove);
    };
  }, [isMainUnlocked, clearMainSession, clearSecretSession, recordUserActivity]);

  // Real-time Main Vault SSE with instant ticket reuse, delta catch-up, focus sync & adaptive polling
  useEffect(() => {
    if (!isMainUnlocked) return;
    let closed = false;
    let es: EventSource | null = null;
    let sseLive = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let backoffMs = 1000;

    const restartPoll = (intervalMs: number) => {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        if (!closed && document.visibilityState === 'visible') {
          void syncMainVault(false, true);
        }
      }, intervalMs);
    };

    const scheduleReconnect = () => {
      if (closed || reconnectTimer) return;
      const delay = backoffMs;
      backoffMs = Math.min(10000, Math.round(backoffMs * 1.6));
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!closed && typeof navigator !== 'undefined' && navigator.onLine !== false) {
          void connectSse();
        } else if (!closed) {
          scheduleReconnect();
        }
      }, delay);
    };

    const connectSse = async () => {
      if (closed) return;
      es?.close();
      es = null;
      let ticket = mainStreamTicketRef.current;
      mainStreamTicketRef.current = null;

      if (!ticket) {
        const ticketRes = await vaultRequest('/api/vault/stream-ticket', {
          method: 'POST',
          token: vaultTokenRef.current,
          retry: false,
          passive: true
        });
        if (closed) return;
        if (ticketRes.status === 401) {
          const verifyRes = await vaultRequest('/api/vault/verify-token', {
            method: 'GET',
            token: vaultTokenRef.current,
            retry: false,
            passive: true
          });
          if (verifyRes.ok && verifyRes.data?.valid) {
            sseLive = false;
            restartPoll(4000);
            scheduleReconnect();
            return;
          }
          clearMainSession('Your Vault session was invalidated on the server. Please sign in again.', true);
          return;
        }
        if (!ticketRes.ok || !ticketRes.data?.ticket) {
          sseLive = false;
          setSyncStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'syncing');
          restartPoll(4000);
          scheduleReconnect();
          return;
        }
        ticket = ticketRes.data.ticket;
      }

      const lastMainId = mainRevisionRef.current > 0 ? `&lastEventId=${encodeURIComponent(String(mainRevisionRef.current))}` : '';
      es = new EventSource(`/api/vault/events?ticket=${encodeURIComponent(ticket)}${lastMainId}`, {
        withCredentials: true
      });
      es.addEventListener('connected', (ev: MessageEvent) => {
        backoffMs = 1000;
        sseLive = true;
        setSyncStatus('live');
        restartPoll(10000);
        try {
          const payload = JSON.parse(ev.data);
          if (payload.needsFullSync || (typeof payload.revision === 'number' && payload.revision !== mainRevisionRef.current)) {
            void syncMainVault(Boolean(payload.needsFullSync), true);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:item_upsert', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < mainRevisionRef.current) return;
          if (payload.item) setMainItems((prev) => upsertItemList(prev, payload.item));
          if (typeof payload.revision === 'number' && payload.revision > mainRevisionRef.current) {
            mainRevisionRef.current = payload.revision;
            setMainRevision(payload.revision);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:item_delete', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < mainRevisionRef.current) return;
          if (payload.id) setMainItems((prev) => prev.filter((it) => it.id !== payload.id));
          if (typeof payload.revision === 'number' && payload.revision > mainRevisionRef.current) {
            mainRevisionRef.current = payload.revision;
            setMainRevision(payload.revision);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:items_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < mainRevisionRef.current) return;
          if (Array.isArray(payload.items)) setMainItems(payload.items);
          if (typeof payload.revision === 'number' && payload.revision > mainRevisionRef.current) {
            mainRevisionRef.current = payload.revision;
            setMainRevision(payload.revision);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('vault:folders_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < mainRevisionRef.current) return;
          if (Array.isArray(payload.folders)) setMainFolders(payload.folders);
          if (typeof payload.revision === 'number' && payload.revision > mainRevisionRef.current) {
            mainRevisionRef.current = payload.revision;
            setMainRevision(payload.revision);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('session_locked', () => {
        clearMainSession('Your Vault session was locked or revoked. Please sign in again.', true);
      });
      es.onerror = () => {
        es?.close();
        es = null;
        sseLive = false;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setSyncStatus('offline');
        }
        restartPoll(4000);
        scheduleReconnect();
      };
    };

    const handleFocusSync = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 2000) return;
      lastFocusSyncRef.current = now;
      void syncMainVault(false, true);
      if (privateTokenRef.current) void syncSecretVault(false, true);
      if (!sseLive && !reconnectTimer) void connectSse();
    };

    void connectSse();
    restartPoll(6000);
    window.addEventListener('focus', handleFocusSync);
    document.addEventListener('visibilitychange', handleFocusSync);

    return () => {
      closed = true;
      es?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
      window.removeEventListener('focus', handleFocusSync);
      document.removeEventListener('visibilitychange', handleFocusSync);
    };
  }, [isMainUnlocked, sseReconnectNonce, clearMainSession, syncMainVault, syncSecretVault]);

  // Real-time Secret Vault SSE with instant ticket reuse, delta catch-up & adaptive fallback polling
  useEffect(() => {
    if (!isMainUnlocked || !isSecretUnlocked || userRole !== 'admin') return;
    let closed = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let backoffMs = 1000;

    const restartPoll = (intervalMs: number) => {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        if (!closed && document.visibilityState === 'visible') {
          void syncSecretVault(false, true);
        }
      }, intervalMs);
    };

    const scheduleReconnect = () => {
      if (closed || reconnectTimer) return;
      const delay = backoffMs;
      backoffMs = Math.min(10000, Math.round(backoffMs * 1.6));
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!closed && typeof navigator !== 'undefined' && navigator.onLine !== false) {
          void connectSecretSse();
        } else if (!closed) {
          scheduleReconnect();
        }
      }, delay);
    };

    const connectSecretSse = async () => {
      if (closed) return;
      es?.close();
      es = null;
      let ticket = secretStreamTicketRef.current;
      secretStreamTicketRef.current = null;

      if (!ticket) {
        const ticketRes = await vaultRequest('/api/vault/private-folder/stream-ticket', {
          method: 'POST',
          token: vaultTokenRef.current,
          privateToken: privateTokenRef.current,
          retry: false,
          passive: true
        });
        if (closed) return;
        if (ticketRes.status === 401 || ticketRes.status === 403) {
          clearSecretSession('Secret Vault locked.', true);
          return;
        }
        if (!ticketRes.ok || !ticketRes.data?.ticket) {
          restartPoll(4000);
          scheduleReconnect();
          return;
        }
        ticket = ticketRes.data.ticket;
      }

      const lastSecretId = secretRevisionRef.current > 0 ? `&lastEventId=${encodeURIComponent(String(secretRevisionRef.current))}` : '';
      es = new EventSource(`/api/vault/private-folder/events?ticket=${encodeURIComponent(ticket)}${lastSecretId}`, {
        withCredentials: true
      });
      es.addEventListener('connected', (ev: MessageEvent) => {
        backoffMs = 1000;
        restartPoll(10000);
        try {
          const payload = JSON.parse(ev.data);
          if (payload.needsFullSync || (typeof payload.revision === 'number' && payload.revision !== secretRevisionRef.current)) {
            void syncSecretVault(Boolean(payload.needsFullSync), true);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('private:item_upsert', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < secretRevisionRef.current) return;
          if (payload.item) setSecretItems((prev) => upsertItemList(prev, payload.item));
          if (typeof payload.revision === 'number' && payload.revision > secretRevisionRef.current) {
            secretRevisionRef.current = payload.revision;
            setSecretRevision(payload.revision);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('private:item_delete', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < secretRevisionRef.current) return;
          if (payload.id) setSecretItems((prev) => prev.filter((it) => it.id !== payload.id));
          if (typeof payload.revision === 'number' && payload.revision > secretRevisionRef.current) {
            secretRevisionRef.current = payload.revision;
            setSecretRevision(payload.revision);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('private:items_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < secretRevisionRef.current) return;
          if (Array.isArray(payload.items)) setSecretItems(payload.items);
          if (typeof payload.revision === 'number' && payload.revision > secretRevisionRef.current) {
            secretRevisionRef.current = payload.revision;
            setSecretRevision(payload.revision);
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('private:folders_sync', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          if (typeof payload.revision === 'number' && payload.revision < secretRevisionRef.current) return;
          if (Array.isArray(payload.folders)) setSecretFolders(payload.folders);
          if (typeof payload.revision === 'number' && payload.revision > secretRevisionRef.current) {
            secretRevisionRef.current = payload.revision;
            setSecretRevision(payload.revision);
          }
        } catch { /* ignore */ }
      });
      const onLocked = () => clearSecretSession('Secret Vault locked.', true);
      es.addEventListener('private_locked', onLocked);
      es.addEventListener('session_locked', onLocked);
      es.onerror = () => {
        es?.close();
        es = null;
        restartPoll(4000);
        scheduleReconnect();
      };
    };

    void connectSecretSse();
    restartPoll(6000);
    return () => {
      closed = true;
      es?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [isMainUnlocked, isSecretUnlocked, userRole, clearSecretSession, syncSecretVault]);

  useEffect(() => {
    const unsub = subscribeVaultBroadcast(sourceIdRef.current, (msg) => {
      if (msg.scope === 'vault') {
        if (msg.action === 'locked') clearMainSession('Vault locked from another tab.', false);
        else if (msg.action === 'activity') {
          const ts = Date.now();
          if (typeof msg.expiresAt === 'number' && msg.expiresAt > (vaultExpiresAtRef.current ?? 0)) {
            vaultExpiresAtRef.current = msg.expiresAt;
            setVaultExpiresAt(msg.expiresAt);
            setVaultRemainingSec(Math.max(0, Math.round((msg.expiresAt - ts) / 1000)));
          }
          if (privateTokenRef.current && typeof msg.privateExpiresAt === 'number' && msg.privateExpiresAt > (privateExpiresAtRef.current ?? 0)) {
            privateExpiresAtRef.current = msg.privateExpiresAt;
            setPrivateExpiresAt(msg.privateExpiresAt);
            setSecretRemainingSec(Math.max(0, Math.round((msg.privateExpiresAt - ts) / 1000)));
          }
        }
        else if (msg.action === 'upsert' && msg.item) setMainItems((prev) => upsertItemList(prev, msg.item!));
        else if (msg.action === 'delete' && msg.id) setMainItems((prev) => prev.filter((i) => i.id !== msg.id));
        else if (msg.action === 'folders' && msg.folders) setMainFolders(msg.folders);
        else if (msg.action === 'sync') void syncMainVault(true);
      } else if (msg.scope === 'private') {
        if (msg.action === 'locked') clearSecretSession('Secret Vault locked from another tab.', true);
        else if (privateTokenRef.current) {
          if (msg.action === 'upsert' && msg.item) setSecretItems((prev) => upsertItemList(prev, msg.item!));
          else if (msg.action === 'delete' && msg.id) setSecretItems((prev) => prev.filter((i) => i.id !== msg.id));
          else if (msg.action === 'folders' && msg.folders) setSecretFolders(msg.folders);
          else if (msg.action === 'sync') void syncSecretVault(true);
        }
      }
    });
    return unsub;
  }, [clearMainSession, clearSecretSession, syncMainVault, syncSecretVault]);

  // ---------------------------------------------------------------------------
  // AUTH HANDLERS
  // ---------------------------------------------------------------------------

  const handleMainUnlock = async (password: string) => {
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
    const authPayload = res.data;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (mainRevealTimerRef.current) {
      clearTimeout(mainRevealTimerRef.current);
      mainRevealTimerRef.current = null;
    }

    if (prefersReducedMotion) {
      applyMainAuthSuccess(authPayload);
      showToast('success', authPayload.role === 'viewer' ? 'Signed in with read-only access.' : 'Main Vault unlocked.');
    } else {
      mainRevealTimerRef.current = setTimeout(() => {
        mainRevealTimerRef.current = null;
        applyMainAuthSuccess(authPayload);
        showToast('success', authPayload.role === 'viewer' ? 'Signed in with read-only access.' : 'Main Vault unlocked.');
      }, 640);
    }
    return { ok: true };
  };

  const handleMainSetup = async (password: string) => {
    const res = await vaultRequest('/api/vault/setup-password', { method: 'POST', body: { password }, retry: false });
    if (!res.ok || !res.data?.success || !res.data?.token) {
      return { ok: false, error: res.errorMessage, needsPageReload: res.needsPageReload };
    }
    const authPayload = res.data;
    applyMainAuthSuccess(authPayload);
    showToast('success', 'Vault password configured and unlocked.');
    return { ok: true };
  };

  const handleElevateToAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultTokenRef.current || !elevatePw.trim()) return;
    setElevating(true);
    setElevateError(null);
    const res = await vaultRequest('/api/vault/admin/elevate', {
      method: 'POST',
      token: vaultTokenRef.current,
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
    setElevateModalOpen(false);
    applyMainAuthSuccess(res.data);
    showToast('success', 'Administrator access enabled.');
  };

  const ensureActiveMainToken = async (): Promise<string | null> => {
    return vaultTokenRef.current;
  };

  const handleSecretUnlock = async (password: string) => {
    const token = await ensureActiveMainToken();
    if (!token) {
      return { ok: false, error: 'Main Vault session expired. Please sign in again.', needsPageReload: false };
    }
    const res = await vaultRequest('/api/vault/private-folder/auth', {
      method: 'POST',
      token,
      body: { password },
      retry: true
    });
    if (res.status === 401 && res.code === 'VAULT_AUTH_REQUIRED') {
      clearMainSession('Your Vault session expired. Please sign in again.', true);
      return { ok: false, error: 'Session expired. Please sign in again.' };
    }
    if (res.status === 403) {
      return { ok: false, error: res.errorMessage || 'Administrator access is required for Secret Vault.' };
    }
    if (!res.ok || !res.data?.success || !res.data?.privateToken) {
      const fallback = res.code === 'INVALID_PRIVATE_PASSWORD'
        ? INVALID_PASSWORD_TEXT
        : 'Unable to unlock Secret Vault right now. Please try again.';
      return {
        ok: false,
        error: extractVaultErrorMessage(res.errorMessage, fallback),
        needsPageReload: res.needsPageReload,
        retryAfterSec: res.retryAfterSec
      };
    }
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (secretRevealTimerRef.current) {
      clearTimeout(secretRevealTimerRef.current);
      secretRevealTimerRef.current = null;
    }

    secretUnlockedAtRef.current = Date.now();
    if (prefersReducedMotion) {
      applySecretAuthSuccess(res.data);
      showToast('success', 'Secret Vault unlocked.');
    } else {
      const authPayload = res.data;
      secretRevealTimerRef.current = setTimeout(() => {
        secretRevealTimerRef.current = null;
        applySecretAuthSuccess(authPayload);
        showToast('success', 'Secret Vault unlocked.');
      }, 420);
    }
    return { ok: true };
  };

  const handleSecretSetup = async (password: string) => {
    const token = await ensureActiveMainToken();
    if (!token) {
      return { ok: false, error: 'Main Vault session expired. Please sign in again.' };
    }
    const res = await vaultRequest('/api/vault/private-folder/setup-password', {
      method: 'POST',
      token,
      body: { password },
      retry: false
    });
    if (res.status === 401 && res.code === 'VAULT_AUTH_REQUIRED') {
      clearMainSession('Your Vault session expired. Please sign in again.', true);
      return { ok: false, error: 'Session expired. Please sign in again.' };
    }
    if (!res.ok || !res.data?.success || !res.data?.privateToken) {
      return { ok: false, error: res.errorMessage, needsPageReload: res.needsPageReload };
    }
    applySecretAuthSuccess(res.data);
    showToast('success', 'Secret Vault initialized and unlocked.');
    return { ok: true };
  };

  const handleAdminReset = async (target: 'vault' | 'private', adminKey: string, newPassword: string) => {
    const token = target === 'private' ? await ensureActiveMainToken() : undefined;
    const res = await vaultRequest('/api/vault/admin-reset-password', {
      method: 'POST',
      token: token || undefined,
      body: { adminKey, target, newPassword },
      retry: false
    });
    if (!res.ok || !res.data?.success) {
      return { ok: false, error: res.errorMessage, needsPageReload: res.needsPageReload };
    }
    if (target === 'vault' && res.data.token) {
      applyMainAuthSuccess(res.data);
      showToast('success', 'Main Vault password reset and unlocked.');
    } else if (target === 'private') {
      if (res.data.privateToken) applySecretAuthSuccess(res.data);
      showToast('success', 'Secret Vault password reset.');
    }
    return { ok: true };
  };

  const handleOwnerGoogleReset = async (target: 'vault' | 'private', newPassword: string) => {
    try {
      const [{ auth }, { GoogleAuthProvider, signInWithPopup }] = await Promise.all([
        import('../firebase'),
        import('firebase/auth')
      ]);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const credential = await signInWithPopup(auth, provider);
      const idToken = await credential.user.getIdToken(true);
      const token = target === 'private' ? await ensureActiveMainToken() : undefined;
      const res = await vaultRequest('/api/vault/owner-reset-password', {
        method: 'POST',
        token: token || undefined,
        body: { idToken, target, newPassword },
        retry: true
      });
      if (!res.ok || !res.data?.success) {
        return { ok: false, error: res.errorMessage, needsPageReload: res.needsPageReload };
      }
      if (target === 'vault' && res.data.token) {
        applyMainAuthSuccess(res.data);
        showToast('success', 'Main Vault password reset via owner verification.');
      } else if (target === 'private') {
        if (res.data.privateToken) applySecretAuthSuccess(res.data);
        showToast('success', 'Secret Vault password reset securely.');
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Google sign-in was cancelled or failed. Try again or use Admin Key.' };
    }
  };

  const handleLockMain = async () => {
    const token = vaultTokenRef.current;
    if (token) await vaultRequest('/api/vault/lock', { method: 'POST', token, retry: false }).catch(() => {});
    publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'locked', timestamp: Date.now() });
    clearMainSession();
    showToast('info', 'Vault locked.');
  };

  const handleLockSecret = async () => {
    const token = vaultTokenRef.current;
    const sToken = privateTokenRef.current;
    if (token && sToken) {
      await vaultRequest('/api/vault/private-folder/lock', {
        method: 'POST',
        token,
        privateToken: sToken,
        retry: false
      }).catch(() => {});
    }
    publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'locked', timestamp: Date.now() });
    clearSecretSession('Secret Vault locked.', true);
  };

  const handleChangePassword = async (mode: 'vault' | 'private', currentPassword: string, newPassword: string) => {
    const url = mode === 'private' ? '/api/vault/private-folder/change-password' : '/api/vault/change-password';
    const res = await vaultRequest(url, {
      method: 'POST',
      token: vaultTokenRef.current,
      privateToken: mode === 'private' ? privateTokenRef.current : undefined,
      body: { currentPassword, newPassword },
      retry: false
    });
    if (!res.ok || !res.data?.success) return { ok: false, error: res.errorMessage };
    if (mode === 'private') clearSecretSession('Secret Vault password updated. Unlock with your new password.', true);
    else clearMainSession('Main Vault password updated. Sign in with your new password.');
    return { ok: true };
  };

  // ---------------------------------------------------------------------------
  // CRUD ACTIONS
  // ---------------------------------------------------------------------------

  const queueOfflineOp = (op: Omit<QueuedOfflineOp, 'id' | 'queuedAt'>) => {
    const entry: QueuedOfflineOp = { ...op, id: createClientRequestId('op'), queuedAt: Date.now() };
    setOfflineQueue((prev) => [...prev, entry]);
    showToast('info', `Saved offline (${op.label}). Will sync automatically.`);
  };

  const handleSaveDocument = async (payload: {
    id?: string;
    name: string;
    description: string;
    folder: string;
    content: string;
    links: VaultLink[];
    expectedUpdatedAt?: string;
    forceOverwrite?: boolean;
  }): Promise<{ ok: boolean; error?: string; conflictItem?: VaultItem }> => {
    const scope = isSecretScopeActive ? 'secret' : 'main';
    const url = `${currentApiBase}/document`;

    const requestBody = {
      ...payload,
      clientRequestId: payload.id ? undefined : createClientRequestId('doc')
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      queueOfflineOp({ scope, method: 'POST', url, body: requestBody, label: payload.name });
      return { ok: false, error: 'Offline: change queued locally and NOT saved to the server yet. Reconnect to sync.' };
    }

    const res = await vaultRequest(url, {
      method: 'POST',
      token: vaultTokenRef.current,
      privateToken: isSecretScopeActive ? privateTokenRef.current : undefined,
      body: requestBody,
      retry: false
    });
    if (res.status === 409 && res.data?.serverItem) return { ok: false, error: res.errorMessage, conflictItem: res.data.serverItem };
    if (res.status === 403) return { ok: false, error: res.errorMessage || 'Administrator access required.' };
    if (res.networkError) {
      queueOfflineOp({ scope, method: 'POST', url, body: requestBody, label: payload.name });
      return { ok: false, error: 'Network error: queued for automatic retry. Reconnect before closing this tab.' };
    }
    if (!res.ok || !res.data?.item) {
      return { ok: false, error: res.errorMessage || 'Backend did not confirm save. Please retry.' };
    }
    const isEphemeral = res.data?.storageMode === 'ephemeral_tmp' || res.data?.durable === false;
    if (['firebase_cloud', 'firebase_firestore', 'ephemeral_tmp', 'persistent_local'].includes(res.data?.storageMode)) {
      setStorageMode(res.data.storageMode);
    }
    recordUserActivity(true);
    const saved: VaultItem = res.data.item;
    if (isSecretScopeActive) {
      setSecretItems((prev) => upsertItemList(prev, saved));
      if (typeof res.data.revision === 'number' && res.data.revision > secretRevisionRef.current) {
        secretRevisionRef.current = res.data.revision;
        setSecretRevision(res.data.revision);
      }
      publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'upsert', item: saved, timestamp: Date.now() });
    } else {
      setMainItems((prev) => upsertItemList(prev, saved));
      if (typeof res.data.revision === 'number' && res.data.revision > mainRevisionRef.current) {
        mainRevisionRef.current = res.data.revision;
        setMainRevision(res.data.revision);
      }
      publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'upsert', item: saved, timestamp: Date.now() });
    }
    if (isEphemeral) {
      showToast('error', 'Saved temporarily to /tmp only — NOT durable across restarts or redeploys until cloud storage is connected.');
    } else {
      showToast('success', payload.id ? 'Note saved to server.' : 'Encrypted note saved to server.');
    }
    return { ok: true };
  };

  const handleRenameMoveSave = async (payload: { id: string; name: string; folder: string; description: string }) => {
    const scope = isSecretScopeActive ? 'secret' : 'main';
    const url = `${currentApiBase}/items/${encodeURIComponent(payload.id)}`;
    const sourceList = isSecretScopeActive ? secretItems : mainItems;
    const currentItem = sourceList.find((it) => it.id === payload.id);

    const requestBody = {
      name: payload.name,
      folder: payload.folder,
      description: payload.description,
      ...(currentItem?.updatedAt ? { expectedUpdatedAt: currentItem.updatedAt } : {}),
      clientRequestId: createClientRequestId('ren')
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      queueOfflineOp({ scope, method: 'PATCH', url, body: requestBody, label: `Update ${payload.name}` });
      return { ok: false, error: 'Offline: change queued locally and NOT saved to the server yet. Reconnect to sync.' };
    }

    const res = await vaultRequest(url, {
      method: 'PATCH',
      token: vaultTokenRef.current,
      privateToken: isSecretScopeActive ? privateTokenRef.current : undefined,
      body: requestBody,
      retry: false
    });
    if (res.status === 409 && res.data?.serverItem) {
      const latest: VaultItem = res.data.serverItem;
      if (isSecretScopeActive) {
        setSecretItems((prev) => upsertItemList(prev, latest));
      } else {
        setMainItems((prev) => upsertItemList(prev, latest));
      }
      return { ok: false, error: 'Another device updated this item just now. Loaded the latest version — please review and save again.' };
    }
    if (!res.ok || !res.data?.item || res.data?.persisted === false) {
      return { ok: false, error: res.errorMessage || 'Backend did not confirm permanent persistence. Please retry.' };
    }
    recordUserActivity(true);
    const updated: VaultItem = res.data.item;
    if (isSecretScopeActive) {
      setSecretItems((prev) => upsertItemList(prev, updated));
      if (typeof res.data.revision === 'number' && res.data.revision > secretRevisionRef.current) {
        secretRevisionRef.current = res.data.revision;
        setSecretRevision(res.data.revision);
      }
      publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'upsert', item: updated, timestamp: Date.now() });
    } else {
      setMainItems((prev) => upsertItemList(prev, updated));
      if (typeof res.data.revision === 'number' && res.data.revision > mainRevisionRef.current) {
        mainRevisionRef.current = res.data.revision;
        setMainRevision(res.data.revision);
      }
      publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'upsert', item: updated, timestamp: Date.now() });
    }
    showToast('success', 'Item updated and saved.');
    return { ok: true };
  };

  // Standard Vault view only moves items to Trash. Permanent deletion is restricted to Admin Panel.
  const handleTrashOrDelete = (item: VaultItem) => {
    if (item.deletedAt) {
      showToast('info', 'Permanent deletion is restricted to authorized Administrators inside the Admin Panel.');
      return;
    }
    setConfirmState({
      title: 'Move to Trash?',
      message: `"${item.name}" will be moved safely to Trash preserving its location and metadata. Only an authorized Administrator can permanently delete it from the Admin Panel.`,
      confirmLabel: 'Move to Trash',
      tone: 'warning',
      action: async () => {
        const res = await vaultRequest(`${currentApiBase}/items/${encodeURIComponent(item.id)}`, {
          method: 'DELETE',
          token: vaultTokenRef.current,
          privateToken: isSecretScopeActive ? privateTokenRef.current : undefined,
          retry: false
        });
        if (!res.ok || !res.data?.item) {
          showToast('error', res.errorMessage || 'Could not move item to Trash.');
          return;
        }
        recordUserActivity(true);
        const trashed: VaultItem = res.data.item;
        if (isSecretScopeActive) {
          setSecretItems((prev) => upsertItemList(prev, trashed));
          if (typeof res.data?.revision === 'number' && res.data.revision > secretRevisionRef.current) {
            secretRevisionRef.current = res.data.revision;
            setSecretRevision(res.data.revision);
          }
          publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'upsert', item: trashed, timestamp: Date.now() });
        } else {
          setMainItems((prev) => upsertItemList(prev, trashed));
          if (typeof res.data?.revision === 'number' && res.data.revision > mainRevisionRef.current) {
            mainRevisionRef.current = res.data.revision;
            setMainRevision(res.data.revision);
          }
          publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'upsert', item: trashed, timestamp: Date.now() });
        }
        showToast('success', 'Moved to Trash. Restore anytime.');
        setPreviewItem((prev) => (prev?.id === item.id ? null : prev));
      }
    });
  };

  const handleRestoreItem = async (item: VaultItem) => {
    const res = await vaultRequest(`${currentApiBase}/items/${encodeURIComponent(item.id)}/restore`, {
      method: 'POST',
      token: vaultTokenRef.current,
      privateToken: isSecretScopeActive ? privateTokenRef.current : undefined,
      retry: false
    });
    if (!res.ok || !res.data?.item) {
      showToast('error', res.errorMessage || 'Could not restore item.');
      return;
    }
    recordUserActivity(true);
    const restored: VaultItem = res.data.item;
    if (isSecretScopeActive) {
      setSecretItems((prev) => upsertItemList(prev, restored));
      if (Array.isArray(res.data.folders)) setSecretFolders(res.data.folders);
      if (typeof res.data.revision === 'number' && res.data.revision > secretRevisionRef.current) {
        secretRevisionRef.current = res.data.revision;
        setSecretRevision(res.data.revision);
      }
      publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'sync', timestamp: Date.now() });
    } else {
      setMainItems((prev) => upsertItemList(prev, restored));
      if (Array.isArray(res.data.folders)) setMainFolders(res.data.folders);
      if (typeof res.data.revision === 'number' && res.data.revision > mainRevisionRef.current) {
        mainRevisionRef.current = res.data.revision;
        setMainRevision(res.data.revision);
      }
      publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'sync', timestamp: Date.now() });
    }
    setPreviewItem((prev) => (prev?.id === item.id ? null : prev));
    showToast('success', `Restored to ${restored.folder || 'Vault'}.`);
  };

  const handleRestoreFolder = async (folder: VaultFolder) => {
    const res = await vaultRequest(`${currentApiBase}/folders/${encodeURIComponent(folder.id)}/restore`, {
      method: 'POST',
      token: vaultTokenRef.current,
      privateToken: isSecretScopeActive ? privateTokenRef.current : undefined,
      retry: false
    });
    if (!res.ok) {
      showToast('error', res.errorMessage || 'Could not restore folder.');
      return;
    }
    recordUserActivity(true);
    if (isSecretScopeActive) {
      if (Array.isArray(res.data?.folders)) setSecretFolders(res.data.folders);
      if (Array.isArray(res.data?.items)) setSecretItems(res.data.items);
      if (typeof res.data?.revision === 'number' && res.data.revision > secretRevisionRef.current) {
        secretRevisionRef.current = res.data.revision;
        setSecretRevision(res.data.revision);
      }
      publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'sync', timestamp: Date.now() });
    } else {
      if (Array.isArray(res.data?.folders)) setMainFolders(res.data.folders);
      if (Array.isArray(res.data?.items)) setMainItems(res.data.items);
      if (typeof res.data?.revision === 'number' && res.data.revision > mainRevisionRef.current) {
        mainRevisionRef.current = res.data.revision;
        setMainRevision(res.data.revision);
      }
      publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'sync', timestamp: Date.now() });
    }
    showToast('success', `Restored folder "${folder.name}" and its contents.`);
  };

  const handleSaveFolder = async (payload: { id?: string; name: string; parentId: string | null; color: string }) => {
    const isEdit = Boolean(payload.id);
    const url = isEdit ? `${currentApiBase}/folders/${encodeURIComponent(payload.id!)}` : `${currentApiBase}/folders`;
    const res = await vaultRequest(url, {
      method: isEdit ? 'PATCH' : 'POST',
      token: vaultTokenRef.current,
      privateToken: isSecretScopeActive ? privateTokenRef.current : undefined,
      body: {
        name: payload.name,
        parentId: payload.parentId,
        color: payload.color,
        ...(isEdit ? {} : { clientRequestId: createClientRequestId('fld') })
      },
      retry: false
    });
    if (!res.ok) {
      return { ok: false, error: res.errorMessage || 'Backend did not confirm folder save. Please retry.' };
    }
    const isEphemeral = res.data?.storageMode === 'ephemeral_tmp' || res.data?.durable === false;
    if (['firebase_cloud', 'firebase_firestore', 'ephemeral_tmp', 'persistent_local'].includes(res.data?.storageMode)) {
      setStorageMode(res.data.storageMode);
    }
    recordUserActivity(true);
    if (Array.isArray(res.data?.folders)) {
      if (isSecretScopeActive) {
        setSecretFolders(res.data.folders);
        if (Array.isArray(res.data.items)) setSecretItems(res.data.items);
        if (typeof res.data.revision === 'number' && res.data.revision > secretRevisionRef.current) {
          secretRevisionRef.current = res.data.revision;
          setSecretRevision(res.data.revision);
        }
        publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'folders', folders: res.data.folders, timestamp: Date.now() });
        if (Array.isArray(res.data.items)) {
          publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'sync', timestamp: Date.now() });
        }
      } else {
        setMainFolders(res.data.folders);
        if (Array.isArray(res.data.items)) setMainItems(res.data.items);
        if (typeof res.data.revision === 'number' && res.data.revision > mainRevisionRef.current) {
          mainRevisionRef.current = res.data.revision;
          setMainRevision(res.data.revision);
        }
        publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'folders', folders: res.data.folders, timestamp: Date.now() });
        if (Array.isArray(res.data.items)) {
          publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'sync', timestamp: Date.now() });
        }
      }
    }
    if (isEphemeral) {
      showToast('error', 'Folder saved temporarily to /tmp only — NOT durable until cloud storage is connected.');
    } else {
      showToast('success', isEdit ? 'Folder updated and saved.' : 'Folder created and saved.');
    }
    return { ok: true };
  };

  const handleDeleteFolder = (folder: VaultFolder) => {
    setConfirmState({
      title: `Move "${folder.name}" to Trash?`,
      message: 'This folder, any nested subfolders, and all files inside will be moved safely to Trash with their structure intact. You can restore them anytime.',
      confirmLabel: 'Move to Trash',
      tone: 'warning',
      action: async () => {
        const res = await vaultRequest(`${currentApiBase}/folders/${encodeURIComponent(folder.id)}`, {
          method: 'DELETE',
          token: vaultTokenRef.current,
          privateToken: isSecretScopeActive ? privateTokenRef.current : undefined,
          retry: false
        });
        if (!res.ok) {
          showToast('error', res.errorMessage || 'Could not move folder to Trash.');
          return;
        }
        recordUserActivity(true);
        if (isSecretScopeActive) {
          if (Array.isArray(res.data?.folders)) setSecretFolders(res.data.folders);
          if (Array.isArray(res.data?.items)) setSecretItems(res.data.items);
          if (typeof res.data?.revision === 'number' && res.data.revision > secretRevisionRef.current) {
            secretRevisionRef.current = res.data.revision;
            setSecretRevision(res.data.revision);
          }
          if (activeSecretFolder === folder.name) setActiveSecretFolder('ALL');
          publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'sync', timestamp: Date.now() });
        } else {
          if (Array.isArray(res.data?.folders)) setMainFolders(res.data.folders);
          if (Array.isArray(res.data?.items)) setMainItems(res.data.items);
          if (typeof res.data?.revision === 'number' && res.data.revision > mainRevisionRef.current) {
            mainRevisionRef.current = res.data.revision;
            setMainRevision(res.data.revision);
          }
          if (activeView === folder.name) setActiveView('ALL');
          publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'sync', timestamp: Date.now() });
        }
        showToast('success', 'Folder moved to Trash.');
      }
    });
  };

  const handleDownloadItem = async (item: VaultItem) => {
    const token = vaultTokenRef.current;
    if (!token) return;
    showToast('info', `Preparing "${item.name}"...`);
    const ticketRes = await vaultRequest(`${currentApiBase}/download-ticket/${encodeURIComponent(item.id)}`, {
      method: 'POST',
      token,
      privateToken: isSecretScopeActive ? privateTokenRef.current : undefined,
      retry: false
    });
    if (ticketRes.status === 403) {
      showToast('error', ticketRes.errorMessage || 'Downloads are disabled for read-only viewer sessions.');
      return;
    }
    const dlUrl = ticketRes.ok && ticketRes.data?.url
      ? ticketRes.data.url
      : `${currentApiBase}/download/${encodeURIComponent(item.id)}`;
    const blobRes = await fetchVaultBlob(dlUrl, token, isSecretScopeActive ? privateTokenRef.current : undefined);
    if (!blobRes.ok || !blobRes.blob) {
      showToast('error', blobRes.status === 403 ? 'Downloads are disabled for read-only sessions.' : 'Download failed. Please retry.');
      return;
    }
    const expectedSum = blobRes.checksum || item.checksum;
    if (expectedSum && item.storedFileName) {
      const actualSum = await computeBlobSha256(blobRes.blob);
      if (actualSum && actualSum !== expectedSum) {
        showToast('error', 'Integrity verification mismatch. Download cancelled.');
        return;
      }
    }
    const objectUrl = URL.createObjectURL(blobRes.blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = item.originalFileName || (item.fileType === 'text' ? `${item.name}.txt` : item.name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    showToast('success', 'Download started.');
  };

  const handleDownloadFolderZip = async (folder: VaultFolder) => {
    const token = vaultTokenRef.current;
    if (!token) return;
    showToast('info', `Building ZIP archive for "${folder.name}"...`);
    const blobRes = await fetchVaultBlob(
      `${currentApiBase}/folders/${encodeURIComponent(folder.id)}/download`,
      token,
      isSecretScopeActive ? privateTokenRef.current : undefined
    );
    if (!blobRes.ok || !blobRes.blob) {
      showToast('error', 'Folder archive could not be created (it may be empty).');
      return;
    }
    const objectUrl = URL.createObjectURL(blobRes.blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = `${folder.name.replace(/[^\w\- ]+/g, '_')}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    showToast('success', 'Folder ZIP downloaded.');
  };

  // ---------------------------------------------------------------------------
  // DERIVED LISTS
  // ---------------------------------------------------------------------------

  const activeItemsSource = isSecretScopeActive ? secretItems : mainItems;
  const activeFoldersRaw = isSecretScopeActive ? secretFolders : mainFolders;
  const activeFoldersSource = useMemo(() => activeFoldersRaw.filter((f) => !f.deletedAt), [activeFoldersRaw]);
  const trashedFoldersSource = useMemo(() => activeFoldersRaw.filter((f) => Boolean(f.deletedAt)), [activeFoldersRaw]);
  const activeMainFoldersOnly = useMemo(() => mainFolders.filter((f) => !f.deletedAt), [mainFolders]);
  const activeSecretFoldersOnly = useMemo(() => secretFolders.filter((f) => !f.deletedAt), [secretFolders]);

  const currentTrashFileCount = useMemo(() => activeItemsSource.filter((i) => Boolean(i.deletedAt)).length, [activeItemsSource]);
  const currentTrashCount = currentTrashFileCount + trashedFoldersSource.length;
  const mainTrashCount = useMemo(
    () => mainItems.filter((i) => Boolean(i.deletedAt)).length + mainFolders.filter((f) => Boolean(f.deletedAt)).length,
    [mainItems, mainFolders]
  );

  const orderedFolders = useMemo(() => buildFolderTree(activeFoldersSource), [activeFoldersSource]);
  const mainFolderTree = useMemo(() => buildFolderTree(activeMainFoldersOnly), [activeMainFoldersOnly]);
  const secretFolderTree = useMemo(() => buildFolderTree(activeSecretFoldersOnly), [activeSecretFoldersOnly]);

  const visibleFolderCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const it of activeItemsSource) {
      if (it.deletedAt) continue;
      const key = it.folder || (isSecretScopeActive ? DEFAULT_SECRET_FOLDER : DEFAULT_VAULT_FOLDER);
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [activeItemsSource, isSecretScopeActive]);

  const filteredItems = useMemo(() => {
    const inTrashView = isSecretScopeActive ? secretTrashMode : isMainTrash;
    const selectedFolderName = isSecretScopeActive ? activeSecretFolder : activeView;
    const q = searchQuery.trim().toLowerCase();

    return activeItemsSource
      .filter((it) => {
        if (inTrashView) return Boolean(it.deletedAt);
        if (it.deletedAt) return false;
        if (selectedFolderName !== 'ALL' && selectedFolderName !== TECH_LINKS_KEY && selectedFolderName !== DASHBOARD_VIEW_KEY && selectedFolderName !== TRASH_VIEW_KEY && selectedFolderName !== SECRET_VAULT_KEY) {
          if ((it.folder || '') !== selectedFolderName) return false;
        }
        if (typeFilter === 'text' && it.fileType !== 'text') return false;
        if (typeFilter === 'docs' && !['pdf', 'doc', 'docx', 'xls', 'xlsx'].includes(it.fileType)) return false;
        if (typeFilter === 'images' && !isImageItem(it)) return false;
        if (typeFilter === 'archive' && it.fileType !== 'zip') return false;
        if (q) {
          const hay = `${it.name} ${it.description || ''} ${it.folder || ''} ${it.originalFileName || ''} ${it.content || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'name') cmp = a.name.localeCompare(b.name);
        else if (sortField === 'sizeBytes') cmp = (a.sizeBytes || 0) - (b.sizeBytes || 0);
        else if (sortField === 'fileType') cmp = a.fileType.localeCompare(b.fileType);
        else cmp = new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [activeItemsSource, activeSecretFolder, activeView, isMainTrash, isSecretScopeActive, searchQuery, secretTrashMode, sortDir, sortField, typeFilter]);

  const pagedItems = filteredItems.slice(0, visibleCount);
  const hasMoreItems = filteredItems.length > visibleCount;

  const aggregatedLinks = useMemo(() => {
    const out: Array<{ title: string; url: string; itemName: string; itemId: string }> = [];
    for (const it of mainItems) {
      if (it.deletedAt || !Array.isArray(it.links)) continue;
      for (const l of it.links) {
        if (isSafeExternalUrl(l.url)) {
          out.push({ title: l.title || l.url, url: l.url, itemName: it.name, itemId: it.id });
        }
      }
    }
    return out;
  }, [mainItems]);

  const breadcrumbs = useMemo(() => {
    if (isSecretScopeActive) {
      if (secretTrashMode) return [{ id: 'secret-trash', name: 'Trash' }];
      if (activeSecretFolder === 'ALL') return [];
      return buildFolderBreadcrumbs(secretFolders, activeSecretFolder);
    }
    if (isMainTrash || isDashboard || isLinksView || activeView === 'ALL' || isSecretView) return [];
    return buildFolderBreadcrumbs(mainFolders, activeView);
  }, [activeSecretFolder, activeView, isDashboard, isLinksView, isMainTrash, isSecretScopeActive, isSecretView, mainFolders, secretFolders, secretTrashMode]);

  const currentFolderObject = useMemo(() => {
    if (isSecretScopeActive && !secretTrashMode && activeSecretFolder !== 'ALL') {
      return secretFolders.find((f) => f.name === activeSecretFolder) || null;
    }
    if (!isSecretScopeActive && !isMainTrash && !isDashboard && !isLinksView && !isSecretView && activeView !== 'ALL') {
      return mainFolders.find((f) => f.name === activeView) || null;
    }
    return null;
  }, [activeSecretFolder, activeView, isDashboard, isLinksView, isMainTrash, isSecretScopeActive, isSecretView, mainFolders, secretFolders, secretTrashMode]);

  if (!isOpen && !isEmbeddedTab && !isFullScreenPage) return null;

  const shellClass = isEmbeddedTab
    ? `min-h-[680px] rounded-2xl border overflow-hidden ${p.border}`
    : 'min-h-[100dvh]';

  if (bootLoading) {
    return (
      <div className={`${shellClass} ${p.shellBg} ${p.monoFont} flex items-center justify-center p-6`}>
        <div className="flex flex-col items-center gap-3">
          <Loader2 size={24} className={`animate-spin ${p.accentText}`} />
          <span className={`text-sm font-medium ${p.muted}`}>Initializing encrypted workspace...</span>
        </div>
      </div>
    );
  }

  if (!vaultToken) {
    return (
      <div className={`${shellClass} ${pMain.authBackdrop} ${pMain.monoFont} flex flex-col justify-center`}>
        <VaultAuthGate
          key="main-vault-gate"
          mode="vault"
          embedded={isEmbeddedTab}
          currentTheme={currentTheme}
          initialized={mainInitialized}
          adminResetAvailable={adminResetAvailable}
          ownerGoogleResetAvailable={ownerGoogleResetAvailable}
          externalError={mainAuthError}
          externalNeedsReload={mainNeedsReload}
          showViewerHint={true}
          onUnlock={handleMainUnlock}
          onSetupPassword={handleMainSetup}
          onAdminResetPassword={(key, pw) => handleAdminReset('vault', key, pw)}
          onOwnerGoogleReset={(pw) => handleOwnerGoogleReset('vault', pw)}
          onBack={onBackToWebsite || onClose}
          onClose={!isEmbeddedTab && !isFullScreenPage ? onClose : undefined}
        />
      </div>
    );
  }

  const renderFolderTree = (
    tree: Array<VaultFolder & { depth: number }>,
    selectedName: string,
    onSelect: (name: string) => void,
    secretAccent: boolean
  ) => {
    const tp = getVaultPalette(currentTheme, secretAccent);
    const counts: Record<string, number> = {};
    const list = secretAccent ? secretItems : mainItems;
    for (const it of list) {
      if (it.deletedAt) continue;
      const k = it.folder || (secretAccent ? DEFAULT_SECRET_FOLDER : DEFAULT_VAULT_FOLDER);
      counts[k] = (counts[k] || 0) + 1;
    }

    const hasChildren = (id: string) => tree.some((cand) => cand.parentId === id);
    const hiddenParents = new Set<string>();

    return tree.map((folder) => {
      if (folder.parentId && (collapsedFolders.has(folder.parentId) || hiddenParents.has(folder.parentId))) {
        hiddenParents.add(folder.id);
        return null;
      }
      const isSelected =
        selectedName === folder.name &&
        (secretAccent ? !secretTrashMode : !isMainTrash && !isDashboard && !isLinksView && !isSecretView);
      const expandable = hasChildren(folder.id);
      const isCollapsed = collapsedFolders.has(folder.id);

      return (
        <div key={folder.id} className="group flex items-center" style={{ paddingLeft: `${folder.depth * 14}px` }}>
          {expandable ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCollapsedFolders((prev) => {
                  const next = new Set(prev);
                  if (next.has(folder.id)) next.delete(folder.id);
                  else next.add(folder.id);
                  return next;
                });
              }}
              aria-label={isCollapsed ? 'Expand folder' : 'Collapse folder'}
              className={`w-5 h-5 flex items-center justify-center shrink-0 cursor-pointer ${tp.subtle}`}
            >
              {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
          ) : (
            <span className="w-5 shrink-0" />
          )}
          <button
            type="button"
            onClick={() => {
              onSelect(folder.name);
              setSidebarOpen(false);
            }}
            className={`flex-1 min-w-0 h-9 px-2.5 rounded-lg flex items-center justify-between gap-2 text-xs font-medium transition-colors cursor-pointer ${
              isSelected ? tp.navActive : tp.navIdle
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: tp.isMono ? (isSelected ? '#000' : '#71717A') : (folder.color || tp.accentDotColor) }}
              />
              <span className="truncate">{folder.name}</span>
            </span>
            <span className={`text-[11px] tabular-nums shrink-0 ${isSelected && tp.isMono ? 'text-zinc-600' : tp.subtle}`}>
              {counts[folder.name] || 0}
            </span>
          </button>
        </div>
      );
    });
  };

  const sidebarContent = (
    <div className={`h-full flex flex-col border-r ${p.sidebarBg}`}>
      {/* Brand */}
      <div className={`px-4 h-16 border-b flex items-center justify-between gap-2 shrink-0 ${p.border}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${p.accentIconBox}`}>
            {isSecretView ? <ShieldAlert size={18} /> : <Lock size={17} />}
          </div>
          <div className="min-w-0">
            <div className={`text-[15px] font-semibold leading-tight truncate vault-font-display ${p.heading}`}>
              {isSecretView ? 'Secret Vault' : 'TechVanta Vault'}
            </div>
            <div className={`text-xs leading-tight mt-0.5 ${p.subtle}`}>
              {isSecretView ? 'Isolated layer' : 'AES-256 encrypted'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close sidebar"
          className={`lg:hidden w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}
        >
          <X size={18} />
        </button>
      </div>

      {/* Primary Nav */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => { setActiveView('ALL'); setSidebarOpen(false); }}
            className={`w-full h-9 px-3 rounded-lg flex items-center justify-between text-xs font-medium transition-colors cursor-pointer ${
              activeView === 'ALL' ? pMain.navActive : p.navIdle
            }`}
          >
            <span className="flex items-center gap-2.5"><FolderOpen size={15} /> All Files</span>
            <span className={`text-[11px] tabular-nums ${activeView === 'ALL' && p.isMono ? 'text-zinc-600' : p.subtle}`}>
              {mainItems.filter((i) => !i.deletedAt).length}
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => { setActiveView(DASHBOARD_VIEW_KEY); setSidebarOpen(false); }}
              className={`w-full h-9 px-3 rounded-lg flex items-center gap-2.5 text-xs font-medium transition-colors cursor-pointer ${
                isDashboard ? pMain.navActive : p.navIdle
              }`}
            >
              <LayoutDashboard size={15} /> Security Dashboard
            </button>
          )}

          <button
            type="button"
            onClick={() => { setActiveView(TECH_LINKS_KEY); setSidebarOpen(false); }}
            className={`w-full h-9 px-3 rounded-lg flex items-center justify-between text-xs font-medium transition-colors cursor-pointer ${
              isLinksView ? pMain.navActive : p.navIdle
            }`}
          >
            <span className="flex items-center gap-2.5"><Link2 size={15} /> Reference Links</span>
            <span className={`text-[11px] tabular-nums ${isLinksView && p.isMono ? 'text-zinc-600' : p.subtle}`}>
              {aggregatedLinks.length}
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => { setActiveView(TRASH_VIEW_KEY); setSidebarOpen(false); }}
              className={`w-full h-9 px-3 rounded-lg flex items-center justify-between text-xs font-medium transition-colors cursor-pointer ${
                isMainTrash ? pMain.navActive : p.navIdle
              }`}
            >
              <span className="flex items-center gap-2.5"><Trash2 size={15} /> Trash</span>
              <span className={`text-[11px] tabular-nums ${isMainTrash && p.isMono ? 'text-zinc-600' : p.subtle}`}>
                {mainTrashCount}
              </span>
            </button>
          )}
        </div>

        {/* Secret Vault Switch — admin only */}
        {isAdmin && (
          <div className={`pt-3 border-t ${p.border}`}>
            <button
              type="button"
              data-active={isSecretView || isSecretUnlocked ? 'true' : 'false'}
              aria-pressed={isSecretView}
              onClick={() => {
                if (secretRevealTimerRef.current) {
                  clearTimeout(secretRevealTimerRef.current);
                  secretRevealTimerRef.current = null;
                }
                setSecretAuthError(null);
                setSecretNeedsReload(false);
                setSecretTrashMode(false);
                setActiveSecretFolder('ALL');
                setActiveView(SECRET_VAULT_KEY);
                setSidebarOpen(false);
                if (!privateTokenRef.current) {
                  setSecretGateKey((k) => k + 1);
                  void refreshAuthStatusSilent();
                }
                if (isEmbeddedTab && vaultRootRef.current) {
                  const prefersReduced =
                    typeof window !== 'undefined' &&
                    typeof window.matchMedia === 'function' &&
                    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                  vaultRootRef.current.scrollIntoView({
                    behavior: prefersReduced ? 'auto' : 'smooth',
                    block: 'start'
                  });
                }
              }}
              className={`group vault-spring-trigger isolate z-10 touch-manipulation ${
                p.isMono
                  ? 'vault-spring-trigger--mono'
                  : p.isLight
                    ? 'vault-spring-trigger--secret-light'
                    : 'vault-spring-trigger--secret'
              } w-full h-11 px-3.5 rounded-xl border flex items-center justify-between text-xs font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 ${
                p.isMono ? 'focus-visible:ring-white' : 'focus-visible:ring-violet-400/80'
              } ${isSecretView ? p.secretNavActive : p.secretNavIdle}`}
            >
              <span className="relative z-10 flex items-center gap-2.5 whitespace-nowrap">
                <ShieldAlert
                  size={15}
                  className={`transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                    isSecretUnlocked ? 'scale-110' : 'group-hover:scale-115 group-hover:-rotate-6'
                  }`}
                />
                <span>Secret Vault</span>
              </span>
              <span className="relative z-10 inline-flex items-center gap-1 text-[11px] font-medium opacity-85 whitespace-nowrap">
                {isSecretUnlocked ? <ShieldCheck size={12} /> : <Lock size={11} />}
                <span>{isSecretUnlocked ? 'Open' : 'Locked'}</span>
              </span>
            </button>
          </div>
        )}

        {/* Folders Section */}
        {isSecretScopeActive ? (
          <div className={`space-y-1.5 pt-3 border-t ${p.border}`}>
            <div className="px-2 flex items-center justify-between">
              <span className={`text-[11px] font-semibold ${p.accentText}`}>Secret Folders</span>
              <button
                type="button"
                onClick={() => setFolderModal({ open: true, initial: null, parentId: null })}
                aria-label="New secret folder"
                className={`w-7 h-7 rounded-md flex items-center justify-center cursor-pointer ${p.accentText} ${p.hoverBg}`}
              >
                <FolderPlus size={14} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => { setActiveSecretFolder('ALL'); setSecretTrashMode(false); setSidebarOpen(false); }}
              className={`w-full h-9 px-3 rounded-lg flex items-center justify-between text-xs font-medium cursor-pointer ${
                activeSecretFolder === 'ALL' && !secretTrashMode ? p.navActive : p.navIdle
              }`}
            >
              <span>All Secret Files</span>
              <span className={`text-[11px] tabular-nums ${p.subtle}`}>{secretItems.filter((i) => !i.deletedAt).length}</span>
            </button>
            {renderFolderTree(secretFolderTree, activeSecretFolder, (n) => { setActiveSecretFolder(n); setSecretTrashMode(false); }, true)}
            <button
              type="button"
              onClick={() => { setSecretTrashMode(true); setSidebarOpen(false); }}
              className={`w-full h-9 px-3 rounded-lg flex items-center justify-between text-xs font-medium cursor-pointer ${
                secretTrashMode ? p.navActive : p.navIdle
              }`}
            >
              <span className="flex items-center gap-2"><Trash2 size={13} /> Secret Trash</span>
              <span className={`text-[11px] tabular-nums ${p.subtle}`}>{currentTrashCount}</span>
            </button>
          </div>
        ) : (
          <div className={`space-y-1.5 pt-3 border-t ${p.border}`}>
            <div className="px-2 flex items-center justify-between">
              <span className={`text-[11px] font-semibold ${p.muted}`}>Folders</span>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setFolderModal({ open: true, initial: null, parentId: null })}
                  aria-label="Create folder"
                  className={`w-7 h-7 rounded-md flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}
                >
                  <FolderPlus size={14} />
                </button>
              )}
            </div>
            <div className="space-y-0.5">
              {renderFolderTree(mainFolderTree, activeView, (n) => setActiveView(n), false)}
            </div>
          </div>
        )}
      </nav>

      {/* Footer Controls */}
      <div className={`p-3 border-t space-y-2 shrink-0 ${p.border}`}>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              void syncMainVault(true);
              if (privateTokenRef.current) void syncSecretVault(true);
            }}
            className={`h-9 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
          >
            <RefreshCw size={13} className={isSyncing ? 'animate-spin' : ''} /> Sync
          </button>
          <button
            type="button"
            onClick={() => void handleLockMain()}
            className={`h-9 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${p.dangerTextBtn}`}
          >
            <LogOut size={13} /> Lock
          </button>
        </div>
        {isAdmin ? (
          <button
            type="button"
            onClick={() => setPasswordModalMode('vault')}
            className={`w-full h-9 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${p.muted} ${p.hoverBg}`}
          >
            <KeyRound size={13} /> Change Password
          </button>
        ) : (
          <button
            type="button"
            onClick={() => { setElevateError(null); setElevatePw(''); setElevateModalOpen(true); }}
            className={`w-full h-9 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
          >
            <ShieldCheck size={13} className={p.accentText} /> Admin Access
          </button>
        )}
        {(onBackToWebsite || isFullScreenPage) && (
          <button
            type="button"
            onClick={onBackToWebsite || onClose}
            className={`w-full h-9 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${p.muted} ${p.hoverBg}`}
          >
            <ArrowLeft size={13} /> Back to TechVanta
          </button>
        )}
      </div>
    </div>
  );

  const pageHeading = isSecretView
    ? 'Secret Vault'
    : isDashboard
      ? 'Security Dashboard'
      : isLinksView
        ? 'Reference Links'
        : isMainTrash
          ? 'Trash'
          : activeView === 'ALL'
            ? 'All Encrypted Files'
            : activeView;

  const showFileToolbar = !isDashboard && !isLinksView && (!isSecretView || isSecretUnlocked);
  const inTrash = isSecretScopeActive ? secretTrashMode : isMainTrash;

  return (
    <div ref={vaultRootRef} className={`${shellClass} ${p.shellBg} ${p.monoFont} flex relative scroll-mt-20`}>
      {/* Desktop Sidebar */}
      <aside className={`hidden lg:block w-[264px] shrink-0 ${isEmbeddedTab ? 'self-stretch' : 'sticky top-0 h-[100dvh]'}`}>
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-[100] lg:hidden flex">
          <div className={`fixed inset-0 ${p.overlayBg}`} onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-[280px] max-w-[85vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className={`h-16 px-4 sm:px-6 border-b flex items-center justify-between gap-3 sticky top-0 z-30 ${p.headerBg}`}>
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className={`lg:hidden w-10 h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer ${p.secondaryBtn}`}
            >
              <Menu size={18} />
            </button>
            <div className="min-w-0">
              <h1 className={`text-base sm:text-lg font-semibold leading-tight truncate vault-font-display ${p.heading}`}>
                {isSecretScopeActive && activeSecretFolder !== 'ALL' && !secretTrashMode
                  ? activeSecretFolder
                  : isSecretScopeActive && secretTrashMode
                    ? 'Secret Trash'
                    : pageHeading}
              </h1>
              {breadcrumbs.length > 1 && (
                <div className={`flex items-center gap-1 text-xs mt-0.5 truncate ${p.subtle}`}>
                  {breadcrumbs.map((b, i) => (
                    <React.Fragment key={b.id}>
                      {i > 0 && <ChevronRight size={11} />}
                      <button
                        type="button"
                        onClick={() => (isSecretScopeActive ? setActiveSecretFolder(b.name) : setActiveView(b.name))}
                        className="hover:underline cursor-pointer truncate whitespace-nowrap"
                      >
                        {b.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              title={
                syncStatus === 'offline'
                  ? 'Offline — changes are queued locally until reconnected'
                  : storageMode === 'firebase_cloud' || storageMode === 'firebase_firestore'
                    ? 'Live real-time sync backed by durable cloud storage'
                    : storageMode === 'persistent_local'
                      ? 'Live sync on server disk — enable cloud storage IAM access for multi-instance replication'
                      : 'Live real-time sync'
              }
              className={`flex items-center gap-1.5 text-[11px] sm:text-xs font-medium px-1.5 sm:px-2.5 h-8 sm:h-9 whitespace-nowrap shrink-0 ${p.muted}`}
            >
              {syncStatus === 'offline' ? (
                <WifiOff size={13} className={p.isMono ? '' : p.isLight ? 'text-amber-700' : 'text-amber-400'} />
              ) : isSyncing || syncStatus === 'syncing' ? (
                <RefreshCw size={13} className={`animate-spin ${p.accentText}`} />
              ) : (
                <Wifi size={13} className={p.isMono ? '' : p.isLight ? 'text-emerald-700' : 'text-emerald-400'} />
              )}
              <span className="hidden sm:inline">
                {syncStatus === 'offline'
                  ? `Offline${offlineQueue.length > 0 ? ` (${offlineQueue.length})` : ''}`
                  : isSyncing || syncStatus === 'syncing'
                    ? 'Syncing…'
                    : storageMode === 'firebase_cloud' || storageMode === 'firebase_firestore'
                      ? 'Cloud Live'
                      : storageMode === 'persistent_local'
                        ? 'Synced (Local)'
                        : 'Synced'}
              </span>
            </div>

            {!isSecretScopeActive && vaultExpiresAt && (
              <span
                title="Main Vault auto-locks after 5 minutes of genuine inactivity"
                className={`inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-mono px-2 sm:px-2.5 h-8 sm:h-9 rounded-lg border tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                  vaultRemainingSec <= 20
                    ? p.isMono
                      ? 'border-white bg-zinc-900 text-white'
                      : p.isLight
                        ? 'border-rose-300 bg-rose-50 text-rose-800'
                        : 'border-rose-400/55 bg-rose-500/15 text-rose-200'
                    : vaultRemainingSec <= 60
                      ? p.isMono
                        ? 'border-white/70 bg-zinc-900 text-white'
                        : p.isLight
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : 'border-amber-400/50 bg-amber-500/14 text-amber-200'
                      : `${p.border} ${p.subtleSurface} ${p.muted}`
                }`}
              >
                <Clock size={12} /> {formatCountdown(vaultRemainingSec)}
              </span>
            )}

            {isSecretScopeActive && (
              <>
                <span
                  title="Secret Vault auto-locks after 5 minutes of genuine inactivity"
                  className={`inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-mono px-2 sm:px-2.5 h-8 sm:h-9 rounded-lg border tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                    secretRemainingSec <= 20
                      ? p.isMono
                        ? 'border-white bg-zinc-900 text-white'
                        : p.isLight
                          ? 'border-rose-300 bg-rose-50 text-rose-800'
                          : 'border-rose-400/55 bg-rose-500/15 text-rose-200'
                      : secretRemainingSec <= 60
                        ? p.isMono
                          ? 'border-white/70 bg-zinc-900 text-white'
                          : p.isLight
                            ? 'border-amber-300 bg-amber-50 text-amber-900'
                            : 'border-amber-400/50 bg-amber-500/14 text-amber-200'
                        : `${p.border} ${p.subtleSurface} ${p.accentText}`
                  }`}
                >
                  <Clock size={12} /> {formatCountdown(secretRemainingSec)}
                </span>
                <button
                  type="button"
                  onClick={() => setPasswordModalMode('private')}
                  title="Change Secret Vault password"
                  className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${p.secondaryBtn}`}
                >
                  <KeyRound size={13} />
                  <span className="hidden xl:inline">Password</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleLockSecret()}
                  className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${p.secondaryBtn}`}
                >
                  <Lock size={13} />
                  <span className="hidden sm:inline">Lock Secret</span>
                </button>
              </>
            )}

            {!isAdmin && (
              <span className={`hidden sm:inline-flex items-center text-xs font-medium px-2 h-9 whitespace-nowrap shrink-0 ${p.muted}`}>
                Read-only
              </span>
            )}

            {showFileToolbar && !inTrash && isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setEditorItem(null)}
                  className={`h-9 px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${p.secondaryBtn}`}
                >
                  <Plus size={14} />
                  <span className="hidden sm:inline">New Note</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUploadOpen(true)}
                  className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${p.primaryBtn}`}
                >
                  <Upload size={14} />
                  <span className="hidden sm:inline">Upload</span>
                </button>
              </>
            )}
          </div>
        </header>

        {/* Body */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-5">
          {isSecretView && !isSecretUnlocked && isAdmin ? (
            <VaultAuthGate
              key={`secret-vault-gate-${secretGateKey}`}
              mode="private"
              currentTheme={currentTheme}
              initialized={secretInitialized}
              adminResetAvailable={adminResetAvailable}
              ownerGoogleResetAvailable={ownerGoogleResetAvailable}
              externalError={secretAuthError}
              externalNeedsReload={secretNeedsReload}
              onUnlock={handleSecretUnlock}
              onSetupPassword={handleSecretSetup}
              onAdminResetPassword={(key, pw) => handleAdminReset('private', key, pw)}
              onOwnerGoogleReset={(pw) => handleOwnerGoogleReset('private', pw)}
              onBack={() => setActiveView('ALL')}
              embedded={true}
            />
          ) : isDashboard && isAdmin ? (
            <VaultDashboardPanel
              vaultToken={vaultToken}
              currentTheme={currentTheme}
              onSettingsUpdated={handleDashboardSettingsUpdated}
              onSessionExpired={handleDashboardSessionExpired}
              onNotify={showToast}
            />
          ) : isLinksView ? (
            <div className="space-y-4">
              <div>
                <h2 className={`text-lg font-semibold ${p.heading}`}>Aggregated Reference Links</h2>
                <p className={`text-xs mt-0.5 ${p.muted}`}>All verified external URLs attached to Main Vault notes.</p>
              </div>
              {aggregatedLinks.length === 0 ? (
                <div className={`rounded-2xl border p-12 text-center ${p.panel}`}>
                  <Link2 size={28} className={`mx-auto mb-3 ${p.subtle}`} />
                  <div className={`text-sm font-medium ${p.heading}`}>No links saved yet</div>
                  <div className={`text-xs mt-1 ${p.muted}`}>Attach reference links when creating or editing any Vault note.</div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {aggregatedLinks.map((lnk, idx) => (
                    <a
                      key={`${lnk.itemId}_${lnk.url}_${idx}`}
                      href={lnk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`p-4 rounded-xl border transition-all flex items-start justify-between gap-3 ${p.panel} ${p.cardHover}`}
                    >
                      <div className="min-w-0">
                        <div className={`text-sm font-medium truncate ${p.heading}`}>{lnk.title}</div>
                        <div className={`text-xs truncate mt-0.5 ${p.accentText}`}>{lnk.url}</div>
                        <div className={`text-[11px] mt-1.5 ${p.subtle}`}>From: {lnk.itemName}</div>
                      </div>
                      <ExternalLink size={15} className={`shrink-0 mt-0.5 ${p.subtle}`} />
                    </a>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Compact Summary Strip (unboxed tabular metadata with hairline rule) */}
              {!inTrash && (
                <div className={`flex flex-wrap items-center justify-between gap-2 pb-3 border-b text-xs vault-fade-up ${p.border}`}>
                  <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums ${p.muted}`}>
                    <span className={`font-semibold ${p.heading}`}>
                      {activeItemsSource.filter((it) => !it.deletedAt).length} file{activeItemsSource.filter((it) => !it.deletedAt).length === 1 ? '' : 's'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatBytes(
                        activeItemsSource
                          .filter((it) => !it.deletedAt)
                          .reduce((acc, it) => acc + (it.sizeBytes || 0), 0)
                      )}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {activeFoldersSource.length} folder{activeFoldersSource.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className={`inline-flex items-center gap-1.5 text-xs font-medium ${p.accentText}`}>
                    <ShieldCheck size={13} />
                    <span>{isSecretScopeActive ? 'Isolated encryption active' : 'AES-256 encrypted'}</span>
                  </div>
                </div>
              )}

              {/* Toolbar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search size={15} className={`absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${p.subtle}`} />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={inTrash ? 'Search Trash...' : isSecretScopeActive ? 'Search Secret Vault...' : 'Search files and notes...'}
                    className={`w-full h-10 rounded-xl border pl-10 ${searchQuery ? 'pr-9' : 'pr-4'} text-sm outline-none transition-colors ${p.input}`}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className={`absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!inTrash && (
                    <select
                      aria-label="Filter by type"
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value as any)}
                      className={`h-10 rounded-xl border px-3 text-xs outline-none ${p.input}`}
                    >
                      <option value="all" className={p.selectOption}>All types</option>
                      <option value="text" className={p.selectOption}>Notes</option>
                      <option value="docs" className={p.selectOption}>Documents</option>
                      <option value="images" className={p.selectOption}>Images</option>
                      <option value="archive" className={p.selectOption}>Archives</option>
                    </select>
                  )}

                  <div className={`flex items-center rounded-xl border overflow-hidden ${p.panelAlt}`}>
                    <select
                      aria-label="Sort field"
                      value={sortField}
                      onChange={(e) => setSortField(e.target.value as SortField)}
                      className={`h-10 bg-transparent px-3 text-xs outline-none ${p.text}`}
                    >
                      <option value="updatedAt" className={p.selectOption}>Updated</option>
                      <option value="name" className={p.selectOption}>Name</option>
                      <option value="sizeBytes" className={p.selectOption}>Size</option>
                      <option value="fileType" className={p.selectOption}>Type</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      aria-label="Toggle sort direction"
                      className={`h-10 w-9 border-l flex items-center justify-center cursor-pointer ${p.border} ${p.muted} ${p.hoverBg}`}
                    >
                      <ArrowUpDown size={13} />
                    </button>
                  </div>

                  <div className={`flex items-center p-0.5 rounded-xl border ${p.panelAlt}`}>
                    <button
                      type="button"
                      onClick={() => setViewMode('list')}
                      aria-label="List view"
                      className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                        viewMode === 'list' ? p.navActive : p.muted
                      }`}
                    >
                      <List size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      aria-label="Grid view"
                      className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                        viewMode === 'grid' ? p.navActive : p.muted
                      }`}
                    >
                      <LayoutGrid size={15} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => (isSecretScopeActive ? void syncSecretVault(true) : void syncMainVault(true))}
                    aria-label="Refresh files"
                    className={`w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer ${p.secondaryBtn}`}
                  >
                    <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} />
                  </button>
                </div>
              </div>

              {/* Contextual Folder Bar */}
              {currentFolderObject && (
                <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border ${p.panelAlt}`}>
                  <div className={`flex items-center gap-2.5 text-xs ${p.muted}`}>
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: p.isMono ? '#A1A1AA' : (currentFolderObject.color || p.accentDotColor) }}
                    />
                    <span className={`font-semibold ${p.heading}`}>{currentFolderObject.name}</span>
                    <span className="tabular-nums">· {visibleFolderCounts[currentFolderObject.name] || 0} item(s)</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setFolderModal({ open: true, initial: null, parentId: currentFolderObject.id })}
                        className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
                      >
                        <FolderPlus size={13} /> Subfolder
                      </button>
                    )}
                    {canDownload && (
                      <button
                        type="button"
                        onClick={() => void handleDownloadFolderZip(currentFolderObject)}
                        className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
                      >
                        <FolderArchive size={13} /> Download ZIP
                      </button>
                    )}
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => setFolderModal({ open: true, initial: currentFolderObject })}
                          className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
                        >
                          <Pencil size={13} /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteFolder(currentFolderObject)}
                          className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.dangerTextBtn}`}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Ephemeral or Local-Only Storage Notice */}
              {storageMode === 'ephemeral_tmp' && (
                <div className={`flex items-start gap-2.5 px-4 py-2.5 rounded-xl border text-xs ${p.warningBox}`}>
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>
                    Temporary storage mode (/tmp) is active on this host. Files may not persist across server restarts or redeploys until durable cloud storage is connected.
                  </span>
                </div>
              )}
              {storageMode === 'persistent_local' && (
                <div className={`flex items-start gap-2.5 px-4 py-2.5 rounded-xl border text-xs ${p.warningBox}`}>
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>
                    Saved to local server disk fallback (not cloud storage). Firebase cloud access is currently blocked (<span className="font-mono">PERMISSION_DENIED</span>) — files on local disk may not survive serverless redeploys. Create a Google Drive backup from Admin &rarr; Backups &amp; Sync.
                  </span>
                </div>
              )}

              {/* Pending Offline Sync Warning Banner */}
              {offlineQueue.length > 0 && (
                <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl border text-xs ${p.warningBox}`}>
                  <span>{offlineQueue.length} offline change{offlineQueue.length === 1 ? '' : 's'} pending server sync. Changes are not permanently saved until synced.</span>
                  <button
                    type="button"
                    onClick={() => void flushOfflineQueue()}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${p.secondaryBtn}`}
                  >
                    Retry Sync
                  </button>
                </div>
              )}

              {/* Trash Policy Banner + Trashed Folders Recovery List */}
              {inTrash && (
                <div className="space-y-3">
                  <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border ${p.infoBox}`}>
                    <div className="flex items-start gap-2.5 text-xs">
                      <ShieldCheck size={15} className={`shrink-0 mt-0.5 ${p.accentText}`} />
                      <span className="leading-relaxed">
                        Trash never auto-deletes. Restore files or folders anytime; permanent deletion is restricted to authorized Administrators inside the Admin Panel.
                      </span>
                    </div>
                  </div>
                  {trashedFoldersSource.length > 0 && (
                    <div className={`rounded-2xl border overflow-hidden ${p.panel}`}>
                      <div className={`px-4 py-2.5 border-b flex items-center justify-between text-xs font-semibold ${p.border} ${p.tableHeadBg}`}>
                        <span>Trashed Folders ({trashedFoldersSource.length})</span>
                        <span className={`font-normal ${p.subtle}`}>Hierarchy preserved</span>
                      </div>
                      <div className={`divide-y ${p.divider}`}>
                        {trashedFoldersSource.map((tf) => (
                          <div key={tf.id} className="px-4 py-3 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <FolderOpen size={16} className={p.accentText} />
                              <div className="min-w-0">
                                <div className={`text-sm font-medium truncate ${p.heading}`}>{tf.name}</div>
                                <div className={`text-[11px] truncate ${p.subtle}`}>
                                  Deleted {formatShortDate(tf.deletedAt || tf.updatedAt)}
                                  {tf.trashedBy ? ` · by ${tf.trashedBy}` : ''}
                                </div>
                              </div>
                            </div>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => void handleRestoreFolder(tf)}
                                className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${p.secondaryBtn}`}
                              >
                                <RotateCcw size={13} /> Restore
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Quick Folder Square Cards when browsing ALL in Grid mode */}
              {!inTrash && viewMode === 'grid' && !searchQuery && typeFilter === 'all' && ((isSecretScopeActive && activeSecretFolder === 'ALL') || (!isSecretScopeActive && activeView === 'ALL')) && activeFoldersSource.length > 0 && (
                <div className="space-y-2.5">
                  <div className={`text-xs font-semibold tracking-wide uppercase ${p.subtle}`}>
                    Folders ({activeFoldersSource.length})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                    {activeFoldersSource.map((fld) => (
                      <button
                        key={fld.id}
                        type="button"
                        onClick={() => {
                          recordUserActivity(false);
                          if (isSecretScopeActive) setActiveSecretFolder(fld.name);
                          else setActiveView(fld.name);
                        }}
                        className={`group rounded-2xl border p-3.5 flex flex-col justify-between aspect-[4/3] text-left transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 cursor-pointer min-w-0 ${p.panel} ${p.cardHover}`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span
                            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${p.panelAlt}`}
                            style={{ borderColor: p.isMono ? undefined : `${fld.color || p.accentDotColor}44` }}
                          >
                            <FolderOpen size={17} style={{ color: p.isMono ? undefined : (fld.color || p.accentDotColor) }} />
                          </span>
                          <span className={`text-[11px] font-mono tabular-nums ${p.subtle}`}>
                            {visibleFolderCounts[fld.name] || 0}
                          </span>
                        </div>
                        <div className="min-w-0 w-full">
                          <div className={`text-xs font-semibold truncate ${p.heading}`}>{fld.name}</div>
                          <div className={`text-[11px] ${p.subtle}`}>
                            {visibleFolderCounts[fld.name] || 0} item{(visibleFolderCounts[fld.name] || 0) === 1 ? '' : 's'}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Empty / Square-Box Grid / Responsive Non-Overlapping Table */}
              {filteredItems.length === 0 ? (
                inTrash && trashedFoldersSource.length > 0 ? null : (
                  <div className={`rounded-2xl border p-10 sm:p-12 text-center space-y-3 ${p.panel}`}>
                    <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto ${p.emptyIconBox}`}>
                      {inTrash ? <Trash2 size={22} /> : <FolderOpen size={22} />}
                    </div>
                    <div className={`text-sm font-medium ${p.heading}`}>
                      {inTrash ? 'Trash is empty' : searchQuery ? 'No matching files' : 'No files in this location yet'}
                    </div>
                    <p className={`text-xs max-w-sm mx-auto ${p.muted}`}>
                      {inTrash
                        ? 'Deleted files and folders are preserved here until restored or removed by an Administrator.'
                        : searchQuery
                          ? 'Try a different keyword or clear the active filter.'
                          : isAdmin
                            ? 'Upload encrypted files or create a secure note to get started.'
                            : 'No files are stored in this folder yet.'}
                    </p>
                    {!inTrash && !searchQuery && isAdmin && (
                      <div className="flex items-center justify-center gap-2 pt-2">
                        <button type="button" onClick={() => setEditorItem(null)} className={`h-9 px-4 rounded-xl text-xs font-medium cursor-pointer ${p.secondaryBtn}`}>
                          New Note
                        </button>
                        <button type="button" onClick={() => setUploadOpen(true)} className={`h-9 px-4 rounded-xl text-xs font-semibold cursor-pointer ${p.primaryBtn}`}>
                          Upload Files
                        </button>
                      </div>
                    )}
                  </div>
                )
              ) : viewMode === 'grid' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 vault-fade-up">
                  {pagedItems.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => { recordUserActivity(false); setPreviewItem(item); }}
                      className={`group vault-card-opt relative rounded-2xl border p-3.5 sm:p-4 flex flex-col justify-between aspect-square min-w-0 transition-[transform,border-color,box-shadow] duration-200 ease-out hover:-translate-y-0.5 cursor-pointer ${p.panel} ${p.cardHover}`}
                    >
                      {/* Top row: Encryption mark + Action menu */}
                      <div className="flex items-center justify-between gap-1 shrink-0">
                        <span className={`inline-flex items-center gap-1 text-[10px] font-medium truncate ${p.subtle}`}>
                          {item.encrypted && <ShieldCheck size={12} className={`shrink-0 ${p.accentText}`} />}
                          <span className="truncate">{getItemTypeLabel(item)}</span>
                        </span>
                        <div className="relative shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId((curr) => (curr === item.id ? null : item.id));
                            }}
                            aria-label="Item actions"
                            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}
                          >
                            <MoreVertical size={15} />
                          </button>
                          {openMenuId === item.id && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={`absolute right-0 top-9 z-40 w-44 rounded-xl border py-1 text-left ${p.dropdownBg}`}
                            >
                              <button type="button" onClick={() => { setPreviewItem(item); setOpenMenuId(null); }} className={`w-full px-3 py-2 text-xs flex items-center gap-2 cursor-pointer ${p.hoverBg}`}>
                                <Eye size={13} /> Preview
                              </button>
                              {canDownload && (
                                <button type="button" onClick={() => { void handleDownloadItem(item); setOpenMenuId(null); }} className={`w-full px-3 py-2 text-xs flex items-center gap-2 cursor-pointer ${p.hoverBg}`}>
                                  <Download size={13} /> Download
                                </button>
                              )}
                              {isAdmin && !inTrash && item.fileType === 'text' && (
                                <button type="button" onClick={() => { setEditorItem(item); setOpenMenuId(null); }} className={`w-full px-3 py-2 text-xs flex items-center gap-2 cursor-pointer ${p.hoverBg}`}>
                                  <Pencil size={13} /> Edit Note
                                </button>
                              )}
                              {isAdmin && !inTrash && (
                                <button type="button" onClick={() => { setRenameItem(item); setOpenMenuId(null); }} className={`w-full px-3 py-2 text-xs flex items-center gap-2 cursor-pointer ${p.hoverBg}`}>
                                  <FolderOpen size={13} /> Rename / Move
                                </button>
                              )}
                              {isAdmin && inTrash && (
                                <button type="button" onClick={() => { void handleRestoreItem(item); setOpenMenuId(null); }} className={`w-full px-3 py-2 text-xs flex items-center gap-2 cursor-pointer ${p.isMono ? '' : p.isLight ? 'text-emerald-700' : 'text-emerald-400'} ${p.hoverBg}`}>
                                  <RotateCcw size={13} /> Restore
                                </button>
                              )}
                              {isAdmin && !inTrash && (
                                <button type="button" onClick={() => { handleTrashOrDelete(item); setOpenMenuId(null); }} className={`w-full px-3 py-2 text-xs flex items-center gap-2 cursor-pointer ${p.isMono ? '' : p.isLight ? 'text-rose-700' : 'text-rose-400'} ${p.hoverBg}`}>
                                  <Trash2 size={13} /> Move to Trash
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Centered Icon Box */}
                      <div className="flex-1 flex flex-col items-center justify-center gap-2.5 min-h-0 px-1 py-2">
                        <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${p.panelAlt}`}>
                          {getFileIcon(item, isSecretScopeActive, p.isMono, p.isLight)}
                        </div>
                        <div className={`text-xs sm:text-[13px] font-semibold text-center line-clamp-2 leading-snug break-words w-full ${p.heading}`}>
                          {item.name}
                        </div>
                      </div>

                      {/* Footer Metadata */}
                      <div className={`pt-2 border-t flex items-center justify-between gap-2 text-[10px] sm:text-[11px] tabular-nums shrink-0 ${p.border} ${p.subtle}`}>
                        <span className="truncate">{formatBytes(item.sizeBytes)}</span>
                        <span className="shrink-0">{formatShortDate(inTrash ? (item.deletedAt || item.updatedAt) : item.updatedAt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className={`rounded-2xl border overflow-hidden vault-fade-up ${p.panel}`}>
                  {/* Mobile Stacked List (< md) — Zero overlapping columns */}
                  <div className={`md:hidden divide-y ${p.divider}`}>
                    {pagedItems.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => { recordUserActivity(false); setPreviewItem(item); }}
                        className={`p-3.5 space-y-2.5 cursor-pointer ${p.tableRowHover}`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${p.panelAlt}`}>
                            {getFileIcon(item, isSecretScopeActive, p.isMono, p.isLight)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className={`text-sm font-medium leading-snug break-words flex items-start gap-1.5 ${p.heading}`}>
                              <span className="line-clamp-2">{item.name}</span>
                              {item.encrypted && <ShieldCheck size={12} className={`shrink-0 mt-1 ${p.accentText}`} />}
                            </div>
                            <div className={`text-[11px] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums ${p.subtle}`}>
                              <span className="truncate max-w-[160px]">{inTrash ? (item.originalFolder || item.folder || '—') : (item.folder || '—')}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatBytes(item.sizeBytes)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatShortDate(inTrash ? (item.deletedAt || item.updatedAt) : item.updatedAt)}</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-end gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                          {inTrash ? (
                            isAdmin && (
                              <button type="button" onClick={() => void handleRestoreItem(item)} className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}>
                                <RotateCcw size={13} /> Restore
                              </button>
                            )
                          ) : (
                            <>
                              {canDownload && (
                                <button type="button" onClick={() => void handleDownloadItem(item)} title="Download" className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${p.secondaryBtn}`}>
                                  <Download size={14} />
                                </button>
                              )}
                              {isAdmin && item.fileType === 'text' && (
                                <button type="button" onClick={() => setEditorItem(item)} title="Edit" className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${p.secondaryBtn}`}>
                                  <Pencil size={14} />
                                </button>
                              )}
                              {isAdmin && (
                                <button type="button" onClick={() => setRenameItem(item)} title="Rename / Move" className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${p.secondaryBtn}`}>
                                  <FolderOpen size={14} />
                                </button>
                              )}
                              {isAdmin && (
                                <button type="button" onClick={() => handleTrashOrDelete(item)} title="Move to Trash" className={`w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer ${p.dangerTextBtn}`}>
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Tablet / Desktop Fixed-Layout Table (md+) — Guaranteed Zero Overlap */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full min-w-[700px] table-fixed text-left text-xs border-collapse">
                      <thead className={`border-b ${p.border} ${p.tableHeadBg}`}>
                        <tr>
                          <th className="w-[38%] py-3 px-4 font-semibold">Name</th>
                          <th className="w-[20%] py-3 px-3 font-semibold">{inTrash ? 'Original Folder' : 'Folder'}</th>
                          <th className="w-[11%] py-3 px-3 font-semibold">Size</th>
                          <th className="w-[15%] py-3 px-3 font-semibold">{inTrash ? 'Deleted' : 'Updated'}</th>
                          <th className="w-[16%] py-3 px-4 font-semibold text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${p.divider}`}>
                        {pagedItems.map((item) => (
                          <tr
                            key={item.id}
                            onClick={() => { recordUserActivity(false); setPreviewItem(item); }}
                            className={`transition-colors cursor-pointer ${p.tableRowHover}`}
                          >
                            <td className="py-3 px-4 overflow-hidden">
                              <div className="flex items-center gap-3 min-w-0">
                                {getFileIcon(item, isSecretScopeActive, p.isMono, p.isLight)}
                                <div className="min-w-0 flex-1">
                                  <div className={`text-sm font-medium flex items-center gap-1.5 min-w-0 ${p.heading}`}>
                                    <span className="truncate">{item.name}</span>
                                    {item.encrypted && <ShieldCheck size={12} className={`shrink-0 ${p.accentText}`} />}
                                  </div>
                                  <div className={`text-[11px] truncate ${p.subtle}`}>
                                    {item.description || getItemTypeLabel(item)}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className={`py-3 px-3 overflow-hidden ${p.muted}`}>
                              <span className="block truncate" title={inTrash ? (item.originalFolder || item.folder || '—') : (item.folder || '—')}>
                                {inTrash ? (item.originalFolder || item.folder || '—') : (item.folder || '—')}
                              </span>
                            </td>
                            <td className={`py-3 px-3 tabular-nums whitespace-nowrap ${p.muted}`}>
                              {formatBytes(item.sizeBytes)}
                            </td>
                            <td className={`py-3 px-3 tabular-nums whitespace-nowrap ${p.subtle}`}>
                              {formatShortDate(inTrash ? (item.deletedAt || item.updatedAt) : item.updatedAt)}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-1">
                                {inTrash ? (
                                  isAdmin && (
                                    <button type="button" onClick={() => void handleRestoreItem(item)} title="Restore" className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${p.isMono ? p.secondaryBtn : p.isLight ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200' : 'bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20 border border-emerald-400/25'}`}>
                                      <RotateCcw size={13} /> Restore
                                    </button>
                                  )
                                ) : (
                                  <>
                                    {canDownload && (
                                      <button type="button" onClick={() => void handleDownloadItem(item)} title="Download" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}>
                                        <Download size={14} />
                                      </button>
                                    )}
                                    {isAdmin && item.fileType === 'text' && (
                                      <button type="button" onClick={() => setEditorItem(item)} title="Edit" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}>
                                        <Pencil size={14} />
                                      </button>
                                    )}
                                    {isAdmin && (
                                      <button type="button" onClick={() => setRenameItem(item)} title="Rename / Move" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}>
                                        <FolderOpen size={14} />
                                      </button>
                                    )}
                                    {isAdmin && (
                                      <button type="button" onClick={() => handleTrashOrDelete(item)} title="Move to Trash" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.isMono ? '' : p.isLight ? 'hover:text-rose-700' : 'hover:text-rose-400'} ${p.hoverBg}`}>
                                        <Trash2 size={14} />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {hasMoreItems && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    className={`h-10 px-5 rounded-xl text-xs font-medium cursor-pointer tabular-nums ${p.secondaryBtn}`}
                  >
                    Load more ({filteredItems.length - visibleCount} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Modals */}
      {previewItem && (
        <ItemPreviewModal
          item={previewItem}
          currentTheme={currentTheme}
          isSecret={isSecretScopeActive}
          apiBase={currentApiBase}
          vaultToken={vaultToken}
          privateToken={isSecretScopeActive ? privateToken : undefined}
          allowDownload={canDownload}
          onClose={() => setPreviewItem(null)}
          onDownload={(it) => void handleDownloadItem(it)}
          onEdit={isAdmin ? (it) => { setPreviewItem(null); setEditorItem(it); } : undefined}
          onRenameMove={isAdmin ? (it) => { setPreviewItem(null); setRenameItem(it); } : undefined}
          onTrashOrDelete={isAdmin ? (it) => handleTrashOrDelete(it) : undefined}
          onRestore={isAdmin ? (it) => void handleRestoreItem(it) : undefined}
        />
      )}

      {elevateModalOpen && (
        <div
          className={`fixed inset-0 z-[130] flex items-center justify-center p-4 ${p.overlayBg}`}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setElevateModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className={`vault-modal-enter w-full max-w-md rounded-2xl border p-6 space-y-4 ${p.modalBg} ${p.monoFont}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className={`text-base font-semibold ${p.heading}`}>Administrator Access</h3>
                <p className={`text-xs mt-1 ${p.muted}`}>
                  Enter the Main Vault Administrator password to unlock uploads, editing, deletion, Secret Vault, and Admin settings.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setElevateModalOpen(false)}
                aria-label="Close modal"
                className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}
              >
                <X size={16} />
              </button>
            </div>
            {elevateError && (
              <div role="alert" className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${p.dangerBox}`}>
                <AlertCircle size={14} className="shrink-0" />
                <span>{elevateError}</span>
              </div>
            )}
            <form onSubmit={handleElevateToAdmin} className="space-y-3">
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
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setElevateModalOpen(false)}
                  className={`h-10 px-4 rounded-xl text-xs font-medium cursor-pointer ${p.secondaryBtn}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={elevating || !elevatePw.trim()}
                  className={`h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${p.primaryBtn}`}
                >
                  {elevating ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                  <span>{elevating ? 'Verifying...' : 'Elevate to Admin'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editorItem !== undefined && (
        <DocumentEditorModal
          initialItem={editorItem}
          currentTheme={currentTheme}
          folders={activeFoldersSource}
          defaultFolder={
            isSecretScopeActive
              ? activeSecretFolder !== 'ALL' ? activeSecretFolder : DEFAULT_SECRET_FOLDER
              : !isMainTrash && !isDashboard && !isLinksView && activeView !== 'ALL' ? activeView : DEFAULT_VAULT_FOLDER
          }
          isSecret={isSecretScopeActive}
          onSave={handleSaveDocument}
          onClose={() => setEditorItem(undefined)}
        />
      )}

      {uploadOpen && (
        <FileUploadModal
          folders={orderedFolders}
          currentTheme={currentTheme}
          defaultFolder={
            isSecretScopeActive
              ? activeSecretFolder !== 'ALL' ? activeSecretFolder : DEFAULT_SECRET_FOLDER
              : !isMainTrash && !isDashboard && !isLinksView && activeView !== 'ALL' ? activeView : DEFAULT_VAULT_FOLDER
          }
          apiBase={currentApiBase}
          vaultToken={vaultToken}
          privateToken={isSecretScopeActive ? privateToken : undefined}
          maxUploadMb={vaultSettings.maxUploadMb}
          defaultDuplicateMode={vaultSettings.defaultDuplicateMode}
          isSecret={isSecretScopeActive}
          onItemUploaded={(item, revision) => {
            if (isSecretScopeActive) {
              setSecretItems((prev) => upsertItemList(prev, item));
              if (typeof revision === 'number') {
                secretRevisionRef.current = revision;
                setSecretRevision(revision);
              }
              publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'private', action: 'upsert', item, timestamp: Date.now() });
            } else {
              setMainItems((prev) => upsertItemList(prev, item));
              if (typeof revision === 'number') {
                mainRevisionRef.current = revision;
                setMainRevision(revision);
              }
              publishVaultBroadcast({ sourceId: sourceIdRef.current, scope: 'vault', action: 'upsert', item, timestamp: Date.now() });
            }
          }}
          onClose={() => setUploadOpen(false)}
        />
      )}

      {renameItem && (
        <RenameMoveModal
          item={renameItem}
          currentTheme={currentTheme}
          folders={activeFoldersSource}
          isSecret={isSecretScopeActive}
          onSave={handleRenameMoveSave}
          onClose={() => setRenameItem(null)}
        />
      )}

      {folderModal.open && (
        <FolderFormModal
          initialFolder={folderModal.initial}
          currentTheme={currentTheme}
          defaultParentId={folderModal.parentId ?? null}
          folders={activeFoldersSource}
          isSecret={isSecretScopeActive}
          onSave={handleSaveFolder}
          onClose={() => setFolderModal({ open: false })}
        />
      )}

      {passwordModalMode && (
        <PasswordSettingsModal
          mode={passwordModalMode}
          currentTheme={currentTheme}
          onChangePassword={(cur, next) => handleChangePassword(passwordModalMode, cur, next)}
          onClose={() => setPasswordModalMode(null)}
        />
      )}

      {confirmState && (
        <ConfirmActionModal
          title={confirmState.title}
          currentTheme={currentTheme}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          tone={confirmState.tone}
          isSecret={isSecretScopeActive}
          isBusy={confirmBusy}
          onConfirm={() => {
            setConfirmBusy(true);
            void confirmState.action().finally(() => {
              setConfirmBusy(false);
              setConfirmState(null);
            });
          }}
          onClose={() => setConfirmState(null)}
        />
      )}

      {/* Toasts */}
      <div className="fixed bottom-4 right-4 z-[150] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto vault-fade-up px-4 py-3 rounded-xl border backdrop-blur-md flex items-center gap-2.5 text-xs font-medium ${
              t.type === 'success' ? p.toastSuccess : t.type === 'error' ? p.toastError : p.toastInfo
            }`}
          >
            {t.type === 'success' ? (
              <CheckCircle2 size={15} className={p.isMono ? 'shrink-0' : 'text-emerald-500 shrink-0'} />
            ) : t.type === 'error' ? (
              <AlertCircle size={15} className={p.isMono ? 'shrink-0' : 'text-rose-500 shrink-0'} />
            ) : (
              <ShieldCheck size={15} className={`${p.accentText} shrink-0`} />
            )}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default PixelFixVault;
