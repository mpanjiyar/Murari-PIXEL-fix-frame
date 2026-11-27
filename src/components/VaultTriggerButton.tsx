import React from 'react';

interface VaultTriggerButtonProps {
  onClick: () => void;
  currentTheme?: 'light' | 'dark' | 'normal' | 'mono' | string;
  className?: string;
  size?: 'sm' | 'md';
  isActive?: boolean;
  ariaLabel?: string;
}

/**
 * Modern Icon-Only Secure Vault Trigger
 * - Clean sculpted safe-door chassis with precision rotary combination wheel
 * - Strictly icon-only (no visible text labels)
 * - GPU-composited hover/active motion with accessible touch target & focus ring
 * - Theme-aware styling across Light, Cyber/Normal, and Mono profiles
 */
export const VaultTriggerButton: React.FC<VaultTriggerButtonProps> = ({
  onClick,
  currentTheme = 'light',
  className = '',
  size = 'md',
  isActive = false,
  ariaLabel = 'Open Secure Vault',
}) => {
  const isLight = currentTheme === 'light';
  const isMono = currentTheme === 'mono';

  const dimensions =
    size === 'sm'
      ? 'w-9 h-9 rounded-xl'
      : 'w-11 h-11 rounded-2xl';

  const iconSize = size === 'sm' ? 'w-[18px] h-[18px]' : 'w-[22px] h-[22px]';

  const surfaceClasses = isActive
    ? isMono
      ? 'bg-white text-zinc-950 border-white shadow-[0_6px_20px_-4px_rgba(255,255,255,0.3)]'
      : 'bg-[#FF5500] text-white border-[#FF5500] shadow-[0_8px_22px_-6px_rgba(255,85,0,0.55)]'
    : isLight
    ? 'bg-white text-slate-800 border-slate-200/90 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.08)] hover:border-[#FF5500]/60 hover:text-slate-950 hover:shadow-[0_10px_24px_-8px_rgba(255,85,0,0.28)]'
    : isMono
    ? 'bg-zinc-900/95 text-zinc-200 border-zinc-700/80 shadow-[0_4px_14px_rgba(0,0,0,0.45)] hover:border-white/60 hover:text-white hover:bg-zinc-800'
    : 'bg-[#131520] text-slate-200 border-white/12 shadow-[0_4px_16px_rgba(0,0,0,0.45)] hover:border-[#FF5500]/65 hover:text-white hover:shadow-[0_10px_26px_-8px_rgba(255,85,0,0.4)]';

  const dialAccentClass = isActive
    ? isMono
      ? 'text-zinc-950'
      : 'text-white'
    : isMono
    ? 'text-zinc-300 group-hover:text-white'
    : 'text-[#FF5500]';

  const frameMutedClass = isActive
    ? isMono
      ? 'text-zinc-900/80'
      : 'text-white/95'
    : isLight
    ? 'text-slate-700 group-hover:text-slate-900'
    : 'text-slate-300 group-hover:text-white';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={ariaLabel}
      className={`group relative inline-flex items-center justify-center shrink-0 border cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5500] focus-visible:ring-offset-1 ${
        isLight ? 'focus-visible:ring-offset-white' : 'focus-visible:ring-offset-[#0a0b12]'
      } transform-gpu transition-[transform,border-color,box-shadow,background-color,color] duration-200 ease-out hover:-translate-y-0.5 active:scale-95 ${dimensions} ${surfaceClasses} ${className}`}
    >
      {/* Subtle inner ambient sheen on hover */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 group-hover:opacity-100 transition-opacity duration-200 ${
          isActive
            ? 'bg-white/10'
            : isMono
            ? 'bg-gradient-to-br from-white/10 to-transparent'
            : 'bg-gradient-to-br from-[#FF5500]/12 via-transparent to-transparent'
        }`}
      />

      {/* Modern Precision Bank-Grade Safe / Vault Door Icon */}
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`relative z-10 ${iconSize} transition-transform duration-200 ease-out group-hover:scale-105`}
      >
        {/* Outer Reinforced Safe Chassis */}
        <rect
          x="3.25"
          y="3.25"
          width="17.5"
          height="17.5"
          rx="4.25"
          stroke="currentColor"
          strokeWidth="1.65"
          className={`${frameMutedClass} transition-colors duration-200`}
        />

        {/* Heavy-Duty Left Vault Hinges */}
        <path
          d="M2.25 7.75H4.25M2.25 16.25H4.25"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          className={`${frameMutedClass} transition-colors duration-200`}
        />

        {/* Subtle Inner Armored Frame Accent */}
        <rect
          x="5.85"
          y="5.85"
          width="12.3"
          height="12.3"
          rx="2.35"
          stroke="currentColor"
          strokeWidth="1"
          strokeOpacity="0.24"
          className={frameMutedClass}
        />

        {/* Rotating Mechanical Combination Dial & Spokes */}
        <g
          className={`${dialAccentClass} origin-center transition-transform duration-300 ease-out group-hover:rotate-45`}
          style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        >
          {/* Outer Combination Ring */}
          <circle
            cx="12"
            cy="12"
            r="3.85"
            stroke="currentColor"
            strokeWidth="1.55"
          />
          {/* 4 Balanced Locking Wheel Spokes */}
          <path
            d="M12 6.85V8.3M12 15.7V17.15M6.85 12H8.3M15.7 12H17.15"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          {/* Precision Core Tumbler Hub */}
          <circle
            cx="12"
            cy="12"
            r="1.3"
            fill="currentColor"
          />
        </g>
      </svg>
    </button>
  );
};

export default VaultTriggerButton;
