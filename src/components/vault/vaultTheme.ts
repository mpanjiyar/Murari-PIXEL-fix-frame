export type VaultThemeMode = 'normal' | 'mono' | 'light';

export function resolveVaultTheme(raw?: string): VaultThemeMode {
  if (raw === 'light') return 'light';
  if (raw === 'mono') return 'mono';
  return 'normal';
}

export interface VaultPalette {
  mode: VaultThemeMode;
  isLight: boolean;
  isMono: boolean;
  isSecret: boolean;

  // Root & structural chrome
  shellBg: string;
  authBackdrop: string;
  sidebarBg: string;
  headerBg: string;
  panel: string;
  panelAlt: string;
  modalBg: string;
  modalFooterBg: string;
  overlayBg: string;
  dropdownBg: string;

  // Borders & dividers
  border: string;
  divider: string;

  // Typography
  heading: string;
  text: string;
  muted: string;
  subtle: string;

  // Surfaces & hover states
  hoverBg: string;
  subtleSurface: string;
  navActive: string;
  navIdle: string;

  // Accents & controls
  primaryBtn: string;
  secondaryBtn: string;
  accentText: string;
  accentIconBox: string;
  accentDotColor: string;
  accentProgress: string;
  focusBorder: string;
  input: string;
  selectOption: string;
  dropzoneIdle: string;
  dropzoneActive: string;

  // Secret Vault switch button (in Main Vault sidebar)
  secretNavIdle: string;
  secretNavActive: string;
  secretAccentText: string;

  // Tables
  tableHeadBg: string;
  tableRowHover: string;

  // Semantic helpers
  dangerBtn: string;
  warningBtn: string;
  dangerTextBtn: string;
  dangerBox: string;
  warningBox: string;
  successBox: string;
  infoBox: string;
  cardHover: string;
  emptyIconBox: string;
  toastInfo: string;
  toastSuccess: string;
  toastError: string;
  ringOffset: string;
  monoFont: string;
}

export function getVaultPalette(rawTheme?: string, isSecret = false): VaultPalette {
  const mode = resolveVaultTheme(rawTheme);
  const isLight = mode === 'light';
  const isMono = mode === 'mono';

  if (isLight) {
    return {
      mode,
      isLight: true,
      isMono: false,
      isSecret,
      shellBg: isSecret
        ? 'bg-[radial-gradient(ellipse_at_top,_rgba(124,58,237,0.09),_transparent_55%),#F8F7FC] text-slate-900'
        : 'bg-[radial-gradient(ellipse_at_top,_color-mix(in_srgb,var(--brand-accent)_7%,transparent),_transparent_52%),#FAF9F5] text-slate-900',
      authBackdrop: isSecret
        ? 'bg-[radial-gradient(ellipse_at_top,_rgba(124,58,237,0.12),_transparent_60%),#F6F4FB]'
        : 'bg-[radial-gradient(ellipse_at_top,_color-mix(in_srgb,var(--brand-accent)_9%,transparent),_transparent_58%),#FAF9F5]',
      sidebarBg: isSecret ? 'bg-white border-violet-200/85' : 'bg-white border-slate-200/90',
      headerBg: isSecret ? 'bg-white/95 border-violet-200/85 backdrop-blur-md' : 'bg-white/95 border-slate-200/90 backdrop-blur-md',
      panel: isSecret
        ? 'bg-white border-violet-200/85 shadow-[0_1px_3px_rgba(76,29,149,0.05),0_8px_24px_-14px_rgba(76,29,149,0.14)]'
        : 'bg-white border-slate-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_-16px_rgba(15,23,42,0.1)]',
      panelAlt: isSecret ? 'bg-violet-50/75 border-violet-200/80' : 'bg-slate-50/90 border-slate-200/80',
      modalBg: isSecret
        ? 'bg-white border-violet-200 shadow-2xl shadow-violet-950/15 text-slate-900'
        : 'bg-white border-slate-200 shadow-2xl shadow-slate-900/15 text-slate-900',
      modalFooterBg: isSecret ? 'bg-violet-50/50 border-violet-100' : 'bg-slate-50 border-slate-200',
      overlayBg: 'bg-slate-950/45 backdrop-blur-sm',
      dropdownBg: 'bg-white border-slate-200 shadow-xl shadow-slate-900/10 text-slate-700',
      border: isSecret ? 'border-violet-200/80' : 'border-slate-200',
      divider: isSecret ? 'divide-violet-100' : 'divide-slate-100',
      heading: 'text-slate-900',
      text: 'text-slate-800',
      muted: 'text-slate-600',
      subtle: 'text-slate-500',
      hoverBg: isSecret ? 'hover:bg-violet-50' : 'hover:bg-slate-100',
      subtleSurface: isSecret ? 'bg-violet-50/70' : 'bg-slate-100/80',
      navActive: isSecret
        ? 'bg-violet-600/12 text-violet-800 font-semibold border border-violet-300/60'
        : 'bg-brand/10 text-brand font-semibold border border-brand/20',
      navIdle: 'text-slate-600 hover:text-slate-900 hover:bg-slate-100',
      primaryBtn: isSecret
        ? 'bg-violet-600 hover:bg-violet-700 text-white shadow-sm shadow-violet-600/20 focus-visible:ring-violet-500/50'
        : 'bg-brand hover:bg-brand-hover text-white shadow-sm shadow-brand/20 focus-visible:ring-brand/50',
      secondaryBtn: 'bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 hover:text-slate-900',
      accentText: isSecret ? 'text-violet-700' : 'text-brand',
      accentIconBox: isSecret
        ? 'bg-violet-50 border-violet-200 text-violet-700'
        : 'bg-brand/10 border-brand/20 text-brand',
      accentDotColor: isSecret ? '#7C3AED' : 'var(--brand-accent)',
      accentProgress: isSecret ? 'bg-violet-600' : 'bg-brand',
      focusBorder: isSecret ? 'focus:border-violet-500' : 'focus:border-brand',
      input: isSecret
        ? 'bg-slate-50/80 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-violet-500'
        : 'bg-slate-50/80 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-brand',
      selectOption: 'bg-white text-slate-900',
      dropzoneIdle: 'border-slate-300 bg-slate-50/70 hover:border-slate-400',
      dropzoneActive: isSecret ? 'border-violet-500 bg-violet-50' : 'border-brand bg-brand/5',
      secretNavIdle: 'bg-violet-50 border-violet-200/90 text-violet-800 hover:bg-violet-100/90 hover:border-violet-300',
      secretNavActive: 'bg-violet-600 border-violet-600 text-white shadow-[0_8px_22px_-8px_rgba(124,58,237,0.55)]',
      secretAccentText: 'text-violet-700',
      tableHeadBg: isSecret ? 'bg-violet-50/60 text-slate-500' : 'bg-slate-50 text-slate-500',
      tableRowHover: isSecret ? 'hover:bg-violet-50/40' : 'hover:bg-slate-50',
      dangerBtn: 'bg-rose-600 hover:bg-rose-700 text-white',
      warningBtn: 'bg-amber-600 hover:bg-amber-700 text-white',
      dangerTextBtn: 'text-rose-700 hover:bg-rose-50 border-transparent hover:border-rose-200',
      dangerBox: 'bg-rose-50 border-rose-200 text-rose-800',
      warningBox: 'bg-amber-50 border-amber-200 text-amber-900',
      successBox: 'bg-emerald-50 border-emerald-200 text-emerald-800',
      infoBox: 'bg-slate-50 border-slate-200 text-slate-700',
      cardHover: isSecret
        ? 'hover:border-violet-400/70 hover:shadow-md hover:shadow-violet-900/5'
        : 'hover:border-brand/50 hover:shadow-md hover:shadow-slate-900/5',
      emptyIconBox: 'bg-slate-100 border-slate-200 text-slate-400',
      toastInfo: 'bg-white/95 border-slate-200 text-slate-900 shadow-lg',
      toastSuccess: 'bg-emerald-50/95 border-emerald-200 text-emerald-900 shadow-lg',
      toastError: 'bg-rose-50/95 border-rose-200 text-rose-900 shadow-lg',
      ringOffset: 'ring-offset-white',
      monoFont: ''
    };
  }

  if (isMono) {
    return {
      mode,
      isLight: false,
      isMono: true,
      isSecret,
      shellBg: 'bg-black text-zinc-100 font-mono',
      authBackdrop: 'bg-black font-mono',
      sidebarBg: 'bg-zinc-950 border-zinc-800',
      headerBg: 'bg-zinc-950/95 border-zinc-800 backdrop-blur-md',
      panel: isSecret ? 'bg-zinc-950 border-zinc-600' : 'bg-zinc-950 border-zinc-800',
      panelAlt: 'bg-black border-zinc-800',
      modalBg: isSecret ? 'bg-zinc-950 border-zinc-500 shadow-2xl text-zinc-100' : 'bg-zinc-950 border-zinc-700 shadow-2xl text-zinc-100',
      modalFooterBg: 'bg-black border-zinc-800',
      overlayBg: 'bg-black/80 backdrop-blur-sm',
      dropdownBg: 'bg-zinc-950 border-zinc-700 shadow-2xl text-zinc-200',
      border: isSecret ? 'border-zinc-700' : 'border-zinc-800',
      divider: 'divide-zinc-800',
      heading: 'text-white',
      text: 'text-zinc-100',
      muted: 'text-zinc-300',
      subtle: 'text-zinc-400',
      hoverBg: 'hover:bg-zinc-900',
      subtleSurface: 'bg-zinc-900/90',
      navActive: 'bg-zinc-100 text-black font-bold',
      navIdle: 'text-zinc-400 hover:text-white hover:bg-zinc-900',
      primaryBtn: 'bg-zinc-100 hover:bg-white text-black font-bold focus-visible:ring-zinc-400',
      secondaryBtn: 'bg-black hover:bg-zinc-900 border border-zinc-700 text-zinc-200 hover:text-white',
      accentText: 'text-white',
      accentIconBox: 'bg-zinc-900 border-zinc-700 text-white',
      accentDotColor: '#F4F4F5',
      accentProgress: 'bg-zinc-100',
      focusBorder: 'focus:border-zinc-100',
      input: 'bg-black border-zinc-700 text-white placeholder-zinc-600 focus:border-white',
      selectOption: 'bg-zinc-950 text-white',
      dropzoneIdle: 'border-zinc-700 bg-black hover:border-zinc-400',
      dropzoneActive: 'border-white bg-zinc-900',
      secretNavIdle: 'bg-black border-zinc-700 text-zinc-200 hover:border-zinc-300',
      secretNavActive: 'bg-white border-white text-black font-bold',
      secretAccentText: 'text-zinc-200',
      tableHeadBg: 'bg-black text-zinc-400',
      tableRowHover: 'hover:bg-zinc-900/70',
      dangerBtn: 'bg-zinc-200 hover:bg-white text-black font-bold',
      warningBtn: 'bg-zinc-300 hover:bg-white text-black font-bold',
      dangerTextBtn: 'text-zinc-300 hover:text-white hover:bg-zinc-900 border-transparent hover:border-zinc-600',
      dangerBox: 'bg-zinc-900 border-zinc-600 text-zinc-100',
      warningBox: 'bg-zinc-900 border-zinc-600 text-zinc-100',
      successBox: 'bg-zinc-900 border-zinc-600 text-zinc-100',
      infoBox: 'bg-zinc-900 border-zinc-700 text-zinc-200',
      cardHover: 'hover:border-zinc-400',
      emptyIconBox: 'bg-zinc-900 border-zinc-700 text-zinc-400',
      toastInfo: 'bg-zinc-950 border-zinc-600 text-white shadow-xl',
      toastSuccess: 'bg-zinc-950 border-zinc-300 text-white shadow-xl',
      toastError: 'bg-zinc-950 border-zinc-500 text-white shadow-xl',
      ringOffset: 'ring-offset-black',
      monoFont: 'font-mono'
    };
  }

  // 'normal' — Futuristic obsidian/charcoal + electric-blue palette for Main Vault,
  // with elevated obsidian + deep violet strictly for SECRET VAULT
  return {
    mode,
    isLight: false,
    isMono: false,
    isSecret,
    shellBg: isSecret
      ? 'bg-[radial-gradient(ellipse_at_top,_rgba(139,92,246,0.20),_transparent_56%),#080510] text-slate-100'
      : 'bg-[radial-gradient(ellipse_at_top_right,_rgba(59,130,246,0.18),_transparent_52%),radial-gradient(ellipse_at_bottom_left,_rgba(14,165,233,0.10),_transparent_56%),#060A13] text-slate-100',
    authBackdrop: isSecret
      ? 'bg-[radial-gradient(ellipse_at_top,_rgba(139,92,246,0.24),_transparent_58%),#07040F]'
      : 'bg-[radial-gradient(ellipse_at_top,_rgba(59,130,246,0.22),_transparent_56%),radial-gradient(ellipse_at_bottom,_rgba(14,165,233,0.12),_transparent_62%),#050811]',
    sidebarBg: isSecret ? 'bg-[#0E091A] border-violet-400/20' : 'bg-[#090F1D] border-sky-300/[0.12]',
    headerBg: isSecret ? 'bg-[#0B0715]/95 border-violet-400/20 backdrop-blur-md' : 'bg-[#090F1D]/94 border-sky-300/[0.12] backdrop-blur-md',
    panel: isSecret
      ? 'bg-[#120D22] border-violet-400/[0.22] shadow-[0_1px_0_rgba(255,255,255,0.05)_inset,0_12px_32px_-20px_rgba(46,16,101,0.85)]'
      : 'bg-[#0D1424] border-sky-300/[0.14] shadow-[0_1px_0_rgba(186,230,253,0.07)_inset,0_12px_32px_-20px_rgba(2,6,23,0.92)]',
    panelAlt: isSecret ? 'bg-[#191230] border-violet-400/[0.22]' : 'bg-[#121B30] border-sky-300/[0.14]',
    modalBg: isSecret
      ? 'bg-[#110C1F] border-violet-400/32 shadow-2xl shadow-black/80 text-slate-100'
      : 'bg-[#0C1322] border-sky-300/[0.24] shadow-2xl shadow-black/85 text-slate-100',
    modalFooterBg: isSecret ? 'bg-[#0B0816]/85 border-violet-400/18' : 'bg-[#080D18]/92 border-sky-300/[0.1]',
    overlayBg: 'bg-black/75 backdrop-blur-[4px]',
    dropdownBg: 'bg-[#101829] border-sky-300/[0.2] shadow-2xl shadow-black/80 text-slate-100',
    border: isSecret ? 'border-violet-400/20' : 'border-sky-300/[0.13]',
    divider: isSecret ? 'divide-violet-400/14' : 'divide-sky-200/[0.09]',
    heading: 'text-white',
    text: 'text-slate-100',
    muted: 'text-slate-300',
    subtle: 'text-slate-400',
    hoverBg: isSecret ? 'hover:bg-violet-500/14' : 'hover:bg-sky-400/[0.09]',
    subtleSurface: isSecret ? 'bg-violet-500/12' : 'bg-sky-400/[0.07]',
    navActive: isSecret
      ? 'bg-violet-500/24 text-white font-semibold border border-violet-400/35'
      : 'bg-blue-500/22 text-white font-semibold border border-blue-400/35',
    navIdle: 'text-slate-300 hover:text-white hover:bg-sky-400/[0.07]',
    primaryBtn: isSecret
      ? 'bg-violet-600 hover:bg-violet-500 text-white shadow-sm shadow-violet-950/60 focus-visible:ring-violet-400/70'
      : 'bg-blue-600 hover:bg-blue-500 text-white shadow-sm shadow-blue-600/35 focus-visible:ring-blue-400/70',
    secondaryBtn: 'bg-slate-800/70 hover:bg-slate-700/80 border border-sky-300/[0.18] text-slate-100 hover:text-white',
    accentText: isSecret ? 'text-violet-300' : 'text-sky-400',
    accentIconBox: isSecret
      ? 'bg-violet-500/18 border-violet-400/35 text-violet-200'
      : 'bg-blue-500/18 border-blue-400/35 text-sky-300',
    accentDotColor: isSecret ? '#A78BFA' : '#38BDF8',
    accentProgress: isSecret ? 'bg-violet-500' : 'bg-sky-500',
    focusBorder: isSecret ? 'focus:border-violet-400/85' : 'focus:border-sky-400/85',
    input: isSecret
      ? 'bg-[#0A0713] border-violet-400/25 text-white placeholder-slate-400 focus:border-violet-400/90 focus:bg-[#0D0919]'
      : 'bg-[#080D18] border-sky-300/[0.2] text-white placeholder-slate-400 focus:border-sky-400/90 focus:bg-[#0B1222]',
    selectOption: 'bg-[#0D1424] text-white',
    dropzoneIdle: 'border-sky-300/[0.22] bg-[#080D18]/75 hover:border-sky-400/55',
    dropzoneActive: isSecret ? 'border-violet-400 bg-violet-500/14' : 'border-sky-400 bg-blue-500/14',
    secretNavIdle: 'bg-violet-500/[0.12] border-violet-400/32 text-violet-100 hover:bg-violet-500/22 hover:border-violet-400/60',
    secretNavActive: 'bg-violet-600/32 border-violet-400/75 text-white shadow-[0_8px_28px_-10px_rgba(139,92,246,0.68)]',
    secretAccentText: 'text-violet-300',
    tableHeadBg: isSecret ? 'bg-[#0D0919]/90 text-slate-300' : 'bg-[#080E1B]/95 text-slate-300',
    tableRowHover: isSecret ? 'hover:bg-violet-500/[0.08]' : 'hover:bg-sky-400/[0.06]',
    dangerBtn: 'bg-rose-600 hover:bg-rose-500 text-white',
    warningBtn: 'bg-amber-600 hover:bg-amber-500 text-white',
    dangerTextBtn: 'text-rose-200 hover:text-white hover:bg-rose-500/18 border-rose-400/20 hover:border-rose-400/40',
    dangerBox: 'bg-rose-500/12 border-rose-400/30 text-rose-100',
    warningBox: 'bg-amber-500/12 border-amber-400/30 text-amber-100',
    successBox: 'bg-emerald-500/12 border-emerald-400/30 text-emerald-100',
    infoBox: 'bg-blue-500/12 border-sky-400/28 text-sky-100',
    cardHover: isSecret
      ? 'hover:border-violet-400/55 hover:shadow-[0_12px_28px_-18px_rgba(139,92,246,0.5)]'
      : 'hover:border-sky-400/50 hover:shadow-[0_12px_28px_-18px_rgba(56,189,248,0.45)]',
    emptyIconBox: 'bg-sky-400/[0.08] border-sky-400/[0.18] text-sky-300',
    toastInfo: 'bg-[#0D1628]/95 border-sky-400/30 text-slate-100 shadow-2xl',
    toastSuccess: 'bg-[#09201B]/95 border-emerald-400/38 text-emerald-100 shadow-2xl',
    toastError: 'bg-[#241016]/95 border-rose-400/38 text-rose-100 shadow-2xl',
    ringOffset: 'ring-offset-[#0C1322]',
    monoFont: ''
  };
}
