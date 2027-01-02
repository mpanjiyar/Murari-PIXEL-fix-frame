import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Home,
  Wrench,
  Camera,
  Shield,
  Image,
  Calculator,
  Keyboard,
  Film,
  QrCode,
  ShoppingBag,
  Cpu,
  Volume2,
  Zap,
  Phone,
  BookOpen,
  LayoutDashboard,
  Sun,
  CornerDownLeft,
  X
} from 'lucide-react';

export interface CommandItem {
  id: string;
  label: string;
  description: string;
  group: 'Pages' | 'Tools' | 'Guides' | 'Actions';
  keywords: string[];
  icon: React.ComponentType<{ size?: number; className?: string }>;
  onSelect: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  currentTheme: 'normal' | 'mono' | 'light';
  onNavigateTab: (tab: string) => void;
  onOpenVault: () => void;
  onOpenReelsPack: () => void;
  onCycleTheme: () => void;
  onOpenAdmin: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  currentTheme,
  onNavigateTab,
  onOpenVault,
  onOpenReelsPack,
  onCycleTheme,
  onOpenAdmin
}) => {
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(rawQuery.trim().toLowerCase()), 90);
    return () => window.clearTimeout(timer);
  }, [rawQuery]);

  useEffect(() => {
    if (isOpen) {
      setRawQuery('');
      setDebouncedQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const commands = useMemo<CommandItem[]>(
    () => [
      { id: 'home', label: 'Home', description: 'Main portfolio overview', group: 'Pages', keywords: ['start', 'main', 'portfolio'], icon: Home, onSelect: () => onNavigateTab('home') },
      { id: 'pixelfix', label: 'Pixel Fix IT Services', description: 'Laptop repair, OS & diagnostics', group: 'Pages', keywords: ['repair', 'laptop', 'it', 'windows'], icon: Wrench, onSelect: () => onNavigateTab('pixelfix') },
      { id: 'pixelframe', label: 'Pixel Frame Studio', description: 'Photography, Photo Resizer & QR Studio', group: 'Pages', keywords: ['photo', 'camera', 'wedding', 'studio'], icon: Camera, onSelect: () => onNavigateTab('pixelframe') },
      { id: 'gallery', label: 'Portfolio Gallery', description: 'Browse photography showcase', group: 'Pages', keywords: ['photos', 'images', 'album'], icon: Image, onSelect: () => onNavigateTab('gallery') },
      { id: 'packages', label: 'Packages & Pricing', description: 'IT & photography service packages', group: 'Pages', keywords: ['price', 'cost', 'plans', 'rates'], icon: ShoppingBag, onSelect: () => onNavigateTab('packages') },
      { id: 'affiliate', label: 'Recommended Gear', description: 'Curated laptops, cameras & accessories', group: 'Pages', keywords: ['gear', 'shop', 'amazon', 'flipkart'], icon: ShoppingBag, onSelect: () => onNavigateTab('affiliate') },
      { id: 'about', label: 'About Murari', description: 'Background, skills & credentials', group: 'Pages', keywords: ['bio', 'profile'], icon: BookOpen, onSelect: () => onNavigateTab('about') },
      { id: 'contact', label: 'Book a Service / Contact', description: 'Doorstep & studio booking', group: 'Pages', keywords: ['book', 'call', 'whatsapp', 'email'], icon: Phone, onSelect: () => onNavigateTab('contact') },

      { id: 'vault', label: 'TechVanta Vault', description: 'Encrypted notes, files & documents', group: 'Tools', keywords: ['secure', 'notes', 'files', 'storage', 'vault'], icon: Shield, onSelect: onOpenVault },
      { id: 'resizer', label: 'Photo Resizer & Optimizer', description: 'Resize, compress & convert to WebP', group: 'Tools', keywords: ['resize', 'compress', 'webp', 'image', 'kb'], icon: Image, onSelect: () => onNavigateTab('pixelframe') },
      { id: 'qr', label: 'QR Studio', description: 'Create & print custom QR codes', group: 'Tools', keywords: ['qr', 'code', 'upi', 'qi'], icon: QrCode, onSelect: () => onNavigateTab('pixelframe') },
      { id: 'calculator', label: 'Smart Calculator', description: 'Standard, GST & currency converter', group: 'Tools', keywords: ['gst', 'currency', 'math', 'calc'], icon: Calculator, onSelect: () => onNavigateTab('calculator') },
      { id: 'typing', label: 'Typing Speed Test', description: 'WPM & accuracy practice', group: 'Tools', keywords: ['wpm', 'keyboard', 'speed'], icon: Keyboard, onSelect: () => onNavigateTab('typing') },
      { id: 'reels', label: '150K+ Reels Pack', description: 'Browse & order short-form bundle', group: 'Tools', keywords: ['offer', 'puja', 'bundle', 'shorts', 'video'], icon: Film, onSelect: onOpenReelsPack },

      { id: 'bios', label: 'BIOS Boot Keys Guide', description: 'Manufacturer BIOS & boot menu keys', group: 'Guides', keywords: ['f2', 'f12', 'del', 'boot', 'uefi'], icon: Cpu, onSelect: () => onNavigateTab('bios') },
      { id: 'beep', label: 'PC Beep Codes Guide', description: 'Motherboard diagnostic beeps', group: 'Guides', keywords: ['bios', 'sound', 'post', 'hardware'], icon: Volume2, onSelect: () => onNavigateTab('beep') },
      { id: 'smps', label: 'SMPS Diagnostic Guide', description: 'Power supply troubleshooting', group: 'Guides', keywords: ['psu', 'power', 'voltage'], icon: Zap, onSelect: () => onNavigateTab('smps') },

      { id: 'theme', label: 'Switch Theme', description: `Current: ${currentTheme} (click to cycle)`, group: 'Actions', keywords: ['dark', 'light', 'mono', 'color'], icon: Sun, onSelect: onCycleTheme },
      { id: 'admin', label: 'Admin Dashboard', description: 'Manage orders, vault & site settings', group: 'Actions', keywords: ['manage', 'settings', 'orders', 'dashboard'], icon: LayoutDashboard, onSelect: onOpenAdmin }
    ],
    [currentTheme, onCycleTheme, onNavigateTab, onOpenAdmin, onOpenReelsPack, onOpenVault]
  );

  const filtered = useMemo(() => {
    if (!debouncedQuery) return commands;
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(debouncedQuery) ||
        cmd.description.toLowerCase().includes(debouncedQuery) ||
        cmd.group.toLowerCase().includes(debouncedQuery) ||
        cmd.keywords.some((k) => k.includes(debouncedQuery))
    );
  }, [commands, debouncedQuery]);

  useEffect(() => {
    setActiveIndex(0);
  }, [debouncedQuery]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].onSelect();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, filtered, isOpen, onClose]);

  if (!isOpen) return null;

  const isLight = currentTheme === 'light';
  const isMono = currentTheme === 'mono';

  const panelClass = isLight
    ? 'bg-white border-slate-200 text-slate-900 shadow-2xl'
    : isMono
      ? 'bg-zinc-950 border-zinc-800 text-white shadow-2xl'
      : 'bg-[#12121a] border-white/10 text-white shadow-2xl';
  const borderClass = isLight ? 'border-slate-200' : isMono ? 'border-zinc-800' : 'border-white/10';
  const mutedClass = isLight ? 'text-slate-500' : 'text-zinc-400';
  const activeRowClass = isLight
    ? 'bg-slate-100 text-slate-900'
    : isMono
      ? 'bg-zinc-800 text-white'
      : 'bg-white/10 text-white';

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center pt-[12vh] px-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`w-full max-w-xl rounded-2xl border overflow-hidden ${panelClass}`}>
        <div className={`flex items-center gap-3 px-4 h-12 border-b ${borderClass}`}>
          <Search size={16} className={mutedClass} />
          <input
            ref={inputRef}
            type="text"
            value={rawQuery}
            onChange={(e) => setRawQuery(e.target.value)}
            placeholder="Jump to a page, tool, or action..."
            aria-label="Search commands"
            className={`flex-1 bg-transparent text-sm outline-none ${isLight ? 'placeholder:text-slate-400' : 'placeholder:text-zinc-500'}`}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className={`p-1 rounded-lg cursor-pointer ${mutedClass} ${isLight ? 'hover:bg-slate-100' : 'hover:bg-white/10'}`}
          >
            <X size={15} />
          </button>
        </div>

        <div className="max-h-[58vh] overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className={`py-10 text-center text-xs ${mutedClass}`}>
              No matching pages or actions for &ldquo;{rawQuery}&rdquo;.
            </div>
          ) : (
            filtered.map((cmd, idx) => {
              const Icon = cmd.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    cmd.onSelect();
                    onClose();
                  }}
                  className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    isSelected ? activeRowClass : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon size={15} className={`shrink-0 ${isSelected ? '' : mutedClass}`} />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{cmd.label}</div>
                      <div className={`text-[11px] truncate ${mutedClass}`}>{cmd.description}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[10px] ${mutedClass}`}>{cmd.group}</span>
                    {isSelected && <CornerDownLeft size={12} className={mutedClass} />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className={`px-4 py-2 border-t flex items-center justify-between text-[10px] ${borderClass} ${mutedClass}`}>
          <span>Use ↑ ↓ to navigate · Enter to open · Esc to close</span>
          <span className="font-mono">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
