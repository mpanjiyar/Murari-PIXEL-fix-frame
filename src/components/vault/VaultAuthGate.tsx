import React, { useState, useRef, useEffect } from 'react';
import {
  Lock,
  Shield,
  Eye,
  EyeOff,
  ArrowLeft,
  KeyRound,
  AlertCircle,
  Loader2,
  RefreshCw,
  X
} from 'lucide-react';
import { INVALID_PASSWORD_TEXT, sanitizePasswordInput } from './vaultTypes';
import { extractVaultErrorMessage } from './vaultApi';

interface VaultAuthGateProps {
  mode: 'vault' | 'private';
  initialized: boolean;
  adminResetAvailable: boolean;
  ownerGoogleResetAvailable?: boolean;
  externalError?: string | null;
  externalNeedsReload?: boolean;
  onUnlock: (password: string) => Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }>;
  onSetupPassword?: (password: string) => Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }>;
  onAdminResetPassword?: (adminKey: string, newPassword: string) => Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }>;
  onOwnerGoogleReset?: (newPassword: string) => Promise<{ ok: boolean; error?: string; needsPageReload?: boolean }>;
  onBack?: () => void;
  onClose?: () => void;
  embedded?: boolean;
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
  embedded = false
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(
    externalError ? extractVaultErrorMessage(externalError, '') || null : null
  );
  const [needsReload, setNeedsReload] = useState<boolean>(externalNeedsReload);

  // Reset mode state (supports Owner Google Verification & Admin Key)
  const [showResetMode, setShowResetMode] = useState(false);
  const [resetMethod, setResetMethod] = useState<'google' | 'adminKey'>(
    ownerGoogleResetAvailable && onOwnerGoogleReset ? 'google' : 'adminKey'
  );
  const [adminKey, setAdminKey] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetConfirmPw, setResetConfirmPw] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (externalError) {
      setError(extractVaultErrorMessage(externalError, 'An error occurred. Please try again.'));
    }
  }, [externalError]);

  useEffect(() => {
    if (externalNeedsReload) {
      setNeedsReload(true);
    }
  }, [externalNeedsReload]);

  useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [mode, showResetMode, initialized]);

  const isPrivate = mode === 'private';
  const accentText = isPrivate ? 'text-rose-400' : 'text-[#FF5500]';
  const accentBg = isPrivate ? 'bg-rose-600 hover:bg-rose-500' : 'bg-[#FF5500] hover:bg-[#e84d00]';
  const accentRing = isPrivate ? 'focus:border-rose-500' : 'focus:border-[#FF5500]';

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Always prefer live DOM value over React state so mobile IME composition and password-manager autofill never truncate input
    const domValue = inputRef.current?.value;
    const raw = typeof domValue === 'string' && domValue.length > 0 ? domValue : password;
    const cleaned = sanitizePasswordInput(raw);
    if (!cleaned) {
      setError(isPrivate ? 'Please enter the Private Folder password.' : 'Please enter your Vault password.');
      setNeedsReload(false);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setNeedsReload(false);
    try {
      const result = await onUnlock(cleaned);
      if (!result.ok) {
        setError(extractVaultErrorMessage(result.error, INVALID_PASSWORD_TEXT));
        setNeedsReload(Boolean(result.needsPageReload));
      } else {
        setPassword('');
        setNeedsReload(false);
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
    setNeedsReload(false);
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
      setNeedsReload(false);
      try {
        const result = await onOwnerGoogleReset(cleanedNew);
        if (!result.ok) {
          setError(extractVaultErrorMessage(result.error, 'Could not verify owner Google account.'));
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
    const domAdminKey = inputRef.current?.value;
    const rawKey = typeof domAdminKey === 'string' && domAdminKey.length > 0 ? domAdminKey : adminKey;
    const cleanedKey = sanitizePasswordInput(rawKey);
    if (!cleanedKey) {
      setError('Please enter your Admin Key.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setNeedsReload(false);
    try {
      const result = await onAdminResetPassword(cleanedKey, cleanedNew);
      if (!result.ok) {
        setError(extractVaultErrorMessage(result.error, 'Could not reset password. Please check your Admin Key.'));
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
    <div className="w-full max-w-md bg-[#0f111a] border border-white/10 rounded-xl p-6 sm:p-7 shadow-2xl">
      <div className="flex items-start justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
              isPrivate
                ? 'bg-rose-500/10 border-rose-500/25 text-rose-400'
                : 'bg-[#FF5500]/10 border-[#FF5500]/25 text-[#FF5500]'
            }`}
          >
            {isPrivate ? <Shield size={18} /> : <Lock size={18} />}
          </div>
          <div>
            <h2 className="text-base font-semibold text-white tracking-tight">
              {showResetMode
                ? isPrivate
                  ? 'Reset Private Folder Password'
                  : 'Reset Vault Password'
                : !initialized
                  ? isPrivate
                    ? 'Set Private Folder Password'
                    : 'Set Vault Password'
                  : isPrivate
                    ? 'Private Folder'
                    : 'TechVanta Vault'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {showResetMode
                ? 'Verify with your server Admin Key to set a new password.'
                : !initialized
                  ? 'Create a password with at least 8 characters.'
                  : isPrivate
                    ? 'Independent second-layer authentication required.'
                    : 'Enter your Vault password to unlock your workspace.'}
            </p>
          </div>
        </div>
        {onClose && !embedded && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 px-3.5 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex flex-col gap-2"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-400" />
            <span className="leading-relaxed">
              {typeof error === 'string' ? error : extractVaultErrorMessage(error, 'An error occurred. Please try again.')}
            </span>
          </div>
          {needsReload && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 text-xs font-medium transition-colors cursor-pointer"
            >
              <RefreshCw size={13} />
              <span>Refresh Page</span>
            </button>
          )}
        </div>
      )}

      {showResetMode ? (
        <form onSubmit={handleResetSubmit} className="space-y-3.5">
          {ownerGoogleResetAvailable && onOwnerGoogleReset && adminResetAvailable && onAdminResetPassword && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#090b11] border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setResetMethod('google');
                  setError(null);
                }}
                className={`h-8 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  resetMethod === 'google'
                    ? 'bg-white/12 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Owner Google
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetMethod('adminKey');
                  setError(null);
                }}
                className={`h-8 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  resetMethod === 'adminKey'
                    ? 'bg-white/12 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Admin Key
              </button>
            </div>
          )}

          {resetMethod === 'adminKey' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Admin Key</label>
              <div className="relative">
                <input
                  ref={inputRef}
                  type={showResetPw ? 'text' : 'password'}
                  value={adminKey}
                  onChange={(e) => {
                    setAdminKey(e.target.value);
                    setError(null);
                  }}
                  placeholder="Enter server Admin Key"
                  autoComplete="off"
                  disabled={isSubmitting}
                  className={`w-full h-11 bg-[#090b11] border border-white/15 ${accentRing} rounded-lg pl-3.5 pr-11 text-sm text-white placeholder-slate-500 outline-none transition-colors`}
                />
                <button
                  type="button"
                  onClick={() => setShowResetPw((v) => !v)}
                  aria-label={showResetPw ? 'Hide characters' : 'Show characters'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                >
                  {showResetPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">New Password</label>
            <div className="relative">
              <input
                ref={resetMethod === 'google' ? inputRef : undefined}
                type={showResetPw ? 'text' : 'password'}
                value={resetNewPw}
                onChange={(e) => {
                  setResetNewPw(e.target.value);
                  setError(null);
                }}
                placeholder="Minimum 8 characters"
                autoComplete="new-password"
                disabled={isSubmitting}
                className={`w-full h-11 bg-[#090b11] border border-white/15 ${accentRing} rounded-lg pl-3.5 pr-11 text-sm text-white placeholder-slate-500 outline-none transition-colors`}
              />
              <button
                type="button"
                onClick={() => setShowResetPw((v) => !v)}
                aria-label={showResetPw ? 'Hide characters' : 'Show characters'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              >
                {showResetPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Confirm New Password</label>
            <input
              type={showResetPw ? 'text' : 'password'}
              value={resetConfirmPw}
              onChange={(e) => {
                setResetConfirmPw(e.target.value);
                setError(null);
              }}
              placeholder="Re-enter new password"
              autoComplete="new-password"
              disabled={isSubmitting}
              className={`w-full h-11 bg-[#090b11] border border-white/15 ${accentRing} rounded-lg px-3.5 text-sm text-white placeholder-slate-500 outline-none transition-colors`}
            />
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setShowResetMode(false);
                setError(null);
              }}
              disabled={isSubmitting}
              className="h-11 px-4 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-sm font-medium text-slate-200 transition-colors cursor-pointer"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`flex-1 h-11 rounded-lg ${accentBg} text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50`}
            >
              {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
              <span>
                {isSubmitting
                  ? 'Verifying...'
                  : resetMethod === 'google'
                    ? 'Verify with Google & Reset'
                    : 'Reset & Unlock'}
              </span>
            </button>
          </div>
        </form>
      ) : !initialized ? (
        <form onSubmit={handleSetupSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Create Password</label>
            <div className="relative">
              <input
                ref={inputRef}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                disabled={isSubmitting}
                className={`w-full h-11 bg-[#090b11] border border-white/15 ${accentRing} rounded-lg pl-3.5 pr-11 text-sm text-white placeholder-slate-500 outline-none transition-colors`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Confirm Password</label>
            <input
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setError(null);
              }}
              placeholder="Re-enter password"
              autoComplete="new-password"
              disabled={isSubmitting}
              className={`w-full h-11 bg-[#090b11] border border-white/15 ${accentRing} rounded-lg px-3.5 text-sm text-white placeholder-slate-500 outline-none transition-colors`}
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className={`w-full h-11 rounded-lg ${accentBg} text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50`}
          >
            {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Lock size={16} />}
            <span>{isSubmitting ? 'Saving...' : 'Save Password & Unlock'}</span>
          </button>
        </form>
      ) : (
        <form onSubmit={handleUnlockSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              {isPrivate ? 'Private Folder Password' : 'Vault Password'}
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                name={isPrivate ? 'private-folder-password' : 'vault-password'}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                  setNeedsReload(false);
                }}
                onInput={(e) => {
                  const val = e.currentTarget.value;
                  if (val !== password) {
                    setPassword(val);
                  }
                  setError(null);
                  setNeedsReload(false);
                }}
                placeholder={isPrivate ? 'Enter Private Folder password' : 'Enter Vault password'}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                disabled={isSubmitting}
                className={`w-full h-11 bg-[#090b11] border border-white/15 ${accentRing} rounded-lg pl-3.5 pr-11 text-sm text-white placeholder-slate-500 outline-none transition-colors`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className={`w-full h-11 rounded-lg ${accentBg} text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50`}
          >
            {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Lock size={16} />}
            <span>
              {isSubmitting
                ? 'Verifying...'
                : isPrivate
                  ? 'Unlock Private Folder'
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
                className={`text-xs text-slate-400 hover:${accentText} underline underline-offset-4 transition-colors cursor-pointer`}
              >
                Forgot password? Reset Password
              </button>
            </div>
          )}
        </form>
      )}

      {onBack && !embedded && (
        <div className="mt-5 pt-4 border-t border-white/10">
          <button
            type="button"
            onClick={onBack}
            className="w-full h-10 rounded-lg text-xs font-medium text-slate-400 hover:text-white hover:bg-white/5 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <ArrowLeft size={14} />
            <span>{isPrivate ? 'Back to Main Vault' : 'Return to TechVanta'}</span>
          </button>
        </div>
      )}
    </div>
  );

  if (embedded) {
    return <div className="py-6 flex items-center justify-center">{card}</div>;
  }

  return (
    <div className="min-h-full w-full flex items-center justify-center p-4 sm:p-6 bg-[#080a0f]">
      {card}
    </div>
  );
};
