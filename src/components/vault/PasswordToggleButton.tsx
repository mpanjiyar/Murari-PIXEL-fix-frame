import React from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface PasswordToggleButtonProps {
  visible: boolean;
  onToggle: () => void;
  ariaLabel?: string;
  size?: number;
  className?: string;
  accent?: 'brand' | 'electric' | 'secret' | 'mono';
  isLight?: boolean;
}

/**
 * Reusable password visibility toggle with smooth GPU-composited spring morph
 * between Eye and EyeOff icons and theme-matched active glow ring.
 */
export const PasswordToggleButton: React.FC<PasswordToggleButtonProps> = ({
  visible,
  onToggle,
  ariaLabel,
  size = 16,
  className = '',
  accent = 'brand',
  isLight = false
}) => {
  const activeColorClass =
    accent === 'mono'
      ? isLight
        ? 'text-zinc-900 bg-zinc-200/80 shadow-[0_0_0_1px_rgba(24,24,27,0.2)]'
        : 'text-white bg-zinc-800 shadow-[0_0_12px_-2px_rgba(255,255,255,0.45)]'
      : accent === 'secret'
        ? isLight
          ? 'text-violet-700 bg-violet-100/90 shadow-[0_0_12px_-2px_rgba(124,58,237,0.35)]'
          : 'text-violet-200 bg-violet-500/20 shadow-[0_0_14px_-2px_rgba(139,92,246,0.55)]'
        : accent === 'electric'
          ? 'text-blue-300 bg-blue-500/20 shadow-[0_0_14px_-2px_rgba(59,130,246,0.6)]'
          : isLight
            ? 'text-brand bg-brand/10 shadow-[0_0_12px_-2px_color-mix(in_srgb,var(--brand-accent)_35%,transparent)]'
            : 'text-brand bg-brand/15 shadow-[0_0_14px_-2px_color-mix(in_srgb,var(--brand-accent)_50%,transparent)]';

  const idleColorClass = isLight
    ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-200/60'
    : 'text-slate-400 hover:text-white hover:bg-white/[0.08]';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={ariaLabel || (visible ? 'Hide password' : 'Show password')}
      aria-pressed={visible}
      className={`vault-pw-toggle absolute right-1.5 top-1/2 w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer select-none focus:outline-none focus-visible:ring-2 ${
        accent === 'mono'
          ? 'focus-visible:ring-zinc-400'
          : accent === 'secret'
            ? 'focus-visible:ring-violet-400/80'
            : accent === 'electric'
              ? 'focus-visible:ring-blue-400/80'
              : 'focus-visible:ring-brand/70'
      } ${visible ? activeColorClass : idleColorClass} ${className}`}
    >
      <span className="relative block w-5 h-5" aria-hidden="true">
        <span className="vault-pw-icon" data-shown={!visible ? 'true' : 'false'}>
          <Eye size={size} />
        </span>
        <span className="vault-pw-icon" data-shown={visible ? 'true' : 'false'}>
          <EyeOff size={size} />
        </span>
      </span>
    </button>
  );
};

export default PasswordToggleButton;
