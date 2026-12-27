import { TypingCategory, TypingDifficulty, getTodayKey } from './typingData';

export interface TypingMetrics {
  elapsedSec: number;
  totalTyped: number;
  correctChars: number;
  incorrectChars: number;
  uncorrectedErrors: number;
  errorCount: number;
  wordsTyped: number;
  grossWpm: number;
  netWpm: number;
  cpm: number;
  accuracy: number;
  score: number;
}

export interface TypingHistoryEntry {
  id: string;
  date: string; // ISO
  dayKey: string; // YYYY-MM-DD
  mode: 'timed' | 'practice' | 'daily';
  durationSec: number;
  category: TypingCategory;
  difficulty: TypingDifficulty;
  grossWpm: number;
  netWpm: number;
  cpm: number;
  accuracy: number;
  correctChars: number;
  incorrectChars: number;
  errorCount: number;
  score: number;
}

export interface TypingStoredProgress {
  history: TypingHistoryEntry[];
  unlockedBadges: string[];
  dailyCompletedKeys: string[];
  xp: number;
  streakDays: number;
  lastPracticeDay: string | null;
}

const STORAGE_KEY = 'tv_typing_progress_v1';
const MAX_HISTORY = 120;

/**
 * Standard Typing Test Formulas:
 * - Gross WPM = (totalTypedChars / 5) / elapsedMinutes
 * - Net WPM   = max(0, ((totalTypedChars - uncorrectedErrors) / 5) / elapsedMinutes)
 * - CPM       = totalTypedChars / elapsedMinutes
 * - Accuracy  = (correctChars / totalTypedChars) * 100
 * - Score     = round(netWpm * (accuracy / 100)^2 * 10)
 */
export function computeTypingMetrics(
  prompt: string,
  typed: string,
  elapsedSec: number,
  totalErrorKeystrokes: number
): TypingMetrics {
  const safeElapsed = Math.max(0.25, elapsedSec);
  const minutes = safeElapsed / 60;
  const totalTyped = typed.length;

  let correctChars = 0;
  let uncorrectedErrors = 0;
  for (let i = 0; i < totalTyped; i++) {
    if (typed[i] === prompt[i]) correctChars += 1;
    else uncorrectedErrors += 1;
  }

  const trimmed = typed.trim();
  const wordsTyped = trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
  const grossWpm = totalTyped === 0 ? 0 : Math.max(0, Math.round((totalTyped / 5) / minutes));
  const netWpm = totalTyped === 0 ? 0 : Math.max(0, Math.round(((totalTyped - uncorrectedErrors) / 5) / minutes));
  const cpm = totalTyped === 0 ? 0 : Math.max(0, Math.round(totalTyped / minutes));
  const accuracy = totalTyped === 0 ? 100 : Math.max(0, Math.min(100, Math.round((correctChars / totalTyped) * 1000) / 10));
  const score = Math.round(netWpm * Math.pow(accuracy / 100, 2) * 10);

  return {
    elapsedSec: safeElapsed,
    totalTyped,
    correctChars,
    incorrectChars: uncorrectedErrors,
    uncorrectedErrors,
    errorCount: Math.max(uncorrectedErrors, totalErrorKeystrokes),
    wordsTyped,
    grossWpm,
    netWpm,
    cpm,
    accuracy,
    score
  };
}

export function loadTypingProgress(): TypingStoredProgress {
  const empty: TypingStoredProgress = {
    history: [],
    unlockedBadges: [],
    dailyCompletedKeys: [],
    xp: 0,
    streakDays: 0,
    lastPracticeDay: null
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [],
      unlockedBadges: Array.isArray(parsed.unlockedBadges) ? parsed.unlockedBadges : [],
      dailyCompletedKeys: Array.isArray(parsed.dailyCompletedKeys) ? parsed.dailyCompletedKeys.slice(-60) : [],
      xp: Number.isFinite(Number(parsed.xp)) ? Math.max(0, Number(parsed.xp)) : 0,
      streakDays: Number.isFinite(Number(parsed.streakDays)) ? Math.max(0, Number(parsed.streakDays)) : 0,
      lastPracticeDay: typeof parsed.lastPracticeDay === 'string' ? parsed.lastPracticeDay : null
    };
  } catch {
    return empty;
  }
}

export function saveTypingProgress(progress: TypingStoredProgress): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ...progress,
      history: progress.history.slice(0, MAX_HISTORY)
    }));
  } catch {
    // storage full or unavailable
  }
}

function getYesterdayKey(todayKey: string): string {
  const [y, m, d] = todayKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) - 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function getLevelFromXp(xp: number): { level: number; currentXp: number; nextLevelXp: number; pct: number } {
  // Progressive leveling: level n needs 250 * n XP per step
  let level = 1;
  let remaining = Math.max(0, Math.floor(xp));
  while (remaining >= level * 250) {
    remaining -= level * 250;
    level += 1;
  }
  const needed = level * 250;
  return {
    level,
    currentXp: remaining,
    nextLevelXp: needed,
    pct: Math.min(100, Math.round((remaining / needed) * 100))
  };
}

export function recordTypingRun(
  prev: TypingStoredProgress,
  entry: Omit<TypingHistoryEntry, 'id' | 'date' | 'dayKey'>
): {
  next: TypingStoredProgress;
  saved: TypingHistoryEntry;
  isNewPersonalBest: boolean;
  newlyUnlockedBadges: string[];
  xpGained: number;
} {
  const todayKey = getTodayKey();
  const yesterdayKey = getYesterdayKey(todayKey);

  const saved: TypingHistoryEntry = {
    ...entry,
    id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    date: new Date().toISOString(),
    dayKey: todayKey
  };

  const prevBestWpm = prev.history
    .filter((h) => h.mode !== 'practice')
    .reduce((max, h) => Math.max(max, h.netWpm), 0);

  const isNewPersonalBest = entry.mode !== 'practice' && entry.netWpm > 0 && entry.netWpm > prevBestWpm;

  let streakDays = prev.streakDays;
  if (prev.lastPracticeDay === todayKey) {
    streakDays = Math.max(1, prev.streakDays);
  } else if (prev.lastPracticeDay === yesterdayKey) {
    streakDays = prev.streakDays + 1;
  } else {
    streakDays = 1;
  }

  const dailyCompletedKeys =
    entry.mode === 'daily' && !prev.dailyCompletedKeys.includes(todayKey)
      ? [...prev.dailyCompletedKeys, todayKey]
      : prev.dailyCompletedKeys;

  const xpGained = Math.max(
    15,
    Math.round(entry.netWpm * 1.4 + entry.accuracy * 0.5 + (entry.durationSec / 15) * 10 + (entry.mode === 'daily' ? 60 : 0))
  );

  const badgeSet = new Set(prev.unlockedBadges);
  const newlyUnlockedBadges: string[] = [];
  const unlock = (id: string) => {
    if (!badgeSet.has(id)) {
      badgeSet.add(id);
      newlyUnlockedBadges.push(id);
    }
  };

  if (entry.mode !== 'practice') {
    unlock('first_test');
    if (entry.netWpm >= 40) unlock('speed_40');
    if (entry.netWpm >= 60) unlock('speed_60');
    if (entry.netWpm >= 80) unlock('speed_80');
    if (entry.netWpm >= 100) unlock('speed_100');
    if (entry.accuracy >= 98) unlock('acc_98');
    if (entry.accuracy >= 100 && entry.correctChars >= 40) unlock('acc_100');
    if (entry.durationSec >= 120) unlock('marathon');
    if (entry.category === 'coding' && entry.accuracy >= 92) unlock('coder_ready');
  }
  if (entry.mode === 'daily') unlock('daily_champ');
  if (streakDays >= 3) unlock('streak_3');
  if (streakDays >= 7) unlock('streak_7');

  const next: TypingStoredProgress = {
    history: [saved, ...prev.history].slice(0, MAX_HISTORY),
    unlockedBadges: Array.from(badgeSet),
    dailyCompletedKeys,
    xp: prev.xp + xpGained,
    streakDays,
    lastPracticeDay: todayKey
  };
  saveTypingProgress(next);

  return { next, saved, isNewPersonalBest, newlyUnlockedBadges, xpGained };
}

export function computeSummaryStats(history: TypingHistoryEntry[]) {
  const timed = history.filter((h) => h.mode !== 'practice');
  const todayKey = getTodayKey();
  const weekAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;

  const todayRuns = timed.filter((h) => h.dayKey === todayKey);
  const weekRuns = timed.filter((h) => new Date(h.date).getTime() >= weekAgoMs);

  const avg = (arr: TypingHistoryEntry[], key: 'netWpm' | 'accuracy') =>
    arr.length === 0 ? 0 : Math.round((arr.reduce((s, r) => s + r[key], 0) / arr.length) * 10) / 10;

  const personalBest = timed.reduce((m, r) => Math.max(m, r.netWpm), 0);
  const bestAcc = timed.reduce((m, r) => Math.max(m, r.accuracy), 0);

  // Improvement percentage: compare latest 3 timed runs vs earliest 3 timed runs (chronological)
  let improvementPct = 0;
  if (timed.length >= 4) {
    const recent3 = timed.slice(0, 3);
    const oldest3 = timed.slice(-3);
    const recentAvg = avg(recent3, 'netWpm');
    const oldAvg = avg(oldest3, 'netWpm');
    if (oldAvg > 0) {
      improvementPct = Math.round(((recentAvg - oldAvg) / oldAvg) * 1000) / 10;
    }
  }

  return {
    totalRuns: history.length,
    timedRuns: timed.length,
    personalBest,
    bestAcc,
    todayCount: todayRuns.length,
    todayAvgWpm: avg(todayRuns, 'netWpm'),
    weekCount: weekRuns.length,
    weekAvgWpm: avg(weekRuns, 'netWpm'),
    weekAvgAcc: avg(weekRuns, 'accuracy'),
    improvementPct
  };
}

// Lightweight Web Audio feedback (zero external audio files!)
let sharedAudioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function playTypingSound(kind: 'key' | 'error' | 'complete' | 'pb'): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'key') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.025);
      gain.gain.setValueAtTime(0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
      osc.start(now);
      osc.stop(now + 0.032);
    } else if (kind === 'error') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.linearRampToValueAtTime(120, now + 0.06);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.start(now);
      osc.stop(now + 0.075);
    } else if (kind === 'complete') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      osc.frequency.setValueAtTime(783.99, now + 0.16);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.start(now);
      osc.stop(now + 0.36);
    } else if (kind === 'pb') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.09);
      osc.frequency.setValueAtTime(783.99, now + 0.18);
      osc.frequency.setValueAtTime(1046.5, now + 0.27);
      gain.gain.setValueAtTime(0.085, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
      osc.start(now);
      osc.stop(now + 0.55);
    }
  } catch {
    // ignore audio errors
  }
}
