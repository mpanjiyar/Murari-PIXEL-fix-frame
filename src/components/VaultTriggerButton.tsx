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
      ? 'bg-white text-zinc-950 border-white shadow-[0_1px_0_rgba(255,255,255,0.6)_inset,0_10px_28px_-6px_rgba(255,255,255,0.45),0_0_0_1px_rgba(255,255,255,0.4)]'
      : isLight
      ? 'bg-brand text-white border-brand shadow-[0_1px_0_rgba(255,255,255,0.32)_inset,0_10px_24px_-6px_color-mix(in_srgb,var(--brand-accent)_48%,transparent),0_2px_6px_rgba(15,23,42,0.14)]'
      : 'bg-blue-600 text-white border-sky-300/85 shadow-[0_1px_0_rgba(255,255,255,0.35)_inset,0_10px_28px_-6px_rgba(59,130,246,0.65),0_2px_8px_rgba(2,6,23,0.45)]'
    : isLight
    ? 'bg-white text-slate-800 border-slate-300/95 shadow-[0_1px_0_rgba(255,255,255,0.95)_inset,0_2px_4px_rgba(15,23,42,0.06),0_8px_18px_-8px_rgba(15,23,42,0.18)] hover:border-brand/70 hover:text-slate-950 hover:shadow-[0_1px_0_rgba(255,255,255,1)_inset,0_8px_22px_-6px_color-mix(in_srgb,var(--brand-accent)_28%,transparent),0_2px_6px_rgba(15,23,42,0.1)]'
    : isMono
    ? 'bg-zinc-900/95 text-zinc-100 border-zinc-600/90 shadow-[0_1px_0_rgba(255,255,255,0.16)_inset,0_4px_12px_rgba(0,0,0,0.55),0_12px_24px_-10px_rgba(0,0,0,0.75)] hover:border-white/85 hover:text-white hover:bg-zinc-800'
    : 'bg-[#0D1527] text-slate-100 border-sky-400/35 shadow-[0_1px_0_rgba(186,230,253,0.2)_inset,0_4px_14px_rgba(2,6,23,0.6),0_12px_26px_-10px_rgba(37,99,235,0.34)] hover:border-sky-300/80 hover:text-white hover:bg-[#121D36] hover:shadow-[0_1px_0_rgba(186,230,253,0.32)_inset,0_10px_28px_-8px_rgba(59,130,246,0.52),0_4px_12px_rgba(2,6,23,0.55)]';

  const dialAccentClass = isActive
    ? isMono
      ? 'text-zinc-950'
      : 'text-white'
    : isMono
    ? 'text-zinc-200 group-hover:text-white'
    : isLight
    ? 'text-brand'
    : 'text-sky-400 group-hover:text-sky-300';

  const frameMutedClass = isActive
    ? isMono
      ? 'text-zinc-900/80'
      : 'text-white/95'
    : isLight
    ? 'text-slate-700 group-hover:text-slate-900'
    : 'text-slate-200 group-hover:text-white';

  const triggerToneClass = isMono
    ? 'vault-spring-trigger--mono'
    : isLight
    ? 'vault-spring-trigger--brand'
    : 'vault-spring-trigger--electric';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={isActive}
      data-active={isActive ? 'true' : 'false'}
      title={ariaLabel}
      className={`group vault-spring-trigger vault-spring-trigger--icon ${triggerToneClass} inline-flex items-center justify-center shrink-0 border-[1.25px] cursor-pointer select-none focus:outline-none focus-visible:ring-2 ${
        isMono ? 'focus-visible:ring-white' : isLight ? 'focus-visible:ring-brand' : 'focus-visible:ring-sky-400'
      } focus-visible:ring-offset-1 ${
        isLight ? 'focus-visible:ring-offset-white' : 'focus-visible:ring-offset-[#060A13]'
      } ${dimensions} ${surfaceClasses} ${className}`}
    >
      {/* Crisp top-edge specular hairline highlight */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-1.5 top-[1px] h-px rounded-full ${
          isActive
            ? 'bg-white/55'
            : isLight
            ? 'bg-white/90'
            : isMono
            ? 'bg-white/25'
            : 'bg-sky-200/35'
        }`}
      />
      {/* Subtle inner ambient sheen on hover/active */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-250 ${
          isActive
            ? 'opacity-100 bg-white/12'
            : isMono
            ? 'opacity-0 group-hover:opacity-100 bg-gradient-to-br from-white/14 to-transparent'
            : isLight
            ? 'opacity-0 group-hover:opacity-100 bg-gradient-to-br from-brand/14 via-transparent to-transparent'
            : 'opacity-0 group-hover:opacity-100 bg-gradient-to-br from-sky-400/20 via-blue-500/8 to-transparent'
        }`}
      />

      {/* Modern Precision Bank-Grade Safe / Vault Door Icon */}
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`relative z-10 ${iconSize} transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-110`}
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
          className={`${dialAccentClass} origin-center transition-transform duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
            isActive ? 'rotate-90' : 'group-hover:rotate-45'
          }`}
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
