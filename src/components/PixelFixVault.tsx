import React, { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue } from 'react';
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
  X,
  FileCode,
  FolderOpen,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Clock,
  HardDrive,
  Copy,
  ChevronRight,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Check,
  Sparkles,
  Link as LinkIcon,
  Filter,
  Grid,
  List,
  File,
  Layers,
  Activity,
  Folder,
  FolderPlus,
  Tag,
  Share2,
  Wifi,
  WifiOff,
  CornerDownRight,
  ArrowRight,
  ArrowLeft,
  BookOpen,
  Terminal,
  Cpu,
  Laptop,
  Globe,
  Sliders,
  Bold,
  Italic,
  Code,
  Heading1,
  Heading2,
  ListOrdered
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  KNOWLEDGE_BASE_FOLDERS,
  INITIAL_TECHNICAL_LINKS,
  VaultLinkItem
} from '../data/vaultKnowledgeBase';

export interface VaultLink {
  title: string;
  url: string;
  status?: 'valid' | 'invalid' | 'warning';
}

export interface VaultFolder {
  id: string;
  name: string;
  color?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface VaultItem {
  id: string;
  name: string;
  description: string;
  category: string;
  fileType: 'text' | 'pdf' | 'doc' | 'docx' | 'xls' | 'xlsx' | 'zip' | 'jpg' | 'jpeg' | 'png' | 'webp' | 'other';
  originalFileName?: string;
  storedFileName?: string;
  mimeType?: string;
  content?: string;
  links?: VaultLink[];
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  folder?: string;
  fileDataUrl?: string;
  isProtected?: boolean;
}

const isSafeExternalUrl = (url?: string): boolean => {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const VAULT_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
const PRIVATE_FOLDER_KEY = '__PRIVATE_FOLDER__';
const PRIVATE_FOLDER_LABEL = 'Private Folder';
const DEFAULT_PRIVATE_SUBFOLDER = 'General Private';

const sanitizePasswordInput = (raw: string): string =>
  raw
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .replace(/\u00A0/g, ' ')
    .normalize('NFC')
    .trim();

const formatCountdown = (totalSeconds: number): string => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const upsertItemList = (list: VaultItem[], incoming: VaultItem): VaultItem[] => {
  const idx = list.findIndex((it) => it.id === incoming.id);
  if (idx === -1) {
    return [incoming, ...list];
  }
  const next = [...list];
  next[idx] = incoming;
  return next;
};

const INVALID_PASSWORD_TEXT = 'Incorrect Password. Please Try Again.';

const parseVaultResponse = async (
  res: Response
): Promise<{ data: any | null; isHtml: boolean; isCookieRedirect: boolean; isWarmup: boolean; rawSnippet: string }> => {
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return {
        data: JSON.parse(trimmed),
        isHtml: false,
        isCookieRedirect: false,
        isWarmup: false,
        rawSnippet: ''
      };
    } catch {
      // Fall through to non-JSON classification
    }
  }
  const lower = trimmed.toLowerCase();
  const urlLower = (res.url || '').toLowerCase();
  const isCookieRedirect =
    res.redirected ||
    urlLower.includes('__cookie_check') ||
    urlLower.includes('accounts.google.com') ||
    lower.includes('__cookie_check') ||
    lower.includes('_aistudio-iframe') ||
    lower.includes('accounts.google.com');
  const isWarmup =
    res.status === 502 ||
    res.status === 503 ||
    res.status === 504 ||
    res.status === 520 ||
    res.status === 522 ||
    res.status === 524 ||
    lower.includes('warmup') ||
    lower.includes('bad gateway') ||
    lower.includes('service unavailable');
  const isHtml = lower.startsWith('<!doctype') || lower.startsWith('<html') || lower.includes('<head');
  return { data: null, isHtml, isCookieRedirect, isWarmup, rawSnippet: trimmed.slice(0, 120) };
};

const safeVaultFetch = async (
  url: string,
  init: RequestInit,
  retryWarmup = true
): Promise<{
  res: Response;
  data: any | null;
  isHtml: boolean;
  isCookieRedirect: boolean;
  isWarmup: boolean;
  rawSnippet: string;
}> => {
  const attemptDelays = retryWarmup ? [0, 750, 1600] : [0];
  let lastError: any = null;
  let lastResult: {
    res: Response;
    data: any | null;
    isHtml: boolean;
    isCookieRedirect: boolean;
    isWarmup: boolean;
    rawSnippet: string;
  } | null = null;

  for (let i = 0; i < attemptDelays.length; i++) {
    if (attemptDelays[i] > 0) {
      await new Promise((resolve) => setTimeout(resolve, attemptDelays[i]));
    }
    const creds: RequestCredentials = i === 1 ? 'same-origin' : 'include';
    const requestInit: RequestInit = {
      credentials: creds,
      cache: 'no-store',
      ...init
    };
    try {
      const res = await fetch(url, requestInit);
      const parsed = await parseVaultResponse(res);
      lastResult = { res, ...parsed };
      if (parsed.data || (!parsed.isWarmup && res.status < 500)) {
        return lastResult;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      lastError = err;
    }
  }

  if (lastResult) return lastResult;
  throw lastError || new Error('Network error');
};

interface PixelFixVaultProps {
  isOpen: boolean;
  onClose: () => void;
  currentTheme?: string;
  isFullScreenPage?: boolean;
  onBackToWebsite?: () => void;
  onSessionTimeout?: () => void;
  isEmbeddedTab?: boolean;
}

export const PixelFixVault: React.FC<PixelFixVaultProps> = ({
  isOpen,
  onClose,
  currentTheme = 'dark',
  isFullScreenPage = true,
  onBackToWebsite,
  onSessionTimeout,
  isEmbeddedTab = false
}) => {
  // Strict In-Memory Session Token State (never persisted in localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  // Stabilize parent callback references so parent re-renders never tear down active SSE streams or timers
  const onCloseRef = useRef(onClose);
  const onBackToWebsiteRef = useRef(onBackToWebsite);
  const onSessionTimeoutRef = useRef(onSessionTimeout);
  useEffect(() => {
    onCloseRef.current = onClose;
    onBackToWebsiteRef.current = onBackToWebsite;
    onSessionTimeoutRef.current = onSessionTimeout;
  }, [onClose, onBackToWebsite, onSessionTimeout]);

  // Fast-path refs for zero-roundtrip hydration, revision tracking, and immediate SSE stream ticket handoff
  const initialVaultTicketRef = useRef<string | null>(null);
  const initialPrivateTicketRef = useRef<string | null>(null);
  const skipNextVaultFetchRef = useRef<boolean>(false);
  const skipNextPrivateFetchRef = useRef<boolean>(false);
  const vaultRevisionRef = useRef<number>(0);
  const privateRevisionRef = useRef<number>(0);

  const tokenRef = useRef<string | null>(null);
  const itemsCountRef = useRef<number>(0);
  const privateItemsCountRef = useRef<number>(0);

  const [passwordInput, setPasswordInput] = useState<string>('');
  const [confirmSetupPasswordInput, setConfirmSetupPasswordInput] = useState<string>('');
  const [authInitialized, setAuthInitialized] = useState<boolean>(true);
  const [privateAuthInitialized, setPrivateAuthInitialized] = useState<boolean>(true);
  const [adminResetAvailable, setAdminResetAvailable] = useState<boolean>(false);
  const [showVaultAdminReset, setShowVaultAdminReset] = useState<boolean>(false);
  const [showPrivateAdminReset, setShowPrivateAdminReset] = useState<boolean>(false);
  const [resetAdminKeyInput, setResetAdminKeyInput] = useState<string>('');
  const [resetNewPwInput, setResetNewPwInput] = useState<string>('');
  const [resetConfirmPwInput, setResetConfirmPwInput] = useState<string>('');
  const [isResettingPw, setIsResettingPw] = useState<boolean>(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const vaultPasswordInputRef = useRef<HTMLInputElement | null>(null);
  const privatePasswordInputRef = useRef<HTMLInputElement | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isLoadingItems, setIsLoadingItems] = useState<boolean>(false);

  // Strict In-Memory Private Folder Session Token State (independent password, never persisted)
  const [privateToken, setPrivateToken] = useState<string | null>(null);
  const privateTokenRef = useRef<string | null>(null);
  const [privateItems, setPrivateItems] = useState<VaultItem[]>([]);
  const [privateFolders, setPrivateFolders] = useState<VaultFolder[]>([
    { id: 'pf_general', name: DEFAULT_PRIVATE_SUBFOLDER, color: '#F43F5E' }
  ]);
  const [selectedPrivateSubFolder, setSelectedPrivateSubFolder] = useState<string>('All');
  const [privateSyncStatus, setPrivateSyncStatus] = useState<'connected' | 'reconnecting' | 'offline'>('offline');
  const [isLoadingPrivateItems, setIsLoadingPrivateItems] = useState<boolean>(false);
  const [privatePasswordInput, setPrivatePasswordInput] = useState<string>('');
  const [confirmPrivateSetupInput, setConfirmPrivateSetupInput] = useState<string>('');
  const [privateAuthError, setPrivateAuthError] = useState<string | null>(null);
  const [isPrivateAuthenticating, setIsPrivateAuthenticating] = useState<boolean>(false);
  const [showPrivatePassword, setShowPrivatePassword] = useState<boolean>(false);
  const [privateSearchQuery, setPrivateSearchQuery] = useState<string>('');
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);

  // Live Digital Session Countdown Clock (wall-clock deadline synchronized with server)
  const vaultDeadlineRef = useRef<number>(0);
  const lastPingSentRef = useRef<number>(0);
  const isPingingRef = useRef<boolean>(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));

  // Query non-sensitive Vault auth initialization status on mount (never exposes secrets, safe JSON parse)
  useEffect(() => {
    let active = true;
    safeVaultFetch('/api/vault/auth-status', { method: 'GET' }, false)
      .then(({ res, data }) => {
        if (!active || !res.ok || !data?.success) return;
        setAuthInitialized(Boolean(data.initialized));
        setPrivateAuthInitialized(Boolean(data.privateInitialized));
        setAdminResetAvailable(Boolean(data.adminResetAvailable));
      })
      .catch(() => {
        // Default to standard unlock form on transient network errors
      });
    return () => {
      active = false;
    };
  }, []);

  // Private Folder Change Password State (accessible ONLY inside authenticated Private Folder)
  const [currentPrivatePwInput, setCurrentPrivatePwInput] = useState('');
  const [newPrivatePwInput, setNewPrivatePwInput] = useState('');
  const [confirmPrivatePwInput, setConfirmPrivatePwInput] = useState('');
  const [isChangingPrivatePw, setIsChangingPrivatePw] = useState(false);
  const [privatePwChangeStatus, setPrivatePwChangeStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Clear any legacy stored tokens on mount, and auto-lock server sessions on unmount
  useEffect(() => {
    try {
      sessionStorage.removeItem('pixelfix_vault_token');
    } catch {}
    return () => {
      const activeToken = tokenRef.current;
      const activePrivateToken = privateTokenRef.current;
      if (activeToken && activePrivateToken) {
        try {
          fetch('/api/vault/private-folder/lock', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeToken}`,
              'x-private-folder-token': activePrivateToken
            },
            body: JSON.stringify({ privateToken: activePrivateToken }),
            keepalive: true
          }).catch(() => {});
        } catch {}
      }
      if (activeToken) {
        try {
          fetch('/api/vault/lock', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeToken}`
            },
            body: JSON.stringify({ token: activeToken }),
            keepalive: true
          }).catch(() => {});
        } catch {}
      }
    };
  }, []);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  useEffect(() => {
    privateTokenRef.current = privateToken;
  }, [privateToken]);

  const isUnlocked = Boolean(token);
  const canEditAndUpload = isUnlocked;

  // Real-Time Data States (Strictly empty until password authenticated)
  const [items, setItems] = useState<VaultItem[]>([]);
  const [folders, setFolders] = useState<VaultFolder[]>(() => [...KNOWLEDGE_BASE_FOLDERS]);
  const [technicalLinks, setTechnicalLinks] = useState<VaultLinkItem[]>([]);
  const [syncStatus, setSyncStatus] = useState<'connected' | 'connecting' | 'offline' | 'syncing'>('offline');
  const [lastSyncTime, setLastSyncTime] = useState<string>('Just now');

  useEffect(() => {
    itemsCountRef.current = items.length;
  }, [items.length]);

  useEffect(() => {
    privateItemsCountRef.current = privateItems.length;
  }, [privateItems.length]);

  // Navigation & View Mode
  const [activeTab, setActiveTab] = useState<'files' | 'links' | 'kb'>('files');
  const [selectedFolder, setSelectedFolder] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Modals & Action States
  const [activeModal, setActiveModal] = useState<
    'none' | 'auth_vault' | 'create_text' | 'edit_text' | 'upload_file' | 'view_item' | 'change_password' | 'change_private_password' | 'create_folder' | 'rename_folder' | 'rename_item' | 'create_link' | 'delete_confirm'
  >('none');
  const [selectedItem, setSelectedItem] = useState<VaultItem | null>(null);
  const [itemToDelete, setItemToDelete] = useState<VaultItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Rename modal state
  const [itemToRename, setItemToRename] = useState<VaultItem | null>(null);
  const [renameInputValue, setRenameInputValue] = useState('');

  // Folder creation & rename
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState('#FF5500');
  const [folderToRename, setFolderToRename] = useState<VaultFolder | null>(null);
  const [renameFolderName, setRenameFolderName] = useState('');

  // Text Document Editor State
  const [docName, setDocName] = useState('');
  const [docDescription, setDocDescription] = useState('');
  const [docCategory, setDocCategory] = useState('Operating Systems');
  const [docFolder, setDocFolder] = useState('01 – Windows');
  const [docContent, setDocContent] = useState('');
  const [docIsProtected, setDocIsProtected] = useState(false);
  const [docLinks, setDocLinks] = useState<VaultLink[]>([]);
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [linkInputError, setLinkInputError] = useState<string | null>(null);
  const [editingLinkIndex, setEditingLinkIndex] = useState<number | null>(null);

  // Auto-Save Drafts Protection State
  const [draftStatus, setDraftStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [draftTime, setDraftTime] = useState<string | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<any | null>(null);
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const currentEditingDocIdRef = useRef<string | null>(null);

  // File Upload Form & Pipeline State (Select → Upload → Progress → Validate → Save → Success)
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadCategory, setUploadCategory] = useState('Drivers & Hardware');
  const [uploadFolder, setUploadFolder] = useState('03 – Drivers');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState<'select' | 'upload' | 'progress' | 'validate' | 'save' | 'success'>('select');
  const [uploadStatusText, setUploadStatusText] = useState('Ready for upload');
  const [lastUploadedItem, setLastUploadedItem] = useState<VaultItem | null>(null);

  // Change Password State
  const [currentPwInput, setCurrentPwInput] = useState('');
  const [newPwInput, setNewPwInput] = useState('');
  const [confirmPwInput, setConfirmPwInput] = useState('');
  const [isChangingPw, setIsChangingPw] = useState(false);
  const [pwChangeStatus, setPwChangeStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Toast / Feedback State
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  }, []);

  const isPrivateFolderSelected = selectedFolder === PRIVATE_FOLDER_KEY;
  const isPrivateFolderUnlocked = Boolean(token && privateToken);

  // Helper Headers for Server Requests (strictly Bearer session token from freshest ref)
  const getAuthHeaders = useCallback(() => {
    const activeToken = tokenRef.current || token;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (activeToken) {
      headers['Authorization'] = `Bearer ${activeToken}`;
    }
    return headers;
  }, [token]);

  // Helper Headers for Private Folder Requests (strictly dual-token authenticated from freshest refs)
  const getPrivateAuthHeaders = useCallback(() => {
    const activeToken = tokenRef.current || token;
    const activePrivateToken = privateTokenRef.current || privateToken;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (activeToken) {
      headers['Authorization'] = `Bearer ${activeToken}`;
    }
    if (activePrivateToken) {
      headers['x-private-folder-token'] = activePrivateToken;
    }
    return headers;
  }, [token, privateToken]);

  // Lock Private Folder and revoke its server session token immediately
  const lockPrivateFolder = useCallback((silent = false) => {
    const activeVaultToken = tokenRef.current;
    const activePrivateToken = privateTokenRef.current;
    privateTokenRef.current = null;
    if (activeVaultToken && activePrivateToken) {
      try {
        fetch('/api/vault/private-folder/lock', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeVaultToken}`,
            'x-private-folder-token': activePrivateToken
          },
          body: JSON.stringify({ privateToken: activePrivateToken }),
          keepalive: true
        }).catch(() => {});
      } catch {}
    }
    setPrivateToken(null);
    setPrivateItems([]);
    setPrivateFolders([{ id: 'pf_general', name: DEFAULT_PRIVATE_SUBFOLDER, color: '#F43F5E' }]);
    setSelectedPrivateSubFolder('All');
    setPrivateSyncStatus('offline');
    setPrivatePasswordInput('');
    setPrivateAuthError(null);
    setPrivateSearchQuery('');
    setCurrentPrivatePwInput('');
    setNewPrivatePwInput('');
    setConfirmPrivatePwInput('');
    setPrivatePwChangeStatus(null);
    setSelectedItem((prev) => (prev && prev.id.startsWith('private_') ? null : prev));
    setActiveModal((prev) => (prev === 'change_private_password' ? 'none' : prev));
    if (!silent) {
      showToast('Private Folder locked.');
    }
  }, [showToast]);

  // Helper to switch to a regular folder / tab (always locks Private Folder on exit)
  const handleSelectRegularFolder = useCallback((folderName: string) => {
    if (privateTokenRef.current) {
      lockPrivateFolder(true);
    }
    setActiveTab('files');
    setSelectedFolder(folderName);
  }, [lockPrivateFolder]);

  // Fetch Private Folder items & sub-folders strictly when BOTH Vault & Private Folder are authenticated
  const fetchPrivateState = useCallback(async (showSpinner = false, deltaOnly = false): Promise<boolean> => {
    const vTok = tokenRef.current;
    const pTok = privateTokenRef.current;
    if (!vTok || !pTok) return false;
    if (showSpinner) setIsLoadingPrivateItems(true);
    try {
      // Never request a revision-only delta if local items are empty
      const shouldUseDelta = deltaOnly && privateRevisionRef.current > 0 && privateItemsCountRef.current > 0;
      const qs = shouldUseDelta ? `?since=${privateRevisionRef.current}` : '';
      const { res, data } = await safeVaultFetch(`/api/vault/private-folder/items${qs}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${vTok}`,
          'x-private-folder-token': pTok
        }
      });

      if (res.status === 401 && (data?.code === 'PRIVATE_FOLDER_LOCKED' || data?.code === 'VAULT_AUTH_REQUIRED')) {
        lockPrivateFolder(true);
        setPrivateAuthError('Private Folder session expired. Please enter your password again.');
        return false;
      }

      if (!res.ok || !data || !data.success) return false;

      if (typeof data.revision === 'number') {
        privateRevisionRef.current = data.revision;
      }
      setPrivateSyncStatus('connected');

      if (!data.unchanged && Array.isArray(data.items)) {
        privateItemsCountRef.current = data.items.length;
        setPrivateItems(data.items);
        if (Array.isArray(data.folders) && data.folders.length > 0) {
          setPrivateFolders(data.folders);
        }
        setSelectedItem((prev) => {
          if (!prev || !prev.id.startsWith('private_')) return prev;
          const updated = data.items.find((it: VaultItem) => it.id === prev.id);
          return updated || null;
        });
        setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      }
      return true;
    } catch (err) {
      console.warn('Private Folder items load notice:', err);
      return false;
    } finally {
      if (showSpinner) setIsLoadingPrivateItems(false);
    }
  }, [lockPrivateFolder]);

  useEffect(() => {
    if (!token || !privateToken || !isPrivateFolderSelected) {
      if (!privateToken) {
        privateItemsCountRef.current = 0;
        setPrivateItems([]);
      }
      setIsLoadingPrivateItems(false);
      return;
    }

    if (skipNextPrivateFetchRef.current && privateItemsCountRef.current > 0) {
      skipNextPrivateFetchRef.current = false;
      setIsLoadingPrivateItems(false);
      return;
    }
    skipNextPrivateFetchRef.current = false;

    void fetchPrivateState(true, false);
  }, [token, privateToken, isPrivateFolderSelected, fetchPrivateState]);

  // Load authenticated blob preview for uploaded image files inside view_item modal
  useEffect(() => {
    if (
      activeModal !== 'view_item' ||
      !selectedItem ||
      !token ||
      selectedItem.fileDataUrl ||
      !selectedItem.fileType.match(/jpg|jpeg|png|webp|gif|svg/i)
    ) {
      setPreviewBlobUrl(null);
      return;
    }

    const isPrivateItem = selectedItem.id.startsWith('private_') || isPrivateFolderSelected;
    if (isPrivateItem && !privateToken) {
      setPreviewBlobUrl(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    const loadPreview = async () => {
      try {
        const endpoint = isPrivateItem
          ? `/api/vault/private-folder/download/${encodeURIComponent(selectedItem.id)}`
          : `/api/vault/download/${encodeURIComponent(selectedItem.id)}`;
        const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (isPrivateItem && privateToken) {
          headers['x-private-folder-token'] = privateToken;
        }
        const res = await fetch(endpoint, { credentials: 'include', cache: 'no-store', headers });
        if (!res.ok || cancelled) return;
        const blob = await res.blob();
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setPreviewBlobUrl(createdUrl);
      } catch {
        // Fallback to download card
      }
    };

    loadPreview();
    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
      setPreviewBlobUrl(null);
    };
  }, [activeModal, selectedItem, token, privateToken, isPrivateFolderSelected]);

  // Authenticate Private Folder (Independent Server-Side Verification + Zero-Latency Hydration)
  const handleUnlockPrivateFolder = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const activeVaultToken = tokenRef.current || token;
    if (!activeVaultToken) {
      setPrivateAuthError('Please unlock the Vault first.');
      return;
    }
    const rawPrivateInput = privatePasswordInput || privatePasswordInputRef.current?.value || '';
    const effectivePassword = sanitizePasswordInput(rawPrivateInput);
    if (!effectivePassword) {
      setPrivateAuthError('Please enter the Private Folder password.');
      return;
    }
    if (!privateAuthInitialized) {
      if (effectivePassword.length < 8) {
        setPrivateAuthError('Private Folder password must be at least 8 characters.');
        return;
      }
      if (effectivePassword !== sanitizePasswordInput(confirmPrivateSetupInput)) {
        setPrivateAuthError('Passwords do not match.');
        return;
      }
    }

    setIsPrivateAuthenticating(true);
    setPrivateAuthError(null);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    try {
      const endpoint = privateAuthInitialized
        ? '/api/vault/private-folder/auth'
        : '/api/vault/private-folder/setup-password';

      const { res, data: parsedData, isCookieRedirect, isWarmup, isHtml } = await safeVaultFetch(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokenRef.current || activeVaultToken}`
          },
          body: JSON.stringify({ password: effectivePassword }),
          signal: controller.signal
        },
        true
      );

      clearTimeout(timeoutId);

      if (!parsedData) {
        if (isCookieRedirect) {
          setPrivateAuthError('Your browser session needs a quick refresh. Please reload the page and unlock again.');
          return;
        }
        if (res.status === 403 || res.status === 401) {
          setPrivateAuthError(INVALID_PASSWORD_TEXT);
          return;
        }
        if (isWarmup) {
          setPrivateAuthError('The Vault server is restarting. Please wait a couple of seconds and click Unlock again.');
          return;
        }
        if (res.status === 404 || res.status === 405 || (res.ok && isHtml)) {
          setPrivateAuthError(`Vault API server is not responding on this host (HTTP ${res.status}). Please refresh or open the live server URL.`);
          return;
        }
        if (res.status >= 500) {
          setPrivateAuthError(`The Vault server encountered a temporary error (HTTP ${res.status}). Please try again.`);
          return;
        }
        throw new Error(`Unexpected server response (${res.status})`);
      }

      const data = parsedData;
      if ((res.status === 428 || res.status === 503) && data.code === 'PRIVATE_FOLDER_UNINITIALIZED') {
        setPrivateAuthInitialized(false);
        setPrivateAuthError('Private Folder password is not initialized yet. Please set a new password below.');
        return;
      }

      if (res.status === 401 && data.code === 'VAULT_AUTH_REQUIRED') {
        tokenRef.current = null;
        privateTokenRef.current = null;
        itemsCountRef.current = 0;
        privateItemsCountRef.current = 0;
        setToken(null);
        setItems([]);
        setPrivateToken(null);
        setPrivateItems([]);
        setAuthError('Your Vault session expired. Please unlock the Vault again.');
        return;
      }

      if (!res.ok || !data.success || !data.privateToken) {
        if (res.status === 401 || res.status === 403 || data.code === 'INVALID_PRIVATE_PASSWORD') {
          setPrivateAuthError(INVALID_PASSWORD_TEXT);
        } else {
          setPrivateAuthError(data.error || INVALID_PASSWORD_TEXT);
        }
        return;
      }

      setPrivateAuthInitialized(true);
      privateTokenRef.current = data.privateToken;
      if (typeof data.streamTicket === 'string' && data.streamTicket) {
        initialPrivateTicketRef.current = data.streamTicket;
      }
      if (typeof data.revision === 'number') {
        privateRevisionRef.current = data.revision;
      }
      if (Array.isArray(data.items)) {
        privateItemsCountRef.current = data.items.length;
        setPrivateItems(data.items);
        if (Array.isArray(data.folders) && data.folders.length > 0) {
          setPrivateFolders(data.folders);
        }
        skipNextPrivateFetchRef.current = data.items.length > 0;
        setPrivateSyncStatus('connected');
        setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      } else {
        skipNextPrivateFetchRef.current = false;
      }

      setPrivateToken(data.privateToken);
      setPrivatePasswordInput('');
      setConfirmPrivateSetupInput('');
      setPrivateAuthError(null);
      setShowPrivatePassword(false);
      setSelectedPrivateSubFolder('All');
      const ttlMs = typeof data.expiresIn === 'number' && data.expiresIn > 0 ? data.expiresIn * 1000 : VAULT_INACTIVITY_TIMEOUT_MS;
      vaultDeadlineRef.current = Date.now() + ttlMs;
      setRemainingSeconds(Math.ceil(ttlMs / 1000));
      showToast('Private Folder unlocked — Live Sync active.');
    } catch (err: any) {
      clearTimeout(timeoutId);
      console.warn('[Private Folder Auth] Verification error:', err);
      if (err?.name === 'AbortError') {
        setPrivateAuthError('Server took too long to respond. Please try unlocking again.');
      } else {
        setPrivateAuthError('Connection issue while verifying Private Folder password. Please try again.');
      }
    } finally {
      setIsPrivateAuthenticating(false);
    }
  };

  // Change Private Folder Password (Strictly allowed ONLY inside authenticated Private Folder)
  const handleChangePrivatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !privateToken || !isPrivateFolderSelected) {
      setPrivatePwChangeStatus({ type: 'error', text: 'Private Folder must be unlocked first.' });
      return;
    }
    if (!currentPrivatePwInput) {
      setPrivatePwChangeStatus({ type: 'error', text: 'Current Private Folder password is required.' });
      return;
    }
    if (!newPrivatePwInput || newPrivatePwInput.trim().length < 8) {
      setPrivatePwChangeStatus({ type: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPrivatePwInput !== confirmPrivatePwInput) {
      setPrivatePwChangeStatus({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setIsChangingPrivatePw(true);
    setPrivatePwChangeStatus(null);

    try {
      const res = await fetch('/api/vault/private-folder/change-password', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: getPrivateAuthHeaders(),
        body: JSON.stringify({
          currentPassword: currentPrivatePwInput,
          newPassword: newPrivatePwInput
        })
      });

      const { data } = await parseVaultResponse(res);
      if (!data) {
        setPrivatePwChangeStatus({
          type: 'error',
          text: res.status === 401 || res.status === 403
            ? 'Current Private Folder password is incorrect.'
            : 'Unexpected response while updating password. Please try again.'
        });
        return;
      }
      if (!res.ok || !data.success) {
        setPrivatePwChangeStatus({ type: 'error', text: data.error || 'Failed to update Private Folder password.' });
        return;
      }

      setPrivatePwChangeStatus({ type: 'success', text: 'Private Folder password updated! Re-locking Private Folder...' });
      showToast('Private Folder password changed securely. Please unlock with your new password.');
      setTimeout(() => {
        setActiveModal('none');
        lockPrivateFolder(true);
      }, 1200);
    } catch {
      setPrivatePwChangeStatus({ type: 'error', text: 'Server error while updating Private Folder password.' });
    } finally {
      setIsChangingPrivatePw(false);
    }
  };

  // Fetch Main Vault items & server-persisted folders strictly when authenticated (supports lightweight delta sync)
  const fetchVaultState = useCallback(async (showSpinner = false, deltaOnly = false): Promise<boolean> => {
    const activeToken = tokenRef.current;
    if (!activeToken) return false;
    if (showSpinner) {
      setIsLoadingItems(true);
    }
    try {
      // Never request a revision-only delta if local items are empty
      const shouldUseDelta = deltaOnly && vaultRevisionRef.current > 0 && itemsCountRef.current > 0;
      const qs = shouldUseDelta ? `?since=${vaultRevisionRef.current}` : '';
      const { res, data } = await safeVaultFetch(`/api/vault/items${qs}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`
        }
      });

      if (res.status === 401 && data?.code === 'VAULT_AUTH_REQUIRED') {
        tokenRef.current = null;
        itemsCountRef.current = 0;
        setToken(null);
        setItems([]);
        setTechnicalLinks([]);
        setAuthError('Your Vault session expired. Please enter the password again.');
        return false;
      }

      if (!res.ok || !data || !data.success) return false;

      if (typeof data.revision === 'number') {
        vaultRevisionRef.current = data.revision;
      }
      setSyncStatus('connected');

      if (!data.unchanged && Array.isArray(data.items)) {
        itemsCountRef.current = data.items.length;
        setItems(data.items);
        if (Array.isArray(data.folders) && data.folders.length > 0) {
          setFolders(data.folders);
        }
        setSelectedItem((prev) => {
          if (!prev || prev.id.startsWith('private_')) return prev;
          const updated = data.items.find((it: VaultItem) => it.id === prev.id);
          return updated || null;
        });
        setTechnicalLinks(INITIAL_TECHNICAL_LINKS);
        setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      }
      return true;
    } catch (err) {
      console.warn('Authorized vault items load notice:', err);
      return false;
    } finally {
      if (showSpinner) setIsLoadingItems(false);
    }
  }, []);

  useEffect(() => {
    if (!token) {
      itemsCountRef.current = 0;
      setItems([]);
      setTechnicalLinks([]);
      setIsLoadingItems(false);
      return;
    }
    if (skipNextVaultFetchRef.current && itemsCountRef.current > 0) {
      skipNextVaultFetchRef.current = false;
      setIsLoadingItems(false);
      return;
    }
    skipNextVaultFetchRef.current = false;
    void fetchVaultState(true, false);
  }, [token, fetchVaultState]);

  // Strict Server-Side Password Authentication (with instant payload hydration & first-run setup support)
  const handleAuthenticate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const rawInput = passwordInput || vaultPasswordInputRef.current?.value || '';
    const effectivePassword = sanitizePasswordInput(rawInput);
    if (!effectivePassword) {
      setAuthError('Please enter your Vault password.');
      return;
    }
    if (!authInitialized) {
      if (effectivePassword.length < 8) {
        setAuthError('Password must be at least 8 characters long.');
        return;
      }
      if (effectivePassword !== sanitizePasswordInput(confirmSetupPasswordInput)) {
        setAuthError('Passwords do not match.');
        return;
      }
    }

    setIsAuthenticating(true);
    setAuthError(null);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    try {
      const endpoint = authInitialized ? '/api/vault/auth' : '/api/vault/setup-password';

      const { res, data: parsedData, isCookieRedirect, isWarmup, isHtml } = await safeVaultFetch(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: effectivePassword }),
          signal: controller.signal
        },
        true
      );

      clearTimeout(timeoutId);

      if (!parsedData) {
        if (isCookieRedirect) {
          setAuthError('Your browser session needs a quick refresh. Please reload the page and unlock again.');
          return;
        }
        if (res.status === 403 || res.status === 401) {
          setAuthError(INVALID_PASSWORD_TEXT);
          return;
        }
        if (isWarmup) {
          setAuthError('The Vault server is restarting. Please wait a couple of seconds and click Unlock again.');
          return;
        }
        if (res.status === 404 || res.status === 405 || (res.ok && isHtml)) {
          setAuthError(`Vault API server is not responding on this host (HTTP ${res.status}). Please refresh or open the live server URL.`);
          return;
        }
        if (res.status >= 500) {
          setAuthError(`The Vault server encountered a temporary error (HTTP ${res.status}). Please try again.`);
          return;
        }
        throw new Error(`Unexpected server response (${res.status})`);
      }

      const data = parsedData;
      if ((res.status === 428 || res.status === 503) && data.code === 'VAULT_UNINITIALIZED') {
        setAuthInitialized(false);
        setAuthError('Vault password is not initialized yet. Please create a Vault password below.');
        return;
      }

      if (!res.ok || !data.success || !data.token) {
        if (res.status === 401 || res.status === 403 || data.code === 'INVALID_VAULT_PASSWORD') {
          setAuthError(INVALID_PASSWORD_TEXT);
        } else {
          setAuthError(data.error || INVALID_PASSWORD_TEXT);
        }
        return;
      }

      setAuthInitialized(true);
      tokenRef.current = data.token;
      if (typeof data.streamTicket === 'string' && data.streamTicket) {
        initialVaultTicketRef.current = data.streamTicket;
      }
      if (typeof data.revision === 'number') {
        vaultRevisionRef.current = data.revision;
      }
      if (Array.isArray(data.items)) {
        itemsCountRef.current = data.items.length;
        setItems(data.items);
        if (Array.isArray(data.folders) && data.folders.length > 0) {
          setFolders(data.folders);
        }
        setTechnicalLinks(INITIAL_TECHNICAL_LINKS);
        skipNextVaultFetchRef.current = data.items.length > 0;
        setIsLoadingItems(false);
        setSyncStatus('connected');
        setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      } else {
        skipNextVaultFetchRef.current = false;
        setSyncStatus('connecting');
      }

      const ttlMs = typeof data.expiresIn === 'number' && data.expiresIn > 0 ? data.expiresIn * 1000 : VAULT_INACTIVITY_TIMEOUT_MS;
      vaultDeadlineRef.current = Date.now() + ttlMs;
      lastPingSentRef.current = Date.now();
      setRemainingSeconds(Math.ceil(ttlMs / 1000));
      setToken(data.token);
      setPasswordInput('');
      setConfirmSetupPasswordInput('');
      setAuthError(null);
      setActiveModal('none');
      showToast('Vault unlocked securely.');
    } catch (err: any) {
      clearTimeout(timeoutId);
      console.warn('[Vault Auth] Verification error:', err);
      if (err?.name === 'AbortError') {
        setAuthError('The server took too long to respond. Please try unlocking again.');
      } else {
        setAuthError('Unable to reach the Vault authentication server. Please check your connection and try again.');
      }
    } finally {
      setIsAuthenticating(false);
    }
  };

  // Secure Server-Verified Admin Password Reset (uses server ADMIN_KEY, never touches Vault files)
  const handleAdminResetPassword = async (target: 'vault' | 'private', e: React.FormEvent) => {
    e.preventDefault();
    const cleanAdminKey = sanitizePasswordInput(resetAdminKeyInput);
    const cleanNewPw = sanitizePasswordInput(resetNewPwInput);
    const cleanConfirmPw = sanitizePasswordInput(resetConfirmPwInput);

    if (!cleanAdminKey) {
      setResetError('Please enter your Admin Key.');
      return;
    }
    if (cleanNewPw.length < 8) {
      setResetError('New password must be at least 8 characters long.');
      return;
    }
    if (cleanNewPw !== cleanConfirmPw) {
      setResetError('New passwords do not match.');
      return;
    }

    setIsResettingPw(true);
    setResetError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (target === 'private' && tokenRef.current) {
        headers.Authorization = `Bearer ${tokenRef.current}`;
      }
      const { res, data } = await safeVaultFetch(
        '/api/vault/admin-reset-password',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            adminKey: cleanAdminKey,
            target,
            newPassword: cleanNewPw
          })
        },
        true
      );
      if (!res.ok || !data?.success) {
        setResetError(data?.error || 'Could not reset password. Please check your Admin Key.');
        return;
      }

      setResetAdminKeyInput('');
      setResetNewPwInput('');
      setResetConfirmPwInput('');
      setResetError(null);

      if (target === 'vault' && data.token) {
        setShowVaultAdminReset(false);
        setAuthInitialized(true);
        tokenRef.current = data.token;
        if (typeof data.streamTicket === 'string' && data.streamTicket) {
          initialVaultTicketRef.current = data.streamTicket;
        }
        if (typeof data.revision === 'number') {
          vaultRevisionRef.current = data.revision;
        }
        if (Array.isArray(data.items)) {
          itemsCountRef.current = data.items.length;
          setItems(data.items);
          if (Array.isArray(data.folders) && data.folders.length > 0) {
            setFolders(data.folders);
          }
          setTechnicalLinks(INITIAL_TECHNICAL_LINKS);
          skipNextVaultFetchRef.current = data.items.length > 0;
          setIsLoadingItems(false);
          setSyncStatus('connected');
        }
        const ttlMs = typeof data.expiresIn === 'number' && data.expiresIn > 0 ? data.expiresIn * 1000 : VAULT_INACTIVITY_TIMEOUT_MS;
        vaultDeadlineRef.current = Date.now() + ttlMs;
        lastPingSentRef.current = Date.now();
        setRemainingSeconds(Math.ceil(ttlMs / 1000));
        setToken(data.token);
        setPasswordInput('');
        setAuthError(null);
        showToast('Vault password reset & unlocked securely.');
      } else if (target === 'private') {
        setShowPrivateAdminReset(false);
        setPrivateAuthInitialized(true);
        if (data.privateToken) {
          privateTokenRef.current = data.privateToken;
          if (typeof data.streamTicket === 'string' && data.streamTicket) {
            initialPrivateTicketRef.current = data.streamTicket;
          }
          if (typeof data.revision === 'number') {
            privateRevisionRef.current = data.revision;
          }
          if (Array.isArray(data.items)) {
            privateItemsCountRef.current = data.items.length;
            setPrivateItems(data.items);
            if (Array.isArray(data.folders) && data.folders.length > 0) {
              setPrivateFolders(data.folders);
            }
            skipNextPrivateFetchRef.current = data.items.length > 0;
            setPrivateSyncStatus('connected');
          }
          setPrivateToken(data.privateToken);
        }
        setPrivatePasswordInput('');
        setPrivateAuthError(null);
        showToast('Private Folder password reset securely.');
      }
    } catch {
      setResetError('Unable to reach server while resetting password. Please try again.');
    } finally {
      setIsResettingPw(false);
    }
  };

  // Lock Vault and revoke both Vault and Private Folder server session tokens (stable identity via refs)
  const handleLockVault = useCallback(async (redirectHome = false) => {
    const activeToken = tokenRef.current;
    const activePrivateToken = privateTokenRef.current;
    tokenRef.current = null;
    privateTokenRef.current = null;
    initialVaultTicketRef.current = null;
    initialPrivateTicketRef.current = null;
    vaultDeadlineRef.current = 0;
    try {
      if (activeToken && activePrivateToken) {
        await fetch('/api/vault/private-folder/lock', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`,
            'x-private-folder-token': activePrivateToken
          },
          body: JSON.stringify({ privateToken: activePrivateToken }),
          keepalive: true
        }).catch(() => {});
      }
      if (activeToken) {
        await fetch('/api/vault/lock', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`
          },
          body: JSON.stringify({ token: activeToken }),
          keepalive: true
        });
      }
    } catch {
      // ignore
    }
    try {
      sessionStorage.removeItem('pixelfix_vault_token');
    } catch {}
    setToken(null);
    setPrivateToken(null);
    setItems([]);
    setPrivateItems([]);
    setPrivateFolders([{ id: 'pf_general', name: DEFAULT_PRIVATE_SUBFOLDER, color: '#F43F5E' }]);
    setSelectedPrivateSubFolder('All');
    setPrivateSyncStatus('offline');
    setSyncStatus('offline');
    setTechnicalLinks([]);
    setSelectedFolder('All');
    setActiveModal('none');
    setSelectedItem(null);
    setPasswordInput('');
    setConfirmSetupPasswordInput('');
    setAuthError(null);
    setPrivatePasswordInput('');
    setConfirmPrivateSetupInput('');
    setPrivateAuthError(null);
    setPrivateSearchQuery('');
    setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));

    if (redirectHome) {
      if (onSessionTimeoutRef.current) {
        onSessionTimeoutRef.current();
      } else if (onBackToWebsiteRef.current) {
        onBackToWebsiteRef.current();
      } else {
        onCloseRef.current();
      }
    } else {
      showToast('Vault locked securely.');
    }
  }, [showToast]);

  // Server-Synchronized Session Keepalive Ping (prevents client/server timer desync)
  const pingSessionKeepAlive = useCallback(async (force = false) => {
    const activeToken = tokenRef.current;
    if (!activeToken || isPingingRef.current) return;
    const now = Date.now();
    if (!force && now - lastPingSentRef.current < 25000) return;

    isPingingRef.current = true;
    lastPingSentRef.current = now;

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeToken}`
      };
      const activePriv = privateTokenRef.current;
      if (activePriv) {
        headers['x-private-folder-token'] = activePriv;
      }

      const { res, data } = await safeVaultFetch(
        '/api/vault/session/ping',
        { method: 'POST', headers },
        false
      );

      if (res.status === 401 && data?.code === 'VAULT_AUTH_REQUIRED') {
        void handleLockVault(true);
        return;
      }

      if (res.ok && data && data.success && typeof data.expiresIn === 'number') {
        if (typeof data.token === 'string' && data.token) {
          tokenRef.current = data.token;
        }
        if (typeof data.privateToken === 'string' && data.privateToken) {
          privateTokenRef.current = data.privateToken;
        }
        const ttlMs = Math.max(0, data.expiresIn * 1000);
        vaultDeadlineRef.current = Date.now() + ttlMs;
        setRemainingSeconds(Math.ceil(ttlMs / 1000));
        if (activePriv && data.privateActive === false) {
          lockPrivateFolder(true);
          setPrivateAuthError('Private Folder session expired. Please enter your password again.');
        }
        if (force) {
          showToast('Session extended to 05:00.');
        }
      }
    } catch {
      // Keep running locally until next ping/reconnect
    } finally {
      isPingingRef.current = false;
    }
  }, [handleLockVault, lockPrivateFolder, showToast]);

  // Live Digital Session Countdown Clock & Activity-Synchronized Auto-Logout Timer (5 minutes)
  useEffect(() => {
    if (!token) return;

    let hasLoggedOut = false;
    if (vaultDeadlineRef.current <= Date.now()) {
      vaultDeadlineRef.current = Date.now() + VAULT_INACTIVITY_TIMEOUT_MS;
    }
    setRemainingSeconds(Math.max(0, Math.ceil((vaultDeadlineRef.current - Date.now()) / 1000)));

    const triggerInactivityLogout = () => {
      if (hasLoggedOut) return;
      hasLoggedOut = true;
      void handleLockVault(true);
    };

    const tickClock = () => {
      const remainingMs = vaultDeadlineRef.current - Date.now();
      const secs = Math.max(0, Math.ceil(remainingMs / 1000));
      setRemainingSeconds(secs);
      if (remainingMs <= 0) {
        triggerInactivityLogout();
      }
    };

    // High-accuracy 250ms wall-clock tick so MM:SS never drifts or freezes
    const clockInterval = setInterval(tickClock, 250);

    let lastActivityReset = Date.now();
    const handleUserActivity = () => {
      const now = Date.now();
      if (now >= vaultDeadlineRef.current) {
        triggerInactivityLogout();
        return;
      }
      if (now - lastActivityReset < 1000) return;
      lastActivityReset = now;
      vaultDeadlineRef.current = now + VAULT_INACTIVITY_TIMEOUT_MS;
      setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
      void pingSessionKeepAlive(false);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        tickClock();
        if (Date.now() < vaultDeadlineRef.current) {
          void pingSessionKeepAlive(false);
        }
      }
    };

    const handleWindowFocus = () => {
      tickClock();
      if (Date.now() < vaultDeadlineRef.current) {
        void pingSessionKeepAlive(false);
      }
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'scroll',
      'touchstart',
      'click',
      'pointerdown'
    ];

    activityEvents.forEach((evt) => {
      window.addEventListener(evt, handleUserActivity, { passive: true });
    });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      clearInterval(clockInterval);
      activityEvents.forEach((evt) => {
        window.removeEventListener(evt, handleUserActivity);
      });
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [token, handleLockVault, pingSessionKeepAlive]);

  // HYBRID REAL-TIME SYNCHRONIZATION — MAIN VAULT
  // Primary: SSE push stream for sub-second updates.
  // Fallback: Automatic lightweight delta revision sync (?since=rev) when SSE drops behind proxies,
  // keeping LIVE SYNC healthy instead of ever getting stuck on RECONNECTING...
  useEffect(() => {
    if (!token) {
      setSyncStatus('offline');
      return;
    }

    let disposed = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectDelay = 1500;
    let consecutivePollFailures = 0;

    const stopFallbackPolling = () => {
      if (fallbackPollTimer) {
        clearInterval(fallbackPollTimer);
        fallbackPollTimer = null;
      }
    };

    const runDeltaSync = async () => {
      if (disposed || !tokenRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('connecting');
        return;
      }
      const ok = await fetchVaultState(false, true);
      if (disposed) return;
      if (ok) {
        consecutivePollFailures = 0;
        setSyncStatus((prev) => (prev === 'syncing' ? prev : 'connected'));
      } else {
        consecutivePollFailures += 1;
        if (consecutivePollFailures >= 2) {
          setSyncStatus('connecting');
        }
      }
    };

    const startFallbackPolling = () => {
      if (disposed || fallbackPollTimer) return;
      void runDeltaSync();
      fallbackPollTimer = setInterval(() => {
        if (!disposed && document.visibilityState === 'visible') {
          void runDeltaSync();
        }
      }, 4000);
    };

    const cleanupStream = () => {
      stopFallbackPolling();
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || !tokenRef.current) return;
      startFallbackPolling();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      const delay = reconnectDelay;
      reconnectDelay = Math.min(reconnectDelay * 2, 20000);
      reconnectTimer = setTimeout(() => {
        void connectStream(true);
      }, delay);
    };

    const connectStream = async (isReconnect: boolean) => {
      const currentToken = tokenRef.current;
      if (disposed || !currentToken) return;

      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }

      try {
        let ticket = !isReconnect ? initialVaultTicketRef.current : null;
        initialVaultTicketRef.current = null;

        if (!ticket) {
          const { res: ticketRes, data: ticketData } = await safeVaultFetch(
            '/api/vault/stream-ticket',
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${currentToken}`
              }
            },
            false
          );

          if (disposed) return;

          if (ticketRes.status === 401 && ticketData?.code === 'VAULT_AUTH_REQUIRED') {
            void handleLockVault(true);
            return;
          }

          if (!ticketRes.ok || !ticketData?.success || !ticketData?.ticket) {
            scheduleReconnect();
            return;
          }
          ticket = ticketData.ticket;
        }

        if (disposed) return;

        const es = new EventSource(`/api/vault/events?ticket=${encodeURIComponent(ticket)}`, {
          withCredentials: true
        });
        eventSource = es;

        es.onopen = () => {
          if (disposed) return;
          reconnectDelay = 1500;
          consecutivePollFailures = 0;
          stopFallbackPolling();
          setSyncStatus('connected');
        };

        es.addEventListener('connected', (evt) => {
          if (disposed) return;
          reconnectDelay = 1500;
          consecutivePollFailures = 0;
          stopFallbackPolling();
          setSyncStatus('connected');
          setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
          let serverRev = 0;
          try {
            const payload = JSON.parse((evt as MessageEvent).data || '{}');
            if (typeof payload.expiresIn === 'number' && payload.expiresIn > 0) {
              vaultDeadlineRef.current = Date.now() + payload.expiresIn * 1000;
            }
            if (typeof payload.revision === 'number') {
              serverRev = payload.revision;
            }
          } catch {}
          if (isReconnect || itemsCountRef.current === 0 || (serverRev > 0 && serverRev !== vaultRevisionRef.current)) {
            void fetchVaultState(false, false);
          }
        });

        es.addEventListener('vault:item_upsert', (evt) => {
          if (disposed) return;
          try {
            const payload = JSON.parse((evt as MessageEvent).data || '{}');
            if (typeof payload.revision === 'number') {
              vaultRevisionRef.current = Math.max(vaultRevisionRef.current, payload.revision);
            }
            if (payload.item && payload.item.id) {
              const incoming: VaultItem = payload.item;
              setItems((prev) => upsertItemList(prev, incoming));
              setSelectedItem((prev) => (prev && prev.id === incoming.id ? incoming : prev));
              setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
            }
          } catch {}
        });

        es.addEventListener('vault:item_delete', (evt) => {
          if (disposed) return;
          try {
            const payload = JSON.parse((evt as MessageEvent).data || '{}');
            if (typeof payload.revision === 'number') {
              vaultRevisionRef.current = Math.max(vaultRevisionRef.current, payload.revision);
            }
            if (payload.id) {
              setItems((prev) => prev.filter((it) => it.id !== payload.id));
              setSelectedItem((prev) => {
                if (prev && prev.id === payload.id) {
                  setActiveModal((m) => (m === 'view_item' ? 'none' : m));
                  return null;
                }
                return prev;
              });
              setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
            }
          } catch {}
        });

        es.addEventListener('vault:folders_sync', (evt) => {
          if (disposed) return;
          try {
            const payload = JSON.parse((evt as MessageEvent).data || '{}');
            if (typeof payload.revision === 'number') {
              vaultRevisionRef.current = Math.max(vaultRevisionRef.current, payload.revision);
            }
            if (Array.isArray(payload.folders)) {
              setFolders(payload.folders);
              setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
            }
          } catch {}
        });

        es.addEventListener('vault:items_sync', (evt) => {
          if (disposed) return;
          try {
            const payload = JSON.parse((evt as MessageEvent).data || '{}');
            if (typeof payload.revision === 'number') {
              vaultRevisionRef.current = Math.max(vaultRevisionRef.current, payload.revision);
            }
            if (Array.isArray(payload.items)) {
              setItems(payload.items);
              setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
            }
          } catch {}
        });

        es.addEventListener('session_locked', () => {
          if (disposed) return;
          cleanupStream();
          void handleLockVault(true);
        });

        es.onerror = () => {
          if (disposed) return;
          es.close();
          eventSource = null;
          scheduleReconnect();
        };
      } catch {
        scheduleReconnect();
      }
    };

    const handleOnline = () => {
      if (!disposed && tokenRef.current) {
        reconnectDelay = 1500;
        consecutivePollFailures = 0;
        void fetchVaultState(false, false);
        void connectStream(true);
      }
    };

    const handleOffline = () => {
      if (!disposed) {
        setSyncStatus('connecting');
      }
    };

    const handleVisible = () => {
      if (!disposed && document.visibilityState === 'visible' && tokenRef.current) {
        void fetchVaultState(false, true);
        if (!eventSource || eventSource.readyState === EventSource.CLOSED) {
          reconnectDelay = 1500;
          void connectStream(true);
        }
      }
    };

    void connectStream(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisible);

    return () => {
      disposed = true;
      cleanupStream();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [token, fetchVaultState, handleLockVault]);

  // HYBRID REAL-TIME SYNCHRONIZATION — PRIVATE VAULT (Strictly isolated dual-authenticated stream + delta fallback)
  useEffect(() => {
    if (!token || !privateToken) {
      setPrivateSyncStatus('offline');
      return;
    }

    let disposed = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectDelay = 1500;
    let consecutivePollFailures = 0;

    const stopFallbackPolling = () => {
      if (fallbackPollTimer) {
        clearInterval(fallbackPollTimer);
        fallbackPollTimer = null;
      }
    };

    const runPrivateDeltaSync = async () => {
      if (disposed || !tokenRef.current || !privateTokenRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setPrivateSyncStatus('reconnecting');
        return;
      }
      const ok = await fetchPrivateState(false, true);
      if (disposed) return;
      if (ok) {
        consecutivePollFailures = 0;
        setPrivateSyncStatus('connected');
      } else {
        consecutivePollFailures += 1;
        if (consecutivePollFailures >= 2) {
          setPrivateSyncStatus('reconnecting');
        }
      }
    };

    const startFallbackPolling = () => {
      if (disposed || fallbackPollTimer) return;
      void runPrivateDeltaSync();
      fallbackPollTimer = setInterval(() => {
        if (!disposed && document.visibilityState === 'visible') {
          void runPrivateDeltaSync();
        }
      }, 4000);
    };

    const cleanupStream = () => {
      stopFallbackPolling();
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || !tokenRef.current || !privateTokenRef.current) return;
      startFallbackPolling();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      const delay = reconnectDelay;
      reconnectDelay = Math.min(reconnectDelay * 2, 20000);
      reconnectTimer = setTimeout(() => {
        void connectPrivateStream(true);
      }, delay);
    };

    const connectPrivateStream = async (isReconnect: boolean) => {
      const vTok = tokenRef.current;
      const pTok = privateTokenRef.current;
      if (disposed || !vTok || !pTok) return;

      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }

      try {
        let ticket = !isReconnect ? initialPrivateTicketRef.current : null;
        initialPrivateTicketRef.current = null;

        if (!ticket) {
          const { res: ticketRes, data: ticketData } = await safeVaultFetch(
            '/api/vault/private-folder/stream-ticket',
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${vTok}`,
                'x-private-folder-token': pTok
              }
            },
            false
          );

          if (disposed) return;

          if (ticketRes.status === 401 && (ticketData?.code === 'PRIVATE_FOLDER_LOCKED' || ticketData?.code === 'VAULT_AUTH_REQUIRED')) {
            lockPrivateFolder(true);
            setPrivateAuthError('Private Folder session expired. Please unlock again.');
            return;
          }

          if (!ticketRes.ok || !ticketData?.success || !ticketData?.ticket) {
            scheduleReconnect();
            return;
          }
          ticket = ticketData.ticket;
        }

        if (disposed) return;

        const es = new EventSource(`/api/vault/private-folder/events?ticket=${encodeURIComponent(ticket)}`, {
          withCredentials: true
        });
        eventSource = es;

        es.onopen = () => {
          if (disposed) return;
          reconnectDelay = 1500;
          consecutivePollFailures = 0;
          stopFallbackPolling();
          setPrivateSyncStatus('connected');
        };

        es.addEventListener('connected', (evt) => {
          if (disposed) return;
          reconnectDelay = 1500;
          consecutivePollFailures = 0;
          stopFallbackPolling();
          setPrivateSyncStatus('connected');
          setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
          let serverRev = 0;
          try {
            const payload = JSON.parse((evt as MessageEvent).data || '{}');
            if (typeof payload.revision === 'number') {
              serverRev = payload.revision;
            }
          } catch {}
          if (isReconnect || privateItemsCountRef.current === 0 || (serverRev > 0 && serverRev !== privateRevisionRef.current)) {
            void fetchPrivateState(false, false);
          }
        });

        es.addEventListener('private:item_upsert', (evt) => {
          if (disposed) return;
          try {
            const payload = JSON.parse((evt as MessageEvent).data || '{}');
            if (typeof payload.revision === 'number') {
              privateRevisionRef.current = Math.max(privateRevisionRef.current, payload.revision);
            }
            if (payload.item && payload.item.id) {
              const incoming: VaultItem = payload.item;
              setPrivateItems((prev) => upsertItemList(prev, incoming));
              setSelectedItem((prev) => (prev && prev.id === incoming.id ? incoming : prev));
              setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
            }
          } catch {}
        });

        es.addEventListener('private:item_delete', (evt) => {
          if (disposed) return;
          try {
            const payload = JSON.parse((evt as MessageEvent).data || '{}');
            if (typeof payload.revision === 'number') {
              privateRevisionRef.current = Math.max(privateRevisionRef.current, payload.revision);
            }
            if (payload.id) {
              setPrivateItems((prev) => prev.filter((it) => it.id !== payload.id));
              setSelectedItem((prev) => {
                if (prev && prev.id === payload.id) {
                  setActiveModal((m) => (m === 'view_item' ? 'none' : m));
                  return null;
                }
                return prev;
              });
              setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
            }
          } catch {}
        });

        es.addEventListener('private:folders_sync', (evt) => {
          if (disposed) return;
          try {
            const payload = JSON.parse((evt as MessageEvent).data || '{}');
            if (typeof payload.revision === 'number') {
              privateRevisionRef.current = Math.max(privateRevisionRef.current, payload.revision);
            }
            if (Array.isArray(payload.folders)) {
              setPrivateFolders(payload.folders);
              setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
            }
          } catch {}
        });

        es.addEventListener('private:items_sync', (evt) => {
          if (disposed) return;
          try {
            const payload = JSON.parse((evt as MessageEvent).data || '{}');
            if (typeof payload.revision === 'number') {
              privateRevisionRef.current = Math.max(privateRevisionRef.current, payload.revision);
            }
            if (Array.isArray(payload.items)) {
              setPrivateItems(payload.items);
              setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
            }
          } catch {}
        });

        es.addEventListener('private_locked', () => {
          if (disposed) return;
          cleanupStream();
          lockPrivateFolder(true);
          setPrivateAuthError('Private Folder was locked. Please enter your password to unlock.');
        });

        es.onerror = () => {
          if (disposed) return;
          es.close();
          eventSource = null;
          scheduleReconnect();
        };
      } catch {
        scheduleReconnect();
      }
    };

    const handleOnline = () => {
      if (!disposed && tokenRef.current && privateTokenRef.current) {
        reconnectDelay = 1500;
        consecutivePollFailures = 0;
        void fetchPrivateState(false, false);
        void connectPrivateStream(true);
      }
    };

    const handleOffline = () => {
      if (!disposed) {
        setPrivateSyncStatus('reconnecting');
      }
    };

    const handleVisible = () => {
      if (!disposed && document.visibilityState === 'visible' && tokenRef.current && privateTokenRef.current) {
        void fetchPrivateState(false, true);
        if (!eventSource || eventSource.readyState === EventSource.CLOSED) {
          reconnectDelay = 1500;
          void connectPrivateStream(true);
        }
      }
    };

    void connectPrivateStream(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisible);

    return () => {
      disposed = true;
      cleanupStream();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [token, privateToken, fetchPrivateState, lockPrivateFolder]);

  // Keep refs of editor fields so 10-second draft auto-save never interrupts typing or triggers false recovery prompts
  const editorFieldsRef = useRef({ docName, docContent, docFolder, docCategory });
  useEffect(() => {
    editorFieldsRef.current = { docName, docContent, docFolder, docCategory };
  }, [docName, docContent, docFolder, docCategory]);

  // AUTO-SAVE DRAFTS PROTECTION (Local Browser Persistence Every 10 Seconds — Disabled for Private Folder)
  useEffect(() => {
    if (isPrivateFolderSelected || (activeModal !== 'create_text' && activeModal !== 'edit_text')) {
      if (autoSaveTimerRef.current) clearInterval(autoSaveTimerRef.current);
      setRecoverableDraft(null);
      return;
    }

    currentEditingDocIdRef.current = selectedItem?.id || 'new_doc';
    const draftKey = `tv_vault_draft_${currentEditingDocIdRef.current}`;

    try {
      const savedRaw = localStorage.getItem(draftKey);
      if (savedRaw) {
        const data = JSON.parse(savedRaw);
        if (data && data.draftContent && data.draftContent !== editorFieldsRef.current.docContent) {
          setRecoverableDraft(data);
        }
      }
    } catch {}

    autoSaveTimerRef.current = setInterval(() => {
      const current = editorFieldsRef.current;
      if (!current.docName.trim() && !current.docContent.trim()) return;

      setDraftStatus('saving');
      try {
        const now = new Date().toISOString();
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            id: draftKey,
            documentId: currentEditingDocIdRef.current,
            documentName: current.docName || 'Untitled Document',
            draftContent: current.docContent,
            folder: current.docFolder,
            category: current.docCategory,
            lastSavedTimestamp: now
          })
        );
        setDraftStatus('saved');
        setDraftTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      } catch {
        setDraftStatus('unsaved');
      }
    }, 10000);

    return () => {
      if (autoSaveTimerRef.current) clearInterval(autoSaveTimerRef.current);
    };
  }, [isPrivateFolderSelected, activeModal, selectedItem?.id]);

  // ADD OR EDIT CLICKABLE LINK TO DOCUMENT WITH VALIDATION
  const handleAddLinkToDoc = () => {
    setLinkInputError(null);
    if (!newLinkUrl.trim()) {
      setLinkInputError('URL is required.');
      return;
    }
    const cleanUrl = newLinkUrl.trim();
    if (!cleanUrl.startsWith('https://')) {
      setLinkInputError('Only secure HTTPS URLs are permitted (e.g. https://drive.google.com/...)');
      return;
    }

    const title = newLinkTitle.trim() || cleanUrl;

    if (editingLinkIndex !== null) {
      // Update existing link
      setDocLinks((prev) =>
        prev.map((l, idx) => (idx === editingLinkIndex ? { title, url: cleanUrl, status: 'valid' } : l))
      );
      setEditingLinkIndex(null);
      showToast('Clickable HTTPS link updated.');
    } else {
      // Add new link
      setDocLinks((prev) => [...prev, { title, url: cleanUrl, status: 'valid' }]);
      // Also append markdown link into content
      setDocContent((prev) => `${prev}\n[${title}](${cleanUrl})`);
      showToast('Clickable HTTPS link inserted.');
    }

    setNewLinkTitle('');
    setNewLinkUrl('');
  };

  // REMOVE LINK FROM DOCUMENT
  const handleRemoveLinkFromDoc = (index: number) => {
    setDocLinks((prev) => prev.filter((_, idx) => idx !== index));
    showToast('Resource link removed.');
  };

  // START EDITING LINK
  const handleStartEditLink = (index: number) => {
    const l = docLinks[index];
    if (l) {
      setNewLinkTitle(l.title);
      setNewLinkUrl(l.url);
      setEditingLinkIndex(index);
    }
  };

  // SAVE TEXT DOCUMENT (Routes to isolated Private Folder endpoint when inside Private Folder)
  const handleSaveDocument = async (closeAfterSave: boolean = false) => {
    if (!docName.trim()) {
      showToast('Document title is required.');
      return;
    }

    const isPrivateSave = isPrivateFolderSelected || Boolean(selectedItem?.id?.startsWith('private_'));
    if (isPrivateSave && !privateToken) {
      showToast('Private Folder is locked. Please unlock it first.');
      return;
    }

    setSyncStatus('syncing');
    const existingId = activeModal === 'edit_text' && selectedItem ? selectedItem.id : undefined;

    try {
      const endpoint = isPrivateSave ? '/api/vault/private-folder/document' : '/api/vault/document';
      const headers = isPrivateSave ? getPrivateAuthHeaders() : getAuthHeaders();
      const targetFolder = isPrivateSave
        ? (docFolder && docFolder !== PRIVATE_FOLDER_LABEL ? docFolder : DEFAULT_PRIVATE_SUBFOLDER)
        : docFolder;

      const { res, data } = await safeVaultFetch(
        endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            id: existingId,
            name: docName.trim(),
            description: docDescription.trim(),
            category: isPrivateSave ? 'Private' : docCategory,
            folder: targetFolder,
            isProtected: isPrivateSave ? true : docIsProtected,
            content: docContent,
            links: docLinks
          })
        },
        true
      );
      if (res.status === 401) {
        if (isPrivateSave) {
          lockPrivateFolder(true);
          setActiveModal('none');
          showToast('Private Folder session expired. Please unlock again.');
        } else {
          setActiveModal('none');
          showToast('Vault session expired. Please unlock again.');
          void handleLockVault(false);
        }
        return;
      }
      if (!data) {
        throw new Error('Server returned a temporary non-JSON response. Please try saving again.');
      }
      if (!res.ok || !data.success || !data.item) {
        throw new Error(data.error || 'Failed to save document.');
      }

      const savedItem: VaultItem = data.item;
      if (isPrivateSave) {
        if (typeof data.revision === 'number') privateRevisionRef.current = data.revision;
        setPrivateItems((prev) => upsertItemList(prev, savedItem));
        if (selectedPrivateSubFolder !== 'All' && savedItem.folder && selectedPrivateSubFolder !== savedItem.folder) {
          setSelectedPrivateSubFolder(savedItem.folder);
        }
      } else {
        if (typeof data.revision === 'number') vaultRevisionRef.current = data.revision;
        setItems((prev) => upsertItemList(prev, savedItem));
        if (selectedFolder !== 'All' && savedItem.folder && selectedFolder !== savedItem.folder) {
          setSelectedFolder(savedItem.folder);
        }
        if (currentEditingDocIdRef.current) {
          localStorage.removeItem(`tv_vault_draft_${currentEditingDocIdRef.current}`);
        }
      }

      vaultDeadlineRef.current = Date.now() + VAULT_INACTIVITY_TIMEOUT_MS;
      setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
      setRecoverableDraft(null);
      setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      showToast(
        isPrivateSave
          ? activeModal === 'edit_text'
            ? 'Private document updated & synchronized.'
            : 'Private document saved & synchronized.'
          : activeModal === 'edit_text'
            ? 'Document updated & synchronized.'
            : 'New document created & synchronized.'
      );

      if (closeAfterSave) {
        setActiveModal('none');
        setSelectedItem(null);
      } else {
        setSelectedItem(savedItem);
        setActiveModal('edit_text');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to save document.');
    } finally {
      setSyncStatus('connected');
    }
  };

  // UPLOAD FILE SYSTEM (Routes to isolated Private Folder endpoint when inside Private Folder)
  const handleUploadFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      showToast('Please select a file to upload.');
      return;
    }

    const isPrivateUpload = isPrivateFolderSelected;
    if (isPrivateUpload && !privateToken) {
      showToast('Private Folder is locked. Please unlock it first.');
      return;
    }

    setIsUploading(true);
    setUploadStage('progress');
    setUploadProgress(25);
    setUploadStatusText('Reading local file payload...');
    setSyncStatus('syncing');

    try {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          setUploadStage('validate');
          setUploadProgress(55);
          setUploadStatusText('Validating file format and security headers...');

          const dataUrl = reader.result as string;

          setUploadStage('save');
          setUploadProgress(80);
          setUploadStatusText(
            isPrivateUpload ? 'Saving file to protected Private Folder...' : 'Saving file to Secure Vault storage...'
          );

          const endpoint = isPrivateUpload ? '/api/vault/private-folder/upload' : '/api/vault/upload';
          const headers = isPrivateUpload ? getPrivateAuthHeaders() : getAuthHeaders();
          const targetUploadFolder = isPrivateUpload
            ? (uploadFolder && uploadFolder !== PRIVATE_FOLDER_LABEL ? uploadFolder : DEFAULT_PRIVATE_SUBFOLDER)
            : uploadFolder;

          const { res, data } = await safeVaultFetch(
            endpoint,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                name: uploadName.trim() || uploadFile.name,
                fileName: uploadFile.name,
                description: uploadDescription.trim(),
                category: isPrivateUpload ? 'Private' : uploadCategory,
                folder: targetUploadFolder,
                mimeType: uploadFile.type || 'application/octet-stream',
                base64Data: dataUrl
              })
            },
            true
          );
          if (res.status === 401) {
            if (isPrivateUpload) {
              lockPrivateFolder(true);
              setActiveModal('none');
              showToast('Private Folder session expired. Please unlock again.');
            } else {
              setActiveModal('none');
              showToast('Vault session expired. Please unlock again.');
              void handleLockVault(false);
            }
            return;
          }
          if (!data) {
            throw new Error('Server returned a temporary non-JSON response. Please retry upload.');
          }
          if (!res.ok || !data.success || !data.item) {
            throw new Error(data.error || 'Upload failed on server.');
          }

          const savedItem: VaultItem = data.item;
          if (isPrivateUpload) {
            if (typeof data.revision === 'number') privateRevisionRef.current = data.revision;
            setPrivateItems((prev) => upsertItemList(prev, savedItem));
            if (selectedPrivateSubFolder !== 'All' && savedItem.folder && selectedPrivateSubFolder !== savedItem.folder) {
              setSelectedPrivateSubFolder(savedItem.folder);
            }
          } else {
            if (typeof data.revision === 'number') vaultRevisionRef.current = data.revision;
            setItems((prev) => upsertItemList(prev, savedItem));
            if (selectedFolder !== 'All' && savedItem.folder && selectedFolder !== savedItem.folder) {
              setSelectedFolder(savedItem.folder);
            }
          }
          vaultDeadlineRef.current = Date.now() + VAULT_INACTIVITY_TIMEOUT_MS;
          setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
          setUploadProgress(100);
          setUploadStage('success');
          setUploadStatusText(
            isPrivateUpload ? 'File saved & synchronized in Private Folder' : 'File saved & synchronized successfully'
          );
          setLastUploadedItem(savedItem);
          setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
          showToast(`File "${savedItem.name}" uploaded successfully.`);
        } catch (err: any) {
          setUploadStage('select');
          showToast(err?.message || 'Upload error. Please try again.');
        } finally {
          setIsUploading(false);
          setSyncStatus('connected');
        }
      };

      reader.onerror = () => {
        setIsUploading(false);
        setUploadStage('select');
        setSyncStatus('connected');
        showToast('Error reading file.');
      };

      reader.readAsDataURL(uploadFile);
    } catch {
      setIsUploading(false);
      setUploadStage('select');
      setSyncStatus('connected');
      showToast('Upload error. Please try again.');
    }
  };

  // DELETE ITEM (Server-Mediated, strictly isolated for Private Folder)
  const handleConfirmDelete = async () => {
    if (!itemToDelete) return;
    const isPrivateItem = isPrivateFolderSelected || itemToDelete.id.startsWith('private_');
    if (isPrivateItem && !privateToken) {
      showToast('Private Folder is locked.');
      return;
    }

    setIsDeleting(true);
    setSyncStatus('syncing');

    try {
      const endpoint = isPrivateItem
        ? `/api/vault/private-folder/items/${encodeURIComponent(itemToDelete.id)}`
        : `/api/vault/items/${encodeURIComponent(itemToDelete.id)}`;
      const headers = isPrivateItem ? getPrivateAuthHeaders() : getAuthHeaders();

      const { res, data } = await safeVaultFetch(endpoint, { method: 'DELETE', headers }, true);
      if (res.status === 401) {
        setActiveModal('none');
        setItemToDelete(null);
        if (isPrivateItem) {
          lockPrivateFolder(true);
          showToast('Private Folder session expired. Please unlock again.');
        } else {
          showToast('Vault session expired. Please unlock again.');
          void handleLockVault(false);
        }
        return;
      }
      if (!data) {
        throw new Error('Server returned a temporary non-JSON response. Please retry.');
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete file.');
      }

      if (isPrivateItem) {
        if (typeof data.revision === 'number') privateRevisionRef.current = data.revision;
        setPrivateItems((prev) => prev.filter((it) => it.id !== itemToDelete.id));
      } else {
        if (typeof data.revision === 'number') vaultRevisionRef.current = data.revision;
        setItems((prev) => prev.filter((it) => it.id !== itemToDelete.id));
      }
      vaultDeadlineRef.current = Date.now() + VAULT_INACTIVITY_TIMEOUT_MS;
      setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
      setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      showToast('File deleted successfully.');

      if (selectedItem?.id === itemToDelete.id) {
        setSelectedItem(null);
      }
      setActiveModal('none');
      setItemToDelete(null);
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete file. Please check connection and retry.');
    } finally {
      setIsDeleting(false);
      setSyncStatus('connected');
    }
  };

  // RENAME ITEM (Server-Mediated, strictly isolated for Private Folder)
  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemToRename || !renameInputValue.trim()) return;

    const isPrivateItem = isPrivateFolderSelected || itemToRename.id.startsWith('private_');
    if (isPrivateItem && !privateToken) {
      showToast('Private Folder is locked.');
      return;
    }

    const newName = renameInputValue.trim();
    setSyncStatus('syncing');

    try {
      const endpoint = isPrivateItem
        ? `/api/vault/private-folder/items/${encodeURIComponent(itemToRename.id)}`
        : `/api/vault/items/${encodeURIComponent(itemToRename.id)}`;
      const headers = isPrivateItem ? getPrivateAuthHeaders() : getAuthHeaders();

      const { res, data } = await safeVaultFetch(
        endpoint,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ name: newName })
        },
        true
      );
      if (res.status === 401) {
        setActiveModal('none');
        setItemToRename(null);
        if (isPrivateItem) {
          lockPrivateFolder(true);
          showToast('Private Folder session expired. Please unlock again.');
        } else {
          showToast('Vault session expired. Please unlock again.');
          void handleLockVault(false);
        }
        return;
      }
      if (!data) {
        throw new Error('Server returned a temporary non-JSON response. Please retry.');
      }
      if (!res.ok || !data.success || !data.item) {
        throw new Error(data.error || 'Could not rename item.');
      }
      const updated = data.item;
      if (isPrivateItem) {
        if (typeof data.revision === 'number') privateRevisionRef.current = data.revision;
        setPrivateItems((prev) => upsertItemList(prev, updated));
      } else {
        if (typeof data.revision === 'number') vaultRevisionRef.current = data.revision;
        setItems((prev) => upsertItemList(prev, updated));
      }
      if (selectedItem?.id === updated.id) {
        setSelectedItem(updated);
      }
      vaultDeadlineRef.current = Date.now() + VAULT_INACTIVITY_TIMEOUT_MS;
      setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
      setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      showToast(`Renamed to "${newName}" & synchronized.`);
      setActiveModal('none');
      setItemToRename(null);
    } catch (err: any) {
      showToast(err?.message || 'Could not rename item.');
    } finally {
      setSyncStatus('connected');
    }
  };

  // CREATE FOLDER (Server-persisted & real-time synced for both Main Vault & Private Folder)
  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      showToast('Please enter a folder name.');
      return;
    }

    const isPrivateCtx = isPrivateFolderSelected && isPrivateFolderUnlocked;
    setSyncStatus('syncing');
    try {
      const endpoint = isPrivateCtx ? '/api/vault/private-folder/folders' : '/api/vault/folders';
      const headers = isPrivateCtx ? getPrivateAuthHeaders() : getAuthHeaders();
      const { res, data } = await safeVaultFetch(
        endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ name: trimmed, color: isPrivateCtx ? '#F43F5E' : newFolderColor })
        },
        true
      );
      if (res.status === 401) {
        setActiveModal('none');
        if (isPrivateCtx) {
          lockPrivateFolder(true);
          showToast('Private Folder session expired. Please unlock again.');
        } else {
          showToast('Vault session expired. Please unlock again.');
          void handleLockVault(false);
        }
        return;
      }
      if (!data) {
        throw new Error('Server returned a temporary non-JSON response. Please retry.');
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to create folder.');
      }
      if (isPrivateCtx) {
        if (typeof data.revision === 'number') privateRevisionRef.current = data.revision;
        if (Array.isArray(data.folders)) setPrivateFolders(data.folders);
        setSelectedPrivateSubFolder(data.folder?.name || trimmed);
      } else {
        if (typeof data.revision === 'number') vaultRevisionRef.current = data.revision;
        if (Array.isArray(data.folders)) setFolders(data.folders);
        setSelectedFolder(data.folder?.name || trimmed);
      }
      vaultDeadlineRef.current = Date.now() + VAULT_INACTIVITY_TIMEOUT_MS;
      setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
      setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      showToast(`Folder "${data.folder?.name || trimmed}" created & synchronized.`);
      setNewFolderName('');
      setActiveModal('none');
    } catch (err: any) {
      showToast(err?.message || 'Failed to create folder.');
    } finally {
      setSyncStatus('connected');
    }
  };

  // DELETE FOLDER (Server-persisted & real-time synced)
  const handleDeleteFolder = async (folder: VaultFolder, isPrivateCtx = false) => {
    if (folder.name === 'All') return;
    if (isPrivateCtx && folder.name === DEFAULT_PRIVATE_SUBFOLDER) return;
    setSyncStatus('syncing');
    try {
      const endpoint = isPrivateCtx
        ? `/api/vault/private-folder/folders/${encodeURIComponent(folder.id)}`
        : `/api/vault/folders/${encodeURIComponent(folder.id)}`;
      const headers = isPrivateCtx ? getPrivateAuthHeaders() : getAuthHeaders();
      const { res, data } = await safeVaultFetch(endpoint, { method: 'DELETE', headers }, true);
      if (res.status === 401) {
        if (isPrivateCtx) {
          lockPrivateFolder(true);
          showToast('Private Folder session expired. Please unlock again.');
        } else {
          showToast('Vault session expired. Please unlock again.');
          void handleLockVault(false);
        }
        return;
      }
      if (!data) {
        throw new Error('Server returned a temporary non-JSON response. Please retry.');
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not remove folder.');
      }
      if (isPrivateCtx) {
        if (typeof data.revision === 'number') privateRevisionRef.current = data.revision;
        if (Array.isArray(data.folders)) setPrivateFolders(data.folders);
        if (Array.isArray(data.items)) setPrivateItems(data.items);
        if (selectedPrivateSubFolder === folder.name) setSelectedPrivateSubFolder('All');
      } else {
        if (typeof data.revision === 'number') vaultRevisionRef.current = data.revision;
        if (Array.isArray(data.folders)) setFolders(data.folders);
        if (Array.isArray(data.items)) setItems(data.items);
        if (selectedFolder === folder.name) setSelectedFolder('All');
      }
      vaultDeadlineRef.current = Date.now() + VAULT_INACTIVITY_TIMEOUT_MS;
      setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
      setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      showToast(`Folder "${folder.name}" removed & synchronized.`);
    } catch (err: any) {
      showToast(err?.message || 'Could not remove folder.');
    } finally {
      setSyncStatus('connected');
    }
  };

  // RENAME FOLDER (Server-persisted & real-time synced)
  const handleRenameFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderToRename || !renameFolderName.trim()) return;

    const oldName = folderToRename.name;
    const newName = renameFolderName.trim();
    if (oldName === newName) {
      setActiveModal('none');
      setFolderToRename(null);
      return;
    }

    const isPrivateCtx = isPrivateFolderSelected && isPrivateFolderUnlocked;
    setSyncStatus('syncing');
    try {
      const endpoint = isPrivateCtx
        ? `/api/vault/private-folder/folders/${encodeURIComponent(folderToRename.id)}`
        : `/api/vault/folders/${encodeURIComponent(folderToRename.id)}`;
      const headers = isPrivateCtx ? getPrivateAuthHeaders() : getAuthHeaders();
      const { res, data } = await safeVaultFetch(
        endpoint,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ name: newName })
        },
        true
      );
      if (res.status === 401) {
        setActiveModal('none');
        setFolderToRename(null);
        if (isPrivateCtx) {
          lockPrivateFolder(true);
          showToast('Private Folder session expired. Please unlock again.');
        } else {
          showToast('Vault session expired. Please unlock again.');
          void handleLockVault(false);
        }
        return;
      }
      if (!data) {
        throw new Error('Server returned a temporary non-JSON response. Please retry.');
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not rename folder.');
      }
      if (isPrivateCtx) {
        if (typeof data.revision === 'number') privateRevisionRef.current = data.revision;
        if (Array.isArray(data.folders)) setPrivateFolders(data.folders);
        if (Array.isArray(data.items)) setPrivateItems(data.items);
        if (selectedPrivateSubFolder === oldName) setSelectedPrivateSubFolder(newName);
      } else {
        if (typeof data.revision === 'number') vaultRevisionRef.current = data.revision;
        if (Array.isArray(data.folders)) setFolders(data.folders);
        if (Array.isArray(data.items)) setItems(data.items);
        if (selectedFolder === oldName) setSelectedFolder(newName);
      }
      vaultDeadlineRef.current = Date.now() + VAULT_INACTIVITY_TIMEOUT_MS;
      setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
      setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      showToast(`Folder renamed to "${newName}" & synchronized.`);
      setActiveModal('none');
      setFolderToRename(null);
    } catch (err: any) {
      showToast(err?.message || 'Could not rename folder.');
    } finally {
      setSyncStatus('connected');
    }
  };

  // MOVE ITEM TO FOLDER (Server-Mediated, strictly isolated between Main Vault and Private Folder)
  const handleMoveItemFolder = async (item: VaultItem, targetFolder: string) => {
    const isPrivateItem = isPrivateFolderSelected || item.id.startsWith('private_');
    if (isPrivateItem && !privateToken) {
      showToast('Private Folder is locked.');
      return;
    }
    setSyncStatus('syncing');
    try {
      const endpoint = isPrivateItem
        ? `/api/vault/private-folder/items/${encodeURIComponent(item.id)}`
        : `/api/vault/items/${encodeURIComponent(item.id)}`;
      const headers = isPrivateItem ? getPrivateAuthHeaders() : getAuthHeaders();
      const { res, data } = await safeVaultFetch(
        endpoint,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ folder: targetFolder })
        },
        true
      );
      if (res.status === 401) {
        if (isPrivateItem) {
          lockPrivateFolder(true);
          showToast('Private Folder session expired. Please unlock again.');
        } else {
          showToast('Vault session expired. Please unlock again.');
          void handleLockVault(false);
        }
        return;
      }
      if (!data) {
        throw new Error('Server returned a temporary non-JSON response. Please retry.');
      }
      if (!res.ok || !data.success || !data.item) throw new Error(data.error || 'Could not move item.');
      if (isPrivateItem) {
        if (typeof data.revision === 'number') privateRevisionRef.current = data.revision;
        setPrivateItems((prev) => upsertItemList(prev, data.item));
      } else {
        if (typeof data.revision === 'number') vaultRevisionRef.current = data.revision;
        setItems((prev) => upsertItemList(prev, data.item));
      }
      vaultDeadlineRef.current = Date.now() + VAULT_INACTIVITY_TIMEOUT_MS;
      setRemainingSeconds(Math.round(VAULT_INACTIVITY_TIMEOUT_MS / 1000));
      setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      showToast(`Moved "${item.name}" to ${targetFolder}.`);
    } catch (err: any) {
      showToast(err?.message || 'Could not move item.');
    } finally {
      setSyncStatus('connected');
    }
  };

  // CHANGE VAULT PASSWORD (Requires active session + current password)
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPwInput || newPwInput.trim().length < 8) {
      setPwChangeStatus({ type: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPwInput !== confirmPwInput) {
      setPwChangeStatus({ type: 'error', text: 'Passwords do not match.' });
      return;
    }

    setIsChangingPw(true);
    setPwChangeStatus(null);

    try {
      const res = await fetch('/api/vault/change-password', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          currentPassword: currentPwInput,
          newPassword: newPwInput
        })
      });

      const { data } = await parseVaultResponse(res);
      if (!data) {
        setPwChangeStatus({
          type: 'error',
          text: res.status === 401 || res.status === 403
            ? 'Current Vault password is incorrect.'
            : 'Unexpected server response during password update.'
        });
        return;
      }
      if (!res.ok || !data.success) {
        setPwChangeStatus({ type: 'error', text: data.error || 'Failed to update password.' });
        return;
      }

      setPwChangeStatus({ type: 'success', text: 'Vault password updated securely. Locking session...' });
      showToast('Vault password updated. Please unlock with your new password.');
      setTimeout(() => {
        setActiveModal('none');
        setCurrentPwInput('');
        setNewPwInput('');
        setConfirmPwInput('');
        setPwChangeStatus(null);
        setToken(null);
        setPrivateToken(null);
        setItems([]);
        setPrivateItems([]);
        setSelectedFolder('All');
        setSelectedItem(null);
      }, 1400);
    } catch {
      setPwChangeStatus({ type: 'error', text: 'Server communication error during password update.' });
    } finally {
      setIsChangingPw(false);
    }
  };

  // DOWNLOAD ITEM (Bearer-authenticated fetch + Blob download so tokens never appear in URLs)
  const handleDownload = async (item: VaultItem) => {
    if (!token) {
      showToast('Please unlock the Vault first.');
      return;
    }

    const isPrivateItem = isPrivateFolderSelected || item.id.startsWith('private_');
    if (isPrivateItem && !privateToken) {
      showToast('Please unlock the Private Folder first.');
      return;
    }

    if (item.fileDataUrl) {
      const a = document.createElement('a');
      a.href = item.fileDataUrl;
      a.download = item.originalFileName || `${item.name}.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast(`Downloading "${item.name}"...`);
      return;
    }

    if (item.content !== undefined && item.fileType === 'text') {
      const blob = new Blob([item.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.name.endsWith('.txt') ? item.name : `${item.name.replace(/\s+/g, '_')}.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Downloaded text document.');
      return;
    }

    try {
      const endpoint = isPrivateItem
        ? `/api/vault/private-folder/download/${encodeURIComponent(item.id)}`
        : `/api/vault/download/${encodeURIComponent(item.id)}`;
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (isPrivateItem && privateToken) {
        headers['x-private-folder-token'] = privateToken;
      }

      const res = await fetch(endpoint, { credentials: 'include', cache: 'no-store', headers });
      if (res.status === 401) {
        if (isPrivateItem) {
          lockPrivateFolder(true);
          showToast('Private Folder session expired. Please unlock again.');
        } else {
          setToken(null);
          setItems([]);
          showToast('Session expired. Please unlock the Vault again.');
        }
        return;
      }
      if (!res.ok) {
        throw new Error('Download failed.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.originalFileName || item.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`Downloading "${item.name}"...`);
    } catch {
      showToast('Failed to download file.');
    }
  };

  // Format bytes helper
  const formatBytes = (bytes: number): string => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
  };

  // Format date helper
  const formatDate = (isoString: string): string => {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    } catch {
      return isoString;
    }
  };

  // File type icon
  const getFileIcon = (fileType: string) => {
    switch (fileType) {
      case 'text':
        return <FileCode size={18} className="text-[#FF5500]" />;
      case 'pdf':
        return <FileText size={18} className="text-rose-500" />;
      case 'doc':
      case 'docx':
        return <FileText size={18} className="text-blue-500" />;
      case 'xls':
      case 'xlsx':
      case 'csv':
        return <FileSpreadsheet size={18} className="text-emerald-500" />;
      case 'zip':
        return <Layers size={18} className="text-amber-500" />;
      case 'jpg':
      case 'jpeg':
      case 'png':
      case 'webp':
      case 'gif':
      case 'svg':
        return <Eye size={18} className="text-purple-400" />;
      default:
        return <File size={18} className="text-slate-400" />;
    }
  };

  // Helper to render markdown links [Title](https://...) and raw https:// links inside text
  const renderDocumentContentWithLinks = (content: string) => {
    if (!content) return null;
    const regex = /\[([^\]]+)\]\((https:\/\/[^\s)]+)\)|(https:\/\/[^\s]+)/g;
    const elements: React.ReactNode[] = [];
    let lastIdx = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(content)) !== null) {
      if (match.index > lastIdx) {
        elements.push(content.substring(lastIdx, match.index));
      }

      if (match[1] && match[2]) {
        const linkTitle = match[1];
        const linkUrl = match[2];
        elements.push(
          <a
            key={match.index}
            href={linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#FF5500] hover:underline font-bold bg-[#FF5500]/10 px-1.5 py-0.5 rounded border border-[#FF5500]/25 mx-0.5"
            title={linkUrl}
          >
            <span>{linkTitle}</span>
            <ExternalLink size={11} className="inline shrink-0" />
          </a>
        );
      } else if (match[3]) {
        const rawUrl = match[3];
        elements.push(
          <a
            key={match.index}
            href={rawUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#FF5500] hover:underline font-bold bg-[#FF5500]/10 px-1.5 py-0.5 rounded border border-[#FF5500]/25 mx-0.5 break-all"
          >
            <span>{rawUrl}</span>
            <ExternalLink size={11} className="inline shrink-0" />
          </a>
        );
      }
      lastIdx = match.index + match[0].length;
    }

    if (lastIdx < content.length) {
      elements.push(content.substring(lastIdx));
    }

    return elements;
  };

  // Deferred search queries keep typing at 60fps even with large document libraries
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const deferredPrivateSearchQuery = useDeferredValue(privateSearchQuery);

  // Filtered Regular Vault Items (Strictly excludes Private Folder items)
  const filteredItems = useMemo(() => {
    if (isPrivateFolderSelected) return [];
    const q = deferredSearchQuery.toLowerCase().trim();
    return items.filter((item) => {
      if (selectedFolder !== 'All') {
        const itemFolder = item.folder || '01 – Windows';
        if (itemFolder !== selectedFolder) return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q)) ||
        (item.folder && item.folder.toLowerCase().includes(q)) ||
        (item.content && item.content.toLowerCase().includes(q)) ||
        (item.fileType && item.fileType.toLowerCase().includes(q)) ||
        (item.category && item.category.toLowerCase().includes(q))
      );
    });
  }, [items, selectedFolder, deferredSearchQuery, isPrivateFolderSelected]);

  // Filtered Private Folder Items (Strictly populated only while Private Folder is unlocked)
  const filteredPrivateItems = useMemo(() => {
    if (!isPrivateFolderUnlocked) return [];
    const q = deferredPrivateSearchQuery.toLowerCase().trim();
    return privateItems.filter((item) => {
      const normalizedFolder =
        item.folder && item.folder !== PRIVATE_FOLDER_LABEL ? item.folder : DEFAULT_PRIVATE_SUBFOLDER;
      const matchesSubFolder =
        selectedPrivateSubFolder === 'All' || normalizedFolder === selectedPrivateSubFolder;
      if (!matchesSubFolder) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        normalizedFolder.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q)) ||
        (item.content && item.content.toLowerCase().includes(q)) ||
        (item.fileType && item.fileType.toLowerCase().includes(q))
      );
    });
  }, [privateItems, deferredPrivateSearchQuery, selectedPrivateSubFolder, isPrivateFolderUnlocked]);

  // Private Sub-Folder Count Map & Display List (Never leaks when locked)
  const privateFolderCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!isPrivateFolderUnlocked) return counts;
    privateItems.forEach((it) => {
      const f = it.folder && it.folder !== PRIVATE_FOLDER_LABEL ? it.folder : DEFAULT_PRIVATE_SUBFOLDER;
      counts[f] = (counts[f] || 0) + 1;
    });
    return counts;
  }, [privateItems, isPrivateFolderUnlocked]);

  const displayPrivateFolders = useMemo(() => {
    if (!isPrivateFolderUnlocked) return [];
    const list = [...privateFolders];
    const known = new Set(list.map((f) => f.name));
    if (!known.has(DEFAULT_PRIVATE_SUBFOLDER)) {
      known.add(DEFAULT_PRIVATE_SUBFOLDER);
      list.unshift({ id: 'pf_general', name: DEFAULT_PRIVATE_SUBFOLDER, color: '#F43F5E' });
    }
    privateItems.forEach((it) => {
      const fName = (it.folder && it.folder !== PRIVATE_FOLDER_LABEL ? it.folder : DEFAULT_PRIVATE_SUBFOLDER).trim();
      if (fName && !known.has(fName)) {
        known.add(fName);
        list.push({ id: `auto_pf_${known.size}`, name: fName, color: '#F43F5E' });
      }
    });
    return list;
  }, [privateFolders, privateItems, isPrivateFolderUnlocked]);

  const activeDisplayedItems = isPrivateFolderSelected ? filteredPrivateItems : filteredItems;

  // Exact Folder Count Map (Regular Vault items only)
  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    items.forEach((it) => {
      const f = it.folder || '01 – Windows';
      counts[f] = (counts[f] || 0) + 1;
    });
    return counts;
  }, [items]);

  // Ensure every folder referenced by an item appears in the sidebar so no text files are orphaned
  const displayFolders = useMemo(() => {
    const list = [...folders];
    const known = new Set(list.map((f) => f.name));
    items.forEach((it) => {
      const fName = (it.folder || '01 – Windows').trim();
      if (fName && !known.has(fName)) {
        known.add(fName);
        list.push({ id: `auto_folder_${known.size}`, name: fName, color: '#FF5500' });
      }
    });
    return list;
  }, [folders, items]);

  // Prevent orphaned empty view if the selected regular folder is deleted/renamed from another session
  useEffect(() => {
    if (!isUnlocked) return;
    if (selectedFolder === 'All' || selectedFolder === PRIVATE_FOLDER_KEY) return;
    if (displayFolders.length > 0 && !displayFolders.some((f) => f.name === selectedFolder)) {
      setSelectedFolder('All');
    }
  }, [isUnlocked, selectedFolder, displayFolders]);

  useEffect(() => {
    if (!isPrivateFolderUnlocked) return;
    if (selectedPrivateSubFolder === 'All') return;
    if (displayPrivateFolders.length > 0 && !displayPrivateFolders.some((f) => f.name === selectedPrivateSubFolder)) {
      setSelectedPrivateSubFolder('All');
    }
  }, [isPrivateFolderUnlocked, selectedPrivateSubFolder, displayPrivateFolders]);

  // Total Storage Size (Regular Vault items only — never leaks Private Folder size while locked)
  const totalStorageBytes = useMemo(() => {
    return items.reduce((acc, it) => acc + (it.sizeBytes || 0), 0);
  }, [items]);

  if (!isOpen) return null;

  return (
    <div
      className={
        isEmbeddedTab
          ? 'w-full bg-[#0a0b12] text-white flex flex-col font-sans rounded-2xl md:rounded-3xl border border-white/10 shadow-2xl overflow-hidden min-h-[540px] sm:min-h-[680px] text-left relative'
          : isFullScreenPage
            ? 'min-h-screen w-full bg-[#0a0b12] text-white flex flex-col font-sans select-none'
            : 'fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-black/85 backdrop-blur-xl'
      }
    >
      {/* Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            className="fixed top-6 left-1/2 -translate-x-1/2 z-[80] px-4 py-2.5 rounded-xl bg-[#161726] border border-[#FF5500]/50 text-white text-xs font-mono shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_20px_rgba(255,85,0,0.3)] flex items-center gap-2 pointer-events-none"
          >
            <Sparkles size={14} className="text-[#FF5500]" />
            <span>{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Layout Wrapper */}
      <div
        className={
          isEmbeddedTab || isFullScreenPage
            ? 'flex-1 flex flex-col w-full'
            : 'relative w-full max-w-6xl h-[92vh] max-h-[920px] bg-[#0c0d15] border border-white/10 rounded-2xl md:rounded-3xl shadow-2xl flex flex-col overflow-hidden text-left'
        }
      >
        {/* TOP COMMAND HEADER */}
        <header className="px-3 py-2.5 sm:px-6 sm:py-3.5 border-b border-white/10 bg-[#11121d]/95 backdrop-blur-xl flex items-center justify-between gap-2 sm:gap-3 shrink-0 sticky top-0 z-40">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            {/* Back to Website Button or Embedded Indicator */}
            {!isEmbeddedTab ? (
              <button
                type="button"
                onClick={onBackToWebsite || onClose}
                className="px-2 py-1.5 sm:px-3 sm:py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 text-xs font-mono font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 min-h-[34px]"
                title="Return to main portfolio website"
              >
                <ArrowLeft size={14} />
                <span className="hidden sm:inline">Back to Website</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 px-2 py-1 rounded-xl bg-white/5 border border-white/10 text-[10px] font-mono shrink-0">
                <span className="w-2 h-2 rounded-full bg-[#FF5500] animate-pulse" />
                <span className="font-bold text-slate-300 uppercase tracking-widest hidden sm:inline">VAULT DESK</span>
              </div>
            )}

            {/* Vault Brand Title */}
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-gradient-to-br from-[#FF5500] to-[#E04400] flex items-center justify-center text-white shadow-[0_0_15px_rgba(255,85,0,0.4)] shrink-0">
                <Lock size={14} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-[11px] sm:text-sm font-black uppercase tracking-wider text-white truncate font-mono">
                    TechVanta Vault
                  </h1>
                  <span className="hidden md:inline-block px-2 py-0.5 rounded-full bg-[#FF5500]/10 text-[#FF5500] border border-[#FF5500]/25 text-[9px] font-mono font-bold uppercase">
                    Knowledge Base & Documents
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 truncate hidden lg:block">
                  At-Doorstep IT Technical SOPs, Genuine Retail Keys & Private File Depot
                </p>
              </div>
            </div>
          </div>

          {/* Sync, Digital Session Clock & Action Header Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {isUnlocked && (
              <button
                type="button"
                onClick={() => {
                  if (isPrivateFolderSelected && isPrivateFolderUnlocked) {
                    void fetchPrivateState(false, false);
                  } else {
                    void fetchVaultState(false, false);
                  }
                }}
                title="Live sync status — click to refresh now"
                className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-[9px] sm:text-[10px] font-mono shrink-0 cursor-pointer transition-colors"
              >
                {syncStatus === 'syncing' ? (
                  <>
                    <RefreshCw size={10} className="text-[#FF5500] animate-spin shrink-0" />
                    <span className="text-[#FF5500] font-bold">
                      <span className="sm:hidden">SYNC</span>
                      <span className="hidden sm:inline">SYNCING...</span>
                    </span>
                  </>
                ) : isPrivateFolderSelected && isPrivateFolderUnlocked ? (
                  privateSyncStatus === 'connected' ? (
                    <>
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                      <span className="text-emerald-400 font-bold">
                        <span className="sm:hidden">LIVE</span>
                        <span className="hidden sm:inline">PRIVATE LIVE SYNC</span>
                      </span>
                    </>
                  ) : (
                    <>
                      <RefreshCw size={10} className="text-amber-400 animate-spin shrink-0" />
                      <span className="text-amber-400 font-bold">
                        <span className="sm:hidden">SYNC</span>
                        <span className="hidden sm:inline">RECONNECTING...</span>
                      </span>
                    </>
                  )
                ) : syncStatus === 'connected' ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                    <span className="text-emerald-400 font-bold">
                      <span className="sm:hidden">LIVE</span>
                      <span className="hidden sm:inline">LIVE SYNC</span>
                    </span>
                  </>
                ) : (
                  <>
                    <RefreshCw size={10} className="text-amber-400 animate-spin shrink-0" />
                    <span className="text-amber-400 font-bold">
                      <span className="sm:hidden">SYNC</span>
                      <span className="hidden sm:inline">RECONNECTING...</span>
                    </span>
                  </>
                )}
              </button>
            )}

            {!isUnlocked ? (
              <div className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[10px] font-mono text-amber-400 font-bold whitespace-nowrap">
                <Lock size={12} className="text-amber-400 shrink-0" />
                <span>LOCKED</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 sm:gap-2">
                {/* Digital Session Auto-Logout Countdown Clock */}
                <button
                  type="button"
                  onClick={() => {
                    void pingSessionKeepAlive(true);
                    showToast('Session timer extended to 05:00.');
                  }}
                  title="Auto-logout inactivity countdown — click to extend session"
                  aria-label={`Session expires in ${formatCountdown(remainingSeconds)}. Click to extend session.`}
                  className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-[11px] sm:text-xs font-mono font-bold tabular-nums transition-colors cursor-pointer whitespace-nowrap min-h-[34px] ${
                    remainingSeconds <= 30
                      ? 'bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse'
                      : remainingSeconds <= 60
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : 'bg-[#090a12] border-emerald-500/30 text-emerald-300 hover:border-emerald-400/60'
                  }`}
                >
                  <Clock size={12} className="shrink-0" />
                  <span className="tracking-wider">{formatCountdown(remainingSeconds)}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleLockVault(false)}
                  title="Lock Vault & End Session"
                  aria-label="Lock Vault"
                  className="px-2 sm:px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 hover:text-white border border-rose-500/20 text-[11px] sm:text-xs font-mono flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs whitespace-nowrap min-h-[34px]"
                >
                  <Lock size={13} className="text-rose-400 shrink-0" />
                  <span className="hidden sm:inline">Lock Vault</span>
                </button>
              </div>
            )}

            {!isFullScreenPage && (
              <button
                type="button"
                onClick={() => {
                  if (token) {
                    void handleLockVault(false);
                  }
                  onClose();
                }}
                title="Close"
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </header>

        {/* PRE-LOGOUT WARNING BANNER (Visible when <= 60 seconds remain before inactivity auto-lock) */}
        {isUnlocked && remainingSeconds > 0 && remainingSeconds <= 60 && (
          <div
            role="status"
            aria-live="polite"
            className={`px-4 py-2 border-b flex items-center justify-between gap-3 text-xs font-mono shrink-0 ${
              remainingSeconds <= 30
                ? 'bg-rose-500/15 border-rose-500/35 text-rose-200'
                : 'bg-amber-500/15 border-amber-500/30 text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle size={14} className={remainingSeconds <= 30 ? 'text-rose-400 shrink-0' : 'text-amber-400 shrink-0'} />
              <span className="truncate">
                Vault &amp; Private Folder will lock automatically in{' '}
                <strong className="tabular-nums">{formatCountdown(remainingSeconds)}</strong> due to inactivity.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                void pingSessionKeepAlive(true);
                showToast('Session extended to 05:00.');
              }}
              className="px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-bold text-[11px] uppercase tracking-wider shrink-0 cursor-pointer transition-colors"
            >
              Stay Active
            </button>
          </div>
        )}

        {/* WORKSPACE BODY OR PASSWORD-PROTECTED LOCK SCREEN */}
        {!isUnlocked ? (
          <div className="flex-1 flex items-center justify-center p-4 sm:p-6 md:p-10 bg-[#090a12]/95 overflow-y-auto min-h-[500px]">
            <div className="w-full max-w-md bg-[#11121d] border border-white/15 rounded-2xl sm:rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl relative text-left">
              <div className="text-center space-y-3">
                <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
                  <div className="absolute inset-0 rounded-2xl bg-[#FF5500]/20 blur-md" />
                  <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-tr from-[#FF5500]/25 to-orange-500/10 border border-[#FF5500]/40 flex items-center justify-center text-[#FF5500] shadow-lg shadow-[#FF5500]/20">
                    <Lock size={30} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight text-white font-mono">
                    {authInitialized ? 'Private Vault Locked' : 'Set Vault Master Password'}
                  </h2>
                  <p className="text-xs text-slate-400 font-mono leading-relaxed max-w-sm mx-auto">
                    {authInitialized
                      ? 'Enter your Vault password to unlock private text files, technical documentation, and stored resources.'
                      : 'Create a strong master password (minimum 8 characters) to initialize and protect your Vault.'}
                  </p>
                </div>
              </div>

              {authError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-start gap-2 font-mono">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              {!showVaultAdminReset ? (
                <form onSubmit={(e) => handleAuthenticate(e)} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                      {authInitialized ? 'Vault Password' : 'New Vault Password (min 8 chars)'}
                    </label>
                    <div className="relative">
                      <input
                        ref={vaultPasswordInputRef}
                        type={showPassword ? 'text' : 'password'}
                        value={passwordInput}
                        onChange={(e) => {
                          setPasswordInput(e.target.value);
                          setAuthError(null);
                        }}
                        placeholder={authInitialized ? 'Enter Vault password...' : 'Create Vault password...'}
                        autoFocus
                        autoComplete={authInitialized ? 'current-password' : 'new-password'}
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        disabled={isAuthenticating}
                        className="w-full bg-[#08090f] border border-white/15 focus:border-[#FF5500] rounded-xl pl-4 pr-10 py-3 text-xs text-white placeholder-slate-500 outline-none transition-all font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 cursor-pointer"
                        title={showPassword ? 'Hide password' : 'Show password'}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  {!authInitialized && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                        Confirm Vault Password
                      </label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={confirmSetupPasswordInput}
                        onChange={(e) => {
                          setConfirmSetupPasswordInput(e.target.value);
                          setAuthError(null);
                        }}
                        placeholder="Re-enter Vault password..."
                        autoComplete="new-password"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        disabled={isAuthenticating}
                        className="w-full bg-[#08090f] border border-white/15 focus:border-[#FF5500] rounded-xl px-4 py-3 text-xs text-white placeholder-slate-500 outline-none transition-all font-mono"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isAuthenticating}
                    className="w-full py-3 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px] shadow-[0_4px_20px_rgba(255,85,0,0.3)] transition-all"
                  >
                    {isAuthenticating ? (
                      <>
                        <RefreshCw size={14} className="animate-spin" />
                        <span>{authInitialized ? 'Verifying...' : 'Setting Up...'}</span>
                      </>
                    ) : (
                      <>
                        <Unlock size={14} />
                        <span>{authInitialized ? 'Unlock Vault' : 'Save & Unlock Vault'}</span>
                      </>
                    )}
                  </button>

                  {authInitialized && adminResetAvailable && (
                    <div className="text-center pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowVaultAdminReset(true);
                          setResetAdminKeyInput('');
                          setResetNewPwInput('');
                          setResetConfirmPwInput('');
                          setResetError(null);
                          setAuthError(null);
                        }}
                        className="text-[11px] font-mono text-slate-400 hover:text-[#FF5500] underline underline-offset-4 transition-colors cursor-pointer"
                      >
                        Forgot password? Reset with Admin Key
                      </button>
                    </div>
                  )}
                </form>
              ) : (
                <form onSubmit={(e) => handleAdminResetPassword('vault', e)} className="space-y-3.5">
                  {resetError && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-start gap-2 font-mono">
                      <AlertCircle size={15} className="shrink-0 mt-0.5" />
                      <span>{resetError}</span>
                    </div>
                  )}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                      Admin Key
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={resetAdminKeyInput}
                        onChange={(e) => {
                          setResetAdminKeyInput(e.target.value);
                          setResetError(null);
                        }}
                        placeholder="Enter Admin Key..."
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        disabled={isResettingPw}
                        className="w-full bg-[#08090f] border border-white/15 focus:border-[#FF5500] rounded-xl pl-4 pr-10 py-2.5 text-xs text-white placeholder-slate-500 outline-none font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 cursor-pointer"
                        title={showPassword ? 'Hide values' : 'Show values'}
                        aria-label={showPassword ? 'Hide values' : 'Show values'}
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                      New Vault Password (min 8 chars)
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={resetNewPwInput}
                      onChange={(e) => {
                        setResetNewPwInput(e.target.value);
                        setResetError(null);
                      }}
                      placeholder="Enter new Vault password..."
                      autoComplete="new-password"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      disabled={isResettingPw}
                      className="w-full bg-[#08090f] border border-white/15 focus:border-[#FF5500] rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-500 outline-none font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                      Confirm New Password
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={resetConfirmPwInput}
                      onChange={(e) => {
                        setResetConfirmPwInput(e.target.value);
                        setResetError(null);
                      }}
                      placeholder="Re-enter new Vault password..."
                      autoComplete="new-password"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      disabled={isResettingPw}
                      className="w-full bg-[#08090f] border border-white/15 focus:border-[#FF5500] rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-500 outline-none font-mono"
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowVaultAdminReset(false);
                        setResetError(null);
                      }}
                      className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-mono font-bold cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={isResettingPw}
                      className="flex-1 py-2.5 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <KeyRound size={14} />
                      <span>{isResettingPw ? 'Resetting...' : 'Reset & Unlock Vault'}</span>
                    </button>
                  </div>
                </form>
              )}

              <div className="pt-3 border-t border-white/10 flex items-center justify-between text-[11px] font-mono text-slate-500">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck size={13} className="text-emerald-400" />
                  <span>Protected Session</span>
                </span>
                <button
                  type="button"
                  onClick={onBackToWebsite || onClose}
                  className="text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  ← Return to Website
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
            {/* SIDEBAR: FOLDERS NAVIGATION */}
            <aside className="w-full md:w-64 lg:w-72 bg-[#0d0e17] border-b md:border-b-0 md:border-r border-white/10 flex flex-col shrink-0">
              {/* Workspace Navigation Tabs */}
              <div className="p-3 border-b border-white/10 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('files')}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-mono font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'files' ? 'bg-[#FF5500] text-white' : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <FileText size={13} />
                  <span>Files & Docs</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (privateTokenRef.current) {
                      lockPrivateFolder(true);
                    }
                    setActiveTab('links');
                    if (isPrivateFolderSelected) {
                      setSelectedFolder('All');
                    }
                  }}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-mono font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'links' ? 'bg-[#FF5500] text-white' : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Globe size={13} />
                  <span>Tech Links</span>
                </button>
              </div>

              {/* Folder Header (with 1-tap Private Folder shortcut on mobile) */}
              <div className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-mono text-slate-400 uppercase tracking-wider">
                <span className="font-bold flex items-center gap-1.5 truncate">
                  <FolderOpen size={13} className="text-[#FF5500] shrink-0" />
                  <span className="truncate">Knowledge Folders</span>
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('files');
                      setSelectedFolder(PRIVATE_FOLDER_KEY);
                      if (!isPrivateFolderUnlocked) {
                        setPrivatePasswordInput('');
                        setPrivateAuthError(null);
                      }
                    }}
                    className={`md:hidden px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold flex items-center gap-1 border cursor-pointer transition-colors ${
                      isPrivateFolderSelected
                        ? isPrivateFolderUnlocked
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                          : 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                        : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                    }`}
                  >
                    {isPrivateFolderUnlocked ? <Unlock size={11} /> : <Lock size={11} />}
                    <span>Private</span>
                  </button>
                  {canEditAndUpload && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewFolderName('');
                        setActiveModal('create_folder');
                      }}
                      title="Create New Folder"
                      className="p-1.5 rounded-md hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
                    >
                      <FolderPlus size={14} />
                    </button>
                  )}
                </div>
              </div>

              {/* Folders List with EXACT Item Count (Horizontal scroll on mobile, vertical sidebar on md+) */}
              <div className="flex md:flex-col overflow-x-auto md:overflow-y-auto md:flex-1 px-2 pb-2.5 md:pb-3 gap-1.5 md:gap-1 scrollbar-none">
                {/* All Items Option */}
                <button
                  type="button"
                  onClick={() => handleSelectRegularFolder('All')}
                  className={`shrink-0 md:w-full px-3 py-2 rounded-xl text-xs font-mono flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                    selectedFolder === 'All' && activeTab === 'files'
                      ? 'bg-white/10 text-white font-bold border border-white/15'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <FolderOpen size={14} className="text-[#FF5500] shrink-0" />
                    <span className="truncate">All Documents</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 text-slate-400 font-bold shrink-0 tabular-nums">
                    {items.length}
                  </span>
                </button>

                {/* Specific Knowledge Folders */}
                {displayFolders.map((folder) => {
                  const exactCount = folderCounts[folder.name] || 0;
                  const isSelected = selectedFolder === folder.name && activeTab === 'files';
                  return (
                    <div
                      key={folder.id}
                      className={`group shrink-0 md:w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? 'bg-white/10 text-white font-bold border border-white/15'
                          : 'text-slate-400 hover:text-white hover:bg-white/5'
                      }`}
                      onClick={() => handleSelectRegularFolder(folder.name)}
                    >
                      <div className="flex items-center gap-2 truncate min-w-0">
                        <Folder size={14} style={{ color: folder.color || '#FF5500' }} className="shrink-0" />
                        <span className="truncate">{folder.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 text-slate-400 font-bold tabular-nums">
                          {exactCount}
                        </span>
                        {canEditAndUpload && folder.name !== '01 – Windows' && folder.name !== '00 – Private & Confidential' && (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFolderToRename(folder);
                                setRenameFolderName(folder.name);
                                setActiveModal('rename_folder');
                              }}
                              title="Rename Folder"
                              className="opacity-0 group-hover:opacity-100 hover:text-white p-0.5"
                            >
                              <Edit size={11} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteFolder(folder, false);
                              }}
                              title="Delete Folder"
                              className="opacity-0 group-hover:opacity-100 hover:text-rose-400 p-0.5"
                            >
                              <Trash2 size={11} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Dedicated Protected Private Folder (Strictly separated from regular Vault folders) */}
                <div className="hidden md:block my-2 border-t border-white/10 pt-2">
                  <div className="px-2 pb-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-rose-400/90 flex items-center gap-1.5">
                    <ShieldCheck size={11} />
                    <span>Protected Space</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('files');
                    setSelectedFolder(PRIVATE_FOLDER_KEY);
                    if (!isPrivateFolderUnlocked) {
                      setPrivatePasswordInput('');
                      setPrivateAuthError(null);
                    }
                  }}
                  className={`shrink-0 md:w-full px-3 py-2 rounded-xl text-xs font-mono flex items-center justify-between gap-2 transition-all cursor-pointer whitespace-nowrap border ${
                    isPrivateFolderSelected && activeTab === 'files'
                      ? isPrivateFolderUnlocked
                        ? 'bg-emerald-500/15 text-emerald-300 font-bold border-emerald-500/40 shadow-[0_0_14px_rgba(16,185,129,0.15)]'
                        : 'bg-rose-500/15 text-rose-300 font-bold border-rose-500/40 shadow-[0_0_14px_rgba(244,63,94,0.15)]'
                      : 'bg-rose-500/5 text-rose-300/90 hover:text-white hover:bg-rose-500/15 border-rose-500/20'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    {isPrivateFolderUnlocked ? (
                      <Unlock size={14} className="text-emerald-400 shrink-0" />
                    ) : (
                      <Lock size={14} className="text-rose-400 shrink-0" />
                    )}
                    <span className="truncate">{PRIVATE_FOLDER_LABEL}</span>
                  </div>
                  {isPrivateFolderUnlocked ? (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold shrink-0 tabular-nums">
                      {privateItems.length}
                    </span>
                  ) : (
                    <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-bold shrink-0 uppercase">
                      Locked
                    </span>
                  )}
                </button>
              </div>

              {/* Sidebar Footer Stats */}
              <div className="hidden md:block p-3 border-t border-white/10 bg-[#090a10] text-[11px] font-mono text-slate-500 space-y-1">
                <div className="flex items-center justify-between">
                  <span>Storage Used:</span>
                  <span className="text-slate-300 font-bold tabular-nums">{formatBytes(totalStorageBytes)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Cloud Documents:</span>
                  <span className="text-slate-300 font-bold tabular-nums">{items.length} files</span>
                </div>
              </div>
            </aside>

            {/* MAIN CONTENT AREA */}
            <main className="flex-1 flex flex-col overflow-hidden bg-[#0a0b12] min-h-[420px]">
              {/* ACTION TOOLBAR & SEARCH (Hidden while Private Folder is locked so zero private actions or Change Password appear) */}
              {!(activeTab === 'files' && isPrivateFolderSelected && !isPrivateFolderUnlocked) && (
                <div className="p-3 sm:p-4 border-b border-white/10 bg-[#0f101b]/80 backdrop-blur-md flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 shrink-0">
                  {/* Search Bar */}
                  <div className="relative flex-1 max-w-lg">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                    <input
                      type="text"
                      value={isPrivateFolderSelected ? privateSearchQuery : searchQuery}
                      onChange={(e) =>
                        isPrivateFolderSelected
                          ? setPrivateSearchQuery(e.target.value)
                          : setSearchQuery(e.target.value)
                      }
                      placeholder={
                        isPrivateFolderSelected
                          ? 'Search inside Private Folder...'
                          : 'Search file names, folders, commands, technical procedures...'
                      }
                      className="w-full bg-[#161726] border border-white/10 focus:border-[#FF5500] rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all font-mono"
                    />
                    {(isPrivateFolderSelected ? privateSearchQuery : searchQuery) && (
                      <button
                        type="button"
                        onClick={() =>
                          isPrivateFolderSelected ? setPrivateSearchQuery('') : setSearchQuery('')
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {/* Primary Action Buttons */}
                  <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:flex-wrap">
                    {canEditAndUpload && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setDocName('');
                            setDocDescription('');
                            setDocCategory(isPrivateFolderSelected ? 'Private' : 'Operating Systems');
                            setDocFolder(
                              isPrivateFolderSelected
                                ? selectedPrivateSubFolder !== 'All'
                                  ? selectedPrivateSubFolder
                                  : DEFAULT_PRIVATE_SUBFOLDER
                                : selectedFolder !== 'All'
                                  ? selectedFolder
                                  : '01 – Windows'
                            );
                            setDocContent('');
                            setDocIsProtected(isPrivateFolderSelected);
                            setDocLinks([]);
                            setActiveModal('create_text');
                          }}
                          className="px-3 sm:px-3.5 py-2.5 sm:py-2 min-h-[40px] sm:min-h-0 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-[11px] sm:text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-[0_2px_12px_rgba(255,85,0,0.3)] cursor-pointer transition-all active:scale-95"
                        >
                          <Plus size={14} className="shrink-0" />
                          <span className="truncate">{isPrivateFolderSelected ? 'New Private Note' : 'New Text File'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setUploadFile(null);
                            setUploadName('');
                            setUploadDescription('');
                            setUploadStage('select');
                            setLastUploadedItem(null);
                            setUploadFolder(
                              isPrivateFolderSelected
                                ? selectedPrivateSubFolder !== 'All'
                                  ? selectedPrivateSubFolder
                                  : DEFAULT_PRIVATE_SUBFOLDER
                                : selectedFolder !== 'All'
                                  ? selectedFolder
                                  : '03 – Drivers'
                            );
                            setActiveModal('upload_file');
                          }}
                          className="px-3 sm:px-3.5 py-2.5 sm:py-2 min-h-[40px] sm:min-h-0 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 hover:text-white border border-white/10 text-[11px] sm:text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95"
                        >
                          <Upload size={14} className="text-[#FF5500] shrink-0" />
                          <span className="truncate">{isPrivateFolderSelected ? 'Upload Private' : 'Upload File'}</span>
                        </button>
                      </>
                    )}

                    {/* Private Folder Controls: Change Password & Lock Private Folder (Strictly ONLY inside authenticated Private Folder) */}
                    {isPrivateFolderSelected && isPrivateFolderUnlocked ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentPrivatePwInput('');
                            setNewPrivatePwInput('');
                            setConfirmPrivatePwInput('');
                            setPrivatePwChangeStatus(null);
                            setActiveModal('change_private_password');
                          }}
                          title="Change Private Folder Password"
                          className="px-3 py-2 min-h-[40px] sm:min-h-0 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 hover:text-white border border-emerald-500/30 text-[11px] sm:text-xs font-mono font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <KeyRound size={14} className="shrink-0" />
                          <span className="truncate">Change Password</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => lockPrivateFolder(false)}
                          title="Lock Private Folder"
                          className="px-3 py-2 min-h-[40px] sm:min-h-0 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 hover:text-white border border-rose-500/25 text-[11px] sm:text-xs font-mono font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Lock size={13} className="shrink-0" />
                          <span>Lock Folder</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setCurrentPwInput('');
                          setNewPwInput('');
                          setConfirmPwInput('');
                          setPwChangeStatus(null);
                          setActiveModal('change_password');
                        }}
                        title="Change Master Vault Passcode"
                        className="col-span-2 sm:col-span-1 px-3 py-2 sm:p-2 min-h-[38px] sm:min-h-0 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 cursor-pointer flex items-center justify-center gap-1.5 text-[11px] font-mono"
                      >
                        <KeyRound size={15} />
                        <span className="sm:hidden">Change Vault Password</span>
                      </button>
                    )}

                    <div className="hidden sm:flex items-center gap-1 bg-white/5 p-0.5 rounded-lg border border-white/10">
                      <button
                        type="button"
                        onClick={() => setViewMode('grid')}
                        className={`p-1.5 rounded-md ${viewMode === 'grid' ? 'bg-[#FF5500] text-white' : 'text-slate-400'}`}
                      >
                        <Grid size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('list')}
                        className={`p-1.5 rounded-md ${viewMode === 'list' ? 'bg-[#FF5500] text-white' : 'text-slate-400'}`}
                      >
                        <List size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* BREADCRUMB & ACTIVE VIEW HEADER */}
              <div className="px-4 py-2 border-b border-white/5 bg-[#090a10] flex items-center justify-between text-xs font-mono text-slate-400">
                <div className="flex items-center gap-2 truncate">
                  <span className="text-slate-500">Workspace</span>
                  <ChevronRight size={12} className="text-slate-600" />
                  <span className="text-white font-bold flex items-center gap-1.5">
                    {activeTab === 'links' ? (
                      'Technical Links Depot'
                    ) : isPrivateFolderSelected ? (
                      <>
                        {isPrivateFolderUnlocked ? (
                          <Unlock size={12} className="text-emerald-400" />
                        ) : (
                          <Lock size={12} className="text-rose-400" />
                        )}
                        <span>{PRIVATE_FOLDER_LABEL}</span>
                      </>
                    ) : (
                      selectedFolder
                    )}
                  </span>
                  {activeTab === 'files' && isPrivateFolderSelected ? (
                    isPrivateFolderUnlocked ? (
                      <span className="text-emerald-400/90 text-[11px]">({privateItems.length} private items)</span>
                    ) : (
                      <span className="text-rose-400/90 text-[11px]">(Password Required)</span>
                    )
                  ) : (
                    selectedFolder !== 'All' &&
                    activeTab === 'files' && (
                      <span className="text-slate-500 text-[11px]">({folderCounts[selectedFolder] || 0} items)</span>
                    )
                  )}
                </div>
                <div className="text-[11px] text-slate-500 hidden sm:block">
                  Real-Time Sync: <span className="text-emerald-400 font-bold">{lastSyncTime}</span>
                </div>
              </div>

              {/* PRIVATE SUB-FOLDER BAR (Visible ONLY when Private Folder is unlocked) */}
              {activeTab === 'files' && isPrivateFolderSelected && isPrivateFolderUnlocked && (
                <div className="px-4 py-2 border-b border-rose-500/15 bg-[#0c0d17] flex items-center gap-2 overflow-x-auto scrollbar-none shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedPrivateSubFolder('All')}
                    className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-mono flex items-center gap-1.5 transition-colors cursor-pointer ${
                      selectedPrivateSubFolder === 'All'
                        ? 'bg-rose-500/20 text-rose-200 border border-rose-500/40 font-bold'
                        : 'bg-white/5 text-slate-400 hover:text-white border border-white/5'
                    }`}
                  >
                    <FolderOpen size={12} className="text-rose-400" />
                    <span>All Private</span>
                    <span className="text-[10px] opacity-75 tabular-nums">({privateItems.length})</span>
                  </button>

                  {displayPrivateFolders.map((pf) => {
                    const pfCount = privateFolderCounts[pf.name] || 0;
                    const isActivePf = selectedPrivateSubFolder === pf.name;
                    return (
                      <div
                        key={pf.id}
                        onClick={() => setSelectedPrivateSubFolder(pf.name)}
                        className={`group shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-mono flex items-center gap-1.5 transition-colors cursor-pointer ${
                          isActivePf
                            ? 'bg-rose-500/20 text-rose-200 border border-rose-500/40 font-bold'
                            : 'bg-white/5 text-slate-400 hover:text-white border border-white/5'
                        }`}
                      >
                        <Folder size={12} className="text-rose-400 shrink-0" />
                        <span>{pf.name}</span>
                        <span className="text-[10px] opacity-75 tabular-nums">({pfCount})</span>
                        {pf.name !== DEFAULT_PRIVATE_SUBFOLDER && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteFolder(pf, true);
                            }}
                            title="Delete Private Sub-Folder"
                            className="opacity-0 group-hover:opacity-100 hover:text-rose-300 ml-0.5 cursor-pointer"
                          >
                            <Trash2 size={10} />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      setNewFolderName('');
                      setActiveModal('create_folder');
                    }}
                    className="shrink-0 ml-auto px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 text-[11px] font-mono font-bold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <FolderPlus size={12} />
                    <span>New Private Folder</span>
                  </button>
                </div>
              )}

              {/* CONTENT RENDERER */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {activeTab === 'links' ? (
                  /* TECHNICAL LINKS DEPOT */
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold uppercase font-mono text-white flex items-center gap-2">
                        <Globe size={16} className="text-[#FF5500]" />
                        Official Technical Support & Driver Portals
                      </h3>
                      {canEditAndUpload && (
                        <button
                          type="button"
                          onClick={() => showToast('Link Manager is active. Direct links synchronized.')}
                          className="text-xs text-[#FF5500] font-mono hover:underline cursor-pointer"
                        >
                          + Add Support URL
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {technicalLinks.map((link) => (
                        <div
                          key={link.id}
                          className="bg-[#131422] border border-white/10 hover:border-[#FF5500]/50 rounded-2xl p-4 transition-all duration-200 flex flex-col justify-between shadow-sm space-y-3"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full bg-white/5 text-slate-400">
                                {link.category}
                              </span>
                              <ExternalLink size={13} className="text-slate-500" />
                            </div>
                            <h4 className="text-sm font-bold text-white font-mono">{link.name}</h4>
                            <p className="text-xs text-slate-400 leading-relaxed">{link.description}</p>
                            {link.notes && (
                              <p className="text-[11px] text-[#FF5500]/90 font-mono bg-[#FF5500]/5 p-2 rounded-lg border border-[#FF5500]/15">
                                Note: {link.notes}
                              </p>
                            )}
                          </div>

                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full py-2 rounded-xl bg-white/5 hover:bg-[#FF5500] text-slate-200 hover:text-white text-xs font-mono font-bold flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <span>Open Official Portal</span>
                            <ExternalLink size={12} />
                          </a>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : isPrivateFolderSelected && !isPrivateFolderUnlocked ? (
                  /* PRIVATE FOLDER INDEPENDENT PASSWORD LOCK SCREEN */
                  <div className="h-full min-h-[380px] flex items-center justify-center p-2 sm:p-6">
                    <div className="w-full max-w-md bg-[#11121d] border border-rose-500/25 rounded-2xl sm:rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl text-left">
                      <div className="text-center space-y-3">
                        <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
                          <div className="absolute inset-0 rounded-2xl bg-rose-500/20 blur-md" />
                          <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-tr from-rose-500/25 to-[#FF5500]/10 border border-rose-500/40 flex items-center justify-center text-rose-400 shadow-lg shadow-rose-500/20">
                            <Lock size={28} />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight text-white font-mono">
                            {privateAuthInitialized ? PRIVATE_FOLDER_LABEL : 'Set Private Folder Password'}
                          </h2>
                          <p className="text-xs text-slate-400 font-mono leading-relaxed max-w-sm mx-auto">
                            {privateAuthInitialized
                              ? 'This folder is protected by an independent password. Enter your Private Folder password to access its files.'
                              : 'Set an independent password (minimum 8 characters) to initialize and protect your Private Folder.'}
                          </p>
                        </div>
                      </div>

                      {privateAuthError && (
                        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-start gap-2 font-mono">
                          <AlertCircle size={15} className="shrink-0 mt-0.5" />
                          <span>{privateAuthError}</span>
                        </div>
                      )}

                      {!showPrivateAdminReset ? (
                        <form onSubmit={handleUnlockPrivateFolder} className="space-y-4">
                          <div className="space-y-1.5">
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                              {privateAuthInitialized ? 'Private Folder Password' : 'New Private Folder Password (min 8 chars)'}
                            </label>
                            <div className="relative">
                              <input
                                ref={privatePasswordInputRef}
                                type={showPrivatePassword ? 'text' : 'password'}
                                value={privatePasswordInput}
                                onChange={(e) => {
                                  setPrivatePasswordInput(e.target.value);
                                  setPrivateAuthError(null);
                                }}
                                placeholder={privateAuthInitialized ? 'Enter Private Folder password...' : 'Create Private Folder password...'}
                                autoFocus
                                autoComplete="off"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                disabled={isPrivateAuthenticating}
                                className="w-full bg-[#08090f] border border-white/15 focus:border-rose-500 rounded-xl pl-4 pr-10 py-3 text-xs text-white placeholder-slate-500 outline-none transition-all font-mono"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPrivatePassword(!showPrivatePassword)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 cursor-pointer"
                                title={showPrivatePassword ? 'Hide password' : 'Show password'}
                                aria-label={showPrivatePassword ? 'Hide password' : 'Show password'}
                              >
                                {showPrivatePassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                          </div>

                          {!privateAuthInitialized && (
                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                                Confirm Private Folder Password
                              </label>
                              <input
                                type={showPrivatePassword ? 'text' : 'password'}
                                value={confirmPrivateSetupInput}
                                onChange={(e) => {
                                  setConfirmPrivateSetupInput(e.target.value);
                                  setPrivateAuthError(null);
                                }}
                                placeholder="Re-enter Private Folder password..."
                                autoComplete="new-password"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                disabled={isPrivateAuthenticating}
                                className="w-full bg-[#08090f] border border-white/15 focus:border-rose-500 rounded-xl px-4 py-3 text-xs text-white placeholder-slate-500 outline-none transition-all font-mono"
                              />
                            </div>
                          )}

                          <button
                            type="submit"
                            disabled={isPrivateAuthenticating}
                            className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px] shadow-[0_4px_20px_rgba(244,63,94,0.3)] transition-all"
                          >
                            {isPrivateAuthenticating ? (
                              <>
                                <RefreshCw size={14} className="animate-spin" />
                                <span>{privateAuthInitialized ? 'Verifying...' : 'Setting Up...'}</span>
                              </>
                            ) : (
                              <>
                                <Unlock size={14} />
                                <span>{privateAuthInitialized ? 'Unlock Private Folder' : 'Save & Unlock Private Folder'}</span>
                              </>
                            )}
                          </button>

                          {privateAuthInitialized && adminResetAvailable && (
                            <div className="text-center pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setShowPrivateAdminReset(true);
                                  setResetAdminKeyInput('');
                                  setResetNewPwInput('');
                                  setResetConfirmPwInput('');
                                  setResetError(null);
                                  setPrivateAuthError(null);
                                }}
                                className="text-[11px] font-mono text-slate-400 hover:text-rose-400 underline underline-offset-4 transition-colors cursor-pointer"
                              >
                                Forgot password? Reset with Admin Key
                              </button>
                            </div>
                          )}
                        </form>
                      ) : (
                        <form onSubmit={(e) => handleAdminResetPassword('private', e)} className="space-y-3.5">
                          {resetError && (
                            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-start gap-2 font-mono">
                              <AlertCircle size={15} className="shrink-0 mt-0.5" />
                              <span>{resetError}</span>
                            </div>
                          )}
                          <div className="space-y-1">
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                              Admin Key
                            </label>
                            <div className="relative">
                              <input
                                type={showPrivatePassword ? 'text' : 'password'}
                                value={resetAdminKeyInput}
                                onChange={(e) => {
                                  setResetAdminKeyInput(e.target.value);
                                  setResetError(null);
                                }}
                                placeholder="Enter Admin Key..."
                                autoComplete="off"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                disabled={isResettingPw}
                                className="w-full bg-[#08090f] border border-white/15 focus:border-rose-500 rounded-xl pl-4 pr-10 py-2.5 text-xs text-white placeholder-slate-500 outline-none font-mono"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPrivatePassword(!showPrivatePassword)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 cursor-pointer"
                                title={showPrivatePassword ? 'Hide values' : 'Show values'}
                                aria-label={showPrivatePassword ? 'Hide values' : 'Show values'}
                              >
                                {showPrivatePassword ? <EyeOff size={15} /> : <Eye size={15} />}
                              </button>
                            </div>
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                              New Private Folder Password (min 8 chars)
                            </label>
                            <input
                              type={showPrivatePassword ? 'text' : 'password'}
                              value={resetNewPwInput}
                              onChange={(e) => {
                                setResetNewPwInput(e.target.value);
                                setResetError(null);
                              }}
                              placeholder="Enter new Private Folder password..."
                              autoComplete="new-password"
                              autoCapitalize="none"
                              autoCorrect="off"
                              spellCheck={false}
                              disabled={isResettingPw}
                              className="w-full bg-[#08090f] border border-white/15 focus:border-rose-500 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-500 outline-none font-mono"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                              Confirm New Password
                            </label>
                            <input
                              type={showPrivatePassword ? 'text' : 'password'}
                              value={resetConfirmPwInput}
                              onChange={(e) => {
                                setResetConfirmPwInput(e.target.value);
                                setResetError(null);
                              }}
                              placeholder="Re-enter new Private Folder password..."
                              autoComplete="new-password"
                              autoCapitalize="none"
                              autoCorrect="off"
                              spellCheck={false}
                              disabled={isResettingPw}
                              className="w-full bg-[#08090f] border border-white/15 focus:border-rose-500 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-500 outline-none font-mono"
                            />
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setShowPrivateAdminReset(false);
                                setResetError(null);
                              }}
                              className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-mono font-bold cursor-pointer"
                            >
                              Back
                            </button>
                            <button
                              type="submit"
                              disabled={isResettingPw}
                              className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                            >
                              <KeyRound size={14} />
                              <span>{isResettingPw ? 'Resetting...' : 'Reset & Unlock'}</span>
                            </button>
                          </div>
                        </form>
                      )}

                      <div className="pt-3 border-t border-white/10 flex items-center justify-between text-[11px] font-mono text-slate-500">
                        <span className="flex items-center gap-1.5">
                          <ShieldCheck size={13} className="text-rose-400" />
                          <span>Isolated Private Access</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSelectRegularFolder('All')}
                          className="text-slate-400 hover:text-white transition-colors cursor-pointer"
                        >
                          ← Back to Vault
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (isPrivateFolderSelected ? isLoadingPrivateItems : isLoadingItems) ? (
                  /* LOADING STATE */
                  <div className="h-full min-h-[320px] flex flex-col items-center justify-center text-center p-8 space-y-3">
                    <RefreshCw size={24} className="text-[#FF5500] animate-spin" />
                    <p className="text-xs font-mono text-slate-400">
                      {isPrivateFolderSelected ? 'Loading Private Folder documents...' : 'Loading Vault documents...'}
                    </p>
                  </div>
                ) : activeDisplayedItems.length === 0 ? (
                  /* EMPTY FOLDER STATE */
                  <div className="h-full min-h-[350px] flex flex-col items-center justify-center text-center p-8 space-y-3">
                    <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-500">
                      {isPrivateFolderSelected ? <Lock size={26} className="text-emerald-400" /> : <FolderOpen size={28} />}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-white font-mono uppercase">
                        {isPrivateFolderSelected ? 'Private Folder is Empty' : 'Folder is Empty'}
                      </h4>
                      <p className="text-xs text-slate-500 mt-1 max-w-sm">
                        {(isPrivateFolderSelected ? privateSearchQuery : searchQuery)
                          ? 'No documents match your query. Try clearing the search bar.'
                          : isPrivateFolderSelected
                            ? 'No private files stored yet. Click "New Private Note" or "Upload Private File" above to add protected files.'
                            : 'No documents inside this knowledge folder yet. Click "New Text File" or "Upload File" above.'}
                      </p>
                    </div>
                  </div>
                ) : viewMode === 'grid' ? (
                  /* GRID VIEW (Lightweight GPU-friendly cards for zero-lag scrolling & instant folder switches) */
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
                    {activeDisplayedItems.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => {
                          setSelectedItem(item);
                          setActiveModal('view_item');
                        }}
                        className="group relative bg-[#131422]/95 hover:bg-[#18192a] border border-white/10 hover:border-[#FF5500]/50 rounded-2xl p-4 transition-colors duration-150 flex flex-col justify-between shadow-sm hover:shadow-[0_8px_25px_rgba(255,85,0,0.15)] text-left cursor-pointer"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                              {getFileIcon(item.fileType)}
                            </div>
                            <div className="flex items-center gap-1.5">
                              {(item.isProtected || isPrivateFolderSelected) && (
                                <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20 font-bold flex items-center gap-1">
                                  <Lock size={10} />
                                  Private
                                </span>
                              )}
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/5 text-slate-400 border border-white/5 truncate max-w-[130px]">
                                {isPrivateFolderSelected
                                  ? item.folder && item.folder !== PRIVATE_FOLDER_LABEL
                                    ? item.folder
                                    : DEFAULT_PRIVATE_SUBFOLDER
                                  : item.folder || '01 – Windows'}
                              </span>
                            </div>
                          </div>

                          <div>
                            <h3 className="text-sm font-bold text-white group-hover:text-[#FF5500] transition-colors line-clamp-1 font-mono">
                              {item.name}
                            </h3>
                            <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                              {item.description ||
                                (item.content
                                  ? item.content.replace(/\s+/g, ' ').trim().slice(0, 140)
                                  : isPrivateFolderSelected
                                    ? 'Protected private document.'
                                    : 'Technical procedure document.')}
                            </p>
                          </div>
                        </div>

                        {/* Card Actions Footer */}
                        <div className="pt-3 mt-3 border-t border-white/5 flex items-center justify-between text-[11px] text-slate-500 font-mono">
                          <span className="flex items-center gap-1.5">
                            <span>{formatBytes(item.sizeBytes)}</span>
                            <span className="uppercase text-[9px] px-1.5 py-0.5 rounded bg-white/5 text-slate-400">
                              {item.fileType}
                            </span>
                          </span>

                          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedItem(item);
                                setActiveModal('view_item');
                              }}
                              title="Open & Read"
                              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                            >
                              <Eye size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownload(item)}
                              title="Download File"
                              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-[#FF5500] cursor-pointer"
                            >
                              <Download size={13} />
                            </button>
                            {canEditAndUpload && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setItemToRename(item);
                                    setRenameInputValue(item.name);
                                    setActiveModal('rename_item');
                                  }}
                                  title="Rename"
                                  className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                                >
                                  <Edit size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setItemToDelete(item);
                                    setActiveModal('delete_confirm');
                                  }}
                                  title="Delete Document"
                                  className="p-1.5 rounded-lg hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  /* LIST VIEW (File → Folder → Type → Date → Action) */
                  <div className="space-y-1.5">
                    <div className="hidden md:grid grid-cols-12 gap-3 px-4 py-2 text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 border-b border-white/10 bg-white/5 rounded-xl">
                      <div className="col-span-5">File</div>
                      <div className="col-span-2">Folder</div>
                      <div className="col-span-1 text-center">Type</div>
                      <div className="col-span-2">Date</div>
                      <div className="col-span-2 text-right">Action</div>
                    </div>

                    {activeDisplayedItems.map((item) => (
                      <div
                        key={item.id}
                        className="group bg-[#131422]/90 hover:bg-[#18192a] border border-white/10 hover:border-[#FF5500]/40 rounded-xl p-3 grid grid-cols-1 md:grid-cols-12 items-center gap-3 transition-colors text-left"
                      >
                        {/* File (col-span-5) */}
                        <div
                          onClick={() => {
                            setSelectedItem(item);
                            setActiveModal('view_item');
                          }}
                          className="col-span-1 md:col-span-5 flex items-center gap-3 min-w-0 cursor-pointer"
                        >
                          <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center shrink-0">
                            {getFileIcon(item.fileType)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h4 className="text-xs sm:text-sm font-bold text-white group-hover:text-[#FF5500] truncate font-mono">
                                {item.name}
                              </h4>
                              {(item.isProtected || isPrivateFolderSelected) && (
                                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-400 font-bold">
                                  Private
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400 truncate max-w-xs">
                              {item.description || formatBytes(item.sizeBytes)}
                            </p>
                          </div>
                        </div>

                        {/* Folder (col-span-2) */}
                        <div className="col-span-1 md:col-span-2 flex items-center">
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-white/5 text-slate-300 border border-white/5 truncate max-w-full">
                            {isPrivateFolderSelected
                              ? item.folder && item.folder !== PRIVATE_FOLDER_LABEL
                                ? item.folder
                                : DEFAULT_PRIVATE_SUBFOLDER
                              : item.folder || '01 – Windows'}
                          </span>
                        </div>

                        {/* Type (col-span-1) */}
                        <div className="col-span-1 md:col-span-1 text-left md:text-center">
                          <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-[#FF5500]/10 text-[#FF5500] border border-[#FF5500]/20">
                            {item.fileType}
                          </span>
                        </div>

                        {/* Date (col-span-2) */}
                        <div className="col-span-1 md:col-span-2 text-xs font-mono text-slate-400">
                          {formatDate(item.updatedAt)}
                        </div>

                        {/* Actions (col-span-2) */}
                        <div className="col-span-1 md:col-span-2 flex items-center justify-end gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedItem(item);
                              setActiveModal('view_item');
                            }}
                            title="Preview / Read Document"
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white"
                          >
                            <Eye size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownload(item)}
                            title="Download Document"
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 hover:text-[#FF5500]"
                          >
                            <Download size={13} />
                          </button>
                          {canEditAndUpload && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setItemToRename(item);
                                  setRenameInputValue(item.name);
                                  setActiveModal('rename_item');
                                }}
                                title="Rename"
                                className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
                              >
                                <Edit size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setItemToDelete(item);
                                  setActiveModal('delete_confirm');
                                }}
                                title="Delete Document"
                                className="p-1.5 rounded-lg hover:bg-rose-500/10 text-slate-400 hover:text-rose-400"
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </main>
          </div>
        )}

        {/* MODAL: VIEW DOCUMENT WITH PRIVATE PASSWORD LOCK SUPPORT */}
        {activeModal === 'view_item' && selectedItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-3xl max-h-[92dvh] bg-[#141524] border border-white/10 rounded-2xl md:rounded-3xl p-4 sm:p-7 flex flex-col shadow-2xl relative text-left">
              <div className="flex items-center justify-between border-b border-white/10 pb-4 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center text-[#FF5500]">
                    {getFileIcon(selectedItem.fileType)}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-white truncate font-mono">{selectedItem.name}</h3>
                    <p className="text-[11px] text-slate-400 font-mono">
                      {selectedItem.folder} • {formatBytes(selectedItem.sizeBytes)} • Updated {formatDate(selectedItem.updatedAt)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveModal('none');
                    setSelectedItem(null);
                  }}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Unlocked Document View */}
              <div className="flex-1 overflow-y-auto py-4 space-y-4">
                {selectedItem.description && (
                  <p className="text-xs text-slate-300 leading-relaxed bg-white/5 p-3 rounded-xl border border-white/5">
                    {selectedItem.description}
                  </p>
                )}

                {selectedItem.fileType === 'text' || selectedItem.content !== undefined ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                      <span>Text File Content</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(selectedItem.content || '');
                          showToast('Content copied to clipboard.');
                        }}
                        className="flex items-center gap-1 hover:text-white cursor-pointer"
                      >
                        <Copy size={11} />
                        <span>Copy Content</span>
                      </button>
                    </div>
                    <div className="p-4 rounded-xl bg-[#090a10] border border-white/10 text-xs text-slate-200 font-mono whitespace-pre-wrap break-words overflow-auto max-h-[55vh] leading-relaxed select-text">
                      {selectedItem.content && selectedItem.content.length > 0 ? (
                        renderDocumentContentWithLinks(selectedItem.content)
                      ) : (
                        <span className="text-slate-500 italic">
                          This text file is currently empty. Click &ldquo;Edit Document&rdquo; below to add content.
                        </span>
                      )}
                    </div>
                  </div>
                ) : (selectedItem.fileDataUrl || previewBlobUrl) && selectedItem.fileType.match(/jpg|jpeg|png|webp|gif|svg/i) ? (
                  <div className="flex justify-center p-2 rounded-xl bg-[#090a10] border border-white/10">
                    <img
                      src={selectedItem.fileDataUrl || previewBlobUrl || ''}
                      alt={selectedItem.name}
                      className="max-h-72 object-contain rounded-lg"
                    />
                  </div>
                ) : (
                  <div className="p-6 rounded-xl bg-white/5 border border-white/10 text-center space-y-2">
                    <File size={32} className="mx-auto text-slate-400" />
                    <p className="text-xs text-slate-300 font-mono">{selectedItem.originalFileName || selectedItem.name}</p>
                    <p className="text-[11px] text-slate-500">Download to view and run this file.</p>
                  </div>
                )}

                {/* Quick Move to Folder (Private items strictly move only among Private Sub-Folders) */}
                {canEditAndUpload &&
                  (isPrivateFolderSelected || selectedItem.id.startsWith('private_') ? (
                    <div className="flex items-center justify-between gap-3 text-xs font-mono bg-rose-500/10 p-3 rounded-xl border border-rose-500/20">
                      <span className="text-rose-200 flex items-center gap-1.5">
                        <Lock size={12} className="text-rose-400" />
                        Private Sub-Folder:
                      </span>
                      <select
                        value={
                          selectedItem.folder && selectedItem.folder !== PRIVATE_FOLDER_LABEL
                            ? selectedItem.folder
                            : DEFAULT_PRIVATE_SUBFOLDER
                        }
                        onChange={(e) => {
                          const newF = e.target.value;
                          handleMoveItemFolder(selectedItem, newF);
                          setSelectedItem({ ...selectedItem, folder: newF });
                        }}
                        className="bg-[#0a0b12] border border-rose-500/30 rounded-lg px-2.5 py-1 text-xs text-rose-100 outline-none cursor-pointer"
                      >
                        {displayPrivateFolders.map((f) => (
                          <option key={f.id} value={f.name}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 text-xs font-mono bg-white/5 p-3 rounded-xl border border-white/5">
                      <span className="text-slate-400">Knowledge Folder:</span>
                      <select
                        value={selectedItem.folder || '01 – Windows'}
                        onChange={(e) => {
                          const newF = e.target.value;
                          handleMoveItemFolder(selectedItem, newF);
                          setSelectedItem({ ...selectedItem, folder: newF });
                        }}
                        className="bg-[#0a0b12] border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white outline-none cursor-pointer"
                      >
                        {displayFolders.map((f) => (
                          <option key={f.id} value={f.name}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}

                {/* Clickable Safe HTTPS Links */}
                {selectedItem.links && selectedItem.links.filter((l) => isSafeExternalUrl(l.url)).length > 0 && (
                  <div className="space-y-2 pt-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 font-mono">
                      Referenced Resources & Downloads
                    </span>
                    <div className="space-y-1.5">
                      {selectedItem.links
                        .filter((link) => isSafeExternalUrl(link.url))
                        .map((link, idx) => (
                          <a
                            key={idx}
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between p-2.5 rounded-xl bg-white/5 hover:bg-[#FF5500]/15 text-xs text-[#FF5500] border border-white/5 transition-colors"
                          >
                            <span className="truncate font-mono">{link.title || link.url}</span>
                            <ExternalLink size={13} className="shrink-0" />
                          </a>
                        ))}
                    </div>
                  </div>
                )}
              </div>

              {/* View Actions Footer */}
              <div className="pt-3 border-t border-white/10 flex items-center justify-between shrink-0">
                {canEditAndUpload && (
                  <button
                    type="button"
                    onClick={() => {
                      setItemToDelete(selectedItem);
                      setActiveModal('delete_confirm');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-bold"
                  >
                    Delete
                  </button>
                )}

                <div className="flex items-center gap-2 ml-auto">
                  {canEditAndUpload && selectedItem.fileType === 'text' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDocName(selectedItem.name);
                        setDocDescription(selectedItem.description);
                        setDocCategory(selectedItem.category);
                        setDocFolder(
                          isPrivateFolderSelected || selectedItem.id.startsWith('private_')
                            ? selectedItem.folder && selectedItem.folder !== PRIVATE_FOLDER_LABEL
                              ? selectedItem.folder
                              : DEFAULT_PRIVATE_SUBFOLDER
                            : selectedItem.folder || '01 – Windows'
                        );
                        setDocContent(selectedItem.content || '');
                        setDocIsProtected(Boolean(selectedItem.isProtected));
                        setDocLinks(selectedItem.links || []);
                        setActiveModal('edit_text');
                      }}
                      className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold font-mono"
                    >
                      Edit Document
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDownload(selectedItem)}
                    className="px-4 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-bold font-mono flex items-center gap-1.5"
                  >
                    <Download size={13} />
                    <span>Download</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}



        {/* MODAL: FULL TEXT / DOCUMENT EDITOR WITH AUTO-SAVE */}
        {(activeModal === 'create_text' || activeModal === 'edit_text') && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-3xl max-h-[92dvh] bg-[#141524] border border-white/10 rounded-2xl md:rounded-3xl p-4 sm:p-7 flex flex-col shadow-2xl relative text-left">
              {/* Editor Header with Auto-Save Badge */}
              <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-white font-mono uppercase">
                    {isPrivateFolderSelected
                      ? activeModal === 'edit_text'
                        ? 'Edit Private Note'
                        : 'New Private Note'
                      : activeModal === 'edit_text'
                        ? 'Edit Knowledge Document'
                        : 'New Text Document'}
                  </h3>
                  {/* Auto-save status (disabled for Private Folder for zero local cache leakage) */}
                  <div className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-mono text-slate-400">
                    {isPrivateFolderSelected ? (
                      <span className="text-rose-300 font-bold">Private • No Local Cache</span>
                    ) : draftStatus === 'saving' ? (
                      <span className="text-amber-400 font-bold">Saving draft…</span>
                    ) : (
                      <span className="text-emerald-400 font-bold">✓ Draft saved {draftTime && `(${draftTime})`}</span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Editor Body */}
              <div className="flex-1 overflow-y-auto py-3 space-y-3">
                {/* Unsaved Draft Recovery Notice */}
                {recoverableDraft && (
                  <div className="p-3 rounded-xl bg-[#FF5500]/10 border border-[#FF5500]/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 text-white font-mono">
                      <Clock size={14} className="text-[#FF5500] shrink-0" />
                      <span>
                        Unsaved draft recovered from <strong>{new Date(recoverableDraft.lastSavedTimestamp).toLocaleTimeString()}</strong>.
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setDocContent(recoverableDraft.draftContent || '');
                          if (recoverableDraft.documentName) setDocName(recoverableDraft.documentName);
                          if (recoverableDraft.folder) setDocFolder(recoverableDraft.folder);
                          setRecoverableDraft(null);
                          showToast('Draft restored into editor.');
                        }}
                        className="px-3 py-1 rounded-lg bg-[#FF5500] hover:bg-[#FF4400] text-white font-mono font-bold text-[11px]"
                      >
                        Restore Draft
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            if (recoverableDraft?.id) {
                              localStorage.removeItem(recoverableDraft.id);
                            }
                          } catch {}
                          setRecoverableDraft(null);
                          showToast('Draft discarded.');
                        }}
                        className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-slate-300 hover:text-white font-mono text-[11px]"
                      >
                        Discard
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">Document Title</label>
                    <input
                      type="text"
                      value={docName}
                      onChange={(e) => setDocName(e.target.value)}
                      placeholder="e.g. Windows Troubleshooting Commands..."
                      required
                      className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">
                      {isPrivateFolderSelected ? 'Private Sub-Folder (Isolated)' : 'Knowledge Folder'}
                    </label>
                    {isPrivateFolderSelected ? (
                      <select
                        value={
                          docFolder && docFolder !== PRIVATE_FOLDER_LABEL
                            ? docFolder
                            : DEFAULT_PRIVATE_SUBFOLDER
                        }
                        onChange={(e) => setDocFolder(e.target.value)}
                        className="w-full bg-rose-500/10 border border-rose-500/30 focus:border-rose-400 rounded-xl px-3 py-2 text-xs text-rose-100 outline-none font-mono"
                      >
                        {displayPrivateFolders.map((f) => (
                          <option key={f.id} value={f.name} className="bg-[#0a0b12] text-white">
                            {f.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        value={docFolder}
                        onChange={(e) => setDocFolder(e.target.value)}
                        className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                      >
                        {displayFolders.map((f) => (
                          <option key={f.id} value={f.name}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">Description / Summary</label>
                  <input
                    type="text"
                    value={docDescription}
                    onChange={(e) => setDocDescription(e.target.value)}
                    placeholder="Short description for knowledge base indexing..."
                    className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                </div>

                {/* Markdown Formatting Toolbar */}
                <div className="p-2 rounded-xl bg-[#090a10] border border-white/10 flex items-center gap-1 flex-wrap text-xs">
                  <button
                    type="button"
                    onClick={() => setDocContent((prev) => prev + '\n# Heading 1\n')}
                    className="p-1.5 rounded hover:bg-white/10 text-slate-300"
                    title="Heading 1"
                  >
                    <Heading1 size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocContent((prev) => prev + '\n## Heading 2\n')}
                    className="p-1.5 rounded hover:bg-white/10 text-slate-300"
                    title="Heading 2"
                  >
                    <Heading2 size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocContent((prev) => prev + ' **bold text** ')}
                    className="p-1.5 rounded hover:bg-white/10 text-slate-300"
                    title="Bold"
                  >
                    <Bold size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocContent((prev) => prev + ' *italic text* ')}
                    className="p-1.5 rounded hover:bg-white/10 text-slate-300"
                    title="Italic"
                  >
                    <Italic size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocContent((prev) => prev + '\n- Bullet item\n')}
                    className="p-1.5 rounded hover:bg-white/10 text-slate-300"
                    title="Bullet List"
                  >
                    <List size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocContent((prev) => prev + '\n1. Numbered item\n')}
                    className="p-1.5 rounded hover:bg-white/10 text-slate-300"
                    title="Numbered List"
                  >
                    <ListOrdered size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocContent((prev) => prev + '\n```bash\n# Command here\n```\n')}
                    className="p-1.5 rounded hover:bg-white/10 text-slate-300"
                    title="Code Block"
                  >
                    <Code size={14} />
                  </button>

                  <div className="ml-auto flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono cursor-pointer">
                      <input
                        type="checkbox"
                        checked={docIsProtected}
                        onChange={(e) => setDocIsProtected(e.target.checked)}
                        className="rounded border-white/20 text-[#FF5500] focus:ring-0"
                      />
                      <span>Private File</span>
                    </label>
                  </div>
                </div>

                {/* Editor Textarea */}
                <div className="space-y-1">
                  <textarea
                    rows={10}
                    value={docContent}
                    onChange={(e) => setDocContent(e.target.value)}
                    placeholder="Write or paste commands, technical steps, instructions..."
                    className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl p-3 text-xs text-slate-200 outline-none font-mono leading-relaxed resize-y"
                  />
                </div>

                {/* Insert HTTPS Clickable Links */}
                <div className="p-3 rounded-xl bg-[#090a10] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase text-slate-300 font-mono flex items-center gap-1.5">
                      <LinkIcon size={12} className="text-[#FF5500]" />
                      {editingLinkIndex !== null ? 'Edit Referenced Resource Link' : 'Insert Validated HTTPS Resource / Drive Link'}
                    </span>
                    {editingLinkIndex !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLinkIndex(null);
                          setNewLinkTitle('');
                          setNewLinkUrl('');
                        }}
                        className="text-[10px] text-slate-400 hover:text-white underline font-mono"
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>

                  {linkInputError && <p className="text-xs text-rose-400 font-mono">{linkInputError}</p>}

                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                    <input
                      type="text"
                      value={newLinkTitle}
                      onChange={(e) => setNewLinkTitle(e.target.value)}
                      placeholder="Link display title (e.g. Download Windows Driver)..."
                      className="sm:col-span-2 bg-[#12131e] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none font-mono"
                    />
                    <input
                      type="url"
                      value={newLinkUrl}
                      onChange={(e) => setNewLinkUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      className="sm:col-span-2 bg-[#12131e] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleAddLinkToDoc}
                      className="sm:col-span-1 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-[#FF5500] text-white text-xs font-mono font-bold"
                    >
                      {editingLinkIndex !== null ? 'Update Link' : '+ Insert Link'}
                    </button>
                  </div>

                  {/* Attached Links List with Edit/Remove */}
                  {docLinks.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-white/5">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Attached Links ({docLinks.length}):</span>
                      <div className="space-y-1">
                        {docLinks.map((link, idx) => (
                          <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-[#141523] border border-white/5 text-xs font-mono">
                            <div className="flex items-center gap-2 truncate min-w-0">
                              <ExternalLink size={12} className="text-[#FF5500] shrink-0" />
                              <span className="text-white font-bold truncate">{link.title}</span>
                              <span className="text-slate-400 text-[11px] truncate">({link.url})</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0 ml-2">
                              <button
                                type="button"
                                onClick={() => handleStartEditLink(idx)}
                                title="Edit Link"
                                className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white"
                              >
                                <Edit size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveLinkFromDoc(idx)}
                                title="Remove Link"
                                className="p-1 rounded hover:bg-rose-500/10 text-slate-400 hover:text-rose-400"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Editor Action Buttons: Save, Save & Close, Cancel, Delete */}
              <div className="pt-3 border-t border-white/10 flex items-center justify-between flex-wrap gap-2 shrink-0">
                {activeModal === 'edit_text' && selectedItem && (
                  <button
                    type="button"
                    onClick={() => {
                      setItemToDelete(selectedItem);
                      setActiveModal('delete_confirm');
                    }}
                    className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-bold font-mono cursor-pointer"
                  >
                    Delete
                  </button>
                )}

                <div className="flex items-center flex-wrap gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setActiveModal('none')}
                    className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold font-mono cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveDocument(false)}
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold font-mono cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveDocument(true)}
                    className="px-4 sm:px-5 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-bold uppercase font-mono shadow-[0_2px_10px_rgba(255,85,0,0.3)] cursor-pointer"
                  >
                    Save &amp; Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: UPLOAD FILE SYSTEM (Pipeline: Select → Upload → Progress → Validate → Save → Success) */}
        {activeModal === 'upload_file' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-lg bg-[#141524] border border-white/10 rounded-2xl md:rounded-3xl p-5 sm:p-7 flex flex-col shadow-2xl relative text-left">
              <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
                <h3 className="text-sm sm:text-base font-bold text-white font-mono uppercase">
                  {isPrivateFolderSelected ? 'Upload File to Private Folder' : 'Upload File to Vault'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal('none');
                    setUploadStage('select');
                    setUploadFile(null);
                    setUploadName('');
                    setUploadDescription('');
                    setLastUploadedItem(null);
                  }}
                  className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Pipeline Step Tracker: Select → Upload → Progress → Validate → Save → Success */}
              <div className="py-3 border-b border-white/5 overflow-x-auto">
                <div className="flex items-center gap-1.5 text-[10px] font-mono whitespace-nowrap min-w-max">
                  <span className={`px-2 py-0.5 rounded-full ${uploadFile ? 'bg-emerald-500/20 text-emerald-400 font-bold' : 'bg-[#FF5500] text-white font-bold'}`}>
                    1. Select
                  </span>
                  <span className="text-slate-500">→</span>
                  <span className={`px-2 py-0.5 rounded-full ${uploadStage === 'upload' ? 'bg-[#FF5500] text-white font-bold' : uploadStage === 'progress' || uploadStage === 'validate' || uploadStage === 'save' || uploadStage === 'success' ? 'bg-emerald-500/20 text-emerald-400 font-bold' : 'bg-white/5 text-slate-400'}`}>
                    2. Upload
                  </span>
                  <span className="text-slate-500">→</span>
                  <span className={`px-2 py-0.5 rounded-full ${uploadStage === 'progress' ? 'bg-[#FF5500] text-white font-bold' : uploadStage === 'validate' || uploadStage === 'save' || uploadStage === 'success' ? 'bg-emerald-500/20 text-emerald-400 font-bold' : 'bg-white/5 text-slate-400'}`}>
                    3. Progress
                  </span>
                  <span className="text-slate-500">→</span>
                  <span className={`px-2 py-0.5 rounded-full ${uploadStage === 'validate' ? 'bg-[#FF5500] text-white font-bold' : uploadStage === 'save' || uploadStage === 'success' ? 'bg-emerald-500/20 text-emerald-400 font-bold' : 'bg-white/5 text-slate-400'}`}>
                    4. Validate
                  </span>
                  <span className="text-slate-500">→</span>
                  <span className={`px-2 py-0.5 rounded-full ${uploadStage === 'save' ? 'bg-[#FF5500] text-white font-bold' : uploadStage === 'success' ? 'bg-emerald-500/20 text-emerald-400 font-bold' : 'bg-white/5 text-slate-400'}`}>
                    5. Save
                  </span>
                  <span className="text-slate-500">→</span>
                  <span className={`px-2 py-0.5 rounded-full ${uploadStage === 'success' ? 'bg-emerald-500 text-slate-950 font-bold' : 'bg-white/5 text-slate-400'}`}>
                    6. Success
                  </span>
                </div>
              </div>

              {uploadStage === 'success' && lastUploadedItem ? (
                /* Success Card View */
                <div className="py-4 space-y-4">
                  <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-3">
                    <div className="flex items-center gap-2.5 text-emerald-400 font-mono font-bold text-xs">
                      <CheckCircle2 size={16} />
                      <span>File Uploaded &amp; Synchronized Successfully!</span>
                    </div>

                    <div className="p-3 bg-[#0a0b12] rounded-xl space-y-2 text-xs font-mono border border-white/5">
                      <div className="flex justify-between text-slate-400">
                        <span>File Name:</span>
                        <span className="text-white font-bold truncate max-w-[200px]">{lastUploadedItem.name}</span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>File Type:</span>
                        <span className="uppercase text-[#FF5500] font-bold">{lastUploadedItem.fileType}</span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>File Size:</span>
                        <span className="text-white">{formatBytes(lastUploadedItem.sizeBytes)}</span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>Upload Progress:</span>
                        <span className="text-emerald-400 font-bold">100% Completed</span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>Upload Status:</span>
                        <span className="text-emerald-400 font-bold">Active in Vault</span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>Date:</span>
                        <span className="text-white">{formatDate(lastUploadedItem.createdAt)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 flex-wrap pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => {
                        const uploaded = lastUploadedItem;
                        setUploadStage('select');
                        setUploadFile(null);
                        setUploadName('');
                        setUploadDescription('');
                        setLastUploadedItem(null);
                        setSelectedItem(uploaded);
                        setActiveModal('view_item');
                      }}
                      className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye size={13} />
                      <span>View File</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload(lastUploadedItem)}
                      className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download size={13} />
                      <span>Download File</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveModal('none');
                        setUploadStage('select');
                        setUploadFile(null);
                        setUploadName('');
                        setUploadDescription('');
                        setLastUploadedItem(null);
                      }}
                      className="px-5 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-bold uppercase font-mono cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                /* Upload Form View */
                <form onSubmit={handleUploadFile} className="py-4 space-y-4">
                  <div className="border-2 border-dashed border-white/15 hover:border-[#FF5500] rounded-2xl p-6 text-center transition-colors">
                    <input
                      type="file"
                      id="vault-file-upload-input"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          setUploadFile(f);
                          setUploadStage('upload');
                          if (!uploadName) setUploadName(f.name);
                        }
                      }}
                    />
                    <label htmlFor="vault-file-upload-input" className="cursor-pointer block space-y-2">
                      <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-[#FF5500] mx-auto">
                        <Upload size={22} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-white font-mono">
                          {uploadFile ? uploadFile.name : 'Click to select file or drag & drop'}
                        </p>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {uploadFile
                            ? `${formatBytes(uploadFile.size)} • File selected for upload`
                            : 'Supports TXT, PDF, DOC, DOCX, XLS, XLSX, CSV, ZIP, JPG, PNG, WebP, SVG, etc.'}
                        </p>
                      </div>
                    </label>
                  </div>

                  {/* Progress & Validation Status Indicator */}
                  {isUploading && (
                    <div className="p-3 bg-[#0a0b12] rounded-xl border border-white/10 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-[#FF5500] font-bold">{uploadStatusText}</span>
                        <span className="text-white font-bold">{uploadProgress}%</span>
                      </div>
                      <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
                        <div
                          className="bg-[#FF5500] h-full rounded-full transition-all duration-300"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">Display Name</label>
                      <input
                        type="text"
                        value={uploadName}
                        onChange={(e) => setUploadName(e.target.value)}
                        placeholder="File display name..."
                        className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">
                        {isPrivateFolderSelected ? 'Private Sub-Folder' : 'Target Folder'}
                      </label>
                      {isPrivateFolderSelected ? (
                        <select
                          value={
                            uploadFolder && uploadFolder !== PRIVATE_FOLDER_LABEL
                              ? uploadFolder
                              : DEFAULT_PRIVATE_SUBFOLDER
                          }
                          onChange={(e) => setUploadFolder(e.target.value)}
                          className="w-full bg-rose-500/10 border border-rose-500/30 focus:border-rose-400 rounded-xl px-3 py-2 text-xs text-rose-100 outline-none font-mono"
                        >
                          {displayPrivateFolders.map((f) => (
                            <option key={f.id} value={f.name} className="bg-[#0a0b12] text-white">
                              {f.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <select
                          value={uploadFolder}
                          onChange={(e) => setUploadFolder(e.target.value)}
                          className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                        >
                          {displayFolders.map((f) => (
                            <option key={f.id} value={f.name}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>

                  <div className="pt-2 flex items-center justify-end gap-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => setActiveModal('none')}
                      className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold font-mono"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isUploading || !uploadFile}
                      className="px-5 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-bold uppercase font-mono disabled:opacity-50"
                    >
                      {isUploading ? 'Uploading & Validating...' : 'Upload File'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* MODAL: DELETE CONFIRMATION – COMPLETELY FIXED */}
        {activeModal === 'delete_confirm' && itemToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-md bg-[#141524] border border-white/10 rounded-2xl md:rounded-3xl p-6 space-y-4 shadow-2xl relative text-left">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 shrink-0">
                  <Trash2 size={20} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white font-mono uppercase">Confirm Document Deletion</h3>
                  <p className="text-xs text-slate-400">This action cannot be undone.</p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-white/5 border border-white/5 text-xs text-slate-300 font-mono space-y-1">
                <p className="text-white font-bold truncate">{itemToDelete.name}</p>
                <p className="text-[11px] text-slate-500">{itemToDelete.folder} • {formatBytes(itemToDelete.sizeBytes)}</p>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal('none');
                    setItemToDelete(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold font-mono"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={handleConfirmDelete}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold uppercase font-mono disabled:opacity-50"
                >
                  {isDeleting ? 'Deleting...' : 'Delete Permanently'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: RENAME ITEM */}
        {activeModal === 'rename_item' && itemToRename && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-md bg-[#141524] border border-white/10 rounded-2xl md:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl relative text-left">
              <h3 className="text-sm font-bold text-white font-mono uppercase">Rename Document</h3>
              <form onSubmit={handleRenameSubmit} className="space-y-3">
                <input
                  type="text"
                  value={renameInputValue}
                  onChange={(e) => setRenameInputValue(e.target.value)}
                  autoFocus
                  required
                  className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3.5 py-2.5 text-xs text-white outline-none font-mono"
                />
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setActiveModal('none')}
                    className="px-3 py-1.5 rounded-xl bg-white/5 text-slate-300 text-xs font-mono"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-xl bg-[#FF5500] text-white text-xs font-bold font-mono"
                  >
                    Save Name
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: CREATE FOLDER */}
        {activeModal === 'create_folder' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-md bg-[#141524] border border-white/10 rounded-2xl md:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl relative text-left">
              <h3 className="text-sm font-bold text-white font-mono uppercase">
                {isPrivateFolderSelected && isPrivateFolderUnlocked
                  ? 'Create Private Sub-Folder'
                  : 'Create Knowledge Folder'}
              </h3>
              <form onSubmit={handleCreateFolder} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">Folder Name</label>
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder={
                      isPrivateFolderSelected && isPrivateFolderUnlocked
                        ? 'e.g. Banking, Personal IDs, Confidential Notes...'
                        : 'e.g. 10 – Printers & Scanners...'
                    }
                    autoFocus
                    required
                    className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3.5 py-2.5 text-xs text-white outline-none font-mono"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setActiveModal('none')}
                    className="px-3 py-1.5 rounded-xl bg-white/5 text-slate-300 text-xs font-mono"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-xl bg-[#FF5500] text-white text-xs font-bold font-mono"
                  >
                    Create Folder
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: RENAME FOLDER */}
        {activeModal === 'rename_folder' && folderToRename && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-md bg-[#141524] border border-white/10 rounded-2xl md:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl relative text-left">
              <h3 className="text-sm font-bold text-white font-mono uppercase">
                {isPrivateFolderSelected && isPrivateFolderUnlocked
                  ? 'Rename Private Sub-Folder'
                  : 'Rename Knowledge Folder'}
              </h3>
              <form onSubmit={handleRenameFolderSubmit} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">Folder Name</label>
                  <input
                    type="text"
                    value={renameFolderName}
                    onChange={(e) => setRenameFolderName(e.target.value)}
                    placeholder="Enter new folder name..."
                    autoFocus
                    required
                    className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3.5 py-2.5 text-xs text-white outline-none font-mono"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModal('none');
                      setFolderToRename(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/5 text-slate-300 text-xs font-mono"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-xl bg-[#FF5500] text-white text-xs font-bold font-mono"
                  >
                    Update Folder
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: CHANGE MASTER PASSCODE */}
        {activeModal === 'change_password' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-md bg-[#141524] border border-white/10 rounded-2xl md:rounded-3xl p-5 sm:p-7 space-y-4 shadow-2xl relative text-left">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-sm font-bold text-white font-mono uppercase">Update Master Passcode</h3>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              {pwChangeStatus && (
                <div
                  className={`p-3 rounded-xl text-xs font-mono ${
                    pwChangeStatus.type === 'success'
                      ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                      : 'bg-rose-500/10 border border-rose-500/30 text-rose-400'
                  }`}
                >
                  {pwChangeStatus.text}
                </div>
              )}

              <form onSubmit={handleChangePassword} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">Current Passcode</label>
                  <input
                    type="password"
                    value={currentPwInput}
                    onChange={(e) => setCurrentPwInput(e.target.value)}
                    required
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">New Password (min 8 chars)</label>
                  <input
                    type="password"
                    value={newPwInput}
                    onChange={(e) => setNewPwInput(e.target.value)}
                    required
                    minLength={8}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">Confirm New Password</label>
                  <input
                    type="password"
                    value={confirmPwInput}
                    onChange={(e) => setConfirmPwInput(e.target.value)}
                    required
                    minLength={8}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full bg-[#0a0b12] border border-white/10 focus:border-[#FF5500] rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setActiveModal('none')}
                    className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-xs font-mono"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isChangingPw}
                    className="px-5 py-2 rounded-xl bg-[#FF5500] text-white text-xs font-bold uppercase font-mono disabled:opacity-50"
                  >
                    {isChangingPw ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: CHANGE PRIVATE FOLDER PASSWORD (Strictly accessible ONLY inside authenticated Private Folder) */}
        {activeModal === 'change_private_password' && isPrivateFolderSelected && isPrivateFolderUnlocked && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-md bg-[#141524] border border-rose-500/25 rounded-2xl md:rounded-3xl p-5 sm:p-7 space-y-4 shadow-2xl relative text-left">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <KeyRound size={16} className="text-emerald-400" />
                  <h3 className="text-sm font-bold text-white font-mono uppercase">Change Private Folder Password</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              <p className="text-[11px] text-slate-400 font-mono leading-relaxed">
                Enter your current Private Folder password to set a new independent password. Your main Vault password will remain unchanged.
              </p>

              {privatePwChangeStatus && (
                <div
                  className={`p-3 rounded-xl text-xs font-mono ${
                    privatePwChangeStatus.type === 'success'
                      ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                      : 'bg-rose-500/10 border border-rose-500/30 text-rose-400'
                  }`}
                >
                  {privatePwChangeStatus.text}
                </div>
              )}

              <form onSubmit={handleChangePrivatePassword} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">
                    Current Private Folder Password
                  </label>
                  <input
                    type="password"
                    value={currentPrivatePwInput}
                    onChange={(e) => setCurrentPrivatePwInput(e.target.value)}
                    required
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full bg-[#0a0b12] border border-white/10 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">
                    New Password (min 8 chars)
                  </label>
                  <input
                    type="password"
                    value={newPrivatePwInput}
                    onChange={(e) => setNewPrivatePwInput(e.target.value)}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full bg-[#0a0b12] border border-white/10 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    value={confirmPrivatePwInput}
                    onChange={(e) => setConfirmPrivatePwInput(e.target.value)}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full bg-[#0a0b12] border border-white/10 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setActiveModal('none')}
                    className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-mono"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isChangingPrivatePw}
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold uppercase font-mono disabled:opacity-50"
                  >
                    {isChangingPrivatePw ? 'Updating...' : 'Save New Password'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
