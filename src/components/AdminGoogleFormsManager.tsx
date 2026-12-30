import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  FilePlus2,
  Inbox,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  FormsApiError,
  batchUpdateGoogleForm,
  createGoogleForm,
  extractAnswerText,
  getGoogleForm,
  listGoogleFormResponses,
  listGoogleForms,
  trashGoogleFormInDrive,
  type DriveFormSummary,
  type GoogleFormResource,
  type GoogleFormResponse,
} from '../lib/formsService';

interface AdminGoogleFormsManagerProps {
  currentTheme: 'normal' | 'mono' | 'light';
  driveUser: FirebaseUser | null;
  driveToken: string | null;
  isSigningIn: boolean;
  authError?: string;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  triggerToast: (message: string) => void;
}

type QuestionKind = 'SHORT' | 'PARAGRAPH' | 'RADIO' | 'CHECKBOX' | 'DROP_DOWN';

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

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

function escapeCsvCell(raw: string): string {
  const safe = raw.replace(/"/g, '""');
  return `"${safe}"`;
}

export const AdminGoogleFormsManager: React.FC<AdminGoogleFormsManagerProps> = ({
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

  const [formsList, setFormsList] = useState<DriveFormSummary[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedFormId, setSelectedFormId] = useState<string | null>(null);
  const [selectedForm, setSelectedForm] = useState<GoogleFormResource | null>(null);
  const [responses, setResponses] = useState<GoogleFormResponse[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [innerTab, setInnerTab] = useState<'questions' | 'responses'>('questions');

  // Create form modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newFormTitle, setNewFormTitle] = useState('');
  const [newFormDesc, setNewFormDesc] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit info state
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [savingInfo, setSavingInfo] = useState(false);

  // Add question state
  const [newQTitle, setNewQTitle] = useState('');
  const [newQKind, setNewQKind] = useState<QuestionKind>('SHORT');
  const [newQRequired, setNewQRequired] = useState(false);
  const [newQOptions, setNewQOptions] = useState('Option 1\nOption 2');
  const [addingQuestion, setAddingQuestion] = useState(false);

  // Explicit confirmation dialog for all destructive/mutating operations
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const handleApiError = useCallback((err: unknown, fallback: string, target: 'list' | 'detail') => {
    const status = err instanceof FormsApiError ? err.status : 0;
    const msg = err instanceof Error ? err.message : fallback;
    if (status === 401) {
      setNeedsReauth(true);
    }
    if (target === 'list') {
      setListError(status === 401 ? 'Your Google session expired. Sign in again to reconnect Google Forms.' : msg);
    } else {
      setDetailError(status === 401 ? 'Your Google session expired. Sign in again to continue.' : msg);
    }
  }, []);

  const loadForms = useCallback(async () => {
    if (!driveToken) return;
    setListLoading(true);
    setListError(null);
    setNeedsReauth(false);
    try {
      const files = await listGoogleForms(driveToken);
      setFormsList(files);
      setSelectedFormId((prev) => {
        if (prev && files.some((f) => f.id === prev)) return prev;
        return files[0]?.id ?? null;
      });
    } catch (err) {
      handleApiError(err, 'Failed to load Google Forms.', 'list');
    } finally {
      setListLoading(false);
    }
  }, [driveToken, handleApiError]);

  const loadFormDetail = useCallback(
    async (formId: string) => {
      if (!driveToken) return;
      setDetailLoading(true);
      setDetailError(null);
      try {
        const [form, resps] = await Promise.all([
          getGoogleForm(driveToken, formId),
          listGoogleFormResponses(driveToken, formId),
        ]);
        setSelectedForm(form);
        setEditTitle(form.info?.title || '');
        setEditDesc(form.info?.description || '');
        setResponses(resps);
      } catch (err) {
        setSelectedForm(null);
        setResponses([]);
        handleApiError(err, 'Failed to load form details.', 'detail');
      } finally {
        setDetailLoading(false);
      }
    },
    [driveToken, handleApiError]
  );

  useEffect(() => {
    if (driveToken && driveUser) {
      void loadForms();
    } else {
      setFormsList([]);
      setSelectedFormId(null);
      setSelectedForm(null);
      setResponses([]);
      setListError(null);
      setDetailError(null);
    }
  }, [driveToken, driveUser, loadForms]);

  useEffect(() => {
    if (driveToken && selectedFormId) {
      void loadFormDetail(selectedFormId);
    } else {
      setSelectedForm(null);
      setResponses([]);
    }
  }, [driveToken, selectedFormId, loadFormDetail]);

  const filteredForms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return formsList;
    return formsList.filter((f) => f.name.toLowerCase().includes(q));
  }, [formsList, searchQuery]);

  const questionColumns = useMemo(() => {
    const items = selectedForm?.items || [];
    return items
      .filter((it) => it.questionItem?.question?.questionId)
      .map((it) => ({
        questionId: it.questionItem!.question.questionId!,
        title: it.title || 'Untitled question',
      }));
  }, [selectedForm]);

  const handleCreateForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveToken || !newFormTitle.trim()) return;
    setCreating(true);
    try {
      const created = await createGoogleForm(driveToken, newFormTitle.trim(), newFormTitle.trim());
      let finalForm = created;
      if (newFormDesc.trim()) {
        finalForm = await batchUpdateGoogleForm(driveToken, created.formId, [
          {
            updateFormInfo: {
              info: { description: newFormDesc.trim() },
              updateMask: 'description',
            },
          },
        ]);
      }
      setCreateOpen(false);
      setNewFormTitle('');
      setNewFormDesc('');
      triggerToast('Google Form created.');
      await loadForms();
      setSelectedFormId(finalForm.formId);
      setSelectedForm(finalForm);
      setEditTitle(finalForm.info?.title || '');
      setEditDesc(finalForm.info?.description || '');
      setResponses([]);
    } catch (err) {
      handleApiError(err, 'Could not create Google Form.', 'detail');
    } finally {
      setCreating(false);
    }
  };

  const requestSaveFormInfo = () => {
    if (!driveToken || !selectedForm || !editTitle.trim()) return;
    setConfirmState({
      title: 'Update Form Title & Description?',
      description: `This will update "${selectedForm.info?.title || 'Untitled Form'}" in your Google Forms account.`,
      confirmLabel: 'Update Form',
      onConfirm: async () => {
        setSavingInfo(true);
        try {
          const updated = await batchUpdateGoogleForm(driveToken, selectedForm.formId, [
            {
              updateFormInfo: {
                info: {
                  title: editTitle.trim(),
                  description: editDesc.trim(),
                },
                updateMask: 'title,description',
              },
            },
          ]);
          setSelectedForm(updated);
          triggerToast('Form details updated.');
          await loadForms();
        } catch (err) {
          handleApiError(err, 'Failed to update form details.', 'detail');
        } finally {
          setSavingInfo(false);
        }
      },
    });
  };

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveToken || !selectedForm || !newQTitle.trim()) return;
    setAddingQuestion(true);
    try {
      const insertIndex = Array.isArray(selectedForm.items) ? selectedForm.items.length : 0;
      const questionPayload: Record<string, unknown> = {
        required: newQRequired,
      };
      if (newQKind === 'SHORT') {
        questionPayload.textQuestion = { paragraph: false };
      } else if (newQKind === 'PARAGRAPH') {
        questionPayload.textQuestion = { paragraph: true };
      } else {
        const parsedOptions = newQOptions
          .split('\n')
          .map((o) => o.trim())
          .filter(Boolean)
          .map((value) => ({ value }));
        if (parsedOptions.length === 0) {
          triggerToast('Add at least one option for choice questions.');
          setAddingQuestion(false);
          return;
        }
        questionPayload.choiceQuestion = {
          type: newQKind,
          options: parsedOptions,
        };
      }
      const updated = await batchUpdateGoogleForm(driveToken, selectedForm.formId, [
        {
          createItem: {
            item: {
              title: newQTitle.trim(),
              questionItem: { question: questionPayload },
            },
            location: { index: insertIndex },
          },
        },
      ]);
      setSelectedForm(updated);
      setNewQTitle('');
      setNewQRequired(false);
      triggerToast('Question added to Google Form.');
    } catch (err) {
      handleApiError(err, 'Could not add question.', 'detail');
    } finally {
      setAddingQuestion(false);
    }
  };

  const requestDeleteQuestion = (index: number, title: string) => {
    if (!driveToken || !selectedForm) return;
    setConfirmState({
      title: 'Delete Question from Form?',
      description: `Remove "${title || 'Untitled question'}" from "${selectedForm.info?.title || 'this form'}"?`,
      confirmLabel: 'Delete Question',
      onConfirm: async () => {
        try {
          const updated = await batchUpdateGoogleForm(driveToken, selectedForm.formId, [
            { deleteItem: { location: { index } } },
          ]);
          setSelectedForm(updated);
          triggerToast('Question removed.');
        } catch (err) {
          handleApiError(err, 'Could not delete question.', 'detail');
        }
      },
    });
  };

  const requestTrashForm = () => {
    if (!driveToken || !selectedForm) return;
    const formToTrash = selectedForm;
    setConfirmState({
      title: 'Move Google Form to Trash?',
      description: `Move "${formToTrash.info?.title || 'Untitled Form'}" to your Google Drive Trash? You can restore it later from Drive.`,
      confirmLabel: 'Move to Trash',
      onConfirm: async () => {
        try {
          await trashGoogleFormInDrive(driveToken, formToTrash.formId);
          triggerToast('Form moved to Google Drive Trash.');
          setSelectedForm(null);
          setSelectedFormId(null);
          await loadForms();
        } catch (err) {
          handleApiError(err, 'Could not move form to Trash.', 'detail');
        }
      },
    });
  };

  const handleExportResponsesCsv = () => {
    if (!selectedForm || responses.length === 0) return;
    const headers = ['Response ID', 'Submitted At', ...questionColumns.map((q) => q.title)];
    const rows = responses.map((r) => [
      r.responseId,
      r.lastSubmittedTime || r.createTime || '',
      ...questionColumns.map((q) => extractAnswerText(r, q.questionId)),
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((cell) => escapeCsvCell(String(cell ?? ''))).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(selectedForm.info?.title || 'google-form').replace(/[^a-z0-9-_]+/gi, '_')}_responses.csv`;
    a.click();
    URL.revokeObjectURL(url);
    triggerToast('Responses CSV exported.');
  };

  // Signed-out connect screen (no mock/seed forms ever rendered!)
  if (!driveUser || !driveToken) {
    return (
      <div className={`rounded-3xl border p-8 md:p-12 text-center max-w-2xl mx-auto space-y-5 ${cardCls}`}>
        <div className="w-14 h-14 mx-auto rounded-2xl bg-brand/15 text-brand flex items-center justify-center">
          <ClipboardList size={28} />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl md:text-2xl font-black tracking-tight">Connect Google Forms</h2>
          <p className={`text-sm leading-relaxed max-w-lg mx-auto ${mutedCls}`}>
            Sign in with your Google account to browse existing forms in Drive, create new forms, add or remove questions, and review or export live responses right from this panel.
          </p>
        </div>

        {(authError || listError) && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 px-4 py-3 text-xs flex items-center justify-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{authError || listError}</span>
          </div>
        )}

        <div className="pt-2 flex justify-center">
          <button
            type="button"
            disabled={isSigningIn}
            onClick={() => void onSignIn()}
            className="h-11 px-5 rounded-full bg-white text-[#1f1f1f] border border-[#dadce0] hover:bg-[#f8f9fa] shadow-xs font-medium text-sm inline-flex items-center gap-3 cursor-pointer transition-colors disabled:opacity-60"
          >
            {isSigningIn ? <Loader2 size={18} className="animate-spin text-brand" /> : <GoogleSignInIcon />}
            <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-left">
      {/* Header Bar */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardCls}`}>
        <div className="flex items-center gap-3 min-w-0">
          {driveUser.photoURL ? (
            <img
              src={driveUser.photoURL}
              alt={driveUser.displayName || 'Google Account'}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full border border-emerald-500/30 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-emerald-500/15 text-emerald-500 font-black flex items-center justify-center shrink-0">
              {(driveUser.email?.[0] || 'G').toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-black truncate">{driveUser.displayName || 'Google Forms Workspace'}</span>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-500">
                <CheckCircle2 size={12} /> Connected
              </span>
            </div>
            <p className={`text-xs truncate ${mutedCls}`}>{driveUser.email}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-9 px-3.5 rounded-xl bg-brand hover:bg-brand/90 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FilePlus2 size={14} />
            <span>New Form</span>
          </button>
          <button
            type="button"
            disabled={listLoading}
            onClick={() => void loadForms()}
            className={`h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${subCardCls}`}
          >
            <RefreshCw size={13} className={listLoading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className={`h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${subCardCls}`}
          >
            <LogOut size={13} />
            <span>Disconnect</span>
          </button>
        </div>
      </div>

      {needsReauth && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-amber-200">
            Your Google authorization expired. Reconnect to keep managing Forms.
          </p>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="h-8 px-3 rounded-lg bg-white text-[#1f1f1f] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <GoogleSignInIcon />
            <span>Sign in again</span>
          </button>
        </div>
      )}

      {/* Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sidebar: Forms List */}
        <div className={`lg:col-span-4 rounded-2xl border p-4 space-y-3 ${cardCls}`}>
          <div className="relative">
            <Search size={14} className={`absolute left-3 top-1/2 -translate-y-1/2 ${mutedCls}`} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Google Forms..."
              className={`w-full h-9 pl-9 pr-3 rounded-xl border text-xs outline-none ${inputCls}`}
            />
          </div>

          {listLoading ? (
            <div className="space-y-2 py-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className={`h-14 rounded-xl border animate-pulse ${subCardCls}`} />
              ))}
            </div>
          ) : listError ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300 space-y-2">
              <p>{listError}</p>
              <button
                type="button"
                onClick={() => void loadForms()}
                className="text-xs font-bold underline cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : filteredForms.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Inbox size={26} className={`mx-auto ${mutedCls}`} />
              <p className={`text-xs font-semibold ${mutedCls}`}>
                {formsList.length === 0
                  ? 'No Google Forms found in your Drive yet.'
                  : 'No forms match your search.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {filteredForms.map((item) => {
                const active = item.id === selectedFormId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedFormId(item.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'bg-brand/15 border-brand text-brand'
                        : `${subCardCls} hover:border-brand/40`
                    }`}
                  >
                    <div className="text-xs font-bold truncate">{item.name}</div>
                    {item.modifiedTime && (
                      <div className={`text-[10px] mt-1 ${active ? 'opacity-80' : mutedCls}`}>
                        Updated {new Date(item.modifiedTime).toLocaleDateString()}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Workspace: Selected Form */}
        <div className={`lg:col-span-8 rounded-2xl border p-5 space-y-5 min-h-[420px] ${cardCls}`}>
          {!selectedFormId ? (
            <div className="py-20 text-center space-y-2">
              <ClipboardList size={32} className={`mx-auto ${mutedCls}`} />
              <p className={`text-sm font-semibold ${mutedCls}`}>
                Select a Google Form on the left or create a new one.
              </p>
            </div>
          ) : detailLoading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3">
              <Loader2 size={24} className="animate-spin text-brand" />
              <span className={`text-xs ${mutedCls}`}>Loading form structure & responses...</span>
            </div>
          ) : detailError ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300 space-y-2">
              <p>{detailError}</p>
              <button
                type="button"
                onClick={() => selectedFormId && void loadFormDetail(selectedFormId)}
                className="font-bold underline cursor-pointer"
              >
                Retry loading form
              </button>
            </div>
          ) : selectedForm ? (
            <>
              {/* Form Header & Actions */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-current/10 pb-4">
                <div className="space-y-1 min-w-0">
                  <h3 className="text-lg font-black truncate">{selectedForm.info?.title || 'Untitled Form'}</h3>
                  <p className={`text-xs ${mutedCls}`}>
                    {selectedForm.items?.length || 0} item(s) · {responses.length} response(s)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedForm.responderUri && (
                    <a
                      href={selectedForm.responderUri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`h-8 px-3 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 ${subCardCls}`}
                    >
                      <ExternalLink size={12} />
                      <span>Open Form</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={requestTrashForm}
                    className="h-8 px-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 size={12} />
                    <span>Move to Trash</span>
                  </button>
                </div>
              </div>

              {/* Inner Sub-Tabs */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setInnerTab('questions')}
                  className={`h-9 px-4 rounded-xl text-xs font-bold cursor-pointer ${
                    innerTab === 'questions' ? 'bg-brand text-white' : `${subCardCls} border`
                  }`}
                >
                  Questions ({selectedForm.items?.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setInnerTab('responses')}
                  className={`h-9 px-4 rounded-xl text-xs font-bold cursor-pointer ${
                    innerTab === 'responses' ? 'bg-brand text-white' : `${subCardCls} border`
                  }`}
                >
                  Responses ({responses.length})
                </button>
              </div>

              {innerTab === 'questions' ? (
                <div className="space-y-5">
                  {/* Edit Title & Description */}
                  <div className={`rounded-xl border p-4 space-y-3 ${subCardCls}`}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className={`text-[11px] font-bold ${mutedCls}`}>Form Title</label>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className={`w-full h-9 px-3 rounded-lg border text-xs outline-none ${inputCls}`}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className={`text-[11px] font-bold ${mutedCls}`}>Description</label>
                        <input
                          type="text"
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          placeholder="Optional form description"
                          className={`w-full h-9 px-3 rounded-lg border text-xs outline-none ${inputCls}`}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={savingInfo || !editTitle.trim()}
                      onClick={requestSaveFormInfo}
                      className="h-8 px-3.5 rounded-lg bg-brand text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {savingInfo ? 'Saving...' : 'Save Title & Description'}
                    </button>
                  </div>

                  {/* Existing Questions */}
                  <div className="space-y-2.5">
                    {(selectedForm.items || []).length === 0 ? (
                      <div className={`rounded-xl border border-dashed p-6 text-center text-xs ${mutedCls}`}>
                        This form has no questions yet. Add your first question below.
                      </div>
                    ) : (
                      (selectedForm.items || []).map((item, idx) => (
                        <div
                          key={item.itemId || idx}
                          className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 ${subCardCls}`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="text-xs font-bold">
                              {idx + 1}. {item.title || 'Untitled item'}
                              {item.questionItem?.question?.required && (
                                <span className="text-rose-500 ml-1">*</span>
                              )}
                            </div>
                            <div className={`text-[11px] ${mutedCls}`}>
                              {item.questionItem?.question?.choiceQuestion
                                ? `${item.questionItem.question.choiceQuestion.type} · ${item.questionItem.question.choiceQuestion.options.map((o) => o.value).join(', ')}`
                                : item.questionItem?.question?.textQuestion?.paragraph
                                  ? 'Paragraph text'
                                  : item.questionItem
                                    ? 'Short answer'
                                    : 'Layout item'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => requestDeleteQuestion(idx, item.title || 'Untitled item')}
                            className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer shrink-0"
                            aria-label="Delete question"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Add Question Form */}
                  <form onSubmit={handleAddQuestion} className={`rounded-xl border p-4 space-y-3 ${subCardCls}`}>
                    <h4 className="text-xs font-black flex items-center gap-1.5">
                      <Plus size={14} className="text-brand" />
                      <span>Add Question</span>
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <input
                        type="text"
                        required
                        value={newQTitle}
                        onChange={(e) => setNewQTitle(e.target.value)}
                        placeholder="Question prompt"
                        className={`md:col-span-2 h-9 px-3 rounded-lg border text-xs outline-none ${inputCls}`}
                      />
                      <select
                        value={newQKind}
                        onChange={(e) => setNewQKind(e.target.value as QuestionKind)}
                        className={`h-9 px-3 rounded-lg border text-xs outline-none ${inputCls}`}
                      >
                        <option value="SHORT">Short Answer</option>
                        <option value="PARAGRAPH">Paragraph</option>
                        <option value="RADIO">Multiple Choice</option>
                        <option value="CHECKBOX">Checkboxes</option>
                        <option value="DROP_DOWN">Dropdown</option>
                      </select>
                    </div>

                    {(newQKind === 'RADIO' || newQKind === 'CHECKBOX' || newQKind === 'DROP_DOWN') && (
                      <div className="space-y-1">
                        <label className={`text-[11px] font-bold ${mutedCls}`}>Choices (one per line)</label>
                        <textarea
                          rows={3}
                          value={newQOptions}
                          onChange={(e) => setNewQOptions(e.target.value)}
                          className={`w-full p-2.5 rounded-lg border text-xs outline-none ${inputCls}`}
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newQRequired}
                          onChange={(e) => setNewQRequired(e.target.checked)}
                        />
                        <span>Required</span>
                      </label>
                      <button
                        type="submit"
                        disabled={addingQuestion || !newQTitle.trim()}
                        className="h-9 px-4 rounded-xl bg-brand text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {addingQuestion ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                        <span>{addingQuestion ? 'Adding...' : 'Add to Form'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                /* Responses Tab */
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-semibold ${mutedCls}`}>
                      {responses.length} submission{responses.length === 1 ? '' : 's'}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => selectedFormId && void loadFormDetail(selectedFormId)}
                        className={`h-8 px-3 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${subCardCls}`}
                      >
                        <RefreshCw size={12} />
                        <span>Refresh</span>
                      </button>
                      <button
                        type="button"
                        disabled={responses.length === 0}
                        onClick={handleExportResponsesCsv}
                        className="h-8 px-3 rounded-lg bg-brand text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <Download size={12} />
                        <span>Export CSV</span>
                      </button>
                    </div>
                  </div>

                  {responses.length === 0 ? (
                    <div className={`rounded-xl border border-dashed p-10 text-center text-xs ${mutedCls}`}>
                      No responses submitted yet.
                    </div>
                  ) : (
                    <div className={`rounded-xl border overflow-x-auto ${subCardCls}`}>
                      <table className="w-full text-left text-xs min-w-[520px]">
                        <thead className="border-b border-current/10">
                          <tr>
                            <th className="p-3 font-black whitespace-nowrap">Submitted</th>
                            {questionColumns.map((q) => (
                              <th key={q.questionId} className="p-3 font-black max-w-[200px] truncate">
                                {q.title}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {responses.map((r) => (
                            <tr key={r.responseId} className="border-b border-current/5 last:border-b-0">
                              <td className="p-3 whitespace-nowrap opacity-80">
                                {r.lastSubmittedTime || r.createTime
                                  ? new Date(r.lastSubmittedTime || r.createTime!).toLocaleString()
                                  : '—'}
                              </td>
                              {questionColumns.map((q) => (
                                <td key={q.questionId} className="p-3 max-w-[240px] truncate">
                                  {extractAnswerText(r, q.questionId) || '—'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>

      {/* Create Form Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleCreateForm} className={`w-full max-w-md rounded-2xl border p-5 space-y-4 ${cardCls}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black">Create Google Form</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-1">
              <label className={`text-[11px] font-bold ${mutedCls}`}>Form Title</label>
              <input
                type="text"
                required
                value={newFormTitle}
                onChange={(e) => setNewFormTitle(e.target.value)}
                placeholder="e.g., TechVanta Service Feedback"
                className={`w-full h-10 px-3 rounded-xl border text-xs outline-none ${inputCls}`}
              />
            </div>
            <div className="space-y-1">
              <label className={`text-[11px] font-bold ${mutedCls}`}>Description (Optional)</label>
              <textarea
                rows={3}
                value={newFormDesc}
                onChange={(e) => setNewFormDesc(e.target.value)}
                placeholder="Shown under the form title"
                className={`w-full p-3 rounded-xl border text-xs outline-none ${inputCls}`}
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className={`h-9 px-4 rounded-xl border text-xs font-bold cursor-pointer ${subCardCls}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || !newFormTitle.trim()}
                className="h-9 px-4 rounded-xl bg-brand text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {creating ? <Loader2 size={13} className="animate-spin" /> : <FilePlus2 size={13} />}
                <span>{creating ? 'Creating...' : 'Create Form'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Explicit Confirmation Modal for Mutations / Deletions */}
      {confirmState && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-5 space-y-4 ${cardCls}`}>
            <h3 className="text-base font-black">{confirmState.title}</h3>
            <p className={`text-xs leading-relaxed ${mutedCls}`}>{confirmState.description}</p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmState(null)}
                className={`h-9 px-4 rounded-xl border text-xs font-bold cursor-pointer disabled:opacity-50 ${subCardCls}`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmState.onConfirm();
                  } finally {
                    setConfirmBusy(false);
                    setConfirmState(null);
                  }
                }}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {confirmBusy && <Loader2 size={13} className="animate-spin" />}
                <span>{confirmState.confirmLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
