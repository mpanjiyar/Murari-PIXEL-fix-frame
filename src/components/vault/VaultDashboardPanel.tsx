import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  HardDrive,
  ShieldCheck,
  ShieldAlert,
  Activity,
  RefreshCw,
  LogOut,
  Save,
  Loader2,
  AlertCircle,
  Check,
  FolderOpen,
  Clock,
  SlidersHorizontal,
  Users,
  Radio,
  KeyRound,
  Shield,
  Trash2,
  DatabaseBackup,
  RotateCcw,
  Plus,
  History,
  FileClock,
  AlertTriangle
} from 'lucide-react';
import {
  VaultAdminOverview,
  VaultSettings,
  VaultPermissionsSummary,
  VaultBackupSnapshot,
  DuplicateMode,
  formatBytes,
  formatCountdown,
  formatExactDate,
  formatShortDate
} from './vaultTypes';
import { vaultRequest } from './vaultApi';
import { getVaultPalette } from './vaultTheme';
import { PasswordToggleButton } from './PasswordToggleButton';

export interface VaultDashboardPanelProps {
  vaultToken: string;
  currentTheme?: string;
  refreshTick?: number;
  onSettingsUpdated?: (settings: VaultSettings) => void;
  onSessionExpired?: () => void;
  onRestored?: () => void;
  onOpenTrash?: () => void;
  onOpenBackups?: () => void;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const VaultDashboardPanel: React.FC<VaultDashboardPanelProps> = ({
  vaultToken,
  currentTheme = 'normal',
  refreshTick = 0,
  onSettingsUpdated,
  onSessionExpired,
  onRestored,
  onOpenTrash,
  onOpenBackups,
  onNotify
}) => {
  const p = getVaultPalette(currentTheme, false);
  const ps = getVaultPalette(currentTheme, true);

  const tokenRef = useRef(vaultToken);
  const onSessionExpiredRef = useRef(onSessionExpired);
  const onSettingsUpdatedRef = useRef(onSettingsUpdated);
  const onRestoredRef = useRef(onRestored);
  const onNotifyRef = useRef(onNotify);
  const loadedOnceRef = useRef(false);

  useEffect(() => { tokenRef.current = vaultToken; }, [vaultToken]);
  useEffect(() => { onSessionExpiredRef.current = onSessionExpired; }, [onSessionExpired]);
  useEffect(() => { onSettingsUpdatedRef.current = onSettingsUpdated; }, [onSettingsUpdated]);
  useEffect(() => { onRestoredRef.current = onRestored; }, [onRestored]);
  useEffect(() => { onNotifyRef.current = onNotify; }, [onNotify]);

  const [overview, setOverview] = useState<VaultAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [logTab, setLogTab] = useState<'all' | 'logins' | 'files'>('all');
  const [logScopeFilter, setLogScopeFilter] = useState<'all' | 'main' | 'secret' | 'system'>('all');
  const [revokingJti, setRevokingJti] = useState<string | null>(null);

  const [backupLabel, setBackupLabel] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [confirmRestoreSnap, setConfirmRestoreSnap] = useState<VaultBackupSnapshot | null>(null);
  const [restoringSnapId, setRestoringSnapId] = useState<string | null>(null);
  const [checkingIntegrity, setCheckingIntegrity] = useState(false);

  const [mainTimeoutMinutes, setMainTimeoutMinutes] = useState(5);
  const [secretTimeoutMinutes, setSecretTimeoutMinutes] = useState(5);
  const [maxUploadMb, setMaxUploadMb] = useState(50);
  const [defaultDuplicateMode, setDefaultDuplicateMode] = useState<DuplicateMode>('rename');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);

  const [allowViewerDownloads, setAllowViewerDownloads] = useState(true);
  const [viewerPasswordEnabled, setViewerPasswordEnabled] = useState(false);
  const [viewerPwInput, setViewerPwInput] = useState('');
  const [showViewerPw, setShowViewerPw] = useState(false);
  const [savingPermissions, setSavingPermissions] = useState(false);

  const loadOverview = useCallback(async (silent = false) => {
    const activeToken = tokenRef.current;
    if (!activeToken) {
      setLoading(false);
      setError('Sign in as Administrator to view the Security Dashboard.');
      return;
    }
    if (silent || loadedOnceRef.current) setRefreshing(true);
    else setLoading(true);
    setError(null);
    const res = await vaultRequest<{ success: boolean; overview: VaultAdminOverview }>(
      '/api/vault/admin/overview',
      { token: activeToken, retry: true, passive: silent }
    );
    if (res.status === 401) {
      setLoading(false);
      setRefreshing(false);
      onSessionExpiredRef.current?.();
      return;
    }
    if (res.status === 403) {
      setError('Administrator privileges are required to view the Security Dashboard.');
    } else if (!res.ok || !res.data?.overview) {
      setError(res.errorMessage || 'Could not load dashboard metrics.');
    } else {
      const data = res.data.overview;
      loadedOnceRef.current = true;
      setOverview(data);
      setMainTimeoutMinutes(data.settings?.mainTimeoutMinutes ?? 5);
      setSecretTimeoutMinutes(data.settings?.secretTimeoutMinutes ?? 5);
      setMaxUploadMb(data.settings?.maxUploadMb ?? 50);
      setDefaultDuplicateMode(data.settings?.defaultDuplicateMode ?? 'rename');
      setRecoveryEmail(data.settings?.recoveryEmail || '');
      if (data.permissions) {
        setAllowViewerDownloads(Boolean(data.permissions.allowViewerDownloads));
        setViewerPasswordEnabled(Boolean(data.permissions.viewerPasswordEnabled));
      }
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void loadOverview(false);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadOverview(true);
      }
    }, 20000);
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadOverview(true);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [loadOverview]);

  useEffect(() => {
    if (refreshTick <= 0 || !loadedOnceRef.current) return;
    const timer = setTimeout(() => {
      if (document.visibilityState === 'visible') {
        void loadOverview(true);
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [refreshTick, loadOverview]);

  const handleVerifyIntegrity = async () => {
    setCheckingIntegrity(true);
    const res = await vaultRequest<{ success: boolean; storageHealth?: VaultAdminOverview['storageHealth'] }>(
      '/api/vault/admin/reconcile',
      { method: 'POST', token: tokenRef.current, retry: false }
    );
    setCheckingIntegrity(false);
    if (res.status === 401) {
      onSessionExpiredRef.current?.();
      return;
    }
    if (!res.ok || !res.data?.storageHealth) {
      onNotifyRef.current?.('error', res.errorMessage || 'Could not run storage integrity scan.');
      return;
    }
    const sh = res.data.storageHealth;
    setOverview((prev) => (prev ? { ...prev, storageHealth: sh } : prev));
    onNotifyRef.current?.(
      sh.status === 'healthy' ? 'success' : 'info',
      sh.status === 'healthy'
        ? 'Integrity check passed: all file references verified.'
        : `Integrity scan complete: ${sh.missingFilesCount} missing ref(s), ${sh.orphanedFilesCount} orphaned file(s).`
    );
  };

  const handleRevokeSession = async (jti: string, isCurrent: boolean, scope: 'main' | 'secret') => {
    setRevokingJti(jti);
    const res = await vaultRequest(`/api/vault/admin/sessions/${encodeURIComponent(jti)}/revoke`, {
      method: 'POST',
      token: tokenRef.current,
      retry: false
    });
    setRevokingJti(null);
    if (res.status === 401) {
      onSessionExpiredRef.current?.();
      return;
    }
    if (!res.ok) {
      onNotifyRef.current?.('error', res.errorMessage || 'Could not revoke session.');
      return;
    }
    onNotifyRef.current?.('success', scope === 'secret' ? 'Secret Vault session revoked.' : 'Session revoked.');
    if (isCurrent && scope === 'main') {
      onSessionExpiredRef.current?.();
      return;
    }
    void loadOverview(true);
  };

  const handleCreateBackup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setCreatingBackup(true);
    const label = backupLabel.trim() || 'manual-snapshot';
    const res = await vaultRequest<{ success: boolean; backup?: VaultBackupSnapshot }>(
      '/api/vault/admin/backups',
      {
        method: 'POST',
        token: tokenRef.current,
        body: { label },
        retry: false
      }
    );
    setCreatingBackup(false);
    if (res.status === 401) {
      onSessionExpiredRef.current?.();
      return;
    }
    if (!res.ok) {
      onNotifyRef.current?.('error', res.errorMessage || 'Could not create backup snapshot.');
      return;
    }
    setBackupLabel('');
    onNotifyRef.current?.('success', `Backup snapshot created (${res.data?.backup?.label || label}).`);
    void loadOverview(true);
  };

  const handleRestoreSnapshot = async (snapshot: VaultBackupSnapshot) => {
    setRestoringSnapId(snapshot.id);
    const res = await vaultRequest(`/api/vault/admin/backups/${encodeURIComponent(snapshot.id)}/restore`, {
      method: 'POST',
      token: tokenRef.current,
      body: { confirmRestore: true },
      retry: false
    });
    setRestoringSnapId(null);
    setConfirmRestoreSnap(null);
    if (res.status === 401) {
      onSessionExpiredRef.current?.();
      return;
    }
    if (!res.ok) {
      onNotifyRef.current?.('error', res.errorMessage || 'Could not restore backup snapshot.');
      return;
    }
    onNotifyRef.current?.('success', `Restored snapshot "${snapshot.label}". A pre-restore safety backup was saved.`);
    onRestoredRef.current?.();
    void loadOverview(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSaved(false);
    const safeMainTimeout = Number.isFinite(Number(mainTimeoutMinutes)) ? Math.max(1, Math.min(60, Math.round(Number(mainTimeoutMinutes)))) : 5;
    const safeSecretTimeout = Number.isFinite(Number(secretTimeoutMinutes)) ? Math.max(1, Math.min(60, Math.round(Number(secretTimeoutMinutes)))) : 5;
    const safeMaxUpload = Number.isFinite(Number(maxUploadMb)) ? Math.max(5, Math.min(50, Math.round(Number(maxUploadMb)))) : 50;
    const res = await vaultRequest<{ success: boolean; settings: VaultSettings; message?: string }>(
      '/api/vault/admin/settings',
      {
        method: 'POST',
        token: tokenRef.current,
        body: {
          mainTimeoutMinutes: safeMainTimeout,
          secretTimeoutMinutes: safeSecretTimeout,
          maxUploadMb: safeMaxUpload,
          defaultDuplicateMode,
          ...(recoveryEmail.trim() ? { recoveryEmail: recoveryEmail.trim() } : {})
        },
        retry: false
      }
    );
    setSavingSettings(false);
    if (res.status === 401) {
      onSessionExpiredRef.current?.();
      return;
    }
    if (!res.ok || !res.data?.settings) {
      onNotifyRef.current?.('error', res.errorMessage || 'Could not save policy settings.');
      return;
    }
    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 2500);
    onSettingsUpdatedRef.current?.(res.data.settings);
    onNotifyRef.current?.('success', 'Vault policy settings saved.');
    void loadOverview(true);
  };

  const handleSavePermissions = async (options: {
    toggleDownloads?: boolean;
    setViewerPassword?: string;
    disableViewerPassword?: boolean;
  }) => {
    setSavingPermissions(true);
    const body: Record<string, unknown> = {};
    if (typeof options.toggleDownloads === 'boolean') {
      body.allowViewerDownloads = options.toggleDownloads;
    }
    if (options.disableViewerPassword) {
      body.disableViewerAccess = true;
    } else if (typeof options.setViewerPassword === 'string') {
      const trimmed = options.setViewerPassword.trim();
      if (trimmed.length < 8) {
        setSavingPermissions(false);
        onNotifyRef.current?.('error', 'Viewer password must be at least 8 characters long.');
        return;
      }
      body.viewerPassword = trimmed;
    }
    const res = await vaultRequest<{ success: boolean; permissions?: VaultPermissionsSummary; message?: string }>(
      '/api/vault/admin/permissions',
      { method: 'POST', token: tokenRef.current, body, retry: false }
    );
    setSavingPermissions(false);
    if (res.status === 401) {
      onSessionExpiredRef.current?.();
      return;
    }
    if (!res.ok) {
      onNotifyRef.current?.('error', res.errorMessage || 'Could not update access permissions.');
      return;
    }
    if (res.data?.permissions) {
      setAllowViewerDownloads(Boolean(res.data.permissions.allowViewerDownloads));
      setViewerPasswordEnabled(Boolean(res.data.permissions.viewerPasswordEnabled));
    }
    if (options.setViewerPassword || options.disableViewerPassword) {
      setViewerPwInput('');
      setShowViewerPw(false);
    }
    onNotifyRef.current?.('success', res.data?.message || 'Access permissions updated.');
    void loadOverview(true);
  };

  if (loading) {
    return (
      <div className="space-y-5 motion-safe:animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className={`h-28 rounded-2xl border ${p.panel}`} />
          ))}
        </div>
        <div className={`h-64 rounded-2xl border ${p.panel}`} />
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className={`rounded-2xl border p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${p.dangerBox}`}>
        <div className="flex items-start gap-3">
          <AlertCircle size={18} className="shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-semibold">Dashboard unavailable</div>
            <div className="text-xs opacity-90 mt-0.5">{error || 'No metrics returned.'}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview(false)}
          className={`h-10 px-4 rounded-xl text-xs font-medium inline-flex items-center gap-2 cursor-pointer ${p.secondaryBtn}`}
        >
          <RefreshCw size={14} /> Retry
        </button>
      </div>
    );
  }

  const totalStorageBase = Math.max(1, overview.storage.totalLogicalBytes);
  const mainPct = Math.round((overview.storage.mainBytes / totalStorageBase) * 100);
  const secretPct = Math.round((overview.storage.secretBytes / totalStorageBase) * 100);
  const trashPct = Math.max(0, 100 - mainPct - secretPct);

  const trashTotalFiles = overview.trashSummary?.totalFiles ?? (overview.main.trashedFiles + overview.secret.trashedFiles);
  const trashTotalFolders = overview.trashSummary?.totalFolders ?? ((overview.main.trashedFolders ?? 0) + (overview.secret.trashedFolders ?? 0));
  const trashTotalBytes = overview.trashSummary?.totalBytes ?? overview.storage.trashBytes;

  const displayedLogs = (() => {
    if (logTab === 'logins') return overview.recentLogins || overview.auditLogs.filter((e) => /auth|login|unlock|lock|elevat|reset/i.test(e.event));
    if (logTab === 'files') return overview.fileAccessLogs || overview.auditLogs.filter((e) => /item|file|folder|doc|upload|download|trash|restore|backup/i.test(e.event));
    return overview.auditLogs.filter((entry) => (logScopeFilter === 'all' ? true : entry.scope === logScopeFilter));
  })();

  const backupHealth = overview.backups?.status === 'healthy';
  const snapshots = overview.backups?.recentSnapshots || [];

  return (
    <div className="space-y-6 vault-fade-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={`text-xl font-semibold leading-tight vault-font-display ${p.heading}`}>Security & Storage Dashboard</h2>
          <p className={`text-xs mt-1 leading-relaxed ${p.muted}`}>
            Real-time metrics, encrypted storage health, recovery snapshots, and isolated Secret Vault counts. Secret filenames stay hidden.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview(true)}
          disabled={refreshing}
          className={`h-9 px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${p.secondaryBtn}`}
        >
          <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className={`vault-card-opt rounded-2xl border p-5 space-y-3 ${p.panel}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${p.muted}`}>
            <span>Encrypted Storage</span>
            <HardDrive size={15} className={p.accentText} />
          </div>
          <div className={`text-2xl font-semibold tabular-nums vault-font-display ${p.heading}`}>
            {formatBytes(overview.storage.totalLogicalBytes)}
          </div>
          <div className={`h-1.5 rounded-full overflow-hidden flex ${p.subtleSurface}`}>
            <div className={`h-full ${p.accentProgress}`} style={{ width: `${mainPct}%` }} />
            <div className={`h-full ${p.isMono ? 'bg-zinc-500' : 'bg-violet-500'}`} style={{ width: `${secretPct}%` }} />
            <div className={`h-full ${p.isMono ? 'bg-zinc-700' : 'bg-amber-500/80'}`} style={{ width: `${trashPct}%` }} />
          </div>
          <div className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] tabular-nums ${p.muted}`}>
            <span>Main {formatBytes(overview.storage.mainBytes)}</span>
            <span>Secret {formatBytes(overview.storage.secretBytes)}</span>
            <span>Trash {formatBytes(overview.storage.trashBytes)}</span>
          </div>
        </div>

        <div className={`rounded-2xl border p-5 space-y-2.5 ${p.panel}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${p.muted}`}>
            <span>Main Vault</span>
            <FolderOpen size={15} className={p.accentText} />
          </div>
          <div className={`text-2xl font-semibold tabular-nums vault-font-display ${p.heading}`}>{overview.main.activeFiles} files</div>
          <div className={`text-xs tabular-nums ${p.muted}`}>
            {overview.main.folders} active folders · {overview.main.trashedFiles} trashed
          </div>
          <div className={`text-[11px] ${p.subtle}`}>
            Updated: {overview.main.lastUpdated ? formatShortDate(overview.main.lastUpdated) : '—'}
          </div>
        </div>

        <div className={`rounded-2xl border p-5 space-y-2.5 ${ps.panel}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${ps.accentText}`}>
            <span>Secret Vault</span>
            <ShieldAlert size={15} />
          </div>
          <div className={`text-2xl font-semibold tabular-nums vault-font-display ${ps.heading}`}>{overview.secret.activeFiles} files</div>
          <div className={`text-xs tabular-nums ${ps.muted}`}>
            {overview.secret.folders} active folders · {overview.secret.trashedFiles} trashed
          </div>
          <div className={`text-[11px] tabular-nums font-medium ${ps.accentText}`}>
            {overview.secret.activeSessions} active session{overview.secret.activeSessions === 1 ? '' : 's'}
          </div>
        </div>

        <div className={`rounded-2xl border p-5 space-y-2.5 ${p.panel}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${p.muted}`}>
            <span>Protection Status</span>
            <ShieldCheck size={15} className={p.isMono ? 'text-white' : p.isLight ? 'text-emerald-700' : 'text-emerald-400'} />
          </div>
          <div className={`text-lg font-semibold vault-font-display ${p.heading}`}>
            {overview.security.encryptionActive ? overview.security.encryptionAlgorithm : 'Standard'}
          </div>
          <div className={`text-xs ${p.muted}`}>
            {overview.security.passwordHashAlgorithm} · {overview.security.keySource}
          </div>
          <div className={`text-[11px] tabular-nums ${p.subtle}`}>
            {overview.security.failedAuthCount} failed auth · {overview.security.failedOpsCount ?? 0} failed ops · {overview.security.activeLockouts} lockout{overview.security.activeLockouts === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {/* Trash & Recovery Summary + Backup & Storage Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className={`rounded-2xl border overflow-hidden flex flex-col ${p.panel}`}>
          <div className={`px-5 py-4 border-b flex items-center justify-between gap-2 ${p.border}`}>
            <div className="flex items-center gap-2">
              <Trash2 size={15} className={p.isMono ? 'text-white' : p.isLight ? 'text-amber-700' : 'text-amber-400'} />
              <h3 className={`text-sm font-semibold ${p.heading}`}>Trash & Recovery</h3>
            </div>
            <span className={`text-[11px] font-semibold ${p.isMono ? 'text-white' : p.isLight ? 'text-emerald-700' : 'text-emerald-400'}`}>
              No auto-delete
            </span>
          </div>
          <div className="p-5 flex-1 flex flex-col justify-between gap-4">
            <div className="grid grid-cols-2 gap-3">
              <div className={`rounded-xl border p-3.5 ${p.panelAlt}`}>
                <div className={`text-[11px] ${p.muted}`}>Trashed Files</div>
                <div className={`text-xl font-semibold tabular-nums mt-0.5 ${p.heading}`}>{trashTotalFiles}</div>
              </div>
              <div className={`rounded-xl border p-3.5 ${p.panelAlt}`}>
                <div className={`text-[11px] ${p.muted}`}>Trashed Folders</div>
                <div className={`text-xl font-semibold tabular-nums mt-0.5 ${p.heading}`}>{trashTotalFolders}</div>
              </div>
            </div>
            <div className={`text-xs space-y-1.5 ${p.muted}`}>
              <div className="flex items-center justify-between">
                <span>Recoverable size</span>
                <span className={`font-semibold tabular-nums ${p.heading}`}>{formatBytes(trashTotalBytes)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Oldest trashed item</span>
                <span className={`tabular-nums ${p.text}`}>
                  {overview.trashSummary?.oldestDeletedAt ? formatShortDate(overview.trashSummary.oldestDeletedAt) : '—'}
                </span>
              </div>
              <p className={`text-[11px] pt-1 leading-relaxed ${p.subtle}`}>
                {overview.trashSummary?.policy || 'Items stay in Trash indefinitely until an Administrator permanently deletes them from the Admin Panel.'}
              </p>
            </div>
            {onOpenTrash && (
              <button
                type="button"
                onClick={onOpenTrash}
                className={`w-full h-9 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${p.secondaryBtn}`}
              >
                <RotateCcw size={13} />
                <span>Manage Trash & Restore</span>
              </button>
            )}
          </div>
        </section>

        <section className={`lg:col-span-2 rounded-2xl border overflow-hidden flex flex-col ${p.panel}`}>
          <div className={`px-5 py-4 border-b flex flex-wrap items-center justify-between gap-2 ${p.border}`}>
            <div className="flex items-center gap-2">
              <DatabaseBackup size={15} className={p.accentText} />
              <h3 className={`text-sm font-semibold ${p.heading}`}>Backup & Storage Health</h3>
            </div>
            <span
              className={`text-[11px] font-semibold inline-flex items-center gap-1.5 ${
                p.isMono
                  ? 'text-white'
                  : backupHealth
                    ? p.isLight ? 'text-emerald-700' : 'text-emerald-400'
                    : p.isLight ? 'text-amber-700' : 'text-amber-400'
              }`}
            >
              {backupHealth ? <ShieldCheck size={13} /> : <AlertTriangle size={13} />}
              <span>{backupHealth ? 'Snapshots healthy' : 'Create first snapshot'}</span>
            </span>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className={`rounded-xl border p-3 min-w-0 ${p.panelAlt}`}>
                <div className={`text-[11px] ${p.muted}`}>Snapshots</div>
                <div className={`text-base font-semibold tabular-nums mt-0.5 ${p.heading}`}>
                  {overview.backups?.snapshotCount ?? snapshots.length} / {overview.backups?.maxSnapshots ?? 20}
                </div>
              </div>
              <div className={`rounded-xl border p-3 min-w-0 ${p.panelAlt}`}>
                <div className={`text-[11px] ${p.muted}`}>Backup Size</div>
                <div className={`text-base font-semibold tabular-nums mt-0.5 ${p.heading}`}>
                  {formatBytes(overview.backups?.totalBackupBytes ?? 0)}
                </div>
              </div>
              <div className={`rounded-xl border p-3 min-w-0 col-span-2 ${p.panelAlt}`}>
                <div className={`text-[11px] ${p.muted}`}>Last Snapshot</div>
                <div className={`text-sm font-semibold mt-1 truncate ${p.heading}`}>
                  {overview.backups?.lastBackupAt ? formatExactDate(overview.backups.lastBackupAt) : 'None yet'}
                </div>
              </div>
            </div>

            {overview.storageHealth && (
              <div className={`rounded-xl border p-3.5 space-y-3 ${overview.storageHealth.status === 'healthy' ? p.panelAlt : p.warningBox}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <HardDrive size={14} className={overview.storageHealth.status === 'healthy' ? p.accentText : ''} />
                    <span className={overview.storageHealth.status === 'healthy' ? p.heading : ''}>
                      Storage Backend:{' '}
                      {overview.storageHealth.storageMode === 'firebase_cloud'
                        ? 'Firebase Firestore + Cloud Storage (Durable)'
                        : overview.storageHealth.storageMode === 'firebase_firestore'
                          ? 'Firebase Firestore (Durable)'
                          : overview.storageHealth.storageMode === 'ephemeral_tmp'
                            ? 'Temporary (/tmp) — Warning'
                            : overview.storageHealth.cloudHealth?.status === 'permission_denied'
                              ? 'Local Disk Fallback (Firebase IAM Blocked)'
                              : overview.storageHealth.cloudHealth?.status === 'unavailable'
                                ? 'Local Disk Fallback (Cloud Unreachable)'
                                : 'Local Disk Only (No Cloud Sync)'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onOpenBackups && overview.storageHealth.storageMode !== 'firebase_cloud' && overview.storageHealth.storageMode !== 'firebase_firestore' && (
                      <button
                        type="button"
                        onClick={onOpenBackups}
                        className={`h-8 px-3 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${p.primaryBtn}`}
                      >
                        <DatabaseBackup size={12} />
                        <span>Google Drive Backup</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={checkingIntegrity}
                      onClick={() => void handleVerifyIntegrity()}
                      className={`h-8 px-3 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${p.secondaryBtn}`}
                    >
                      {checkingIntegrity ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                      <span>{checkingIntegrity ? 'Scanning...' : 'Verify Integrity'}</span>
                    </button>
                  </div>
                </div>

                {overview.storageHealth.warningMessage && (
                  <p className="text-[11px] leading-relaxed opacity-95">
                    {overview.storageHealth.warningMessage}
                  </p>
                )}

                {overview.storageHealth.cloudHealth?.status === 'permission_denied' && (
                  <p className="text-[11px] leading-relaxed opacity-90">
                    Cloud sync to Firebase project{' '}
                    <span className="font-mono font-semibold">{overview.storageHealth.cloudHealth.projectId}</span>{' '}
                    (database <span className="font-mono font-semibold">{overview.storageHealth.cloudHealth.databaseId}</span>)
                    was rejected with <span className="font-mono font-semibold">PERMISSION_DENIED</span>.
                    Local disk files do not survive serverless redeploys — use Google Drive Backup now or switch to Cloud SQL / client-side cloud sync.
                  </p>
                )}

                <div className="space-y-1.5">
                  <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] ${overview.storageHealth.status === 'healthy' ? p.muted : ''}`}>
                    <span>Host disk capacity</span>
                    <span className="tabular-nums font-medium">
                      {overview.storageHealth.diskTotalBytes !== null && overview.storageHealth.diskUsedBytes !== null && overview.storageHealth.diskAvailableBytes !== null
                        ? `${formatBytes(overview.storageHealth.diskUsedBytes)} used / ${formatBytes(overview.storageHealth.diskTotalBytes)} (${formatBytes(overview.storageHealth.diskAvailableBytes)} free)`
                        : 'Capacity unavailable on this host'}
                    </span>
                  </div>
                  {overview.storageHealth.diskTotalBytes !== null && overview.storageHealth.diskUsedBytes !== null && overview.storageHealth.diskTotalBytes > 0 && (
                    <div className={`h-1.5 rounded-full overflow-hidden ${p.tableHeadBg}`}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, Math.round((overview.storageHealth.diskUsedBytes / overview.storageHealth.diskTotalBytes) * 100))}%`,
                          backgroundColor:
                            overview.storageHealth.diskUsedBytes / overview.storageHealth.diskTotalBytes > 0.9
                              ? '#E11D48'
                              : '#2563EB'
                        }}
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div className={`rounded-lg border px-2.5 py-2 ${p.border}`}>
                    <div className={overview.storageHealth.status === 'healthy' ? p.muted : 'opacity-80'}>Missing Refs</div>
                    <div className={`font-semibold tabular-nums mt-0.5 ${overview.storageHealth.missingFilesCount > 0 ? 'text-rose-500' : overview.storageHealth.status === 'healthy' ? p.heading : ''}`}>
                      {overview.storageHealth.missingFilesCount}
                      {overview.storageHealth.missingSecretCount > 0 ? ` (${overview.storageHealth.missingSecretCount} secret)` : ''}
                    </div>
                  </div>
                  <div className={`rounded-lg border px-2.5 py-2 ${p.border}`}>
                    <div className={overview.storageHealth.status === 'healthy' ? p.muted : 'opacity-80'}>Orphaned Files</div>
                    <div className={`font-semibold tabular-nums mt-0.5 ${overview.storageHealth.status === 'healthy' ? p.heading : ''}`}>
                      {overview.storageHealth.orphanedFilesCount} ({formatBytes(overview.storageHealth.orphanedBytes)})
                    </div>
                  </div>
                  <div className={`rounded-lg border px-2.5 py-2 ${p.border}`}>
                    <div className={overview.storageHealth.status === 'healthy' ? p.muted : 'opacity-80'}>Upload Failures</div>
                    <div className={`font-semibold tabular-nums mt-0.5 ${overview.storageHealth.uploadFailuresCount > 0 ? 'text-amber-500' : overview.storageHealth.status === 'healthy' ? p.heading : ''}`}>
                      {overview.storageHealth.uploadFailuresCount}
                    </div>
                  </div>
                </div>

                {overview.storageHealth.missingMainItems.length > 0 && (
                  <div className="text-[11px] leading-relaxed">
                    <span className="font-semibold">Affected Main Vault items:</span>{' '}
                    {overview.storageHealth.missingMainItems.slice(0, 5).map((m) => m.name).join(', ')}
                    {overview.storageHealth.missingMainItems.length > 5 ? ` +${overview.storageHealth.missingMainItems.length - 5} more` : ''}
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleCreateBackup} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <input
                type="text"
                value={backupLabel}
                onChange={(e) => setBackupLabel(e.target.value)}
                placeholder="Optional snapshot label (e.g. before-cleanup)"
                maxLength={48}
                className={`flex-1 h-10 rounded-xl border px-3.5 text-xs outline-none ${p.input}`}
              />
              <button
                type="submit"
                disabled={creatingBackup}
                className={`h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 ${p.primaryBtn}`}
              >
                {creatingBackup ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                <span>{creatingBackup ? 'Creating...' : 'Create Backup'}</span>
              </button>
            </form>

            {confirmRestoreSnap && (
              <div className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${p.warningBox}`}>
                <div className="text-xs leading-relaxed">
                  <strong>Restore "{confirmRestoreSnap.label}"?</strong> A safety backup of your current state will be saved automatically first.
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={Boolean(restoringSnapId)}
                    onClick={() => setConfirmRestoreSnap(null)}
                    className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${p.secondaryBtn}`}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(restoringSnapId)}
                    onClick={() => void handleRestoreSnapshot(confirmRestoreSnap)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${p.warningBtn}`}
                  >
                    {restoringSnapId === confirmRestoreSnap.id && <Loader2 size={12} className="animate-spin" />}
                    <span>Confirm Restore</span>
                  </button>
                </div>
              </div>
            )}

            <div className={`rounded-xl border overflow-x-auto max-h-56 ${p.border}`}>
              <table className="w-full min-w-[540px] text-left text-xs table-fixed">
                <thead className={`sticky top-0 border-b ${p.border} ${p.tableHeadBg}`}>
                  <tr>
                    <th className="w-[34%] py-2.5 px-3 font-medium">Snapshot</th>
                    <th className="w-[24%] py-2.5 px-3 font-medium">Counts (M / S)</th>
                    <th className="w-[14%] py-2.5 px-3 font-medium">Size</th>
                    <th className="w-[16%] py-2.5 px-3 font-medium">Created</th>
                    <th className="w-[12%] py-2.5 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${p.divider}`}>
                  {snapshots.length === 0 ? (
                    <tr>
                      <td colSpan={5} className={`py-6 text-center ${p.subtle}`}>
                        No backup snapshots yet. Create your first snapshot above.
                      </td>
                    </tr>
                  ) : (
                    snapshots.slice(0, 6).map((snap) => (
                      <tr key={snap.id} className={p.tableRowHover}>
                        <td className="py-2.5 px-3 min-w-0">
                          <div className={`font-medium truncate ${p.heading}`}>{snap.label}</div>
                          <div className={`text-[10px] font-mono truncate ${p.subtle}`}>{snap.checksum.slice(0, 12)}</div>
                        </td>
                        <td className={`py-2.5 px-3 tabular-nums ${p.muted}`}>
                          {snap.mainItems}f/{snap.mainFolders}d · {snap.secretItems}f/{snap.secretFolders}d
                        </td>
                        <td className={`py-2.5 px-3 tabular-nums ${p.muted}`}>{formatBytes(snap.totalBytes)}</td>
                        <td className={`py-2.5 px-3 tabular-nums whitespace-nowrap ${p.subtle}`} title={formatExactDate(snap.createdAt)}>
                          {formatShortDate(snap.createdAt)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setConfirmRestoreSnap(snap)}
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${p.secondaryBtn}`}
                          >
                            <RotateCcw size={11} /> Restore
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {overview.backups?.storageNote && (
              <p className={`text-[11px] leading-relaxed ${p.subtle}`}>
                {overview.backups.storageNote}
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Access Permissions + Real-Time Sync */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <section className={`lg:col-span-3 rounded-2xl border overflow-hidden ${p.panel}`}>
          <div className={`px-5 py-4 border-b flex flex-wrap items-center justify-between gap-2 ${p.border}`}>
            <div className="flex items-center gap-2">
              <Users size={15} className={p.accentText} />
              <h3 className={`text-sm font-semibold ${p.heading}`}>Access & Permissions</h3>
            </div>
            <span className={`text-[11px] font-medium ${viewerPasswordEnabled ? (p.isMono ? 'text-white' : p.isLight ? 'text-emerald-700' : 'text-emerald-400') : p.muted}`}>
              {viewerPasswordEnabled ? 'Read-only access active' : 'Admin-only access'}
            </span>
          </div>
          <div className="p-5 space-y-4">
            <div className={`flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border ${p.panelAlt}`}>
              <div className="min-w-0">
                <div className={`text-xs font-semibold ${p.heading}`}>Viewer File Downloads</div>
                <div className={`text-[11px] mt-0.5 ${p.muted}`}>
                  Enforced on the server for read-only viewer sessions. Admins always keep full control.
                </div>
              </div>
              <button
                type="button"
                disabled={savingPermissions}
                onClick={() => void handleSavePermissions({ toggleDownloads: !allowViewerDownloads })}
                className={`h-8 px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0 ${
                  allowViewerDownloads ? p.primaryBtn : p.secondaryBtn
                }`}
              >
                {allowViewerDownloads ? 'Allowed' : 'Blocked'}
              </button>
            </div>

            <div className="space-y-2.5">
              <label className={`flex items-center gap-1.5 text-xs font-medium ${p.text}`}>
                <KeyRound size={13} className={p.accentText} />
                <span>{viewerPasswordEnabled ? 'Rotate Read-Only Viewer Password' : 'Enable Read-Only Viewer Password'}</span>
              </label>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <input
                    type={showViewerPw ? 'text' : 'password'}
                    value={viewerPwInput}
                    onChange={(e) => setViewerPwInput(e.target.value)}
                    placeholder="Minimum 8 characters (separate from Admin)"
                    autoComplete="new-password"
                    className={`w-full h-10 rounded-xl border pl-3.5 pr-11 text-xs outline-none ${p.input}`}
                  />
                  <PasswordToggleButton
                    visible={showViewerPw}
                    onToggle={() => setShowViewerPw((v) => !v)}
                    ariaLabel={showViewerPw ? 'Hide viewer password' : 'Show viewer password'}
                    accent={p.isMono ? 'mono' : p.isLight ? 'brand' : 'electric'}
                    isLight={p.isLight}
                  />
                </div>
                <button
                  type="button"
                  disabled={savingPermissions || viewerPwInput.trim().length < 8}
                  onClick={() => void handleSavePermissions({ setViewerPassword: viewerPwInput })}
                  className={`h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0 ${p.primaryBtn}`}
                >
                  {savingPermissions ? <Loader2 size={13} className="animate-spin" /> : <Shield size={13} />}
                  <span>{viewerPasswordEnabled ? 'Update' : 'Enable'}</span>
                </button>
                {viewerPasswordEnabled && (
                  <button
                    type="button"
                    disabled={savingPermissions}
                    onClick={() => void handleSavePermissions({ disableViewerPassword: true })}
                    className={`h-10 px-3.5 rounded-xl border text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0 ${p.dangerTextBtn}`}
                  >
                    Disable
                  </button>
                )}
              </div>
              <p className={`text-[11px] leading-relaxed ${p.subtle}`}>
                Viewer sessions can browse synced files (and download if enabled) but are blocked server-side from editing, moving, deleting, Secret Vault, and Admin actions.
              </p>
            </div>
          </div>
        </section>

        <section className={`lg:col-span-2 rounded-2xl border overflow-hidden flex flex-col ${p.panel}`}>
          <div className={`px-5 py-4 border-b flex items-center justify-between gap-2 ${p.border}`}>
            <div className="flex items-center gap-2">
              <Radio size={15} className={p.isMono ? 'text-white' : (overview.sync?.connectedClients ?? 0) > 0 ? (p.isLight ? 'text-emerald-600' : 'text-emerald-400') : p.accentText} />
              <h3 className={`text-sm font-semibold ${p.heading}`}>Real-Time Sync</h3>
            </div>
            <span className={`text-xs font-medium ${p.isMono ? 'text-zinc-200' : (overview.sync?.connectedClients ?? 0) > 0 ? (p.isLight ? 'text-emerald-700' : 'text-emerald-400') : p.muted}`}>
              {(overview.sync?.connectedClients ?? 0) > 0 ? 'Live stream' : 'Ready'}
            </span>
          </div>
          <div className="p-5 grid grid-cols-2 gap-3 flex-1">
            <div className={`rounded-xl border p-3.5 min-w-0 ${p.panelAlt}`}>
              <div className={`text-[11px] ${p.muted}`}>Main Revision</div>
              <div className={`text-sm font-semibold font-mono tabular-nums truncate mt-1 ${p.heading}`} title={`#${overview.sync?.mainRevision ?? 0}`}>
                #{overview.sync?.mainRevision ?? 0}
              </div>
            </div>
            <div className={`rounded-xl border p-3.5 min-w-0 ${p.panelAlt}`}>
              <div className={`text-[11px] ${p.muted}`}>Secret Revision</div>
              <div className={`text-sm font-semibold font-mono tabular-nums truncate mt-1 ${p.heading}`} title={`#${overview.sync?.secretRevision ?? 0}`}>
                #{overview.sync?.secretRevision ?? 0}
              </div>
            </div>
            <div className={`rounded-xl border p-3.5 min-w-0 ${p.panelAlt}`}>
              <div className={`text-[11px] ${p.muted}`}>Main Streams</div>
              <div className={`text-lg font-semibold font-mono tabular-nums mt-0.5 ${p.heading}`}>
                {overview.sync?.mainConnectedStreams ?? overview.sync?.connectedClients ?? 0}
              </div>
            </div>
            <div className={`rounded-xl border p-3.5 min-w-0 ${p.panelAlt}`}>
              <div className={`text-[11px] ${p.muted}`}>Secret Streams</div>
              <div className={`text-lg font-semibold font-mono tabular-nums mt-0.5 ${p.heading}`}>
                {overview.sync?.secretConnectedStreams ?? 0}
              </div>
            </div>
            <div className={`rounded-xl border p-3.5 min-w-0 col-span-2 flex items-center justify-between gap-2 ${p.panelAlt}`}>
              <span className={`text-[11px] ${p.muted}`}>Server Clock</span>
              <span className={`text-xs font-medium font-mono tabular-nums truncate ${p.heading}`}>
                {overview.sync?.serverTime ? formatExactDate(overview.sync.serverTime) : '—'}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Sessions + Policy Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <section className={`lg:col-span-3 rounded-2xl border overflow-hidden flex flex-col ${p.panel}`}>
          <div className={`px-5 py-4 border-b flex items-center justify-between ${p.border}`}>
            <div className="flex items-center gap-2">
              <Clock size={15} className={p.accentText} />
              <h3 className={`text-sm font-semibold ${p.heading}`}>Active Sessions</h3>
            </div>
            <span className={`text-xs tabular-nums ${p.subtle}`}>{overview.sessions.length} connected</span>
          </div>
          <div className={`divide-y overflow-y-auto max-h-80 ${p.divider}`}>
            {overview.sessions.length === 0 ? (
              <div className={`p-8 text-center text-xs ${p.subtle}`}>No active sessions recorded.</div>
            ) : (
              overview.sessions.map((s) => (
                <div key={s.jti} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-sm font-medium truncate ${p.heading}`}>{s.device}</span>
                      {(s as { role?: 'admin' | 'viewer' }).role === 'viewer' ? (
                        <span className={`text-xs font-medium ${p.muted}`}>· Viewer</span>
                      ) : (
                        <span className={`text-xs font-medium ${p.accentText}`}>· Admin</span>
                      )}
                      {s.isCurrent && (
                        <span className={`text-xs font-medium ${p.isMono ? 'text-white underline' : p.isLight ? 'text-emerald-700' : 'text-emerald-400'}`}>
                          · This device
                        </span>
                      )}
                    </div>
                    <div className={`text-xs mt-0.5 tabular-nums ${p.muted}`}>
                      {s.scope === 'secret' ? 'Secret Vault' : 'Main Vault'} · {s.ipMasked} · Locks in {formatCountdown(s.expiresInSec)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={revokingJti === s.jti}
                    onClick={() => void handleRevokeSession(s.jti, s.isCurrent, s.scope)}
                    className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50 ${p.dangerTextBtn}`}
                  >
                    {revokingJti === s.jti ? <Loader2 size={12} className="animate-spin" /> : <LogOut size={12} />}
                    <span>Revoke</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section className={`lg:col-span-2 rounded-2xl border overflow-hidden ${p.panel}`}>
          <div className={`px-5 py-4 border-b flex items-center gap-2 ${p.border}`}>
            <SlidersHorizontal size={15} className={p.accentText} />
            <h3 className={`text-sm font-semibold ${p.heading}`}>Policy Settings</h3>
          </div>
          <form onSubmit={handleSaveSettings} className="p-5 space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${p.muted}`}>Main Auto-Lock (min)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={mainTimeoutMinutes}
                  onChange={(e) => setMainTimeoutMinutes(Number(e.target.value))}
                  className={`w-full h-10 rounded-xl border px-3 text-sm tabular-nums outline-none ${p.input}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${p.muted}`}>Secret Auto-Lock (min)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={secretTimeoutMinutes}
                  onChange={(e) => setSecretTimeoutMinutes(Number(e.target.value))}
                  className={`w-full h-10 rounded-xl border px-3 text-sm tabular-nums outline-none ${p.input}`}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${p.muted}`}>Max Upload (MB)</label>
                <input
                  type="number"
                  min={5}
                  max={50}
                  value={maxUploadMb}
                  onChange={(e) => setMaxUploadMb(Number(e.target.value))}
                  className={`w-full h-10 rounded-xl border px-3 text-sm tabular-nums outline-none ${p.input}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${p.muted}`}>Duplicate Files</label>
                <select
                  value={defaultDuplicateMode}
                  onChange={(e) => setDefaultDuplicateMode(e.target.value as DuplicateMode)}
                  className={`w-full h-10 rounded-xl border px-2.5 text-sm outline-none ${p.input}`}
                >
                  <option value="rename" className={p.selectOption}>Auto-rename</option>
                  <option value="replace" className={p.selectOption}>Replace</option>
                  <option value="skip" className={p.selectOption}>Skip</option>
                </select>
              </div>
            </div>
            <div>
              <label className={`block text-[11px] font-medium mb-1 ${p.muted}`}>Recovery Email</label>
              <input
                type="email"
                value={recoveryEmail}
                onChange={(e) => setRecoveryEmail(e.target.value)}
                placeholder={overview.settings.maskedRecoveryEmail || 'owner@domain.com'}
                className={`w-full h-10 rounded-xl border px-3 text-sm outline-none ${p.input}`}
              />
            </div>
            <button
              type="submit"
              disabled={savingSettings}
              className={`w-full h-10 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${p.primaryBtn}`}
            >
              {savingSettings ? (
                <Loader2 size={15} className="animate-spin" />
              ) : settingsSaved ? (
                <Check size={15} />
              ) : (
                <Save size={15} />
              )}
              <span>{savingSettings ? 'Saving...' : settingsSaved ? 'Policy Saved' : 'Save Policy'}</span>
            </button>
          </form>
        </section>
      </div>

      {/* Audit & Security Logs + Recent Main Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className={`lg:col-span-2 rounded-2xl border overflow-hidden flex flex-col ${p.panel}`}>
          <div className={`px-5 py-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${p.border}`}>
            <div className="flex items-center gap-2 flex-wrap">
              <Activity size={15} className={p.accentText} />
              <h3 className={`text-sm font-semibold ${p.heading}`}>Security & Activity Logs</h3>
              {overview.security.auditIntegrity && (
                <span
                  className={`text-[10px] font-medium inline-flex items-center gap-1 ${
                    overview.security.auditIntegrity.intact
                      ? p.isLight ? 'text-emerald-700' : 'text-emerald-400'
                      : p.isLight ? 'text-rose-700' : 'text-rose-400'
                  }`}
                  title={
                    overview.security.auditIntegrity.intact
                      ? `${overview.security.auditIntegrity.chainedCount} hash-chained event(s) verified intact`
                      : `Audit chain mismatch at event ${overview.security.auditIntegrity.brokenAtId || 'unknown'}`
                  }
                >
                  {overview.security.auditIntegrity.intact ? <ShieldCheck size={11} /> : <ShieldAlert size={11} />}
                  <span>
                    {overview.security.auditIntegrity.intact
                      ? 'Chain verified'
                      : 'Chain mismatch'}
                  </span>
                </span>
              )}
              <div className={`flex items-center gap-1 p-0.5 rounded-lg border ml-0 sm:ml-2 ${p.border} ${p.subtleSurface}`}>
                <button
                  type="button"
                  onClick={() => setLogTab('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer inline-flex items-center gap-1 ${logTab === 'all' ? p.navActive : p.navIdle}`}
                >
                  <Activity size={11} /> All
                </button>
                <button
                  type="button"
                  onClick={() => setLogTab('logins')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer inline-flex items-center gap-1 ${logTab === 'logins' ? p.navActive : p.navIdle}`}
                >
                  <History size={11} /> Logins
                </button>
                <button
                  type="button"
                  onClick={() => setLogTab('files')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer inline-flex items-center gap-1 ${logTab === 'files' ? p.navActive : p.navIdle}`}
                >
                  <FileClock size={11} /> Files
                </button>
              </div>
            </div>
            {logTab === 'all' && (
              <div className={`flex items-center gap-1 p-0.5 rounded-lg border self-start sm:self-auto ${p.border} ${p.subtleSurface}`}>
                {(['all', 'main', 'secret', 'system'] as const).map((scope) => (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => setLogScopeFilter(scope)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                      logScopeFilter === scope ? p.navActive : p.navIdle
                    }`}
                  >
                    {scope}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full min-w-[520px] text-left text-xs table-fixed">
              <thead className={`sticky top-0 border-b ${p.border} ${p.tableHeadBg}`}>
                <tr>
                  <th className="w-[50%] py-2.5 px-4 font-medium">Event</th>
                  <th className="w-[15%] py-2.5 px-3 font-medium">Scope</th>
                  <th className="w-[15%] py-2.5 px-3 font-medium">Status</th>
                  <th className="w-[20%] py-2.5 px-4 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${p.divider}`}>
                {displayedLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className={`py-8 text-center ${p.subtle}`}>No matching events recorded.</td>
                  </tr>
                ) : (
                  displayedLogs.map((ev) => (
                    <tr key={ev.id} className={p.tableRowHover}>
                      <td className={`py-2.5 px-4 min-w-0 ${p.text}`}>
                        <div className="truncate" title={ev.message}>{ev.message}</div>
                        <div className={`text-[10px] truncate mt-0.5 ${p.subtle}`}>{ev.device} · {ev.ipMasked}</div>
                      </td>
                      <td className={`py-2.5 px-3 capitalize ${p.muted}`}>{ev.scope}</td>
                      <td
                        className={`py-2.5 px-3 capitalize font-medium ${
                          p.isMono
                            ? p.muted
                            : ev.status === 'failure'
                              ? p.isLight ? 'text-rose-700' : 'text-rose-400'
                              : ev.status === 'warning'
                                ? p.isLight ? 'text-amber-700' : 'text-amber-400'
                                : p.isLight ? 'text-emerald-700' : 'text-emerald-400'
                        }`}
                      >
                        {ev.status}
                      </td>
                      <td className={`py-2.5 px-4 text-right whitespace-nowrap tabular-nums ${p.subtle}`} title={formatExactDate(ev.timestamp)}>
                        {formatShortDate(ev.timestamp)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className={`rounded-2xl border overflow-hidden flex flex-col ${p.panel}`}>
          <div className={`px-5 py-4 border-b ${p.border}`}>
            <h3 className={`text-sm font-semibold ${p.heading}`}>Recent Main Vault Activity</h3>
          </div>
          <div className={`divide-y overflow-y-auto max-h-96 ${p.divider}`}>
            {overview.recentActivity.length === 0 ? (
              <div className={`p-8 text-center text-xs ${p.subtle}`}>No files recorded yet.</div>
            ) : (
              overview.recentActivity.map((act) => (
                <div key={act.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className={`text-xs font-medium truncate ${p.heading}`}>{act.name}</div>
                    <div className={`text-[11px] truncate ${p.muted}`}>
                      {act.folder} · {formatBytes(act.sizeBytes)}
                    </div>
                  </div>
                  <span className={`text-[11px] shrink-0 tabular-nums ${p.subtle}`}>
                    {formatShortDate(act.updatedAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
