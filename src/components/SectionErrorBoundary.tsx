import React, { Component, ErrorInfo, ReactNode } from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { isChunkLoadError, attemptOneTimeChunkReload } from '../lib/lazyWithRetry';
import { logClientError } from '../services/clientErrorLogger';

interface SectionErrorBoundaryProps {
  children: ReactNode;
  sectionName?: string;
  currentTheme?: 'light' | 'normal' | 'mono';
  silent?: boolean;
  minHeight?: string;
}

interface SectionErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  retryKey: number;
}

/**
 * Component-level error boundary so a single failed lazy module (e.g. ReviewQRCode,
 * GallerySection, or an offline chunk) never crashes the entire application.
 */
export class SectionErrorBoundary extends Component<
  SectionErrorBoundaryProps,
  SectionErrorBoundaryState
> {
  constructor(props: SectionErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      retryKey: 0,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<SectionErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    const label = this.props.sectionName || 'Section';
    const isChunk = isChunkLoadError(error);

    if (isChunk) {
      // Only logs if automatic reload already ran and failed
      const reloaded = attemptOneTimeChunkReload(label);
      if (reloaded) return;
    }

    logClientError(error, {
      componentStack: errorInfo.componentStack || undefined,
      customTitle: `${isChunk ? 'Module Load Issue' : 'Section Error'} in ${label}`,
      severity: isChunk ? 'WARNING' : 'ERROR',
      type: 'CLIENT_RUNTIME_ERROR',
    }).catch(() => {});
  }

  handleRetry = () => {
    this.setState((prev) => ({
      hasError: false,
      error: null,
      retryKey: prev.retryKey + 1,
    }));
  };

  handleHardReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      if (this.props.silent) {
        return null;
      }

      const isLight = this.props.currentTheme === 'light';
      const isChunk = isChunkLoadError(this.state.error);
      const label = this.props.sectionName || 'This section';

      return (
        <div
          className={`w-full ${this.props.minHeight || 'min-h-[180px]'} flex flex-col items-center justify-center text-center gap-3 p-6 rounded-2xl border ${
            isLight
              ? 'bg-slate-50 border-slate-200 text-slate-700'
              : 'bg-zinc-900/60 border-white/10 text-zinc-300'
          }`}
          role="alert"
        >
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center ${
              isLight ? 'bg-amber-50 text-amber-600' : 'bg-amber-500/10 text-amber-400'
            }`}
          >
            <AlertTriangle size={20} />
          </div>
          <div className="space-y-1 max-w-sm">
            <h3
              className={`text-sm font-semibold ${
                isLight ? 'text-slate-900' : 'text-white'
              }`}
            >
              {isChunk ? `${label} needs a quick refresh` : `${label} couldn't load`}
            </h3>
            <p className={`text-xs leading-relaxed ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
              {isChunk
                ? 'A newer version of the site may be available, or your connection dropped briefly.'
                : 'Something interrupted this module. The rest of the website is working normally.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-brand hover:bg-brand-hover text-white transition-colors cursor-pointer"
            >
              <RefreshCw size={13} />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={this.handleHardReload}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                isLight
                  ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                  : 'bg-white/5 border-white/10 text-zinc-200 hover:bg-white/10'
              }`}
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
  }
}

export default SectionErrorBoundary;
