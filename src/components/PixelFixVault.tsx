import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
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
  const tokenRef = useRef<string | null>(null);

  const [passwordInput, setPasswordInput] = useState<string>('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isLoadingItems, setIsLoadingItems] = useState<boolean>(false);

  // Strict In-Memory Private Folder Session Token State (independent password, never persisted)
  const [privateToken, setPrivateToken] = useState<string | null>(null);
  const privateTokenRef = useRef<string | null>(null);
  const [privateItems, setPrivateItems] = useState<VaultItem[]>([]);
  const [isLoadingPrivateItems, setIsLoadingPrivateItems] = useState<boolean>(false);
  const [privatePasswordInput, setPrivatePasswordInput] = useState<string>('');
  const [privateAuthError, setPrivateAuthError] = useState<string | null>(null);
  const [isPrivateAuthenticating, setIsPrivateAuthenticating] = useState<boolean>(false);
  const [showPrivatePassword, setShowPrivatePassword] = useState<boolean>(false);
  const [privateSearchQuery, setPrivateSearchQuery] = useState<string>('');
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);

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
  const [folders, setFolders] = useState<VaultFolder[]>(() => {
    const merged: VaultFolder[] = [...KNOWLEDGE_BASE_FOLDERS];
    try {
      const saved = localStorage.getItem('tv_vault_custom_folders');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const existingNames = new Set(merged.map((f) => f.name));
          for (const f of parsed) {
            if (f && typeof f.name === 'string' && f.name.trim() && !existingNames.has(f.name.trim())) {
              merged.push({
                id: f.id || `folder_${existingNames.size}`,
                name: f.name.trim(),
                color: f.color || '#FF5500',
                createdAt: f.createdAt,
                updatedAt: f.updatedAt
              });
              existingNames.add(f.name.trim());
            }
          }
        }
      }
    } catch {}
    return merged;
  });
  const [technicalLinks, setTechnicalLinks] = useState<VaultLinkItem[]>([]);
  const [syncStatus, setSyncStatus] = useState<'connected' | 'connecting' | 'offline' | 'syncing'>('connected');
  const [lastSyncTime, setLastSyncTime] = useState<string>('Just now');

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

  // Helper Headers for Server Requests (strictly Bearer session token)
  const getAuthHeaders = useCallback(() => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }, [token]);

  // Helper Headers for Private Folder Requests (strictly dual-token authenticated)
  const getPrivateAuthHeaders = useCallback(() => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (privateToken) {
      headers['x-private-folder-token'] = privateToken;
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

  // Fetch Private Folder items strictly when BOTH Vault & Private Folder are authenticated
  useEffect(() => {
    if (!token || !privateToken || !isPrivateFolderSelected) {
      if (!privateToken) {
        setPrivateItems([]);
      }
      setIsLoadingPrivateItems(false);
      return;
    }

    let cancelled = false;
    const loadPrivateItems = async () => {
      setIsLoadingPrivateItems(true);
      try {
        const res = await fetch('/api/vault/private-folder/items', {
          headers: getPrivateAuthHeaders()
        });
        if (cancelled) return;

        if (res.status === 401 || res.status === 403) {
          lockPrivateFolder(true);
          setPrivateAuthError('Private Folder session expired. Please enter the Private Folder password again.');
          return;
        }

        const data = await res.json();
        if (data.success && Array.isArray(data.items)) {
          setPrivateItems(data.items);
          setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        } else {
          setPrivateItems([]);
        }
      } catch (err) {
        if (!cancelled) {
          console.warn('Private Folder items load notice:', err);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingPrivateItems(false);
        }
      }
    };

    loadPrivateItems();
    return () => {
      cancelled = true;
    };
  }, [token, privateToken, isPrivateFolderSelected, getPrivateAuthHeaders, lockPrivateFolder]);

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
        const res = await fetch(endpoint, { headers });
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

  // Authenticate Private Folder (Independent Server-Side Verification)
  const handleUnlockPrivateFolder = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!token) {
      setPrivateAuthError('Please unlock the Vault first.');
      return;
    }
    const effectivePassword = privatePasswordInput.trim();
    if (!effectivePassword) {
      setPrivateAuthError('Please enter the Private Folder password.');
      return;
    }

    setIsPrivateAuthenticating(true);
    setPrivateAuthError(null);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch('/api/vault/private-folder/auth', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ password: effectivePassword }),
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error('Unexpected server response');
      }

      const data = await res.json();
      if (res.status === 401) {
        setToken(null);
        setItems([]);
        setPrivateToken(null);
        setPrivateItems([]);
        setAuthError('Your Vault session expired. Please unlock the Vault again.');
        return;
      }

      if (!res.ok || !data.success || !data.privateToken) {
        setPrivateAuthError(data.error || 'Incorrect Private Folder password. Access denied.');
        return;
      }

      setPrivateToken(data.privateToken);
      setPrivatePasswordInput('');
      setPrivateAuthError(null);
      setShowPrivatePassword(false);
      showToast('Private Folder unlocked.');
    } catch (err: any) {
      clearTimeout(timeoutId);
      console.warn('[Private Folder Auth] Verification error:', err);
      setPrivateAuthError('Authentication failed. Please verify the Private Folder password and try again.');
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
        headers: getPrivateAuthHeaders(),
        body: JSON.stringify({
          currentPassword: currentPrivatePwInput,
          newPassword: newPrivatePwInput
        })
      });

      const data = await res.json();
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

  // Fetch Vault Items strictly when authenticated with a valid server session token
  useEffect(() => {
    if (!token) {
      setItems([]);
      setTechnicalLinks([]);
      setIsLoadingItems(false);
      return;
    }

    let cancelled = false;
    const loadAuthorizedItems = async () => {
      setIsLoadingItems(true);
      setSyncStatus('connecting');
      try {
        const res = await fetch('/api/vault/items', {
          headers: getAuthHeaders()
        });
        if (cancelled) return;

        if (res.status === 401 || res.status === 403) {
          setToken(null);
          setItems([]);
          setTechnicalLinks([]);
          setAuthError('Your Vault session expired. Please enter the password again.');
          return;
        }

        const data = await res.json();
        if (data.success && Array.isArray(data.items)) {
          setItems(data.items);
          setTechnicalLinks(INITIAL_TECHNICAL_LINKS);
          setSyncStatus('connected');
          setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        } else {
          setItems([]);
        }
      } catch (err) {
        if (!cancelled) {
          console.warn('Authorized vault items load notice:', err);
          setSyncStatus('offline');
        }
      } finally {
        if (!cancelled) {
          setIsLoadingItems(false);
        }
      }
    };

    loadAuthorizedItems();
    return () => {
      cancelled = true;
    };
  }, [token, getAuthHeaders]);

  // Strict Server-Side Password Authentication
  const handleAuthenticate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const effectivePassword = passwordInput.trim();
    if (!effectivePassword) {
      setAuthError('Please enter your Vault password.');
      return;
    }

    setIsAuthenticating(true);
    setAuthError(null);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch('/api/vault/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: effectivePassword }),
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error('Unexpected server response');
      }

      const data = await res.json();
      if (!res.ok || !data.success || !data.token) {
        setAuthError(data.error || 'Incorrect Vault password. Access denied.');
        return;
      }

      setToken(data.token);
      setPasswordInput('');
      setAuthError(null);
      setActiveModal('none');
      showToast('Vault unlocked securely.');
    } catch (err: any) {
      clearTimeout(timeoutId);
      console.warn('[Vault Auth] Verification error:', err);
      setAuthError('Authentication failed. Please verify your password and try again.');
    } finally {
      setIsAuthenticating(false);
    }
  };

  // Lock Vault and revoke both Vault and Private Folder server session tokens
  const handleLockVault = useCallback(async (redirectHome = false) => {
    const activeToken = tokenRef.current;
    const activePrivateToken = privateTokenRef.current;
    tokenRef.current = null;
    privateTokenRef.current = null;
    try {
      if (activeToken && activePrivateToken) {
        await fetch('/api/vault/private-folder/lock', {
          method: 'POST',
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
    setTechnicalLinks([]);
    setSelectedFolder('All');
    setActiveModal('none');
    setSelectedItem(null);
    setPasswordInput('');
    setAuthError(null);
    setPrivatePasswordInput('');
    setPrivateAuthError(null);
    setPrivateSearchQuery('');

    if (redirectHome) {
      if (onSessionTimeout) {
        onSessionTimeout();
      } else if (onBackToWebsite) {
        onBackToWebsite();
      } else {
        onClose();
      }
    } else {
      showToast('Vault locked securely.');
    }
  }, [onSessionTimeout, onBackToWebsite, onClose, showToast]);

  // Auto-logout timer: lock Vault and redirect to home page after 5 minutes of inactivity
  const lastActivityRef = useRef<number>(Date.now());

  useEffect(() => {
    if (!token) return;

    let hasLoggedOut = false;
    lastActivityRef.current = Date.now();

    const triggerInactivityLogout = () => {
      if (hasLoggedOut) return;
      hasLoggedOut = true;
      void handleLockVault(true);
    };

    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const scheduleLogoutTimer = () => {
      if (timeoutId) clearTimeout(timeoutId);
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = VAULT_INACTIVITY_TIMEOUT_MS - elapsed;
      if (remaining <= 0) {
        triggerInactivityLogout();
        return;
      }
      timeoutId = setTimeout(() => {
        const nowElapsed = Date.now() - lastActivityRef.current;
        if (nowElapsed >= VAULT_INACTIVITY_TIMEOUT_MS) {
          triggerInactivityLogout();
        } else {
          scheduleLogoutTimer();
        }
      }, remaining);
    };

    const handleUserActivity = () => {
      const now = Date.now();
      // Throttle timer resets to once per second for smooth performance
      if (now - lastActivityRef.current < 1000) return;
      if (now - lastActivityRef.current >= VAULT_INACTIVITY_TIMEOUT_MS) {
        triggerInactivityLogout();
        return;
      }
      lastActivityRef.current = now;
      scheduleLogoutTimer();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (Date.now() - lastActivityRef.current >= VAULT_INACTIVITY_TIMEOUT_MS) {
          triggerInactivityLogout();
        } else {
          scheduleLogoutTimer();
        }
      }
    };

    scheduleLogoutTimer();

    // Backup interval check in case timers are throttled while tab is backgrounded
    const guardInterval = setInterval(() => {
      if (Date.now() - lastActivityRef.current >= VAULT_INACTIVITY_TIMEOUT_MS) {
        triggerInactivityLogout();
      }
    }, 5000);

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

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      clearInterval(guardInterval);
      activityEvents.forEach((evt) => {
        window.removeEventListener(evt, handleUserActivity);
      });
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [token, handleLockVault]);

  // REAL-TIME SYNCHRONIZATION (Active strictly while authenticated)
  useEffect(() => {
    if (!token) {
      setSyncStatus('offline');
      return;
    }

    setSyncStatus('connected');
    let eventSource: EventSource | null = null;
    try {
      const params = new URLSearchParams();
      params.set('token', token);

      eventSource = new EventSource(`/api/vault/events?${params.toString()}`);
      eventSource.addEventListener('vault_update', () => {
        fetch('/api/vault/items', { headers: getAuthHeaders() })
          .then((r) => {
            if (r.status === 401) {
              setToken(null);
              return null;
            }
            return r.json();
          })
          .then((data) => {
            if (data && data.success && Array.isArray(data.items)) {
              setItems(data.items);
              setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
            }
          })
          .catch(() => {});
      });
      eventSource.onerror = () => {
        setSyncStatus('offline');
      };
      eventSource.onopen = () => {
        setSyncStatus('connected');
      };
    } catch {}

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [token, getAuthHeaders]);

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

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: existingId,
          name: docName.trim(),
          description: docDescription.trim(),
          category: isPrivateSave ? 'Private' : docCategory,
          folder: isPrivateSave ? PRIVATE_FOLDER_LABEL : docFolder,
          isProtected: isPrivateSave ? true : docIsProtected,
          content: docContent,
          links: docLinks
        })
      });
      if (res.status === 401 && isPrivateSave) {
        lockPrivateFolder(true);
        setActiveModal('none');
        showToast('Private Folder session expired. Please unlock again.');
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.success || !data.item) {
        throw new Error(data.error || 'Failed to save document.');
      }

      const savedItem: VaultItem = data.item;
      if (isPrivateSave) {
        setPrivateItems((prev) => [savedItem, ...prev.filter((p) => p.id !== savedItem.id)]);
      } else {
        setItems((prev) => [savedItem, ...prev.filter((p) => p.id !== savedItem.id)]);
        if (selectedFolder !== 'All' && savedItem.folder && selectedFolder !== savedItem.folder) {
          setSelectedFolder(savedItem.folder);
        }
        if (currentEditingDocIdRef.current) {
          localStorage.removeItem(`tv_vault_draft_${currentEditingDocIdRef.current}`);
        }
      }

      setRecoverableDraft(null);
      setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      showToast(
        isPrivateSave
          ? activeModal === 'edit_text'
            ? 'Private document updated securely.'
            : 'Private document saved securely.'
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

          const res = await fetch(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              name: uploadName.trim() || uploadFile.name,
              fileName: uploadFile.name,
              description: uploadDescription.trim(),
              category: isPrivateUpload ? 'Private' : uploadCategory,
              folder: isPrivateUpload ? PRIVATE_FOLDER_LABEL : uploadFolder,
              mimeType: uploadFile.type || 'application/octet-stream',
              base64Data: dataUrl
            })
          });
          if (res.status === 401 && isPrivateUpload) {
            lockPrivateFolder(true);
            setActiveModal('none');
            showToast('Private Folder session expired. Please unlock again.');
            return;
          }
          const data = await res.json();
          if (!res.ok || !data.success || !data.item) {
            throw new Error(data.error || 'Upload failed on server.');
          }

          const savedItem: VaultItem = data.item;
          if (isPrivateUpload) {
            setPrivateItems((prev) => [savedItem, ...prev.filter((p) => p.id !== savedItem.id)]);
          } else {
            setItems((prev) => [savedItem, ...prev.filter((p) => p.id !== savedItem.id)]);
            if (selectedFolder !== 'All' && savedItem.folder && selectedFolder !== savedItem.folder) {
              setSelectedFolder(savedItem.folder);
            }
          }
          setUploadProgress(100);
          setUploadStage('success');
          setUploadStatusText(
            isPrivateUpload ? 'File saved securely in Private Folder' : 'File saved & synchronized successfully'
          );
          setLastUploadedItem(savedItem);
          setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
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

      const res = await fetch(endpoint, {
        method: 'DELETE',
        headers
      });
      if (res.status === 401 && isPrivateItem) {
        lockPrivateFolder(true);
        setActiveModal('none');
        setItemToDelete(null);
        showToast('Private Folder session expired. Please unlock again.');
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete file.');
      }

      if (isPrivateItem) {
        setPrivateItems((prev) => prev.filter((it) => it.id !== itemToDelete.id));
      } else {
        setItems((prev) => prev.filter((it) => it.id !== itemToDelete.id));
      }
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

      const res = await fetch(endpoint, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: newName })
      });
      if (res.status === 401 && isPrivateItem) {
        lockPrivateFolder(true);
        setActiveModal('none');
        setItemToRename(null);
        showToast('Private Folder session expired. Please unlock again.');
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not rename item.');
      }
      const updated = data.item;
      if (isPrivateItem) {
        setPrivateItems((prev) => prev.map((it) => (it.id === itemToRename.id ? updated : it)));
      } else {
        setItems((prev) => prev.map((it) => (it.id === itemToRename.id ? updated : it)));
      }
      showToast(`Renamed to "${newName}" & synchronized.`);
      setActiveModal('none');
      setItemToRename(null);
    } catch (err: any) {
      showToast(err?.message || 'Could not rename item.');
    } finally {
      setSyncStatus('connected');
    }
  };

  // Persist custom folders locally
  const persistFolders = useCallback((nextFolders: VaultFolder[]) => {
    setFolders(nextFolders);
    try {
      localStorage.setItem('tv_vault_custom_folders', JSON.stringify(nextFolders));
    } catch {}
  }, []);

  // CREATE FOLDER
  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) {
      showToast('Please enter a folder name.');
      return;
    }

    const folderId = 'folder_' + Date.now();
    const now = new Date().toISOString();
    const newFolder: VaultFolder = {
      id: folderId,
      name: newFolderName.trim(),
      color: newFolderColor,
      createdAt: now,
      updatedAt: now
    };

    persistFolders([...folders, newFolder]);
    showToast(`Folder "${newFolder.name}" created.`);
    setNewFolderName('');
    setActiveModal('none');
    setSelectedFolder(newFolder.name);
  };

  // DELETE FOLDER
  const handleDeleteFolder = async (folderName: string) => {
    if (folderName === 'All') return;
    persistFolders(folders.filter((f) => f.name !== folderName));
    const itemsInFolder = items.filter((it) => it.folder === folderName);
    for (const it of itemsInFolder) {
      fetch(`/api/vault/items/${encodeURIComponent(it.id)}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ folder: '01 – Windows' })
      }).catch(() => {});
    }
    setItems((prev) => prev.map((it) => (it.folder === folderName ? { ...it, folder: '01 – Windows' } : it)));
    showToast(`Folder "${folderName}" removed.`);
    setSelectedFolder('All');
  };

  // RENAME FOLDER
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

    persistFolders(folders.map((f) => (f.id === folderToRename.id ? { ...f, name: newName, updatedAt: new Date().toISOString() } : f)));
    const itemsInFolder = items.filter((it) => it.folder === oldName);
    for (const it of itemsInFolder) {
      fetch(`/api/vault/items/${encodeURIComponent(it.id)}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ folder: newName })
      }).catch(() => {});
    }
    setItems((prev) => prev.map((it) => (it.folder === oldName ? { ...it, folder: newName } : it)));
    showToast(`Folder renamed to "${newName}".`);
    if (selectedFolder === oldName) setSelectedFolder(newName);
    setActiveModal('none');
    setFolderToRename(null);
  };

  // MOVE ITEM TO FOLDER (Server-Mediated)
  const handleMoveItemFolder = async (item: VaultItem, targetFolder: string) => {
    try {
      const res = await fetch(`/api/vault/items/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ folder: targetFolder })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not move item.');
      setItems((prev) => prev.map((it) => (it.id === item.id ? data.item : it)));
      showToast(`Moved "${item.name}" to ${targetFolder}.`);
    } catch {
      showToast('Could not move item.');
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
        headers: getAuthHeaders(),
        body: JSON.stringify({
          currentPassword: currentPwInput,
          newPassword: newPwInput
        })
      });

      const data = await res.json();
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

      const res = await fetch(endpoint, { headers });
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

  // Filtered Regular Vault Items (Strictly excludes Private Folder items)
  const filteredItems = useMemo(() => {
    if (isPrivateFolderSelected) return [];
    return items.filter((item) => {
      if (selectedFolder !== 'All') {
        const itemFolder = item.folder || '01 – Windows';
        if (itemFolder !== selectedFolder) return false;
      }
      const q = searchQuery.toLowerCase().trim();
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
  }, [items, selectedFolder, searchQuery, isPrivateFolderSelected]);

  // Filtered Private Folder Items (Strictly populated only while Private Folder is unlocked)
  const filteredPrivateItems = useMemo(() => {
    if (!isPrivateFolderUnlocked) return [];
    const q = privateSearchQuery.toLowerCase().trim();
    if (!q) return privateItems;
    return privateItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q)) ||
        (item.content && item.content.toLowerCase().includes(q)) ||
        (item.fileType && item.fileType.toLowerCase().includes(q))
    );
  }, [privateItems, privateSearchQuery, isPrivateFolderUnlocked]);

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
        <header className="px-4 py-3 sm:px-6 sm:py-3.5 border-b border-white/10 bg-[#11121d]/95 backdrop-blur-xl flex items-center justify-between gap-3 shrink-0 sticky top-0 z-40">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            {/* Back to Website Button or Embedded Indicator */}
            {!isEmbeddedTab ? (
              <button
                type="button"
                onClick={onBackToWebsite || onClose}
                className="px-2.5 py-1.5 sm:px-3 sm:py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 text-xs font-mono font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                title="Return to main portfolio website"
              >
                <ArrowLeft size={14} />
                <span className="hidden sm:inline">Back to Website</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-white/5 border border-white/10 text-[10px] font-mono shrink-0">
                <span className="w-2 h-2 rounded-full bg-[#FF5500] animate-pulse" />
                <span className="font-bold text-slate-300 uppercase tracking-widest hidden sm:inline">VAULT DESK</span>
              </div>
            )}

            {/* Vault Brand Title */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#FF5500] to-[#E04400] flex items-center justify-center text-white shadow-[0_0_15px_rgba(255,85,0,0.4)] shrink-0">
                <Lock size={15} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-xs sm:text-sm font-black uppercase tracking-wider text-white truncate font-mono">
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

          {/* Sync & Action Header Controls */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[10px] font-mono">
              {syncStatus === 'connected' ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-emerald-400 font-bold">LIVE SYNC ACTIVE</span>
                </>
              ) : syncStatus === 'syncing' ? (
                <>
                  <RefreshCw size={11} className="text-[#FF5500] animate-spin" />
                  <span className="text-[#FF5500] font-bold">SYNCING CHANGES...</span>
                </>
              ) : (
                <>
                  <span className="w-2 h-2 rounded-full bg-blue-400" />
                  <span className="text-blue-400 font-bold">KNOWLEDGE BASE</span>
                </>
              )}
            </div>

            {!isUnlocked ? (
              <div className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[10px] font-mono text-amber-400 font-bold whitespace-nowrap">
                <Lock size={12} className="text-amber-400 shrink-0" />
                <span>LOCKED</span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] font-mono font-bold uppercase whitespace-nowrap">
                  <ShieldCheck size={12} className="text-emerald-400 shrink-0" />
                  Unlocked
                </span>
                <button
                  type="button"
                  onClick={() => handleLockVault(false)}
                  title="Lock Vault & End Session"
                  className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 hover:text-white border border-rose-500/20 text-[11px] sm:text-xs font-mono flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs whitespace-nowrap"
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
                    Private Vault Locked
                  </h2>
                  <p className="text-xs text-slate-400 font-mono leading-relaxed max-w-sm mx-auto">
                    Enter your Vault password to unlock private text files, technical documentation, and stored resources.
                  </p>
                </div>
              </div>

              {authError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-start gap-2 font-mono">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <form onSubmit={(e) => handleAuthenticate(e)} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                    Vault Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={passwordInput}
                      onChange={(e) => {
                        setPasswordInput(e.target.value);
                        setAuthError(null);
                      }}
                      placeholder="Enter Vault password..."
                      autoFocus
                      autoComplete="current-password"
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

                <button
                  type="submit"
                  disabled={isAuthenticating || !passwordInput.trim()}
                  className="w-full py-3 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px] shadow-[0_4px_20px_rgba(255,85,0,0.3)] transition-all"
                >
                  {isAuthenticating ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <>
                      <Unlock size={14} />
                      <span>Unlock Vault</span>
                    </>
                  )}
                </button>
              </form>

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

              {/* Folder Header */}
              <div className="p-3 flex items-center justify-between text-xs font-mono text-slate-400 uppercase tracking-wider">
                <span className="font-bold flex items-center gap-1.5">
                  <FolderOpen size={13} className="text-[#FF5500]" />
                  Knowledge Folders
                </span>
                {canEditAndUpload && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewFolderName('');
                      setActiveModal('create_folder');
                    }}
                    title="Create New Folder"
                    className="p-1 rounded-md hover:bg-white/10 text-slate-300 hover:text-white"
                  >
                    <FolderPlus size={14} />
                  </button>
                )}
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
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteFolder(folder.name);
                            }}
                            title="Delete Folder"
                            className="opacity-0 group-hover:opacity-100 hover:text-rose-400 p-0.5"
                          >
                            <Trash2 size={11} />
                          </button>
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
                  <div className="flex items-center gap-2 flex-wrap">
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
                                ? PRIVATE_FOLDER_LABEL
                                : selectedFolder !== 'All'
                                  ? selectedFolder
                                  : '01 – Windows'
                            );
                            setDocContent('');
                            setDocIsProtected(isPrivateFolderSelected);
                            setDocLinks([]);
                            setActiveModal('create_text');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-[0_2px_12px_rgba(255,85,0,0.3)] cursor-pointer transition-all active:scale-95"
                        >
                          <Plus size={14} />
                          <span>{isPrivateFolderSelected ? 'New Private Note' : 'New Text File'}</span>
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
                                ? PRIVATE_FOLDER_LABEL
                                : selectedFolder !== 'All'
                                  ? selectedFolder
                                  : '03 – Drivers'
                            );
                            setActiveModal('upload_file');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 hover:text-white border border-white/10 text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
                        >
                          <Upload size={14} className="text-[#FF5500]" />
                          <span>{isPrivateFolderSelected ? 'Upload Private File' : 'Upload File'}</span>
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
                          className="px-3 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 hover:text-white border border-emerald-500/30 text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <KeyRound size={14} />
                          <span>Change Password</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => lockPrivateFolder(false)}
                          title="Lock Private Folder"
                          className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 hover:text-white border border-rose-500/25 text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Lock size={13} />
                          <span className="hidden sm:inline">Lock Folder</span>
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
                        className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 cursor-pointer"
                      >
                        <KeyRound size={15} />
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
                  Real-Time Cloud Sync: <span className="text-emerald-400 font-bold">{lastSyncTime}</span>
                </div>
              </div>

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
                            {PRIVATE_FOLDER_LABEL}
                          </h2>
                          <p className="text-xs text-slate-400 font-mono leading-relaxed max-w-sm mx-auto">
                            This folder is protected by an independent password. Enter your Private Folder password to access its files.
                          </p>
                        </div>
                      </div>

                      {privateAuthError && (
                        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-start gap-2 font-mono">
                          <AlertCircle size={15} className="shrink-0 mt-0.5" />
                          <span>{privateAuthError}</span>
                        </div>
                      )}

                      <form onSubmit={handleUnlockPrivateFolder} className="space-y-4">
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 font-mono">
                            Private Folder Password
                          </label>
                          <div className="relative">
                            <input
                              type={showPrivatePassword ? 'text' : 'password'}
                              value={privatePasswordInput}
                              onChange={(e) => {
                                setPrivatePasswordInput(e.target.value);
                                setPrivateAuthError(null);
                              }}
                              placeholder="Enter Private Folder password..."
                              autoFocus
                              autoComplete="off"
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

                        <button
                          type="submit"
                          disabled={isPrivateAuthenticating || !privatePasswordInput.trim()}
                          className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px] shadow-[0_4px_20px_rgba(244,63,94,0.3)] transition-all"
                        >
                          {isPrivateAuthenticating ? (
                            <>
                              <RefreshCw size={14} className="animate-spin" />
                              <span>Verifying...</span>
                            </>
                          ) : (
                            <>
                              <Unlock size={14} />
                              <span>Unlock Private Folder</span>
                            </>
                          )}
                        </button>
                      </form>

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
                  /* GRID VIEW */
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
                    {activeDisplayedItems.map((item) => (
                      <motion.div
                        key={item.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        onClick={() => {
                          setSelectedItem(item);
                          setActiveModal('view_item');
                        }}
                        className="group relative bg-[#131422]/95 hover:bg-[#18192a] border border-white/10 hover:border-[#FF5500]/50 rounded-2xl p-4 transition-all duration-200 flex flex-col justify-between shadow-sm hover:shadow-[0_8px_25px_rgba(255,85,0,0.15)] text-left cursor-pointer"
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
                                {isPrivateFolderSelected ? PRIVATE_FOLDER_LABEL : item.folder || '01 – Windows'}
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
                      </motion.div>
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
                            {isPrivateFolderSelected ? PRIVATE_FOLDER_LABEL : item.folder || '01 – Windows'}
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
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-3xl max-h-[90vh] bg-[#141524] border border-white/10 rounded-2xl md:rounded-3xl p-5 sm:p-7 flex flex-col shadow-2xl relative text-left">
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

                {/* Quick Move to Folder (Disabled for Private Folder items to preserve strict isolation) */}
                {canEditAndUpload &&
                  (isPrivateFolderSelected || selectedItem.id.startsWith('private_') ? (
                    <div className="flex items-center justify-between gap-3 text-xs font-mono bg-rose-500/10 p-3 rounded-xl border border-rose-500/20">
                      <span className="text-slate-300">Location:</span>
                      <span className="inline-flex items-center gap-1.5 text-rose-300 font-bold">
                        <Lock size={12} />
                        {PRIVATE_FOLDER_LABEL} (Isolated)
                      </span>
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
                        setDocFolder(selectedItem.folder || '01 – Windows');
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
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-3xl max-h-[92vh] bg-[#141524] border border-white/10 rounded-2xl md:rounded-3xl p-5 sm:p-7 flex flex-col shadow-2xl relative text-left">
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
                      {isPrivateFolderSelected ? 'Protected Folder' : 'Knowledge Folder'}
                    </label>
                    {isPrivateFolderSelected ? (
                      <div className="w-full bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2 text-xs text-rose-300 font-mono font-bold flex items-center gap-1.5">
                        <Lock size={12} />
                        <span>{PRIVATE_FOLDER_LABEL}</span>
                      </div>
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
              <div className="pt-3 border-t border-white/10 flex items-center justify-between shrink-0">
                {activeModal === 'edit_text' && selectedItem && (
                  <button
                    type="button"
                    onClick={() => {
                      setItemToDelete(selectedItem);
                      setActiveModal('delete_confirm');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-bold font-mono"
                  >
                    Delete Document
                  </button>
                )}

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setActiveModal('none')}
                    className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold font-mono"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveDocument(false)}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold font-mono"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveDocument(true)}
                    className="px-5 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF4400] text-white text-xs font-bold uppercase font-mono shadow-[0_2px_10px_rgba(255,85,0,0.3)]"
                  >
                    Save & Close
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
                      <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">Target Folder</label>
                      {isPrivateFolderSelected ? (
                        <div className="w-full bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2 text-xs text-rose-300 font-mono font-bold flex items-center gap-1.5">
                          <Lock size={12} />
                          <span>{PRIVATE_FOLDER_LABEL}</span>
                        </div>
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
              <h3 className="text-sm font-bold text-white font-mono uppercase">Create Knowledge Folder</h3>
              <form onSubmit={handleCreateFolder} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-300 font-mono">Folder Name</label>
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="e.g. 10 – Printers & Scanners..."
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
              <h3 className="text-sm font-bold text-white font-mono uppercase">Rename Knowledge Folder</h3>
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
