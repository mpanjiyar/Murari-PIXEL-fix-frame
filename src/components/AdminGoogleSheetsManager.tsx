import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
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
  SheetsApiError,
  appendSheetRow,
  columnIndexToLetter,
  createGoogleSpreadsheet,
  getSheetValues,
  getSpreadsheetMetadata,
  listGoogleSpreadsheets,
  trashGoogleSpreadsheetInDrive,
  updateSheetCell,
  type DriveSpreadsheetSummary,
  type SpreadsheetMetadata,
} from '../lib/sheetsService';

interface AdminGoogleSheetsManagerProps {
  currentTheme: 'normal' | 'mono' | 'light';
  driveUser: FirebaseUser | null;
  driveToken: string | null;
  isSigningIn: boolean;
  authError?: string;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  triggerToast: (message: string) => void;
}

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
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
  return `"${raw.replace(/"/g, '""')}"`;
}

export const AdminGoogleSheetsManager: React.FC<AdminGoogleSheetsManagerProps> = ({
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

  const [spreadsheets, setSpreadsheets] = useState<DriveSpreadsheetSummary[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<SpreadsheetMetadata | null>(null);
  const [activeSheetTitle, setActiveSheetTitle] = useState<string | null>(null);
  const [values, setValues] = useState<string[][]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newTabTitle, setNewTabTitle] = useState('Data');
  const [creating, setCreating] = useState(false);

  // Add row state
  const [newRowText, setNewRowText] = useState('');

  // Edit cell modal
  const [editingCell, setEditingCell] = useState<{
    rowIndex: number;
    colIndex: number;
    originalValue: string;
    draftValue: string;
  } | null>(null);

  // Explicit confirmation dialog for all mutations/deletions
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const handleApiError = useCallback((err: unknown, fallback: string, target: 'list' | 'detail') => {
    const status = err instanceof SheetsApiError ? err.status : 0;
    const msg = err instanceof Error ? err.message : fallback;
    if (status === 401) {
      setNeedsReauth(true);
    }
    const friendly = status === 401 ? 'Your Google session expired. Sign in again to reconnect Google Sheets.' : msg;
    if (target === 'list') setListError(friendly);
    else setDetailError(friendly);
  }, []);

  const loadList = useCallback(async () => {
    if (!driveToken) return;
    setListLoading(true);
    setListError(null);
    setNeedsReauth(false);
    try {
      const files = await listGoogleSpreadsheets(driveToken);
      setSpreadsheets(files);
      setSelectedId((prev) => {
        if (prev && files.some((f) => f.id === prev)) return prev;
        return files[0]?.id ?? null;
      });
    } catch (err) {
      handleApiError(err, 'Could not load Google Sheets.', 'list');
    } finally {
      setListLoading(false);
    }
  }, [driveToken, handleApiError]);

  const loadSheetData = useCallback(
    async (spreadsheetId: string, preferredTab?: string) => {
      if (!driveToken) return;
      setDetailLoading(true);
      setDetailError(null);
      try {
        const meta = await getSpreadsheetMetadata(driveToken, spreadsheetId);
        setMetadata(meta);
        const tabToRead =
          preferredTab && meta.sheets.some((s) => s.title === preferredTab)
            ? preferredTab
            : meta.sheets[0]?.title || null;
        setActiveSheetTitle(tabToRead);
        if (tabToRead) {
          const rows = await getSheetValues(driveToken, spreadsheetId, tabToRead);
          setValues(rows);
        } else {
          setValues([]);
        }
      } catch (err) {
        setMetadata(null);
        setActiveSheetTitle(null);
        setValues([]);
        handleApiError(err, 'Could not load spreadsheet data.', 'detail');
      } finally {
        setDetailLoading(false);
      }
    },
    [driveToken, handleApiError]
  );

  const switchTab = async (tabTitle: string) => {
    if (!driveToken || !selectedId) return;
    setActiveSheetTitle(tabTitle);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const rows = await getSheetValues(driveToken, selectedId, tabTitle);
      setValues(rows);
    } catch (err) {
      handleApiError(err, `Could not read tab "${tabTitle}".`, 'detail');
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    if (driveToken && driveUser) {
      void loadList();
    } else {
      setSpreadsheets([]);
      setSelectedId(null);
      setMetadata(null);
      setActiveSheetTitle(null);
      setValues([]);
      setListError(null);
      setDetailError(null);
    }
  }, [driveToken, driveUser, loadList]);

  useEffect(() => {
    if (driveToken && selectedId) {
      void loadSheetData(selectedId);
    } else {
      setMetadata(null);
      setActiveSheetTitle(null);
      setValues([]);
    }
  }, [driveToken, selectedId, loadSheetData]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return spreadsheets;
    return spreadsheets.filter((s) => s.name.toLowerCase().includes(q));
  }, [spreadsheets, searchQuery]);

  const maxColumns = useMemo(() => {
    let m = 0;
    for (const r of values) {
      if (r.length > m) m = r.length;
    }
    return Math.min(26, Math.max(m, 0));
  }, [values]);

  const handleCreateSpreadsheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveToken || !newTitle.trim()) return;
    setCreating(true);
    try {
      const created = await createGoogleSpreadsheet(driveToken, newTitle.trim(), newTabTitle.trim() || undefined);
      setCreateOpen(false);
      setNewTitle('');
      triggerToast('Google Spreadsheet created.');
      await loadList();
      setSelectedId(created.spreadsheetId);
      setMetadata(created);
      setActiveSheetTitle(created.sheets[0]?.title || null);
      setValues([]);
    } catch (err) {
      handleApiError(err, 'Could not create spreadsheet.', 'detail');
    } finally {
      setCreating(false);
    }
  };

  const requestAppendRow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveToken || !metadata || !activeSheetTitle || !newRowText.trim()) return;
    const cells = newRowText.split(',').map((c) => c.trim());
    setConfirmState({
      title: 'Append Row to Google Sheet?',
      description: `Add a new row (${cells.length} column${cells.length === 1 ? '' : 's'}) to tab "${activeSheetTitle}" in "${metadata.title}"?`,
      confirmLabel: 'Append Row',
      onConfirm: async () => {
        try {
          await appendSheetRow(driveToken, metadata.spreadsheetId, activeSheetTitle, cells);
          setNewRowText('');
          triggerToast('Row added to Google Sheet.');
          const rows = await getSheetValues(driveToken, metadata.spreadsheetId, activeSheetTitle);
          setValues(rows);
        } catch (err) {
          handleApiError(err, 'Could not append row.', 'detail');
        }
      },
    });
  };

  const requestSaveCellEdit = () => {
    if (!driveToken || !metadata || !activeSheetTitle || !editingCell) return;
    const { rowIndex, colIndex, draftValue, originalValue } = editingCell;
    const cellRef = `${columnIndexToLetter(colIndex)}${rowIndex + 1}`;
    setEditingCell(null);
    if (draftValue === originalValue) return;
    setConfirmState({
      title: `Update Cell ${cellRef}?`,
      description: `Replace cell ${cellRef} in tab "${activeSheetTitle}" ("${originalValue || 'empty'}" → "${draftValue || 'empty'}")?`,
      confirmLabel: 'Update Cell',
      onConfirm: async () => {
        try {
          await updateSheetCell(driveToken, metadata.spreadsheetId, activeSheetTitle, rowIndex, colIndex, draftValue);
          triggerToast(`Updated ${cellRef}.`);
          const rows = await getSheetValues(driveToken, metadata.spreadsheetId, activeSheetTitle);
          setValues(rows);
        } catch (err) {
          handleApiError(err, `Failed to update ${cellRef}.`, 'detail');
        }
      },
    });
  };

  const requestTrashSpreadsheet = () => {
    if (!driveToken || !metadata) return;
    const target = metadata;
    setConfirmState({
      title: 'Move Spreadsheet to Trash?',
      description: `Move "${target.title}" to your Google Drive Trash? You can restore it later from Drive.`,
      confirmLabel: 'Move to Trash',
      destructive: true,
      onConfirm: async () => {
        try {
          await trashGoogleSpreadsheetInDrive(driveToken, target.spreadsheetId);
          triggerToast('Spreadsheet moved to Google Drive Trash.');
          setMetadata(null);
          setSelectedId(null);
          setValues([]);
          await loadList();
        } catch (err) {
          handleApiError(err, 'Could not move spreadsheet to Trash.', 'detail');
        }
      },
    });
  };

  const handleExportCsv = () => {
    if (!metadata || values.length === 0) return;
    const csv = values
      .map((row) => row.map((cell) => escapeCsvCell(String(cell ?? ''))).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${metadata.title.replace(/[^a-z0-9-_]+/gi, '_')}_${(activeSheetTitle || 'sheet').replace(/[^a-z0-9-_]+/gi, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    triggerToast('Sheet CSV exported.');
  };

  // Signed-out connect screen (zero mock spreadsheets!)
  if (!driveUser || !driveToken) {
    return (
      <div className={`rounded-3xl border p-8 md:p-12 text-center max-w-2xl mx-auto space-y-5 ${cardCls}`}>
        <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
          <FileSpreadsheet size={28} />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl md:text-2xl font-black tracking-tight">Connect Google Sheets</h2>
          <p className={`text-sm leading-relaxed max-w-lg mx-auto ${mutedCls}`}>
            Sign in with your Google account to browse spreadsheets in Drive, inspect tabs and rows live, update cells, append new entries, create new sheets, and export CSV files.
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
            {isSigningIn ? <Loader2 size={18} className="animate-spin text-emerald-600" /> : <GoogleSignInIcon />}
            <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-left">
      {/* Connected Header */}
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
              <span className="text-sm font-black truncate">{driveUser.displayName || 'Google Sheets Workspace'}</span>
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
            className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={14} />
            <span>New Spreadsheet</span>
          </button>
          <button
            type="button"
            disabled={listLoading}
            onClick={() => void loadList()}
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
            Your Google authorization expired. Reconnect to continue managing Sheets.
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className={`lg:col-span-4 rounded-2xl border p-4 space-y-3 ${cardCls}`}>
          <div className="relative">
            <Search size={14} className={`absolute left-3 top-1/2 -translate-y-1/2 ${mutedCls}`} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Google Sheets..."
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
                onClick={() => void loadList()}
                className="font-bold underline cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : filteredList.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Inbox size={26} className={`mx-auto ${mutedCls}`} />
              <p className={`text-xs font-semibold ${mutedCls}`}>
                {spreadsheets.length === 0
                  ? 'No Google Sheets found in your Drive yet.'
                  : 'No spreadsheets match your search.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {filteredList.map((s) => {
                const active = s.id === selectedId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-500 text-emerald-500'
                        : `${subCardCls} hover:border-emerald-500/40`
                    }`}
                  >
                    <div className="text-xs font-bold truncate">{s.name}</div>
                    {s.modifiedTime && (
                      <div className={`text-[10px] mt-1 ${active ? 'opacity-80' : mutedCls}`}>
                        Updated {new Date(s.modifiedTime).toLocaleDateString()}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Workspace */}
        <div className={`lg:col-span-8 rounded-2xl border p-5 space-y-4 min-h-[420px] ${cardCls}`}>
          {!selectedId ? (
            <div className="py-20 text-center space-y-2">
              <FileSpreadsheet size={32} className={`mx-auto ${mutedCls}`} />
              <p className={`text-sm font-semibold ${mutedCls}`}>
                Select a spreadsheet on the left or create a new one.
              </p>
            </div>
          ) : detailLoading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3">
              <Loader2 size={24} className="animate-spin text-emerald-500" />
              <span className={`text-xs ${mutedCls}`}>Loading sheet tabs & cell values...</span>
            </div>
          ) : detailError ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300 space-y-2">
              <p>{detailError}</p>
              <button
                type="button"
                onClick={() => selectedId && void loadSheetData(selectedId, activeSheetTitle || undefined)}
                className="font-bold underline cursor-pointer"
              >
                Retry loading spreadsheet
              </button>
            </div>
          ) : metadata ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-current/10 pb-4">
                <div className="space-y-1 min-w-0">
                  <h3 className="text-lg font-black truncate">{metadata.title}</h3>
                  <p className={`text-xs ${mutedCls}`}>
                    {metadata.sheets.length} tab{metadata.sheets.length === 1 ? '' : 's'} · {values.length} loaded row{values.length === 1 ? '' : 's'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={values.length === 0}
                    onClick={handleExportCsv}
                    className={`h-8 px-3 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${subCardCls}`}
                  >
                    <Download size={12} />
                    <span>CSV</span>
                  </button>
                  {metadata.spreadsheetUrl && (
                    <a
                      href={metadata.spreadsheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`h-8 px-3 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 ${subCardCls}`}
                    >
                      <ExternalLink size={12} />
                      <span>Open</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={requestTrashSpreadsheet}
                    className="h-8 px-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 size={12} />
                    <span>Trash</span>
                  </button>
                </div>
              </div>

              {/* Real Dynamic Sheet Tabs */}
              {metadata.sheets.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {metadata.sheets.map((tab) => (
                    <button
                      key={tab.sheetId}
                      type="button"
                      onClick={() => void switchTab(tab.title)}
                      className={`h-8 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                        activeSheetTitle === tab.title
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : subCardCls
                      }`}
                    >
                      {tab.title}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => activeSheetTitle && void switchTab(activeSheetTitle)}
                    className={`h-8 px-2.5 rounded-lg border text-xs cursor-pointer ${subCardCls}`}
                    title="Refresh current tab"
                  >
                    <RefreshCw size={12} />
                  </button>
                </div>
              )}

              {/* Data Grid */}
              {values.length === 0 ? (
                <div className={`rounded-xl border border-dashed p-10 text-center text-xs ${mutedCls}`}>
                  This sheet tab is currently empty. Add your first row below.
                </div>
              ) : (
                <div className={`rounded-xl border overflow-auto max-h-[420px] ${subCardCls}`}>
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 bg-zinc-900/95 text-zinc-200 z-10">
                      <tr>
                        <th className="p-2 border-b border-r border-white/10 text-[10px] w-10 text-center">#</th>
                        {Array.from({ length: maxColumns }).map((_, colIdx) => (
                          <th key={colIdx} className="p-2 border-b border-r border-white/10 text-[10px] font-bold whitespace-nowrap">
                            {columnIndexToLetter(colIdx)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {values.map((row, rowIdx) => (
                        <tr key={rowIdx} className={rowIdx === 0 ? 'font-bold bg-emerald-500/5' : ''}>
                          <td className="p-2 border-b border-r border-current/10 text-[10px] text-center opacity-60">
                            {rowIdx + 1}
                          </td>
                          {Array.from({ length: maxColumns }).map((_, colIdx) => {
                            const cellVal = row[colIdx] ?? '';
                            return (
                              <td
                                key={colIdx}
                                onClick={() =>
                                  setEditingCell({
                                    rowIndex: rowIdx,
                                    colIndex: colIdx,
                                    originalValue: cellVal,
                                    draftValue: cellVal,
                                  })
                                }
                                title="Click to edit cell"
                                className="p-2 border-b border-r border-current/10 max-w-[200px] truncate cursor-pointer hover:bg-emerald-500/10"
                              >
                                {cellVal || <span className="opacity-25">—</span>}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Append Row Form */}
              <form onSubmit={requestAppendRow} className={`rounded-xl border p-3.5 space-y-2 ${subCardCls}`}>
                <label className={`text-[11px] font-bold ${mutedCls}`}>
                  Append Row to "{activeSheetTitle || 'tab'}" (comma-separated values)
                </label>
                <div className="flex flex-wrap sm:flex-nowrap gap-2">
                  <input
                    type="text"
                    value={newRowText}
                    onChange={(e) => setNewRowText(e.target.value)}
                    placeholder="e.g., Murari, PC Repair, 1500, Paid"
                    className={`flex-1 min-w-[200px] h-9 px-3 rounded-lg border text-xs outline-none ${inputCls}`}
                  />
                  <button
                    type="submit"
                    disabled={!newRowText.trim() || !activeSheetTitle}
                    className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <Plus size={13} />
                    <span>Add Row</span>
                  </button>
                </div>
              </form>
            </>
          ) : null}
        </div>
      </div>

      {/* Create Spreadsheet Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleCreateSpreadsheet} className={`w-full max-w-md rounded-2xl border p-5 space-y-4 ${cardCls}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black">Create Google Spreadsheet</h3>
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
              <label className={`text-[11px] font-bold ${mutedCls}`}>Spreadsheet Title</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., TechVanta Repair Ledger"
                className={`w-full h-10 px-3 rounded-xl border text-xs outline-none ${inputCls}`}
              />
            </div>
            <div className="space-y-1">
              <label className={`text-[11px] font-bold ${mutedCls}`}>First Tab Name</label>
              <input
                type="text"
                value={newTabTitle}
                onChange={(e) => setNewTabTitle(e.target.value)}
                placeholder="e.g., Entries"
                className={`w-full h-10 px-3 rounded-xl border text-xs outline-none ${inputCls}`}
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
                disabled={creating || !newTitle.trim()}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {creating ? <Loader2 size={13} className="animate-spin" /> : <FileSpreadsheet size={13} />}
                <span>{creating ? 'Creating...' : 'Create'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cell Edit Modal */}
      {editingCell && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-5 space-y-4 ${cardCls}`}>
            <h3 className="text-base font-black">
              Edit Cell {columnIndexToLetter(editingCell.colIndex)}
              {editingCell.rowIndex + 1}
            </h3>
            <input
              type="text"
              autoFocus
              value={editingCell.draftValue}
              onChange={(e) => setEditingCell({ ...editingCell, draftValue: e.target.value })}
              className={`w-full h-10 px-3 rounded-xl border text-xs outline-none ${inputCls}`}
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className={`h-9 px-4 rounded-xl border text-xs font-bold cursor-pointer ${subCardCls}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={requestSaveCellEdit}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal */}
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
                className={`h-9 px-4 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                  confirmState.destructive ? 'bg-rose-600 hover:bg-rose-500' : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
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
