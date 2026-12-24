import React from 'react';
import { Camera, Aperture, Film, Image, Sparkles, Focus, Crop, Sliders } from 'lucide-react';

interface PixelFrameBackgroundProps {
  currentTheme: 'normal' | 'mono' | 'light';
}

const THEME_STYLES = {
  normal: {
    accentColor: 'text-brand/10',
    primaryShape: 'border-brand/10 bg-brand/2',
    textColor: 'text-brand/30',
    gridColor: 'border-white/5',
    badgeAccent: 'text-brand',
  },
  mono: {
    accentColor: 'text-zinc-400/5',
    primaryShape: 'border-zinc-500/10 bg-zinc-500/1',
    textColor: 'text-zinc-400/30',
    gridColor: 'border-zinc-800/5 dark:border-white/5',
    badgeAccent: 'text-zinc-400',
  },
  light: {
    accentColor: 'text-brand/6',
    primaryShape: 'border-slate-300/30 bg-slate-100/50',
    textColor: 'text-brand/20',
    gridColor: 'border-slate-200/50',
    badgeAccent: 'text-brand',
  },
};

export const PixelFrameBackground: React.FC<PixelFrameBackgroundProps> = React.memo(({ currentTheme }) => {
  const style = THEME_STYLES[currentTheme] || THEME_STYLES.normal;

  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none z-0">
      {/* Abstract Background Grid Layer */}
      <div className={`absolute inset-0 opacity-40 dark:opacity-20 grid grid-cols-6 h-full w-full border-l border-t ${style.gridColor}`}>
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
      </div>

      {/* Decorative photography background elements (hidden on small mobile screens for crisp GPU scrolling) */}
      <div className="hidden md:block absolute inset-0">
        <div className="absolute top-[8%] right-[10%] animate-float-1 opacity-70">
          <div className="flex flex-col items-center">
            <Aperture className={`w-32 h-32 ${style.accentColor} animate-rotate-slow`} strokeWidth={0.8} />
            <span className="text-[9px] uppercase font-mono tracking-[0.25em] opacity-25 mt-2">f/1.4 Focus Zone</span>
          </div>
        </div>

        <div className="absolute top-[35%] left-[8%] animate-float-2 opacity-60">
          <div className={`p-6 rounded-3xl border ${style.primaryShape} shadow-sm flex flex-col items-center gap-1.5`}>
            <Camera className={`w-14 h-14 ${style.accentColor}`} strokeWidth={1} />
            <div className="text-center">
              <span className="text-[10px] font-black uppercase tracking-wider block opacity-30">Candid Frame</span>
              <span className="text-[7.5px] font-mono tracking-widest block opacity-20">50MM PORTRAIT</span>
            </div>
          </div>
        </div>

        <div className="absolute bottom-[20%] right-[12%] animate-float-3 opacity-50">
          <div className={`p-5 rounded-2xl border ${style.primaryShape} flex items-center gap-3`}>
            <Film className={`w-12 h-12 ${style.accentColor}`} strokeWidth={1} />
            <div className="border-l border-slate-300 dark:border-zinc-700/40 pl-3">
              <span className="text-[9px] uppercase tracking-wider block font-bold opacity-30">RAW CINEMATIC</span>
              <span className="text-[8px] font-mono block opacity-20">4K 60FPS RECORD</span>
            </div>
          </div>
        </div>

        <div className="absolute bottom-[35%] left-[12%] animate-float-4 opacity-55">
          <div className={`w-36 h-44 p-2.5 rounded-xl border ${style.primaryShape} flex flex-col justify-between shadow-xs`}>
            <div className="relative flex-1 rounded-lg border border-dashed border-slate-300 dark:border-zinc-700/40 flex items-center justify-center bg-black/5 dark:bg-white/1">
              <Image className={`w-8 h-8 ${style.accentColor}`} strokeWidth={1} />
              <Focus className={`absolute top-1 left-1 w-3.5 h-3.5 ${style.textColor}`} />
              <Focus className={`absolute bottom-1 right-1 w-3.5 h-3.5 ${style.textColor} rotate-180`} />
            </div>
            <div className="pt-2 text-center">
              <div className="h-1 w-10 bg-slate-300 dark:bg-zinc-700/40 mx-auto rounded-full" />
              <span className="text-[8px] font-mono text-center opacity-35 mt-1 block">GOLDEN HOUR.RAW</span>
            </div>
          </div>
        </div>

        <div className="absolute top-[22%] left-[20%] animate-float-3 opacity-40">
          <Sparkles className={`w-6 h-6 ${style.accentColor}`} strokeWidth={1.5} />
        </div>

        <div className="absolute top-[5%] left-[5%] w-16 h-16 opacity-20 border-l-2 border-t-2 border-slate-400 dark:border-zinc-500/40 rounded-tl-lg" />
        <div className="absolute top-[5%] right-[5%] w-16 h-16 opacity-20 border-r-2 border-t-2 border-slate-400 dark:border-zinc-500/40 rounded-tr-lg" />
        <div className="absolute bottom-[5%] left-[5%] w-16 h-16 opacity-20 border-l-2 border-b-2 border-slate-400 dark:border-zinc-500/40 rounded-bl-lg" />
        <div className="absolute bottom-[5%] right-[5%] w-16 h-16 opacity-20 border-r-2 border-b-2 border-slate-400 dark:border-zinc-500/40 rounded-br-lg" />

        <div className="absolute top-[40%] right-[5%] flex flex-col items-center gap-1.5 animate-float-2 opacity-35">
          <Sliders className={`w-4 h-4 ${style.accentColor}`} strokeWidth={1.2} />
          <div className="flex flex-col items-center font-mono text-[7px] leading-none opacity-60 font-black space-y-1">
            <span className={style.textColor}>+2.0</span>
            <span className="opacity-35">|</span>
            <span className={style.textColor}>0.0 ◄</span>
            <span className="opacity-35">|</span>
            <span className="opacity-40">-2.0</span>
          </div>
        </div>

        <div className="absolute top-[4%] left-1/2 -translate-x-1/2 flex items-center gap-4 py-1.5 px-3 bg-black/5 dark:bg-white/1 border border-black/5 dark:border-white/5 rounded-full opacity-40">
          <div className="flex items-center gap-1.5">
            <Crop className={`w-3.5 h-3.5 ${style.badgeAccent}`} strokeWidth={1.5} />
            <span className="text-[8.5px] font-mono tracking-widest uppercase text-slate-500 dark:text-zinc-400 font-extrabold">CROP 3:2</span>
          </div>
          <span className={`text-[8.5px] font-mono tracking-widest ${style.badgeAccent} font-black uppercase`}>GRID: ACTIVE</span>
        </div>

        <div className="absolute inset-x-0 top-1/3 h-px border-t border-dashed border-slate-400/10 dark:border-white/5" />
        <div className="absolute inset-x-0 top-2/3 h-px border-t border-dashed border-slate-400/10 dark:border-white/5" />
        <div className="absolute inset-y-0 left-1/3 w-px border-l border-dashed border-slate-400/10 dark:border-white/5" />
        <div className="absolute inset-y-0 left-2/3 w-px border-l border-dashed border-slate-400/10 dark:border-white/5" />
      </div>
    </div>
  );
});

PixelFrameBackground.displayName = 'PixelFrameBackground';
