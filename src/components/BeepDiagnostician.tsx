import React, { useMemo, useState, useCallback } from 'react';
import {
  ArrowLeft,
  Volume2,
  Square,
  Search,
  X,
  Check,
  RotateCcw,
  Pause,
  ChevronDown,
  HelpCircle,
  SlidersHorizontal,
  AudioWaveform,
  Wrench,
  Undo2,
  Copy,
  Clock,
  Lightbulb,
  Cpu,
  Monitor,
  Laptop,
  Server,
  Tv,
  LayoutGrid,
  Activity,
  ShieldAlert,
  Terminal,
  Zap,
} from 'lucide-react';
import { BeepCodeInfo } from '../beepData';
import { LagFreeInput } from './LagFreeInputs';

export interface BeepDiagnosticianProps {
  currentTheme: 'light' | 'normal' | 'mono';
  beepDatabase: BeepCodeInfo[];
  filteredBeepKeys: BeepCodeInfo[];
  beepSearchQuery: string;
  setBeepSearchQuery: (q: string) => void;
  selectedBeepBrand: string;
  setSelectedBeepBrand: (b: string) => void;
  selectedBeepComponent: string;
  setSelectedBeepComponent: (c: string) => void;
  selectedBeepSeverity: string;
  setSelectedBeepSeverity: (s: string) => void;
  customSequence: ('S' | 'L' | 'P')[];
  setCustomSequence: React.Dispatch<React.SetStateAction<('S' | 'L' | 'P')[]>>;
  checkedSteps: Record<string, boolean>;
  setCheckedSteps: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  beepVisibleCount: number;
  setBeepVisibleCount: React.Dispatch<React.SetStateAction<number>>;
  activePlayingId: string | null;
  playBeepPattern: (itemId: string, beats: ('S' | 'L' | 'P')[], freqHz?: number) => void;
  onBackToServices: () => void;
  onBookDiagnostics?: (item: BeepCodeInfo) => void;
}

type DeviceFilter = 'all' | 'Desktop' | 'Laptop' | 'Workstation' | 'Server' | 'All-in-One' | 'Mac';

const DEVICE_OPTIONS: Array<{
  id: DeviceFilter;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = [
  { id: 'all', label: 'All Devices', icon: LayoutGrid },
  { id: 'Desktop', label: 'Desktop', icon: Monitor },
  { id: 'Laptop', label: 'Laptop', icon: Laptop },
  { id: 'Workstation', label: 'Workstation', icon: Cpu },
  { id: 'Server', label: 'Server', icon: Server },
  { id: 'All-in-One', label: 'All-in-One', icon: Tv },
  { id: 'Mac', label: 'Mac / Apple', icon: Activity },
];

const BRAND_OPTIONS = [
  { id: 'all', label: 'All Manufacturers' },
  { id: 'ami bios', label: 'AMI BIOS' },
  { id: 'award bios', label: 'Award BIOS' },
  { id: 'phoenix bios', label: 'Phoenix BIOS' },
  { id: 'dell', label: 'Dell / Alienware' },
  { id: 'hp', label: 'HP / Compaq' },
  { id: 'lenovo', label: 'Lenovo / ThinkPad' },
  { id: 'asus / gigabyte / msi', label: 'ASUS / Gigabyte / MSI / ASRock' },
  { id: 'apple / mac', label: 'Apple / Mac' },
  { id: 'acer', label: 'Acer' },
  { id: 'toshiba / sony / samsung', label: 'Toshiba / Sony / Samsung' },
  { id: 'ibm / fujitsu', label: 'IBM / Fujitsu' },
  { id: 'intel / server', label: 'Intel / Supermicro' },
  { id: 'razer / framework / surface', label: 'Razer / Framework / Surface' },
] as const;

const COMPONENT_OPTIONS = [
  { id: 'all', label: 'All Subsystems' },
  { id: 'ram', label: 'RAM' },
  { id: 'cpu', label: 'CPU' },
  { id: 'gpu/video', label: 'GPU / Video' },
  { id: 'motherboard/chipset', label: 'Motherboard' },
  { id: 'bios/cmos', label: 'BIOS / CMOS' },
  { id: 'power supply', label: 'Power Supply' },
  { id: 'thermal', label: 'Thermal / Fan' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'display', label: 'Display / LCD' },
  { id: 'other', label: 'Normal / Other' },
] as const;

const SEVERITY_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'critical', label: 'Critical' },
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'low', label: 'Low' },
] as const;

const QUICK_PRESETS = [
  { label: '3 Short (RAM)', q: '3 short' },
  { label: '1L + 2S (GPU)', q: '1 long + 2 short' },
  { label: 'Mac SOS (3-3-3)', q: 'mac sos' },
  { label: 'Alienware / Dell LCD', q: '8 beeps' },
  { label: 'HP Win+B Recovery', q: 'win + b' },
  { label: 'ASRock 5 Short', q: 'asrock' },
  { label: 'Sony VAIO ASSIST', q: 'assist' },
  { label: 'Surface UEFI', q: 'surface' },
  { label: 'Server Overheat', q: 'overheat' },
] as const;

const PITCH_PRESETS = [
  { label: '520 Hz', hz: 520 },
  { label: '850 Hz', hz: 850 },
  { label: '1050 Hz', hz: 1050 },
] as const;

/** Builds an authentic oscilloscope square-wave path + duration & pulse summary. */
function buildSquareWaveData(beats: ('S' | 'L' | 'P')[]): {
  path: string;
  width: number;
  totalMs: number;
  shortCount: number;
  longCount: number;
} {
  const baseline = 36;
  const high = 9;
  let x = 10;
  let totalMs = 0;
  let shortCount = 0;
  let longCount = 0;
  let d = `M 0 ${baseline} L ${x} ${baseline}`;

  if (beats.length === 0) {
    return {
      path: `M 0 ${baseline} L 280 ${baseline}`,
      width: 280,
      totalMs: 0,
      shortCount: 0,
      longCount: 0,
    };
  }

  beats.forEach((beat, idx) => {
    if (beat === 'S') {
      shortCount += 1;
      const pulseW = 14;
      const gapW = 8;
      d += ` L ${x} ${high} L ${x + pulseW} ${high} L ${x + pulseW} ${baseline}`;
      x += pulseW;
      totalMs += 120;
      if (idx < beats.length - 1) {
        d += ` L ${x + gapW} ${baseline}`;
        x += gapW;
        totalMs += 60;
      }
    } else if (beat === 'L') {
      longCount += 1;
      const pulseW = 42;
      const gapW = 10;
      d += ` L ${x} ${high} L ${x + pulseW} ${high} L ${x + pulseW} ${baseline}`;
      x += pulseW;
      totalMs += 450;
      if (idx < beats.length - 1) {
        d += ` L ${x + gapW} ${baseline}`;
        x += gapW;
        totalMs += 100;
      }
    } else {
      const pauseW = 24;
      d += ` L ${x + pauseW} ${baseline}`;
      x += pauseW;
      totalMs += 250;
    }
  });

  const endX = Math.max(x + 12, 200);
  d += ` L ${endX} ${baseline}`;
  return { path: d, width: endX, totalMs, shortCount, longCount };
}

/** Builds a subtle reference carrier sine wave for dual-channel oscilloscope visuals. */
function buildSinePath(width: number, cy = 24, amp = 7, cycles = 6): string {
  const steps = 64;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * width;
    const y = cy + Math.sin((i / steps) * Math.PI * 2 * cycles) * amp;
    d += `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)} `;
  }
  return d.trim();
}

/** Safe, stateless multi-token keyword highlighter tuned for sci-fi dark glass. */
function renderHighlighted(text: string, rawSearch: string, isMono: boolean): React.ReactNode {
  const tokens = rawSearch
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .map((t) => t.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&'));
  if (tokens.length === 0) return text;
  const regex = new RegExp(`(${tokens.join('|')})`, 'gi');
  const lowerSet = new Set(
    rawSearch
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2)
  );
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    lowerSet.has(part.toLowerCase()) ? (
      <mark
        key={idx}
        className={`rounded px-1 font-semibold ${
          isMono
            ? 'bg-white text-zinc-950'
            : 'bg-cyan-400/25 text-cyan-200 border border-cyan-400/35'
        }`}
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function getSeverityMeta(severity: string, isMono: boolean) {
  if (isMono) {
    return {
      rail:
        severity === 'Critical'
          ? 'border-l-white'
          : severity === 'High'
            ? 'border-l-zinc-300'
            : severity === 'Medium'
              ? 'border-l-zinc-500'
              : 'border-l-zinc-700',
      badge: 'bg-white/10 text-white border-white/25',
      bar: 'bg-white',
      trace: '#ffffff',
    };
  }
  switch (severity) {
    case 'Critical':
      return {
        rail: 'border-l-rose-500',
        badge: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
        bar: 'bg-rose-500',
        trace: '#fb7185',
      };
    case 'High':
      return {
        rail: 'border-l-orange-400',
        badge: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
        bar: 'bg-orange-400',
        trace: '#fb923c',
      };
    case 'Medium':
      return {
        rail: 'border-l-amber-400',
        badge: 'bg-amber-500/15 text-amber-200 border-amber-500/35',
        bar: 'bg-amber-400',
        trace: '#fbbf24',
      };
    case 'Low':
      return {
        rail: 'border-l-emerald-400',
        badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
        bar: 'bg-emerald-400',
        trace: '#34d399',
      };
    default:
      return {
        rail: 'border-l-slate-500',
        badge: 'bg-slate-800 text-slate-300 border-slate-600',
        bar: 'bg-cyan-400',
        trace: '#22d3ee',
      };
  }
}

export const BeepDiagnostician: React.FC<BeepDiagnosticianProps> = React.memo(
  ({
    currentTheme,
    beepDatabase,
    filteredBeepKeys,
    beepSearchQuery,
    setBeepSearchQuery,
    selectedBeepBrand,
    setSelectedBeepBrand,
    selectedBeepComponent,
    setSelectedBeepComponent,
    selectedBeepSeverity,
    setSelectedBeepSeverity,
    customSequence,
    setCustomSequence,
    checkedSteps,
    setCheckedSteps,
    beepVisibleCount,
    setBeepVisibleCount,
    activePlayingId,
    playBeepPattern,
    onBackToServices,
    onBookDiagnostics,
  }) => {
    const [selectedDevice, setSelectedDevice] = useState<DeviceFilter>('all');
    const [pitchHz, setPitchHz] = useState<number>(850);
    const [copiedId, setCopiedId] = useState<string | null>(null);

    // Always render Beep Diagnostician as a sleek Sci-Fi Dark acoustic lab (with Mono support)
    const isMono = currentTheme === 'mono';

    const shellClass = isMono
      ? 'bg-zinc-950 border-zinc-800 text-zinc-100'
      : 'bg-[#040812] border-cyan-500/20 text-slate-100 shadow-2xl shadow-cyan-950/30';

    const panelClass = isMono
      ? 'bg-zinc-900/75 border-zinc-800 text-zinc-100'
      : 'bg-[#081020]/90 border-cyan-500/15 text-slate-100';

    const insetClass = isMono
      ? 'bg-zinc-950 border-zinc-800'
      : 'bg-[#040914] border-slate-800/90';

    const mutedText = isMono ? 'text-zinc-400' : 'text-slate-400';
    const subtleText = isMono ? 'text-zinc-500' : 'text-slate-500';
    const accentText = isMono ? 'text-white' : 'text-cyan-300';
    const activeScopeStroke = isMono ? '#ffffff' : activePlayingId ? '#34d399' : '#22d3ee';

    const primaryBtn = isMono
      ? 'bg-white text-zinc-950 hover:bg-zinc-200'
      : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400 shadow-md shadow-cyan-950/50';

    const activeFilterBtn = isMono
      ? 'bg-white text-zinc-950 border-white'
      : 'bg-cyan-500/20 text-cyan-200 border-cyan-400/70 shadow-xs shadow-cyan-500/20';

    const idleFilterBtn = isMono
      ? 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-500 hover:text-white'
      : 'bg-[#050B16] border-slate-800 text-slate-300 hover:border-cyan-500/40 hover:text-cyan-100';

    const hasActiveFilters =
      Boolean(beepSearchQuery.trim()) ||
      selectedBeepBrand !== 'all' ||
      selectedBeepComponent !== 'all' ||
      selectedBeepSeverity !== 'all' ||
      selectedDevice !== 'all' ||
      customSequence.length > 0;

    const handleResetAll = useCallback(() => {
      setBeepSearchQuery('');
      setSelectedBeepBrand('all');
      setSelectedBeepComponent('all');
      setSelectedBeepSeverity('all');
      setSelectedDevice('all');
      setCustomSequence([]);
    }, [
      setBeepSearchQuery,
      setSelectedBeepBrand,
      setSelectedBeepComponent,
      setSelectedBeepSeverity,
      setCustomSequence,
    ]);

    const handleCopyReport = useCallback(async (item: BeepCodeInfo) => {
      const lines = [
        'TechVanta BIOS Beep Diagnostic Report',
        '=====================================',
        `Manufacturer / Platform: ${item.biosBrand}`,
        `Pattern: ${item.pattern} (${item.patternDescription})`,
        `Tone Frequency: ${item.frequencyHz || 850} Hz`,
        `Severity: ${item.severity}`,
        `Affected Subsystem: ${item.affectedComponent}`,
      ];
      if (item.deviceTypes?.length) lines.push(`Devices: ${item.deviceTypes.join(', ')}`);
      if (item.ledOrIndicator) lines.push(`LED / Debug Indicator: ${item.ledOrIndicator}`);
      if (item.models) lines.push(`Models / Boards: ${item.models}`);
      if (item.recoveryShortcut) lines.push(`Recovery Shortcut: ${item.recoveryShortcut}`);
      lines.push('', `Likely Root Cause: ${item.possibleCause}`);
      if (item.technicalNote) lines.push('', `Technician Tip: ${item.technicalNote}`);
      lines.push('', 'Troubleshooting Checklist:');
      item.troubleshooting.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        setCopiedId(item.id);
        setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1800);
      } catch {
        /* ignore clipboard rejection */
      }
    }, []);

    const displayedMatches = useMemo(() => {
      if (selectedDevice === 'all') return filteredBeepKeys;
      return filteredBeepKeys.filter((item) => item.deviceTypes?.includes(selectedDevice));
    }, [filteredBeepKeys, selectedDevice]);

    const deviceCounts = useMemo(() => {
      const counts: Record<string, number> = { all: beepDatabase.length };
      for (const item of beepDatabase) {
        if (!item.deviceTypes) continue;
        for (const d of item.deviceTypes) {
          counts[d] = (counts[d] || 0) + 1;
        }
      }
      return counts;
    }, [beepDatabase]);

    const facetCounts = useMemo(() => {
      const brands: Record<string, number> = {};
      const components: Record<string, number> = {};
      const severities: Record<string, number> = {};

      const tokens = beepSearchQuery
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);

      for (const item of beepDatabase) {
        if (selectedDevice !== 'all' && !item.deviceTypes?.includes(selectedDevice)) continue;

        const bKey = item.biosBrand.toLowerCase();
        const cKey = item.affectedComponent.toLowerCase();
        const sKey = item.severity.toLowerCase();

        const haystack =
          tokens.length === 0
            ? ''
            : [
                item.pattern,
                item.patternDescription,
                item.biosBrand,
                item.affectedComponent,
                item.possibleCause,
                ...(item.deviceTypes || []),
                item.ledOrIndicator || '',
                item.models || '',
                item.technicalNote || '',
                item.recoveryShortcut || '',
              ]
                .join(' ')
                .toLowerCase();

        const matchesQuery = tokens.every((tok) => haystack.includes(tok));
        const matchesBrand =
          selectedBeepBrand === 'all' || bKey === selectedBeepBrand.toLowerCase();
        const matchesComp =
          selectedBeepComponent === 'all' || cKey === selectedBeepComponent.toLowerCase();
        const matchesSev =
          selectedBeepSeverity === 'all' || sKey === selectedBeepSeverity.toLowerCase();

        if (matchesComp && matchesSev && matchesQuery) {
          brands[bKey] = (brands[bKey] || 0) + 1;
        }
        if (matchesBrand && matchesSev && matchesQuery) {
          components[cKey] = (components[cKey] || 0) + 1;
        }
        if (matchesBrand && matchesComp && matchesQuery) {
          severities[sKey] = (severities[sKey] || 0) + 1;
        }
      }
      return { brands, components, severities };
    }, [
      beepDatabase,
      beepSearchQuery,
      selectedBeepBrand,
      selectedBeepComponent,
      selectedBeepSeverity,
      selectedDevice,
    ]);

    const customWave = useMemo(() => buildSquareWaveData(customSequence), [customSequence]);
    const heroSinePath = useMemo(() => buildSinePath(360, 44, 14, 7), []);
    const visibleItems = displayedMatches.slice(0, beepVisibleCount);
    const isCustomPlaying = activePlayingId === 'custom-built';
    const uniqueBrandCount = useMemo(
      () => new Set(beepDatabase.map((b) => b.biosBrand)).size,
      [beepDatabase]
    );

    return (
      <section
        aria-label="BIOS Beep Code Diagnostician"
        className={`relative w-full rounded-3xl border p-4 sm:p-6 lg:p-8 space-y-6 text-left overflow-hidden ${shellClass}`}
      >
        {/* Subtle Sci-Fi PCB Grid Background */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.06]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="scifi-beep-grid" width="36" height="36" patternUnits="userSpaceOnUse">
              <path
                d="M 36 0 L 0 0 0 36"
                fill="none"
                stroke={isMono ? '#a1a1aa' : '#22d3ee'}
                strokeWidth="0.6"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#scifi-beep-grid)" />
        </svg>

        {/* HERO DUAL-CHANNEL OSCILLOSCOPE COMMAND DECK */}
        <header
          className={`relative z-10 rounded-2xl border p-5 sm:p-7 lg:p-8 overflow-hidden ${
            isMono
              ? 'bg-zinc-900/90 border-zinc-700'
              : 'bg-gradient-to-br from-[#060E1E] via-[#09172E] to-[#050C1B] border-cyan-500/25'
          }`}
        >
          <div className="relative z-10 grid grid-cols-1 xl:grid-cols-12 gap-6 items-center">
            <div className="xl:col-span-7 space-y-4">
              <button
                type="button"
                onClick={onBackToServices}
                className="group inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-cyan-300 cursor-pointer transition-colors min-h-[38px]"
              >
                <ArrowLeft
                  size={16}
                  className="transition-transform duration-150 group-hover:-translate-x-0.5"
                />
                <span>Back to IT Services</span>
              </button>

              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight text-white text-balance">
                  BIOS Beep Code Diagnostician
                </h1>
                <p className="text-sm sm:text-base leading-relaxed text-slate-300 max-w-2xl">
                  Sci-fi acoustic diagnostics lab for every major PC, laptop, workstation, server, and Apple Mac manufacturer. Decode startup tones, LED blink sequences, recovery shortcuts, and step-by-step repair checks offline.
                </p>
              </div>

              {/* Telemetry Readout Strip */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <div className={`px-3.5 py-2 rounded-xl border ${insetClass}`}>
                  <span className={`text-base font-black font-mono tabular-nums ${accentText}`}>
                    {beepDatabase.length}
                  </span>
                  <span className="text-xs text-slate-300 ml-1.5">Diagnostic Profiles</span>
                </div>
                <div className={`px-3.5 py-2 rounded-xl border ${insetClass}`}>
                  <span className={`text-base font-black font-mono tabular-nums ${accentText}`}>
                    {uniqueBrandCount || 13}
                  </span>
                  <span className="text-xs text-slate-300 ml-1.5">OEM & BIOS Families</span>
                </div>
                <div className={`px-3.5 py-2 rounded-xl border ${insetClass}`}>
                  <span className={`text-base font-black font-mono tabular-nums ${accentText}`}>
                    6
                  </span>
                  <span className="text-xs text-slate-300 ml-1.5">Device Classes</span>
                </div>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 cursor-pointer transition-colors"
                  >
                    <RotateCcw size={14} />
                    <span>Reset Lab</span>
                  </button>
                )}
              </div>
            </div>

            {/* Dual-Channel Live Oscilloscope Glass Module */}
            <div className="xl:col-span-5">
              <div
                className={`relative rounded-2xl border p-4 overflow-hidden beep-crt-scanlines ${
                  isMono
                    ? 'bg-black border-zinc-700'
                    : 'bg-[#020610] border-cyan-500/35 shadow-inner shadow-cyan-950/60'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-mono mb-2">
                  <span className={accentText}>DUAL-CH OSCILLOSCOPE</span>
                  <span className="text-emerald-300 tabular-nums">
                    {activePlayingId ? 'SIGNAL ACTIVE' : `${pitchHz} Hz · STANDBY`}
                  </span>
                </div>

                <div className="relative rounded-xl border border-slate-800/90 bg-black/50 overflow-hidden">
                  <svg
                    viewBox="0 0 360 88"
                    className="w-full h-24 sm:h-28"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    {/* Graticule grid */}
                    <line x1="0" y1="22" x2="360" y2="22" stroke="#1e293b" strokeWidth="0.75" strokeDasharray="3 3" />
                    <line x1="0" y1="44" x2="360" y2="44" stroke="#334155" strokeWidth="0.9" />
                    <line x1="0" y1="66" x2="360" y2="66" stroke="#1e293b" strokeWidth="0.75" strokeDasharray="3 3" />
                    <line x1="90" y1="0" x2="90" y2="88" stroke="#1e293b" strokeWidth="0.75" strokeDasharray="3 3" />
                    <line x1="180" y1="0" x2="180" y2="88" stroke="#1e293b" strokeWidth="0.75" strokeDasharray="3 3" />
                    <line x1="270" y1="0" x2="270" y2="88" stroke="#1e293b" strokeWidth="0.75" strokeDasharray="3 3" />

                    {/* CH2 Reference Carrier Sine */}
                    <path
                      d={heroSinePath}
                      fill="none"
                      stroke={isMono ? '#71717a' : '#0284c7'}
                      strokeOpacity="0.45"
                      strokeWidth="1.5"
                    />

                    {/* CH1 POST Square-Wave Trace */}
                    <path
                      d="M 0 64 L 26 64 L 26 20 L 42 20 L 42 64 L 58 64 L 58 20 L 74 20 L 74 64 L 90 64 L 90 20 L 106 20 L 106 64 L 146 64 L 146 20 L 204 20 L 204 64 L 222 64 L 222 20 L 238 20 L 238 64 L 254 64 L 254 20 L 270 20 L 270 64 L 360 64"
                      fill="none"
                      stroke={activeScopeStroke}
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={activePlayingId ? 'beep-trace-flow' : ''}
                    />
                  </svg>

                  {/* Sweeping Playhead Beam when audio is playing */}
                  {activePlayingId && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 w-10 beep-scan-sweep bg-gradient-to-r from-transparent via-emerald-400/35 to-transparent"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mt-2">
                  <span>CH1: POST SQUARE WAVE</span>
                  <span>CH2: CARRIER REF</span>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* DEVICE CLASS SWITCHER */}
        <div className="relative z-10 overflow-x-auto no-scrollbar pb-0.5">
          <div className="inline-flex items-center gap-2 min-w-max">
            {DEVICE_OPTIONS.map(({ id, label, icon: Icon }) => {
              const count = deviceCounts[id] || 0;
              const active = selectedDevice === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSelectedDevice(id)}
                  className={`min-h-[42px] px-4 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
                    active ? activeFilterBtn : idleFilterBtn
                  }`}
                >
                  <Icon size={15} />
                  <span>{label}</span>
                  <span className="text-xs font-mono tabular-nums opacity-75">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* MAIN TWO-COLUMN SCI-FI WORKSPACE */}
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 xl:gap-8 items-start">
          {/* LEFT STICKY INSTRUMENT CONSOLE */}
          <aside className="lg:col-span-5 xl:col-span-4 space-y-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:pr-1">
            {/* Signal Generator / Sound Pattern Builder */}
            <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${panelClass}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <AudioWaveform size={20} className={accentText} />
                  <h2 className="text-base font-bold text-white">Signal Pattern Builder</h2>
                </div>
                <span className={`text-xs font-mono font-bold tabular-nums ${accentText}`}>
                  {pitchHz} Hz
                </span>
              </div>

              <p className={`text-xs sm:text-sm leading-relaxed ${mutedText}`}>
                Tap Short, Long, or Pause to build the beep cadence you hear. The scope renders your waveform and filters matching OEM codes live.
              </p>

              {/* Pitch Selector */}
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-bold uppercase tracking-wider ${subtleText}`}>
                  Tone Pitch
                </span>
                <div className={`inline-flex p-1 rounded-xl border ${insetClass}`}>
                  {PITCH_PRESETS.map((p) => (
                    <button
                      key={p.hz}
                      type="button"
                      onClick={() => setPitchHz(p.hz)}
                      className={`min-h-[32px] px-2.5 rounded-lg text-xs font-mono font-semibold cursor-pointer transition-colors ${
                        pitchHz === p.hz
                          ? isMono
                            ? 'bg-white text-black'
                            : 'bg-cyan-500 text-slate-950'
                          : mutedText
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Oscilloscope Screen */}
              <div
                className={`relative rounded-2xl border p-4 space-y-3 overflow-hidden beep-crt-scanlines ${
                  isMono ? 'bg-black border-zinc-700' : 'bg-[#020610] border-cyan-500/30'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>CH1 · SYNTH INPUT</span>
                  <span className="tabular-nums text-cyan-300">
                    {customWave.totalMs > 0 ? `${customWave.totalMs} ms` : 'IDLE'}
                  </span>
                </div>

                <div className="relative rounded-xl bg-black/60 border border-slate-800 px-2 py-2.5 overflow-x-auto no-scrollbar">
                  <svg
                    viewBox={`0 0 ${customWave.width} 44`}
                    className="w-full min-w-[220px] h-12"
                    preserveAspectRatio="xMinYMid meet"
                  >
                    <line
                      x1="0"
                      y1="36"
                      x2={customWave.width}
                      y2="36"
                      stroke="#1e293b"
                      strokeWidth="1"
                      strokeDasharray="4 4"
                    />
                    <line
                      x1="0"
                      y1="9"
                      x2={customWave.width}
                      y2="9"
                      stroke="#1e293b"
                      strokeWidth="1"
                      strokeDasharray="4 4"
                    />
                    <path
                      d={customWave.path}
                      fill="none"
                      stroke={activeScopeStroke}
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={isCustomPlaying ? 'beep-trace-flow' : ''}
                    />
                  </svg>
                  {isCustomPlaying && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 w-10 beep-scan-sweep bg-gradient-to-r from-transparent via-emerald-400/35 to-transparent"
                    />
                  )}
                </div>

                {/* Live Spectrum Bars */}
                <div className="flex items-end justify-center gap-1 h-6" aria-hidden="true">
                  {[0.35, 0.7, 0.45, 0.95, 0.6, 0.85, 0.4, 1, 0.65, 0.8, 0.5, 0.75].map((h, i) => (
                    <span
                      key={i}
                      style={{
                        height: `${Math.max(4, Math.round(h * 22))}px`,
                        animationDelay: `${i * 55}ms`,
                      }}
                      className={`w-1.5 rounded-full transition-colors ${
                        activePlayingId
                          ? isMono
                            ? 'bg-white beep-scope-bar-active'
                            : 'bg-emerald-400 beep-scope-bar-active'
                          : 'bg-slate-800'
                      }`}
                    />
                  ))}
                </div>

                {/* Beat Chips */}
                {customSequence.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center">
                    No beats logged — tap a hardware pad below.
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {customSequence.map((beat, idx) => (
                      <button
                        key={`${beat}-${idx}`}
                        type="button"
                        onClick={() => setCustomSequence((prev) => prev.filter((_, i) => i !== idx))}
                        title="Remove beat"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-bold border cursor-pointer transition-colors hover:border-rose-400 hover:text-rose-300 ${
                          beat === 'S'
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : beat === 'L'
                              ? isMono
                                ? 'bg-white/15 border-white/30 text-white'
                                : 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                              : 'bg-slate-800 border-slate-700 text-slate-300'
                        }`}
                      >
                        <span>{beat === 'S' ? 'S' : beat === 'L' ? 'L' : '·'}</span>
                        <X size={11} className="opacity-75" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Tactile Sound Generator Keys */}
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setCustomSequence((prev) => [...prev, 'S']);
                    playBeepPattern('quick-s', ['S'], pitchHz);
                  }}
                  className={`min-h-[78px] px-2 py-3 rounded-xl border flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors active:scale-[0.97] ${idleFilterBtn}`}
                >
                  <span className="w-3.5 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
                  <span className="text-sm font-bold text-white">Short</span>
                  <span className={`text-xs font-mono tabular-nums ${subtleText}`}>120 ms</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustomSequence((prev) => [...prev, 'L']);
                    playBeepPattern('quick-l', ['L'], pitchHz);
                  }}
                  className={`min-h-[78px] px-2 py-3 rounded-xl border flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors active:scale-[0.97] ${idleFilterBtn}`}
                >
                  <span
                    className={`w-10 h-2 rounded-full ${isMono ? 'bg-white' : 'bg-cyan-400'}`}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-bold text-white">Long</span>
                  <span className={`text-xs font-mono tabular-nums ${subtleText}`}>450 ms</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCustomSequence((prev) => [...prev, 'P'])}
                  className={`min-h-[78px] px-2 py-3 rounded-xl border flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors active:scale-[0.97] ${idleFilterBtn}`}
                >
                  <Pause size={16} className={mutedText} />
                  <span className="text-sm font-bold text-white">Pause</span>
                  <span className={`text-xs font-mono tabular-nums ${subtleText}`}>250 ms</span>
                </button>
              </div>

              {customSequence.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => playBeepPattern('custom-built', customSequence, pitchHz)}
                    disabled={activePlayingId !== null}
                    className={`flex-1 min-h-[44px] px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60 ${
                      isCustomPlaying ? 'bg-emerald-500 text-slate-950' : primaryBtn
                    }`}
                  >
                    {isCustomPlaying ? <Square size={15} /> : <Volume2 size={16} />}
                    <span>{isCustomPlaying ? 'Playing…' : 'Play Pattern'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomSequence((prev) => prev.slice(0, -1))}
                    aria-label="Undo last beat"
                    title="Undo last beat"
                    className={`min-h-[44px] w-11 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${idleFilterBtn}`}
                  >
                    <Undo2 size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomSequence([])}
                    className={`min-h-[44px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold border cursor-pointer transition-colors ${idleFilterBtn}`}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {/* MANUFACTURER & SUBSYSTEM FILTER MATRIX */}
            <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${panelClass}`}>
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={18} className={accentText} />
                <h2 className="text-base font-bold text-white">Filter Matrix</h2>
              </div>

              {/* Brand / Manufacturer */}
              <div className="space-y-2.5">
                <p className={`text-xs font-bold uppercase tracking-wider ${subtleText}`}>
                  PC & Laptop Manufacturer
                </p>
                <div className="flex flex-wrap gap-2">
                  {BRAND_OPTIONS.map((brand) => {
                    const count =
                      brand.id === 'all'
                        ? selectedDevice === 'all'
                          ? beepDatabase.length
                          : deviceCounts[selectedDevice] || 0
                        : facetCounts.brands[brand.id] || 0;
                    const active = selectedBeepBrand.toLowerCase() === brand.id;
                    const disabled = count === 0 && !active;
                    return (
                      <button
                        key={brand.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSelectedBeepBrand(brand.id)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium border flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                          active ? activeFilterBtn : idleFilterBtn
                        }`}
                      >
                        <span>{brand.label}</span>
                        <span className="text-xs font-mono tabular-nums opacity-75">{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Hardware Subsystem */}
              <div className="space-y-2.5">
                <p className={`text-xs font-bold uppercase tracking-wider ${subtleText}`}>
                  Hardware Subsystem
                </p>
                <div className="flex flex-wrap gap-2">
                  {COMPONENT_OPTIONS.map((comp) => {
                    const count =
                      comp.id === 'all'
                        ? selectedDevice === 'all'
                          ? beepDatabase.length
                          : deviceCounts[selectedDevice] || 0
                        : facetCounts.components[comp.id] || 0;
                    const active = selectedBeepComponent.toLowerCase() === comp.id;
                    const disabled = count === 0 && !active;
                    return (
                      <button
                        key={comp.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSelectedBeepComponent(comp.id)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium border flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                          active
                            ? 'bg-white text-slate-950 border-white'
                            : idleFilterBtn
                        }`}
                      >
                        <span>{comp.label}</span>
                        <span className="text-xs font-mono tabular-nums opacity-75">{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Severity */}
              <div className="space-y-2.5">
                <p className={`text-xs font-bold uppercase tracking-wider ${subtleText}`}>
                  Severity Level
                </p>
                <div className="flex flex-wrap gap-2">
                  {SEVERITY_OPTIONS.map((sev) => {
                    const count =
                      sev.id === 'all'
                        ? selectedDevice === 'all'
                          ? beepDatabase.length
                          : deviceCounts[selectedDevice] || 0
                        : facetCounts.severities[sev.id] || 0;
                    const active = selectedBeepSeverity.toLowerCase() === sev.id;
                    const disabled = count === 0 && !active;
                    const activeColor =
                      sev.id === 'critical'
                        ? 'bg-rose-600 text-white border-rose-500'
                        : sev.id === 'high'
                          ? 'bg-orange-600 text-white border-orange-500'
                          : sev.id === 'medium'
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : sev.id === 'low'
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                              : activeFilterBtn;
                    return (
                      <button
                        key={sev.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSelectedBeepSeverity(sev.id)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium border flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                          active ? activeColor : idleFilterBtn
                        }`}
                      >
                        <span>{sev.label}</span>
                        <span className="text-xs font-mono tabular-nums opacity-75">{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>

          {/* RIGHT DIAGNOSTIC FEED */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-5">
            {/* Search & Quick Presets */}
            <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${panelClass}`}>
              <div className="relative">
                <Search
                  size={18}
                  className={`pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 ${accentText}`}
                />
                <LagFreeInput
                  type="text"
                  value={beepSearchQuery}
                  onChange={(e) => setBeepSearchQuery(e.target.value)}
                  placeholder="Search OEM, beep pattern, LED code, recovery shortcut (e.g. Mac SOS, ASRock, Win + B, Surface)..."
                  aria-label="Search BIOS beep codes"
                  className={`w-full min-h-[50px] pl-12 pr-12 py-3 rounded-xl text-sm sm:text-base border outline-none transition-colors text-white placeholder:text-slate-500 ${
                    isMono
                      ? 'bg-zinc-950 border-zinc-700 focus:border-white'
                      : 'bg-[#030711] border-slate-700/90 focus:border-cyan-400'
                  }`}
                />
                {beepSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setBeepSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-md cursor-pointer text-slate-400 hover:text-white"
                  >
                    <X size={18} />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-xs sm:text-sm font-semibold mr-1 ${subtleText}`}>
                  Quick Presets:
                </span>
                {QUICK_PRESETS.map((preset) => {
                  const active = beepSearchQuery.toLowerCase() === preset.q;
                  return (
                    <button
                      key={preset.q}
                      type="button"
                      onClick={() => setBeepSearchQuery(active ? '' : preset.q)}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs sm:text-sm font-medium border cursor-pointer transition-colors ${
                        active ? activeFilterBtn : idleFilterBtn
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Result Counter */}
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 className="text-base sm:text-lg font-bold text-white tabular-nums">
                {displayedMatches.length}{' '}
                {displayedMatches.length === 1 ? 'Diagnostic Profile' : 'Diagnostic Profiles'}
              </h2>
              <span className={`text-xs sm:text-sm font-mono tabular-nums ${accentText}`}>
                Showing {Math.min(beepVisibleCount, displayedMatches.length)} / {displayedMatches.length}
              </span>
            </div>

            {/* Results */}
            {displayedMatches.length === 0 ? (
              <div className={`rounded-2xl border border-dashed p-10 sm:p-14 text-center space-y-4 ${panelClass}`}>
                <HelpCircle size={36} className={`mx-auto ${subtleText}`} />
                <div className="space-y-1.5">
                  <h3 className="text-lg font-bold text-white">No matching signal profile found</h3>
                  <p className={`text-sm max-w-md mx-auto leading-relaxed ${mutedText}`}>
                    Try broadening your search, switching back to All Devices, or building your pattern on the Signal Pattern Builder.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResetAll}
                  className={`min-h-[44px] px-5 rounded-xl text-sm font-bold cursor-pointer transition-colors ${primaryBtn}`}
                >
                  Reset All Filters
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                {visibleItems.map((item) => {
                  const isPlaying = activePlayingId === item.id;
                  const meta = getSeverityMeta(item.severity, isMono);
                  const wave = buildSquareWaveData(item.beepBeats);
                  const sineRef = buildSinePath(wave.width, 22, 5, Math.max(4, Math.round(wave.width / 55)));
                  const completedCount = item.troubleshooting.reduce(
                    (acc, _, idx) => acc + (checkedSteps[`${item.id}-${idx}`] ? 1 : 0),
                    0
                  );
                  const progressPct =
                    item.troubleshooting.length > 0
                      ? Math.round((completedCount / item.troubleshooting.length) * 100)
                      : 0;

                  return (
                    <article
                      key={item.id}
                      className={`rounded-2xl border border-l-4 p-5 sm:p-6 space-y-5 transition-colors duration-150 ${meta.rail} ${
                        isPlaying
                          ? isMono
                            ? 'bg-zinc-900 border-white/50'
                            : 'bg-cyan-950/35 border-cyan-400/50'
                          : panelClass
                      }`}
                    >
                      {/* Top Header */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                        <div className="space-y-2 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`px-2.5 py-0.5 rounded-md border text-xs font-bold ${meta.badge}`}>
                              {item.severity}
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-white">
                              {item.biosBrand}
                            </span>
                            <span className={subtleText} aria-hidden="true">·</span>
                            <span className={`text-xs sm:text-sm font-medium ${mutedText}`}>
                              {item.affectedComponent}
                            </span>
                            {item.quickFixTime && (
                              <>
                                <span className={subtleText} aria-hidden="true">·</span>
                                <span className={`inline-flex items-center gap-1 text-xs sm:text-sm font-medium ${mutedText}`}>
                                  <Clock size={13} />
                                  {item.quickFixTime}
                                </span>
                              </>
                            )}
                          </div>

                          <h3 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                            {renderHighlighted(item.pattern, beepSearchQuery, isMono)}
                          </h3>

                          {item.deviceTypes && item.deviceTypes.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {item.deviceTypes.map((dt) => (
                                <span
                                  key={dt}
                                  className={`px-2 py-0.5 rounded-md text-xs font-mono border ${insetClass} ${mutedText}`}
                                >
                                  {dt}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleCopyReport(item)}
                            aria-label={`Copy report for ${item.pattern}`}
                            title="Copy diagnostic report"
                            className={`min-h-[44px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${idleFilterBtn}`}
                          >
                            {copiedId === item.id ? (
                              <Check size={15} className="text-emerald-400" />
                            ) : (
                              <Copy size={15} />
                            )}
                            <span className="hidden sm:inline">
                              {copiedId === item.id ? 'Copied' : 'Copy'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              playBeepPattern(item.id, item.beepBeats, item.frequencyHz || pitchHz)
                            }
                            disabled={activePlayingId !== null}
                            className={`min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-65 ${
                              isPlaying ? 'bg-emerald-500 text-slate-950' : primaryBtn
                            }`}
                          >
                            <Volume2 size={16} />
                            <span>{isPlaying ? 'Playing…' : 'Play Tone'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Sci-Fi Dual-Layer Oscilloscope Waveform Indicator */}
                      <div
                        className={`relative rounded-xl border p-3.5 sm:p-4 space-y-2.5 overflow-hidden beep-crt-scanlines ${
                          isMono ? 'bg-black border-zinc-700' : 'bg-[#020610] border-slate-800/90'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                          <span>
                            CADENCE:{' '}
                            <strong className="text-white">
                              {wave.longCount > 0 ? `${wave.longCount}L ` : ''}
                              {wave.shortCount > 0 ? `${wave.shortCount}S` : ''}
                            </strong>{' '}
                            <span className="text-slate-500 ml-1">
                              ({renderHighlighted(item.patternDescription, beepSearchQuery, isMono)})
                            </span>
                          </span>
                          <span className={`tabular-nums ${accentText}`}>
                            {item.frequencyHz || 850} Hz · {wave.totalMs} ms
                          </span>
                        </div>

                        <div className="relative rounded-lg border border-slate-800/80 bg-black/50 px-2 py-1.5 overflow-x-auto no-scrollbar">
                          <svg
                            viewBox={`0 0 ${wave.width} 44`}
                            className="h-11 min-w-[180px] max-w-full"
                            preserveAspectRatio="xMinYMid meet"
                            aria-label={`Oscilloscope waveform for ${item.pattern}`}
                          >
                            <line
                              x1="0"
                              y1="36"
                              x2={wave.width}
                              y2="36"
                              stroke="#1e293b"
                              strokeWidth="0.9"
                              strokeDasharray="3 3"
                            />
                            <line
                              x1="0"
                              y1="9"
                              x2={wave.width}
                              y2="9"
                              stroke="#1e293b"
                              strokeWidth="0.9"
                              strokeDasharray="3 3"
                            />
                            {/* Carrier reference sine */}
                            <path
                              d={sineRef}
                              fill="none"
                              stroke={isMono ? '#52525b' : '#0369a1'}
                              strokeOpacity="0.32"
                              strokeWidth="1.2"
                            />
                            {/* Active beep square wave */}
                            <path
                              d={wave.path}
                              fill="none"
                              stroke={isPlaying ? '#34d399' : meta.trace}
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className={isPlaying ? 'beep-trace-flow' : ''}
                            />
                          </svg>

                          {isPlaying && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-y-0 w-10 beep-scan-sweep bg-gradient-to-r from-transparent via-emerald-400/35 to-transparent"
                            />
                          )}
                        </div>
                      </div>

                      {/* Hardware Telemetry Metadata Grid */}
                      {(item.ledOrIndicator || item.models || item.recoveryShortcut) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                          {item.ledOrIndicator && (
                            <div className={`rounded-xl border px-3.5 py-2.5 ${insetClass}`}>
                              <div className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${subtleText}`}>
                                <Zap size={12} />
                                <span>LED / Debug Code</span>
                              </div>
                              <div className="text-xs sm:text-sm font-semibold text-slate-100 mt-1">
                                {renderHighlighted(item.ledOrIndicator, beepSearchQuery, isMono)}
                              </div>
                            </div>
                          )}
                          {item.models && (
                            <div className={`rounded-xl border px-3.5 py-2.5 ${insetClass}`}>
                              <div className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${subtleText}`}>
                                <Cpu size={12} />
                                <span>Models / Boards</span>
                              </div>
                              <div className="text-xs sm:text-sm font-semibold text-slate-100 mt-1">
                                {renderHighlighted(item.models, beepSearchQuery, isMono)}
                              </div>
                            </div>
                          )}
                          {item.recoveryShortcut && (
                            <div className={`rounded-xl border px-3.5 py-2.5 ${insetClass}`}>
                              <div className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${subtleText}`}>
                                <Terminal size={12} />
                                <span>Recovery / BIOS Key</span>
                              </div>
                              <div className={`text-xs sm:text-sm font-mono font-bold mt-1 ${accentText}`}>
                                {renderHighlighted(item.recoveryShortcut, beepSearchQuery, isMono)}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Likely Root Cause */}
                      <div className="space-y-1.5">
                        <h4 className={`inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider ${subtleText}`}>
                          <ShieldAlert size={13} />
                          <span>Diagnostic Cause</span>
                        </h4>
                        <p className="text-sm sm:text-[15px] leading-relaxed text-slate-200">
                          {renderHighlighted(item.possibleCause, beepSearchQuery, isMono)}
                        </p>
                      </div>

                      {/* Pro Technician Tip */}
                      {item.technicalNote && (
                        <div
                          className={`rounded-xl border p-3.5 sm:p-4 flex items-start gap-3 ${
                            isMono
                              ? 'bg-zinc-900 border-zinc-700 text-zinc-200'
                              : 'bg-cyan-500/[0.08] border-cyan-500/25 text-cyan-100'
                          }`}
                        >
                          <Lightbulb
                            size={17}
                            className={`mt-0.5 shrink-0 ${isMono ? 'text-white' : 'text-cyan-400'}`}
                          />
                          <div className="space-y-0.5">
                            <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                              Field Technician Insight
                            </span>
                            <p className="text-xs sm:text-sm leading-relaxed">
                              {renderHighlighted(item.technicalNote, beepSearchQuery, isMono)}
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Interactive Repair Checklist + Progress */}
                      <div className={`space-y-3 pt-4 border-t ${isMono ? 'border-zinc-800' : 'border-slate-800/90'}`}>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className={`text-xs font-bold uppercase tracking-wider ${subtleText}`}>
                              Repair Verification Checklist
                            </h4>
                            <span className={`text-xs sm:text-sm font-mono font-semibold tabular-nums ${mutedText}`}>
                              {completedCount}/{item.troubleshooting.length} ({progressPct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full overflow-hidden bg-slate-800/90">
                            <div
                              className={`h-full rounded-full transition-all duration-200 ${
                                completedCount === item.troubleshooting.length && completedCount > 0
                                  ? 'bg-emerald-400'
                                  : meta.bar
                              }`}
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          {item.troubleshooting.map((step, sIdx) => {
                            const stepKey = `${item.id}-${sIdx}`;
                            const isChecked = Boolean(checkedSteps[stepKey]);
                            return (
                              <button
                                key={stepKey}
                                type="button"
                                onClick={() =>
                                  setCheckedSteps((prev) => ({
                                    ...prev,
                                    [stepKey]: !isChecked,
                                  }))
                                }
                                className={`w-full min-h-[46px] flex items-start gap-3 p-3.5 rounded-xl border text-left cursor-pointer transition-colors ${
                                  isChecked
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-slate-400 line-through'
                                    : isMono
                                      ? 'bg-zinc-950 hover:bg-zinc-900 border-zinc-800 text-zinc-200'
                                      : 'bg-[#050B16] hover:bg-[#0B162B] border-slate-800/90 text-slate-200'
                                }`}
                              >
                                <span
                                  className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                    isChecked
                                      ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                                      : 'border-slate-500 bg-transparent'
                                  }`}
                                >
                                  {isChecked && <Check size={13} className="stroke-[3]" />}
                                </span>
                                <span className="text-sm leading-relaxed">
                                  {renderHighlighted(step, beepSearchQuery, isMono)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {onBookDiagnostics && (
                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => onBookDiagnostics(item)}
                            className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg text-sm font-bold cursor-pointer transition-colors ${accentText} hover:opacity-80`}
                          >
                            <Wrench size={15} />
                            <span>Need doorstep inspection?</span>
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}

                {displayedMatches.length > beepVisibleCount && (
                  <button
                    type="button"
                    onClick={() => setBeepVisibleCount((prev) => prev + 6)}
                    className={`w-full min-h-[48px] py-3.5 px-4 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors tabular-nums ${idleFilterBtn}`}
                  >
                    <span>
                      Load more profiles ({displayedMatches.length - beepVisibleCount} remaining)
                    </span>
                    <ChevronDown size={17} />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }
);

BeepDiagnostician.displayName = 'BeepDiagnostician';

export default BeepDiagnostician;
