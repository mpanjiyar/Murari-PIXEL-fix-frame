import React, { useState, useRef, useEffect } from 'react';
import {
  Lock,
  ShieldAlert,
  Eye,
  EyeOff,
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

interface VaultAuthGateProps {
  mode: 'vault' | 'private';
  initialized: boolean;
  adminResetAvailable: boolean;
  ownerGoogleResetAvailable?: boolean;
  externalError?: string | null;
  externalNeedsReload?: boolean;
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

  const [showResetMode, setShowResetMode] = useState(false);
  const [resetMethod, setResetMethod] = useState<'google' | 'adminKey'>(
    ownerGoogleResetAvailable && onOwnerGoogleReset ? 'google' : 'adminKey'
  );
  const [adminKey, setAdminKey] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetConfirmPw, setResetConfirmPw] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const isSecret = mode === 'private';
  const p = getVaultPalette(currentTheme, isSecret);

  useEffect(() => {
    if (externalError) setError(extractVaultErrorMessage(externalError, 'Unable to verify credentials.'));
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
      } else {
        setPassword('');
        setLockoutSec(0);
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

  const card = (
    <div
      className={`relative w-full max-w-[440px] rounded-2xl border backdrop-blur-xl shadow-2xl p-6 sm:p-8 motion-safe:animate-[fadeIn_0.22s_ease-out] ${p.panel} ${p.monoFont}`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-6">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${p.accentIconBox}`}>
            {isSecret ? <ShieldAlert size={20} /> : <Lock size={20} />}
          </div>
          <div className="min-w-0">
            <h2 className={`text-lg font-semibold tracking-tight truncate ${p.heading}`}>
              {showResetMode
                ? isSecret ? 'Recover Secret Vault' : 'Recover Main Vault'
                : !initialized
                  ? isSecret ? 'Initialize Secret Vault' : 'Initialize TechVanta Vault'
                  : isSecret ? 'Secret Vault' : 'TechVanta Vault'}
            </h2>
            <p className={`text-xs mt-0.5 leading-relaxed ${p.muted}`}>
              {showResetMode
                ? 'Verify ownership to set a new independent password.'
                : !initialized
                  ? isSecret
                    ? 'Choose a unique password separate from the Main Vault.'
                    : 'Set an encrypted access password (8+ characters).'
                  : isSecret
                    ? 'Isolated secondary layer · Separate credentials required.'
                    : 'Encrypted workspace · Sign in to access files and notes.'}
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
                <button
                  type="button"
                  onClick={() => setShowResetPw((v) => !v)}
                  aria-label={showResetPw ? 'Hide secret' : 'Show secret'}
                  className={`absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center cursor-pointer ${p.muted}`}
                >
                  {showResetPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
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
                className={`w-full h-11 border rounded-xl pl-3.5 pr-11 text-sm outline-none transition-colors ${p.input}`}
              />
              <button
                type="button"
                onClick={() => setShowResetPw((v) => !v)}
                aria-label={showResetPw ? 'Hide password' : 'Show password'}
                className={`absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center cursor-pointer ${p.muted}`}
              >
                {showResetPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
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
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className={`absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center cursor-pointer ${p.muted}`}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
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
                autoComplete={isSecret ? 'new-password' : 'off'}
                data-lpignore="true"
                data-1p-ignore="true"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                disabled={isSubmitting || lockoutSec > 0}
                className={`w-full h-12 border rounded-xl pl-3.5 pr-12 text-sm outline-none transition-colors disabled:opacity-50 ${p.input}`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className={`absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center cursor-pointer ${p.muted}`}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || lockoutSec > 0}
            className={`w-full h-12 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 ${p.primaryBtn}`}
          >
            {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : isSecret ? <ShieldAlert size={16} /> : <Lock size={16} />}
            <span>
              {isSubmitting
                ? 'Verifying credentials...'
                : lockoutSec > 0
                  ? `Paused (${lockoutSec}s)`
                  : isSecret
                    ? 'Unlock Secret Vault'
                    : 'Unlock Vault'}
            </span>
          </button>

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
                className={`text-xs transition-colors cursor-pointer underline underline-offset-4 ${p.muted} hover:opacity-80`}
              >
                Forgot password? Recover access
              </button>
            </div>
          )}
        </form>
      )}

      {/* Security footnote */}
      <div className={`mt-6 pt-4 border-t flex items-center justify-between text-[11px] ${p.border} ${p.subtle}`}>
        <span>AES-256 encrypted storage</span>
        <span>Auto-lock protected</span>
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

  if (embedded) {
    return (
      <div className={`w-full min-h-[60vh] py-10 px-4 flex items-center justify-center ${p.authBackdrop}`}>
        {card}
      </div>
    );
  }

  return (
    <div className={`min-h-[85vh] w-full flex items-center justify-center p-4 sm:p-6 ${p.authBackdrop}`}>
      {card}
    </div>
  );
};
