import React, { useCallback, useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Inbox,
  Loader2,
  LogOut,
  Mail,
  MailOpen,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  RotateCcw,
  Search,
  Send,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  GmailApiError,
  createGmailDraft,
  getGmailMessage,
  listGmailMessages,
  modifyGmailMessageLabels,
  sendGmailMessage,
  trashGmailMessage,
  untrashGmailMessage,
  type GmailMessageDetail,
  type GmailMessageSummary,
} from '../lib/gmailService';

interface AdminGmailManagerProps {
  currentTheme: 'normal' | 'mono' | 'light';
  driveUser: FirebaseUser | null;
  driveToken: string | null;
  isSigningIn: boolean;
  authError?: string;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  triggerToast: (message: string) => void;
}

type MailboxView = 'INBOX' | 'SENT' | 'DRAFT' | 'STARRED' | 'TRASH' | 'ALL';

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

const MAILBOX_VIEWS: Array<{ id: MailboxView; label: string }> = [
  { id: 'INBOX', label: 'Inbox' },
  { id: 'STARRED', label: 'Starred' },
  { id: 'SENT', label: 'Sent' },
  { id: 'DRAFT', label: 'Drafts' },
  { id: 'TRASH', label: 'Trash' },
  { id: 'ALL', label: 'All Mail' },
];

const GoogleSignInIcon: React.FC = () => (
  <svg
    version="1.1"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 48 48"
    className="w-5 h-5 shrink-0 block"
    aria-hidden="true"
  >
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

function formatEmailDate(dateStr?: string, internalDate?: string): string {
  const parsed = dateStr ? new Date(dateStr) : internalDate ? new Date(Number(internalDate)) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return '';
  const now = new Date();
  const sameDay =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate();
  if (sameDay) {
    return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return parsed.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatSenderName(from: string): string {
  if (!from) return 'Unknown sender';
  const match = from.match(/^"?([^"<]+)"?\s*</);
  if (match?.[1]?.trim()) return match[1].trim();
  return from.replace(/[<>]/g, '').trim();
}

function extractEmailAddress(from: string): string {
  if (!from) return '';
  const match = from.match(/<([^>]+)>/);
  return (match?.[1] || from).trim();
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const AdminGmailManager: React.FC<AdminGmailManagerProps> = ({
  currentTheme,
  driveUser,
  driveToken,
  isSigningIn,
  authError,
  onSignIn,
  onSignOut,
  triggerToast,
}) => {
  const isLight = currentTheme === 'light';
  const cardCls = isLight
    ? 'bg-white border-slate-200/90 text-slate-900 shadow-xs'
    : currentTheme === 'mono'
      ? 'bg-zinc-950/90 border-white/20 text-zinc-100'
      : 'bg-zinc-900/80 border-white/10 text-zinc-100';
  const subCardCls = isLight
    ? 'bg-slate-50 border-slate-200 text-slate-800'
    : 'bg-black/30 border-white/10 text-zinc-200';
  const inputCls = isLight
    ? 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-brand'
    : 'bg-zinc-950 border-white/15 text-zinc-100 placeholder:text-zinc-500 focus:border-brand';
  const mutedCls = isLight ? 'text-slate-600' : 'text-zinc-400';

  const [mailboxView, setMailboxView] = useState<MailboxView>('INBOX');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');

  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>(undefined);
  const [listLoading, setListLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<GmailMessageDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Compose / Reply modal
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeCc, setComposeCc] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [replyContext, setReplyContext] = useState<{
    threadId?: string;
    inReplyTo?: string;
    references?: string;
  } | null>(null);
  const [composeError, setComposeError] = useState<string | null>(null);

  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const handleApiError = useCallback((err: unknown, fallback: string): string => {
    if (err instanceof GmailApiError) {
      if (err.status === 401) {
        setNeedsReauth(true);
        return 'Your Google session expired. Please sign in again to continue.';
      }
      if (err.status === 403) {
        return `Permission denied by Gmail API: ${err.message}. Sign out and sign in again to grant Gmail permissions.`;
      }
      return err.message;
    }
    return err instanceof Error ? err.message : fallback;
  }, []);

  const loadMessages = useCallback(
    async (opts?: { pageToken?: string; append?: boolean }) => {
      if (!driveToken) return;
      if (opts?.append) {
        setLoadingMore(true);
      } else {
        setListLoading(true);
        setListError(null);
      }
      setNeedsReauth(false);
      try {
        const res = await listGmailMessages(driveToken, {
          labelIds: mailboxView === 'ALL' ? undefined : [mailboxView],
          q: activeQuery || undefined,
          maxResults: 20,
          pageToken: opts?.pageToken,
        });
        setMessages((prev) => (opts?.append ? [...prev, ...res.messages] : res.messages));
        setNextPageToken(res.nextPageToken);
      } catch (err) {
        setListError(handleApiError(err, 'Failed to load Gmail messages.'));
      } finally {
        setListLoading(false);
        setLoadingMore(false);
      }
    },
    [driveToken, mailboxView, activeQuery, handleApiError]
  );

  useEffect(() => {
    if (!driveToken) {
      setMessages([]);
      setSelectedId(null);
      setSelectedMessage(null);
      setNextPageToken(undefined);
      setListError(null);
      return;
    }
    loadMessages();
  }, [driveToken, mailboxView, activeQuery, loadMessages]);

  const openMessage = useCallback(
    async (msg: GmailMessageSummary) => {
      if (!driveToken) return;
      setSelectedId(msg.id);
      setDetailLoading(true);
      setDetailError(null);
      try {
        const detail = await getGmailMessage(driveToken, msg.id);
        setSelectedMessage(detail);
      } catch (err) {
        setDetailError(handleApiError(err, 'Failed to load message details.'));
      } finally {
        setDetailLoading(false);
      }
    },
    [driveToken, handleApiError]
  );

  const openComposeNew = () => {
    setReplyContext(null);
    setComposeTo('');
    setComposeCc('');
    setComposeSubject('');
    setComposeBody('');
    setComposeError(null);
    setComposeOpen(true);
  };

  const openReply = (msg: GmailMessageDetail) => {
    const replyTo = extractEmailAddress(msg.from);
    const subject = msg.subject.toLowerCase().startsWith('re:') ? msg.subject : `Re: ${msg.subject}`;
    setReplyContext({
      threadId: msg.threadId || undefined,
      inReplyTo: msg.messageIdHeader || undefined,
      references: [msg.referencesHeader, msg.messageIdHeader].filter(Boolean).join(' ') || undefined,
    });
    setComposeTo(replyTo);
    setComposeCc('');
    setComposeSubject(subject);
    setComposeBody('');
    setComposeError(null);
    setComposeOpen(true);
  };

  const executeConfirmedAction = async () => {
    if (!confirmDialog) return;
    setConfirmBusy(true);
    try {
      await confirmDialog.onConfirm();
      setConfirmDialog(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const requestSendEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveToken) return;
    if (!composeTo.trim() || !composeTo.includes('@')) {
      setComposeError('Please enter a valid recipient email address.');
      return;
    }
    setComposeError(null);
    setConfirmDialog({
      title: replyContext ? 'Send Reply?' : 'Send Email?',
      description: `Send "${composeSubject.trim() || '(No subject)'}" to ${composeTo.trim()} from ${driveUser?.email || 'your Gmail account'}?`,
      confirmLabel: 'Send Email',
      onConfirm: async () => {
        setActionBusy(true);
        try {
          await sendGmailMessage(driveToken, {
            to: composeTo.trim(),
            cc: composeCc.trim() || undefined,
            subject: composeSubject.trim() || '(No subject)',
            body: composeBody,
            threadId: replyContext?.threadId,
            inReplyTo: replyContext?.inReplyTo,
            references: replyContext?.references,
          });
          setComposeOpen(false);
          setReplyContext(null);
          triggerToast('Email sent via Gmail.');
          loadMessages();
        } catch (err) {
          setComposeError(handleApiError(err, 'Failed to send email.'));
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  const requestSaveDraft = () => {
    if (!driveToken) return;
    if (!composeTo.trim() && !composeSubject.trim() && !composeBody.trim()) {
      setComposeError('Add a recipient, subject, or message before saving a draft.');
      return;
    }
    setComposeError(null);
    setConfirmDialog({
      title: 'Save Gmail Draft?',
      description: 'Save this message to your Gmail Drafts folder?',
      confirmLabel: 'Save Draft',
      onConfirm: async () => {
        setActionBusy(true);
        try {
          await createGmailDraft(driveToken, {
            to: composeTo.trim(),
            cc: composeCc.trim() || undefined,
            subject: composeSubject.trim() || '(No subject)',
            body: composeBody,
            threadId: replyContext?.threadId,
            inReplyTo: replyContext?.inReplyTo,
            references: replyContext?.references,
          });
          setComposeOpen(false);
          setReplyContext(null);
          triggerToast('Draft saved to Gmail.');
          if (mailboxView === 'DRAFT') loadMessages();
        } catch (err) {
          setComposeError(handleApiError(err, 'Failed to save draft.'));
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  const toggleUnread = async (msg: GmailMessageDetail) => {
    if (!driveToken) return;
    setActionBusy(true);
    try {
      const nextUnread = !msg.isUnread;
      await modifyGmailMessageLabels(driveToken, msg.id, {
        addLabelIds: nextUnread ? ['UNREAD'] : [],
        removeLabelIds: nextUnread ? [] : ['UNREAD'],
      });
      setSelectedMessage((prev) =>
        prev && prev.id === msg.id ? { ...prev, isUnread: nextUnread } : prev
      );
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, isUnread: nextUnread } : m))
      );
      triggerToast(nextUnread ? 'Marked as unread.' : 'Marked as read.');
    } catch (err) {
      setDetailError(handleApiError(err, 'Failed to update read status.'));
    } finally {
      setActionBusy(false);
    }
  };

  const toggleStar = async (msg: GmailMessageDetail) => {
    if (!driveToken) return;
    setActionBusy(true);
    try {
      const nextStarred = !msg.isStarred;
      await modifyGmailMessageLabels(driveToken, msg.id, {
        addLabelIds: nextStarred ? ['STARRED'] : [],
        removeLabelIds: nextStarred ? [] : ['STARRED'],
      });
      setSelectedMessage((prev) =>
        prev && prev.id === msg.id ? { ...prev, isStarred: nextStarred } : prev
      );
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, isStarred: nextStarred } : m))
      );
      triggerToast(nextStarred ? 'Message starred.' : 'Star removed.');
    } catch (err) {
      setDetailError(handleApiError(err, 'Failed to update star status.'));
    } finally {
      setActionBusy(false);
    }
  };

  const requestArchive = (msg: GmailMessageDetail) => {
    if (!driveToken) return;
    setConfirmDialog({
      title: 'Archive Message?',
      description: `Remove "${msg.subject}" from your Inbox? It will remain in All Mail.`,
      confirmLabel: 'Archive',
      onConfirm: async () => {
        setActionBusy(true);
        try {
          await modifyGmailMessageLabels(driveToken, msg.id, {
            removeLabelIds: ['INBOX'],
          });
          setMessages((prev) => prev.filter((m) => m.id !== msg.id));
          setSelectedId(null);
          setSelectedMessage(null);
          triggerToast('Message archived.');
        } catch (err) {
          setDetailError(handleApiError(err, 'Failed to archive message.'));
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  const requestTrash = (msg: GmailMessageDetail) => {
    if (!driveToken) return;
    setConfirmDialog({
      title: 'Move to Trash?',
      description: `Move "${msg.subject}" to your Gmail Trash folder?`,
      confirmLabel: 'Move to Trash',
      destructive: true,
      onConfirm: async () => {
        setActionBusy(true);
        try {
          await trashGmailMessage(driveToken, msg.id);
          setMessages((prev) => prev.filter((m) => m.id !== msg.id));
          setSelectedId(null);
          setSelectedMessage(null);
          triggerToast('Moved to Gmail Trash.');
        } catch (err) {
          setDetailError(handleApiError(err, 'Failed to move message to Trash.'));
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  const requestRestore = (msg: GmailMessageDetail) => {
    if (!driveToken) return;
    setConfirmDialog({
      title: 'Restore from Trash?',
      description: `Restore "${msg.subject}" from Gmail Trash?`,
      confirmLabel: 'Restore',
      onConfirm: async () => {
        setActionBusy(true);
        try {
          await untrashGmailMessage(driveToken, msg.id);
          setMessages((prev) => prev.filter((m) => m.id !== msg.id));
          setSelectedId(null);
          setSelectedMessage(null);
          triggerToast('Message restored.');
        } catch (err) {
          setDetailError(handleApiError(err, 'Failed to restore message.'));
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveQuery(searchInput.trim());
  };

  // Signed-out view
  if (!driveUser || !driveToken) {
    return (
      <div className={`rounded-3xl border p-8 md:p-12 text-center space-y-6 ${cardCls}`}>
        <div className="mx-auto w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-500">
          <Mail size={28} />
        </div>
        <div className="space-y-2 max-w-md mx-auto">
          <h2 className="text-xl font-black tracking-tight">Gmail Workspace</h2>
          <p className={`text-sm ${mutedCls}`}>
            Sign in with your Google account to read, search, compose, reply to, draft, archive, and organize live Gmail messages directly inside the Admin Panel.
          </p>
        </div>

        {authError && (
          <div className="max-w-md mx-auto rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-400 flex items-start gap-2 text-left">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{authError}</span>
          </div>
        )}

        <button
          type="button"
          onClick={onSignIn}
          disabled={isSigningIn}
          className="mx-auto inline-flex items-center justify-center gap-3 px-6 py-3 rounded-full bg-white text-[#1f1f1f] border border-[#747775] font-medium text-sm shadow-xs hover:bg-slate-50 active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer"
        >
          {isSigningIn ? <Loader2 size={18} className="animate-spin text-slate-600" /> : <GoogleSignInIcon />}
          <span>{isSigningIn ? 'Connecting to Google...' : 'Sign in with Google'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-left">
      {/* Header bar */}
      <div className={`rounded-3xl border p-4 md:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${cardCls}`}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-red-500/15 text-red-500 flex items-center justify-center shrink-0">
            <Mail size={20} />
          </div>
          <div>
            <h2 className="text-base md:text-lg font-black tracking-tight">Gmail Workspace</h2>
            <p className={`text-xs ${mutedCls}`}>
              Connected as <span className="font-semibold">{driveUser.email || 'Google Account'}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openComposeNew}
            className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
          >
            <PenSquare size={14} />
            <span>Compose</span>
          </button>
          <button
            type="button"
            onClick={() => loadMessages()}
            disabled={listLoading}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${subCardCls}`}
          >
            <RefreshCw size={14} className={listLoading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${subCardCls}`}
          >
            <LogOut size={14} />
            <span>Sign out</span>
          </button>
        </div>
      </div>

      {/* Inline re-auth or list error */}
      {(needsReauth || listError) && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2 text-amber-400">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{listError || 'Session expired. Please sign in again.'}</span>
          </div>
          {needsReauth && (
            <button
              type="button"
              onClick={onSignIn}
              className="px-3 py-1.5 rounded-lg bg-amber-500 text-black font-bold text-xs shrink-0 cursor-pointer"
            >
              Reconnect Google
            </button>
          )}
        </div>
      )}

      {/* Label tabs & search */}
      <div className={`rounded-3xl border p-3 md:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3 ${cardCls}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          {MAILBOX_VIEWS.map((view) => (
            <button
              key={view.id}
              type="button"
              onClick={() => {
                setMailboxView(view.id);
                setSelectedId(null);
                setSelectedMessage(null);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                mailboxView === view.id
                  ? 'bg-red-600 text-white'
                  : isLight
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    : 'bg-white/5 hover:bg-white/10 text-zinc-300'
              }`}
            >
              {view.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 w-full xl:w-auto">
          <div className="relative flex-1 xl:w-72">
            <Search size={14} className={`absolute left-3 top-1/2 -translate-y-1/2 ${mutedCls}`} />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search Gmail (e.g. from:client)"
              className={`w-full pl-9 pr-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
            />
          </div>
          <button
            type="submit"
            className="px-3 py-2 rounded-xl bg-brand text-white text-xs font-bold cursor-pointer shrink-0"
          >
            Search
          </button>
          {activeQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setActiveQuery('');
              }}
              className={`px-2.5 py-2 rounded-xl border text-xs font-bold cursor-pointer shrink-0 ${subCardCls}`}
              title="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </form>
      </div>

      {/* Main split inbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Message list */}
        <div className={`lg:col-span-5 rounded-3xl border overflow-hidden flex flex-col ${cardCls}`}>
          <div className={`px-4 py-3 border-b text-xs font-bold flex items-center justify-between ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
            <span>{MAILBOX_VIEWS.find((v) => v.id === mailboxView)?.label}</span>
            <span className={mutedCls}>{messages.length} loaded</span>
          </div>

          <div className="divide-y divide-white/5 max-h-[600px] overflow-y-auto">
            {listLoading ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div key={n} className="animate-pulse space-y-2 p-3 rounded-2xl bg-white/5">
                    <div className="h-3 w-1/3 rounded bg-white/10" />
                    <div className="h-3 w-3/4 rounded bg-white/10" />
                    <div className="h-2.5 w-1/2 rounded bg-white/10" />
                  </div>
                ))}
              </div>
            ) : messages.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Inbox size={28} className={`mx-auto ${mutedCls}`} />
                <p className="text-sm font-bold">No messages found</p>
                <p className={`text-xs ${mutedCls}`}>
                  {activeQuery ? 'Try a different search query.' : 'This mailbox view is currently empty.'}
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isSelected = selectedId === msg.id;
                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => openMessage(msg)}
                    className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer block border-b ${
                      isLight ? 'border-slate-100' : 'border-white/5'
                    } ${
                      isSelected
                        ? isLight
                          ? 'bg-red-50/90'
                          : 'bg-red-500/15'
                        : isLight
                          ? 'hover:bg-slate-50'
                          : 'hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-2 min-w-0">
                        {msg.isUnread && (
                          <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" aria-label="Unread" />
                        )}
                        <span className={`text-xs truncate ${msg.isUnread ? 'font-black' : 'font-semibold'}`}>
                          {mailboxView === 'SENT' ? `To: ${formatSenderName(msg.to)}` : formatSenderName(msg.from)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {msg.isStarred && <Star size={12} className="text-amber-400 fill-amber-400" />}
                        <span className={`text-[11px] ${mutedCls}`}>
                          {formatEmailDate(msg.date, msg.internalDate)}
                        </span>
                      </div>
                    </div>
                    <p className={`text-xs truncate mb-0.5 ${msg.isUnread ? 'font-bold' : 'font-medium'}`}>
                      {msg.subject}
                    </p>
                    <p className={`text-[11px] line-clamp-2 ${mutedCls}`}>{msg.snippet || '(No preview)'}</p>
                  </button>
                );
              })
            )}
          </div>

          {nextPageToken && !listLoading && (
            <div className={`p-3 border-t ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
              <button
                type="button"
                onClick={() => loadMessages({ pageToken: nextPageToken, append: true })}
                disabled={loadingMore}
                className={`w-full py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer ${subCardCls}`}
              >
                {loadingMore && <Loader2 size={14} className="animate-spin" />}
                <span>{loadingMore ? 'Loading more...' : 'Load older messages'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Message detail viewer */}
        <div className={`lg:col-span-7 rounded-3xl border overflow-hidden flex flex-col ${cardCls}`}>
          {detailLoading ? (
            <div className="p-10 flex flex-col items-center justify-center gap-3 flex-1 min-h-[320px]">
              <Loader2 size={24} className="animate-spin text-red-500" />
              <p className={`text-xs ${mutedCls}`}>Loading message...</p>
            </div>
          ) : detailError ? (
            <div className="p-8 text-center space-y-3 flex-1 flex flex-col items-center justify-center min-h-[320px]">
              <AlertCircle size={26} className="text-red-500" />
              <p className="text-xs text-red-400 max-w-md">{detailError}</p>
            </div>
          ) : !selectedMessage ? (
            <div className="p-10 text-center space-y-2 flex-1 flex flex-col items-center justify-center min-h-[320px]">
              <MailOpen size={30} className={mutedCls} />
              <p className="text-sm font-bold">Select a message</p>
              <p className={`text-xs ${mutedCls}`}>Choose an email from the list to read its full contents or reply.</p>
            </div>
          ) : (
            <div className="flex flex-col h-full">
              {/* Action toolbar */}
              <div className={`px-4 py-3 border-b flex flex-wrap items-center gap-2 ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
                <button
                  type="button"
                  onClick={() => openReply(selectedMessage)}
                  disabled={actionBusy}
                  className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Reply size={13} />
                  <span>Reply</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleUnread(selectedMessage)}
                  disabled={actionBusy}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subCardCls}`}
                >
                  <MailOpen size={13} />
                  <span>{selectedMessage.isUnread ? 'Mark Read' : 'Mark Unread'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleStar(selectedMessage)}
                  disabled={actionBusy}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subCardCls}`}
                >
                  <Star
                    size={13}
                    className={selectedMessage.isStarred ? 'text-amber-400 fill-amber-400' : ''}
                  />
                  <span>{selectedMessage.isStarred ? 'Unstar' : 'Star'}</span>
                </button>
                {selectedMessage.labelIds.includes('INBOX') && (
                  <button
                    type="button"
                    onClick={() => requestArchive(selectedMessage)}
                    disabled={actionBusy}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subCardCls}`}
                  >
                    <Archive size={13} />
                    <span>Archive</span>
                  </button>
                )}
                {mailboxView === 'TRASH' || selectedMessage.labelIds.includes('TRASH') ? (
                  <button
                    type="button"
                    onClick={() => requestRestore(selectedMessage)}
                    disabled={actionBusy}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subCardCls}`}
                  >
                    <RotateCcw size={13} />
                    <span>Restore</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => requestTrash(selectedMessage)}
                    disabled={actionBusy}
                    className="px-3 py-1.5 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 size={13} />
                    <span>Trash</span>
                  </button>
                )}
              </div>

              {/* Headers */}
              <div className={`p-5 border-b space-y-2 ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
                <h3 className="text-base md:text-lg font-black leading-snug">{selectedMessage.subject}</h3>
                <div className={`text-xs space-y-1 ${mutedCls}`}>
                  <div>
                    <span className="font-bold">From:</span> {selectedMessage.from || '—'}
                  </div>
                  <div>
                    <span className="font-bold">To:</span> {selectedMessage.to || '—'}
                  </div>
                  {selectedMessage.cc && (
                    <div>
                      <span className="font-bold">Cc:</span> {selectedMessage.cc}
                    </div>
                  )}
                  <div>
                    <span className="font-bold">Date:</span> {selectedMessage.date || '—'}
                  </div>
                </div>
              </div>

              {/* Attachments */}
              {selectedMessage.attachments.length > 0 && (
                <div className={`px-5 py-3 border-b flex flex-wrap gap-2 ${isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-black/20'}`}>
                  {selectedMessage.attachments.map((att, idx) => (
                    <div
                      key={`${att.filename}-${idx}`}
                      className={`px-3 py-1.5 rounded-xl border text-xs flex items-center gap-2 ${subCardCls}`}
                    >
                      <Paperclip size={12} />
                      <span className="font-semibold truncate max-w-[180px]">{att.filename}</span>
                      <span className={mutedCls}>{formatBytes(att.size)}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Plain-text safe message body */}
              <div className="p-5 flex-1 overflow-y-auto max-h-[440px]">
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed break-words">
                  {selectedMessage.bodyText || '(Empty message body)'}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Compose / Reply Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-xl rounded-3xl border shadow-2xl overflow-hidden ${cardCls}`}>
            <div className={`px-5 py-4 border-b flex items-center justify-between ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
              <h3 className="text-sm font-black flex items-center gap-2">
                {replyContext ? <Reply size={16} /> : <PenSquare size={16} />}
                <span>{replyContext ? 'Reply via Gmail' : 'New Gmail Message'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                aria-label="Close composer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={requestSendEmail} className="p-5 space-y-3">
              {composeError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400 flex items-center gap-2">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{composeError}</span>
                </div>
              )}

              <div className="space-y-1">
                <label className={`text-[11px] font-bold uppercase ${mutedCls}`}>To</label>
                <input
                  type="email"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  placeholder="recipient@example.com"
                  required
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                />
              </div>

              <div className="space-y-1">
                <label className={`text-[11px] font-bold uppercase ${mutedCls}`}>Cc (optional)</label>
                <input
                  type="text"
                  value={composeCc}
                  onChange={(e) => setComposeCc(e.target.value)}
                  placeholder="cc@example.com"
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                />
              </div>

              <div className="space-y-1">
                <label className={`text-[11px] font-bold uppercase ${mutedCls}`}>Subject</label>
                <input
                  type="text"
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Subject"
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                />
              </div>

              <div className="space-y-1">
                <label className={`text-[11px] font-bold uppercase ${mutedCls}`}>Message</label>
                <textarea
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  rows={7}
                  placeholder="Write your message..."
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none resize-y ${inputCls}`}
                />
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={requestSaveDraft}
                  disabled={actionBusy}
                  className={`px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer ${subCardCls}`}
                >
                  Save Draft
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setComposeOpen(false)}
                    className={`px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer ${subCardCls}`}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
                  >
                    <Send size={13} />
                    <span>Send</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Explicit confirmation dialog for all mutations */}
      {confirmDialog && (
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-3xl border p-6 space-y-4 shadow-2xl ${cardCls}`}>
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                  confirmDialog.destructive ? 'bg-red-500/15 text-red-500' : 'bg-brand/15 text-brand'
                }`}
              >
                {confirmDialog.destructive ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-black">{confirmDialog.title}</h4>
                <p className={`text-xs leading-relaxed ${mutedCls}`}>{confirmDialog.description}</p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                className={`px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer ${subCardCls}`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={executeConfirmedAction}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-2 cursor-pointer ${
                  confirmDialog.destructive ? 'bg-red-600 hover:bg-red-700' : 'bg-brand hover:opacity-90'
                }`}
              >
                {confirmBusy && <Loader2 size={13} className="animate-spin" />}
                <span>{confirmDialog.confirmLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
