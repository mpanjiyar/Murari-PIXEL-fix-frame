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

export type SyncStatus = 'live' | 'syncing' | 'offline';

export interface VaultBroadcastMessage {
  sourceId: string;
  scope: 'vault' | 'private';
  action: 'upsert' | 'delete' | 'folders' | 'sync' | 'locked';
  item?: VaultItem;
  id?: string;
  folders?: VaultFolder[];
  revision?: number;
  timestamp: number;
}

export const VAULT_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;
export const PRIVATE_FOLDER_KEY = '__PRIVATE_FOLDER__';
export const TECH_LINKS_KEY = '__TECH_LINKS__';
export const DEFAULT_VAULT_FOLDER = '01 – Windows';
export const DEFAULT_PRIVATE_SUBFOLDER = 'General Private';
export const INVALID_PASSWORD_TEXT = 'Incorrect Password. Please Try Again.';
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const VAULT_BROADCAST_CHANNEL = 'techvanta_vault_sync_v2';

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
  const now = Date.now();
  const diffSec = Math.floor((now - date.getTime()) / 1000);
  if (diffSec >= 0 && diffSec < 60) return 'Just now';
  if (diffSec >= 60 && diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec >= 3600 && diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined
  });
}

export function upsertItemList(list: VaultItem[], incoming: VaultItem): VaultItem[] {
  const idx = list.findIndex((it) => it.id === incoming.id);
  if (idx === -1) return [incoming, ...list];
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
  if (item.mimeType && item.mimeType.toLowerCase().startsWith('image/')) return true;
  return false;
}

export function isPdfItem(item: VaultItem): boolean {
  if (item.fileType === 'pdf') return true;
  if (item.mimeType && item.mimeType.toLowerCase() === 'application/pdf') return true;
  return false;
}

export function isTextItem(item: VaultItem): boolean {
  if (item.fileType === 'text') return true;
  if (typeof item.content === 'string') return true;
  return false;
}

export function getItemTypeLabel(item: VaultItem): string {
  switch (item.fileType) {
    case 'text':
      return 'Text';
    case 'pdf':
      return 'PDF';
    case 'doc':
    case 'docx':
      return 'Doc';
    case 'xls':
    case 'xlsx':
      return 'Sheet';
    case 'zip':
      return 'Archive';
    case 'jpg':
    case 'jpeg':
    case 'png':
    case 'webp':
      return 'Image';
    default:
      return 'File';
  }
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
    // BroadcastChannel unavailable in restricted contexts
  }
}

export function subscribeVaultBroadcast(
  sourceId: string,
  handler: (message: VaultBroadcastMessage) => void
): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  try {
    const channel = new BroadcastChannel(VAULT_BROADCAST_CHANNEL);
    channel.onmessage = (event: MessageEvent<VaultBroadcastMessage>) => {
      const msg = event.data;
      if (!msg || msg.sourceId === sourceId) return;
      handler(msg);
    };
    return () => {
      try {
        channel.close();
      } catch {
        // ignore close error
      }
    };
  } catch {
    return () => {};
  }
}
