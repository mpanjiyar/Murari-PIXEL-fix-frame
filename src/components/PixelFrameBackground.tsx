import React from 'react';
import { Camera, Aperture, Film, Image } from 'lucide-react';

interface PixelFrameBackgroundProps {
  currentTheme: 'normal' | 'mono' | 'light';
}

const THEME_STYLES = {
  normal: {
    accentColor: 'text-brand/10',
    primaryShape: 'border-white/10 bg-white/[0.02]',
    gridColor: 'border-white/[0.04]',
  },
  mono: {
    accentColor: 'text-zinc-400/10',
    primaryShape: 'border-white/10 bg-white/[0.01]',
    gridColor: 'border-white/[0.04]',
  },
  light: {
    accentColor: 'text-slate-400/15',
    primaryShape: 'border-slate-200/70 bg-slate-100/50',
    gridColor: 'border-slate-200/60',
  },
};

/**
 * Lightweight static architectural grid background for Pixel Frame.
 * Continuous CSS float/rotate animations were removed so GPU compositing
 * stays idle during scrolling, image uploads, and photo editing.
 */
export const PixelFrameBackground: React.FC<PixelFrameBackgroundProps> = React.memo(({ currentTheme }) => {
  const style = THEME_STYLES[currentTheme] || THEME_STYLES.normal;

  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none z-0">
      {/* Subtle 6-column photography framing grid */}
      <div className={`absolute inset-0 opacity-45 dark:opacity-25 grid grid-cols-6 h-full w-full border-l border-t ${style.gridColor}`}>
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
      </div>

      {/* Minimal static viewfinder corner marks & subtle framing motifs (desktop only) */}
      <div className="hidden lg:block absolute inset-0">
        <Aperture className={`absolute top-[10%] right-[8%] w-28 h-28 ${style.accentColor}`} strokeWidth={0.75} />

        <div className={`absolute top-[36%] left-[6%] p-5 rounded-2xl border ${style.primaryShape} opacity-60`}>
          <Camera className={`w-10 h-10 ${style.accentColor}`} strokeWidth={1} />
        </div>

        <div className={`absolute bottom-[18%] right-[9%] p-4 rounded-2xl border ${style.primaryShape} opacity-50`}>
          <Film className={`w-9 h-9 ${style.accentColor}`} strokeWidth={1} />
        </div>

        <div className={`absolute bottom-[32%] left-[10%] p-4 rounded-2xl border ${style.primaryShape} opacity-50`}>
          <Image className={`w-9 h-9 ${style.accentColor}`} strokeWidth={1} />
        </div>

        <div className="absolute top-[5%] left-[5%] w-12 h-12 opacity-20 border-l border-t border-slate-400 dark:border-zinc-500/40" />
        <div className="absolute top-[5%] right-[5%] w-12 h-12 opacity-20 border-r border-t border-slate-400 dark:border-zinc-500/40" />
        <div className="absolute bottom-[5%] left-[5%] w-12 h-12 opacity-20 border-l border-b border-slate-400 dark:border-zinc-500/40" />
        <div className="absolute bottom-[5%] right-[5%] w-12 h-12 opacity-20 border-r border-b border-slate-400 dark:border-zinc-500/40" />
      </div>
    </div>
  );
});

PixelFrameBackground.displayName = 'PixelFrameBackground';
