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
  DEFAULT_VAULT_FOLDER,
  INVALID_PASSWORD_TEXT,
  formatBytes,
  formatCountdown,
  formatShortDate,
  getItemTypeLabel,
  upsertItemList
} from './vault/vaultTypes';
import { vaultRequest, fetchVaultBlob, extractVaultErrorMessage } from './vault/vaultApi';
import { getVaultPalette } from './vault/vaultTheme';
import { VaultAuthGate } from './vault/VaultAuthGate';
import { VaultDashboardPanel } from './vault/VaultDashboardPanel';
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
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNeedsReload, setAuthNeedsReload] = useState(false);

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

  useEffect(() => { tokenRef.current = vaultToken; }, [vaultToken]);

  const openAdminVaultSession = useCallback(async (silent = false) => {
    if (!silent) setAuthError(null);
    const res = await vaultRequest('/api/vault/open', { method: 'POST', retry: true });
    if (res.ok && res.data?.success && res.data?.token) {
      setVaultToken(res.data.token);
      tokenRef.current = res.data.token;
      const exp = typeof res.data.expiresAt === 'number'
        ? res.data.expiresAt
        : Date.now() + ((Number(res.data.expiresIn) || 300) * 1000);
      setExpiresAt(exp);
      setRemainingSec(Math.max(0, Math.round((exp - Date.now()) / 1000)));
      setAuthError(null);
      setAuthNeedsReload(false);
      setInitialized(true);
      if (Array.isArray(res.data.items)) setItems(res.data.items);
      if (Array.isArray(res.data.folders)) setFolders(res.data.folders);
      if (res.data.settings) setVaultSettings((prev) => ({ ...prev, ...res.data.settings }));
    } else if (!silent) {
      setAuthError(res.errorMessage || 'Unable to load Vault Admin right now. Please try again.');
      setAuthNeedsReload(Boolean(res.needsPageReload));
    }
  }, []);

  useEffect(() => {
    void openAdminVaultSession(false);
  }, [openAdminVaultSession]);

  const clearSession = useCallback((reason?: string) => {
    setVaultToken(null);
    tokenRef.current = null;
    setExpiresAt(null);
    setRemainingSec(0);
    setItems([]);
    setFolders([]);
    if (reason) setAuthError(reason);
  }, []);

  const applyAuthSuccess = useCallback((data: any) => {
    setVaultToken(data.token);
    tokenRef.current = data.token;
    const exp = typeof data.expiresAt === 'number'
      ? data.expiresAt
      : Date.now() + ((Number(data.expiresIn) || 300) * 1000);
    setExpiresAt(exp);
    setRemainingSec(Math.max(0, Math.round((exp - Date.now()) / 1000)));
    setAuthError(null);
    setAuthNeedsReload(false);
    setInitialized(true);
    if (Array.isArray(data.items)) setItems(data.items);
    if (Array.isArray(data.folders)) setFolders(data.folders);
    if (data.settings) setVaultSettings((prev) => ({ ...prev, ...data.settings }));
  }, []);

  useEffect(() => {
    if (!vaultToken || !expiresAt) return;
    const tick = () => {
      const left = Math.max(0, Math.round((expiresAt - Date.now()) / 1000));
      setRemainingSec(left);
      if (left <= 60) {
        void openAdminVaultSession(true);
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [vaultToken, expiresAt, openAdminVaultSession]);

  const refreshFiles = useCallback(async () => {
    if (!tokenRef.current) return;
    setRefreshing(true);
    const res = await vaultRequest('/api/vault/items', { token: tokenRef.current, retry: true });
    setRefreshing(false);
    if (res.status === 401) {
      void openAdminVaultSession(true);
      return;
    }
    if (res.ok && res.data) {
      if (Array.isArray(res.data.items)) setItems(res.data.items);
      if (Array.isArray(res.data.folders)) setFolders(res.data.folders);
    }
  }, [openAdminVaultSession]);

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
    applyAuthSuccess(res.data);
    notify('success', 'Vault admin console unlocked.');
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
    applyAuthSuccess(res.data);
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
      applyAuthSuccess(res.data);
      notify('success', 'Main Vault password reset via owner verification.');
      return { ok: true };
    } catch {
      return { ok: false, error: 'Google sign-in was cancelled or failed. Try again or use Admin Key.' };
    }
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
    if (permanent) {
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      notify('success', 'Item permanently deleted.');
    } else if (res.data?.item) {
      setItems((prev) => upsertItemList(prev, res.data.item));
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

  if (!vaultToken) {
    return (
      <div className={`rounded-2xl border p-12 text-center space-y-4 ${p.panel}`}>
        {authError ? (
          <>
            <AlertCircle size={26} className={`mx-auto ${p.accentText}`} />
            <div className="space-y-1">
              <h3 className={`text-base font-semibold ${p.heading}`}>Unable to load Vault Admin</h3>
              <p className={`text-xs ${p.muted}`}>{authError}</p>
            </div>
            <button
              type="button"
              onClick={() => (authNeedsReload ? window.location.reload() : void openAdminVaultSession(false))}
              className={`h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${p.primaryBtn}`}
            >
              <RefreshCw size={14} /> {authNeedsReload ? 'Reload Page' : 'Retry'}
            </button>
          </>
        ) : (
          <>
            <RefreshCw size={22} className={`mx-auto animate-spin ${p.accentText}`} />
            <p className={`text-sm ${p.muted}`}>Opening TechVanta Vault Admin...</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className={`rounded-2xl border p-4 sm:p-6 space-y-5 ${p.panel} ${p.monoFont}`}>
      {/* Header */}
      <div className={`flex flex-wrap items-center justify-between gap-3 pb-4 border-b ${p.border}`}>
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${p.accentIconBox}`}>
            <Lock size={18} />
          </div>
          <div>
            <h2 className={`text-base font-semibold ${p.heading}`}>TechVanta Vault Admin</h2>
            <p className={`text-xs ${p.muted}`}>Storage overview, activity logs, and Main Vault management.</p>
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
          onSettingsUpdated={(s) => setVaultSettings((prev) => ({ ...prev, ...s }))}
          onSessionExpired={() => void openAdminVaultSession(true)}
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
                            <button type="button" onClick={() => void handleRestore(item)} title="Restore" className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer text-emerald-500 ${p.hoverBg}`}>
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
                          <button type="button" onClick={() => setConfirmItem(item)} title={showTrash ? 'Delete Forever' : 'Move to Trash'} className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} hover:text-rose-500 ${p.hoverBg}`}>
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
          onItemUploaded={(item) => setItems((prev) => upsertItemList(prev, item))}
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
