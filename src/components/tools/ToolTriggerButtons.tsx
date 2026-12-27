import React from 'react';
import { Keyboard, Calculator } from 'lucide-react';

interface ToolTriggerButtonProps {
  onClick: () => void;
  currentTheme?: 'light' | 'dark' | 'normal' | 'mono' | string;
  className?: string;
  size?: 'sm' | 'md';
  isActive?: boolean;
  ariaLabel?: string;
}

function getButtonClasses(
  currentTheme: string,
  size: 'sm' | 'md',
  isActive: boolean
): string {
  const isLight = currentTheme === 'light';
  const isMono = currentTheme === 'mono';
  const dims = size === 'sm' ? 'w-9 h-9 rounded-xl' : 'w-11 h-11 rounded-2xl';
  const surface = isActive
    ? isMono
      ? 'bg-white text-zinc-950 border-white shadow-[0_6px_20px_-6px_rgba(255,255,255,0.4)]'
      : isLight
        ? 'bg-brand text-white border-brand shadow-[0_8px_20px_-6px_color-mix(in_srgb,var(--brand-accent)_45%,transparent)]'
        : 'bg-blue-600 text-white border-sky-300/80 shadow-[0_8px_22px_-6px_rgba(59,130,246,0.55)]'
    : isLight
      ? 'bg-white text-slate-700 border-slate-300/90 shadow-xs hover:border-brand/60 hover:text-brand hover:bg-slate-50'
      : isMono
        ? 'bg-zinc-900/95 text-zinc-200 border-zinc-700 hover:border-white/80 hover:text-white hover:bg-zinc-800'
        : 'bg-[#0D1527] text-slate-200 border-sky-400/30 shadow-xs hover:border-sky-300/75 hover:text-white hover:bg-[#121D36]';

  return `group relative inline-flex items-center justify-center shrink-0 border-[1.25px] cursor-pointer select-none transition-all duration-200 hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 ${
    isMono ? 'focus-visible:ring-white' : isLight ? 'focus-visible:ring-brand' : 'focus-visible:ring-sky-400'
  } ${dims} ${surface}`;
}

export const TypingTestTriggerButton: React.FC<ToolTriggerButtonProps> = ({
  onClick,
  currentTheme = 'light',
  className = '',
  size = 'sm',
  isActive = false,
  ariaLabel = 'Open Typing Speed Test'
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    aria-pressed={isActive}
    title="Typing Speed Test & Practice"
    className={`${getButtonClasses(currentTheme, size, isActive)} ${className}`}
  >
    <Keyboard
      size={size === 'sm' ? 16 : 19}
      className="transition-transform duration-200 group-hover:scale-110"
    />
  </button>
);

export const CalculatorTriggerButton: React.FC<ToolTriggerButtonProps> = ({
  onClick,
  currentTheme = 'light',
  className = '',
  size = 'sm',
  isActive = false,
  ariaLabel = 'Open Smart Calculator'
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    aria-pressed={isActive}
    title="Smart Calculator (GST, EMI, Scientific, Currency)"
    className={`${getButtonClasses(currentTheme, size, isActive)} ${className}`}
  >
    <Calculator
      size={size === 'sm' ? 16 : 19}
      className="transition-transform duration-200 group-hover:scale-110"
    />
  </button>
);
