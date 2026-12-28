import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Calculator,
  ArrowLeft,
  ArrowLeftRight,
  ReceiptIndianRupee,
  Landmark,
  Coins,
  Ruler,
  History,
  Copy,
  Check,
  Download,
  Share2,
  Trash2,
  RefreshCw,
  Delete,
  WifiOff,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import {
  GstMode,
  GstTaxType,
  UnitCategory,
  UNIT_DEFS,
  evaluateMathExpression,
  formatCalcNumber,
  numberToIndianWords,
  calculateGst,
  calculateEmi,
  calculateDateDiff,
  convertUnit,
  round2
} from './mathEngine';
import {
  MAJOR_CURRENCIES,
  CachedRates,
  getExchangeRates,
  convertCurrencyAmount
} from './currencyService';

export interface SmartCalculatorProps {
  currentTheme?: 'normal' | 'mono' | 'light' | string;
  initialTab?: CalcTab;
  onBack?: () => void;
}

export type CalcTab = 'standard' | 'gst' | 'emi' | 'currency' | 'extras' | 'history';

interface CalcHistoryItem {
  id: string;
  timestamp: string;
  tool: string;
  expression: string;
  result: string;
}

const HISTORY_KEY = 'tv_smart_calc_history_v1';
const GST_PRESETS = [0, 3, 5, 12, 18, 28];

function loadHistory(): CalcHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 100) : [];
  } catch {
    return [];
  }
}

function saveHistory(items: CalcHistoryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 100)));
  } catch { /* ignore */ }
}

function downloadText(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export const SmartCalculator: React.FC<SmartCalculatorProps> = ({
  currentTheme = 'light',
  initialTab = 'standard',
  onBack
}) => {
  const isLight = currentTheme === 'light';
  const isMono = currentTheme === 'mono';

  const t = useMemo(() => ({
    shell: isLight
      ? 'bg-slate-50 border-slate-200/90 text-slate-900'
      : isMono
        ? 'bg-zinc-950 border-zinc-800 text-zinc-100'
        : 'bg-[#070B14] border-slate-800/80 text-slate-100',
    card: isLight
      ? 'bg-white border-slate-200/90 shadow-xs'
      : isMono
        ? 'bg-zinc-900/90 border-zinc-800'
        : 'bg-[#0D1424]/95 border-slate-800/90',
    subCard: isLight
      ? 'bg-slate-50 border-slate-200/80'
      : isMono
        ? 'bg-zinc-950 border-zinc-800'
        : 'bg-[#090F1D] border-slate-800/80',
    heading: isLight ? 'text-slate-900' : 'text-white',
    muted: isLight ? 'text-slate-600' : isMono ? 'text-zinc-400' : 'text-slate-400',
    subtle: isLight ? 'text-slate-500' : isMono ? 'text-zinc-500' : 'text-slate-500',
    border: isLight ? 'border-slate-200' : isMono ? 'border-zinc-800' : 'border-slate-800',
    accentText: isMono ? 'text-white' : isLight ? 'text-brand' : 'text-sky-400',
    primaryBtn: isMono
      ? 'bg-white text-black hover:bg-zinc-200'
      : isLight
        ? 'bg-brand text-white hover:bg-brand-hover shadow-sm'
        : 'bg-blue-600 text-white hover:bg-blue-500 shadow-sm',
    secondaryBtn: isLight
      ? 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 hover:text-slate-900'
      : isMono
        ? 'bg-zinc-900 border border-zinc-700 text-zinc-200 hover:bg-zinc-800 hover:text-white'
        : 'bg-slate-900/90 border border-slate-700/80 text-slate-200 hover:bg-slate-800 hover:text-white',
    keyNum: isLight
      ? 'bg-white border border-slate-200 text-slate-900 hover:bg-slate-100 active:scale-95'
      : isMono
        ? 'bg-zinc-900 border border-zinc-800 text-white hover:bg-zinc-800 active:scale-95'
        : 'bg-[#10192D] border border-slate-800 text-white hover:bg-[#172440] active:scale-95',
    keyOp: isLight
      ? 'bg-slate-100 border border-slate-200 text-brand hover:bg-slate-200 active:scale-95'
      : isMono
        ? 'bg-zinc-800 border border-zinc-700 text-white hover:bg-zinc-700 active:scale-95'
        : 'bg-blue-500/15 border border-blue-500/30 text-sky-300 hover:bg-blue-500/25 active:scale-95',
    chipIdle: isLight
      ? 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
      : isMono
        ? 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
        : 'bg-slate-900 text-slate-300 hover:bg-slate-800',
    chipActive: isMono
      ? 'bg-white text-black'
      : isLight
        ? 'bg-brand text-white shadow-xs'
        : 'bg-blue-600 text-white shadow-xs',
    input: isLight
      ? 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-brand'
      : isMono
        ? 'bg-zinc-950 border-zinc-700 text-white placeholder:text-zinc-500 focus:border-white'
        : 'bg-[#090F1D] border-slate-700 text-white placeholder:text-slate-500 focus:border-sky-400',
    selectOpt: isLight ? 'bg-white text-slate-900' : 'bg-zinc-900 text-white'
  }), [isLight, isMono]);

  const [tab, setTab] = useState<CalcTab>(initialTab);
  const [history, setHistory] = useState<CalcHistoryItem[]>(() => loadHistory());
  const [historyQuery, setHistoryQuery] = useState('');
  const [clearHistConfirm, setClearHistConfirm] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((c) => (c === msg ? null : c)), 2500);
  }, []);

  const pushHistory = useCallback((tool: string, expression: string, result: string) => {
    setHistory((prev) => {
      const next: CalcHistoryItem[] = [
        {
          id: `ch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          tool,
          expression,
          result
        },
        ...prev
      ].slice(0, 100);
      saveHistory(next);
      return next;
    });
  }, []);

  const handleCopy = useCallback(async (text: string, id = 'copy') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      showNotice('Copied to clipboard.');
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1600);
    } catch {
      showNotice('Copy failed.');
    }
  }, [showNotice]);

  const handleShare = useCallback(async (title: string, text: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title, text });
        return;
      } catch { /* fallback */ }
    }
    await handleCopy(text, 'share');
  }, [handleCopy]);

  // -------------------------------------------------------------------------
  // 1. STANDARD CALCULATOR
  // -------------------------------------------------------------------------
  const [expr, setExpr] = useState('');
  const [calcResult, setCalcResult] = useState<string>('0');
  const [calcError, setCalcError] = useState<string | null>(null);

  const liveEval = useMemo(() => {
    if (!expr.trim()) return null;
    return evaluateMathExpression(expr, 'deg');
  }, [expr]);

  const handleEval = useCallback(() => {
    if (!expr.trim()) return;
    const res = evaluateMathExpression(expr, 'deg');
    if (res.ok === false) {
      setCalcError(res.error);
      return;
    }
    const formatted = formatCalcNumber(res.value);
    setCalcResult(formatted);
    setCalcError(null);
    pushHistory('Standard', expr, formatted);
    setExpr(String(Number(res.value.toPrecision(12))));
  }, [expr, pushHistory]);

  const appendExpr = useCallback((tok: string) => {
    setCalcError(null);
    setExpr((prev) => prev + tok);
  }, []);

  const backspaceExpr = useCallback(() => {
    setCalcError(null);
    setExpr((prev) => prev.slice(0, -1));
  }, []);

  const clearExpr = useCallback(() => {
    setExpr('');
    setCalcResult('0');
    setCalcError(null);
  }, []);

  // Physical keyboard support for Standard tab
  useEffect(() => {
    if (tab !== 'standard') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (/^[0-9+\-*/().^%!]$/.test(e.key)) {
        e.preventDefault();
        appendExpr(e.key);
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEval();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspaceExpr();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        clearExpr();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, appendExpr, handleEval, backspaceExpr, clearExpr]);

  // -------------------------------------------------------------------------
  // 3. GST CALCULATOR (Explicit intra-state vs inter-state!)
  // -------------------------------------------------------------------------
  const [gstAmountInput, setGstAmountInput] = useState('1000');
  const [gstRate, setGstRate] = useState<number>(18);
  const [gstCustomRate, setGstCustomRate] = useState('18');
  const [gstMode, setGstMode] = useState<GstMode>('add');
  const [gstTaxType, setGstTaxType] = useState<GstTaxType>('intra');

  const gstResult = useMemo(
    () => calculateGst(Number(gstAmountInput) || 0, gstRate, gstMode, gstTaxType),
    [gstAmountInput, gstRate, gstMode, gstTaxType]
  );

  const gstFinalAmount = gstMode === 'add' ? gstResult.totalAmount : gstResult.baseAmount;
  const gstFinalWords = useMemo(() => numberToIndianWords(gstFinalAmount), [gstFinalAmount]);
  const gstTaxWords = useMemo(() => numberToIndianWords(gstResult.gstAmount), [gstResult.gstAmount]);

  const gstSummaryText = useMemo(() => {
    const lines = [
      'TechVanta GST Calculation Summary',
      '=================================',
      `Mode: ${gstResult.mode === 'add' ? 'Add GST (Exclusive -> Inclusive)' : 'Remove GST (Inclusive -> Exclusive)'}`,
      `Tax Type: ${gstResult.taxType === 'intra' ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)'}`,
      `GST Rate: ${gstResult.rate}%`,
      `Base Taxable Amount: ₹${gstResult.baseAmount.toFixed(2)}`,
      `Total GST Amount: ₹${gstResult.gstAmount.toFixed(2)} (${gstTaxWords})`
    ];
    if (gstResult.taxType === 'intra') {
      lines.push(`  • CGST (${gstResult.cgstRate}%): ₹${gstResult.cgstAmount.toFixed(2)}`);
      lines.push(`  • SGST (${gstResult.sgstRate}%): ₹${gstResult.sgstAmount.toFixed(2)}`);
    } else {
      lines.push(`  • IGST (${gstResult.igstRate}%): ₹${gstResult.igstAmount.toFixed(2)}`);
    }
    lines.push(`Final Total Amount: ₹${gstResult.totalAmount.toFixed(2)}`);
    lines.push(`Amount in Words: ${gstFinalWords}`);
    return lines.join('\n');
  }, [gstResult, gstFinalWords, gstTaxWords]);

  // -------------------------------------------------------------------------
  // 4. EMI CALCULATOR
  // -------------------------------------------------------------------------
  const [emiPrincipal, setEmiPrincipal] = useState('500000');
  const [emiRate, setEmiRate] = useState('9.5');
  const [emiTenure, setEmiTenure] = useState('5');
  const [emiUnit, setEmiUnit] = useState<'years' | 'months'>('years');
  const [scheduleView, setScheduleView] = useState<'yearly' | 'monthly'>('yearly');

  const emiResult = useMemo(
    () => calculateEmi(Number(emiPrincipal) || 0, Number(emiRate) || 0, Number(emiTenure) || 1, emiUnit),
    [emiPrincipal, emiRate, emiTenure, emiUnit]
  );

  const yearlySchedule = useMemo(() => {
    const map = new Map<number, { year: number; principal: number; interest: number; balance: number }>();
    for (const row of emiResult.schedule) {
      const curr = map.get(row.year) || { year: row.year, principal: 0, interest: 0, balance: row.balance };
      curr.principal = round2(curr.principal + row.principal);
      curr.interest = round2(curr.interest + row.interest);
      curr.balance = row.balance;
      map.set(row.year, curr);
    }
    return Array.from(map.values());
  }, [emiResult.schedule]);

  const exportEmiCsv = () => {
    const header = 'Month,Year,Payment,Principal,Interest,Remaining Balance';
    const rows = emiResult.schedule.map(
      (r) => `${r.month},${r.year},${r.emi.toFixed(2)},${r.principal.toFixed(2)},${r.interest.toFixed(2)},${r.balance.toFixed(2)}`
    );
    downloadText(`techvanta-emi-schedule-${Date.now()}.csv`, [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
    showNotice('EMI amortization CSV downloaded.');
  };

  // -------------------------------------------------------------------------
  // 6. CURRENCY CONVERTER
  // -------------------------------------------------------------------------
  const [curAmount, setCurAmount] = useState('100');
  const [curFrom, setCurFrom] = useState('USD');
  const [curTo, setCurTo] = useState('INR');
  const [curSearchFrom, setCurSearchFrom] = useState('');
  const [curSearchTo, setCurSearchTo] = useState('');
  const [ratesState, setRatesState] = useState<{
    loading: boolean;
    status: 'live' | 'cached' | 'unavailable';
    data: CachedRates | null;
    error?: string;
  }>({ loading: false, status: 'unavailable', data: null });

  const loadRates = useCallback(async (force = false) => {
    setRatesState((prev) => ({ ...prev, loading: true, error: undefined }));
    const res = await getExchangeRates(force);
    setRatesState({
      loading: false,
      status: res.status,
      data: res.data,
      error: res.errorMessage
    });
  }, []);

  useEffect(() => {
    if (tab === 'currency' && !ratesState.data && !ratesState.loading) {
      void loadRates(false);
    }
  }, [tab, ratesState.data, ratesState.loading, loadRates]);

  const convertedAmount = useMemo(() => {
    if (!ratesState.data) return null;
    return convertCurrencyAmount(Number(curAmount) || 0, curFrom, curTo, ratesState.data.rates);
  }, [ratesState.data, curAmount, curFrom, curTo]);

  const unitRate = useMemo(() => {
    if (!ratesState.data) return null;
    return convertCurrencyAmount(1, curFrom, curTo, ratesState.data.rates);
  }, [ratesState.data, curFrom, curTo]);

  const filterCurrencies = (q: string) => {
    const clean = q.trim().toLowerCase();
    if (!clean) return MAJOR_CURRENCIES;
    return MAJOR_CURRENCIES.filter((c) => `${c.code} ${c.name}`.toLowerCase().includes(clean));
  };

  // -------------------------------------------------------------------------
  // 7. EXTRAS & UNIT CONVERTERS
  // -------------------------------------------------------------------------
  const [extraSection, setExtraSection] = useState<'dates' | 'profit' | 'interest' | 'units'>('dates');
  const [dob, setDob] = useState('2000-01-01');
  const [dateStart, setDateStart] = useState('2026-01-01');
  const [dateEnd, setDateEnd] = useState(() => new Date().toISOString().slice(0, 10));

  const [costPrice, setCostPrice] = useState('1200');
  const [sellPrice, setSellPrice] = useState('1560');

  const [intP, setIntP] = useState('100000');
  const [intR, setIntR] = useState('8');
  const [intT, setIntT] = useState('3');
  const [compFreq, setCompFreq] = useState<number>(12);

  const [unitCat, setUnitCat] = useState<UnitCategory>('length');
  const [unitVal, setUnitVal] = useState('1');
  const [unitFrom, setUnitFrom] = useState('km');
  const [unitTo, setUnitTo] = useState('m');

  const switchUnitCat = (cat: UnitCategory) => {
    setUnitCat(cat);
    const list = UNIT_DEFS[cat];
    setUnitFrom(list[0].id);
    setUnitTo(list[1]?.id || list[0].id);
  };

  const ageDiff = useMemo(() => calculateDateDiff(dob, new Date().toISOString().slice(0, 10)), [dob]);
  const spanDiff = useMemo(() => calculateDateDiff(dateStart, dateEnd), [dateStart, dateEnd]);

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return history;
    return history.filter((h) => `${h.tool} ${h.expression} ${h.result}`.toLowerCase().includes(q));
  }, [history, historyQuery]);

  const tabs: Array<{ id: CalcTab; label: string; icon: React.ComponentType<{ size?: number }> }> = [
    { id: 'standard', label: 'Standard', icon: Calculator },
    { id: 'gst', label: 'GST', icon: ReceiptIndianRupee },
    { id: 'emi', label: 'EMI', icon: Landmark },
    { id: 'currency', label: 'Currency', icon: Coins },
    { id: 'extras', label: 'Smart & Units', icon: Ruler },
    { id: 'history', label: `History (${history.length})`, icon: History }
  ];

  return (
    <div className={`smart-calculator-container w-full rounded-3xl border p-4 sm:p-6 lg:p-8 space-y-6 vault-fade-up ${t.shell}`}>
      {/* Header */}
      <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b ${t.border}`}>
        <div className="flex items-center gap-3.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to TechVanta"
              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${t.secondaryBtn}`}
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 border ${t.subCard}`}>
            <Calculator size={22} className={t.accentText} />
          </div>
          <div className="min-w-0">
            <h1 className={`text-xl sm:text-2xl lg:text-3xl font-black tracking-tight leading-tight ${t.heading}`}>
              Smart All-in-One Calculator
            </h1>
            <p className={`text-xs sm:text-sm mt-0.5 ${t.muted}`}>
              Standard, GST, EMI, Currency, Units & History · Offline-first
            </p>
          </div>
        </div>
        {notice && (
          <div className={`px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shrink-0 ${t.card}`}>
            <CheckCircle2 size={15} className={t.accentText} />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* Category Tabs */}
      <div className="overflow-x-auto no-scrollbar pb-0.5">
        <div className={`inline-flex items-center gap-1.5 p-1.5 rounded-2xl border min-w-max ${t.subCard}`}>
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
                tab === id ? t.chipActive : t.muted
              }`}
            >
              <Icon size={15} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* STANDARD */}
      {tab === 'standard' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 xl:gap-6">
          <div className={`lg:col-span-8 rounded-2xl border p-5 sm:p-6 lg:p-7 space-y-5 ${t.card}`}>
            {/* Display */}
            <div className={`rounded-2xl border p-5 sm:p-6 text-right space-y-2 ${t.subCard}`}>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy(calcResult, 'calc')}
                  className={`min-h-[34px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer ${t.muted} hover:opacity-80`}
                >
                  {copiedId === 'calc' ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedId === 'calc' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <input
                type="text"
                value={expr}
                onChange={(e) => { setExpr(e.target.value); setCalcError(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') handleEval(); }}
                placeholder="Type expression e.g. (125+75)*18%"
                aria-label="Calculator expression input"
                className={`w-full bg-transparent text-right font-mono text-lg sm:text-xl outline-none ${t.muted}`}
              />
              <div className={`font-mono font-black tracking-tight tabular-nums break-all sm:truncate overflow-hidden ${calcError ? 'text-rose-500 text-lg sm:text-xl font-bold' : `text-4xl sm:text-5xl ${t.heading}`}`}>
                <span
                  key={calcError || (liveEval && liveEval.ok ? formatCalcNumber(liveEval.value) : calcResult)}
                  className="calc-display-value"
                >
                  {calcError || (liveEval && liveEval.ok ? formatCalcNumber(liveEval.value) : calcResult)}
                </span>
              </div>
            </div>

            {/* Main Keypad */}
            <div className="grid grid-cols-4 gap-2.5 sm:gap-3">
              <button type="button" onClick={clearExpr} className="h-14 sm:h-16 rounded-2xl text-base sm:text-lg font-extrabold bg-rose-500/15 text-rose-500 border border-rose-500/30 hover:bg-rose-500/25 cursor-pointer transition-colors">AC</button>
              <button type="button" onClick={() => appendExpr('(')} className={`h-14 sm:h-16 rounded-2xl text-lg sm:text-xl font-bold cursor-pointer transition-transform ${t.keyOp}`}>(</button>
              <button type="button" onClick={() => appendExpr(')')} className={`h-14 sm:h-16 rounded-2xl text-lg sm:text-xl font-bold cursor-pointer transition-transform ${t.keyOp}`}>)</button>
              <button type="button" onClick={backspaceExpr} aria-label="Backspace" className={`h-14 sm:h-16 rounded-2xl flex items-center justify-center cursor-pointer transition-transform ${t.keyOp}`}><Delete size={20} /></button>

              {['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '%', '0', '.'].map((k) => {
                const isOp = ['÷', '×', '−', '%'].includes(k);
                const ins = k === '÷' ? '/' : k === '×' ? '*' : k === '−' ? '-' : k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => appendExpr(ins)}
                    className={`h-14 sm:h-16 rounded-2xl text-lg sm:text-xl font-bold font-mono cursor-pointer transition-transform ${isOp ? t.keyOp : t.keyNum}`}
                  >
                    {k}
                  </button>
                );
              })}
              <button type="button" onClick={() => appendExpr('+')} className={`h-14 sm:h-16 rounded-2xl text-lg sm:text-xl font-bold font-mono cursor-pointer transition-transform ${t.keyOp}`}>+</button>
              <button
                type="button"
                onClick={handleEval}
                className={`col-span-4 h-14 sm:h-16 rounded-2xl text-base sm:text-lg font-extrabold cursor-pointer transition-colors ${t.primaryBtn}`}
              >
                = Calculate
              </button>
            </div>
            <p className={`text-xs sm:text-sm ${t.subtle}`}>
              Safe math parser (no eval). Supports physical keyboard input, brackets, implicit multiply like 2(3+4), and Enter to solve.
            </p>
          </div>

          {/* Side Mini History */}
          <div className={`lg:col-span-4 rounded-2xl border p-5 sm:p-6 flex flex-col gap-4 max-h-[580px] ${t.card}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className={`text-base font-bold ${t.heading}`}>Recent Calculations</h2>
              <button type="button" onClick={() => setTab('history')} className={`text-xs sm:text-sm font-semibold cursor-pointer ${t.accentText}`}>View all</button>
            </div>
            <div className="overflow-y-auto space-y-2.5 flex-1 pr-0.5">
              {history.length === 0 ? (
                <div className={`py-12 text-center text-sm ${t.subtle}`}>Calculations will appear here automatically.</div>
              ) : (
                history.slice(0, 12).map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setExpr(h.result.replace(/,/g, ''))}
                    className={`w-full text-left rounded-xl border p-3.5 space-y-0.5 cursor-pointer hover:opacity-90 transition-opacity ${t.subCard}`}
                  >
                    <div className={`text-xs font-semibold uppercase tracking-wide ${t.subtle}`}>{h.tool}</div>
                    <div className={`text-xs sm:text-sm font-mono truncate ${t.muted}`}>{h.expression}</div>
                    <div className={`text-base sm:text-lg font-mono font-bold tabular-nums truncate ${t.heading}`}>= {h.result}</div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED GST CALCULATOR */}
      {tab === 'gst' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 xl:gap-6">
          <div className={`lg:col-span-6 rounded-2xl border p-5 sm:p-6 lg:p-7 space-y-6 ${t.card}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className={`text-lg sm:text-xl font-bold ${t.heading}`}>GST Calculator</h2>
              <div className={`inline-flex p-1 rounded-xl border ${t.subCard}`}>
                <button
                  type="button"
                  onClick={() => setGstMode('add')}
                  className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${gstMode === 'add' ? t.chipActive : t.muted}`}
                >
                  Add GST
                </button>
                <button
                  type="button"
                  onClick={() => setGstMode('remove')}
                  className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${gstMode === 'remove' ? t.chipActive : t.muted}`}
                >
                  Remove GST
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>
                {gstMode === 'add' ? 'Base Amount (Excluding GST) ₹' : 'Total Amount (Including GST) ₹'}
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={gstAmountInput}
                onChange={(e) => setGstAmountInput(e.target.value)}
                className={`w-full min-h-[52px] rounded-xl border px-4 text-xl sm:text-2xl font-mono font-bold tabular-nums outline-none ${t.input}`}
              />
            </div>

            <div className="space-y-2.5">
              <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>GST Rate (%)</label>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                {GST_PRESETS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => { setGstRate(r); setGstCustomRate(String(r)); }}
                    className={`min-h-[44px] rounded-xl text-sm font-bold tabular-nums cursor-pointer transition-colors ${gstRate === r ? t.chipActive : t.chipIdle}`}
                  >
                    {r}%
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2.5 pt-1">
                <span className={`text-xs sm:text-sm font-medium ${t.muted}`}>Custom rate:</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={gstCustomRate}
                  onChange={(e) => {
                    setGstCustomRate(e.target.value);
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val >= 0 && val <= 100) setGstRate(val);
                  }}
                  className={`w-28 min-h-[42px] rounded-xl border px-3 text-sm font-mono font-bold tabular-nums outline-none ${t.input}`}
                />
                <span className={`text-sm font-semibold ${t.muted}`}>%</span>
              </div>
            </div>

            <div className="space-y-2.5">
              <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>Transaction Tax Type (Select Explicitly)</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setGstTaxType('intra')}
                  className={`p-4 rounded-xl border text-left cursor-pointer transition-colors ${gstTaxType === 'intra' ? t.chipActive : `${t.subCard} ${t.heading}`}`}
                >
                  <div className="text-sm font-bold">Intra-State Supply</div>
                  <div className="text-xs opacity-85 mt-0.5">50/50 split: CGST + SGST</div>
                </button>
                <button
                  type="button"
                  onClick={() => setGstTaxType('inter')}
                  className={`p-4 rounded-xl border text-left cursor-pointer transition-colors ${gstTaxType === 'inter' ? t.chipActive : `${t.subCard} ${t.heading}`}`}
                >
                  <div className="text-sm font-bold">Inter-State Supply</div>
                  <div className="text-xs opacity-85 mt-0.5">Full tax as IGST</div>
                </button>
              </div>
            </div>
          </div>

          <div className={`lg:col-span-6 rounded-2xl border p-5 sm:p-6 lg:p-7 flex flex-col justify-between gap-6 ${t.card}`}>
            <div className="space-y-4">
              <h3 className={`text-lg sm:text-xl font-bold ${t.heading}`}>Full GST Breakdown</h3>
              <div className={`rounded-2xl border p-5 space-y-3 text-sm sm:text-base ${t.subCard}`}>
                <div className="flex justify-between items-center gap-3">
                  <span className={t.muted}>Original Taxable Amount</span>
                  <span className={`font-mono font-bold tabular-nums ${t.heading}`}>₹{gstResult.baseAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between items-center gap-3">
                  <span className={t.muted}>Total GST ({gstResult.rate}%)</span>
                  <span className={`font-mono font-bold tabular-nums ${t.accentText}`}>₹{gstResult.gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                {gstResult.taxType === 'intra' ? (
                  <>
                    <div className="flex justify-between items-center gap-3 text-xs sm:text-sm pl-4">
                      <span className={t.subtle}>CGST ({gstResult.cgstRate}%)</span>
                      <span className={`font-mono tabular-nums ${t.muted}`}>₹{gstResult.cgstAmount.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center gap-3 text-xs sm:text-sm pl-4">
                      <span className={t.subtle}>SGST ({gstResult.sgstRate}%)</span>
                      <span className={`font-mono tabular-nums ${t.muted}`}>₹{gstResult.sgstAmount.toFixed(2)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between items-center gap-3 text-xs sm:text-sm pl-4">
                    <span className={t.subtle}>IGST ({gstResult.igstRate}%)</span>
                    <span className={`font-mono tabular-nums ${t.muted}`}>₹{gstResult.igstAmount.toFixed(2)}</span>
                  </div>
                )}
                <div className={`pt-4 border-t flex flex-wrap justify-between items-baseline gap-2 ${t.border}`}>
                  <span className={`text-sm sm:text-base font-extrabold ${t.heading}`}>
                    {gstMode === 'add' ? 'Final Payable (Incl. GST)' : 'Taxable Value (Excl. GST)'}
                  </span>
                  <span className={`font-mono text-2xl sm:text-3xl font-black tabular-nums ${t.heading}`}>
                    ₹{gstFinalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div className={`rounded-2xl border p-4 sm:p-5 space-y-2.5 ${t.subCard}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-bold uppercase tracking-wider ${t.subtle}`}>
                    Amount in Words
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(gstFinalWords, 'gst-words')}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${t.accentText} hover:opacity-80`}
                  >
                    {copiedId === 'gst-words' ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedId === 'gst-words' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className={`text-sm sm:text-base font-bold leading-relaxed ${t.heading}`}>
                  {gstFinalWords}
                </p>
                <p className={`text-xs sm:text-sm leading-relaxed ${t.muted}`}>
                  GST Tax: {gstTaxWords}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  void handleCopy(gstSummaryText, 'gst');
                  pushHistory('GST Calculator', `${gstMode === 'add' ? '+' : '-'}${gstRate}% on ₹${gstAmountInput}`, `Total ₹${gstResult.totalAmount.toFixed(2)}`);
                }}
                className={`min-h-[44px] px-5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${t.primaryBtn}`}
              >
                {copiedId === 'gst' ? <Check size={15} /> : <Copy size={15} />} Copy Results
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadText(`techvanta-gst-summary-${Date.now()}.txt`, gstSummaryText);
                  showNotice('GST summary downloaded.');
                }}
                className={`min-h-[44px] px-5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${t.secondaryBtn}`}
              >
                <Download size={15} /> Download
              </button>
              <button
                type="button"
                onClick={() => void handleShare('GST Summary', gstSummaryText)}
                className={`min-h-[44px] px-5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${t.secondaryBtn}`}
              >
                <Share2 size={15} /> Share
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EMI CALCULATOR */}
      {tab === 'emi' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 xl:gap-6">
            <div className={`lg:col-span-5 rounded-2xl border p-5 sm:p-6 space-y-5 ${t.card}`}>
              <h2 className={`text-lg sm:text-xl font-bold ${t.heading}`}>Loan EMI Calculator</h2>
              <div className="space-y-2">
                <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>Loan Principal Amount (₹)</label>
                <input type="number" min="0" value={emiPrincipal} onChange={(e) => setEmiPrincipal(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-4 text-base sm:text-lg font-mono font-bold tabular-nums outline-none ${t.input}`} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>Annual Interest (%)</label>
                  <input type="number" min="0" max="60" step="0.05" value={emiRate} onChange={(e) => setEmiRate(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-4 text-base sm:text-lg font-mono font-bold tabular-nums outline-none ${t.input}`} />
                </div>
                <div className="space-y-2">
                  <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>Loan Tenure</label>
                  <div className="flex gap-2">
                    <input type="number" min="1" max="50" value={emiTenure} onChange={(e) => setEmiTenure(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-4 text-base sm:text-lg font-mono font-bold tabular-nums outline-none ${t.input}`} />
                    <button
                      type="button"
                      onClick={() => setEmiUnit((u) => (u === 'years' ? 'months' : 'years'))}
                      className={`min-h-[48px] px-4 rounded-xl text-sm font-bold shrink-0 cursor-pointer ${t.secondaryBtn}`}
                    >
                      {emiUnit === 'years' ? 'Yr' : 'Mo'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className={`lg:col-span-7 rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-5 ${t.card}`}>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className={`rounded-2xl border p-4 text-center ${t.subCard}`}>
                  <div className={`text-xs font-bold uppercase tracking-wide ${t.subtle}`}>Monthly EMI</div>
                  <div className={`text-xl sm:text-2xl font-black font-mono tabular-nums mt-1.5 ${t.accentText}`}>₹{emiResult.monthlyEmi.toLocaleString('en-IN')}</div>
                </div>
                <div className={`rounded-2xl border p-4 text-center ${t.subCard}`}>
                  <div className={`text-xs font-bold uppercase tracking-wide ${t.subtle}`}>Total Interest</div>
                  <div className={`text-xl sm:text-2xl font-black font-mono tabular-nums mt-1.5 ${t.heading}`}>₹{emiResult.totalInterest.toLocaleString('en-IN')}</div>
                </div>
                <div className={`rounded-2xl border p-4 text-center ${t.subCard}`}>
                  <div className={`text-xs font-bold uppercase tracking-wide ${t.subtle}`}>Total Payable</div>
                  <div className={`text-xl sm:text-2xl font-black font-mono tabular-nums mt-1.5 ${t.heading}`}>₹{emiResult.totalPayment.toLocaleString('en-IN')}</div>
                </div>
              </div>

              {/* Principal vs Interest Bar */}
              <div className="space-y-2">
                <div className={`h-3.5 w-full rounded-full overflow-hidden flex ${t.subCard}`}>
                  <div className={`h-full ${isMono ? 'bg-white' : isLight ? 'bg-brand' : 'bg-blue-500'}`} style={{ width: `${emiResult.principalPct}%` }} />
                  <div className={`h-full ${isMono ? 'bg-zinc-600' : 'bg-amber-500'}`} style={{ width: `${emiResult.interestPct}%` }} />
                </div>
                <div className={`flex justify-between text-xs sm:text-sm font-medium ${t.muted}`}>
                  <span>Principal: {emiResult.principalPct}%</span>
                  <span>Interest: {emiResult.interestPct}%</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const msg = `EMI Summary: Loan ₹${emiResult.principal} @ ${emiResult.annualRate}% for ${emiResult.months} months -> Monthly EMI ₹${emiResult.monthlyEmi}, Total Interest ₹${emiResult.totalInterest}, Total Payment ₹${emiResult.totalPayment}`;
                    void handleCopy(msg, 'emi');
                    pushHistory('EMI Calculator', `₹${emiPrincipal} @ ${emiRate}%`, `₹${emiResult.monthlyEmi}/mo`);
                  }}
                  className={`min-h-[44px] px-5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${t.primaryBtn}`}
                >
                  <Copy size={15} /> Copy Summary
                </button>
                <button type="button" onClick={exportEmiCsv} className={`min-h-[44px] px-5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${t.secondaryBtn}`}>
                  <Download size={15} /> Export CSV
                </button>
              </div>
            </div>
          </div>

          <div className={`rounded-2xl border overflow-hidden ${t.card}`}>
            <div className={`px-5 sm:px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${t.border}`}>
              <h3 className={`text-base font-bold ${t.heading}`}>Amortization Schedule ({emiResult.months} months)</h3>
              <div className={`inline-flex p-1 rounded-xl border ${t.subCard}`}>
                <button type="button" onClick={() => setScheduleView('yearly')} className={`min-h-[38px] px-4 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${scheduleView === 'yearly' ? t.chipActive : t.muted}`}>Yearly</button>
                <button type="button" onClick={() => setScheduleView('monthly')} className={`min-h-[38px] px-4 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${scheduleView === 'monthly' ? t.chipActive : t.muted}`}>Monthly</button>
              </div>
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full min-w-[540px] text-left text-xs sm:text-sm table-fixed">
                <thead className={`sticky top-0 border-b ${t.border} ${t.subCard}`}>
                  <tr>
                    <th className="w-[18%] py-3 px-4 sm:px-5 font-semibold">{scheduleView === 'yearly' ? 'Year' : 'Month'}</th>
                    <th className="w-[27%] py-3 px-4 font-semibold">Principal Paid</th>
                    <th className="w-[27%] py-3 px-4 font-semibold">Interest Paid</th>
                    <th className="w-[28%] py-3 px-4 sm:px-5 font-semibold text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${t.border}`}>
                  {scheduleView === 'yearly'
                    ? yearlySchedule.map((row) => (
                        <tr key={`y-${row.year}`}>
                          <td className={`py-3 px-4 sm:px-5 font-semibold ${t.heading}`}>Year {row.year}</td>
                          <td className={`py-3 px-4 font-mono tabular-nums ${t.muted}`}>₹{row.principal.toLocaleString('en-IN')}</td>
                          <td className={`py-3 px-4 font-mono tabular-nums ${t.muted}`}>₹{row.interest.toLocaleString('en-IN')}</td>
                          <td className={`py-3 px-4 sm:px-5 text-right font-mono tabular-nums font-semibold ${t.heading}`}>₹{row.balance.toLocaleString('en-IN')}</td>
                        </tr>
                      ))
                    : emiResult.schedule.map((row) => (
                        <tr key={`m-${row.month}`}>
                          <td className={`py-3 px-4 sm:px-5 font-semibold ${t.heading}`}>Mo {row.month}</td>
                          <td className={`py-3 px-4 font-mono tabular-nums ${t.muted}`}>₹{row.principal.toLocaleString('en-IN')}</td>
                          <td className={`py-3 px-4 font-mono tabular-nums ${t.muted}`}>₹{row.interest.toLocaleString('en-IN')}</td>
                          <td className={`py-3 px-4 sm:px-5 text-right font-mono tabular-nums font-semibold ${t.heading}`}>₹{row.balance.toLocaleString('en-IN')}</td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* CURRENCY CONVERTER */}
      {tab === 'currency' && (
        <div className={`rounded-2xl border p-5 sm:p-6 lg:p-8 space-y-6 ${t.card}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className={`text-lg sm:text-xl font-bold ${t.heading}`}>Currency Converter</h2>
              <p className={`text-xs sm:text-sm mt-1 ${t.muted}`}>
                {ratesState.data
                  ? `${ratesState.status === 'live' ? 'Live' : 'Cached'} rates (${ratesState.data.provider}) · Updated ${new Date(ratesState.data.fetchedAt).toLocaleString()}`
                  : 'Internet required to fetch real exchange rates (never fabricated)'}
              </p>
            </div>
            <button
              type="button"
              disabled={ratesState.loading}
              onClick={() => void loadRates(true)}
              className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${t.secondaryBtn}`}
            >
              <RefreshCw size={15} className={ratesState.loading ? 'animate-spin' : ''} />
              <span>{ratesState.loading ? 'Updating...' : 'Refresh Rates'}</span>
            </button>
          </div>

          {ratesState.error && (
            <div className={`rounded-xl border px-4 py-3 text-xs sm:text-sm flex items-center gap-2.5 ${t.subCard} ${t.muted}`}>
              {ratesState.status === 'unavailable' ? <WifiOff size={16} className="text-amber-500 shrink-0" /> : <AlertCircle size={16} className="text-amber-500 shrink-0" />}
              <span>{ratesState.error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-5 items-end">
            <div className="space-y-2.5">
              <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>From</label>
              <input type="text" value={curSearchFrom} onChange={(e) => setCurSearchFrom(e.target.value)} placeholder="Search currency..." className={`w-full min-h-[42px] rounded-xl border px-3.5 text-sm outline-none ${t.input}`} />
              <select value={curFrom} onChange={(e) => setCurFrom(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-3.5 text-sm sm:text-base font-semibold outline-none ${t.input}`}>
                {filterCurrencies(curSearchFrom).map((c) => (
                  <option key={c.code} value={c.code} className={t.selectOpt}>{c.code} — {c.name}</option>
                ))}
              </select>
              <input type="number" min="0" step="any" value={curAmount} onChange={(e) => setCurAmount(e.target.value)} className={`w-full min-h-[54px] rounded-xl border px-4 text-xl sm:text-2xl font-mono font-bold tabular-nums outline-none ${t.input}`} />
            </div>

            <button
              type="button"
              onClick={() => { setCurFrom(curTo); setCurTo(curFrom); }}
              aria-label="Swap currencies"
              className={`h-12 w-12 rounded-xl flex items-center justify-center self-center md:self-end cursor-pointer ${t.secondaryBtn}`}
            >
              <ArrowLeftRight size={18} />
            </button>

            <div className="space-y-2.5">
              <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>To</label>
              <input type="text" value={curSearchTo} onChange={(e) => setCurSearchTo(e.target.value)} placeholder="Search currency..." className={`w-full min-h-[42px] rounded-xl border px-3.5 text-sm outline-none ${t.input}`} />
              <select value={curTo} onChange={(e) => setCurTo(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-3.5 text-sm sm:text-base font-semibold outline-none ${t.input}`}>
                {filterCurrencies(curSearchTo).map((c) => (
                  <option key={c.code} value={c.code} className={t.selectOpt}>{c.code} — {c.name}</option>
                ))}
              </select>
              <div className={`w-full min-h-[54px] rounded-xl border px-4 flex items-center justify-between gap-2 font-mono text-xl sm:text-2xl font-extrabold tabular-nums ${t.subCard} ${t.heading}`}>
                <span className="truncate">
                  {convertedAmount !== null
                    ? `${convertedAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${curTo}`
                    : ratesState.loading ? 'Fetching...' : '—'}
                </span>
                {convertedAmount !== null && (
                  <button
                    type="button"
                    onClick={() => void handleCopy(`${convertedAmount.toFixed(2)} ${curTo}`, 'cur')}
                    aria-label="Copy converted amount"
                    className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg cursor-pointer ${t.muted} hover:opacity-80`}
                  >
                    {copiedId === 'cur' ? <Check size={16} /> : <Copy size={16} />}
                  </button>
                )}
              </div>
            </div>
          </div>

          {unitRate !== null && (
            <div className={`text-sm ${t.muted}`}>
              Exchange rate: <strong className={t.heading}>1 {curFrom} = {unitRate.toFixed(4)} {curTo}</strong>
              {ratesState.status === 'cached' && <span className="ml-2 font-semibold text-amber-500">(Cached rate)</span>}
            </div>
          )}
        </div>
      )}

      {/* SMART EXTRAS & UNIT CONVERTERS */}
      {tab === 'extras' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {([
              { id: 'dates', label: 'Age & Date Difference' },
              { id: 'profit', label: 'Profit & Loss' },
              { id: 'interest', label: 'Simple & Compound Interest' },
              { id: 'units', label: 'Unit Converters' }
            ] as const).map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => setExtraSection(sec.id)}
                className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${extraSection === sec.id ? t.chipActive : t.chipIdle}`}
              >
                {sec.label}
              </button>
            ))}
          </div>

          {extraSection === 'dates' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${t.card}`}>
                <h3 className={`text-base sm:text-lg font-bold ${t.heading}`}>Age Calculator</h3>
                <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-4 text-sm sm:text-base outline-none ${t.input}`} />
                {ageDiff && (
                  <div className={`rounded-2xl border p-5 space-y-1.5 ${t.subCard}`}>
                    <div className={`text-2xl sm:text-3xl font-black tabular-nums ${t.accentText}`}>{ageDiff.years} yrs, {ageDiff.months} mos, {ageDiff.days} days</div>
                    <div className={`text-xs sm:text-sm ${t.muted}`}>{ageDiff.totalDays.toLocaleString()} total days · {ageDiff.totalWeeks.toLocaleString()} weeks</div>
                  </div>
                )}
              </div>
              <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${t.card}`}>
                <h3 className={`text-base sm:text-lg font-bold ${t.heading}`}>Date Difference</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input type="date" value={dateStart} onChange={(e) => setDateStart(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-3.5 text-sm sm:text-base outline-none ${t.input}`} />
                  <input type="date" value={dateEnd} onChange={(e) => setDateEnd(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-3.5 text-sm sm:text-base outline-none ${t.input}`} />
                </div>
                {spanDiff && (
                  <div className={`rounded-2xl border p-5 space-y-1.5 ${t.subCard}`}>
                    <div className={`text-2xl sm:text-3xl font-black tabular-nums ${t.heading}`}>{spanDiff.years}y {spanDiff.months}m {spanDiff.days}d</div>
                    <div className={`text-xs sm:text-sm ${t.muted}`}>{spanDiff.totalDays.toLocaleString()} days · {spanDiff.totalHours.toLocaleString()} hours</div>
                  </div>
                )}
              </div>
            </div>
          )}

          {extraSection === 'profit' && (() => {
            const cp = Number(costPrice) || 0;
            const sp = Number(sellPrice) || 0;
            const diff = round2(sp - cp);
            const pct = cp > 0 ? round2((diff / cp) * 100) : 0;
            return (
              <div className={`rounded-2xl border p-5 sm:p-6 lg:p-7 space-y-5 ${t.card}`}>
                <h3 className={`text-base sm:text-lg font-bold ${t.heading}`}>Profit & Loss Calculator</h3>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-center">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>Cost Price (₹)</label>
                      <input type="number" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-4 text-base sm:text-lg font-mono font-bold tabular-nums outline-none ${t.input}`} />
                    </div>
                    <div className="space-y-2">
                      <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>Selling Price (₹)</label>
                      <input type="number" value={sellPrice} onChange={(e) => setSellPrice(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-4 text-base sm:text-lg font-mono font-bold tabular-nums outline-none ${t.input}`} />
                    </div>
                  </div>
                  <div className={`rounded-2xl border p-5 space-y-3 text-sm sm:text-base ${t.subCard}`}>
                    <div className="flex justify-between items-center gap-3">
                      <span className={t.muted}>{diff >= 0 ? 'Net Profit' : 'Net Loss'}</span>
                      <strong className={`font-mono text-xl sm:text-2xl font-black tabular-nums ${diff >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>₹{Math.abs(diff).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                    </div>
                    <div className="flex justify-between items-center gap-3">
                      <span className={t.muted}>Margin / Percentage</span>
                      <strong className={`font-mono text-lg sm:text-xl font-extrabold tabular-nums ${t.heading}`}>{pct >= 0 ? '+' : ''}{pct}%</strong>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {extraSection === 'interest' && (() => {
            const P = Number(intP) || 0;
            const r = (Number(intR) || 0) / 100;
            const tm = Number(intT) || 0;
            const si = round2(P * r * tm);
            const ciAmount = round2(P * Math.pow(1 + r / compFreq, compFreq * tm));
            const ci = round2(ciAmount - P);
            return (
              <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${t.card}`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="space-y-2"><label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>Principal (₹)</label><input type="number" value={intP} onChange={(e) => setIntP(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-4 text-base font-mono font-bold tabular-nums outline-none ${t.input}`} /></div>
                  <div className="space-y-2"><label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>Rate (%/yr)</label><input type="number" step="0.1" value={intR} onChange={(e) => setIntR(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-4 text-base font-mono font-bold tabular-nums outline-none ${t.input}`} /></div>
                  <div className="space-y-2"><label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>Time (Years)</label><input type="number" step="0.5" value={intT} onChange={(e) => setIntT(e.target.value)} className={`w-full min-h-[48px] rounded-xl border px-4 text-base font-mono font-bold tabular-nums outline-none ${t.input}`} /></div>
                  <div className="space-y-2">
                    <label className={`block text-xs sm:text-sm font-semibold ${t.muted}`}>Compounding</label>
                    <select value={compFreq} onChange={(e) => setCompFreq(Number(e.target.value))} className={`w-full min-h-[48px] rounded-xl border px-3.5 text-sm sm:text-base outline-none ${t.input}`}>
                      <option value={1} className={t.selectOpt}>Yearly</option>
                      <option value={2} className={t.selectOpt}>Half-Yearly</option>
                      <option value={4} className={t.selectOpt}>Quarterly</option>
                      <option value={12} className={t.selectOpt}>Monthly</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className={`rounded-2xl border p-5 space-y-1 ${t.subCard}`}>
                    <div className={`text-xs sm:text-sm font-semibold ${t.muted}`}>Simple Interest</div>
                    <div className={`text-2xl sm:text-3xl font-black font-mono tabular-nums ${t.heading}`}>₹{si.toLocaleString('en-IN')}</div>
                    <div className={`text-xs sm:text-sm ${t.subtle}`}>Total: ₹{(P + si).toLocaleString('en-IN')}</div>
                  </div>
                  <div className={`rounded-2xl border p-5 space-y-1 ${t.subCard}`}>
                    <div className={`text-xs sm:text-sm font-semibold ${t.muted}`}>Compound Interest</div>
                    <div className={`text-2xl sm:text-3xl font-black font-mono tabular-nums ${t.accentText}`}>₹{ci.toLocaleString('en-IN')}</div>
                    <div className={`text-xs sm:text-sm ${t.subtle}`}>Total: ₹{ciAmount.toLocaleString('en-IN')}</div>
                  </div>
                </div>
              </div>
            );
          })()}

          {extraSection === 'units' && (() => {
            const list = UNIT_DEFS[unitCat];
            const out = convertUnit(unitCat, Number(unitVal) || 0, unitFrom, unitTo);
            return (
              <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${t.card}`}>
                <div className="flex flex-wrap gap-2">
                  {(['length', 'weight', 'temperature', 'storage', 'time'] as UnitCategory[]).map((cat) => (
                    <button key={cat} type="button" onClick={() => switchUnitCat(cat)} className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold capitalize cursor-pointer transition-colors ${unitCat === cat ? t.chipActive : t.chipIdle}`}>
                      {cat === 'storage' ? 'Data Storage' : cat}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-4 items-end">
                  <div className="space-y-2.5">
                    <select value={unitFrom} onChange={(e) => setUnitFrom(e.target.value)} className={`w-full min-h-[46px] rounded-xl border px-3.5 text-sm font-medium outline-none ${t.input}`}>
                      {list.map((u) => <option key={u.id} value={u.id} className={t.selectOpt}>{u.label}</option>)}
                    </select>
                    <input type="number" step="any" value={unitVal} onChange={(e) => setUnitVal(e.target.value)} className={`w-full min-h-[54px] rounded-xl border px-4 text-xl sm:text-2xl font-mono font-bold tabular-nums outline-none ${t.input}`} />
                  </div>
                  <button type="button" onClick={() => { setUnitFrom(unitTo); setUnitTo(unitFrom); }} className={`h-12 w-12 rounded-xl flex items-center justify-center self-center md:self-end cursor-pointer ${t.secondaryBtn}`} aria-label="Swap units">
                    <ArrowLeftRight size={18} />
                  </button>
                  <div className="space-y-2.5">
                    <select value={unitTo} onChange={(e) => setUnitTo(e.target.value)} className={`w-full min-h-[46px] rounded-xl border px-3.5 text-sm font-medium outline-none ${t.input}`}>
                      {list.map((u) => <option key={u.id} value={u.id} className={t.selectOpt}>{u.label}</option>)}
                    </select>
                    <div className={`w-full min-h-[54px] rounded-xl border px-4 flex items-center font-mono text-xl sm:text-2xl font-extrabold tabular-nums truncate ${t.subCard} ${t.accentText}`}>
                      {formatCalcNumber(out)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* HISTORY & EXPORT */}
      {tab === 'history' && (
        <div className={`rounded-2xl border overflow-hidden ${t.card}`}>
          <div className={`p-4 sm:p-5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${t.border}`}>
            <input
              type="search"
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
              placeholder="Search calculation history..."
              className={`min-h-[44px] rounded-xl border px-4 text-sm outline-none flex-1 max-w-md ${t.input}`}
            />
            <div className="flex flex-wrap items-center gap-2">
              {history.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const text = history.map((h) => `[${h.tool}] ${h.expression} = ${h.result} (${new Date(h.timestamp).toLocaleString()})`).join('\n');
                      downloadText(`techvanta-calculator-history-${Date.now()}.txt`, text);
                      showNotice('History exported.');
                    }}
                    className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${t.secondaryBtn}`}
                  >
                    <Download size={15} /> Export
                  </button>
                  {clearHistConfirm ? (
                    <>
                      <button type="button" onClick={() => setClearHistConfirm(false)} className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm cursor-pointer ${t.secondaryBtn}`}>Cancel</button>
                      <button
                        type="button"
                        onClick={() => {
                          setHistory([]);
                          saveHistory([]);
                          setClearHistConfirm(false);
                          showNotice('History cleared.');
                        }}
                        className="min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold bg-rose-600 text-white cursor-pointer"
                      >
                        Confirm Clear
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setClearHistConfirm(true)} className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${t.secondaryBtn}`}>
                      <Trash2 size={15} /> Clear History
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
          <div className={`divide-y max-h-[520px] overflow-y-auto ${t.border}`}>
            {filteredHistory.length === 0 ? (
              <div className={`p-12 text-center text-sm ${t.subtle}`}>No calculation history matches.</div>
            ) : (
              filteredHistory.map((item) => (
                <div key={item.id} className="px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0 space-y-0.5">
                    <div className={`text-xs font-semibold uppercase tracking-wide ${t.subtle}`}>
                      {item.tool} · {new Date(item.timestamp).toLocaleString()}
                    </div>
                    <div className={`text-xs sm:text-sm font-mono truncate ${t.muted}`}>{item.expression}</div>
                    <div className={`text-base sm:text-lg font-mono font-bold tabular-nums truncate ${t.heading}`}>= {item.result}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(item.result, item.id)}
                    className={`min-h-[40px] px-3.5 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${t.secondaryBtn}`}
                  >
                    {copiedId === item.id ? <Check size={14} /> : <Copy size={14} />} Copy
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SmartCalculator;
