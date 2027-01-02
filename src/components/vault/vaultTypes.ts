export interface VaultLink {
  title: string;
  url: string;
  status?: 'valid' | 'invalid' | 'warning';
}

export interface VaultFolder {
  id: string;
  name: string;
  parentId?: string | null;
  color?: string;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
  originalParentId?: string | null;
  trashedBy?: string;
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
  checksum?: string;
  encrypted?: boolean;
  revision?: number;
  deletedAt?: string | null;
  originalFolder?: string;
  trashedBy?: string;
}

export type SyncStatus = 'live' | 'syncing' | 'offline';
export type SortField = 'updatedAt' | 'name' | 'sizeBytes' | 'fileType';
export type SortDirection = 'asc' | 'desc';
export type DuplicateMode = 'rename' | 'replace' | 'skip';

export interface VaultSettings {
  mainTimeoutMinutes: number;
  secretTimeoutMinutes: number;
  maxUploadMb: number;
  defaultDuplicateMode: DuplicateMode;
  recoveryEmail?: string;
  maskedRecoveryEmail?: string;
  updatedAt?: string;
}

export interface VaultAuditEvent {
  id: string;
  timestamp: string;
  event: string;
  scope: 'main' | 'secret' | 'system';
  status: 'success' | 'warning' | 'failure';
  message: string;
  ipMasked: string;
  device: string;
}

export interface VaultSessionInfo {
  jti: string;
  scope: 'main' | 'secret';
  device: string;
  ipMasked: string;
  createdAt: number;
  lastActiveAt: number;
  expiresInSec: number;
  isCurrent: boolean;
}

export type VaultRole = 'admin' | 'viewer';

export interface VaultSessionPermissions {
  canWrite: boolean;
  canDelete: boolean;
  canManageSettings: boolean;
  canAccessSecretVault: boolean;
  allowDownload: boolean;
}

export interface VaultPermissionsSummary {
  allowViewerDownloads: boolean;
  viewerPasswordEnabled: boolean;
  updatedAt?: string;
}

export interface VaultBackupSnapshot {
  id: string;
  createdAt: string;
  label: string;
  mainItems: number;
  mainFolders: number;
  mainTrash: number;
  secretItems: number;
  secretFolders: number;
  secretTrash: number;
  fileCount: number;
  totalBytes: number;
  checksum: string;
}

export type VaultStorageMode =
  | 'firebase_cloud'
  | 'firebase_firestore'
  | 'persistent_local'
  | 'ephemeral_tmp';

export interface VaultCloudHealth {
  status: 'firebase_cloud' | 'firebase_firestore' | 'permission_denied' | 'unavailable' | 'uninitialized';
  firestoreConnected: boolean;
  storageBucketConnected: boolean;
  projectId: string;
  databaseId: string;
  storageBucket: string;
  lastCheckedAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

export interface VaultStorageHealth {
  storageMode: VaultStorageMode;
  cloudHealth?: VaultCloudHealth;
  writable: boolean;
  status: 'healthy' | 'warning' | 'degraded';
  diskTotalBytes: number | null;
  diskUsedBytes: number | null;
  diskAvailableBytes: number | null;
  missingFilesCount: number;
  missingMainItems: Array<{ id: string; name: string; folder: string; storedFileName: string }>;
  missingSecretCount: number;
  orphanedFilesCount: number;
  orphanedBytes: number;
  uploadFailuresCount: number;
  checkedAt: string;
  warningMessage: string | null;
}

export interface VaultAdminOverview {
  storage: {
    mainBytes: number;
    trashBytes: number;
    secretBytes: number;
    diskBytes: number;
    totalLogicalBytes: number;
  };
  storageHealth?: VaultStorageHealth;
  main: {
    initialized: boolean;
    activeFiles: number;
    trashedFiles: number;
    folders: number;
    trashedFolders?: number;
    typeCounts: Record<string, number>;
    lastUpdated: string | null;
  };
  secret: {
    initialized: boolean;
    activeFiles: number;
    trashedFiles: number;
    folders: number;
    trashedFolders?: number;
    activeSessions: number;
  };
  trashSummary?: {
    totalFiles: number;
    totalFolders: number;
    totalBytes: number;
    oldestDeletedAt: string | null;
    autoDeleteEnabled: boolean;
    policy: string;
  };
  backups?: {
    status: 'healthy' | 'warning';
    snapshotCount: number;
    totalBackupBytes: number;
    lastBackupAt: string | null;
    maxSnapshots: number;
    recentSnapshots: VaultBackupSnapshot[];
    storageNote: string;
  };
  security: {
    encryptionActive: boolean;
    encryptionAlgorithm: string;
    passwordHashAlgorithm: string;
    keySource: string;
    keyVersion?: string;
    keyFingerprint?: string | null;
    failedAuthCount: number;
    failedOpsCount?: number;
    activeLockouts: number;
    auditIntegrity?: {
      intact: boolean;
      chainedCount: number;
      legacyCount: number;
      brokenAtId: string | null;
    };
  };
  permissions?: VaultPermissionsSummary;
  sync?: {
    mainRevision: number;
    secretRevision: number;
    connectedClients: number;
    mainConnectedStreams?: number;
    secretConnectedStreams?: number;
    serverTime: number;
  };
  sessions: VaultSessionInfo[];
  auditLogs: VaultAuditEvent[];
  recentLogins?: VaultAuditEvent[];
  fileAccessLogs?: VaultAuditEvent[];
  recentActivity: Array<{
    id: string;
    name: string;
    folder: string;
    fileType: string;
    sizeBytes: number;
    updatedAt: string;
  }>;
  settings: VaultSettings;
}

export interface QueuedOfflineOp {
  id: string;
  scope: 'main' | 'secret';
  method: 'POST' | 'PATCH' | 'DELETE';
  url: string;
  body?: unknown;
  label: string;
  queuedAt: number;
}

export interface VaultBroadcastMessage {
  sourceId: string;
  scope: 'vault' | 'private';
  action: 'upsert' | 'delete' | 'folders' | 'sync' | 'locked' | 'activity' | 'overview_dirty';
  item?: VaultItem;
  id?: string;
  folders?: VaultFolder[];
  revision?: number;
  expiresAt?: number;
  privateExpiresAt?: number;
  timestamp: number;
}

export const VAULT_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;
export const SECRET_VAULT_KEY = '__SECRET_VAULT__';
export const TRASH_VIEW_KEY = '__TRASH__';
export const DASHBOARD_VIEW_KEY = '__DASHBOARD__';
export const TECH_LINKS_KEY = '__TECH_LINKS__';
export const DEFAULT_VAULT_FOLDER = '01 – Windows';
export const DEFAULT_SECRET_FOLDER = 'General Private';
export const INVALID_PASSWORD_TEXT = 'Incorrect password. Please check your credentials and try again.';
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const VAULT_BROADCAST_CHANNEL = 'techvanta_vault_sync_v3';

export function sanitizePasswordInput(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .replace(/\u00A0/g, ' ')
    .normalize('NFC')
    .trim();
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec >= 0 && diffSec < 60) return 'Just now';
  if (diffSec >= 60 && diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec >= 3600 && diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined
  });
}

export function formatExactDate(iso?: string | number): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function upsertItemList(list: VaultItem[], incoming: VaultItem): VaultItem[] {
  const idx = list.findIndex((it) => it.id === incoming.id);
  if (idx === -1) return [incoming, ...list];
  const existing = list[idx];
  const existingRev = typeof existing.revision === 'number' ? existing.revision : 0;
  const incomingRev = typeof incoming.revision === 'number' ? incoming.revision : 0;
  if (existingRev > 0 && incomingRev > 0 && incomingRev < existingRev) {
    return list;
  }
  const existingTime = existing.updatedAt ? Date.parse(existing.updatedAt) : 0;
  const incomingTime = incoming.updatedAt ? Date.parse(incoming.updatedAt) : 0;
  if (
    existingRev === incomingRev &&
    Number.isFinite(existingTime) &&
    Number.isFinite(incomingTime) &&
    existingTime > 0 &&
    incomingTime > 0 &&
    incomingTime < existingTime
  ) {
    return list;
  }
  const next = [...list];
  next[idx] = incoming;
  return next;
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isImageItem(item: VaultItem): boolean {
  if (['jpg', 'jpeg', 'png', 'webp'].includes(item.fileType)) return true;
  return Boolean(item.mimeType && item.mimeType.toLowerCase().startsWith('image/'));
}

export function isPdfItem(item: VaultItem): boolean {
  return item.fileType === 'pdf' || Boolean(item.mimeType && item.mimeType.toLowerCase() === 'application/pdf');
}

export function isMediaItem(item: VaultItem): boolean {
  if (!item.mimeType) return false;
  const lower = item.mimeType.toLowerCase();
  return lower.startsWith('audio/') || lower.startsWith('video/');
}

export function isTextItem(item: VaultItem): boolean {
  return item.fileType === 'text' || typeof item.content === 'string';
}

export function getItemTypeLabel(item: VaultItem): string {
  switch (item.fileType) {
    case 'text': return 'Note';
    case 'pdf': return 'PDF';
    case 'doc':
    case 'docx': return 'Document';
    case 'xls':
    case 'xlsx': return 'Spreadsheet';
    case 'zip': return 'Archive';
    case 'jpg':
    case 'jpeg':
    case 'png':
    case 'webp': return 'Image';
    default: return 'File';
  }
}

export function buildFolderBreadcrumbs(folders: VaultFolder[], targetFolderName: string): VaultFolder[] {
  const target = folders.find((f) => f.name === targetFolderName);
  if (!target) return [];
  const trail: VaultFolder[] = [];
  const visited = new Set<string>();
  let curr: VaultFolder | undefined = target;
  while (curr && !visited.has(curr.id)) {
    visited.add(curr.id);
    trail.unshift(curr);
    curr = curr.parentId ? folders.find((f) => f.id === curr!.parentId) : undefined;
  }
  return trail;
}

export function buildFolderTree(folders: VaultFolder[]): Array<VaultFolder & { depth: number }> {
  const ordered: Array<VaultFolder & { depth: number }> = [];
  const visited = new Set<string>();

  const visit = (parentId: string | null, depth: number) => {
    const children = folders.filter((f) => {
      if (visited.has(f.id)) return false;
      const pId = f.parentId && folders.some((cand) => cand.id === f.parentId) ? f.parentId : null;
      return pId === parentId;
    });
    for (const child of children) {
      visited.add(child.id);
      ordered.push({ ...child, depth });
      visit(child.id, Math.min(4, depth + 1));
    }
  };

  visit(null, 0);
  for (const f of folders) {
    if (!visited.has(f.id)) ordered.push({ ...f, depth: 0 });
  }
  return ordered;
}

export function createClientRequestId(prefix = 'req'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${Date.now()}_${rand}`;
}

export function publishVaultBroadcast(message: VaultBroadcastMessage): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(VAULT_BROADCAST_CHANNEL);
    channel.postMessage(message);
    channel.close();
  } catch {
    // ignore
  }
}

export function subscribeVaultBroadcast(
  sourceId: string,
  handler: (message: VaultBroadcastMessage) => void
): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return () => {};
  try {
    const channel = new BroadcastChannel(VAULT_BROADCAST_CHANNEL);
    channel.onmessage = (event: MessageEvent<VaultBroadcastMessage>) => {
      const msg = event.data;
      if (!msg || msg.sourceId === sourceId) return;
      handler(msg);
    };
    return () => {
      try { channel.close(); } catch { /* ignore */ }
    };
  } catch {
    return () => {};
  }
}

const VAULT_ACTIVITY_KEY_PREFIX = 'techvanta_vault_last_activity_v1:';

export function publishVaultActivityTs(scope: 'main' | 'secret', timestamp: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (!Number.isFinite(timestamp) || timestamp <= 0) return;
    window.localStorage.setItem(`${VAULT_ACTIVITY_KEY_PREFIX}${scope}`, String(Math.floor(timestamp)));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function readVaultActivityTs(scope: 'main' | 'secret'): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    const raw = window.localStorage.getItem(`${VAULT_ACTIVITY_KEY_PREFIX}${scope}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function subscribeVaultActivityTs(
  scope: 'main' | 'secret',
  handler: (timestamp: number) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const targetKey = `${VAULT_ACTIVITY_KEY_PREFIX}${scope}`;
  const onStorage = (event: StorageEvent) => {
    if (event.key !== targetKey || !event.newValue) return;
    const parsed = Number(event.newValue);
    if (Number.isFinite(parsed) && parsed > 0) handler(parsed);
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

/**
 * Computes a local wall-clock expiry deadline immune to client/server clock skew.
 * Prefers (server.expiresAt - server.serverTime), then server.expiresIn, then fallbackMs.
 */
export function computeLocalSessionDeadline(
  data: { expiresAt?: unknown; privateExpiresAt?: unknown; serverTime?: unknown; expiresIn?: unknown; privateExpiresIn?: unknown } | null | undefined,
  fallbackMs: number = VAULT_INACTIVITY_TIMEOUT_MS,
  field: 'main' | 'secret' = 'main',
  now: number = Date.now()
): number {
  const safeFallback = Number.isFinite(fallbackMs) && fallbackMs > 0 ? fallbackMs : VAULT_INACTIVITY_TIMEOUT_MS;
  const rawExp = field === 'secret' ? data?.privateExpiresAt ?? data?.expiresAt : data?.expiresAt;
  const rawServerNow = data?.serverTime;
  const rawExpiresIn = field === 'secret' ? data?.privateExpiresIn ?? data?.expiresIn : data?.expiresIn;

  if (typeof rawExp === 'number' && Number.isFinite(rawExp) && typeof rawServerNow === 'number' && Number.isFinite(rawServerNow)) {
    const remainingMs = Math.max(0, rawExp - rawServerNow);
    return now + remainingMs;
  }
  if (typeof rawExpiresIn === 'number' && Number.isFinite(rawExpiresIn) && rawExpiresIn > 0) {
    return now + rawExpiresIn * 1000;
  }
  return now + safeFallback;
}

/**
 * Clamps remote cross-tab activity timestamps so a clock-skewed tab cannot push deadlines into the distant future.
 */
export function clampRemoteActivityTs(remoteTs: number, now: number = Date.now()): number {
  if (!Number.isFinite(remoteTs) || remoteTs <= 0) return 0;
  return remoteTs > now + 5000 ? now : remoteTs;
}
