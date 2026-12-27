import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Upload,
  FileText,
  Download,
  Pencil,
  Trash2,
  FolderOpen,
  Lock,
  Copy,
  Check,
  ExternalLink,
  Plus,
  Loader2,
  AlertCircle,
  ShieldCheck,
  RotateCcw,
  Ban,
  AlertTriangle,
  Link as LinkIcon
} from 'lucide-react';
import { PasswordToggleButton } from './PasswordToggleButton';
import {
  VaultItem,
  VaultFolder,
  VaultLink,
  DuplicateMode,
  MAX_UPLOAD_BYTES,
  buildFolderTree,
  formatBytes,
  formatExactDate,
  getItemTypeLabel,
  isImageItem,
  isPdfItem,
  isMediaItem,
  isSafeExternalUrl,
  sanitizePasswordInput
} from './vaultTypes';
import {
  fetchVaultBlob,
  uploadVaultFileWithProgress,
  extractVaultErrorMessage
} from './vaultApi';
import { getVaultPalette } from './vaultTheme';

const BLOCKED_EXTENSIONS = new Set([
  'exe', 'msi', 'bat', 'cmd', 'com', 'scr', 'pif', 'ps1', 'vbs', 'js', 'jse', 'wsf', 'sh', 'dll', 'sys', 'reg', 'hta', 'jar'
]);

const FOLDER_SWATCHES = [
  { label: 'Brand Red', value: '#E90005' },
  { label: 'Violet', value: '#7C3AED' },
  { label: 'Electric Blue', value: '#2563EB' },
  { label: 'Emerald', value: '#059669' },
  { label: 'Amber', value: '#D97706' },
  { label: 'Slate', value: '#64748B' }
];

function useEscapeClose(onClose: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, active]);
}

const ModalFrame: React.FC<{
  currentTheme?: string;
  isSecret?: boolean;
  maxWidth?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ currentTheme = 'normal', isSecret = false, maxWidth = 'max-w-lg', onClose, children }) => {
  useEscapeClose(onClose, true);
  const p = getVaultPalette(currentTheme, isSecret);
  return (
    <div
      className={`fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4 motion-safe:animate-[fadeIn_0.16s_ease-out] ${p.overlayBg}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`vault-modal-enter w-full ${maxWidth} max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl border overflow-hidden [&_h2]:font-['Plus_Jakarta_Sans','DM_Sans',sans-serif] [&_h2]:tracking-[-0.02em] [&_h3]:font-['Plus_Jakarta_Sans','DM_Sans',sans-serif] [&_h3]:tracking-[-0.015em] ${p.modalBg} ${p.monoFont}`}
      >
        {children}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 1. CONFIRM ACTION MODAL
// ---------------------------------------------------------------------------

export interface ConfirmActionModalProps {
  title: string;
  message: string;
  confirmLabel: string;
  tone?: 'danger' | 'warning' | 'primary';
  isSecret?: boolean;
  isBusy?: boolean;
  currentTheme?: string;
  onConfirm: () => void;
  onClose: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  title,
  message,
  confirmLabel,
  tone = 'danger',
  isSecret = false,
  isBusy = false,
  currentTheme = 'normal',
  onConfirm,
  onClose
}) => {
  const p = getVaultPalette(currentTheme, isSecret);
  const toneClass = tone === 'danger' ? p.dangerBtn : tone === 'warning' ? p.warningBtn : p.primaryBtn;
  const iconTone = tone === 'danger' ? p.dangerBox : tone === 'warning' ? p.warningBox : p.accentIconBox;

  return (
    <ModalFrame currentTheme={currentTheme} isSecret={isSecret} maxWidth="max-w-md" onClose={onClose}>
      <div className="p-6">
        <div className="flex items-start gap-3.5">
          <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${iconTone}`}>
            <AlertTriangle size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className={`text-base font-semibold ${p.heading}`}>{title}</h3>
            <p className={`text-sm mt-1.5 leading-relaxed ${p.muted}`}>{message}</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2.5 mt-6">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className={`h-10 px-4 rounded-xl text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 ${p.secondaryBtn}`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className={`h-10 px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${toneClass}`}
          >
            {isBusy && <Loader2 size={15} className="animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </ModalFrame>
  );
};

// ---------------------------------------------------------------------------
// 2. ITEM PREVIEW MODAL
// ---------------------------------------------------------------------------

export interface ItemPreviewModalProps {
  item: VaultItem;
  isSecret?: boolean;
  apiBase: string;
  vaultToken: string;
  privateToken?: string | null;
  currentTheme?: string;
  allowDownload?: boolean;
  onClose: () => void;
  onDownload: (item: VaultItem) => void;
  onEdit?: (item: VaultItem) => void;
  onRenameMove?: (item: VaultItem) => void;
  onTrashOrDelete?: (item: VaultItem) => void;
  onRestore?: (item: VaultItem) => void;
}

export const ItemPreviewModal: React.FC<ItemPreviewModalProps> = ({
  item,
  isSecret = false,
  apiBase,
  vaultToken,
  privateToken,
  currentTheme = 'normal',
  allowDownload = true,
  onClose,
  onDownload,
  onEdit,
  onRenameMove,
  onTrashOrDelete,
  onRestore
}) => {
  const p = getVaultPalette(currentTheme, isSecret);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [copiedContent, setCopiedContent] = useState(false);
  const [copiedChecksum, setCopiedChecksum] = useState(false);

  const isImg = isImageItem(item);
  const isPdf = isPdfItem(item);
  const isMedia = isMediaItem(item);
  const needsBlob = Boolean(item.storedFileName) && (isImg || isPdf || isMedia);
  const isAudio = Boolean(item.mimeType && item.mimeType.toLowerCase().startsWith('audio/'));
  const isTrashed = Boolean(item.deletedAt);

  useEffect(() => {
    if (!needsBlob) return;
    let active = true;
    let createdUrl: string | null = null;
    setLoadingPreview(true);
    setPreviewError(null);
    fetchVaultBlob(`${apiBase}/download/${encodeURIComponent(item.id)}?inline=1`, vaultToken, privateToken)
      .then((res) => {
        if (!active) return;
        if (!res.ok || !res.blob) {
          setPreviewError('Preview could not be loaded. Use Download to open this file.');
          return;
        }
        createdUrl = URL.createObjectURL(res.blob);
        setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (active) setPreviewError('Unable to load preview right now.');
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [apiBase, item.id, needsBlob, privateToken, vaultToken]);

  const handleCopyText = async (text: string, mode: 'content' | 'checksum') => {
    try {
      await navigator.clipboard.writeText(text);
      if (mode === 'content') {
        setCopiedContent(true);
        setTimeout(() => setCopiedContent(false), 1800);
      } else {
        setCopiedChecksum(true);
        setTimeout(() => setCopiedChecksum(false), 1800);
      }
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <ModalFrame currentTheme={currentTheme} isSecret={isSecret} maxWidth="max-w-3xl" onClose={onClose}>
      <div className={`px-5 py-4 border-b flex items-start justify-between gap-3 shrink-0 ${p.border}`}>
        <div className="min-w-0">
          <div className={`flex flex-wrap items-center gap-2 text-xs mb-1 ${p.muted}`}>
            <span>{getItemTypeLabel(item)}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{item.folder || 'General'}</span>
            {item.encrypted && (
              <>
                <span aria-hidden="true">·</span>
                <span className={`inline-flex items-center gap-1 ${p.accentText}`}>
                  <ShieldCheck size={12} /> Encrypted
                </span>
              </>
            )}
          </div>
          <h3 className={`text-base sm:text-lg font-semibold break-words ${p.heading}`}>{item.name}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close preview"
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer ${p.muted} ${p.hoverBg}`}
        >
          <X size={18} />
        </button>
      </div>

      <div className="p-5 overflow-y-auto space-y-5 flex-1">
        {item.description && <p className={`text-sm leading-relaxed ${p.text}`}>{item.description}</p>}

        {needsBlob && (
          <div className={`rounded-xl border overflow-hidden ${p.panelAlt}`}>
            {loadingPreview ? (
              <div className={`h-56 flex items-center justify-center gap-2.5 text-sm ${p.muted}`}>
                <Loader2 size={18} className="animate-spin" />
                <span>Decrypting preview...</span>
              </div>
            ) : previewError ? (
              <div className={`p-8 text-center text-sm flex flex-col items-center gap-2 ${p.muted}`}>
                <AlertCircle size={20} className="text-amber-500" />
                <span>{previewError}</span>
              </div>
            ) : blobUrl ? (
              isImg ? (
                <div className="p-3 flex items-center justify-center max-h-[55vh] overflow-auto">
                  <img src={blobUrl} alt={item.name} className="max-h-[50vh] w-auto rounded-lg object-contain" />
                </div>
              ) : isPdf ? (
                <iframe src={blobUrl} title={item.name} className="w-full h-[55vh] bg-white" />
              ) : isAudio ? (
                <div className="p-6">
                  <audio controls src={blobUrl} className="w-full" />
                </div>
              ) : (
                <video controls src={blobUrl} className="w-full max-h-[55vh] bg-black" />
              )
            ) : null}
          </div>
        )}

        {typeof item.content === 'string' && item.content.length > 0 && (
          <div className={`rounded-xl border overflow-hidden ${p.panelAlt}`}>
            <div className={`px-3.5 py-2 border-b flex items-center justify-between ${p.border}`}>
              <span className={`text-xs font-medium ${p.muted}`}>Content</span>
              <button
                type="button"
                onClick={() => handleCopyText(item.content || '', 'content')}
                className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg cursor-pointer ${p.text} ${p.hoverBg}`}
              >
                {copiedContent ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                <span>{copiedContent ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className={`p-4 text-xs sm:text-sm whitespace-pre-wrap break-words font-mono leading-relaxed max-h-[46vh] overflow-y-auto ${p.text}`}>
              {item.content}
            </pre>
          </div>
        )}

        {Array.isArray(item.links) && item.links.length > 0 && (
          <div className="space-y-2">
            <h4 className={`text-xs font-semibold ${p.muted}`}>Attached Links</h4>
            <div className="space-y-1.5">
              {item.links.filter((l) => isSafeExternalUrl(l.url)).map((link, idx) => (
                <a
                  key={`${link.url}_${idx}`}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${p.panelAlt} ${p.hoverBg}`}
                >
                  <div className="min-w-0">
                    <div className={`text-sm font-medium truncate ${p.heading}`}>{link.title || link.url}</div>
                    <div className={`text-xs truncate ${p.muted}`}>{link.url}</div>
                  </div>
                  <ExternalLink size={15} className={`${p.muted} shrink-0`} />
                </a>
              ))}
            </div>
          </div>
        )}

        <div className={`grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t text-xs ${p.border}`}>
          <div>
            <div className={p.subtle}>Size</div>
            <div className={`font-medium mt-0.5 tabular-nums ${p.heading}`}>{formatBytes(item.sizeBytes)}</div>
          </div>
          <div>
            <div className={p.subtle}>Updated</div>
            <div className={`font-medium mt-0.5 tabular-nums ${p.heading}`}>{formatExactDate(item.updatedAt)}</div>
          </div>
          <div>
            <div className={p.subtle}>Created</div>
            <div className={`font-medium mt-0.5 tabular-nums ${p.heading}`}>{formatExactDate(item.createdAt)}</div>
          </div>
          <div>
            <div className={p.subtle}>Revision</div>
            <div className={`font-medium mt-0.5 tabular-nums ${p.heading}`}>v{item.revision || 1}</div>
          </div>
        </div>

        {item.checksum && (
          <div className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border ${p.panelAlt}`}>
            <div className="min-w-0">
              <div className={`text-[11px] ${p.subtle}`}>SHA-256 Integrity Checksum</div>
              <div className={`text-xs font-mono truncate ${p.text}`}>{item.checksum}</div>
            </div>
            <button
              type="button"
              onClick={() => handleCopyText(item.checksum || '', 'checksum')}
              className={`h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1 shrink-0 cursor-pointer ${p.text} ${p.hoverBg}`}
            >
              {copiedChecksum ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
              <span>{copiedChecksum ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}
      </div>

      <div className={`px-5 py-3.5 border-t flex flex-wrap items-center justify-between gap-2 shrink-0 ${p.modalFooterBg}`}>
        <div className="flex items-center gap-2">
          {!isTrashed && onTrashOrDelete && (
            <button
              type="button"
              onClick={() => onTrashOrDelete(item)}
              className={`h-10 px-3.5 rounded-xl text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer ${p.dangerTextBtn}`}
            >
              <Trash2 size={14} />
              <span>Move to Trash</span>
            </button>
          )}
          {isTrashed && onRestore && (
            <button
              type="button"
              onClick={() => onRestore(item)}
              className={`h-10 px-3.5 rounded-xl text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer ${p.successBox}`}
            >
              <RotateCcw size={14} />
              <span>Restore</span>
            </button>
          )}
          {isTrashed && onTrashOrDelete && (
            <button
              type="button"
              onClick={() => onTrashOrDelete(item)}
              className={`h-10 px-3.5 rounded-xl text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer ${p.dangerBox}`}
            >
              <Trash2 size={14} />
              <span>Delete Forever</span>
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!isTrashed && onRenameMove && (
            <button
              type="button"
              onClick={() => onRenameMove(item)}
              className={`h-10 px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
            >
              <FolderOpen size={14} />
              <span>Rename / Move</span>
            </button>
          )}
          {!isTrashed && onEdit && item.fileType === 'text' && (
            <button
              type="button"
              onClick={() => onEdit(item)}
              className={`h-10 px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${p.secondaryBtn}`}
            >
              <Pencil size={14} />
              <span>Edit</span>
            </button>
          )}
          {allowDownload && (
            <button
              type="button"
              onClick={() => onDownload(item)}
              className={`h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${p.primaryBtn}`}
            >
              <Download size={14} />
              <span>Download</span>
            </button>
          )}
        </div>
      </div>
    </ModalFrame>
  );
};

// ---------------------------------------------------------------------------
// 3. DOCUMENT EDITOR MODAL
// ---------------------------------------------------------------------------

export interface DocumentEditorModalProps {
  initialItem?: VaultItem | null;
  folders: VaultFolder[];
  defaultFolder: string;
  isSecret?: boolean;
  currentTheme?: string;
  onSave: (payload: {
    id?: string;
    name: string;
    description: string;
    folder: string;
    content: string;
    links: VaultLink[];
    expectedUpdatedAt?: string;
    forceOverwrite?: boolean;
  }) => Promise<{ ok: boolean; error?: string; conflictItem?: VaultItem }>;
  onClose: () => void;
}

export const DocumentEditorModal: React.FC<DocumentEditorModalProps> = ({
  initialItem,
  folders,
  defaultFolder,
  isSecret = false,
  currentTheme = 'normal',
  onSave,
  onClose
}) => {
  const p = getVaultPalette(currentTheme, isSecret);
  const orderedFolders = buildFolderTree(folders);
  const [name, setName] = useState(initialItem?.name || '');
  const [description, setDescription] = useState(initialItem?.description || '');
  const [folder, setFolder] = useState(initialItem?.folder || defaultFolder);
  const [content, setContent] = useState(initialItem?.content || '');
  const [links, setLinks] = useState<VaultLink[]>(initialItem?.links || []);
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [conflictItem, setConflictItem] = useState<VaultItem | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const addLink = () => {
    const trimmedUrl = newLinkUrl.trim();
    if (!trimmedUrl) return;
    if (!isSafeExternalUrl(trimmedUrl)) {
      setError('Enter a valid http:// or https:// URL.');
      return;
    }
    setLinks((prev) => [...prev, { title: newLinkTitle.trim() || trimmedUrl, url: trimmedUrl, status: 'valid' }]);
    setNewLinkTitle('');
    setNewLinkUrl('');
    setError(null);
  };

  const submit = async (forceOverwrite = false) => {
    if (!name.trim()) {
      setError('Enter a title for this note.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const res = await onSave({
        id: initialItem?.id,
        name: name.trim(),
        description: description.trim(),
        folder,
        content,
        links,
        expectedUpdatedAt: initialItem?.updatedAt,
        forceOverwrite
      });
      if (!res.ok) {
        if (res.conflictItem) {
          setConflictItem(res.conflictItem);
          setError('A newer version of this note was saved on another device.');
        } else {
          setError(res.error || 'Could not save note. Your draft is still here.');
        }
      } else {
        onClose();
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalFrame currentTheme={currentTheme} isSecret={isSecret} maxWidth="max-w-2xl" onClose={onClose}>
      <div className={`px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0 ${p.border}`}>
        <div className="flex items-center gap-2.5">
          <FileText size={18} className={p.accentText} />
          <h3 className={`text-base font-semibold ${p.heading}`}>
            {initialItem ? 'Edit Encrypted Note' : isSecret ? 'New Secret Note' : 'New Encrypted Note'}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close editor"
          className={`w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}
        >
          <X size={18} />
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
        className="p-5 overflow-y-auto space-y-4 flex-1"
      >
        {error && (
          <div className={`p-3.5 rounded-xl border text-xs space-y-2.5 ${p.dangerBox}`}>
            <div className="flex items-start gap-2">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            {conflictItem && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setName(conflictItem.name);
                    setDescription(conflictItem.description || '');
                    setContent(conflictItem.content || '');
                    setLinks(conflictItem.links || []);
                    setConflictItem(null);
                    setError(null);
                  }}
                  className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${p.secondaryBtn}`}
                >
                  Load Latest Version
                </button>
                <button
                  type="button"
                  onClick={() => void submit(true)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${p.warningBtn}`}
                >
                  Keep My Draft & Overwrite
                </button>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Title</label>
            <input
              type="text"
              value={name}
              onChange={(e) => { setName(e.target.value); setError(null); }}
              placeholder="e.g. Server Recovery Checklist"
              required
              className={`w-full h-11 rounded-xl border px-3.5 text-sm outline-none ${p.input}`}
            />
          </div>
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Folder</label>
            <select
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              className={`w-full h-11 rounded-xl border px-3 text-sm outline-none ${p.input}`}
            >
              {orderedFolders.map((f) => (
                <option key={f.id} value={f.name} className={p.selectOption}>
                  {'— '.repeat(f.depth)}{f.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Summary (optional)</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief note description"
            className={`w-full h-10 rounded-xl border px-3.5 text-sm outline-none ${p.input}`}
          />
        </div>

        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Content</label>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={9}
            placeholder="Write your notes, commands, or structured records..."
            className={`w-full rounded-xl border p-3.5 text-sm font-mono outline-none resize-y leading-relaxed ${p.input}`}
          />
        </div>

        <div className={`space-y-2.5 pt-2 border-t ${p.border}`}>
          <div className={`flex items-center gap-1.5 text-xs font-medium ${p.text}`}>
            <LinkIcon size={13} />
            <span>Reference Links</span>
          </div>
          {links.length > 0 && (
            <div className="space-y-1.5">
              {links.map((l, idx) => (
                <div key={`${l.url}_${idx}`} className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${p.panelAlt}`}>
                  <span className={`truncate ${p.heading}`}>{l.title} — <span className={p.muted}>{l.url}</span></span>
                  <button
                    type="button"
                    onClick={() => setLinks((prev) => prev.filter((_, i) => i !== idx))}
                    className={`${p.muted} hover:text-rose-500 p-1 cursor-pointer`}
                    aria-label="Remove link"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_auto] gap-2">
            <input
              type="text"
              value={newLinkTitle}
              onChange={(e) => setNewLinkTitle(e.target.value)}
              placeholder="Label"
              className={`h-10 rounded-xl border px-3 text-xs outline-none ${p.input}`}
            />
            <input
              type="url"
              value={newLinkUrl}
              onChange={(e) => setNewLinkUrl(e.target.value)}
              placeholder="https://example.com"
              className={`h-10 rounded-xl border px-3 text-xs outline-none ${p.input}`}
            />
            <button
              type="button"
              onClick={addLink}
              className={`h-10 px-3.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer ${p.secondaryBtn}`}
            >
              <Plus size={14} /> Add
            </button>
          </div>
        </div>

        <div className={`flex items-center justify-end gap-2.5 pt-3 border-t ${p.border}`}>
          <button type="button" onClick={onClose} disabled={isSaving} className={`h-10 px-4 rounded-xl text-sm font-medium cursor-pointer ${p.secondaryBtn}`}>
            Cancel
          </button>
          <button type="submit" disabled={isSaving} className={`h-10 px-5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${p.primaryBtn}`}>
            {isSaving && <Loader2 size={15} className="animate-spin" />}
            <span>{isSaving ? 'Saving...' : initialItem ? 'Save Changes' : 'Create Note'}</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
};

// ---------------------------------------------------------------------------
// 4. MULTI-FILE UPLOAD MODAL
// ---------------------------------------------------------------------------

interface UploadQueueItem {
  id: string;
  file: File;
  status: 'queued' | 'uploading' | 'done' | 'skipped' | 'error' | 'cancelled';
  progress: number;
  message?: string;
}

export interface FileUploadModalProps {
  folders: VaultFolder[];
  defaultFolder: string;
  apiBase: string;
  vaultToken: string;
  privateToken?: string | null;
  maxUploadMb?: number;
  defaultDuplicateMode?: DuplicateMode;
  isSecret?: boolean;
  currentTheme?: string;
  onItemUploaded: (item: VaultItem, revision?: number) => void;
  onClose: () => void;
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
  apiBase,
  vaultToken,
  privateToken,
  maxUploadMb = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024)),
  defaultDuplicateMode = 'rename',
  isSecret = false,
  currentTheme = 'normal',
  onItemUploaded,
  onClose
}) => {
  const p = getVaultPalette(currentTheme, isSecret);
  const orderedFolders = buildFolderTree(folders);
  const [folder, setFolder] = useState(defaultFolder);
  const [description, setDescription] = useState('');
  const [duplicateMode, setDuplicateMode] = useState<DuplicateMode>(defaultDuplicateMode);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [alertText, setAlertText] = useState<string | null>(null);
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const maxBytes = maxUploadMb * 1024 * 1024;

  const enqueueFiles = useCallback(
    (incoming: FileList | File[]) => {
      const rejected: string[] = [];
      const additions: UploadQueueItem[] = [];
      Array.from(incoming).forEach((file) => {
        const ext = file.name.split('.').pop()?.toLowerCase() || '';
        if (BLOCKED_EXTENSIONS.has(ext)) {
          rejected.push(`${file.name} (blocked type)`);
          return;
        }
        if (file.size > maxBytes) {
          rejected.push(`${file.name} (over ${maxUploadMb} MB)`);
          return;
        }
        additions.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          file,
          status: 'queued',
          progress: 0
        });
      });
      setAlertText(rejected.length > 0 ? `Skipped ${rejected.length} file(s): ${rejected.join(', ')}` : null);
      if (additions.length > 0) setQueue((prev) => [...prev, ...additions]);
    },
    [maxBytes, maxUploadMb]
  );

  const uploadSingle = async (entry: UploadQueueItem) => {
    const controller = new AbortController();
    controllersRef.current.set(entry.id, controller);
    setQueue((prev) =>
      prev.map((q) => (q.id === entry.id ? { ...q, status: 'uploading', progress: 2, message: undefined } : q))
    );
    try {
      const base64Data = await readFileAsBase64(entry.file);
      if (controller.signal.aborted) {
        setQueue((prev) => prev.map((q) => (q.id === entry.id ? { ...q, status: 'cancelled', message: 'Cancelled' } : q)));
        return;
      }
      const res = await uploadVaultFileWithProgress(
        `${apiBase}/upload`,
        {
          name: entry.file.name,
          fileName: entry.file.name,
          description: description.trim(),
          folder,
          mimeType: entry.file.type || 'application/octet-stream',
          base64Data,
          duplicateMode
        },
        {
          token: vaultToken,
          privateToken,
          signal: controller.signal,
          onProgress: (percent) => {
            setQueue((prev) => prev.map((q) => (q.id === entry.id ? { ...q, progress: percent } : q)));
          }
        }
      );

      if (controller.signal.aborted) {
        setQueue((prev) => prev.map((q) => (q.id === entry.id ? { ...q, status: 'cancelled', message: 'Cancelled' } : q)));
        return;
      }
      if (res.ok && res.data?.item) {
        if (res.data.skipped) {
          setQueue((prev) =>
            prev.map((q) => (q.id === entry.id ? { ...q, status: 'skipped', progress: 100, message: 'Skipped duplicate' } : q))
          );
        } else {
          onItemUploaded(res.data.item, typeof res.data.revision === 'number' ? res.data.revision : undefined);
          setQueue((prev) =>
            prev.map((q) =>
              q.id === entry.id
                ? { ...q, status: 'done', progress: 100, message: res.data.replaced ? 'Replaced & encrypted' : 'Encrypted' }
                : q
            )
          );
        }
      } else {
        setQueue((prev) =>
          prev.map((q) =>
            q.id === entry.id
              ? { ...q, status: 'error', message: extractVaultErrorMessage(res.errorMessage, 'Upload failed') }
              : q
          )
        );
      }
    } catch {
      setQueue((prev) =>
        prev.map((q) => (q.id === entry.id ? { ...q, status: 'error', message: 'Could not read or send file.' } : q))
      );
    } finally {
      controllersRef.current.delete(entry.id);
    }
  };

  const startUploads = async () => {
    const pending = queue.filter((q) => q.status === 'queued' || q.status === 'error' || q.status === 'cancelled');
    if (pending.length === 0) return;
    setIsRunning(true);
    for (const entry of pending) {
      await uploadSingle(entry);
    }
    setIsRunning(false);
  };

  const cancelItem = (id: string) => {
    controllersRef.current.get(id)?.abort();
    setQueue((prev) => prev.map((q) => (q.id === id && q.status === 'queued' ? { ...q, status: 'cancelled' } : q)));
  };

  const pendingCount = queue.filter((q) => q.status === 'queued' || q.status === 'error' || q.status === 'cancelled').length;

  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      controllers.forEach((ctrl) => ctrl.abort());
    };
  }, []);

  return (
    <ModalFrame currentTheme={currentTheme} isSecret={isSecret} maxWidth="max-w-xl" onClose={onClose}>
      <div className={`px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0 ${p.border}`}>
        <div className="flex items-center gap-2.5">
          <Upload size={18} className={p.accentText} />
          <h3 className={`text-base font-semibold ${p.heading}`}>
            {isSecret ? 'Upload to Secret Vault' : 'Upload Encrypted Files'}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close upload dialog"
          className={`w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}
        >
          <X size={18} />
        </button>
      </div>

      <div className="p-5 overflow-y-auto space-y-4 flex-1">
        {alertText && (
          <div className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-start gap-2 ${p.warningBox}`}>
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{alertText}</span>
          </div>
        )}

        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) enqueueFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-2xl border-2 border-dashed p-7 text-center transition-colors cursor-pointer ${
            isDragging ? p.dropzoneActive : p.dropzoneIdle
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) enqueueFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <Upload size={24} className={`mx-auto mb-2.5 ${p.accentText}`} />
          <div className={`text-sm font-medium ${p.heading}`}>Drop files here or click to browse</div>
          <div className={`text-xs mt-1 ${p.muted}`}>
            AES-256-GCM encrypted before storage · Max {maxUploadMb} MB per file
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Destination Folder</label>
            <select
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              disabled={isRunning}
              className={`w-full h-10 rounded-xl border px-3 text-sm outline-none ${p.input}`}
            >
              {orderedFolders.map((f) => (
                <option key={f.id} value={f.name} className={p.selectOption}>
                  {'— '.repeat(f.depth)}{f.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>If Filename Exists</label>
            <select
              value={duplicateMode}
              onChange={(e) => setDuplicateMode(e.target.value as DuplicateMode)}
              disabled={isRunning}
              className={`w-full h-10 rounded-xl border px-3 text-sm outline-none ${p.input}`}
            >
              <option value="rename" className={p.selectOption}>Keep both (auto-rename)</option>
              <option value="replace" className={p.selectOption}>Replace existing file</option>
              <option value="skip" className={p.selectOption}>Skip duplicate</option>
            </select>
          </div>
        </div>

        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Description (optional)</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Applied to uploaded files"
            className={`w-full h-10 rounded-xl border px-3.5 text-sm outline-none ${p.input}`}
          />
        </div>

        {queue.length > 0 && (
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {queue.map((entry) => (
              <div key={entry.id} className={`p-3 rounded-xl border space-y-2 ${p.panelAlt}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className={`text-xs font-medium truncate ${p.heading}`}>{entry.file.name}</div>
                    <div className={`text-[11px] tabular-nums ${p.muted}`}>
                      {formatBytes(entry.file.size)}
                      {entry.message ? ` · ${entry.message}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {entry.status === 'done' && <Check size={15} className="text-emerald-500" />}
                    {entry.status === 'skipped' && <Ban size={14} className={p.muted} />}
                    {entry.status === 'uploading' && (
                      <button
                        type="button"
                        onClick={() => cancelItem(entry.id)}
                        className={`text-[11px] px-2 py-1 rounded-lg border cursor-pointer ${p.dangerTextBtn}`}
                      >
                        Cancel
                      </button>
                    )}
                    {(entry.status === 'error' || entry.status === 'cancelled') && !isRunning && (
                      <button
                        type="button"
                        onClick={() => void uploadSingle(entry)}
                        className={`text-[11px] px-2 py-1 rounded-lg cursor-pointer ${p.secondaryBtn}`}
                      >
                        Retry
                      </button>
                    )}
                    {entry.status !== 'uploading' && !isRunning && (
                      <button
                        type="button"
                        onClick={() => setQueue((prev) => prev.filter((q) => q.id !== entry.id))}
                        aria-label="Remove from queue"
                        className={`p-1 cursor-pointer ${p.muted} hover:text-rose-500`}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>
                {(entry.status === 'uploading' || entry.status === 'done') && (
                  <div className={`h-1.5 rounded-full overflow-hidden ${p.subtleSurface}`}>
                    <div
                      className={`h-full transition-all duration-200 ${entry.status === 'done' ? 'bg-emerald-500' : p.accentProgress}`}
                      style={{ width: `${entry.progress}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={`px-5 py-3.5 border-t flex items-center justify-between gap-2 shrink-0 ${p.modalFooterBg}`}>
        <span className={`text-xs tabular-nums ${p.muted}`}>
          {queue.length === 0 ? 'No files selected' : `${queue.length} file(s) in queue`}
        </span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onClose} className={`h-10 px-4 rounded-xl text-sm font-medium cursor-pointer ${p.secondaryBtn}`}>
            {queue.some((q) => q.status === 'done') && pendingCount === 0 ? 'Done' : 'Close'}
          </button>
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={() => void startUploads()}
              disabled={isRunning}
              className={`h-10 px-5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${p.primaryBtn}`}
            >
              {isRunning && <Loader2 size={15} className="animate-spin" />}
              <span>{isRunning ? 'Encrypting & Uploading...' : `Upload ${pendingCount} File${pendingCount > 1 ? 's' : ''}`}</span>
            </button>
          )}
        </div>
      </div>
    </ModalFrame>
  );
};

// ---------------------------------------------------------------------------
// 5. RENAME / MOVE ITEM MODAL
// ---------------------------------------------------------------------------

export interface RenameMoveModalProps {
  item: VaultItem;
  folders: VaultFolder[];
  isSecret?: boolean;
  currentTheme?: string;
  onSave: (payload: { id: string; name: string; folder: string; description: string }) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

export const RenameMoveModal: React.FC<RenameMoveModalProps> = ({
  item,
  folders,
  isSecret = false,
  currentTheme = 'normal',
  onSave,
  onClose
}) => {
  const p = getVaultPalette(currentTheme, isSecret);
  const orderedFolders = buildFolderTree(folders);
  const [name, setName] = useState(item.name);
  const [folder, setFolder] = useState(item.folder || orderedFolders[0]?.name || '');
  const [description, setDescription] = useState(item.description || '');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Item name is required.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const res = await onSave({ id: item.id, name: name.trim(), folder, description: description.trim() });
      if (!res.ok) setError(res.error || 'Could not update item.');
      else onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalFrame currentTheme={currentTheme} isSecret={isSecret} maxWidth="max-w-md" onClose={onClose}>
      <div className={`px-5 py-4 border-b flex items-center justify-between ${p.border}`}>
        <h3 className={`text-base font-semibold ${p.heading}`}>Rename or Move Item</h3>
        <button type="button" onClick={onClose} aria-label="Close" className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}>
          <X size={17} />
        </button>
      </div>
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {error && <div className={`px-3.5 py-2.5 rounded-xl border text-xs ${p.dangerBox}`}>{error}</div>}
        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Name</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} required className={`w-full h-11 rounded-xl border px-3.5 text-sm outline-none ${p.input}`} />
        </div>
        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Folder</label>
          <select value={folder} onChange={(e) => setFolder(e.target.value)} className={`w-full h-11 rounded-xl border px-3 text-sm outline-none ${p.input}`}>
            {orderedFolders.map((f) => (
              <option key={f.id} value={f.name} className={p.selectOption}>
                {'— '.repeat(f.depth)}{f.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Description</label>
          <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional summary" className={`w-full h-10 rounded-xl border px-3.5 text-sm outline-none ${p.input}`} />
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={`h-10 px-4 rounded-xl text-sm font-medium cursor-pointer ${p.secondaryBtn}`}>Cancel</button>
          <button type="submit" disabled={isSaving} className={`h-10 px-5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${p.primaryBtn}`}>
            {isSaving && <Loader2 size={15} className="animate-spin" />}
            <span>Save</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
};

// ---------------------------------------------------------------------------
// 6. FOLDER CREATE / EDIT MODAL
// ---------------------------------------------------------------------------

export interface FolderFormModalProps {
  initialFolder?: VaultFolder | null;
  defaultParentId?: string | null;
  folders: VaultFolder[];
  isSecret?: boolean;
  currentTheme?: string;
  onSave: (payload: { id?: string; name: string; parentId: string | null; color: string }) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

export const FolderFormModal: React.FC<FolderFormModalProps> = ({
  initialFolder,
  defaultParentId = null,
  folders,
  isSecret = false,
  currentTheme = 'normal',
  onSave,
  onClose
}) => {
  const p = getVaultPalette(currentTheme, isSecret);
  const [name, setName] = useState(initialFolder?.name || '');
  const [parentId, setParentId] = useState<string>(initialFolder?.parentId ?? defaultParentId ?? '');
  const [color, setColor] = useState(
    initialFolder?.color || (isSecret ? '#8B5CF6' : p.isLight ? '#E90005' : '#3B82F6')
  );
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const blockedIds = new Set<string>();
  if (initialFolder) {
    blockedIds.add(initialFolder.id);
    let added = true;
    while (added) {
      added = false;
      for (const f of folders) {
        if (f.parentId && blockedIds.has(f.parentId) && !blockedIds.has(f.id)) {
          blockedIds.add(f.id);
          added = true;
        }
      }
    }
  }
  const eligibleParents = buildFolderTree(folders).filter((f) => !blockedIds.has(f.id));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Folder name is required.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const res = await onSave({ id: initialFolder?.id, name: name.trim(), parentId: parentId || null, color });
      if (!res.ok) setError(res.error || 'Could not save folder.');
      else onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalFrame currentTheme={currentTheme} isSecret={isSecret} maxWidth="max-w-md" onClose={onClose}>
      <div className={`px-5 py-4 border-b flex items-center justify-between ${p.border}`}>
        <h3 className={`text-base font-semibold ${p.heading}`}>
          {initialFolder ? 'Edit Folder' : isSecret ? 'Create Secret Folder' : 'Create Folder'}
        </h3>
        <button type="button" onClick={onClose} aria-label="Close" className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}>
          <X size={17} />
        </button>
      </div>
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {error && <div className={`px-3.5 py-2.5 rounded-xl border text-xs ${p.dangerBox}`}>{error}</div>}
        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Folder Name</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Production Backups" required className={`w-full h-11 rounded-xl border px-3.5 text-sm outline-none ${p.input}`} />
        </div>
        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Parent Folder</label>
          <select value={parentId} onChange={(e) => setParentId(e.target.value)} className={`w-full h-11 rounded-xl border px-3 text-sm outline-none ${p.input}`}>
            <option value="" className={p.selectOption}>Top-level folder</option>
            {eligibleParents.map((f) => (
              <option key={f.id} value={f.id} className={p.selectOption}>
                {'— '.repeat(f.depth)}{f.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={`block text-xs font-medium mb-2 ${p.text}`}>Accent Color</label>
          <div className="flex items-center gap-2.5">
            {FOLDER_SWATCHES.map((swatch) => (
              <button
                key={swatch.value}
                type="button"
                aria-label={swatch.label}
                onClick={() => setColor(swatch.value)}
                className={`w-8 h-8 rounded-full transition-transform cursor-pointer ${
                  color === swatch.value ? `ring-2 ring-current ring-offset-2 ${p.ringOffset} ${p.heading} scale-110` : 'opacity-80 hover:opacity-100'
                }`}
                style={{ backgroundColor: swatch.value }}
              />
            ))}
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={`h-10 px-4 rounded-xl text-sm font-medium cursor-pointer ${p.secondaryBtn}`}>Cancel</button>
          <button type="submit" disabled={isSaving} className={`h-10 px-5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${p.primaryBtn}`}>
            {isSaving && <Loader2 size={15} className="animate-spin" />}
            <span>{initialFolder ? 'Save Folder' : 'Create Folder'}</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
};

// ---------------------------------------------------------------------------
// 7. PASSWORD CHANGE MODAL
// ---------------------------------------------------------------------------

export interface PasswordSettingsModalProps {
  mode: 'vault' | 'private';
  currentTheme?: string;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

export const PasswordSettingsModal: React.FC<PasswordSettingsModalProps> = ({
  mode,
  currentTheme = 'normal',
  onChangePassword,
  onClose
}) => {
  const isSecret = mode === 'private';
  const p = getVaultPalette(currentTheme, isSecret);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cur = sanitizePasswordInput(currentPassword);
    const next = sanitizePasswordInput(newPassword);
    const confirm = sanitizePasswordInput(confirmPassword);
    if (!cur) { setError('Enter your current password.'); return; }
    if (next.length < 8) { setError('New password must be at least 8 characters long.'); return; }
    if (next !== confirm) { setError('New passwords do not match.'); return; }
    setIsSaving(true);
    setError(null);
    try {
      const res = await onChangePassword(cur, next);
      if (!res.ok) setError(res.error || 'Could not update password.');
      else onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalFrame currentTheme={currentTheme} isSecret={isSecret} maxWidth="max-w-md" onClose={onClose}>
      <div className={`px-5 py-4 border-b flex items-center justify-between ${p.border}`}>
        <div className="flex items-center gap-2.5">
          <Lock size={17} className={p.accentText} />
          <h3 className={`text-base font-semibold ${p.heading}`}>
            {isSecret ? 'Change Secret Vault Password' : 'Change Main Vault Password'}
          </h3>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${p.muted} ${p.hoverBg}`}>
          <X size={17} />
        </button>
      </div>
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <p className={`text-xs leading-relaxed ${p.muted}`}>
          {isSecret
            ? 'Secret Vault credentials must stay different from your Main Vault password. Active Secret Vault sessions will lock after saving.'
            : 'All active Vault sessions will lock after updating your password so you can sign in with the new credential.'}
        </p>
        {error && <div className={`px-3.5 py-2.5 rounded-xl border text-xs ${p.dangerBox}`}>{error}</div>}
        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Current Password</label>
          <div className="relative">
            <input
              type={showPw ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
              className={`w-full h-11 rounded-xl border pl-3.5 pr-12 text-sm outline-none ${p.input}`}
            />
            <PasswordToggleButton
              visible={showPw}
              onToggle={() => setShowPw((v) => !v)}
              ariaLabel={showPw ? 'Hide passwords' : 'Show passwords'}
              accent={p.isMono ? 'mono' : isSecret ? 'secret' : p.isLight ? 'brand' : 'electric'}
              isLight={p.isLight}
            />
          </div>
        </div>
        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>New Password</label>
          <input
            type={showPw ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimum 8 characters"
            autoComplete="new-password"
            required
            className={`w-full h-11 rounded-xl border px-3.5 text-sm outline-none ${p.input}`}
          />
        </div>
        <div>
          <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Confirm New Password</label>
          <input
            type={showPw ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
            autoComplete="new-password"
            required
            className={`w-full h-11 rounded-xl border px-3.5 text-sm outline-none ${p.input}`}
          />
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={`h-10 px-4 rounded-xl text-sm font-medium cursor-pointer ${p.secondaryBtn}`}>Cancel</button>
          <button type="submit" disabled={isSaving} className={`h-10 px-5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${p.primaryBtn}`}>
            {isSaving && <Loader2 size={15} className="animate-spin" />}
            <span>Update Password</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
};
