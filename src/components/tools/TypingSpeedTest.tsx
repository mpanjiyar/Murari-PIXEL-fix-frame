import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Keyboard,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Trophy,
  Flame,
  Target,
  Clock,
  Award,
  BarChart3,
  Copy,
  Check,
  Download,
  Share2,
  ArrowLeft,
  Info,
  Sparkles,
  Trash2,
  CheckCircle2,
  Zap,
  BookOpen
} from 'lucide-react';
import {
  TYPING_CATEGORIES,
  PRACTICE_DRILLS,
  TYPING_BADGES,
  TypingCategory,
  TypingDifficulty,
  PracticeDrillId,
  generateTypingPrompt,
  getDailyChallengeConfig,
  getTodayKey
} from './typingData';
import {
  TypingStoredProgress,
  TypingHistoryEntry,
  computeTypingMetrics,
  loadTypingProgress,
  saveTypingProgress,
  recordTypingRun,
  getLevelFromXp,
  computeSummaryStats,
  playTypingSound
} from './typingEngine';

export interface TypingSpeedTestProps {
  currentTheme?: 'normal' | 'mono' | 'light' | string;
  onBack?: () => void;
}

type TestMode = 'timed' | 'practice' | 'daily' | 'history';

const DURATION_PRESETS = [
  { label: '15s', value: 15 },
  { label: '30s', value: 30 },
  { label: '60s', value: 60 },
  { label: '2m', value: 120 },
  { label: '5m', value: 300 }
];

const DIFFICULTIES: Array<{ id: TypingDifficulty; label: string }> = [
  { id: 'beginner', label: 'Beginner' },
  { id: 'intermediate', label: 'Intermediate' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'expert', label: 'Expert' }
];

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export const TypingSpeedTest: React.FC<TypingSpeedTestProps> = ({
  currentTheme = 'light',
  onBack
}) => {
  const isLight = currentTheme === 'light';
  const isMono = currentTheme === 'mono';

  // Theme tokens matching TechVanta palette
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
    correctChar: isLight ? 'text-emerald-700' : isMono ? 'text-white' : 'text-emerald-400',
    wrongChar: isLight
      ? 'text-rose-700 bg-rose-100 rounded-[2px]'
      : isMono
        ? 'text-black bg-zinc-300 rounded-[2px] underline'
        : 'text-rose-300 bg-rose-500/25 rounded-[2px]',
    pendingChar: isLight ? 'text-slate-400' : isMono ? 'text-zinc-600' : 'text-slate-500',
    caret: isLight
      ? 'bg-brand/15 text-slate-900 border-b-2 border-brand'
      : isMono
        ? 'bg-white/20 text-white border-b-2 border-white'
        : 'bg-sky-400/20 text-white border-b-2 border-sky-400'
  }), [isLight, isMono]);

  // Persistent progress
  const [progress, setProgress] = useState<TypingStoredProgress>(() => loadTypingProgress());
  const dailyChallenge = useMemo(() => getDailyChallengeConfig(getTodayKey()), []);
  const dailyAlreadyDone = progress.dailyCompletedKeys.includes(dailyChallenge.dateKey);

  // Controls
  const [mode, setMode] = useState<TestMode>('timed');
  const [durationSec, setDurationSec] = useState<number>(60);
  const [customDuration, setCustomDuration] = useState<string>('45');
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [difficulty, setDifficulty] = useState<TypingDifficulty>('intermediate');
  const [category, setCategory] = useState<TypingCategory>('general');
  const [activeDrill, setActiveDrill] = useState<PracticeDrillId>('beginner_home_row');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem('tv_typing_sound') === '1'; } catch { return false; }
  });
  const [showFormula, setShowFormula] = useState(false);
  const [clearConfirm, setClearConfirm] = useState(false);

  // Live typing engine state
  const [prompt, setPrompt] = useState<string>(() => generateTypingPrompt('general', 'intermediate', 85));
  const [typed, setTyped] = useState<string>('');
  const [status, setStatus] = useState<'idle' | 'running' | 'finished'>('idle');
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [errorKeystrokes, setErrorKeystrokes] = useState<number>(0);
  const [isFocused, setIsFocused] = useState<boolean>(true);
  const [toast, setToast] = useState<string | null>(null);
  const [copiedResult, setCopiedResult] = useState(false);

  const [lastResult, setLastResult] = useState<{
    entry: TypingHistoryEntry;
    isNewPersonalBest: boolean;
    newlyUnlockedBadges: string[];
    xpGained: number;
  } | null>(null);

  const hiddenInputRef = useRef<HTMLTextAreaElement | null>(null);
  const textBoxRef = useRef<HTMLDivElement | null>(null);
  const activeCharRef = useRef<HTMLSpanElement | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const typedRef = useRef<string>('');
  const errorKeystrokesRef = useRef<number>(0);
  const finishedRef = useRef<boolean>(false);

  useEffect(() => {
    typedRef.current = typed;
  }, [typed]);

  useEffect(() => {
    try { localStorage.setItem('tv_typing_sound', soundEnabled ? '1' : '0'); } catch { /* ignore */ }
  }, [soundEnabled]);

  const showNotice = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  }, []);

  const focusInput = useCallback(() => {
    if (status === 'finished' || mode === 'history') return;
    requestAnimationFrame(() => hiddenInputRef.current?.focus({ preventScroll: true }));
  }, [status, mode]);

  const activeDuration = mode === 'daily' ? dailyChallenge.durationSec : durationSec;
  const activeCategory = mode === 'daily' ? dailyChallenge.category : mode === 'practice' ? (PRACTICE_DRILLS.find((d) => d.id === activeDrill)?.category || category) : category;
  const activeDifficulty = mode === 'daily' ? dailyChallenge.difficulty : mode === 'practice' ? (PRACTICE_DRILLS.find((d) => d.id === activeDrill)?.difficulty || difficulty) : difficulty;

  const resetTest = useCallback((opts?: { nextMode?: TestMode; nextCat?: TypingCategory; nextDiff?: TypingDifficulty; nextDur?: number; nextDrill?: PracticeDrillId }) => {
    const m = opts?.nextMode ?? mode;
    const c = opts?.nextCat ?? category;
    const d = opts?.nextDiff ?? difficulty;
    const dur = opts?.nextDur ?? durationSec;
    const drillId = opts?.nextDrill ?? activeDrill;

    let newPrompt = '';
    if (m === 'daily') {
      newPrompt = dailyChallenge.prompt;
    } else if (m === 'practice') {
      const drill = PRACTICE_DRILLS.find((dr) => dr.id === drillId) || PRACTICE_DRILLS[0];
      newPrompt = generateTypingPrompt(drill.category, drill.difficulty, 85);
    } else {
      newPrompt = generateTypingPrompt(c, d, Math.max(70, Math.ceil(dur * 1.9)));
    }

    setPrompt(newPrompt);
    setTyped('');
    typedRef.current = '';
    setStatus('idle');
    setElapsedSec(0);
    setErrorKeystrokes(0);
    errorKeystrokesRef.current = 0;
    setLastResult(null);
    startTimeRef.current = null;
    finishedRef.current = false;
    if (textBoxRef.current) textBoxRef.current.scrollTop = 0;
    if (m !== 'history') {
      requestAnimationFrame(() => hiddenInputRef.current?.focus({ preventScroll: true }));
    }
  }, [mode, category, difficulty, durationSec, activeDrill, dailyChallenge.prompt]);

  const completeTest = useCallback((overrideElapsedSec?: number) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const startTs = startTimeRef.current;
    const actualElapsed =
      overrideElapsedSec ??
      (startTs ? (performance.now() - startTs) / 1000 : Math.max(1, activeDuration));
    const finalElapsed = mode === 'practice' ? Math.max(1, actualElapsed) : Math.min(activeDuration, Math.max(0.5, actualElapsed));

    setElapsedSec(finalElapsed);
    setStatus('finished');

    const metrics = computeTypingMetrics(prompt, typedRef.current, finalElapsed, errorKeystrokesRef.current);
    const saved = recordTypingRun(progress, {
      mode: mode === 'daily' ? 'daily' : mode === 'practice' ? 'practice' : 'timed',
      durationSec: Math.round(finalElapsed),
      category: activeCategory,
      difficulty: activeDifficulty,
      grossWpm: metrics.grossWpm,
      netWpm: metrics.netWpm,
      cpm: metrics.cpm,
      accuracy: metrics.accuracy,
      correctChars: metrics.correctChars,
      incorrectChars: metrics.incorrectChars,
      errorCount: metrics.errorCount,
      score: metrics.score
    });
    setProgress(saved.next);
    setLastResult({
      entry: saved.saved,
      isNewPersonalBest: saved.isNewPersonalBest,
      newlyUnlockedBadges: saved.newlyUnlockedBadges,
      xpGained: saved.xpGained
    });

    if (soundEnabled) {
      playTypingSound(saved.isNewPersonalBest ? 'pb' : 'complete');
    }
  }, [activeCategory, activeDifficulty, activeDuration, mode, progress, prompt, soundEnabled]);

  // Accurate high-frequency timer using performance.now()
  useEffect(() => {
    if (status !== 'running') return;
    const tick = setInterval(() => {
      if (!startTimeRef.current) return;
      const elapsed = (performance.now() - startTimeRef.current) / 1000;
      if (mode !== 'practice' && elapsed >= activeDuration) {
        completeTest(activeDuration);
      } else {
        setElapsedSec(elapsed);
      }
    }, 100);
    return () => clearInterval(tick);
  }, [status, mode, activeDuration, completeTest]);

  // Smooth auto-scroll keeping active cursor comfortably inside the viewport
  useEffect(() => {
    const box = textBoxRef.current;
    const caret = activeCharRef.current;
    if (!box || !caret) return;
    const caretTop = caret.offsetTop;
    const targetScroll = Math.max(0, caretTop - box.clientHeight * 0.38);
    if (Math.abs(box.scrollTop - targetScroll) > 18) {
      box.scrollTo({ top: targetScroll, behavior: 'smooth' });
    }
  }, [typed.length]);

  // Extend prompt seamlessly in Practice mode or fast typing when nearing the end
  useEffect(() => {
    if (status !== 'running') return;
    if (typed.length > prompt.length - 45) {
      if (mode === 'practice' || mode === 'timed') {
        const extra = generateTypingPrompt(activeCategory, activeDifficulty, 45);
        setPrompt((prev) => `${prev} ${extra}`);
      }
    }
  }, [typed.length, prompt.length, status, mode, activeCategory, activeDifficulty]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (status === 'finished' || mode === 'history') return;
    const rawVal = e.target.value.replace(/\r?\n/g, ' ');
    const prevVal = typedRef.current;

    if (status === 'idle' && rawVal.length > 0) {
      startTimeRef.current = performance.now();
      setStatus('running');
    }

    if (rawVal.length > prevVal.length) {
      const addedIdx = rawVal.length - 1;
      const isMatch = rawVal[addedIdx] === prompt[addedIdx];
      if (!isMatch) {
        errorKeystrokesRef.current += 1;
        setErrorKeystrokes(errorKeystrokesRef.current);
      }
      if (soundEnabled) playTypingSound(isMatch ? 'key' : 'error');
    }

    const capped = rawVal.slice(0, prompt.length);
    setTyped(capped);
    typedRef.current = capped;

    // Daily challenge completes cleanly when full prompt is finished
    if (mode === 'daily' && capped.length >= prompt.length) {
      completeTest();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      resetTest();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (status === 'running' && mode === 'practice' && typed.length > 0) {
        completeTest();
      } else {
        resetTest();
      }
    }
  };

  const liveMetrics = useMemo(
    () => computeTypingMetrics(prompt, typed, status === 'idle' ? 0 : elapsedSec, errorKeystrokes),
    [prompt, typed, elapsedSec, status, errorKeystrokes]
  );

  const remainingSec = mode === 'practice' ? null : Math.max(0, Math.ceil(activeDuration - elapsedSec));
  const summaryStats = useMemo(() => computeSummaryStats(progress.history), [progress.history]);
  const levelInfo = useMemo(() => getLevelFromXp(progress.xp), [progress.xp]);

  const practiceFeedback = useMemo(() => {
    if (!lastResult) return null;
    const { accuracy, netWpm, errorCount } = lastResult.entry;
    if (accuracy < 92) {
      return `Focus on precision next: your accuracy was ${accuracy}% with ${errorCount} error keystrokes. Slowing down by 10% will usually lift your Net WPM quickly.`;
    }
    if (netWpm < 35) {
      return 'Great control! Practice short Home Row and Common Word drills daily to build effortless muscle memory.';
    }
    if (netWpm < 60) {
      return 'Strong steady pace. Try reading two words ahead to reduce micro-pauses between words.';
    }
    return 'Excellent velocity and accuracy! Challenge yourself with Expert mode, Coding syntax, or Numbers & Symbols.';
  }, [lastResult]);

  const formatSummaryText = (entry: TypingHistoryEntry) =>
    [
      'TechVanta Typing Speed Test Summary',
      '===================================',
      `Date: ${new Date(entry.date).toLocaleString()}`,
      `Mode: ${entry.mode.toUpperCase()} (${entry.durationSec}s)`,
      `Category: ${entry.category} | Difficulty: ${entry.difficulty}`,
      `Net WPM: ${entry.netWpm}`,
      `Gross WPM: ${entry.grossWpm}`,
      `CPM: ${entry.cpm}`,
      `Accuracy: ${entry.accuracy}%`,
      `Correct Chars: ${entry.correctChars}`,
      `Incorrect Chars: ${entry.incorrectChars}`,
      `Total Error Keystrokes: ${entry.errorCount}`,
      `Performance Score: ${entry.score}`,
      `Personal Best: ${summaryStats.personalBest} WPM`
    ].join('\n');

  const handleCopySummary = async (entry: TypingHistoryEntry) => {
    try {
      await navigator.clipboard.writeText(formatSummaryText(entry));
      setCopiedResult(true);
      showNotice('Result copied to clipboard.');
      setTimeout(() => setCopiedResult(false), 1800);
    } catch {
      showNotice('Could not copy result.');
    }
  };

  const handleShareSummary = async (entry: TypingHistoryEntry) => {
    const shareText = `I scored ${entry.netWpm} Net WPM with ${entry.accuracy}% accuracy on the TechVanta Typing Speed Test!`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'TechVanta Typing Test', text: shareText });
        return;
      } catch { /* fall back to clipboard */ }
    }
    try {
      await navigator.clipboard.writeText(shareText);
      showNotice('Share text copied to clipboard.');
    } catch {
      showNotice('Sharing is unavailable on this browser.');
    }
  };

  const handleApplyCustomDuration = () => {
    const num = Math.max(10, Math.min(600, Math.round(Number(customDuration) || 60)));
    setDurationSec(num);
    setCustomDuration(String(num));
    setShowCustomInput(false);
    resetTest({ nextDur: num });
  };

  const handleClearHistory = () => {
    const empty: TypingStoredProgress = {
      history: [],
      unlockedBadges: [],
      dailyCompletedKeys: [],
      xp: 0,
      streakDays: 0,
      lastPracticeDay: null
    };
    saveTypingProgress(empty);
    setProgress(empty);
    setClearConfirm(false);
    showNotice('Typing history cleared.');
  };

  // Pre-render character array memoized for 60fps typing response
  const renderedChars = useMemo(() => {
    const len = prompt.length;
    const typedLen = typed.length;
    const nodes: React.ReactNode[] = new Array(len);
    for (let i = 0; i < len; i++) {
      const ch = prompt[i];
      if (i < typedLen) {
        const isCorrect = typed[i] === ch;
        nodes[i] = (
          <span key={i} className={isCorrect ? t.correctChar : t.wrongChar}>
            {ch}
          </span>
        );
      } else if (i === typedLen) {
        nodes[i] = (
          <span key={i} ref={activeCharRef} className={`${t.caret} px-[0.5px] rounded-[2px]`}>
            {ch}
          </span>
        );
      } else {
        nodes[i] = (
          <span key={i} className={t.pendingChar}>
            {ch}
          </span>
        );
      }
    }
    return nodes;
  }, [prompt, typed, t.correctChar, t.wrongChar, t.caret, t.pendingChar]);

  // Simple lightweight SVG chart for History
  const chartRuns = useMemo(
    () => progress.history.filter((h) => h.mode !== 'practice').slice(0, 20).reverse(),
    [progress.history]
  );

  return (
    <div className={`w-full rounded-3xl border p-4 sm:p-6 md:p-8 space-y-5 vault-fade-up ${t.shell}`}>
      {/* Header */}
      <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b ${t.border}`}>
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to TechVanta"
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${t.secondaryBtn}`}
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${t.subCard}`}>
            <Keyboard size={20} className={t.accentText} />
          </div>
          <div className="min-w-0">
            <h1 className={`text-lg sm:text-xl font-bold leading-tight truncate ${t.heading}`}>
              Typing Speed Test & Practice
            </h1>
            <p className={`text-xs truncate ${t.muted}`}>
              100% offline-ready · Instant local stats · No signup required
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold tabular-nums inline-flex items-center gap-1.5 ${t.card}`} title="Personal Best Net WPM">
            <Trophy size={13} className={isMono ? '' : 'text-amber-500'} />
            <span>PB {summaryStats.personalBest} WPM</span>
          </span>
          <span className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold tabular-nums inline-flex items-center gap-1.5 ${t.card}`} title="Daily practice streak">
            <Flame size={13} className={isMono ? '' : 'text-rose-500'} />
            <span>{progress.streakDays}d streak</span>
          </span>
          <span className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold tabular-nums inline-flex items-center gap-1.5 ${t.card}`} title={`Level ${levelInfo.level} (${levelInfo.currentXp}/${levelInfo.nextLevelXp} XP)`}>
            <Zap size={13} className={t.accentText} />
            <span>Lv.{levelInfo.level}</span>
          </span>
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            aria-label={soundEnabled ? 'Mute typing sounds' : 'Enable typing sounds'}
            title={soundEnabled ? 'Sound On' : 'Sound Off'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${t.secondaryBtn}`}
          >
            {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
        </div>
      </div>

      {toast && (
        <div className={`px-3.5 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-2 ${t.card}`}>
          <CheckCircle2 size={14} className={t.accentText} />
          <span>{toast}</span>
        </div>
      )}

      {/* Mode Tabs */}
      <div className="overflow-x-auto no-scrollbar">
        <div className={`inline-flex items-center gap-1 p-1 rounded-xl border min-w-max ${t.subCard}`}>
          {([
            { id: 'timed', label: 'Speed Test', icon: Clock },
            { id: 'practice', label: 'Practice Mode', icon: BookOpen },
            { id: 'daily', label: dailyAlreadyDone ? 'Daily Challenge ✓' : 'Daily Challenge', icon: Sparkles },
            { id: 'history', label: `History & Badges (${progress.history.length})`, icon: BarChart3 }
          ] as Array<{ id: TestMode; label: string; icon: React.ComponentType<{ size?: number }> }>).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMode(id);
                if (id !== 'history') {
                  resetTest({ nextMode: id });
                }
              }}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                mode === id ? t.chipActive : t.muted
              }`}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {mode !== 'history' ? (
        <>
          {/* Config Toolbar */}
          <div className={`rounded-2xl border p-3.5 sm:p-4 space-y-3 ${t.card}`}>
            {mode === 'timed' && (
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`text-[11px] font-semibold uppercase tracking-wider mr-1 ${t.subtle}`}>Time</span>
                  {DURATION_PRESETS.map((d) => (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => {
                        setDurationSec(d.value);
                        setShowCustomInput(false);
                        resetTest({ nextDur: d.value });
                      }}
                      className={`h-8 px-2.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        !showCustomInput && durationSec === d.value ? t.chipActive : t.chipIdle
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                  {showCustomInput ? (
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        min={10}
                        max={600}
                        value={customDuration}
                        onChange={(e) => setCustomDuration(e.target.value)}
                        className={`w-16 h-8 rounded-lg border px-2 text-xs tabular-nums outline-none ${t.input}`}
                        aria-label="Custom duration in seconds"
                      />
                      <button
                        type="button"
                        onClick={handleApplyCustomDuration}
                        className={`h-8 px-2.5 rounded-lg text-xs font-semibold cursor-pointer ${t.primaryBtn}`}
                      >
                        Set
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCustomInput(true)}
                      className={`h-8 px-2.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        !DURATION_PRESETS.some((d) => d.value === durationSec) ? t.chipActive : t.chipIdle
                      }`}
                    >
                      {!DURATION_PRESETS.some((d) => d.value === durationSec) ? `${durationSec}s` : 'Custom'}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`text-[11px] font-semibold uppercase tracking-wider mr-1 ${t.subtle}`}>Level</span>
                  {DIFFICULTIES.map((df) => (
                    <button
                      key={df.id}
                      type="button"
                      onClick={() => {
                        setDifficulty(df.id);
                        resetTest({ nextDiff: df.id });
                      }}
                      className={`h-8 px-2.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        difficulty === df.id ? t.chipActive : t.chipIdle
                      }`}
                    >
                      {df.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mode === 'timed' && (
              <div className={`flex flex-wrap items-center gap-1.5 pt-2.5 border-t ${t.border}`}>
                <span className={`text-[11px] font-semibold uppercase tracking-wider mr-1 ${t.subtle}`}>Topic</span>
                {TYPING_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    title={cat.description}
                    onClick={() => {
                      setCategory(cat.id);
                      resetTest({ nextCat: cat.id });
                    }}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                      category === cat.id ? t.chipActive : t.chipIdle
                    }`}
                  >
                    {cat.shortLabel}
                  </button>
                ))}
              </div>
            )}

            {mode === 'practice' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {PRACTICE_DRILLS.map((drill) => (
                    <button
                      key={drill.id}
                      type="button"
                      onClick={() => {
                        setActiveDrill(drill.id);
                        resetTest({ nextDrill: drill.id });
                      }}
                      className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        activeDrill === drill.id ? t.chipActive : t.chipIdle
                      }`}
                    >
                      {drill.label}
                    </button>
                  ))}
                </div>
                {(() => {
                  const dr = PRACTICE_DRILLS.find((x) => x.id === activeDrill);
                  return dr ? (
                    <p className={`text-xs ${t.muted}`}>
                      <strong>Focus:</strong> {dr.focus} — {dr.tip}
                    </p>
                  ) : null;
                })()}
              </div>
            )}

            {mode === 'daily' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className={`font-bold ${t.heading}`}>Daily Challenge · {dailyChallenge.dateKey}</span>
                  <span className={`ml-2 ${t.muted}`}>
                    {TYPING_CATEGORIES.find((c) => c.id === dailyChallenge.category)?.label} · {dailyChallenge.difficulty} · {dailyChallenge.durationSec}s
                  </span>
                </div>
                <span className={`font-semibold ${t.accentText}`}>
                  Target: {dailyChallenge.goalWpm} WPM & {dailyChallenge.goalAcc}% accuracy
                </span>
              </div>
            )}
          </div>

          {/* Live Telemetry Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {[
              { label: 'Net WPM', value: String(liveMetrics.netWpm), highlight: true },
              { label: 'Gross WPM', value: String(liveMetrics.grossWpm) },
              { label: 'CPM', value: String(liveMetrics.cpm) },
              { label: 'Accuracy', value: `${liveMetrics.accuracy}%` },
              { label: 'Correct', value: String(liveMetrics.correctChars) },
              { label: 'Errors', value: String(liveMetrics.incorrectChars) },
              { label: 'Words', value: String(liveMetrics.wordsTyped) },
              { label: mode === 'practice' ? 'Elapsed' : 'Time Left', value: mode === 'practice' ? `${Math.floor(elapsedSec)}s` : `${remainingSec ?? activeDuration}s`, timer: true }
            ].map((stat) => (
              <div key={stat.label} className={`rounded-xl border px-3 py-2.5 text-center ${t.card}`}>
                <div className={`text-[10px] font-semibold uppercase tracking-wide ${t.subtle}`}>{stat.label}</div>
                <div
                  className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                    stat.timer && remainingSec !== null && remainingSec <= 10 && status === 'running'
                      ? isMono ? 'underline' : 'text-rose-500'
                      : stat.highlight
                        ? t.accentText
                        : t.heading
                  }`}
                >
                  {stat.value}
                </div>
              </div>
            ))}
          </div>

          {/* Typing Arena OR Results */}
          {status !== 'finished' ? (
            <div className={`rounded-2xl border p-4 sm:p-6 space-y-4 relative ${t.card}`} onClick={focusInput}>
              {/* Progress Bar */}
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${t.subCard}`}>
                <div
                  className={`h-full transition-all duration-150 ${isMono ? 'bg-white' : isLight ? 'bg-brand' : 'bg-sky-400'}`}
                  style={{
                    width: `${
                      mode === 'practice'
                        ? Math.min(100, (typed.length / Math.max(1, prompt.length)) * 100)
                        : Math.min(100, (elapsedSec / Math.max(1, activeDuration)) * 100)
                    }%`
                  }}
                />
              </div>

              {/* Hidden responsive textarea capturing desktop + mobile keyboard cleanly */}
              <textarea
                ref={hiddenInputRef}
                value={typed}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                aria-label="Typing input area"
                className="sr-only"
              />

              {/* Highlighted Prompt Box */}
              <div
                ref={textBoxRef}
                className={`relative rounded-xl border p-4 sm:p-6 max-h-56 sm:max-h-64 overflow-y-auto select-none font-mono text-base sm:text-xl leading-relaxed tracking-wide whitespace-pre-wrap break-words cursor-text ${t.subCard}`}
              >
                {renderedChars}
                {!isFocused && status === 'idle' && (
                  <div className={`mt-4 text-xs font-sans font-medium ${t.accentText}`}>
                    Click or tap here and start typing to begin automatically.
                  </div>
                )}
              </div>

              {/* Action Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className={`text-xs ${t.muted}`}>
                  {status === 'idle'
                    ? 'Start typing any character to begin the timer. Press Tab to restart.'
                    : mode === 'practice'
                      ? 'Unlimited practice active. Tap Finish Session anytime to save stats.'
                      : 'Keep going! Test completes automatically when the timer reaches 0.'}
                </div>
                <div className="flex items-center gap-2">
                  {mode === 'practice' && status === 'running' && typed.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); completeTest(); }}
                      className={`h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${t.primaryBtn}`}
                    >
                      <Check size={14} /> Finish Session
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); resetTest(); }}
                    className={`h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${t.secondaryBtn}`}
                  >
                    <RotateCcw size={14} /> Restart
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setShowFormula((f) => !f); }}
                    className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${t.secondaryBtn}`}
                  >
                    <Info size={14} /> Formulas
                  </button>
                </div>
              </div>
            </div>
          ) : lastResult ? (
            /* Results Screen */
            <div className={`rounded-2xl border p-5 sm:p-7 space-y-5 vault-fade-up ${t.card}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className={`text-xl font-bold ${t.heading}`}>Test Complete</h2>
                    {lastResult.isNewPersonalBest && (
                      <span className={`px-2.5 py-0.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 ${t.primaryBtn}`}>
                        <Trophy size={12} /> New Personal Best!
                      </span>
                    )}
                  </div>
                  <p className={`text-xs mt-1 ${t.muted}`}>
                    +{lastResult.xpGained} XP earned · Saved locally on this device
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopySummary(lastResult.entry)}
                    className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${t.secondaryBtn}`}
                  >
                    {copiedResult ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedResult ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile(`techvanta-typing-${Date.now()}.txt`, formatSummaryText(lastResult.entry))}
                    className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${t.secondaryBtn}`}
                  >
                    <Download size={14} /> Report
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShareSummary(lastResult.entry)}
                    className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${t.secondaryBtn}`}
                  >
                    <Share2 size={14} /> Share
                  </button>
                  <button
                    type="button"
                    onClick={() => resetTest()}
                    className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${t.primaryBtn}`}
                  >
                    <Play size={14} /> Try Again
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Net WPM', value: String(lastResult.entry.netWpm), sub: `Gross: ${lastResult.entry.grossWpm}`, accent: true },
                  { label: 'Accuracy', value: `${lastResult.entry.accuracy}%`, sub: `${lastResult.entry.correctChars} ok / ${lastResult.entry.incorrectChars} err` },
                  { label: 'CPM', value: String(lastResult.entry.cpm), sub: `${lastResult.entry.durationSec}s duration` },
                  { label: 'Score', value: String(lastResult.entry.score), sub: `Personal Best: ${summaryStats.personalBest}` }
                ].map((s) => (
                  <div key={s.label} className={`rounded-xl border p-4 ${t.subCard}`}>
                    <div className={`text-[11px] font-semibold uppercase ${t.subtle}`}>{s.label}</div>
                    <div className={`text-3xl font-extrabold font-mono tabular-nums mt-1 ${s.accent ? t.accentText : t.heading}`}>
                      {s.value}
                    </div>
                    <div className={`text-[11px] mt-1 ${t.muted}`}>{s.sub}</div>
                  </div>
                ))}
              </div>

              {practiceFeedback && (
                <div className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${t.subCard} ${t.muted}`}>
                  <Target size={15} className={`shrink-0 mt-0.5 ${t.accentText}`} />
                  <span><strong className={t.heading}>Coach Feedback:</strong> {practiceFeedback}</span>
                </div>
              )}

              {lastResult.newlyUnlockedBadges.length > 0 && (
                <div className={`rounded-xl border p-3.5 flex flex-wrap items-center gap-2 ${t.subCard}`}>
                  <Award size={15} className={t.accentText} />
                  <span className={`text-xs font-semibold ${t.heading}`}>Unlocked Badges:</span>
                  {lastResult.newlyUnlockedBadges.map((id) => {
                    const b = TYPING_BADGES.find((x) => x.id === id);
                    return (
                      <span key={id} className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${t.primaryBtn}`}>
                        {b?.name || id}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {/* Formula Reference */}
          {showFormula && (
            <div className={`rounded-2xl border p-4 text-xs space-y-1.5 ${t.card} ${t.muted}`}>
              <div className={`font-bold ${t.heading}`}>Standard Typing Calculation Formulas</div>
              <p><strong>Gross WPM</strong> = (Total Typed Characters ÷ 5) ÷ Elapsed Minutes</p>
              <p><strong>Net WPM</strong> = max(0, ((Total Typed Characters − Uncorrected Errors) ÷ 5) ÷ Elapsed Minutes)</p>
              <p><strong>CPM</strong> = Total Typed Characters ÷ Elapsed Minutes</p>
              <p><strong>Accuracy (%)</strong> = (Correct Characters ÷ Total Typed Characters) × 100</p>
              <p><strong>Score</strong> = Net WPM × (Accuracy ÷ 100)² × 10 — rewards both steady velocity and clean accuracy.</p>
            </div>
          )}
        </>
      ) : (
        /* History, Progress Chart & Badges */
        <div className="space-y-5">
          {/* Summary Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { label: 'Personal Best', value: `${summaryStats.personalBest} WPM`, sub: `Best Acc: ${summaryStats.bestAcc}%` },
              { label: 'Today', value: `${summaryStats.todayAvgWpm} WPM`, sub: `${summaryStats.todayCount} test(s)` },
              { label: 'Last 7 Days', value: `${summaryStats.weekAvgWpm} WPM`, sub: `${summaryStats.weekCount} test(s) · ${summaryStats.weekAvgAcc}%` },
              { label: 'Improvement', value: `${summaryStats.improvementPct >= 0 ? '+' : ''}${summaryStats.improvementPct}%`, sub: summaryStats.timedRuns >= 4 ? 'Latest 3 vs First 3' : 'Need 4+ tests' },
              { label: `Level ${levelInfo.level}`, value: `${levelInfo.pct}%`, sub: `${levelInfo.currentXp} / ${levelInfo.nextLevelXp} XP` }
            ].map((item) => (
              <div key={item.label} className={`rounded-2xl border p-4 ${t.card}`}>
                <div className={`text-[11px] font-semibold uppercase ${t.subtle}`}>{item.label}</div>
                <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${t.heading}`}>{item.value}</div>
                <div className={`text-[11px] mt-0.5 ${t.muted}`}>{item.sub}</div>
              </div>
            ))}
          </div>

          {/* Lightweight SVG Progress Chart */}
          <div className={`rounded-2xl border p-5 space-y-3 ${t.card}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className={`text-sm font-bold ${t.heading}`}>Net WPM Progress (Recent {chartRuns.length} Timed Tests)</h2>
              <span className={`text-[11px] ${t.muted}`}>Local storage</span>
            </div>
            {chartRuns.length < 2 ? (
              <div className={`h-36 flex items-center justify-center text-xs rounded-xl border ${t.subCard} ${t.subtle}`}>
                Complete at least 2 timed tests to display your progress chart.
              </div>
            ) : (
              (() => {
                const W = 640;
                const H = 160;
                const pad = 20;
                const maxWpm = Math.max(20, ...chartRuns.map((r) => r.netWpm));
                const pts = chartRuns.map((r, i) => {
                  const x = pad + (i / Math.max(1, chartRuns.length - 1)) * (W - pad * 2);
                  const y = H - pad - (r.netWpm / maxWpm) * (H - pad * 2);
                  return { x, y, r };
                });
                const polyline = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                const stroke = isMono ? '#ffffff' : isLight ? '#E90005' : '#38BDF8';
                return (
                  <div className="w-full overflow-x-auto">
                    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40">
                      <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="currentColor" opacity="0.15" />
                      <line x1={pad} y1={pad} x2={W - pad} y2={pad} stroke="currentColor" opacity="0.1" strokeDasharray="4 4" />
                      <polyline fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" points={polyline} />
                      {pts.map((pt) => (
                        <circle key={pt.r.id} cx={pt.x} cy={pt.y} r="4" fill={stroke}>
                          <title>{`${pt.r.netWpm} WPM · ${pt.r.accuracy}% · ${pt.r.dayKey}`}</title>
                        </circle>
                      ))}
                      <text x={pad} y={14} fill="currentColor" opacity="0.5" fontSize="10">{maxWpm} WPM</text>
                    </svg>
                  </div>
                );
              })()
            )}
          </div>

          {/* Achievement Badges */}
          <div className={`rounded-2xl border p-5 space-y-3 ${t.card}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className={`text-sm font-bold ${t.heading}`}>Achievement Badges</h2>
              <span className={`text-xs font-semibold tabular-nums ${t.accentText}`}>
                {progress.unlockedBadges.length} / {TYPING_BADGES.length} unlocked
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {TYPING_BADGES.map((badge) => {
                const unlocked = progress.unlockedBadges.includes(badge.id);
                return (
                  <div
                    key={badge.id}
                    className={`rounded-xl border p-3 transition-opacity ${unlocked ? `${t.subCard} opacity-100` : `${t.subCard} opacity-50`}`}
                  >
                    <div className="flex items-center gap-2">
                      <Award size={15} className={unlocked ? t.accentText : t.subtle} />
                      <span className={`text-xs font-bold truncate ${t.heading}`}>{badge.name}</span>
                    </div>
                    <p className={`text-[11px] mt-1 leading-snug ${t.muted}`}>{badge.description}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Recent Runs Table */}
          <div className={`rounded-2xl border overflow-hidden ${t.card}`}>
            <div className={`px-5 py-3.5 border-b flex items-center justify-between gap-2 ${t.border}`}>
              <h2 className={`text-sm font-bold ${t.heading}`}>Recent Test History</h2>
              {progress.history.length > 0 && (
                clearConfirm ? (
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setClearConfirm(false)} className={`h-7 px-2.5 rounded-lg text-[11px] font-medium cursor-pointer ${t.secondaryBtn}`}>Cancel</button>
                    <button type="button" onClick={handleClearHistory} className="h-7 px-2.5 rounded-lg text-[11px] font-semibold bg-rose-600 text-white cursor-pointer">Confirm Clear</button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setClearConfirm(true)} className={`h-7 px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${t.secondaryBtn}`}>
                    <Trash2 size={12} /> Clear
                  </button>
                )
              )}
            </div>
            <div className="overflow-x-auto max-h-80">
              <table className="w-full min-w-[540px] text-left text-xs table-fixed">
                <thead className={`border-b ${t.border} ${t.subCard}`}>
                  <tr>
                    <th className="w-[24%] py-2.5 px-4 font-semibold">Date / Mode</th>
                    <th className="w-[24%] py-2.5 px-3 font-semibold">Category</th>
                    <th className="w-[14%] py-2.5 px-3 font-semibold">Net WPM</th>
                    <th className="w-[14%] py-2.5 px-3 font-semibold">Accuracy</th>
                    <th className="w-[12%] py-2.5 px-3 font-semibold">Duration</th>
                    <th className="w-[12%] py-2.5 px-4 font-semibold text-right">Score</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${t.border}`}>
                  {progress.history.length === 0 ? (
                    <tr>
                      <td colSpan={6} className={`py-8 text-center ${t.subtle}`}>No tests saved yet. Finish a test to record your progress!</td>
                    </tr>
                  ) : (
                    progress.history.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 px-4">
                          <div className={`font-semibold capitalize ${t.heading}`}>{row.mode}</div>
                          <div className={`text-[10px] ${t.subtle}`}>{row.dayKey}</div>
                        </td>
                        <td className={`py-2.5 px-3 truncate capitalize ${t.muted}`}>{row.category.replace('_', ' ')}</td>
                        <td className={`py-2.5 px-3 font-mono font-bold tabular-nums ${t.accentText}`}>{row.netWpm}</td>
                        <td className={`py-2.5 px-3 font-mono tabular-nums ${t.muted}`}>{row.accuracy}%</td>
                        <td className={`py-2.5 px-3 tabular-nums ${t.muted}`}>{row.durationSec}s</td>
                        <td className={`py-2.5 px-4 text-right font-mono tabular-nums ${t.heading}`}>{row.score}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TypingSpeedTest;
