import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Copy,
  Check,
  Download,
  Edit3,
  Trash2,
  FolderInput,
  ExternalLink,
  Upload,
  Plus,
  Loader2,
  AlertCircle,
  RefreshCw,
  FileText,
  KeyRound,
  Eye,
  EyeOff,
  Shield,
  Lock
} from 'lucide-react';
import {
  VaultItem,
  VaultFolder,
  VaultLink,
  MAX_UPLOAD_BYTES,
  formatBytes,
  formatShortDate,
  getItemTypeLabel,
  isImageItem,
  isPdfItem,
  isTextItem,
  isSafeExternalUrl,
  createClientRequestId,
  sanitizePasswordInput
} from './vaultTypes';
import { fetchVaultBlob, extractVaultErrorMessage } from './vaultApi';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidth?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

const ModalShell: React.FC<ModalShellProps> = ({
  title,
  subtitle,
  onClose,
  maxWidth = 'max-w-2xl',
  children,
  footer
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[92vh] sm:max-h-[88vh] bg-[#0f111a] border border-white/10 rounded-t-2xl sm:rounded-xl shadow-2xl flex flex-col overflow-hidden`}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-semibold text-white truncate">{title}</h3>
            {subtitle && <p className="text-xs text-slate-400 truncate mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && (
          <div className="px-5 py-3.5 border-t border-white/10 bg-[#0b0d14] flex items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 1. ITEM PREVIEW / READER MODAL
// =========================================================================
interface ItemPreviewModalProps {
  item: VaultItem;
  isPrivate: boolean;
  token: string;
  privateToken?: string | null;
  onClose: () => void;
  onEdit: (item: VaultItem) => void;
  onDownload: (item: VaultItem) => void;
  onRenameMove: (item: VaultItem) => void;
  onDelete: (item: VaultItem) => void;
}

export const ItemPreviewModal: React.FC<ItemPreviewModalProps> = ({
  item,
  isPrivate,
  token,
  privateToken,
  onClose,
  onEdit,
  onDownload,
  onRenameMove,
  onDelete
}) => {
  const [copied, setCopied] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const canPreviewBinary = !isTextItem(item) && (isImageItem(item) || isPdfItem(item));

  useEffect(() => {
    if (!canPreviewBinary) return;
    let active = true;
    let createdUrl: string | null = null;
    setPreviewLoading(true);
    setPreviewError(null);

    const endpoint = isPrivate
      ? `/api/vault/private-folder/download/${encodeURIComponent(item.id)}`
      : `/api/vault/download/${encodeURIComponent(item.id)}`;

    fetchVaultBlob(endpoint, token, isPrivate ? privateToken : null)
      .then((res) => {
        if (!active) return;
        if (!res.ok || !res.blob) {
          setPreviewError('Preview unavailable for this file. Use Download to open it locally.');
          return;
        }
        createdUrl = URL.createObjectURL(res.blob);
        setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (active) setPreviewError('Could not load file preview.');
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [canPreviewBinary, isPrivate, item.id, token, privateToken]);

  const handleCopyText = async () => {
    if (!item.content) return;
    try {
      await navigator.clipboard.writeText(item.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <ModalShell
      title={item.name}
      subtitle={`${item.folder || 'General'} · ${getItemTypeLabel(item)} · ${formatBytes(item.sizeBytes)} · Updated ${formatShortDate(item.updatedAt)}`}
      onClose={onClose}
      maxWidth="max-w-3xl"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onDelete(item)}
              className="h-9 px-3 rounded-lg border border-rose-500/25 text-rose-300 hover:bg-rose-500/15 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 size={14} />
              <span>Delete</span>
            </button>
            <button
              type="button"
              onClick={() => onRenameMove(item)}
              className="h-9 px-3 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <FolderInput size={14} />
              <span>Rename / Move</span>
            </button>
          </div>
          <div className="flex items-center gap-2">
            {isTextItem(item) && (
              <>
                <button
                  type="button"
                  onClick={handleCopyText}
                  className="h-9 px-3 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onEdit(item)}
                  className="h-9 px-3.5 rounded-lg bg-[#FF5500] hover:bg-[#e84d00] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 size={14} />
                  <span>Edit</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onDownload(item)}
              className="h-9 px-3.5 rounded-lg border border-white/15 bg-white/10 hover:bg-white/15 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={14} />
              <span>Download</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {item.description && (
          <p className="text-sm text-slate-300 leading-relaxed">{item.description}</p>
        )}

        {isTextItem(item) ? (
          <div className="rounded-lg bg-[#080a0f] border border-white/10 p-4 overflow-x-auto">
            <pre className="text-xs sm:text-sm text-slate-200 font-mono whitespace-pre-wrap break-words leading-relaxed">
              {item.content || '(Empty document)'}
            </pre>
          </div>
        ) : canPreviewBinary ? (
          <div className="rounded-lg bg-[#080a0f] border border-white/10 p-3 min-h-[240px] flex items-center justify-center">
            {previewLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 size={16} className="animate-spin" />
                <span>Loading preview...</span>
              </div>
            ) : previewError ? (
              <p className="text-xs text-slate-400 text-center">{previewError}</p>
            ) : blobUrl && isImageItem(item) ? (
              <img
                src={blobUrl}
                alt={item.name}
                className="max-h-[58vh] w-auto object-contain rounded"
              />
            ) : blobUrl && isPdfItem(item) ? (
              <iframe
                src={blobUrl}
                title={item.name}
                className="w-full h-[58vh] rounded bg-white"
              />
            ) : null}
          </div>
        ) : (
          <div className="rounded-lg bg-[#080a0f] border border-white/10 p-6 text-center space-y-2">
            <FileText size={28} className="mx-auto text-slate-500" />
            <p className="text-sm font-medium text-slate-200">{item.originalFileName || item.name}</p>
            <p className="text-xs text-slate-400">
              Inline preview is not supported for this file format. Download to open it directly.
            </p>
          </div>
        )}

        {Array.isArray(item.links) && item.links.length > 0 && (
          <div className="pt-2 space-y-2">
            <h4 className="text-xs font-medium uppercase tracking-wider text-slate-400">Attached Links</h4>
            <div className="divide-y divide-white/10 rounded-lg border border-white/10 bg-[#080a0f]">
              {item.links.map((link, index) => {
                const safe = isSafeExternalUrl(link.url);
                return (
                  <div key={`${link.url}_${index}`} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-200 truncate">{link.title || link.url}</p>
                      <p className="text-[11px] text-slate-500 truncate">{link.url}</p>
                    </div>
                    {safe && (
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-2.5 rounded-md border border-white/10 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1.5 shrink-0"
                      >
                        <span>Open</span>
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};

// =========================================================================
// 2. TEXT DOCUMENT EDITOR MODAL (WITH CONFLICT GUARD & DRAFT PRESERVATION)
// =========================================================================
interface DocumentEditorModalProps {
  initialItem: VaultItem | null;
  folders: VaultFolder[];
  defaultFolder: string;
  isPrivate: boolean;
  onClose: () => void;
  onSave: (payload: {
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
  }) => Promise<{ ok: boolean; error?: string; conflictItem?: VaultItem }>;
}

export const DocumentEditorModal: React.FC<DocumentEditorModalProps> = ({
  initialItem,
  folders,
  defaultFolder,
  isPrivate,
  onClose,
  onSave
}) => {
  const [name, setName] = useState(initialItem?.name || '');
  const [description, setDescription] = useState(initialItem?.description || '');
  const [folder, setFolder] = useState(initialItem?.folder || defaultFolder);
  const [content, setContent] = useState(initialItem?.content || '');
  const [links, setLinks] = useState<VaultLink[]>(initialItem?.links ? [...initialItem.links] : []);
  const [isProtected, setIsProtected] = useState(Boolean(initialItem?.isProtected || isPrivate));
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState<string | undefined>(initialItem?.updatedAt);

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictItem, setConflictItem] = useState<VaultItem | null>(null);
  const requestIdRef = useRef<string>(createClientRequestId('doc'));

  const handleAddLink = () => {
    const trimmedUrl = newLinkUrl.trim();
    if (!trimmedUrl) return;
    if (!isSafeExternalUrl(trimmedUrl)) {
      setError('Links must start with https:// or http://');
      return;
    }
    setLinks((prev) => [...prev, { title: newLinkTitle.trim() || trimmedUrl, url: trimmedUrl, status: 'valid' }]);
    setNewLinkTitle('');
    setNewLinkUrl('');
    setError(null);
  };

  const handleSubmit = async (forceOverwrite = false) => {
    if (!name.trim()) {
      setError('Document title is required.');
      return;
    }
    setIsSaving(true);
    setError(null);
    if (forceOverwrite) {
      requestIdRef.current = createClientRequestId('doc');
    }
    try {
      const result = await onSave({
        id: initialItem?.id,
        name: name.trim(),
        description: description.trim(),
        folder,
        content,
        links,
        isProtected,
        expectedUpdatedAt,
        forceOverwrite,
        clientRequestId: requestIdRef.current
      });
      if (result.conflictItem) {
        setConflictItem(result.conflictItem);
        setError(extractVaultErrorMessage(result.error, 'A newer version exists on the server.'));
        return;
      }
      if (!result.ok) {
        setError(extractVaultErrorMessage(result.error, 'Could not save document. Your draft is preserved — retry when ready.'));
        return;
      }
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleLoadServerVersion = () => {
    if (!conflictItem) return;
    setName(conflictItem.name);
    setDescription(conflictItem.description || '');
    setFolder(conflictItem.folder || defaultFolder);
    setContent(conflictItem.content || '');
    setLinks(conflictItem.links ? [...conflictItem.links] : []);
    setExpectedUpdatedAt(conflictItem.updatedAt);
    setConflictItem(null);
    setError(null);
    requestIdRef.current = createClientRequestId('doc');
  };

  const folderNames = Array.from(new Set([defaultFolder, ...folders.map((f) => f.name), folder].filter(Boolean)));
  const byteSize = new TextEncoder().encode(content).length;

  return (
    <ModalShell
      title={initialItem ? 'Edit Text Document' : isPrivate ? 'New Private Document' : 'New Text Document'}
      subtitle={`${formatBytes(byteSize)} · Changes sync immediately across all sessions`}
      onClose={onClose}
      maxWidth="max-w-3xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="h-10 px-4 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit(false)}
            disabled={isSaving}
            className={`h-10 px-5 rounded-lg text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
              isPrivate ? 'bg-rose-600 hover:bg-rose-500' : 'bg-[#FF5500] hover:bg-[#e84d00]'
            }`}
          >
            {isSaving && <Loader2 size={14} className="animate-spin" />}
            <span>{isSaving ? 'Saving...' : initialItem ? 'Save Changes' : 'Create Document'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs space-y-2">
            <div className="flex items-start gap-2">
              <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-400" />
              <span>{error}</span>
            </div>
            {conflictItem ? (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <button
                  type="button"
                  onClick={handleLoadServerVersion}
                  className="h-8 px-3 rounded-md bg-white/10 hover:bg-white/15 text-white text-xs font-medium cursor-pointer"
                >
                  Load Latest Version
                </button>
                <button
                  type="button"
                  onClick={() => void handleSubmit(true)}
                  className="h-8 px-3 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium cursor-pointer"
                >
                  Overwrite With My Changes
                </button>
              </div>
            ) : (
              <div className="pl-6">
                <button
                  type="button"
                  onClick={() => void handleSubmit(false)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-white underline underline-offset-4 cursor-pointer"
                >
                  <RefreshCw size={12} />
                  <span>Retry Save</span>
                </button>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Document Title</label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="e.g., Windows Activation Notes"
              className="w-full h-10 bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg px-3 text-sm text-white placeholder-slate-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Folder</label>
            <select
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              className="w-full h-10 bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg px-3 text-sm text-white outline-none"
            >
              {folderNames.map((fName) => (
                <option key={fName} value={fName} className="bg-[#0f111a]">
                  {fName}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Summary (optional)</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief note about what this document contains"
            className="w-full h-10 bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg px-3 text-sm text-white placeholder-slate-500 outline-none"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-medium text-slate-300">Content</label>
            <span className="text-[11px] text-slate-500 tabular-nums">{content.length} chars</span>
          </div>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={11}
            placeholder="Write commands, notes, scripts, or documentation..."
            className="w-full bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg p-3.5 text-xs sm:text-sm font-mono text-slate-100 placeholder-slate-600 outline-none resize-y leading-relaxed"
          />
        </div>

        {/* Optional Attached Links */}
        <div className="space-y-2 pt-1">
          <label className="block text-xs font-medium text-slate-300">Attached Links</label>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_auto] gap-2">
            <input
              type="text"
              value={newLinkTitle}
              onChange={(e) => setNewLinkTitle(e.target.value)}
              placeholder="Link label"
              className="h-9 bg-[#080a0f] border border-white/15 rounded-lg px-3 text-xs text-white placeholder-slate-500 outline-none"
            />
            <input
              type="url"
              value={newLinkUrl}
              onChange={(e) => setNewLinkUrl(e.target.value)}
              placeholder="https://example.com"
              className="h-9 bg-[#080a0f] border border-white/15 rounded-lg px-3 text-xs text-white placeholder-slate-500 outline-none"
            />
            <button
              type="button"
              onClick={handleAddLink}
              className="h-9 px-3 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus size={14} />
              <span>Add</span>
            </button>
          </div>
          {links.length > 0 && (
            <div className="divide-y divide-white/10 rounded-lg border border-white/10 bg-[#080a0f]">
              {links.map((lk, idx) => (
                <div key={`${lk.url}_${idx}`} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-300 truncate">
                    {lk.title} <span className="text-slate-500">· {lk.url}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setLinks((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer shrink-0"
                    aria-label="Remove link"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {!isPrivate && (
          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={isProtected}
              onChange={(e) => setIsProtected(e.target.checked)}
              className="w-4 h-4 rounded border-white/20 bg-[#080a0f] accent-[#FF5500]"
            />
            <span>Mark as sensitive / protected document</span>
          </label>
        )}
      </div>
    </ModalShell>
  );
};

// =========================================================================
// 3. FILE UPLOAD MODAL (MULTI-FILE + IDEMPOTENT REQUEST IDS)
// =========================================================================
interface QueuedUpload {
  id: string;
  requestId: string;
  file: File;
  status: 'pending' | 'uploading' | 'done' | 'error';
  error?: string;
}

interface FileUploadModalProps {
  folders: VaultFolder[];
  defaultFolder: string;
  isPrivate: boolean;
  onClose: () => void;
  onUploadFile: (payload: {
    fileName: string;
    name: string;
    description: string;
    folder: string;
    mimeType: string;
    base64Data: string;
    clientRequestId: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export const FileUploadModal: React.FC<FileUploadModalProps> = ({
  folders,
  defaultFolder,
  isPrivate,
  onClose,
  onUploadFile
}) => {
  const [folder, setFolder] = useState(defaultFolder);
  const [description, setDescription] = useState('');
  const [queue, setQueue] = useState<QueuedUpload[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const addFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    const additions: QueuedUpload[] = [];
    Array.from(fileList).forEach((file) => {
      if (file.size > MAX_UPLOAD_BYTES) {
        additions.push({
          id: `${file.name}_${Date.now()}_${Math.random()}`,
          requestId: createClientRequestId('upl'),
          file,
          status: 'error',
          error: 'Exceeds 50 MB limit'
        });
      } else {
        additions.push({
          id: `${file.name}_${Date.now()}_${Math.random()}`,
          requestId: createClientRequestId('upl'),
          file,
          status: 'pending'
        });
      }
    });
    setQueue((prev) => [...prev, ...additions]);
  };

  const handleUploadAll = async () => {
    const pendingItems = queue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (pendingItems.length === 0) return;

    setIsUploading(true);
    let anyFailed = false;

    for (const entry of pendingItems) {
      if (entry.file.size > MAX_UPLOAD_BYTES) {
        anyFailed = true;
        continue;
      }
      setQueue((prev) =>
        prev.map((q) => (q.id === entry.id ? { ...q, status: 'uploading', error: undefined } : q))
      );
      try {
        const base64Data = await readFileAsBase64(entry.file);
        const result = await onUploadFile({
          fileName: entry.file.name,
          name: entry.file.name,
          description: description.trim(),
          folder,
          mimeType: entry.file.type || 'application/octet-stream',
          base64Data,
          clientRequestId: entry.requestId
        });
        if (result.ok) {
          setQueue((prev) => prev.map((q) => (q.id === entry.id ? { ...q, status: 'done' } : q)));
        } else {
          anyFailed = true;
          setQueue((prev) =>
            prev.map((q) =>
              q.id === entry.id
                ? { ...q, status: 'error', error: extractVaultErrorMessage(result.error, 'Upload failed') }
                : q
            )
          );
        }
      } catch {
        anyFailed = true;
        setQueue((prev) =>
          prev.map((q) => (q.id === entry.id ? { ...q, status: 'error', error: 'Could not read or send file' } : q))
        );
      }
    }

    setIsUploading(false);
    if (!anyFailed) {
      setTimeout(() => onClose(), 350);
    }
  };

  const folderNames = Array.from(new Set([defaultFolder, ...folders.map((f) => f.name), folder].filter(Boolean)));
  const uploadableCount = queue.filter((q) => q.status === 'pending' || (q.status === 'error' && q.file.size <= MAX_UPLOAD_BYTES)).length;

  return (
    <ModalShell
      title={isPrivate ? 'Upload to Private Folder' : 'Upload Files'}
      subtitle="Supports documents, images, PDFs, archives, and text files up to 50 MB each"
      onClose={onClose}
      maxWidth="max-w-xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            className="h-10 px-4 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => void handleUploadAll()}
            disabled={isUploading || uploadableCount === 0}
            className={`h-10 px-5 rounded-lg text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
              isPrivate ? 'bg-rose-600 hover:bg-rose-500' : 'bg-[#FF5500] hover:bg-[#e84d00]'
            }`}
          >
            {isUploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            <span>
              {isUploading
                ? 'Uploading...'
                : uploadableCount > 0
                  ? `Upload ${uploadableCount} File${uploadableCount > 1 ? 's' : ''}`
                  : 'Select Files'}
            </span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            addFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`border border-dashed rounded-xl p-7 text-center transition-colors cursor-pointer ${
            isDragging
              ? 'border-[#FF5500] bg-[#FF5500]/10'
              : 'border-white/15 bg-[#080a0f] hover:border-white/30'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <Upload size={24} className="mx-auto text-slate-400 mb-2" />
          <p className="text-sm font-medium text-white">Drop files here or click to browse</p>
          <p className="text-xs text-slate-500 mt-1">Maximum 50 MB per file</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Destination Folder</label>
            <select
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              disabled={isUploading}
              className="w-full h-10 bg-[#080a0f] border border-white/15 rounded-lg px-3 text-sm text-white outline-none"
            >
              {folderNames.map((fName) => (
                <option key={fName} value={fName} className="bg-[#0f111a]">
                  {fName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Note (optional)</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isUploading}
              placeholder="Optional description"
              className="w-full h-10 bg-[#080a0f] border border-white/15 rounded-lg px-3 text-sm text-white placeholder-slate-500 outline-none"
            />
          </div>
        </div>

        {queue.length > 0 && (
          <div className="divide-y divide-white/10 rounded-lg border border-white/10 bg-[#080a0f] max-h-52 overflow-y-auto">
            {queue.map((entry) => (
              <div key={entry.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-200 truncate">{entry.file.name}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {formatBytes(entry.file.size)}
                    {entry.error ? <span className="text-rose-400"> · {entry.error}</span> : null}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {entry.status === 'uploading' && <Loader2 size={14} className="animate-spin text-[#FF5500]" />}
                  {entry.status === 'done' && <Check size={14} className="text-emerald-400" />}
                  {entry.status === 'error' && <AlertCircle size={14} className="text-rose-400" />}
                  {!isUploading && entry.status !== 'done' && (
                    <button
                      type="button"
                      onClick={() => setQueue((prev) => prev.filter((q) => q.id !== entry.id))}
                      className="text-slate-500 hover:text-white p-1 cursor-pointer"
                      aria-label="Remove file"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

// =========================================================================
// 4. RENAME / MOVE ITEM MODAL
// =========================================================================
interface RenameMoveModalProps {
  item: VaultItem;
  folders: VaultFolder[];
  defaultFolder: string;
  onClose: () => void;
  onSubmit: (payload: { name: string; folder: string; description: string }) => Promise<{ ok: boolean; error?: string }>;
}

export const RenameMoveModal: React.FC<RenameMoveModalProps> = ({
  item,
  folders,
  defaultFolder,
  onClose,
  onSubmit
}) => {
  const [name, setName] = useState(item.name);
  const [folder, setFolder] = useState(item.folder || defaultFolder);
  const [description, setDescription] = useState(item.description || '');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const folderNames = Array.from(new Set([defaultFolder, ...folders.map((f) => f.name), folder].filter(Boolean)));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Item name is required.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const res = await onSubmit({ name: name.trim(), folder, description: description.trim() });
      if (!res.ok) {
        setError(extractVaultErrorMessage(res.error, 'Could not update item.'));
        return;
      }
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalShell title="Rename or Move Item" onClose={onClose} maxWidth="max-w-md">
      <form onSubmit={handleSave} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full h-10 bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg px-3 text-sm text-white outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Folder</label>
          <select
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            className="w-full h-10 bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg px-3 text-sm text-white outline-none"
          >
            {folderNames.map((fName) => (
              <option key={fName} value={fName} className="bg-[#0f111a]">
                {fName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Description</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional summary"
            className="w-full h-10 bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg px-3 text-sm text-white placeholder-slate-500 outline-none"
          />
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="h-10 px-5 rounded-lg bg-[#FF5500] hover:bg-[#e84d00] text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isSaving && <Loader2 size={14} className="animate-spin" />}
            <span>Save</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

// =========================================================================
// 5. CREATE / RENAME FOLDER MODAL
// =========================================================================
const FOLDER_COLORS = ['#FF5500', '#38BDF8', '#10B981', '#F59E0B', '#A855F7', '#F43F5E', '#64748B'];

interface FolderFormModalProps {
  existingFolder?: VaultFolder | null;
  isPrivate: boolean;
  onClose: () => void;
  onSubmit: (payload: { name: string; color: string; clientRequestId: string }) => Promise<{ ok: boolean; error?: string }>;
}

export const FolderFormModal: React.FC<FolderFormModalProps> = ({
  existingFolder,
  isPrivate,
  onClose,
  onSubmit
}) => {
  const [name, setName] = useState(existingFolder?.name || '');
  const [color, setColor] = useState(existingFolder?.color || (isPrivate ? '#F43F5E' : '#FF5500'));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef<string>(createClientRequestId('fld'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Folder name is required.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const res = await onSubmit({ name: name.trim(), color, clientRequestId: reqIdRef.current });
      if (!res.ok) {
        setError(extractVaultErrorMessage(res.error, 'Could not save folder.'));
        return;
      }
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalShell
      title={existingFolder ? 'Rename Folder' : isPrivate ? 'New Private Folder' : 'New Folder'}
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Folder Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            placeholder="e.g., Client Backups"
            className="w-full h-10 bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg px-3 text-sm text-white placeholder-slate-500 outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-2">Folder Accent</label>
          <div className="flex items-center gap-2.5">
            {FOLDER_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setColor(hex)}
                aria-label={`Select color ${hex}`}
                style={{ backgroundColor: hex }}
                className={`w-7 h-7 rounded-md cursor-pointer transition-transform ${
                  color === hex ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0f111a] scale-105' : 'opacity-75 hover:opacity-100'
                }`}
              />
            ))}
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="h-10 px-5 rounded-lg bg-[#FF5500] hover:bg-[#e84d00] text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isSaving && <Loader2 size={14} className="animate-spin" />}
            <span>{existingFolder ? 'Save Folder' : 'Create Folder'}</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

// =========================================================================
// 6. CHANGE PASSWORD MODAL (MAIN VAULT OR PRIVATE FOLDER)
// =========================================================================
interface PasswordSettingsModalProps {
  mode: 'vault' | 'private';
  onClose: () => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean; error?: string; message?: string }>;
}

export const PasswordSettingsModal: React.FC<PasswordSettingsModalProps> = ({
  mode,
  onClose,
  onChangePassword
}) => {
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isPrivate = mode === 'private';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedCurrent = sanitizePasswordInput(currentPw);
    const cleanedNew = sanitizePasswordInput(newPw);
    const cleanedConfirm = sanitizePasswordInput(confirmPw);

    if (!cleanedCurrent) {
      setError('Current password is required.');
      return;
    }
    if (cleanedNew.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (cleanedNew !== cleanedConfirm) {
      setError('New passwords do not match.');
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const res = await onChangePassword(cleanedCurrent, cleanedNew);
      if (!res.ok) {
        setError(extractVaultErrorMessage(res.error, 'Could not update password.'));
        return;
      }
      setSuccessMsg(extractVaultErrorMessage(res.message, 'Password updated securely.'));
      setTimeout(() => onClose(), 900);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalShell
      title={isPrivate ? 'Change Private Folder Password' : 'Change Vault Password'}
      subtitle="All active sessions will lock after the password is updated."
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {successMsg && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
            <Check size={14} className="shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Current Password</label>
          <div className="relative">
            <input
              type={showPw ? 'text' : 'password'}
              value={currentPw}
              onChange={(e) => {
                setCurrentPw(e.target.value);
                setError(null);
              }}
              autoComplete="current-password"
              className="w-full h-10 bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg pl-3 pr-10 text-sm text-white outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              aria-label={showPw ? 'Hide passwords' : 'Show passwords'}
            >
              {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">New Password (min 8 characters)</label>
          <input
            type={showPw ? 'text' : 'password'}
            value={newPw}
            onChange={(e) => {
              setNewPw(e.target.value);
              setError(null);
            }}
            autoComplete="new-password"
            className="w-full h-10 bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg px-3 text-sm text-white outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Confirm New Password</label>
          <input
            type={showPw ? 'text' : 'password'}
            value={confirmPw}
            onChange={(e) => {
              setConfirmPw(e.target.value);
              setError(null);
            }}
            autoComplete="new-password"
            className="w-full h-10 bg-[#080a0f] border border-white/15 focus:border-[#FF5500] rounded-lg px-3 text-sm text-white outline-none"
          />
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className={`h-10 px-5 rounded-lg text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
              isPrivate ? 'bg-rose-600 hover:bg-rose-500' : 'bg-[#FF5500] hover:bg-[#e84d00]'
            }`}
          >
            {isSaving ? <Loader2 size={14} className="animate-spin" /> : isPrivate ? <Shield size={14} /> : <KeyRound size={14} />}
            <span>Update Password</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

// =========================================================================
// 7. CONFIRM DELETE MODAL
// =========================================================================
interface ConfirmDeleteModalProps {
  title: string;
  description: string;
  onClose: () => void;
  onConfirm: () => Promise<{ ok: boolean; error?: string }>;
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  title,
  description,
  onClose,
  onConfirm
}) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setIsDeleting(true);
    setError(null);
    try {
      const res = await onConfirm();
      if (!res.ok) {
        setError(extractVaultErrorMessage(res.error, 'Could not complete deletion.'));
        return;
      }
      onClose();
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <ModalShell title={title} onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <p className="text-sm text-slate-300 leading-relaxed">{description}</p>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="h-10 px-4 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={isDeleting}
            className="h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            <span>Delete</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

export { Lock };
