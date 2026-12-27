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
        ? 'bg-[radial-gradient(ellipse_at_top,_rgba(124,58,237,0.08),_transparent_52%),#F6F4FB] text-slate-900'
        : 'bg-[radial-gradient(ellipse_at_top,_color-mix(in_srgb,var(--brand-accent)_5%,transparent),_transparent_50%),#F8FAFC] text-slate-900',
      authBackdrop: isSecret
        ? 'bg-[radial-gradient(ellipse_at_top,_rgba(124,58,237,0.12),_transparent_58%),#F5F2FB]'
        : 'bg-[radial-gradient(ellipse_at_top,_color-mix(in_srgb,var(--brand-accent)_7%,transparent),_transparent_55%),#F8FAFC]',
      sidebarBg: isSecret ? 'bg-white border-violet-200/80' : 'bg-white border-slate-200',
      headerBg: isSecret ? 'bg-white/95 border-violet-200/80 backdrop-blur-md' : 'bg-white/95 border-slate-200 backdrop-blur-md',
      panel: isSecret
        ? 'bg-white border-violet-200/80 shadow-[0_1px_2px_rgba(76,29,149,0.04),0_8px_20px_-14px_rgba(76,29,149,0.12)]'
        : 'bg-white border-slate-200/95 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_20px_-14px_rgba(15,23,42,0.09)]',
      panelAlt: isSecret ? 'bg-violet-50/70 border-violet-200/70' : 'bg-slate-50 border-slate-200/85',
      modalBg: isSecret
        ? 'bg-white border-violet-200 shadow-2xl shadow-violet-950/15 text-slate-900'
        : 'bg-white border-slate-200 shadow-2xl shadow-slate-900/15 text-slate-900',
      modalFooterBg: isSecret ? 'bg-violet-50/55 border-violet-100' : 'bg-slate-50 border-slate-200',
      overlayBg: 'bg-slate-950/45 backdrop-blur-sm',
      dropdownBg: 'bg-white border-slate-200 shadow-xl shadow-slate-900/12 text-slate-800',
      border: isSecret ? 'border-violet-200/80' : 'border-slate-200',
      divider: isSecret ? 'divide-violet-100' : 'divide-slate-100',
      heading: 'text-slate-950',
      text: 'text-slate-800',
      muted: 'text-slate-600',
      subtle: 'text-slate-500',
      hoverBg: isSecret ? 'hover:bg-violet-50' : 'hover:bg-slate-100',
      subtleSurface: isSecret ? 'bg-violet-50/75' : 'bg-slate-100/90',
      navActive: isSecret
        ? 'bg-violet-600/10 text-violet-800 font-semibold border border-violet-300/75'
        : 'bg-brand/10 text-brand font-semibold border border-brand/25',
      navIdle: 'text-slate-600 hover:text-slate-950 hover:bg-slate-100/90 border border-transparent',
      primaryBtn: isSecret
        ? 'bg-violet-600 hover:bg-violet-700 text-white shadow-sm shadow-violet-600/20 focus-visible:ring-violet-500/50'
        : 'bg-brand hover:bg-brand-hover text-white shadow-sm shadow-brand/20 focus-visible:ring-brand/50',
      secondaryBtn: 'bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 hover:text-slate-950',
      accentText: isSecret ? 'text-violet-700' : 'text-brand',
      accentIconBox: isSecret
        ? 'bg-violet-50 border-violet-200/90 text-violet-700'
        : 'bg-brand/10 border-brand/20 text-brand',
      accentDotColor: isSecret ? '#7C3AED' : 'var(--brand-accent)',
      accentProgress: isSecret ? 'bg-violet-600' : 'bg-brand',
      focusBorder: isSecret ? 'focus:border-violet-500' : 'focus:border-brand',
      input: isSecret
        ? 'bg-white border-slate-300/90 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-violet-600'
        : 'bg-white border-slate-300/90 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand',
      selectOption: 'bg-white text-slate-900',
      dropzoneIdle: 'border-slate-300 bg-slate-50 hover:border-slate-400',
      dropzoneActive: isSecret ? 'border-violet-500 bg-violet-50' : 'border-brand bg-brand/5',
      secretNavIdle: 'bg-violet-50/95 border-violet-300/90 text-violet-900 shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_2px_6px_-2px_rgba(124,58,237,0.16),0_6px_14px_-8px_rgba(76,29,149,0.2)] hover:bg-violet-100 hover:border-violet-400 hover:shadow-[0_1px_0_rgba(255,255,255,0.95)_inset,0_6px_16px_-6px_rgba(124,58,237,0.28)]',
      secretNavActive: 'bg-violet-600 border-violet-500 text-white shadow-[0_1px_0_rgba(255,255,255,0.28)_inset,0_10px_24px_-8px_rgba(124,58,237,0.62)]',
      secretAccentText: 'text-violet-700',
      tableHeadBg: isSecret ? 'bg-violet-50/70 text-slate-600' : 'bg-slate-50 text-slate-600',
      tableRowHover: isSecret ? 'hover:bg-violet-50/45' : 'hover:bg-slate-50',
      dangerBtn: 'bg-rose-600 hover:bg-rose-700 text-white',
      warningBtn: 'bg-amber-600 hover:bg-amber-700 text-white',
      dangerTextBtn: 'text-rose-700 hover:bg-rose-50 border-rose-200/80 hover:border-rose-300',
      dangerBox: 'bg-rose-50 border-rose-200 text-rose-800',
      warningBox: 'bg-amber-50 border-amber-200 text-amber-900',
      successBox: 'bg-emerald-50 border-emerald-200 text-emerald-800',
      infoBox: 'bg-slate-50 border-slate-200 text-slate-700',
      cardHover: isSecret
        ? 'hover:border-violet-400/80 hover:shadow-md hover:shadow-violet-950/5'
        : 'hover:border-slate-300 hover:shadow-md hover:shadow-slate-900/5',
      emptyIconBox: 'bg-slate-100 border-slate-200 text-slate-500',
      toastInfo: 'bg-white/95 border-slate-200 text-slate-900 shadow-lg',
      toastSuccess: 'bg-emerald-50/95 border-emerald-200 text-emerald-900 shadow-lg',
      toastError: 'bg-rose-50/95 border-rose-200 text-rose-900 shadow-lg',
      ringOffset: 'ring-offset-white',
      monoFont: 'vault-font-ui'
    };
  }

  if (isMono) {
    return {
      mode,
      isLight: false,
      isMono: true,
      isSecret,
      shellBg: 'bg-black text-zinc-100 vault-font-mono',
      authBackdrop: 'bg-black vault-font-mono',
      sidebarBg: 'bg-[#09090B] border-zinc-800',
      headerBg: 'bg-[#09090B]/95 border-zinc-800 backdrop-blur-md',
      panel: isSecret ? 'bg-[#0C0C0E] border-zinc-600' : 'bg-[#0C0C0E] border-zinc-800',
      panelAlt: 'bg-[#050507] border-zinc-800',
      modalBg: isSecret ? 'bg-[#0C0C0E] border-zinc-500 shadow-2xl text-zinc-100' : 'bg-[#0C0C0E] border-zinc-700 shadow-2xl text-zinc-100',
      modalFooterBg: 'bg-black border-zinc-800',
      overlayBg: 'bg-black/82 backdrop-blur-sm',
      dropdownBg: 'bg-[#0C0C0E] border-zinc-700 shadow-2xl text-zinc-100',
      border: isSecret ? 'border-zinc-700' : 'border-zinc-800',
      divider: 'divide-zinc-800',
      heading: 'text-white',
      text: 'text-zinc-100',
      muted: 'text-zinc-300',
      subtle: 'text-zinc-400',
      hoverBg: 'hover:bg-zinc-900',
      subtleSurface: 'bg-zinc-900/90',
      navActive: 'bg-white text-black font-semibold border border-white',
      navIdle: 'text-zinc-300 hover:text-white hover:bg-zinc-900 border border-transparent',
      primaryBtn: 'bg-white hover:bg-zinc-200 text-black font-semibold focus-visible:ring-zinc-400',
      secondaryBtn: 'bg-black hover:bg-zinc-900 border border-zinc-700 text-zinc-200 hover:text-white',
      accentText: 'text-white',
      accentIconBox: 'bg-zinc-900 border-zinc-700 text-white',
      accentDotColor: '#F4F4F5',
      accentProgress: 'bg-white',
      focusBorder: 'focus:border-white',
      input: 'bg-black border-zinc-700 text-white placeholder:text-zinc-500 focus:border-white',
      selectOption: 'bg-[#0C0C0E] text-white',
      dropzoneIdle: 'border-zinc-700 bg-black hover:border-zinc-400',
      dropzoneActive: 'border-white bg-zinc-900',
      secretNavIdle: 'bg-zinc-950 border-zinc-600 text-zinc-100 shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_4px_14px_-6px_rgba(0,0,0,0.75)] hover:border-zinc-200 hover:bg-zinc-900',
      secretNavActive: 'bg-white border-white text-black font-semibold shadow-[0_8px_24px_-8px_rgba(255,255,255,0.38)]',
      secretAccentText: 'text-zinc-100',
      tableHeadBg: 'bg-black text-zinc-400',
      tableRowHover: 'hover:bg-zinc-900/80',
      dangerBtn: 'bg-zinc-100 hover:bg-white text-black font-semibold',
      warningBtn: 'bg-zinc-200 hover:bg-white text-black font-semibold',
      dangerTextBtn: 'text-zinc-200 hover:text-white hover:bg-zinc-900 border-zinc-700 hover:border-zinc-400',
      dangerBox: 'bg-zinc-900 border-zinc-600 text-zinc-100',
      warningBox: 'bg-zinc-900 border-zinc-600 text-zinc-100',
      successBox: 'bg-zinc-900 border-zinc-600 text-zinc-100',
      infoBox: 'bg-zinc-900 border-zinc-700 text-zinc-200',
      cardHover: 'hover:border-zinc-400',
      emptyIconBox: 'bg-zinc-900 border-zinc-700 text-zinc-300',
      toastInfo: 'bg-[#0C0C0E] border-zinc-600 text-white shadow-xl',
      toastSuccess: 'bg-[#0C0C0E] border-zinc-300 text-white shadow-xl',
      toastError: 'bg-[#0C0C0E] border-zinc-500 text-white shadow-xl',
      ringOffset: 'ring-offset-black',
      monoFont: 'vault-font-mono'
    };
  }

  // 'normal' — Refined obsidian/slate + electric-blue Main Vault,
  // with elevated obsidian + royal violet strictly for SECRET VAULT
  return {
    mode,
    isLight: false,
    isMono: false,
    isSecret,
    shellBg: isSecret
      ? 'bg-[radial-gradient(ellipse_at_top,_rgba(139,92,246,0.16),_transparent_54%),#080611] text-slate-100'
      : 'bg-[radial-gradient(ellipse_at_top_right,_rgba(59,130,246,0.14),_transparent_52%),#060911] text-slate-100',
    authBackdrop: isSecret
      ? 'bg-[radial-gradient(ellipse_at_top,_rgba(139,92,246,0.20),_transparent_58%),#07050F]'
      : 'bg-[radial-gradient(ellipse_at_top,_rgba(59,130,246,0.18),_transparent_56%),#060911]',
    sidebarBg: isSecret ? 'bg-[#0D0919] border-violet-400/20' : 'bg-[#0A0F1A] border-slate-800/90',
    headerBg: isSecret ? 'bg-[#0D0919]/92 border-violet-400/20 backdrop-blur-md' : 'bg-[#0A0F1A]/92 border-slate-800/90 backdrop-blur-md',
    panel: isSecret
      ? 'bg-[#120D22] border-violet-400/20 shadow-[0_8px_24px_-18px_rgba(46,16,101,0.85)]'
      : 'bg-[#0E1525] border-slate-800 shadow-[0_8px_24px_-18px_rgba(2,6,23,0.9)]',
    panelAlt: isSecret ? 'bg-[#18112D] border-violet-400/18' : 'bg-[#131C30] border-slate-800/90',
    modalBg: isSecret
      ? 'bg-[#110C1F] border-violet-400/30 shadow-2xl shadow-black/85 text-slate-100'
      : 'bg-[#0D1424] border-slate-700/80 shadow-2xl shadow-black/85 text-slate-100',
    modalFooterBg: isSecret ? 'bg-[#0A0714]/90 border-violet-400/18' : 'bg-[#090E19]/95 border-slate-800',
    overlayBg: 'bg-black/78 backdrop-blur-[4px]',
    dropdownBg: 'bg-[#101829] border-slate-700/85 shadow-2xl shadow-black/85 text-slate-100',
    border: isSecret ? 'border-violet-400/18' : 'border-slate-800/90',
    divider: isSecret ? 'divide-violet-400/12' : 'divide-slate-800/85',
    heading: 'text-slate-50',
    text: 'text-slate-200',
    muted: 'text-slate-300',
    subtle: 'text-slate-400',
    hoverBg: isSecret ? 'hover:bg-violet-500/14' : 'hover:bg-slate-800/80',
    subtleSurface: isSecret ? 'bg-violet-500/10' : 'bg-slate-800/55',
    navActive: isSecret
      ? 'bg-violet-500/20 text-white font-semibold border border-violet-400/35'
      : 'bg-blue-500/18 text-white font-semibold border border-blue-400/35',
    navIdle: 'text-slate-300 hover:text-white hover:bg-slate-800/65 border border-transparent',
    primaryBtn: isSecret
      ? 'bg-violet-600 hover:bg-violet-500 text-white shadow-sm shadow-violet-950/50 focus-visible:ring-violet-400/70'
      : 'bg-blue-600 hover:bg-blue-500 text-white shadow-sm shadow-blue-950/50 focus-visible:ring-blue-400/70',
    secondaryBtn: 'bg-slate-800/75 hover:bg-slate-700/85 border border-slate-700/90 text-slate-100 hover:text-white',
    accentText: isSecret ? 'text-violet-300' : 'text-sky-400',
    accentIconBox: isSecret
      ? 'bg-violet-500/16 border-violet-400/32 text-violet-200'
      : 'bg-blue-500/16 border-blue-400/32 text-sky-300',
    accentDotColor: isSecret ? '#A78BFA' : '#38BDF8',
    accentProgress: isSecret ? 'bg-violet-500' : 'bg-blue-500',
    focusBorder: isSecret ? 'focus:border-violet-400' : 'focus:border-sky-400',
    input: isSecret
      ? 'bg-[#090612] border-violet-400/25 text-white placeholder:text-slate-400 focus:border-violet-400 focus:bg-[#0D081B]'
      : 'bg-[#080D18] border-slate-700/90 text-white placeholder:text-slate-400 focus:border-sky-400 focus:bg-[#0C1323]',
    selectOption: 'bg-[#0E1525] text-white',
    dropzoneIdle: 'border-slate-700 bg-[#080D18]/80 hover:border-sky-400/60',
    dropzoneActive: isSecret ? 'border-violet-400 bg-violet-500/14' : 'border-sky-400 bg-blue-500/14',
    secretNavIdle: 'bg-violet-500/[0.12] border-violet-400/40 text-violet-100 shadow-[0_1px_0_rgba(221,214,254,0.22)_inset,0_4px_14px_-6px_rgba(76,29,149,0.55),0_10px_22px_-12px_rgba(139,92,246,0.45)] hover:bg-violet-500/22 hover:border-violet-300/75 hover:shadow-[0_1px_0_rgba(221,214,254,0.34)_inset,0_8px_24px_-8px_rgba(139,92,246,0.62)]',
    secretNavActive: 'bg-violet-600/35 border-violet-300/80 text-white shadow-[0_1px_0_rgba(255,255,255,0.26)_inset,0_10px_28px_-10px_rgba(139,92,246,0.75)]',
    secretAccentText: 'text-violet-300',
    tableHeadBg: isSecret ? 'bg-[#0C0818] text-slate-300' : 'bg-[#0A101D] text-slate-300',
    tableRowHover: isSecret ? 'hover:bg-violet-500/[0.08]' : 'hover:bg-slate-800/45',
    dangerBtn: 'bg-rose-600 hover:bg-rose-500 text-white',
    warningBtn: 'bg-amber-600 hover:bg-amber-500 text-white',
    dangerTextBtn: 'text-rose-300 hover:text-white hover:bg-rose-500/18 border-rose-400/25 hover:border-rose-400/45',
    dangerBox: 'bg-rose-500/12 border-rose-400/30 text-rose-100',
    warningBox: 'bg-amber-500/12 border-amber-400/30 text-amber-100',
    successBox: 'bg-emerald-500/12 border-emerald-400/30 text-emerald-100',
    infoBox: 'bg-blue-500/12 border-blue-400/30 text-sky-100',
    cardHover: isSecret
      ? 'hover:border-violet-400/50 hover:shadow-[0_12px_28px_-18px_rgba(139,92,246,0.45)]'
      : 'hover:border-sky-400/45 hover:shadow-[0_12px_28px_-18px_rgba(59,130,246,0.4)]',
    emptyIconBox: 'bg-slate-800/70 border-slate-700 text-sky-300',
    toastInfo: 'bg-[#0E1628]/95 border-slate-700 text-slate-100 shadow-2xl',
    toastSuccess: 'bg-[#09201B]/95 border-emerald-400/35 text-emerald-100 shadow-2xl',
    toastError: 'bg-[#241016]/95 border-rose-400/35 text-rose-100 shadow-2xl',
    ringOffset: 'ring-offset-[#0E1525]',
    monoFont: 'vault-font-ui'
  };
}
