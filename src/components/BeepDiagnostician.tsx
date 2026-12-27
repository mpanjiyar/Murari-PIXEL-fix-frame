import React, { useMemo } from 'react';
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
  playBeepPattern: (itemId: string, beats: ('S' | 'L' | 'P')[]) => void;
  onBackToServices: () => void;
  onBookDiagnostics?: (item: BeepCodeInfo) => void;
}

const BRAND_OPTIONS = [
  { id: 'all', label: 'All Brands' },
  { id: 'ami bios', label: 'AMI' },
  { id: 'award bios', label: 'Award' },
  { id: 'phoenix bios', label: 'Phoenix' },
  { id: 'dell', label: 'Dell' },
  { id: 'hp', label: 'HP' },
  { id: 'lenovo', label: 'Lenovo' },
  { id: 'asus / gigabyte / msi', label: 'ASUS / MSI / Gigabyte' },
] as const;

const COMPONENT_OPTIONS = [
  { id: 'all', label: 'All Parts' },
  { id: 'ram', label: 'RAM' },
  { id: 'cpu', label: 'CPU' },
  { id: 'gpu/video', label: 'GPU' },
  { id: 'motherboard/chipset', label: 'Motherboard' },
  { id: 'bios/cmos', label: 'CMOS' },
  { id: 'thermal', label: 'Thermal' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'display', label: 'Display' },
] as const;

const SEVERITY_OPTIONS = [
  { id: 'all', label: 'Any Severity' },
  { id: 'critical', label: 'Critical' },
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'low', label: 'Low' },
] as const;

const QUICK_PRESETS = [
  { label: '3 Short (RAM)', q: '3 short' },
  { label: '5 Short (CPU)', q: '5 short' },
  { label: '1 Long + 2 Short (GPU)', q: '1 long + 2 short' },
  { label: 'CMOS Battery', q: 'cmos' },
] as const;

/** Safe, stateless keyword highlighter (fixes RegExp lastIndex mutation bug). */
function renderHighlighted(text: string, rawSearch: string): React.ReactNode {
  const query = rawSearch.trim();
  if (!query) return text;
  const escaped = query.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  const splitRegex = new RegExp(`(${escaped})`, 'gi');
  const lowerQuery = query.toLowerCase();
  const parts = text.split(splitRegex);
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerQuery ? (
      <mark
        key={idx}
        className="rounded px-0.5 font-semibold bg-brand/15 text-brand"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function getSeverityTextClass(severity: string, isLight: boolean): string {
  switch (severity) {
    case 'Critical':
      return isLight ? 'text-red-700' : 'text-red-400';
    case 'High':
      return isLight ? 'text-orange-700' : 'text-orange-400';
    case 'Medium':
      return isLight ? 'text-amber-700' : 'text-amber-400';
    case 'Low':
      return isLight ? 'text-emerald-700' : 'text-emerald-400';
    default:
      return isLight ? 'text-slate-600' : 'text-zinc-400';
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
    const isLight = currentTheme === 'light';
    const isMono = currentTheme === 'mono';

    const surfaceCard = isLight
      ? 'bg-white border-slate-200/90 text-slate-900 shadow-xs'
      : isMono
        ? 'bg-zinc-950 border-zinc-800 text-zinc-100'
        : 'bg-zinc-900/70 border-white/10 text-zinc-100';

    const mutedText = isLight ? 'text-slate-600' : 'text-zinc-400';
    const subtleText = isLight ? 'text-slate-500' : 'text-zinc-500';
    const dividerColor = isLight ? 'border-slate-200' : 'border-white/10';
    const inputSurface = isLight
      ? 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand'
      : isMono
        ? 'bg-zinc-900 border-zinc-700 text-white placeholder:text-zinc-500 focus:border-white'
        : 'bg-zinc-950/70 border-white/10 text-white placeholder:text-zinc-500 focus:border-brand';

    const accentBtn = isMono
      ? 'bg-white text-zinc-950 hover:bg-zinc-200'
      : 'bg-brand text-white hover:bg-brand-hover';

    const activeFilterBtn = isMono
      ? 'bg-white text-zinc-950 border-white'
      : 'bg-brand text-white border-brand';

    const idleFilterBtn = isLight
      ? 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white hover:border-slate-300'
      : isMono
        ? 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-600 hover:text-white'
        : 'bg-zinc-950/60 border-white/10 text-zinc-300 hover:border-white/25 hover:text-white';

    const hasActiveFilters =
      Boolean(beepSearchQuery.trim()) ||
      selectedBeepBrand !== 'all' ||
      selectedBeepComponent !== 'all' ||
      selectedBeepSeverity !== 'all' ||
      customSequence.length > 0;

    const handleResetAll = () => {
      setBeepSearchQuery('');
      setSelectedBeepBrand('all');
      setSelectedBeepComponent('all');
      setSelectedBeepSeverity('all');
      setCustomSequence([]);
    };

    const facetCounts = useMemo(() => {
      const brands: Record<string, number> = {
        'ami bios': 0,
        'award bios': 0,
        'phoenix bios': 0,
        dell: 0,
        hp: 0,
        lenovo: 0,
        'asus / gigabyte / msi': 0,
      };
      const components: Record<string, number> = {
        ram: 0,
        cpu: 0,
        'gpu/video': 0,
        'motherboard/chipset': 0,
        'bios/cmos': 0,
        thermal: 0,
        keyboard: 0,
        display: 0,
      };
      const severities: Record<string, number> = {
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
      };

      const q = beepSearchQuery.trim().toLowerCase();
      for (const item of beepDatabase) {
        const bKey = item.biosBrand.toLowerCase();
        const cKey = item.affectedComponent.toLowerCase();
        const sKey = item.severity.toLowerCase();
        const matchesQuery =
          !q ||
          item.pattern.toLowerCase().includes(q) ||
          item.possibleCause.toLowerCase().includes(q) ||
          item.biosBrand.toLowerCase().includes(q) ||
          item.affectedComponent.toLowerCase().includes(q);

        const matchesBrand =
          selectedBeepBrand === 'all' || bKey === selectedBeepBrand.toLowerCase();
        const matchesComp =
          selectedBeepComponent === 'all' || cKey === selectedBeepComponent.toLowerCase();
        const matchesSev =
          selectedBeepSeverity === 'all' || sKey === selectedBeepSeverity.toLowerCase();

        if (matchesComp && matchesSev && matchesQuery) {
          if (bKey in brands) brands[bKey]++;
          else if (bKey.includes('asus') || bKey.includes('gigabyte') || bKey.includes('msi')) {
            brands['asus / gigabyte / msi']++;
          }
        }
        if (matchesBrand && matchesSev && matchesQuery && cKey in components) {
          components[cKey]++;
        }
        if (matchesBrand && matchesComp && matchesQuery && sKey in severities) {
          severities[sKey]++;
        }
      }
      return { brands, components, severities };
    }, [beepDatabase, beepSearchQuery, selectedBeepBrand, selectedBeepComponent, selectedBeepSeverity]);

    const visibleItems = filteredBeepKeys.slice(0, beepVisibleCount);
    const isCustomPlaying = activePlayingId === 'custom-built';

    return (
      <section aria-label="BIOS Beep Code Diagnostician" className="max-w-6xl mx-auto space-y-6 sm:space-y-8 text-left">
        {/* Clean Editorial Header */}
        <header className={`flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b ${dividerColor}`}>
          <div className="space-y-2.5 max-w-2xl">
            <button
              type="button"
              onClick={onBackToServices}
              className={`group inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                isMono ? 'text-zinc-300 hover:text-white' : 'text-brand hover:text-brand-hover'
              }`}
            >
              <ArrowLeft size={14} className="transition-transform duration-150 group-hover:-translate-x-0.5" />
              <span>Back to IT Services</span>
            </button>

            <h1
              className={`text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-balance ${
                isLight ? 'text-slate-900' : 'text-white'
              }`}
            >
              BIOS Beep Code Diagnostician
            </h1>
            <p className={`text-sm leading-relaxed ${mutedText}`}>
              Match motherboard startup beeps by sound, brand, or faulty component. Preview exact tone patterns offline and follow step-by-step repair checks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <span className={`text-xs font-medium tabular-nums ${subtleText}`}>
              {beepDatabase.length > 0 ? `${beepDatabase.length} profiles · Offline ready` : 'Loading profiles…'}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetAll}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                  isLight
                    ? 'bg-white border-slate-200 text-slate-700 hover:border-red-300 hover:text-red-600'
                    : 'bg-white/5 border-white/10 text-zinc-200 hover:border-red-500/40 hover:text-red-400'
                }`}
              >
                <RotateCcw size={13} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Responsive Two-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left Column: Audio Sequence Builder + Filters */}
          <aside className="lg:col-span-5 space-y-5 lg:sticky lg:top-24">
            {/* Interactive Tone Builder */}
            <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${surfaceCard}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AudioWaveform size={17} className={isMono ? 'text-white' : 'text-brand'} />
                  <h2 className="text-sm font-semibold">Sound Pattern Builder</h2>
                </div>
                <span className={`text-xs font-mono tabular-nums ${subtleText}`}>850 Hz</span>
              </div>

              <p className={`text-xs leading-relaxed ${mutedText}`}>
                Tap Short or Long to match the beep rhythm you hear on power-up. Matches update automatically.
              </p>

              {/* Live Visual Track */}
              <div
                className={`min-h-[104px] rounded-xl border p-4 flex flex-col items-center justify-center gap-3 relative overflow-hidden ${
                  isLight
                    ? 'bg-slate-950 border-slate-800 text-white'
                    : 'bg-black/60 border-white/10 text-white'
                }`}
              >
                {/* Equalizer / Waveform Bars */}
                <div className="flex items-end justify-center gap-1 h-7" aria-hidden="true">
                  {[0.4, 0.7, 0.5, 1, 0.65, 0.9, 0.45, 0.85, 0.6, 0.95, 0.5, 0.75, 0.35].map((h, i) => (
                    <span
                      key={i}
                      style={{
                        height: `${Math.max(4, Math.round(h * 26))}px`,
                        animationDelay: `${i * 55}ms`,
                      }}
                      className={`w-1 rounded-full transition-all duration-150 ${
                        activePlayingId
                          ? `${isMono ? 'bg-white' : 'bg-emerald-400'} animate-pulse`
                          : 'bg-zinc-700/70'
                      }`}
                    />
                  ))}
                </div>

                {/* Sequence Preview Chips */}
                {customSequence.length === 0 ? (
                  <p className="text-xs text-zinc-400 text-center">
                    No beats added yet — tap a pad below.
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-full">
                    {customSequence.map((beat, idx) => (
                      <button
                        key={`${beat}-${idx}`}
                        type="button"
                        onClick={() => setCustomSequence((prev) => prev.filter((_, i) => i !== idx))}
                        title="Remove beat"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-medium border cursor-pointer transition-colors hover:border-red-400 hover:text-red-300 ${
                          beat === 'S'
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : beat === 'L'
                              ? isMono
                                ? 'bg-white/15 border-white/30 text-white'
                                : 'bg-brand/20 border-brand/40 text-orange-200'
                              : 'bg-zinc-800/80 border-zinc-700 text-zinc-300'
                        }`}
                      >
                        <span>{beat === 'S' ? 'Short' : beat === 'L' ? 'Long' : 'Pause'}</span>
                        <X size={11} className="opacity-70" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Tactile Sound Pads */}
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setCustomSequence((prev) => [...prev, 'S']);
                    playBeepPattern('quick-s', ['S']);
                  }}
                  className={`min-h-[60px] px-2 py-2.5 rounded-xl border flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors active:scale-[0.98] ${
                    isLight
                      ? 'bg-slate-50 border-slate-200 hover:bg-emerald-50 hover:border-emerald-300 text-slate-900'
                      : 'bg-white/5 border-white/10 hover:bg-emerald-500/15 hover:border-emerald-500/40 text-white'
                  }`}
                >
                  <span className="text-xs font-semibold">Short</span>
                  <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>120 ms</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustomSequence((prev) => [...prev, 'L']);
                    playBeepPattern('quick-l', ['L']);
                  }}
                  className={`min-h-[60px] px-2 py-2.5 rounded-xl border flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors active:scale-[0.98] ${
                    isLight
                      ? 'bg-slate-50 border-slate-200 hover:bg-orange-50 hover:border-brand/40 text-slate-900'
                      : 'bg-white/5 border-white/10 hover:bg-brand/15 hover:border-brand/40 text-white'
                  }`}
                >
                  <span className="text-xs font-semibold">Long</span>
                  <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>450 ms</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCustomSequence((prev) => [...prev, 'P'])}
                  className={`min-h-[60px] px-2 py-2.5 rounded-xl border flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors active:scale-[0.98] ${
                    isLight
                      ? 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-900'
                      : 'bg-white/5 border-white/10 hover:bg-white/10 text-white'
                  }`}
                >
                  <span className="inline-flex items-center gap-1 text-xs font-semibold">
                    <Pause size={12} /> Pause
                  </span>
                  <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>250 ms</span>
                </button>
              </div>

              {/* Playback Actions */}
              {customSequence.length > 0 && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => playBeepPattern('custom-built', customSequence)}
                    disabled={activePlayingId !== null}
                    className={`flex-1 min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60 ${
                      isCustomPlaying ? 'bg-emerald-600 text-white' : accentBtn
                    }`}
                  >
                    {isCustomPlaying ? <Square size={13} /> : <Volume2 size={14} />}
                    <span>{isCustomPlaying ? 'Playing pattern…' : 'Play Pattern'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomSequence([])}
                    className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                      isLight
                        ? 'bg-white border-slate-200 text-slate-600 hover:text-red-600 hover:border-red-300'
                        : 'bg-transparent border-white/10 text-zinc-300 hover:text-red-400 hover:border-red-500/40'
                    }`}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {/* Filter Console */}
            <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${surfaceCard}`}>
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={16} className={isMono ? 'text-white' : 'text-brand'} />
                <h2 className="text-sm font-semibold">Filter Codes</h2>
              </div>

              {/* Brand */}
              <div className="space-y-2">
                <p className={`text-xs font-medium ${mutedText}`}>BIOS Brand</p>
                <div className="flex flex-wrap gap-1.5">
                  {BRAND_OPTIONS.map((brand) => {
                    const count = brand.id === 'all' ? beepDatabase.length : facetCounts.brands[brand.id] || 0;
                    const active = selectedBeepBrand.toLowerCase() === brand.id;
                    const disabled = count === 0 && !active;
                    return (
                      <button
                        key={brand.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSelectedBeepBrand(brand.id)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                          active ? activeFilterBtn : idleFilterBtn
                        }`}
                      >
                        <span>{brand.label}</span>
                        <span className={`text-[11px] tabular-nums ${active ? 'opacity-85' : subtleText}`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Component */}
              <div className="space-y-2">
                <p className={`text-xs font-medium ${mutedText}`}>Hardware Part</p>
                <div className="flex flex-wrap gap-1.5">
                  {COMPONENT_OPTIONS.map((comp) => {
                    const count = comp.id === 'all' ? beepDatabase.length : facetCounts.components[comp.id] || 0;
                    const active = selectedBeepComponent.toLowerCase() === comp.id;
                    const disabled = count === 0 && !active;
                    return (
                      <button
                        key={comp.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSelectedBeepComponent(comp.id)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                          active
                            ? isLight
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-zinc-950 border-white'
                            : idleFilterBtn
                        }`}
                      >
                        <span>{comp.label}</span>
                        <span className={`text-[11px] tabular-nums ${active ? 'opacity-80' : subtleText}`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Severity */}
              <div className="space-y-2">
                <p className={`text-xs font-medium ${mutedText}`}>Severity</p>
                <div className="flex flex-wrap gap-1.5">
                  {SEVERITY_OPTIONS.map((sev) => {
                    const count = sev.id === 'all' ? beepDatabase.length : facetCounts.severities[sev.id] || 0;
                    const active = selectedBeepSeverity.toLowerCase() === sev.id;
                    const disabled = count === 0 && !active;
                    const activeColor =
                      sev.id === 'critical'
                        ? 'bg-red-600 text-white border-red-600'
                        : sev.id === 'high'
                          ? 'bg-orange-600 text-white border-orange-600'
                          : sev.id === 'medium'
                            ? 'bg-amber-600 text-white border-amber-600'
                            : sev.id === 'low'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : activeFilterBtn;
                    return (
                      <button
                        key={sev.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSelectedBeepSeverity(sev.id)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                          active ? activeColor : idleFilterBtn
                        }`}
                      >
                        <span>{sev.label}</span>
                        <span className={`text-[11px] tabular-nums ${active ? 'opacity-85' : subtleText}`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>

          {/* Right Column: Instant Search & Diagnostic Cards */}
          <div className="lg:col-span-7 space-y-5">
            {/* Search Card */}
            <div className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 ${surfaceCard}`}>
              <div className="relative">
                <Search
                  size={16}
                  className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 ${
                    isMono ? 'text-zinc-400' : 'text-brand'
                  }`}
                />
                <LagFreeInput
                  type="text"
                  value={beepSearchQuery}
                  onChange={(e) => setBeepSearchQuery(e.target.value)}
                  placeholder="Search pattern or fault (e.g. 3 short, 1 long, RAM, CMOS)..."
                  aria-label="Search BIOS beep codes"
                  className={`w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl text-sm border outline-none transition-colors ${inputSurface}`}
                />
                {beepSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setBeepSearchQuery('')}
                    aria-label="Clear search"
                    className={`absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md cursor-pointer ${subtleText} hover:text-brand`}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`text-xs mr-1 ${subtleText}`}>Common:</span>
                {QUICK_PRESETS.map((preset) => {
                  const active = beepSearchQuery.toLowerCase() === preset.q;
                  return (
                    <button
                      key={preset.q}
                      type="button"
                      onClick={() => setBeepSearchQuery(preset.q)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                        active ? activeFilterBtn : idleFilterBtn
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Results Counter */}
            <div className="flex items-center justify-between gap-2 px-0.5">
              <h2 className={`text-sm font-semibold tabular-nums ${isLight ? 'text-slate-900' : 'text-white'}`}>
                {filteredBeepKeys.length} {filteredBeepKeys.length === 1 ? 'Match' : 'Matches'}
              </h2>
              <span className={`text-xs tabular-nums ${subtleText}`}>
                Showing {Math.min(beepVisibleCount, filteredBeepKeys.length)} of {filteredBeepKeys.length}
              </span>
            </div>

            {/* Results List */}
            {filteredBeepKeys.length === 0 ? (
              <div className={`rounded-2xl border border-dashed p-10 sm:p-12 text-center space-y-3 ${surfaceCard}`}>
                <HelpCircle size={28} className={`mx-auto ${subtleText}`} />
                <h3 className="text-sm font-semibold">No matching beep pattern found</h3>
                <p className={`text-xs max-w-sm mx-auto leading-relaxed ${mutedText}`}>
                  Try clearing one of the filters, shortening your search query, or using the Sound Pattern Builder.
                </p>
                <button
                  type="button"
                  onClick={handleResetAll}
                  className={`mt-1 min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${accentBtn}`}
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {visibleItems.map((item) => {
                  const isPlaying = activePlayingId === item.id;
                  const completedCount = item.troubleshooting.reduce(
                    (acc, _, idx) => acc + (checkedSteps[`${item.id}-${idx}`] ? 1 : 0),
                    0
                  );

                  return (
                    <article
                      key={item.id}
                      className={`rounded-2xl border p-5 sm:p-6 space-y-4 transition-colors duration-150 ${
                        isPlaying
                          ? isLight
                            ? 'bg-orange-50/40 border-brand/50'
                            : 'bg-brand/10 border-brand/40'
                          : surfaceCard
                      }`}
                    >
                      {/* Top Header */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs ${mutedText}`}>
                            <span className="font-medium">{item.biosBrand}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.affectedComponent}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`font-semibold ${getSeverityTextClass(item.severity, isLight)}`}>
                              {item.severity}
                            </span>
                          </div>
                          <h3 className={`text-lg font-bold tracking-tight ${isLight ? 'text-slate-900' : 'text-white'}`}>
                            {renderHighlighted(item.pattern, beepSearchQuery)}
                          </h3>
                        </div>

                        <button
                          type="button"
                          onClick={() => playBeepPattern(item.id, item.beepBeats)}
                          disabled={activePlayingId !== null}
                          className={`self-start sm:self-auto min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-65 ${
                            isPlaying ? 'bg-emerald-600 text-white' : accentBtn
                          }`}
                        >
                          <Volume2 size={14} />
                          <span>{isPlaying ? 'Playing…' : 'Play Audio'}</span>
                        </button>
                      </div>

                      {/* Visual Beep Cadence Strip */}
                      <div
                        className={`rounded-xl border px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 ${
                          isLight ? 'bg-slate-50 border-slate-200/80' : 'bg-black/35 border-white/10'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-1.5" aria-label={`Pattern rhythm: ${item.patternDescription}`}>
                          {item.beepBeats.map((beat, bIdx) =>
                            beat === 'P' ? (
                              <span
                                key={bIdx}
                                className="w-2.5 inline-block"
                                aria-hidden="true"
                              />
                            ) : (
                              <span
                                key={bIdx}
                                className={`h-2.5 rounded-full transition-colors ${
                                  beat === 'L' ? 'w-9' : 'w-3'
                                } ${
                                  isPlaying
                                    ? 'bg-emerald-500 animate-pulse'
                                    : isMono
                                      ? 'bg-zinc-200'
                                      : 'bg-brand'
                                }`}
                                title={beat === 'L' ? 'Long beep' : 'Short beep'}
                              />
                            )
                          )}
                        </div>
                        <span className={`text-xs font-mono tracking-wider ${subtleText}`}>
                          {renderHighlighted(item.patternDescription, beepSearchQuery)}
                        </span>
                      </div>

                      {/* Possible Root Cause */}
                      <div className="space-y-1">
                        <h4 className={`text-xs font-semibold ${isLight ? 'text-slate-900' : 'text-zinc-200'}`}>
                          Likely Cause
                        </h4>
                        <p className={`text-sm leading-relaxed ${mutedText}`}>
                          {renderHighlighted(item.possibleCause, beepSearchQuery)}
                        </p>
                      </div>

                      {/* Interactive Repair Steps */}
                      <div className={`space-y-2 pt-3 border-t ${dividerColor}`}>
                        <div className="flex items-center justify-between gap-2">
                          <h4 className={`text-xs font-semibold ${isLight ? 'text-slate-900' : 'text-zinc-200'}`}>
                            Troubleshooting Steps
                          </h4>
                          <span className={`text-xs tabular-nums ${subtleText}`}>
                            {completedCount} / {item.troubleshooting.length} checked
                          </span>
                        </div>

                        <div className="space-y-1.5">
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
                                className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                                  isChecked
                                    ? isLight
                                      ? 'bg-emerald-50/70 border-emerald-200/80 text-slate-500 line-through'
                                      : 'bg-emerald-500/10 border-emerald-500/20 text-zinc-400 line-through'
                                    : isLight
                                      ? 'bg-white hover:bg-slate-50 border-slate-200/80 text-slate-700'
                                      : 'bg-white/[0.02] hover:bg-white/[0.05] border-white/10 text-zinc-300'
                                }`}
                              >
                                <span
                                  className={`mt-0.5 w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                    isChecked
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : isLight
                                        ? 'border-slate-300 bg-white'
                                        : 'border-zinc-600 bg-transparent'
                                  }`}
                                >
                                  {isChecked && <Check size={11} className="stroke-[3]" />}
                                </span>
                                <span className="text-xs sm:text-[13px] leading-relaxed">
                                  {renderHighlighted(step, beepSearchQuery)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Optional Doorstep Diagnostics CTA */}
                      {onBookDiagnostics && (
                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => onBookDiagnostics(item)}
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                              isMono ? 'text-zinc-300 hover:text-white' : 'text-brand hover:text-brand-hover'
                            }`}
                          >
                            <Wrench size={13} />
                            <span>Need doorstep inspection?</span>
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}

                {/* Pagination */}
                {filteredBeepKeys.length > beepVisibleCount && (
                  <button
                    type="button"
                    onClick={() => setBeepVisibleCount((prev) => prev + 6)}
                    className={`w-full min-h-[44px] py-3 px-4 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors tabular-nums ${
                      isLight
                        ? 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800 hover:border-brand hover:text-brand'
                        : 'bg-zinc-900/70 hover:bg-zinc-800 border-white/10 text-zinc-200 hover:border-brand'
                    }`}
                  >
                    <span>Show more codes ({filteredBeepKeys.length - beepVisibleCount} remaining)</span>
                    <ChevronDown size={15} />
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
