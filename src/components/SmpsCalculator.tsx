import React, { useState, useMemo, useEffect, useRef } from 'react';
import { LagFreeInput } from './LagFreeInputs';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Cpu, 
  Zap, 
  Layers, 
  HardDrive, 
  Wind, 
  Sliders, 
  Info, 
  Plus, 
  Minus, 
  RotateCcw, 
  Check, 
  ShieldAlert, 
  TrendingUp, 
  Gauge, 
  Activity,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  Search,
  ChevronDown,
  X,
  ShieldCheck,
  AlertTriangle
} from 'lucide-react';
import { 
  CPU_DATABASE, 
  GPU_DATABASE, 
  CHIPSET_DATABASE, 
  CpuModel, 
  GpuModel, 
  MotherboardChipset 
} from './HardwareDb';
import WhatsAppIcon from './WhatsAppIcon';

interface SmpsCalculatorProps {
  currentTheme?: 'light' | 'dark' | 'mono' | 'normal' | string;
}

export default function SmpsCalculator({ currentTheme = 'normal' }: SmpsCalculatorProps) {
  // Theme helpers
  const isDark = currentTheme === 'dark' || currentTheme === 'mono' || currentTheme === 'normal';
  const isMono = currentTheme === 'mono';

  // 1. Processors (CPU) State
  const [selectedCpuId, setSelectedCpuId] = useState<string>(''); // Empty by default
  const [isCpuOpen, setIsCpuOpen] = useState(false);
  const [cpuSearch, setCpuSearch] = useState('');
  const [cpuCategory, setCpuCategory] = useState<string>('all');
  const [overclockCpu, setOverclockCpu] = useState(false);

  // 2. Graphics (GPU) State
  const [selectedGpuId, setSelectedGpuId] = useState<string>(''); // Empty by default
  const [isGpuOpen, setIsGpuOpen] = useState(false);
  const [gpuSearch, setGpuSearch] = useState('');
  const [gpuCategory, setGpuCategory] = useState<string>('all');
  const [overclockGpu, setOverclockGpu] = useState(false);

  // Refs and Click-Outside handler for dropdowns
  const cpuRef = useRef<HTMLDivElement>(null);
  const gpuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (cpuRef.current && !cpuRef.current.contains(event.target as Node)) {
        setIsCpuOpen(false);
      }
      if (gpuRef.current && !gpuRef.current.contains(event.target as Node)) {
        setIsGpuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // 3. Motherboard State (Linked dynamically to socket compatibility!)
  const [selectedChipsetId, setSelectedChipsetId] = useState<string>('b650');
  const [customFormFactor, setCustomFormFactor] = useState<'EATX' | 'ATX' | 'mATX' | 'ITX' | ''>('');

  // 4. Memory (RAM) State
  const [ramType, setRamType] = useState<'ddr5' | 'ddr4' | 'ddr3' | ''>('ddr5');
  const [ramSticks, setRamSticks] = useState<number>(2);
  const [ramProfile, setRamProfile] = useState<'standard' | 'xmp' | 'rgb'>('xmp');

  // 5. Storage State (Counters)
  const [nvmeGen5Count, setNvmeGen5Count] = useState(0);
  const [nvmeGen4Count, setNvmeGen4Count] = useState(1);
  const [sataSsdCount, setSataSsdCount] = useState(0);
  const [hdd7200Count, setHdd7200Count] = useState(0);
  const [hdd5400Count, setHdd5400Count] = useState(0);
  const [sasEnterpriseCount, setSasEnterpriseCount] = useState(0);

  // 6. Cooling Equipment
  const [coolingType, setCoolingType] = useState<string>('aio_240');
  const [caseFanType, setCaseFanType] = useState<'std_120' | 'argb_120' | 'std_140' | 'argb_140' | 'industrial'>('argb_120');
  const [caseFans, setCaseFans] = useState(3);

  // 7. Aesthetics & Add-ons
  const [rgbStrips, setRgbStrips] = useState(2);
  const [rgbController, setRgbController] = useState(true);
  const [usbHighDrawCount, setUsbHighDrawCount] = useState(1);

  // PCIe Expanders
  const [hasSoundCard, setHasSoundCard] = useState(false);
  const [hasCaptureCard, setHasCaptureCard] = useState(false);
  const [hasWifiCard, setHasWifiCard] = useState(false);

  // Headroom Overheads
  const [safetyMargin, setSafetyMargin] = useState<number>(25);

  // Selected Entities
  const selectedCpu = useMemo(() => CPU_DATABASE.find(c => c.id === selectedCpuId) || null, [selectedCpuId]);
  const selectedGpu = useMemo(() => GPU_DATABASE.find(g => g.id === selectedGpuId) || null, [selectedGpuId]);

  // AUTO-FILTER Motherboard compatibility based on selected CPU socket
  const compatibleChipsets = useMemo(() => {
    if (!selectedCpu) return CHIPSET_DATABASE;
    return CHIPSET_DATABASE.filter(board => board.socket === selectedCpu.socket);
  }, [selectedCpu]);

  // Adjust compatibility automatically when CPU socket changes
  useEffect(() => {
    if (selectedCpu) {
      const isStillCompatible = compatibleChipsets.some(chip => chip.id === selectedChipsetId);
      if (!isStillCompatible && compatibleChipsets.length > 0) {
        setSelectedChipsetId(compatibleChipsets[0].id);
        setCustomFormFactor('');
      }
    }
  }, [selectedCpu, compatibleChipsets, selectedChipsetId]);

  const selectedChipset = useMemo(() => CHIPSET_DATABASE.find(board => board.id === selectedChipsetId) || null, [selectedChipsetId]);

  // Smart baseline form factor
  const activeFormFactor = customFormFactor || (selectedChipset ? selectedChipset.formFactor : 'ATX');

  // Filtered lists for processors
  const filteredCpus = useMemo(() => {
    return CPU_DATABASE.filter(cpu => {
      const matchesSearch = cpu.name.toLowerCase().includes(cpuSearch.toLowerCase()) || 
                            cpu.socket.toLowerCase().includes(cpuSearch.toLowerCase()) ||
                            cpu.series.toLowerCase().includes(cpuSearch.toLowerCase());
      const matchesCategory = cpuCategory === 'all' || cpu.category === cpuCategory;
      return matchesSearch && matchesCategory;
    });
  }, [cpuSearch, cpuCategory]);

  const groupedCpus = useMemo(() => {
    const groups: { [key: string]: CpuModel[] } = {};
    filteredCpus.forEach(cpu => {
      if (!groups[cpu.series]) {
        groups[cpu.series] = [];
      }
      groups[cpu.series].push(cpu);
    });
    return groups;
  }, [filteredCpus]);

  // Filtered lists for Graphics
  const filteredGpus = useMemo(() => {
    return GPU_DATABASE.filter(gpu => {
      const matchesSearch = gpu.name.toLowerCase().includes(gpuSearch.toLowerCase()) || 
                            gpu.vram.toLowerCase().includes(gpuSearch.toLowerCase()) ||
                            gpu.series.toLowerCase().includes(gpuSearch.toLowerCase());
      const matchesCategory = gpuCategory === 'all' || gpu.category === gpuCategory;
      return matchesSearch && matchesCategory;
    });
  }, [gpuSearch, gpuCategory]);

  const groupedGpus = useMemo(() => {
    const groups: { [key: string]: GpuModel[] } = {};
    filteredGpus.forEach(gpu => {
      if (!groups[gpu.series]) {
        groups[gpu.series] = [];
      }
      groups[gpu.series].push(gpu);
    });
    return groups;
  }, [filteredGpus]);

  // Power Calculation Formulas
  const wattageBreakdown = useMemo(() => {
    // 1. Processor (CPU) Draw
    let cpuDraw = 0;
    if (selectedCpu) {
      cpuDraw = selectedCpu.peak;
      if (overclockCpu) cpuDraw += 50; // extra overclock overhead
    }

    // 2. Graphics (GPU) Draw
    let gpuDraw = 0;
    if (selectedGpu) {
      gpuDraw = selectedGpu.wattage;
      if (overclockGpu) gpuDraw += 80;
    }

    // 3. Motherboard Draw
    let moboDraw = 0;
    if (selectedChipset) {
      const motherboardBaselines = { EATX: 45, ATX: 35, mATX: 25, ITX: 18 };
      moboDraw = motherboardBaselines[activeFormFactor] || 30;
      if (selectedChipset.overclockSupport) {
        moboDraw += 15; // beefier VRM power draw
      }
    }

    // 4. Memory (RAM) Draw
    let ramDraw = 0;
    if (ramType) {
      const baseRamDraw = { ddr5: 4, ddr4: 3, ddr3: 3 }[ramType];
      let perStickDraw = baseRamDraw;
      if (ramProfile === 'xmp') perStickDraw += 2.5; // XMP/EXPO dynamic overhead
      if (ramProfile === 'rgb') perStickDraw += 4.5; // High-wattage RGB heatsinks
      ramDraw = ramSticks * perStickDraw;
    }

    // 5. Storage Draw
    const nvmeGen5Draw = nvmeGen5Count * 12;
    const nvmeGen4Draw = nvmeGen4Count * 7.5;
    const sataSsdDraw = sataSsdCount * 4;
    const hdd7200Draw = hdd7200Count * 10;
    const hdd5400Draw = hdd5400Count * 6;
    const sasEnterpriseDraw = sasEnterpriseCount * 15;
    const storageDraw = nvmeGen5Draw + nvmeGen4Draw + sataSsdDraw + hdd7200Draw + hdd5400Draw + sasEnterpriseDraw;

    // 6. Cooling Draw
    let coolingDraw = 0;
    const coolingBaseline = {
      stock: 4,
      air_single: 6,
      air_dual: 12,
      aio_120: 15,
      aio_240: 22,
      aio_360: 30,
      custom_loop: 35,
      extreme_loop: 60
    }[coolingType] || 0;
    coolingDraw += coolingBaseline;

    // Fans Draw
    const fanBaseline = {
      std_120: 2.0,
      argb_120: 3.5,
      std_140: 2.5,
      argb_140: 4.5,
      industrial: 8.0
    }[caseFanType] || 2.5;
    coolingDraw += caseFans * fanBaseline;

    // 7. Peripherals & Aesthetics
    let accessoriesDraw = 0;
    accessoriesDraw += rgbStrips * 4.5;
    if (rgbController) accessoriesDraw += 8;
    accessoriesDraw += usbHighDrawCount * 10;

    // PCIe add-on cards
    if (hasSoundCard) accessoriesDraw += 10;
    if (hasCaptureCard) accessoriesDraw += 15;
    if (hasWifiCard) accessoriesDraw += 12;

    const totalPeak = Math.round(cpuDraw + gpuDraw + moboDraw + ramDraw + storageDraw + coolingDraw + accessoriesDraw);

    return {
      cpu: cpuDraw,
      gpu: gpuDraw,
      mobo: moboDraw,
      ram: ramDraw,
      storage: storageDraw,
      cooling: coolingDraw,
      accessories: accessoriesDraw,
      totalPeak
    };
  }, [
    selectedCpu, overclockCpu,
    selectedGpu, overclockGpu,
    selectedChipset, activeFormFactor,
    ramType, ramSticks, ramProfile,
    nvmeGen5Count, nvmeGen4Count, sataSsdCount, hdd7200Count, hdd5400Count, sasEnterpriseCount,
    coolingType, caseFanType, caseFans,
    rgbStrips, rgbController, usbHighDrawCount,
    hasSoundCard, hasCaptureCard, hasWifiCard
  ]);

  const recommendedPower = useMemo(() => {
    if (wattageBreakdown.totalPeak === 0) {
      return { rawRecommended: 0, suggestedPsuSize: 0 };
    }
    const rawRecommended = Math.round(wattageBreakdown.totalPeak * (1 + safetyMargin / 100));
    // Round to nearest logical power supply increment (e.g. 450W, 550W, 650W, 750W, 850W, 1000W, 1200W, 1300W, 1600W)
    const incrementalSizes = [450, 500, 550, 600, 650, 700, 750, 800, 850, 1000, 1200, 1300, 1600];
    let suggestedPsuSize = 1600;
    for (const size of incrementalSizes) {
      if (size >= rawRecommended) {
        suggestedPsuSize = size;
        break;
      }
    }
    return { rawRecommended, suggestedPsuSize };
  }, [wattageBreakdown.totalPeak, safetyMargin]);

  // Is Form Empty?
  const isFormEmpty = wattageBreakdown.totalPeak === 0;

  // Real-time transient spike calculation (vital for next-gen RTX GPUs!)
  const estimatedTransientSpike = useMemo(() => {
    if (!selectedGpu) return wattageBreakdown.totalPeak;
    const basePeak = wattageBreakdown.totalPeak;
    const extraGpuSpike = Math.round(selectedGpu.wattage * (selectedGpu.transientMultiplier - 1));
    return basePeak + extraGpuSpike;
  }, [selectedGpu, wattageBreakdown]);

  // 80 Plus Certification Recommendations
  const psuEfficiencyAdvice = useMemo(() => {
    const peak = wattageBreakdown.totalPeak;
    if (peak === 0) {
      return { tier: '80 Plus Standard', color: 'from-zinc-400 to-zinc-500', desc: 'Select core silicon to evaluate efficiency requirements.' };
    }
    if (peak > 750) {
      return {
        tier: '80 Plus Platinum / Titanium',
        color: 'from-sky-300 via-zinc-300 to-slate-400',
        desc: 'Extreme-load rig detected. High peak draws generate substantial heat. A Titanium/Platinum unit (92%+ conversion efficiency) will save significant power, lower room temperatures, and guarantee superior clean power delivery.'
      };
    }
    if (peak > 450) {
      return {
        tier: '80 Plus Gold Certified',
        color: 'from-yellow-500 via-amber-400 to-yellow-600',
        desc: 'Highly recommended for performance workstations and gaming rigs. Offers 90% peak efficiency, reducing wasted energy as room heat, and utilizes superior Japanese capacitors.'
      };
    }
    return {
      tier: '80 Plus Bronze / Silver',
      color: 'from-amber-700 via-amber-600 to-zinc-500',
      desc: 'Sufficient and cost-effective for budget setups. Convert energy at a secure 85% baseline. Consider upgrading to Gold if system uptime exceeds 8 hours daily.'
    };
  }, [wattageBreakdown.totalPeak]);

  // Reset function
  const handleReset = () => {
    setSelectedCpuId('');
    setSelectedGpuId('');
    setSelectedChipsetId('');
    setCustomFormFactor('');
    setOverclockCpu(false);
    setOverclockGpu(false);
    setRamType('ddr5');
    setRamSticks(2);
    setRamProfile('xmp');
    setNvmeGen5Count(0);
    setNvmeGen4Count(1);
    setSataSsdCount(0);
    setHdd7200Count(0);
    setHdd5400Count(0);
    setSasEnterpriseCount(0);
    setCoolingType('aio_240');
    setCaseFanType('argb_120');
    setCaseFans(3);
    setRgbStrips(2);
    setRgbController(true);
    setUsbHighDrawCount(1);
    setHasSoundCard(false);
    setHasCaptureCard(false);
    setHasWifiCard(false);
    setSafetyMargin(25);
  };

  // WhatsApp helper
  const handleWhatsAppInquiry = () => {
    const cpuName = selectedCpu ? selectedCpu.name : 'Integrated / None';
    const gpuName = selectedGpu ? selectedGpu.name : 'Integrated / None';
    const chipset = selectedChipset ? selectedChipset.name : 'Generic ATX';
    const ramText = ramType ? `${ramSticks}x DDR${ramType === 'ddr5' ? '5' : ramType === 'ddr4' ? '4' : '3'} (${ramProfile === 'rgb' ? 'Extreme RGB' : ramProfile === 'xmp' ? 'EXPO/XMP' : 'Standard'})` : 'None';
    
    const text = `Hi, I am interested in Murari's Assam Doorstep Assembly integration! Here is my custom PC setup from SMPS PSU Calculator:
- CPU: ${cpuName} ${overclockCpu ? '(Overclocked)' : ''}
- GPU: ${gpuName} ${overclockGpu ? '(Turbo Mode)' : ''}
- Motherboard: ${chipset} (${activeFormFactor})
- Memory: ${ramText}
- Peak Wattage Draw: ${wattageBreakdown.totalPeak}W
- Recommended Power Supply Capacity: ${recommendedPower.suggestedPsuSize}W
Please advise on matching cabinetry cable routing, custom cooling loop, and doorstep integration!`;

    const url = `https://wa.me/918453421375?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  // Aesthetic constants based on theme
  const containerStyle = isMono
    ? 'bg-black border border-white/80 text-white p-4 sm:p-6 lg:p-8 rounded-3xl font-mono'
    : isDark
      ? 'bg-zinc-950 border border-zinc-800/90 p-4 sm:p-6 lg:p-8 rounded-3xl text-zinc-100'
      : 'bg-white border border-slate-200 p-4 sm:p-6 lg:p-8 rounded-3xl text-slate-900 shadow-sm';

  const cardStyle = isMono
    ? 'border border-white/25 bg-neutral-950 p-5 sm:p-6 rounded-2xl relative overflow-hidden text-left'
    : isDark
      ? 'border border-zinc-800/80 bg-zinc-900/50 p-5 sm:p-6 rounded-2xl relative overflow-hidden text-left'
      : 'border border-slate-200 bg-slate-50/70 p-5 sm:p-6 rounded-2xl relative overflow-hidden text-left';

  const inputStyle = isMono
    ? 'bg-black border border-white/40 text-white rounded-xl px-3.5 py-2.5 min-h-[46px] text-sm focus:border-white font-mono outline-none'
    : isDark
      ? 'bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 min-h-[46px] text-sm focus:border-brand focus:ring-1 focus:ring-brand outline-none transition-colors'
      : 'bg-white border border-slate-300 text-slate-900 rounded-xl px-3.5 py-2.5 min-h-[46px] text-sm focus:border-brand focus:ring-1 focus:ring-brand outline-none transition-colors';

  const counterBtnStyle = isMono
    ? 'w-9 h-9 rounded-lg border border-white/40 text-white hover:border-white flex items-center justify-center cursor-pointer transition-colors shrink-0'
    : isDark
      ? 'w-9 h-9 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 flex items-center justify-center cursor-pointer transition-colors shrink-0'
      : 'w-9 h-9 rounded-lg bg-slate-200/80 hover:bg-slate-300/80 text-slate-800 flex items-center justify-center cursor-pointer transition-colors shrink-0';

  const subtleText = isMono ? 'text-zinc-400' : isDark ? 'text-zinc-400' : 'text-slate-600';
  const dividerClass = isMono ? 'border-white/15' : isDark ? 'border-zinc-800' : 'border-slate-200';
  const subRowBorder = isMono ? 'border-white/20 bg-black' : isDark ? 'border-zinc-800 bg-zinc-950/60' : 'border-slate-200 bg-white';

  // Dynamic color variables for subtle technical background grid
  const strokeColorGrid = isMono ? 'rgba(255,255,255,0.03)' : isDark ? 'rgba(255,255,255,0.025)' : 'rgba(15,23,42,0.03)';

  return (
    <div className={`${containerStyle} w-full transition-colors duration-200 relative`} id="smps-calculator-root">

      {/* Lightweight static blueprint grid background */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none rounded-3xl z-0 select-none" aria-hidden="true">
        <svg className="absolute inset-0 w-full h-full opacity-80" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="psu-grid" width="44" height="44" patternUnits="userSpaceOnUse">
              <path d="M 44 0 L 0 0 0 44" fill="none" stroke={strokeColorGrid} strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#psu-grid)" />
        </svg>
      </div>

      {/* Title Header */}
      <div className={`flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b ${dividerClass} pb-5 mb-6 relative z-10`}>
        <div className="text-left space-y-1">
          <div className="flex items-center gap-2.5">
            <Activity className="w-5 h-5 text-brand shrink-0" />
            <h2 className={`text-xl sm:text-2xl font-black tracking-tight ${isMono ? 'font-mono' : 'font-sans'}`}>
              SMPS PSU Power Calculator
            </h2>
          </div>
          <p className={`text-sm ${subtleText}`}>
            Configure your build below to calculate real-time peak wattage, transient spike headroom, and recommended power supply rating.
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className={`min-h-[42px] flex items-center gap-2 py-2 px-4 rounded-xl text-sm font-bold transition-colors border whitespace-nowrap shrink-0 cursor-pointer ${
            isMono
              ? 'border-white text-white hover:bg-white hover:text-black font-mono'
              : 'border-brand/30 bg-brand/10 text-brand hover:bg-brand/15'
          }`}
        >
          <RotateCcw className="w-4 h-4" />
          <span>Reset Configuration</span>
        </button>
      </div>

      {/* Main Responsive Grid Wrapper */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 xl:gap-8 items-start relative z-10">

        {/* Input Configuration Deck (Left: 7 cols on lg, 8 cols on xl) */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-5 sm:space-y-6">

          {/* Card 1: Silicon Processing Units (CPU & GPU) */}
          <div
            className={`${cardStyle.replace('overflow-hidden', 'overflow-visible')} ${isCpuOpen || isGpuOpen ? 'z-40' : 'z-10'}`}
            id="silicon-core-engines-section"
          >
            <div className={`flex items-center gap-2.5 border-b ${dividerClass} pb-3.5 mb-5`}>
              <Cpu className="w-5 h-5 text-brand shrink-0" />
              <h3 className={`text-sm sm:text-base font-bold tracking-tight ${isMono ? 'font-mono' : 'font-sans'}`}>
                1. Processor &amp; Graphics Card
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

              {/* CPU Selector Search */}
              <div ref={cpuRef} className={`space-y-2 text-left relative ${isCpuOpen ? 'z-50' : 'z-20'}`}>
                <label className="text-xs sm:text-sm font-bold flex justify-between items-center gap-2">
                  <span>Processor (CPU)</span>
                  {selectedCpu && <span className="text-xs text-brand font-mono font-semibold">{selectedCpu.socket}</span>}
                </label>

                <div className="relative">
                  <LagFreeInput
                    type="text"
                    value={isCpuOpen ? cpuSearch : (selectedCpu ? selectedCpu.name : '')}
                    onFocus={() => {
                      setIsCpuOpen(true);
                      setIsGpuOpen(false);
                      setCpuSearch(selectedCpu ? selectedCpu.name : '');
                    }}
                    onChange={(e) => {
                      setCpuSearch(e.target.value);
                      setIsCpuOpen(true);
                    }}
                    placeholder="Search CPU (e.g. Ryzen 7, i7-14700K)..."
                    className={`w-full min-h-[48px] py-3 pl-11 pr-28 rounded-xl text-sm transition-colors ${
                      isMono
                        ? 'bg-black border border-white/40 text-white font-mono focus:border-white outline-none'
                        : isDark
                          ? 'bg-zinc-950 border border-zinc-700 text-zinc-100 focus:border-brand focus:ring-1 focus:ring-brand outline-none'
                          : 'bg-white border border-slate-300 text-slate-900 focus:border-brand focus:ring-1 focus:ring-brand outline-none'
                    } text-left font-semibold relative z-40 cursor-text hover:border-brand/60`}
                  />
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-40">
                    <Cpu className="w-4 h-4 text-brand" />
                  </div>
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1 z-40">
                    {selectedCpu && !isCpuOpen && (
                      <span className="text-xs bg-brand/10 border border-brand/25 text-brand px-2 py-0.5 rounded-md font-mono font-bold select-none hidden sm:inline-block">
                        {selectedCpu.socket}
                      </span>
                    )}
                    {(isCpuOpen ? cpuSearch : selectedCpu) ? (
                      <button
                        type="button"
                        aria-label="Clear CPU selection"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isCpuOpen) {
                            setCpuSearch('');
                          } else {
                            setSelectedCpuId('');
                            setCpuSearch('');
                          }
                        }}
                        className="p-1.5 rounded-full hover:bg-zinc-500/15 text-zinc-400 cursor-pointer"
                      >
                        <X className="w-4 h-4 hover:text-brand" />
                      </button>
                    ) : (
                      <Search className="w-4 h-4 text-zinc-400 mr-1" />
                    )}
                  </div>

                  {/* Inline Dropdown for CPU */}
                  <AnimatePresence>
                    {isCpuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.99 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 8, scale: 0.99 }}
                        transition={{ duration: 0.14 }}
                        className={`absolute left-0 right-0 top-full mt-2 max-h-96 rounded-2xl border shadow-2xl flex flex-col overflow-hidden z-50 ${
                          isMono
                            ? 'bg-black border-white text-white font-mono'
                            : isDark
                              ? 'bg-zinc-950 border-zinc-700 text-zinc-100'
                              : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      >
                        {/* Series Filter Tabs */}
                        <div className={`p-2.5 shrink-0 flex gap-1.5 overflow-x-auto scrollbar-none border-b ${
                          isMono ? 'border-white/20' : isDark ? 'border-zinc-800 bg-zinc-900/50' : 'border-slate-200 bg-slate-50'
                        }`}>
                          {[
                            { id: 'all', label: 'All Series' },
                            { id: 'intel-ultra', label: 'Intel Ultra' },
                            { id: 'intel-core', label: 'Intel Core' },
                            { id: 'amd-ryzen-9000', label: 'Ryzen 9000' },
                            { id: 'amd-ryzen-7000-5000', label: 'Ryzen 7000/5000' },
                            { id: 'hedt-server', label: 'HEDT / Server' },
                            { id: 'budget-legacy', label: 'Budget / Legacy' }
                          ].map(tab => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCpuCategory(tab.id);
                              }}
                              className={`text-xs font-bold px-3 py-1.5 rounded-lg shrink-0 transition-colors cursor-pointer ${
                                cpuCategory === tab.id
                                  ? 'bg-brand text-white'
                                  : isMono
                                    ? 'hover:bg-neutral-800 border border-white/20 text-white font-mono'
                                    : isDark
                                      ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                                      : 'bg-white border border-slate-200 hover:bg-slate-100 text-slate-700'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>

                        {/* Dropdown Scroll List */}
                        <div className={`flex-1 overflow-y-auto p-2.5 space-y-2.5 custom-scrollbar ${
                          isMono ? 'bg-black' : isDark ? 'bg-zinc-950' : 'bg-white'
                        }`}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedCpuId('');
                              setCpuSearch('');
                              setIsCpuOpen(false);
                            }}
                            className={`w-full min-h-[44px] px-3 py-2.5 text-left text-sm rounded-xl flex items-center justify-between border transition-colors cursor-pointer ${
                              !selectedCpuId
                                ? 'border-brand bg-brand/10 text-brand font-bold'
                                : isMono
                                  ? 'border-white/20 text-zinc-300 hover:border-white bg-black'
                                  : isDark
                                    ? 'border-zinc-800 hover:bg-zinc-900 text-zinc-300'
                                    : 'border-slate-200 hover:bg-slate-50 text-slate-700 bg-white'
                            }`}
                          >
                            <span className="font-semibold">None / No CPU Selected</span>
                            {!selectedCpuId && <Check className="w-4 h-4 text-brand shrink-0" />}
                          </button>

                          {Object.keys(groupedCpus).length === 0 ? (
                            <div className={`${subtleText} text-sm py-8 text-center flex flex-col items-center justify-center gap-2`}>
                              <Search className="w-6 h-6 opacity-30" />
                              <span className="font-medium">No matching processors found</span>
                              <span className="text-xs opacity-75">Try modifying your search filter</span>
                            </div>
                          ) : (
                            (Object.entries(groupedCpus) as [string, CpuModel[]][]).map(([series, list]) => (
                              <div key={series} className="space-y-1.5">
                                <div className={`text-xs font-bold uppercase tracking-wider px-2 py-1 rounded-md ${
                                  isDark ? 'bg-zinc-900 text-zinc-400' : isMono ? 'bg-white/10 text-zinc-300' : 'bg-slate-100 text-slate-600'
                                }`}>
                                  {series}
                                </div>
                                <div className="space-y-1">
                                  {list.map(cpu => (
                                    <button
                                      key={cpu.id}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedCpuId(cpu.id);
                                        setCpuSearch(cpu.name);
                                        setIsCpuOpen(false);
                                      }}
                                      className={`w-full min-h-[48px] px-3 py-2.5 text-left rounded-xl transition-colors flex items-center justify-between gap-2 border cursor-pointer ${
                                        selectedCpuId === cpu.id
                                          ? 'border-brand bg-brand/10 text-brand font-bold'
                                          : isMono
                                            ? 'border-white/15 hover:border-white bg-neutral-950 text-white font-mono'
                                            : isDark
                                              ? 'border-zinc-800/80 bg-zinc-900/40 hover:bg-zinc-900 text-zinc-100 hover:border-zinc-600'
                                              : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-slate-900 hover:border-slate-300'
                                      }`}
                                    >
                                      <div className="flex flex-col text-left min-w-0 pr-2">
                                        <span className={`text-sm font-bold truncate ${selectedCpuId === cpu.id && !isMono ? 'text-brand' : ''}`}>
                                          {cpu.name}
                                        </span>
                                        <span className={`text-xs truncate mt-0.5 ${subtleText}`}>
                                          {cpu.socket} · TDP: {cpu.tdp}W
                                        </span>
                                      </div>
                                      <span className={`font-mono text-xs px-2 py-1 rounded-md shrink-0 font-bold tabular-nums ${
                                        selectedCpuId === cpu.id
                                          ? 'bg-brand text-white'
                                          : isDark ? 'bg-zinc-800 text-zinc-200' : 'bg-slate-200/80 text-slate-700'
                                      }`}>
                                        {cpu.peak}W
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {selectedCpu && (
                  <div className={`flex flex-wrap justify-between items-center gap-2 text-xs sm:text-sm ${subtleText} pt-1`}>
                    <span className="font-mono tabular-nums">Peak draw: {selectedCpu.peak}W</span>
                    <label className="flex items-center gap-2 cursor-pointer min-h-[32px]">
                      <input
                        type="checkbox"
                        checked={overclockCpu}
                        onChange={(e) => setOverclockCpu(e.target.checked)}
                        className="rounded border-zinc-500 accent-brand w-4 h-4 cursor-pointer"
                      />
                      <span className="font-medium hover:text-brand transition-colors select-none">
                        CPU Overclock (+50W)
                      </span>
                    </label>
                  </div>
                )}
              </div>

              {/* GPU Selector Search */}
              <div ref={gpuRef} className={`space-y-2 text-left relative ${isGpuOpen ? 'z-50' : 'z-10'}`}>
                <label className="text-xs sm:text-sm font-bold flex justify-between items-center gap-2">
                  <span>Graphics Card (GPU)</span>
                  {selectedGpu && <span className={`text-xs font-mono font-semibold ${isMono ? 'text-white' : 'text-indigo-500'}`}>{selectedGpu.vram} VRAM</span>}
                </label>

                <div className="relative">
                  <LagFreeInput
                    type="text"
                    value={isGpuOpen ? gpuSearch : (selectedGpu ? selectedGpu.name : '')}
                    onFocus={() => {
                      setIsGpuOpen(true);
                      setIsCpuOpen(false);
                      setGpuSearch(selectedGpu ? selectedGpu.name : '');
                    }}
                    onChange={(e) => {
                      setGpuSearch(e.target.value);
                      setIsGpuOpen(true);
                    }}
                    placeholder="Search GPU (e.g. RTX 4070, RX 7800 XT)..."
                    className={`w-full min-h-[48px] py-3 pl-11 pr-28 rounded-xl text-sm transition-colors ${
                      isMono
                        ? 'bg-black border border-white/40 text-white font-mono focus:border-white outline-none'
                        : isDark
                          ? 'bg-zinc-950 border border-zinc-700 text-zinc-100 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none'
                          : 'bg-white border border-slate-300 text-slate-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none'
                    } text-left font-semibold relative z-40 cursor-text hover:border-indigo-500/60`}
                  />
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-40">
                    <Zap className="w-4 h-4 text-indigo-500" />
                  </div>
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1 z-40">
                    {selectedGpu && !isGpuOpen && (
                      <span className={`text-xs px-2 py-0.5 rounded-md font-mono font-bold select-none hidden sm:inline-block ${
                        isDark ? 'bg-indigo-500/15 border border-indigo-500/30 text-indigo-300' : 'bg-indigo-50 border border-indigo-200 text-indigo-700'
                      }`}>
                        {selectedGpu.vram}
                      </span>
                    )}
                    {(isGpuOpen ? gpuSearch : selectedGpu) ? (
                      <button
                        type="button"
                        aria-label="Clear GPU selection"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isGpuOpen) {
                            setGpuSearch('');
                          } else {
                            setSelectedGpuId('');
                            setGpuSearch('');
                          }
                        }}
                        className="p-1.5 rounded-full hover:bg-zinc-500/15 text-zinc-400 cursor-pointer"
                      >
                        <X className="w-4 h-4 hover:text-indigo-500" />
                      </button>
                    ) : (
                      <Search className="w-4 h-4 text-zinc-400 mr-1" />
                    )}
                  </div>

                  {/* Inline Dropdown for GPU */}
                  <AnimatePresence>
                    {isGpuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.99 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 8, scale: 0.99 }}
                        transition={{ duration: 0.14 }}
                        className={`absolute left-0 right-0 top-full mt-2 max-h-96 rounded-2xl border shadow-2xl flex flex-col overflow-hidden z-50 ${
                          isMono
                            ? 'bg-black border-white text-white font-mono'
                            : isDark
                              ? 'bg-zinc-950 border-zinc-700 text-zinc-100'
                              : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      >
                        {/* Series Filter Tabs */}
                        <div className={`p-2.5 shrink-0 flex gap-1.5 overflow-x-auto scrollbar-none border-b ${
                          isMono ? 'border-white/20' : isDark ? 'border-zinc-800 bg-zinc-900/50' : 'border-slate-200 bg-slate-50'
                        }`}>
                          {[
                            { id: 'all', label: 'All GPUs' },
                            { id: 'nvidia-rtx-50', label: 'RTX 50-Series' },
                            { id: 'nvidia-rtx-40', label: 'RTX 40-Series' },
                            { id: 'nvidia-rtx-30-20', label: 'RTX 30/20' },
                            { id: 'amd-radeon-7000', label: 'RX 7000' },
                            { id: 'amd-radeon-6000-5000', label: 'RX 6000/5000' },
                            { id: 'arc-legacy', label: 'Arc / Classic' }
                          ].map(tab => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setGpuCategory(tab.id);
                              }}
                              className={`text-xs font-bold px-3 py-1.5 rounded-lg shrink-0 transition-colors cursor-pointer ${
                                gpuCategory === tab.id
                                  ? 'bg-indigo-600 text-white'
                                  : isMono
                                    ? 'hover:bg-neutral-800 border border-white/20 text-white font-mono'
                                    : isDark
                                      ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                                      : 'bg-white border border-slate-200 hover:bg-slate-100 text-slate-700'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>

                        {/* Dropdown Scroll List */}
                        <div className={`flex-1 overflow-y-auto p-2.5 space-y-2.5 custom-scrollbar ${
                          isMono ? 'bg-black' : isDark ? 'bg-zinc-950' : 'bg-white'
                        }`}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedGpuId('');
                              setGpuSearch('');
                              setIsGpuOpen(false);
                            }}
                            className={`w-full min-h-[44px] px-3 py-2.5 text-left text-sm rounded-xl flex items-center justify-between border transition-colors cursor-pointer ${
                              !selectedGpuId
                                ? 'border-indigo-500 bg-indigo-500/10 text-indigo-500 font-bold'
                                : isMono
                                  ? 'border-white/20 text-zinc-300 hover:border-white bg-black'
                                  : isDark
                                    ? 'border-zinc-800 hover:bg-zinc-900 text-zinc-300'
                                    : 'border-slate-200 hover:bg-slate-50 text-slate-700 bg-white'
                            }`}
                          >
                            <span className="font-semibold">None / Integrated Graphics Only</span>
                            {!selectedGpuId && <Check className="w-4 h-4 text-indigo-500 shrink-0" />}
                          </button>

                          {Object.keys(groupedGpus).length === 0 ? (
                            <div className={`${subtleText} text-sm py-8 text-center flex flex-col items-center justify-center gap-2`}>
                              <Search className="w-6 h-6 opacity-30" />
                              <span className="font-medium">No matching graphics cards found</span>
                              <span className="text-xs opacity-75">Try modifying your search filter</span>
                            </div>
                          ) : (
                            (Object.entries(groupedGpus) as [string, GpuModel[]][]).map(([series, list]) => (
                              <div key={series} className="space-y-1.5">
                                <div className={`text-xs font-bold uppercase tracking-wider px-2 py-1 rounded-md ${
                                  isDark ? 'bg-zinc-900 text-zinc-400' : isMono ? 'bg-white/10 text-zinc-300' : 'bg-slate-100 text-slate-600'
                                }`}>
                                  {series}
                                </div>
                                <div className="space-y-1">
                                  {list.map(gpu => (
                                    <button
                                      key={gpu.id}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedGpuId(gpu.id);
                                        setGpuSearch(gpu.name);
                                        setIsGpuOpen(false);
                                      }}
                                      className={`w-full min-h-[48px] px-3 py-2.5 text-left rounded-xl transition-colors flex items-center justify-between gap-2 border cursor-pointer ${
                                        selectedGpuId === gpu.id
                                          ? 'border-indigo-500 bg-indigo-500/10 text-indigo-500 font-bold'
                                          : isMono
                                            ? 'border-white/15 hover:border-white bg-neutral-950 text-white font-mono'
                                            : isDark
                                              ? 'border-zinc-800/80 bg-zinc-900/40 hover:bg-zinc-900 text-zinc-100 hover:border-zinc-600'
                                              : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-slate-900 hover:border-slate-300'
                                      }`}
                                    >
                                      <div className="flex flex-col text-left min-w-0 pr-2">
                                        <span className={`text-sm font-bold truncate ${selectedGpuId === gpu.id && !isMono ? 'text-indigo-500' : ''}`}>
                                          {gpu.name}
                                        </span>
                                        <span className={`text-xs truncate mt-0.5 ${subtleText}`}>
                                          VRAM: {gpu.vram}
                                        </span>
                                      </div>
                                      <span className={`font-mono text-xs px-2 py-1 rounded-md shrink-0 font-bold tabular-nums ${
                                        selectedGpuId === gpu.id
                                          ? 'bg-indigo-600 text-white'
                                          : isDark ? 'bg-zinc-800 text-zinc-200' : 'bg-slate-200/80 text-slate-700'
                                      }`}>
                                        {gpu.wattage}W
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {selectedGpu && (
                  <div className={`flex flex-wrap justify-between items-center gap-2 text-xs sm:text-sm ${subtleText} pt-1`}>
                    <span className="font-mono tabular-nums">TDP draw: {selectedGpu.wattage}W</span>
                    <label className="flex items-center gap-2 cursor-pointer min-h-[32px]">
                      <input
                        type="checkbox"
                        checked={overclockGpu}
                        onChange={(e) => setOverclockGpu(e.target.checked)}
                        className="rounded border-zinc-500 accent-brand w-4 h-4 cursor-pointer"
                      />
                      <span className="font-medium hover:text-brand transition-colors select-none">
                        Turbo / OC (+80W)
                      </span>
                    </label>
                  </div>
                )}
              </div>

            </div>
          </div>

          {/* Card 2: Motherboard Chipset Compatibility Matching & RAM */}
          <div className={cardStyle}>
            <div className={`flex items-center gap-2.5 border-b ${dividerClass} pb-3.5 mb-5`}>
              <Layers className="w-5 h-5 text-emerald-500 shrink-0" />
              <h3 className={`text-sm sm:text-base font-bold tracking-tight ${isMono ? 'font-mono' : 'font-sans'}`}>
                2. Motherboard &amp; System Memory (RAM)
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

              {/* Motherboard Chipset Selection */}
              <div className="space-y-2.5 text-left">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <label className="text-xs sm:text-sm font-bold">
                    Motherboard Chipset
                  </label>
                  {selectedCpu && (
                    <span className={`text-xs font-mono font-semibold ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                      {selectedCpu.socket} Compatible
                    </span>
                  )}
                </div>

                <select
                  value={selectedChipsetId}
                  onChange={(e) => setSelectedChipsetId(e.target.value)}
                  className={`w-full ${inputStyle} cursor-pointer`}
                >
                  {compatibleChipsets.map(chip => (
                    <option key={chip.id} value={chip.id}>
                      {chip.name} ({chip.socket} · {chip.tdp}W)
                    </option>
                  ))}
                </select>

                {/* Form Factor Override Grid */}
                <div className="space-y-2 pt-1">
                  <span className={`text-xs font-semibold uppercase tracking-wider block ${subtleText}`}>Form Factor</span>
                  <div className="grid grid-cols-4 gap-2">
                    {(['EATX', 'ATX', 'mATX', 'ITX'] as const).map(ff => (
                      <button
                        key={ff}
                        type="button"
                        onClick={() => setCustomFormFactor(ff)}
                        className={`min-h-[40px] py-2 text-xs sm:text-sm font-bold uppercase rounded-xl border transition-colors cursor-pointer ${
                          activeFormFactor === ff
                            ? 'border-brand bg-brand/10 text-brand'
                            : isMono
                              ? 'border-white/25 text-neutral-300 hover:border-white'
                              : isDark
                                ? 'border-zinc-700 hover:bg-zinc-800 text-zinc-200'
                                : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        {ff}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Memory Configuration */}
              <div className="space-y-2.5 text-left">
                <label className="text-xs sm:text-sm font-bold block">
                  System Memory (RAM)
                </label>

                <div className="grid grid-cols-12 gap-2">
                  <div className={ramType ? 'col-span-7 sm:col-span-8' : 'col-span-12'}>
                    <select
                      value={ramType}
                      onChange={(e) => setRamType(e.target.value as any)}
                      className={`w-full ${inputStyle} cursor-pointer`}
                    >
                      <option value="">No Memory Module</option>
                      <option value="ddr5">DDR5 High-Frequency</option>
                      <option value="ddr4">DDR4 Mainstream</option>
                      <option value="ddr3">DDR3 Legacy</option>
                    </select>
                  </div>

                  {ramType && (
                    <div className="col-span-5 sm:col-span-4">
                      <div className={`flex items-center justify-between border rounded-xl px-1.5 min-h-[46px] ${subRowBorder}`}>
                        <button
                          type="button"
                          aria-label="Decrease RAM sticks"
                          onClick={() => setRamSticks(Math.max(1, ramSticks - 1))}
                          className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-brand/10 hover:text-brand transition-colors cursor-pointer"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="text-sm font-black font-mono tabular-nums">{ramSticks}</span>
                        <button
                          type="button"
                          aria-label="Increase RAM sticks"
                          onClick={() => setRamSticks(Math.min(8, ramSticks + 1))}
                          className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-brand/10 hover:text-brand transition-colors cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {ramType && (
                  <div className="space-y-2 pt-1">
                    <span className={`text-xs font-semibold uppercase tracking-wider block ${subtleText}`}>Memory Profile</span>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: 'standard', label: 'Standard' },
                        { id: 'xmp', label: 'EXPO / XMP' },
                        { id: 'rgb', label: 'Extreme RGB' }
                      ].map(prof => (
                        <button
                          key={prof.id}
                          type="button"
                          onClick={() => setRamProfile(prof.id as any)}
                          className={`min-h-[40px] py-2 px-2 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
                            ramProfile === prof.id
                              ? 'border-brand bg-brand/10 text-brand'
                              : isMono
                                ? 'border-white/25 text-neutral-300 hover:border-white'
                                : isDark
                                  ? 'border-zinc-700 text-zinc-200 hover:bg-zinc-800'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {prof.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

            </div>
          </div>

          {/* Card 3: Storage Configuration */}
          <div className={cardStyle}>
            <div className={`flex items-center gap-2.5 border-b ${dividerClass} pb-3.5 mb-5`}>
              <HardDrive className="w-5 h-5 text-sky-500 shrink-0" />
              <h3 className={`text-sm sm:text-base font-bold tracking-tight ${isMono ? 'font-mono' : 'font-sans'}`}>
                3. Storage Arrays &amp; Drives
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {[
                { label: 'M.2 Gen 5 NVMe', sub: '12W peak load', value: nvmeGen5Count, min: 0, max: 6, set: setNvmeGen5Count },
                { label: 'M.2 Gen 4/3 NVMe', sub: '7.5W peak load', value: nvmeGen4Count, min: 0, max: 10, set: setNvmeGen4Count },
                { label: '2.5" SATA SSD', sub: '4W peak load', value: sataSsdCount, min: 0, max: 10, set: setSataSsdCount },
                { label: 'HDD 7200 RPM', sub: '10W spindle', value: hdd7200Count, min: 0, max: 8, set: setHdd7200Count },
                { label: 'HDD 5400 RPM', sub: '6W spindle', value: hdd5400Count, min: 0, max: 8, set: setHdd5400Count },
                { label: 'SAS Enterprise', sub: '15W high-seek', value: sasEnterpriseCount, min: 0, max: 6, set: setSasEnterpriseCount }
              ].map((drive) => (
                <div key={drive.label} className={`border ${subRowBorder} px-4 py-3.5 rounded-xl flex items-center justify-between gap-3`}>
                  <div className="text-left min-w-0">
                    <span className="text-sm font-bold block truncate">{drive.label}</span>
                    <span className={`text-xs font-mono ${subtleText}`}>{drive.sub}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      aria-label={`Decrease ${drive.label}`}
                      onClick={() => drive.set(Math.max(drive.min, drive.value - 1))}
                      className={counterBtnStyle}
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="text-sm font-black font-mono w-6 text-center tabular-nums">{drive.value}</span>
                    <button
                      type="button"
                      aria-label={`Increase ${drive.label}`}
                      onClick={() => drive.set(Math.min(drive.max, drive.value + 1))}
                      className={counterBtnStyle}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Card 4: Cooling Equipment & Chassis Fans */}
          <div className={cardStyle}>
            <div className={`flex items-center gap-2.5 border-b ${dividerClass} pb-3.5 mb-5`}>
              <Wind className="w-5 h-5 text-teal-500 shrink-0" />
              <h3 className={`text-sm sm:text-base font-bold tracking-tight ${isMono ? 'font-mono' : 'font-sans'}`}>
                4. Cooling &amp; Chassis Fans
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-2 text-left">
                <label className="text-xs sm:text-sm font-bold block">
                  CPU Cooler Equipment
                </label>
                <select
                  value={coolingType}
                  onChange={(e) => setCoolingType(e.target.value)}
                  className={`w-full ${inputStyle} cursor-pointer`}
                >
                  <option value="stock">Intel/AMD OEM stock cooler (4W)</option>
                  <option value="air_single">Compact single-tower Air cooler (6W)</option>
                  <option value="air_dual">Premium double-tower Air cooler (Noctua D15, 12W)</option>
                  <option value="aio_120">Single 120/140mm Liquid AIO (15W)</option>
                  <option value="aio_240">Standard 240/280mm Dual Liquid AIO (22W)</option>
                  <option value="aio_360">High-end 360/420mm Triple Liquid AIO (30W)</option>
                  <option value="custom_loop">Custom Loop liquid system - Single Pump (35W)</option>
                  <option value="extreme_loop">Extreme custom loop - Dual Pumps (60W)</option>
                </select>
              </div>

              <div className="space-y-2 text-left">
                <label className="text-xs sm:text-sm font-bold block">
                  Chassis Case Fans (Quiet / ARGB)
                </label>

                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-7 sm:col-span-8">
                    <select
                      value={caseFanType}
                      onChange={(e) => setCaseFanType(e.target.value as any)}
                      className={`w-full ${inputStyle} cursor-pointer`}
                    >
                      <option value="std_120">120mm PWM Standard (2W)</option>
                      <option value="argb_120">120mm PWM ARGB Glow (3.5W)</option>
                      <option value="std_140">140mm PWM Standard (2.5W)</option>
                      <option value="argb_140">140mm PWM ARGB Glow (4.5W)</option>
                      <option value="industrial">High-Amp Industrial PPC (8W)</option>
                    </select>
                  </div>

                  <div className="col-span-5 sm:col-span-4">
                    <div className={`flex items-center justify-between border rounded-xl px-1.5 min-h-[46px] ${subRowBorder}`}>
                      <button
                        type="button"
                        aria-label="Decrease case fans"
                        onClick={() => setCaseFans(Math.max(0, caseFans - 1))}
                        className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-brand/10 hover:text-brand transition-colors cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="text-sm font-black font-mono tabular-nums">{caseFans}</span>
                      <button
                        type="button"
                        aria-label="Increase case fans"
                        onClick={() => setCaseFans(Math.min(18, caseFans + 1))}
                        className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-brand/10 hover:text-brand transition-colors cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Card 5: Accessories, USB Ports & Expansion PCIe Cards */}
          <div className={cardStyle}>
            <div className={`flex items-center gap-2.5 border-b ${dividerClass} pb-3.5 mb-5`}>
              <Sliders className="w-5 h-5 text-indigo-500 shrink-0" />
              <h3 className={`text-sm sm:text-base font-bold tracking-tight ${isMono ? 'font-mono' : 'font-sans'}`}>
                5. Accessories, Peripherals &amp; Expansion
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Counters */}
              <div className="space-y-3">
                <div className={`flex justify-between items-center gap-3 border-b ${dividerClass} pb-3`}>
                  <div className="text-left min-w-0">
                    <span className="text-sm font-bold block">ARGB Diffuser LED Strips</span>
                    <span className={`text-xs font-mono ${subtleText}`}>4.5W per strip</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      aria-label="Decrease RGB strips"
                      onClick={() => setRgbStrips(Math.max(0, rgbStrips - 1))}
                      className={counterBtnStyle}
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="text-sm font-black font-mono w-6 text-center tabular-nums">{rgbStrips}</span>
                    <button
                      type="button"
                      aria-label="Increase RGB strips"
                      onClick={() => setRgbStrips(Math.min(12, rgbStrips + 1))}
                      className={counterBtnStyle}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className={`flex justify-between items-center gap-3 border-b ${dividerClass} pb-3`}>
                  <div className="text-left min-w-0">
                    <span className="text-sm font-bold block">High-Power USB Devices</span>
                    <span className={`text-xs font-mono ${subtleText}`}>Audio / VR / Lights (10W)</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      aria-label="Decrease high-power USB devices"
                      onClick={() => setUsbHighDrawCount(Math.max(0, usbHighDrawCount - 1))}
                      className={counterBtnStyle}
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="text-sm font-black font-mono w-6 text-center tabular-nums">{usbHighDrawCount}</span>
                    <button
                      type="button"
                      aria-label="Increase high-power USB devices"
                      onClick={() => setUsbHighDrawCount(Math.min(8, usbHighDrawCount + 1))}
                      className={counterBtnStyle}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex justify-between items-center gap-3 pt-0.5">
                  <div className="text-left min-w-0">
                    <span className="text-sm font-bold block">Unified ARGB Controller / Hub</span>
                    <span className={`text-xs font-mono ${subtleText}`}>8W standalone</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRgbController(!rgbController)}
                    className={`min-h-[40px] px-4 py-1.5 text-xs font-black uppercase tracking-wider rounded-xl border transition-colors cursor-pointer shrink-0 ${
                      rgbController
                        ? 'bg-brand/10 border-brand/40 text-brand'
                        : isMono
                          ? 'border-white/25 text-neutral-400 hover:border-white'
                          : isDark
                            ? 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                            : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {rgbController ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* PCIe Expansion Checkboxes */}
              <div className="space-y-2.5">
                <span className={`text-xs font-bold uppercase tracking-wider block text-left ${subtleText}`}>
                  PCIe Add-on Cards
                </span>

                <div className="space-y-2">
                  {[
                    { checked: hasSoundCard, toggle: setHasSoundCard, label: 'Professional PCIe Sound Card / DAC', watt: '+10W' },
                    { checked: hasCaptureCard, toggle: setHasCaptureCard, label: '4K Video Capture Card (Elgato)', watt: '+15W' },
                    { checked: hasWifiCard, toggle: setHasWifiCard, label: 'Wi-Fi 7 / 10G Network Card', watt: '+12W' }
                  ].map((card) => (
                    <label
                      key={card.label}
                      className={`min-h-[48px] flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border ${subRowBorder} hover:border-brand/40 cursor-pointer transition-colors select-none`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={card.checked}
                          onChange={(e) => card.toggle(e.target.checked)}
                          className="rounded border-zinc-500 accent-brand w-4 h-4 cursor-pointer shrink-0"
                        />
                        <span className="text-sm font-medium leading-snug">{card.label}</span>
                      </div>
                      <span className={`text-xs font-mono font-semibold shrink-0 tabular-nums ${subtleText}`}>{card.watt}</span>
                    </label>
                  ))}
                </div>
              </div>

            </div>
          </div>

        </div>

        {/* Sticky Results & Recommendation Panel (Right: 5 cols on lg, 4 cols on xl) */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-5 lg:sticky lg:top-20">

          {/* Main Calculated Results & Gauge */}
          <div className={`p-6 rounded-2xl border ${
            isMono
              ? 'bg-black border-white/80 text-white'
              : isDark
                ? 'bg-zinc-900/70 border-zinc-800'
                : 'bg-slate-50 border-slate-200'
          } flex flex-col items-center text-center`}>

            <div className={`text-xs font-mono font-bold uppercase tracking-[0.14em] ${isMono ? 'text-zinc-300' : 'text-brand'}`}>
              Estimated System Load
            </div>

            {/* Radial Gauge */}
            <div className="relative w-48 h-48 flex items-center justify-center mt-4">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 180 180" aria-hidden="true">
                <circle
                  cx="90"
                  cy="90"
                  r="76"
                  strokeWidth="8"
                  stroke={isMono ? '#27272a' : isDark ? '#27272a' : '#e2e8f0'}
                  fill="transparent"
                />
                <circle
                  cx="90"
                  cy="90"
                  r="76"
                  strokeWidth="9"
                  strokeDasharray={478}
                  strokeDashoffset={478 - (478 * Math.min(wattageBreakdown.totalPeak, 1300)) / 1300}
                  stroke={
                    isFormEmpty
                      ? (isDark ? '#3f3f46' : '#cbd5e1')
                      : wattageBreakdown.totalPeak > 750
                        ? '#ef4444'
                        : wattageBreakdown.totalPeak > 450
                          ? '#f97316'
                          : '#10b981'
                  }
                  strokeLinecap="round"
                  fill="transparent"
                  className="transition-all duration-500 ease-out"
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center px-3">
                <span className={`text-xs font-mono uppercase tracking-wider ${subtleText}`}>Peak Demand</span>
                <AnimatePresence mode="wait">
                  <motion.span
                    key={wattageBreakdown.totalPeak}
                    initial={{ scale: 0.9, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.16 }}
                    className="text-4xl sm:text-5xl font-black font-mono tracking-tight tabular-nums mt-0.5"
                  >
                    {wattageBreakdown.totalPeak}W
                  </motion.span>
                </AnimatePresence>

                {selectedGpu && (
                  <span className={`text-xs mt-1.5 font-mono font-semibold tabular-nums ${isDark ? 'text-red-400' : 'text-red-600'}`}>
                    ~{estimatedTransientSpike}W spike
                  </span>
                )}
              </div>
            </div>

            {/* Recommended Size Box */}
            <div className={`w-full border-t ${dividerClass} mt-5 pt-5 space-y-1.5`}>
              <span className={`text-xs font-bold uppercase tracking-wider block ${subtleText}`}>
                Recommended Power Supply (SMPS)
              </span>
              <div className="text-4xl sm:text-5xl font-black font-mono tracking-tight text-brand tabular-nums">
                {recommendedPower.suggestedPsuSize === 0 ? '0W' : `${recommendedPower.suggestedPsuSize}W`}
              </div>
              <p className={`text-xs sm:text-sm max-w-sm mx-auto leading-relaxed pt-1 ${subtleText}`}>
                {isFormEmpty
                  ? 'Select a CPU and GPU on the left to calculate recommended wattage.'
                  : `Peak load of ${wattageBreakdown.totalPeak}W + ${safetyMargin}% safety headroom (${recommendedPower.rawRecommended}W minimum).`
                }
              </p>
            </div>
          </div>

          {/* Safety Overhead Margin Slider */}
          <div className={cardStyle}>
            <div className="flex justify-between items-center gap-2 mb-3">
              <span className="text-xs sm:text-sm font-bold">
                Safety Headroom Margin
              </span>
              <span className="text-sm font-black font-mono text-brand tabular-nums">+{safetyMargin}%</span>
            </div>

            <input
              type="range"
              min="10"
              max="50"
              step="5"
              disabled={isFormEmpty}
              value={safetyMargin}
              onChange={(e) => setSafetyMargin(Number(e.target.value))}
              aria-label="Safety headroom percentage"
              className={`w-full h-2 rounded-lg appearance-none cursor-pointer accent-brand ${
                isDark ? 'bg-zinc-800' : 'bg-slate-200'
              } ${isFormEmpty ? 'opacity-40 cursor-not-allowed' : ''}`}
            />

            <div className={`flex justify-between text-xs font-mono mt-2.5 ${subtleText}`}>
              <span>Eco (10%)</span>
              <span>Sweet Spot (25%)</span>
              <span>Upgrade (50%)</span>
            </div>
          </div>

          {/* Component Energy Breakdown */}
          {!isFormEmpty && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className={cardStyle}
            >
              <h4 className="text-xs sm:text-sm font-bold mb-3.5">
                Peak Power Allocation
              </h4>
              <div className="space-y-3.5">
                {wattageBreakdown.cpu > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs sm:text-sm font-mono tabular-nums">
                      <span className={subtleText}>Processor (CPU)</span>
                      <span className="font-bold">{wattageBreakdown.cpu}W</span>
                    </div>
                    <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-slate-200'}`}>
                      <div className="h-full bg-orange-500 rounded-full" style={{ width: `${(wattageBreakdown.cpu / wattageBreakdown.totalPeak) * 100}%` }} />
                    </div>
                  </div>
                )}
                {wattageBreakdown.gpu > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs sm:text-sm font-mono tabular-nums">
                      <span className={subtleText}>Graphics Card (GPU)</span>
                      <span className="font-bold">{wattageBreakdown.gpu}W</span>
                    </div>
                    <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-slate-200'}`}>
                      <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${(wattageBreakdown.gpu / wattageBreakdown.totalPeak) * 100}%` }} />
                    </div>
                  </div>
                )}
                {(wattageBreakdown.mobo + wattageBreakdown.ram + wattageBreakdown.storage + wattageBreakdown.cooling + wattageBreakdown.accessories) > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs sm:text-sm font-mono tabular-nums">
                      <span className={subtleText}>Board, RAM, Storage &amp; Fans</span>
                      <span className="font-bold">
                        {wattageBreakdown.mobo + wattageBreakdown.ram + wattageBreakdown.storage + wattageBreakdown.cooling + wattageBreakdown.accessories}W
                      </span>
                    </div>
                    <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-slate-200'}`}>
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{
                          width: `${((wattageBreakdown.mobo + wattageBreakdown.ram + wattageBreakdown.storage + wattageBreakdown.cooling + wattageBreakdown.accessories) / wattageBreakdown.totalPeak) * 100}%`
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* Efficiency Tier Guidance */}
          <div className={`p-5 rounded-2xl border ${
            isMono ? 'bg-black border-white/60' : isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-slate-50 border-slate-200'
          } text-left space-y-2.5`}>
            <div className="flex items-center gap-2">
              <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-md text-white bg-gradient-to-r ${psuEfficiencyAdvice.color}`}>
                {psuEfficiencyAdvice.tier}
              </span>
              <Gauge className="w-4 h-4 text-amber-500 shrink-0" />
            </div>
            <p className={`text-sm leading-relaxed ${subtleText}`}>
              {psuEfficiencyAdvice.desc}
            </p>
          </div>

          {/* Dynamic Hardware Advisories */}
          {!isFormEmpty && (
            <div className="text-left space-y-2.5">
              <h4 className={`text-xs font-bold uppercase tracking-wider ${subtleText}`}>
                Builder Advisories
              </h4>
              <div className="space-y-2.5">
                {selectedGpu && selectedGpu.isNvidia12VHPWR && (
                  <div className={`p-4 rounded-xl border flex items-start gap-3 ${
                    isDark ? 'border-blue-500/30 bg-blue-500/10' : 'border-blue-200 bg-blue-50'
                  }`}>
                    <ShieldCheck className={`w-5 h-5 shrink-0 mt-0.5 ${isDark ? 'text-blue-400' : 'text-blue-600'}`} />
                    <div>
                      <span className={`text-sm font-bold block ${isDark ? 'text-blue-200' : 'text-blue-900'}`}>ATX 3.0 PCIe 5.0 Requirement</span>
                      <span className={`text-xs sm:text-sm leading-relaxed block mt-0.5 ${isDark ? 'text-blue-300' : 'text-blue-800'}`}>
                        Uses a 12VHPWR / 12V-2x6 power connector. Choose an ATX 3.0 PSU with a native cable instead of multi-adapter bundles.
                      </span>
                    </div>
                  </div>
                )}

                {overclockCpu && selectedCpu && selectedCpu.peak > 200 && (
                  <div className={`p-4 rounded-xl border flex items-start gap-3 ${
                    isDark ? 'border-amber-500/30 bg-amber-500/10' : 'border-amber-200 bg-amber-50'
                  }`}>
                    <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 ${isDark ? 'text-amber-400' : 'text-amber-600'}`} />
                    <div>
                      <span className={`text-sm font-bold block ${isDark ? 'text-amber-200' : 'text-amber-900'}`}>High CPU Thermal Load</span>
                      <span className={`text-xs sm:text-sm leading-relaxed block mt-0.5 ${isDark ? 'text-amber-300' : 'text-amber-800'}`}>
                        Overclocking high-TDP CPUs can exceed 300W peak. Ensure dual 8-pin EPS connectors and at least a 360mm AIO cooler.
                      </span>
                    </div>
                  </div>
                )}

                {nvmeGen5Count > 0 && (
                  <div className={`p-4 rounded-xl border flex items-start gap-3 ${
                    isDark ? 'border-amber-500/30 bg-amber-500/10' : 'border-amber-200 bg-amber-50'
                  }`}>
                    <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 ${isDark ? 'text-amber-400' : 'text-amber-600'}`} />
                    <div>
                      <span className={`text-sm font-bold block ${isDark ? 'text-amber-200' : 'text-amber-900'}`}>M.2 Gen 5 Cooling Needed</span>
                      <span className={`text-xs sm:text-sm leading-relaxed block mt-0.5 ${isDark ? 'text-amber-300' : 'text-amber-800'}`}>
                        Gen 5 NVMe drives draw up to 12W and run hot. Use a motherboard heatsink or dedicated active cooling to prevent throttling.
                      </span>
                    </div>
                  </div>
                )}

                <div className={`p-4 rounded-xl border flex items-start gap-3 ${
                  isDark ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-emerald-200 bg-emerald-50'
                }`}>
                  <CheckCircle2 className={`w-5 h-5 shrink-0 mt-0.5 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
                  <div>
                    <span className={`text-sm font-bold block ${isDark ? 'text-emerald-200' : 'text-emerald-900'}`}>Efficiency Sweet Spot</span>
                    <span className={`text-xs sm:text-sm leading-relaxed block mt-0.5 ${isDark ? 'text-emerald-300' : 'text-emerald-800'}`}>
                      Typical gaming and work loads sit near 40–60% capacity on a {recommendedPower.suggestedPsuSize}W PSU for peak efficiency and quiet fans.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Local Doorstep Integration Banner */}
          <div className={`p-5 rounded-2xl border text-left space-y-3 ${
            isDark ? 'bg-brand/10 border-brand/25' : 'bg-orange-50/70 border-brand/25'
          }`}>
            <h4 className="text-sm font-bold text-brand flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Assam Doorstep Assembly Support</span>
            </h4>
            <p className={`text-xs sm:text-sm leading-relaxed ${subtleText}`}>
              Avoid mismatched connectors or cable routing issues. Get local assembly, clean cable management, and thermal testing from Murari.
            </p>

            <button
              type="button"
              onClick={handleWhatsAppInquiry}
              disabled={isFormEmpty}
              className={`w-full min-h-[48px] py-3 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                isFormEmpty
                  ? isDark
                    ? 'opacity-45 cursor-not-allowed bg-zinc-800 text-zinc-400'
                    : 'opacity-50 cursor-not-allowed bg-slate-200 text-slate-500'
                  : 'bg-brand hover:bg-brand-hover text-white cursor-pointer'
              }`}
            >
              <WhatsAppIcon size={16} />
              <span>Inquire Assembly Support</span>
            </button>
          </div>

        </div>

      </div>
    </div>
  );
}
