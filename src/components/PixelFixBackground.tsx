import React from 'react';
import { Laptop, Cpu, HardDrive, Layers, Settings } from 'lucide-react';

interface PixelFixBackgroundProps {
  currentTheme: 'normal' | 'mono' | 'light';
}

const THEME_STYLES = {
  normal: {
    accentColor: 'text-brand/10',
    primaryShape: 'border-brand/10 bg-brand/2',
    gridColor: 'border-white/5',
    circuitColor: 'stroke-brand/15',
    nodeFill: 'fill-brand/30',
    textAccent: 'text-brand',
  },
  mono: {
    accentColor: 'text-zinc-400/5',
    primaryShape: 'border-zinc-500/10 bg-zinc-500/1',
    gridColor: 'border-zinc-800/5 dark:border-white/5',
    circuitColor: 'stroke-zinc-500/5 dark:stroke-white/5',
    nodeFill: 'fill-zinc-400/20',
    textAccent: 'text-zinc-400',
  },
  light: {
    accentColor: 'text-brand/8',
    primaryShape: 'border-slate-300/30 bg-slate-100/50',
    gridColor: 'border-slate-200/50',
    circuitColor: 'stroke-brand/20',
    nodeFill: 'fill-brand/25',
    textAccent: 'text-brand',
  },
};

export const PixelFixBackground: React.FC<PixelFixBackgroundProps> = React.memo(({ currentTheme }) => {
  const style = THEME_STYLES[currentTheme] || THEME_STYLES.normal;

  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none z-0">
      {/* Abstract Grid Backdrop (lightweight on all viewports) */}
      <div className={`absolute inset-0 opacity-40 dark:opacity-20 grid grid-cols-6 h-full w-full border-l border-t ${style.gridColor}`}>
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
        <div className={`border-r border-b ${style.gridColor}`} />
      </div>

      {/* Decorative Tech Layer (hidden on small mobile viewports to keep scrolling silky smooth) */}
      <div className="hidden md:block absolute inset-0">
        <svg className="absolute inset-0 w-full h-full opacity-55 pointer-events-none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M 50 150 L 180 150 L 240 210 L 240 350 L 190 400"
            fill="none"
            className={`${style.circuitColor} animate-flow-dash`}
            strokeWidth="1.5"
          />
          <circle cx="50" cy="150" r="3" className={style.nodeFill} />
          <circle cx="190" cy="400" r="2.5" className={style.nodeFill} />

          <path
            d="M 950 200 L 850 200 L 780 270 L 780 420 L 840 480"
            fill="none"
            className={`${style.circuitColor} animate-flow-dash`}
            strokeWidth="1.5"
          />
          <circle cx="950" cy="200" r="3" className={style.nodeFill} />
          <circle cx="840" cy="480" r="2.5" className={style.nodeFill} />

          <path
            d="M 120 750 L 220 750 L 280 690 L 400 690"
            fill="none"
            className={`${style.circuitColor} animate-flow-dash`}
            strokeWidth="1.5"
          />
          <circle cx="120" cy="750" r="3" className={style.nodeFill} />
          <circle cx="400" cy="690" r="2.5" className={style.nodeFill} />
        </svg>

        <div className="absolute top-[10%] left-[8%] animate-float-tech-1 opacity-70">
          <div className={`p-5 rounded-2xl border ${style.primaryShape} flex flex-col items-center gap-2`}>
            <Laptop className={`w-14 h-14 ${style.accentColor}`} strokeWidth={1} />
            <div className="text-center">
              <span className="text-[9px] uppercase tracking-wider block font-bold opacity-30">HOST SYSTEM</span>
              <span className="text-[7.5px] font-mono tracking-widest block opacity-25">ONLINE // DOORSTEP</span>
            </div>
          </div>
        </div>

        <div className="absolute top-[15%] right-[10%] animate-float-tech-2 opacity-75">
          <div className={`p-4 rounded-3xl border ${style.primaryShape} flex flex-col items-center gap-1.5`}>
            <Cpu className={`w-16 h-16 ${style.accentColor}`} strokeWidth={0.8} />
            <div className="text-center">
              <span className="text-[10px] font-black uppercase tracking-wider block opacity-40">INTEL/AMD X64</span>
              <span className={`text-[7.5px] font-mono tracking-widest block opacity-30 ${style.textAccent}`}>DIAGNOSTIC ENG</span>
            </div>
          </div>
        </div>

        <div className="absolute top-[40%] left-[5%] w-32 h-44 overflow-hidden border border-black/5 dark:border-white/5 rounded-xl bg-black/5 dark:bg-black/20 p-2.5 opacity-25">
          <div className="relative h-full overflow-hidden">
            <div className={`animate-ticker font-mono text-[6.5px] ${style.textAccent} leading-normal uppercase space-y-1 py-1`}>
              <p>&gt; sys_init init_process</p>
              <p>&gt; load windows_11_os</p>
              <p>&gt; check network_config</p>
              <p>&gt; latency 14ms</p>
              <p>&gt; speedup optimization</p>
              <p>&gt; repair office_2024</p>
              <p>&gt; status normal_ok</p>
              <p>&gt; hardware_audit complete</p>
              <p>&gt; active connection_true</p>
              <p>&gt; sys_init init_process</p>
              <p>&gt; load windows_11_os</p>
              <p>&gt; check network_config</p>
            </div>
          </div>
        </div>

        <div className="absolute top-[45%] right-[8%] animate-float-tech-1 opacity-60">
          <div className={`p-4 rounded-xl border ${style.primaryShape} flex items-center gap-3`}>
            <HardDrive className={`w-10 h-10 ${style.accentColor}`} strokeWidth={1} />
            <div className="border-l border-slate-300 dark:border-zinc-700/45 pl-2.5">
              <span className="text-[8.5px] uppercase tracking-wider block font-bold opacity-30">NVME BACKUP</span>
              <span className="text-[7px] font-mono block opacity-20">HEALTH: 100% EXCELLENT</span>
            </div>
          </div>
        </div>

        <div className="absolute bottom-[20%] left-[11%] animate-float-tech-2 opacity-65">
          <div className={`p-4 rounded-2xl border ${style.primaryShape} flex flex-col items-center gap-2`}>
            <Layers className={`w-10 h-10 ${style.accentColor}`} strokeWidth={1.2} />
            <div className="text-center">
              <span className="text-[9px] uppercase tracking-wider block font-bold opacity-30">OS INTERFACE</span>
              <span className="text-[7px] font-mono block opacity-25">GENUINE CONFIG // CERT</span>
            </div>
          </div>
        </div>

        <div className="absolute bottom-[15%] right-[14%] animate-float-tech-1 opacity-50">
          <div className="relative">
            <Settings className={`w-16 h-16 ${style.accentColor} animate-rotate-slow`} strokeWidth={0.8} />
          </div>
        </div>
      </div>
    </div>
  );
});

PixelFixBackground.displayName = 'PixelFixBackground';
