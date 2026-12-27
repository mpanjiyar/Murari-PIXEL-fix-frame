import React, { useState, useRef, useEffect } from 'react';
import {
  Lock,
  ShieldAlert,
  ArrowLeft,
  KeyRound,
  AlertCircle,
  Loader2,
  RefreshCw,
  X,
  ShieldCheck
} from 'lucide-react';
import { sanitizePasswordInput } from './vaultTypes';
import { extractVaultErrorMessage } from './vaultApi';
import { getVaultPalette } from './vaultTheme';
import { PasswordToggleButton } from './PasswordToggleButton';

const MorphCheckIcon: React.FC<{ size?: number; withRing?: boolean; className?: string }> = ({
  size = 20,
  withRing = false,
  className = ''
}) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth={2.25}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    {withRing && (
      <circle cx="12" cy="12" r="9.5" className="vault-check-circle" opacity="0.45" />
    )}
    <path d="M6.75 12.5l3.5 3.5 7-7.5" className="vault-check-stroke" />
  </svg>
);

interface BurstParticle {
  id: number;
  dx: number;
  dy: number;
  size: number;
  scale: number;
  durationMs: number;
  color: string;
}

interface ConfettiPiece {
  id: number;
  leftPct: number;
  topPct: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  cfall: number;
  crot: number;
  durMs: number;
  delayMs: number;
  color: string;
}

function buildVerificationParticles(accent: 'brand' | 'electric' | 'secret' | 'mono'): BurstParticle[] {
  const palette =
    accent === 'mono'
      ? ['#FFFFFF', '#E4E4E7', '#A1A1AA', '#F4F4F5']
      : accent === 'secret'
        ? ['#A78BFA', '#8B5CF6', '#34D399', '#F5F3FF', '#C4B5FD']
        : accent === 'electric'
          ? ['#60A5FA', '#3B82F6', '#22D3EE', '#34D399', '#FFFFFF']
          : ['#34D399', '#10B981', 'var(--brand-accent)', '#FFFFFF', '#FDE68A'];

  const count = 20;
  return Array.from({ length: count }, (_, idx) => {
    const baseAngle = (idx / count) * Math.PI * 2;
    const jitterAngle = ((idx % 3) - 1) * 0.12;
    const angle = baseAngle + jitterAngle;
    const radius = 64 + ((idx * 19) % 58);
    return {
      id: idx,
      dx: Math.round(Math.cos(angle) * radius),
      dy: Math.round(Math.sin(angle) * radius),
      size: 5 + (idx % 3) * 2.5,
      scale: 0.9 + (idx % 4) * 0.16,
      durationMs: 540 + (idx % 5) * 48,
      color: palette[idx % palette.length]
    };
  });
}

function buildConfettiPieces(accent: 'brand' | 'electric' | 'secret' | 'mono'): ConfettiPiece[] {
  const palette =
    accent === 'mono'
      ? ['#FFFFFF', '#E4E4E7', '#A1A1AA', '#71717A']
      : accent === 'secret'
        ? ['#A78BFA', '#8B5CF6', '#C4B5FD', '#34D399', '#F5F3FF']
        : accent === 'electric'
          ? ['#60A5FA', '#3B82F6', '#22D3EE', '#34D399', '#93C5FD', '#FFFFFF']
          : ['#34D399', '#60A5FA', '#FBBF24', '#FFFFFF', 'var(--brand-accent)'];

  const count = 30;
  return Array.from({ length: count }, (_, idx) => {
    const spread = (idx / (count - 1)) - 0.5;
    const sideJitter = ((idx * 37) % 19) - 9;
    return {
      id: idx,
      leftPct: 50 + sideJitter * 1.15,
      topPct: 44 + ((idx * 13) % 12) - 6,
      width: 6 + (idx % 3) * 2,
      height: idx % 2 === 0 ? 10 : 6,
      cx: Math.round(spread * 520 + sideJitter * 14),
      cy: -100 - ((idx * 23) % 130),
      cfall: 210 + ((idx * 41) % 240),
      crot: (idx % 2 === 0 ? 1 : -1) * (360 + ((idx * 53) % 380)),
      durMs: 880 + ((idx * 29) % 420),
      delayMs: (idx % 6) * 24,
      color: palette[idx % palette.length]
    };
  });
}

interface VaultAuthGateProps {
  mode: 'vault' | 'private';
  initialized: boolean;
  adminResetAvailable: boolean;
  ownerGoogleResetAvailable?: boolean;
  externalError?: string | null;
  externalNeedsReload?: boolean;
  titleOverride?: string;
  subtitleOverride?: string;
  submitLabelOverride?: string;
  showViewerHint?: boolean;
  onUnlock: (password: string) => Promise<{ ok: boolean; error?: string; needsPageReload?: boolean; retryAfterSec?: number }>;
  onSetupPassword?: (password: string) => Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }>;
  onAdminResetPassword?: (adminKey: string, newPassword: string) => Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }>;
  onOwnerGoogleReset?: (newPassword: string) => Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }>;
  onBack?: () => void;
  onClose?: () => void;
  embedded?: boolean;
  currentTheme?: string;
}

export const VaultAuthGate: React.FC<VaultAuthGateProps> = ({
  mode,
  initialized,
  adminResetAvailable,
  ownerGoogleResetAvailable = true,
  externalError,
  externalNeedsReload = false,
  titleOverride,
  subtitleOverride,
  submitLabelOverride,
  showViewerHint = false,
  onUnlock,
  onSetupPassword,
  onAdminResetPassword,
  onOwnerGoogleReset,
  onBack,
  onClose,
  embedded = false,
  currentTheme = 'normal'
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(
    externalError ? extractVaultErrorMessage(externalError, '') || null : null
  );
  const [needsReload, setNeedsReload] = useState<boolean>(externalNeedsReload);
  const [lockoutSec, setLockoutSec] = useState<number>(0);
  const [shakeKey, setShakeKey] = useState<number>(0);
  const [verifiedBurstKey, setVerifiedBurstKey] = useState<number>(0);
  const [isVerified, setIsVerified] = useState<boolean>(false);
  const [burstOrigin, setBurstOrigin] = useState<{ x: string; y: string }>({ x: '50%', y: '50%' });

  const [showResetMode, setShowResetMode] = useState(false);
  const [resetMethod, setResetMethod] = useState<'google' | 'adminKey'>(
    ownerGoogleResetAvailable && onOwnerGoogleReset ? 'google' : 'adminKey'
  );
  const [adminKey, setAdminKey] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetConfirmPw, setResetConfirmPw] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const submitBtnRef = useRef<HTMLButtonElement | null>(null);
  const isSecret = mode === 'private';
  const p = getVaultPalette(currentTheme, isSecret);
  const toggleAccent: 'brand' | 'electric' | 'secret' | 'mono' = p.isMono
    ? 'mono'
    : isSecret
      ? 'secret'
      : p.isLight
        ? 'brand'
        : 'electric';
  const burstParticles = React.useMemo(() => buildVerificationParticles(toggleAccent), [toggleAccent]);
  const confettiPieces = React.useMemo(() => buildConfettiPieces(toggleAccent), [toggleAccent]);

  useEffect(() => {
    if (externalError) {
      setError(extractVaultErrorMessage(externalError, 'Unable to verify credentials.'));
      setIsVerified(false);
      setVerifiedBurstKey(0);
      setIsSubmitting(false);
    }
  }, [externalError]);

  useEffect(() => {
    if (externalNeedsReload) setNeedsReload(true);
  }, [externalNeedsReload]);

  useEffect(() => {
    if (lockoutSec <= 0) return;
    const timer = setInterval(() => {
      setLockoutSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutSec]);

  useEffect(() => {
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowResetMode(false);
    setLockoutSec(0);
    setIsVerified(false);
    setVerifiedBurstKey(0);
    setNeedsReload(externalNeedsReload);
    setError(externalError ? extractVaultErrorMessage(externalError, '') || null : null);
    const timer = setTimeout(() => inputRef.current?.focus(), 70);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 70);
    return () => clearTimeout(timer);
  }, [showResetMode, initialized]);

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutSec > 0) return;
    const domValue = inputRef.current?.value;
    const raw = typeof domValue === 'string' && domValue.length > 0 ? domValue : password;
    const cleaned = sanitizePasswordInput(raw);
    if (!cleaned) {
      setError(isSecret ? 'Enter your Secret Vault password.' : 'Enter your Vault password.');
      setNeedsReload(false);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setNeedsReload(false);
    try {
      const result = await onUnlock(cleaned);
      if (!result.ok) {
        if (result.retryAfterSec && result.retryAfterSec > 0) setLockoutSec(result.retryAfterSec);
        setError(extractVaultErrorMessage(result.error, 'Unable to unlock Vault right now. Please try again.'));
        setNeedsReload(Boolean(result.needsPageReload));
        setShakeKey((k) => k + 1);
      } else {
        setPassword('');
        setLockoutSec(0);
        setIsVerified(true);
        setVerifiedBurstKey((k) => k + 1);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSetupPassword) return;
    const domValue = inputRef.current?.value;
    const rawPw = typeof domValue === 'string' && domValue.length > 0 ? domValue : password;
    const cleaned = sanitizePasswordInput(rawPw);
    const cleanedConfirm = sanitizePasswordInput(confirmPassword);
    if (cleaned.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (cleaned !== cleanedConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      const result = await onSetupPassword(cleaned);
      if (!result.ok) {
        setError(extractVaultErrorMessage(result.error, 'Could not configure password.'));
        setNeedsReload(Boolean(result.needsPageReload));
      } else {
        setPassword('');
        setConfirmPassword('');
        setIsVerified(true);
        setVerifiedBurstKey((k) => k + 1);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedNew = sanitizePasswordInput(resetNewPw);
    const cleanedConfirm = sanitizePasswordInput(resetConfirmPw);
    if (cleanedNew.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (cleanedNew !== cleanedConfirm) {
      setError('New passwords do not match.');
      return;
    }

    if (resetMethod === 'google' && onOwnerGoogleReset) {
      setIsSubmitting(true);
      setError(null);
      try {
        const result = await onOwnerGoogleReset(cleanedNew);
        if (!result.ok) {
          setError(extractVaultErrorMessage(result.error, 'Owner verification failed.'));
          setNeedsReload(Boolean(result.needsPageReload));
        } else {
          setResetNewPw('');
          setResetConfirmPw('');
          setShowResetMode(false);
        }
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!onAdminResetPassword) return;
    const cleanedKey = sanitizePasswordInput(inputRef.current?.value || adminKey);
    if (!cleanedKey) {
      setError('Enter your server Admin Key.');
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      const result = await onAdminResetPassword(cleanedKey, cleanedNew);
      if (!result.ok) {
        setError(extractVaultErrorMessage(result.error, 'Could not reset password. Verify your Admin Key.'));
        setNeedsReload(Boolean(result.needsPageReload));
      } else {
        setAdminKey('');
        setResetNewPw('');
        setResetConfirmPw('');
        setShowResetMode(false);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const neonToneClass = p.isMono
    ? 'vault-spring-trigger--mono'
    : isSecret
      ? (p.isLight ? 'vault-spring-trigger--secret-light' : 'vault-spring-trigger--secret')
      : p.isLight
        ? 'vault-spring-trigger--brand'
        : 'vault-spring-trigger--electric';

  const card = (
    <div
      key={shakeKey > 0 ? `gate-${shakeKey}` : 'gate-init'}
      className={`relative w-full max-w-[448px] rounded-2xl border p-6 sm:p-8 shadow-2xl transition-[border-color,box-shadow,transform] duration-300 ${
        shakeKey > 0 ? 'vault-shake' : 'vault-modal-enter'
      } ${
        isVerified
          ? p.isMono
            ? 'vault-card-verified border-white/60 shadow-[0_24px_60px_-16px_rgba(255,255,255,0.28)]'
            : isSecret
              ? 'vault-card-verified border-violet-400/70 shadow-[0_24px_64px_-16px_rgba(139,92,246,0.45)]'
              : p.isLight
                ? 'vault-card-verified border-brand/70 shadow-[0_24px_64px_-16px_color-mix(in_srgb,var(--brand-accent)_40%,transparent)]'
                : 'vault-card-verified border-blue-400/75 shadow-[0_24px_64px_-16px_rgba(59,130,246,0.48)]'
          : ''
      } ${p.panel} ${p.monoFont}`}
    >
      {/* Subtle top hairline glow */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-8 -top-px h-px transition-opacity duration-300 ${
          isVerified
            ? p.isMono
              ? 'bg-gradient-to-r from-transparent via-white to-transparent'
              : 'bg-gradient-to-r from-transparent via-emerald-400 to-transparent'
            : p.isMono
              ? 'bg-gradient-to-r from-transparent via-white/70 to-transparent'
              : isSecret
                ? 'bg-gradient-to-r from-transparent via-violet-400/90 to-transparent'
                : p.isLight
                  ? 'bg-gradient-to-r from-transparent via-[var(--brand-accent)] to-transparent'
                  : 'bg-gradient-to-r from-transparent via-blue-400 to-transparent'
        }`}
      />

      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-6">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            data-active="true"
            className={`vault-spring-trigger ${neonToneClass} w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 pointer-events-none transition-[background-color,border-color,color,transform] duration-300 ${
              isVerified
                ? p.isMono
                  ? 'bg-white text-black border-white scale-105'
                  : 'bg-emerald-500/20 border-emerald-400/70 text-emerald-400 scale-105'
                : p.accentIconBox
            }`}
          >
            <span className="relative block w-6 h-6 z-10">
              <span className="vault-morph-icon" data-active={!isVerified ? 'true' : 'false'}>
                {isSecret ? <ShieldAlert size={21} /> : <Lock size={20} />}
              </span>
              <span className="vault-morph-icon" data-active={isVerified ? 'true' : 'false'}>
                {isVerified && <MorphCheckIcon size={23} withRing />}
              </span>
            </span>
          </div>
          <div className="min-w-0">
            <h2 className={`text-xl font-semibold leading-tight truncate vault-font-display ${p.heading}`}>
              {showResetMode
                ? isSecret ? 'Recover Secret Vault' : 'Recover Main Vault'
                : titleOverride
                  ? titleOverride
                  : !initialized
                    ? isSecret ? 'Initialize Secret Vault' : 'Initialize TechVanta Vault'
                    : isSecret ? 'Secret Vault' : 'TechVanta Vault'}
            </h2>
            <p className={`text-xs mt-1 leading-relaxed font-medium ${p.muted}`}>
              {showResetMode
                ? 'Verify ownership to set a new independent password.'
                : subtitleOverride
                  ? subtitleOverride
                  : !initialized
                    ? isSecret
                      ? 'Choose a unique password separate from the Main Vault.'
                      : 'Set an encrypted access password (8+ characters).'
                    : isSecret
                      ? 'Isolated secondary layer · Separate credentials required.'
                      : 'Encrypted workspace · Sign in to access synced files and notes.'}
            </p>
          </div>
        </div>
        {onClose && !embedded && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Vault"
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${p.muted} ${p.hoverBg}`}
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Error / Lockout Alert */}
      {error && (
        <div
          role="alert"
          className={`mb-5 px-3.5 py-3 rounded-xl border text-xs flex flex-col gap-2 ${p.dangerBox}`}
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <span>{error}</span>
              {lockoutSec > 0 && (
                <span className="block mt-1 font-semibold tabular-nums">
                  Retry available in {lockoutSec}s.
                </span>
              )}
            </div>
          </div>
          {needsReload && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className={`self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${p.secondaryBtn}`}
            >
              <RefreshCw size={13} />
              <span>Reload Page</span>
            </button>
          )}
        </div>
      )}

      {/* Forms */}
      {showResetMode ? (
        <form onSubmit={handleResetSubmit} className="space-y-4">
          {ownerGoogleResetAvailable && onOwnerGoogleReset && adminResetAvailable && onAdminResetPassword && (
            <div className={`grid grid-cols-2 gap-1 p-1 rounded-xl border ${p.border} ${p.subtleSurface}`}>
              <button
                type="button"
                onClick={() => { setResetMethod('google'); setError(null); }}
                className={`h-9 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  resetMethod === 'google' ? p.navActive : p.navIdle
                }`}
              >
                Owner Google
              </button>
              <button
                type="button"
                onClick={() => { setResetMethod('adminKey'); setError(null); }}
                className={`h-9 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  resetMethod === 'adminKey' ? p.navActive : p.navIdle
                }`}
              >
                Admin Key
              </button>
            </div>
          )}

          {resetMethod === 'adminKey' && (
            <div>
              <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Server Admin Key</label>
              <div className="relative">
                <input
                  ref={inputRef}
                  type={showResetPw ? 'text' : 'password'}
                  value={adminKey}
                  onChange={(e) => { setAdminKey(e.target.value); setError(null); }}
                  placeholder="Enter Admin Key"
                  autoComplete="off"
                  disabled={isSubmitting}
                  className={`w-full h-11 border rounded-xl pl-3.5 pr-11 text-sm outline-none transition-colors ${p.input}`}
                />
                <PasswordToggleButton
                  visible={showResetPw}
                  onToggle={() => setShowResetPw((v) => !v)}
                  ariaLabel={showResetPw ? 'Hide secret' : 'Show secret'}
                  accent={toggleAccent}
                  isLight={p.isLight}
                />
              </div>
            </div>
          )}

          <div>
            <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>New Password</label>
            <div className="relative">
              <input
                ref={resetMethod === 'google' ? inputRef : undefined}
                type={showResetPw ? 'text' : 'password'}
                value={resetNewPw}
                onChange={(e) => { setResetNewPw(e.target.value); setError(null); }}
                placeholder="Minimum 8 characters"
                autoComplete="new-password"
                disabled={isSubmitting}
                className={`w-full h-11 border rounded-xl pl-3.5 pr-12 text-sm outline-none transition-colors ${p.input}`}
              />
              <PasswordToggleButton
                visible={showResetPw}
                onToggle={() => setShowResetPw((v) => !v)}
                ariaLabel={showResetPw ? 'Hide password' : 'Show password'}
                accent={toggleAccent}
                isLight={p.isLight}
              />
            </div>
          </div>

          <div>
            <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Confirm New Password</label>
            <input
              type={showResetPw ? 'text' : 'password'}
              value={resetConfirmPw}
              onChange={(e) => { setResetConfirmPw(e.target.value); setError(null); }}
              placeholder="Re-enter new password"
              autoComplete="new-password"
              disabled={isSubmitting}
              className={`w-full h-11 border rounded-xl px-3.5 text-sm outline-none transition-colors ${p.input}`}
            />
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => { setShowResetMode(false); setError(null); }}
              disabled={isSubmitting}
              className={`h-11 px-4 rounded-xl text-sm font-medium transition-colors cursor-pointer ${p.secondaryBtn}`}
            >
              Back
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`flex-1 h-11 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 ${p.primaryBtn}`}
            >
              {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
              <span>
                {isSubmitting ? 'Verifying...' : resetMethod === 'google' ? 'Verify & Reset' : 'Reset & Unlock'}
              </span>
            </button>
          </div>
        </form>
      ) : !initialized ? (
        <form onSubmit={handleSetupSubmit} className="space-y-4">
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Create Access Password</label>
            <div className="relative">
              <input
                ref={inputRef}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(null); }}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                disabled={isSubmitting}
                className={`w-full h-11 border rounded-xl pl-3.5 pr-11 text-sm outline-none transition-colors ${p.input}`}
              />
              <PasswordToggleButton
                visible={showPassword}
                onToggle={() => setShowPassword((v) => !v)}
                ariaLabel={showPassword ? 'Hide password' : 'Show password'}
                accent={toggleAccent}
                isLight={p.isLight}
              />
            </div>
          </div>

          <div>
            <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>Confirm Password</label>
            <input
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => { setConfirmPassword(e.target.value); setError(null); }}
              placeholder="Re-enter password"
              autoComplete="new-password"
              disabled={isSubmitting}
              className={`w-full h-11 border rounded-xl px-3.5 text-sm outline-none transition-colors ${p.input}`}
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className={`w-full h-11 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 ${p.primaryBtn}`}
          >
            {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
            <span>{isSubmitting ? 'Saving...' : 'Save Password & Unlock'}</span>
          </button>
        </form>
      ) : (
        <form onSubmit={handleUnlockSubmit} className="space-y-4">
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${p.text}`}>
              {isSecret ? 'Secret Vault Password' : 'Vault Password'}
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                name={isSecret ? 'secret-vault-password' : 'vault-password'}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(null); setNeedsReload(false); }}
                onInput={(e) => {
                  const val = e.currentTarget.value;
                  if (val !== password) setPassword(val);
                  setError(null);
                  setNeedsReload(false);
                }}
                placeholder={isSecret ? 'Enter Secret Vault password' : 'Enter Main Vault password'}
                autoComplete={isSecret ? 'off' : 'current-password'}
                data-lpignore="true"
                data-1p-ignore="true"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                disabled={isSubmitting || lockoutSec > 0}
                className={`w-full h-12 border rounded-xl pl-3.5 pr-12 text-sm outline-none transition-colors disabled:opacity-50 ${p.input}`}
              />
              <PasswordToggleButton
                visible={showPassword}
                onToggle={() => setShowPassword((v) => !v)}
                ariaLabel={showPassword ? 'Hide password' : 'Show password'}
                size={17}
                accent={toggleAccent}
                isLight={p.isLight}
              />
            </div>
          </div>

          <div className="relative overflow-visible">
            {verifiedBurstKey > 0 && (
              <div
                key={verifiedBurstKey}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-30 overflow-visible"
              >
                <span
                  className="vault-burst-ring border-2"
                  style={{
                    left: burstOrigin.x,
                    top: burstOrigin.y,
                    borderColor: p.isMono ? '#FFFFFF' : isSecret ? '#A78BFA' : '#34D399'
                  }}
                />
                {burstParticles.map((pt) => (
                  <span
                    key={pt.id}
                    className="vault-burst-particle"
                    style={{
                      left: burstOrigin.x,
                      top: burstOrigin.y,
                      width: `${pt.size}px`,
                      height: `${pt.size}px`,
                      backgroundColor: pt.color,
                      boxShadow: `0 0 8px ${pt.color}`,
                      '--px': `${pt.dx}px`,
                      '--py': `${pt.dy}px`,
                      '--ps': `${pt.scale}`,
                      '--pd': `${pt.durationMs}ms`
                    } as React.CSSProperties}
                  />
                ))}
              </div>
            )}

            <button
              ref={submitBtnRef}
              type="submit"
              data-active={isVerified ? 'true' : undefined}
              onClick={(e) => {
                if (e.detail > 0 && submitBtnRef.current) {
                  const rect = submitBtnRef.current.getBoundingClientRect();
                  const relX = Math.max(10, Math.min(90, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
                  const relY = Math.max(15, Math.min(85, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
                  setBurstOrigin({ x: `${relX.toFixed(1)}%`, y: `${relY.toFixed(1)}%` });
                } else {
                  setBurstOrigin({ x: '50%', y: '50%' });
                }
              }}
              disabled={isSubmitting || isVerified || lockoutSec > 0}
              className={`vault-spring-trigger ${neonToneClass} w-full h-12 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-90 focus-visible:outline-none focus-visible:ring-2 transition-colors duration-300 ${
                isVerified
                  ? p.isMono
                    ? 'bg-white text-black shadow-[0_0_24px_rgba(255,255,255,0.45)]'
                    : 'bg-emerald-600 text-white shadow-[0_0_28px_rgba(16,185,129,0.5)]'
                  : p.primaryBtn
              }`}
            >
              <span className="relative z-10 block w-[18px] h-[18px] shrink-0">
                <span className="vault-morph-icon" data-active={!isVerified ? 'true' : 'false'}>
                  {isSubmitting ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : isSecret ? (
                    <ShieldAlert size={16} />
                  ) : (
                    <Lock size={16} />
                  )}
                </span>
                <span className="vault-morph-icon" data-active={isVerified ? 'true' : 'false'}>
                  {isVerified && <MorphCheckIcon size={18} />}
                </span>
              </span>
              <span className="relative z-10">
                {isVerified
                  ? 'Access granted'
                  : isSubmitting
                    ? 'Verifying credentials...'
                    : lockoutSec > 0
                      ? `Paused (${lockoutSec}s)`
                    : submitLabelOverride
                      ? submitLabelOverride
                      : isSecret
                        ? 'Unlock Secret Vault'
                        : 'Unlock Vault'}
              </span>
            </button>
          </div>

          {showViewerHint && !isSecret && (
            <p className={`text-[11px] text-center leading-relaxed ${p.subtle}`}>
              Sign in with Admin password for full control, or Viewer password for read-only access.
            </p>
          )}

          {((adminResetAvailable && onAdminResetPassword) || (ownerGoogleResetAvailable && onOwnerGoogleReset)) && (
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setResetMethod(ownerGoogleResetAvailable && onOwnerGoogleReset ? 'google' : 'adminKey');
                  setShowResetMode(true);
                  setError(null);
                  setAdminKey('');
                  setResetNewPw('');
                  setResetConfirmPw('');
                }}
                className={`text-xs font-medium transition-colors cursor-pointer underline underline-offset-4 ${p.text} hover:opacity-80`}
              >
                Forgot password? Recover access
              </button>
            </div>
          )}
        </form>
      )}

      {/* Security footnote */}
      <div className={`mt-6 pt-4 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium ${p.border} ${p.muted}`}>
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck size={13} className={p.accentText} />
          <span>AES-256-GCM encrypted</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Lock size={12} className={p.accentText} />
          <span>5-min idle auto-lock</span>
        </span>
      </div>

      {onBack && !embedded && (
        <button
          type="button"
          onClick={onBack}
          className={`mt-3 w-full h-10 rounded-xl text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer ${p.muted} ${p.hoverBg}`}
        >
          <ArrowLeft size={14} />
          <span>{isSecret ? 'Return to Main Vault' : 'Return to TechVanta'}</span>
        </button>
      )}
    </div>
  );

  const confettiOverlay = verifiedBurstKey > 0 ? (
    <div
      key={`confetti-${verifiedBurstKey}`}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-[140]"
    >
      {confettiPieces.map((piece) => (
        <span
          key={piece.id}
          className="vault-confetti-piece"
          style={{
            left: `${piece.leftPct}%`,
            top: `${piece.topPct}%`,
            width: `${piece.width}px`,
            height: `${piece.height}px`,
            backgroundColor: piece.color,
            '--cx': `${piece.cx}px`,
            '--cy': `${piece.cy}px`,
            '--cfall': `${piece.cfall}px`,
            '--crot': `${piece.crot}deg`,
            '--cdur': `${piece.durMs}ms`,
            '--cdelay': `${piece.delayMs}ms`
          } as React.CSSProperties}
        />
      ))}
    </div>
  ) : null;

  if (embedded) {
    return (
      <div className={`w-full min-h-[60vh] py-10 px-4 flex items-center justify-center ${p.authBackdrop}`}>
        {confettiOverlay}
        {card}
      </div>
    );
  }

  return (
    <div className={`min-h-[85vh] w-full flex items-center justify-center p-4 sm:p-6 ${p.authBackdrop}`}>
      {confettiOverlay}
      {card}
    </div>
  );
};
