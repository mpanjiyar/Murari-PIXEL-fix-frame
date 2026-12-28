export interface BeepCodeInfo {
  id: string;
  pattern: string; // e.g. "1 Short", "1 Long + 2 Short"
  patternDescription: string; // detailed pattern representation
  patternType: 'short' | 'long' | 'mixed' | 'continuous' | 'intervals';
  beepBeats: ('S' | 'L' | 'P')[]; // S=Short, L=Long, P=Pause. Used for visualizer or synthesizer!
  biosBrand: string; // "AMI BIOS", "Award BIOS", "Phoenix BIOS", "Dell", "HP", "Lenovo", "ASUS / Gigabyte / MSI", "Apple / Mac", "Acer", "Intel / Server"
  possibleCause: string;
  affectedComponent: 'RAM' | 'CPU' | 'GPU/Video' | 'Motherboard/Chipset' | 'Power Supply' | 'BIOS/CMOS' | 'Keyboard' | 'Display' | 'Thermal' | 'Other';
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  troubleshooting: string[];
  deviceTypes?: ('Desktop' | 'Laptop' | 'Workstation' | 'Server' | 'All-in-One' | 'Mac')[];
  ledOrIndicator?: string;
  frequencyHz?: number;
  quickFixTime?: string;
  technicalNote?: string;
  models?: string;
  recoveryShortcut?: string;
}

export const BEEP_CODES_DATABASE: BeepCodeInfo[] = [
  // =========================================================================
  // AMI BIOS (American Megatrends)
  // =========================================================================
  {
    id: "ami-1s",
    pattern: "1 Short Beep",
    patternDescription: "•",
    patternType: "short",
    beepBeats: ['S'],
    biosBrand: "AMI BIOS",
    possibleCause: "DRAM refresh failure on legacy AMI BIOS, or normal successful POST boot on modern AMI Aptio UEFI motherboards.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "DRAM LED (if no video)",
    frequencyHz: 850,
    quickFixTime: "5–15 min",
    models: "Classic AMI & Aptio UEFI boards (ASRock, BIOSTAR, ECS, OEM)",
    technicalNote: "If the screen turns on and boots into Windows/BIOS normally, 1 short beep is simply a healthy POST OK signal on newer UEFI systems.",
    troubleshooting: [
      "First confirm whether video output appears; on newer AMI Aptio boards a single short beep means normal boot.",
      "If there is no display, shut down the PC, unplug power, and open the side panel.",
      "Remove all RAM modules and clean the gold contacts gently with an anti-static cloth or 99% isopropyl alcohol.",
      "Insert a single known-good RAM stick into the primary slot (usually A2) and power on.",
      "Test each DIMM slot individually to rule out a faulty motherboard memory channel."
    ]
  },
  {
    id: "ami-2s",
    pattern: "2 Short Beeps",
    patternDescription: "• •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "Parity circuit failure in the first 64KB block of system RAM.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation", "Server"],
    ledOrIndicator: "DRAM Debug LED",
    frequencyHz: 850,
    quickFixTime: "10–20 min",
    models: "AMI Legacy & Workstation boards",
    technicalNote: "Parity mismatches frequently occur when mixing ECC and non-ECC modules or mismatched RAM kits.",
    troubleshooting: [
      "Remove all secondary RAM sticks and test each module individually in slot A2.",
      "Ensure all sticks match identical speed, voltage, and ECC/non-ECC specification.",
      "Reset BIOS to defaults (disable XMP/EXPO/DOCP overclock profiles temporarily).",
      "Run MemTest86 from a USB drive if the system intermittently reaches POST."
    ]
  },
  {
    id: "ami-3s",
    pattern: "3 Short Beeps",
    patternDescription: "• • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "Base 64KB RAM read/write test failure. BIOS cannot initialize working memory.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "DRAM LED solid amber/red",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "AMI Legacy & Modern Aptio desktops",
    technicalNote: "Base 64KB holds the BIOS interrupt vector table—even one bad solder joint or dirty pin halts POST immediately.",
    troubleshooting: [
      "Unplug power and perform a CMOS reset (remove the CR2032 battery for 5 minutes or bridge CLR_CMOS).",
      "Reseat RAM firmly until both side retaining latches click completely into place.",
      "Try booting with a single stick in slot A2, then B2, to isolate bad slots.",
      "Swap in a known-good RAM module to confirm whether the stick or motherboard slot failed."
    ]
  },
  {
    id: "ami-4s",
    pattern: "4 Short Beeps",
    patternDescription: "• • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "System timer / motherboard clock generator (Timer #1) malfunction.",
    affectedComponent: "Motherboard/Chipset",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "CPU / Boot POST stall",
    frequencyHz: 850,
    quickFixTime: "Shop Repair",
    models: "AMI Desktop & Industrial boards",
    technicalNote: "A failing CR2032 coin battery (< 2.7V) can occasionally trigger clock sync faults alongside real crystal oscillator failure.",
    troubleshooting: [
      "Replace the CR2032 CMOS battery with a fresh 3V cell.",
      "Disconnect power and hold the physical power button for 30 seconds to drain residual capacitor charge.",
      "Remove all PCIe expansion cards and USB devices to eliminate bus shorts.",
      "If the error persists, the motherboard clock controller or Super I/O chip requires board-level repair."
    ]
  },
  {
    id: "ami-5s",
    pattern: "5 Short Beeps",
    patternDescription: "• • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "Processor (CPU) error, failed initialization, or missing video output on some modern AMI UEFI boards.",
    affectedComponent: "CPU",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation", "Server"],
    ledOrIndicator: "CPU Debug LED red",
    frequencyHz: 850,
    quickFixTime: "15–30 min",
    models: "ASRock, Gigabyte, Intel & OEM AMI boards",
    technicalNote: "On many ASRock UEFI boards (e.g. B450/B550/Z690), 5 short beeps also means 'No Graphics Card / Monitor Detected' when using an F-series CPU without integrated graphics.",
    troubleshooting: [
      "Verify the 8-pin (EPS 12V) CPU power cable is firmly seated at the top-left of the motherboard.",
      "Ensure the CPU cooler fan is plugged into the 'CPU_FAN' header (some boards refuse to POST with 0 RPM).",
      "On F-series CPUs (no iGPU), confirm your monitor is plugged into the dedicated GPU with power cables seated.",
      "Inspect the CPU socket pins carefully for bends, dust, or leaked thermal paste if recently installed."
    ]
  },
  {
    id: "ami-6s",
    pattern: "6 Short Beeps",
    patternDescription: "• • • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "Keyboard controller (8042 / Gate A20 line) error preventing protected mode handoff.",
    affectedComponent: "Keyboard",
    severity: "Medium",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "USB / PS/2 port fault",
    frequencyHz: 850,
    quickFixTime: "5–10 min",
    models: "AMI Legacy & Aptio boards",
    technicalNote: "A shorted USB keyboard cable or liquid-damaged front USB header can trigger this exact controller error.",
    troubleshooting: [
      "Unplug the keyboard and all USB peripherals, then reboot to see if POST completes.",
      "Connect a basic wired keyboard to a rear USB 2.0 port (avoid USB 3.x hubs or adapters).",
      "Inspect the keyboard cable and PS/2/USB port pins for bends, shorts, or debris.",
      "If using a front-panel case USB header, temporarily unplug it from the motherboard."
    ]
  },
  {
    id: "ami-7s",
    pattern: "7 Short Beeps",
    patternDescription: "• • • • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "Virtual mode exception error—CPU hardware exception or internal interrupt fault.",
    affectedComponent: "CPU",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "CPU / VRM Fault",
    frequencyHz: 850,
    quickFixTime: "20–40 min",
    models: "AMI Desktop motherboards",
    technicalNote: "Unstable undervolts, aggressive PBO/overclock curves, or degraded VRM MOSFETs frequently trigger exception halts.",
    troubleshooting: [
      "Clear CMOS to reset CPU multipliers, undervolts, and load-line calibration back to stock defaults.",
      "Inspect VRM capacitors and MOSFET heatsinks around the CPU socket for bulging, burns, or discoloration.",
      "Update BIOS to the latest stable version if the PC can intermittently enter UEFI.",
      "Test with a compatible replacement processor to confirm CPU integrity."
    ]
  },
  {
    id: "ami-8s",
    pattern: "8 Short Beeps",
    patternDescription: "• • • • • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "Display memory (VRAM) read/write test failure. System cannot initialize graphics output.",
    affectedComponent: "GPU/Video",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "VGA Debug LED white/green",
    frequencyHz: 850,
    quickFixTime: "10–20 min",
    models: "AMI Desktop & Workstation boards",
    technicalNote: "Heavy saggy GPUs can lose pin contact in the PCIe x16 slot—support brackets prevent recurrence.",
    troubleshooting: [
      "Power off completely and remove the dedicated graphics card from the PCIe slot.",
      "Clean the GPU gold PCIe contacts with 99% isopropyl alcohol and clear dust from the slot.",
      "Reseat the GPU firmly until the retention latch clicks locked, and secure the rear bracket screw.",
      "Verify every 6-pin, 8-pin, or 12VHPWR PCIe power cable is pushed completely flush.",
      "If your CPU includes integrated graphics, remove the GPU and test display via the motherboard port."
    ]
  },
  {
    id: "ami-9s",
    pattern: "9 Short Beeps",
    patternDescription: "• • • • • • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "ROM checksum error—the BIOS firmware image stored on the SPI chip does not match its expected signature.",
    affectedComponent: "BIOS/CMOS",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation", "Server"],
    ledOrIndicator: "BIOS Flashback LED",
    frequencyHz: 850,
    quickFixTime: "15–30 min",
    models: "AMI UEFI / Legacy motherboards",
    technicalNote: "Common after an interrupted BIOS update or sudden power cut during flashing. Use BIOS Flashback if your rear I/O supports it.",
    troubleshooting: [
      "Clear CMOS using the JBAT1 / CLR_CMOS jumper with power unplugged for 2 minutes.",
      "Use your motherboard's USB BIOS Flashback button with a FAT32 drive containing the renamed ROM file.",
      "Replace the CR2032 battery to ensure reliable CMOS register state.",
      "If socketed or unrecoverable, the SPI BIOS chip must be reprogrammed externally with a CH341A programmer."
    ]
  },
  {
    id: "ami-10s",
    pattern: "10 Short Beeps",
    patternDescription: "• • • • • • • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "CMOS shutdown register read/write error on the motherboard chipset.",
    affectedComponent: "BIOS/CMOS",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "No POST / CMOS Fault",
    frequencyHz: 850,
    quickFixTime: "Shop Repair",
    models: "AMI Classic & OEM Desktops",
    technicalNote: "Usually points to physical degradation inside the Super I/O controller or Southbridge RTC circuit.",
    troubleshooting: [
      "Unplug AC power, remove the CR2032 battery, and short the CMOS clear jumper for 30 seconds.",
      "Install a fresh 3V CR2032 battery and attempt a minimal boot (CPU + 1 RAM stick only).",
      "Disconnect all drives, USB headers, and front-panel audio to isolate potential shorts.",
      "If still beeping, motherboard replacement or chipset-level repair is needed."
    ]
  },
  {
    id: "ami-11s",
    pattern: "11 Short Beeps",
    patternDescription: "• • • • • • • • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "CPU L2 cache memory test failure.",
    affectedComponent: "CPU",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "CPU Debug LED",
    frequencyHz: 850,
    quickFixTime: "15–30 min",
    models: "AMI Legacy & Workstation boards",
    technicalNote: "May still boot if cache is temporarily disabled in BIOS, though performance will drop noticeably.",
    troubleshooting: [
      "Reset CPU voltages and clock ratios to factory defaults by clearing CMOS.",
      "Check CPU temperatures and ensure adequate cooler mounting pressure.",
      "If BIOS is accessible intermittently, disable CPU Internal/L2 Cache to back up critical data.",
      "Replace the faulty CPU or verify socket pin integrity."
    ]
  },
  {
    id: "ami-1l2s",
    pattern: "1 Long + 2 Short Beeps",
    patternDescription: "▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "Video / graphics subsystem failure or display output not detected.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "VGA LED solid",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "AMI Aptio & Legacy desktops",
    technicalNote: "Verify the monitor is powered on before turning on the PC—some DisplayPort cables fail to complete handshake during cold boot.",
    troubleshooting: [
      "Confirm the monitor cable is plugged into the dedicated GPU port, NOT the motherboard rear I/O.",
      "Power on the monitor first, swap HDMI/DisplayPort cables, and test a different monitor port.",
      "Reseat the GPU in the primary PCIe x16 slot and re-click all PCIe power cables.",
      "Try removing the GPU and booting off integrated graphics (if supported by your CPU)."
    ]
  },
  {
    id: "ami-1l3s",
    pattern: "1 Long + 3 Short Beeps",
    patternDescription: "▬ • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "Conventional / extended RAM test failure, or GPU DAC/output fault on newer UEFI builds.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "DRAM / VGA LED",
    frequencyHz: 850,
    quickFixTime: "10–20 min",
    models: "AMI Aptio UEFI & Legacy desktops",
    technicalNote: "A dual-meaning code: check RAM seating in A2/B2 first, then test your graphics card and display cable.",
    troubleshooting: [
      "Test each RAM module individually in slot A2 and confirm latches lock firmly.",
      "Verify dual-channel kits are installed in slots A2 and B2 (2nd and 4th from CPU).",
      "Clean gold contacts on both RAM sticks and GPU PCIe fingers.",
      "Test an alternate HDMI/DP cable or remove discrete GPU to test integrated graphics."
    ]
  },
  {
    id: "ami-1l8s",
    pattern: "1 Long + 8 Short Beeps",
    patternDescription: "▬ • • • • • • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "Display / retrace test failed—graphics adapter cannot sync video timing with the monitor.",
    affectedComponent: "GPU/Video",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "VGA Debug LED",
    frequencyHz: 850,
    quickFixTime: "10–20 min",
    models: "AMI Legacy & OEM motherboards",
    technicalNote: "Avoid passive HDMI-to-VGA or broken DisplayPort adapters during POST troubleshooting.",
    troubleshooting: [
      "Connect directly via a known-good HDMI or DisplayPort cable without adapters.",
      "Reseat the graphics card and inspect PCIe slot pins for bent contacts or dust.",
      "Verify external GPU power cables come from separate PSU rails on high-wattage cards.",
      "Test the GPU in a secondary system or test a spare card."
    ]
  },
  {
    id: "ami-2l1s",
    pattern: "2 Long + 1 Short Beeps",
    patternDescription: "▬ ▬ •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'L', 'P', 'S'],
    biosBrand: "AMI BIOS",
    possibleCause: "BIOS boot block / firmware recovery mode triggered due to corrupted primary UEFI image.",
    affectedComponent: "BIOS/CMOS",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "BIOS Recovery LED",
    frequencyHz: 850,
    quickFixTime: "15–30 min",
    models: "AMI Aptio UEFI motherboards",
    technicalNote: "USB flash drives for BIOS recovery must be MBR-partitioned and formatted FAT32 (usually ≤ 32 GB works best).",
    troubleshooting: [
      "Download the exact BIOS file for your motherboard revision on another PC.",
      "Copy the file onto a FAT32 USB stick and plug it into the designated BIOS Flashback USB port.",
      "Allow recovery 5–8 minutes to finish without turning off power.",
      "Reset CMOS after successful recovery and re-enable your preferred boot mode."
    ]
  },
  {
    id: "ami-cont",
    pattern: "Continuous Beep",
    patternDescription: "▬ ▬ ▬ ▬...",
    patternType: "continuous",
    beepBeats: ['L', 'L', 'L', 'L'],
    biosBrand: "AMI BIOS",
    possibleCause: "RAM or graphics card missing completely, or stuck keyboard key / PSU short.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "No Display / Immediate Halt",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "AMI Desktop motherboards",
    technicalNote: "Check both the 24-pin ATX connector and RAM latching—partially inserted DDR4/DDR5 sticks can trigger non-stop tones.",
    troubleshooting: [
      "Ensure at least one RAM module is firmly locked in slot A2.",
      "Reseat the graphics card and confirm its PCIe lock clicks shut.",
      "Check all modular PSU cables on both the power supply and motherboard ends.",
      "Unplug USB devices and test outside the case if a motherboard standoff short is suspected."
    ]
  },

  // =========================================================================
  // AWARD BIOS (Phoenix-Award)
  // =========================================================================
  {
    id: "award-1s",
    pattern: "1 Short Beep",
    patternDescription: "•",
    patternType: "short",
    beepBeats: ['S'],
    biosBrand: "Award BIOS",
    possibleCause: "Normal POST completion — all core motherboard hardware passed startup checks.",
    affectedComponent: "Other",
    severity: "Low",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "Green Power LED",
    frequencyHz: 900,
    quickFixTime: "2–5 min",
    models: "Classic Gigabyte, ASUS, ABIT & MSI Award boards",
    technicalNote: "If the PC gives 1 healthy short beep with a blank screen, the fault is almost always your monitor input selection or video cable.",
    troubleshooting: [
      "No hardware error! This confirms POST passed successfully.",
      "If the screen stays black, verify monitor power, input source (HDMI 1 / DP), and cable seating.",
      "Try connecting the display to the GPU rather than the motherboard output."
    ]
  },
  {
    id: "award-2s",
    pattern: "2 Short Beeps",
    patternDescription: "• •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S'],
    biosBrand: "Award BIOS",
    possibleCause: "CMOS configuration mismatch or weak/dead CR2032 backup battery.",
    affectedComponent: "BIOS/CMOS",
    severity: "Medium",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "Checksum Error Prompt",
    frequencyHz: 900,
    quickFixTime: "5–10 min",
    models: "Award BIOS desktops",
    technicalNote: "If Windows clock resets to the year 2000/2010 after unplugging the PC, replace the coin battery immediately.",
    troubleshooting: [
      "Press DEL or F2 at startup, select 'Load Optimized Defaults', save, and reboot.",
      "Replace the CR2032 3V lithium coin cell battery if errors return after power-off.",
      "Verify boot priority (Windows Boot Manager / SSD) after reloading defaults."
    ]
  },
  {
    id: "award-1l1s",
    pattern: "1 Long + 1 Short Beeps",
    patternDescription: "▬ •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S'],
    biosBrand: "Award BIOS",
    possibleCause: "RAM or motherboard system board logic error.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "DRAM / POST Halt",
    frequencyHz: 900,
    quickFixTime: "10–20 min",
    models: "Award BIOS desktops",
    technicalNote: "Award uses a ~450ms long tone followed by a brief ~120ms short tone for critical memory bank failures.",
    troubleshooting: [
      "Unplug power, remove all RAM sticks, and inspect DIMM slots for dust or burn marks.",
      "Test one RAM stick at a time across different slots.",
      "Clear CMOS to reset aggressive memory timings back to JEDEC defaults."
    ]
  },
  {
    id: "award-1l2s",
    pattern: "1 Long + 2 Short Beeps",
    patternDescription: "▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S'],
    biosBrand: "Award BIOS",
    possibleCause: "Monitor or graphics card initialization failure (no VGA ROM response).",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "VGA Error",
    frequencyHz: 900,
    quickFixTime: "10–15 min",
    models: "Award BIOS desktops",
    technicalNote: "The single most famous Award BIOS GPU code—check both PCIe seating and supplemental 6/8-pin power cables.",
    troubleshooting: [
      "Check the HDMI/DisplayPort/DVI cable on both monitor and GPU ends.",
      "Remove the dedicated GPU, clean dust from the PCIe slot, and reseat firmly.",
      "Connect PSU power cables directly without daisy-chain adapters.",
      "Test integrated graphics output (with dedicated GPU removed) to isolate the GPU."
    ]
  },
  {
    id: "award-1l3s",
    pattern: "1 Long + 3 Short Beeps",
    patternDescription: "▬ • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Award BIOS",
    possibleCause: "Keyboard controller error or GPU VRAM fault depending on board revision.",
    affectedComponent: "Keyboard",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "Keyboard / VGA Fault",
    frequencyHz: 900,
    quickFixTime: "10–15 min",
    models: "Award BIOS & Phoenix-Award boards",
    technicalNote: "Award 6.00PG uses 1L+3S for keyboard controller errors, whereas select Gigabyte boards map it to video memory.",
    troubleshooting: [
      "Check for stuck keys and unplug all USB accessories except a basic keyboard.",
      "Try a different keyboard port (rear USB 2.0 or PS/2).",
      "If the issue persists, reseat the graphics card and clean its PCIe edge connector."
    ]
  },
  {
    id: "award-1l9s",
    pattern: "1 Long + 9 Short Beeps",
    patternDescription: "▬ • • • • • • • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Award BIOS",
    possibleCause: "Flash BIOS ROM read error—firmware chip failed checksum verification.",
    affectedComponent: "BIOS/CMOS",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "DualBIOS Recovery",
    frequencyHz: 900,
    quickFixTime: "20–40 min",
    models: "Gigabyte / Award Flash ROM boards",
    technicalNote: "On Gigabyte DualBIOS boards, powering off and holding the power button for 10 seconds can force backup BIOS restoration.",
    troubleshooting: [
      "Power off and clear CMOS using the jumper pins.",
      "If your board has DualBIOS, trigger backup BIOS recovery per the manual.",
      "Prepare a FAT32 USB stick with the official BIOS ROM if recovery screen appears.",
      "If unrecoverable, reflash or replace the SPI flash ROM chip."
    ]
  },
  {
    id: "award-3l",
    pattern: "3 Long Beeps",
    patternDescription: "▬ ▬ ▬",
    patternType: "long",
    beepBeats: ['L', 'P', 'L', 'P', 'L'],
    biosBrand: "Award BIOS",
    possibleCause: "Keyboard controller (Gate A20 / 3270 keyboard card) initialization error.",
    affectedComponent: "Keyboard",
    severity: "Medium",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "POST Keyboard Halt",
    frequencyHz: 900,
    quickFixTime: "5–10 min",
    models: "Award BIOS desktops",
    technicalNote: "Unplug wireless keyboard USB receivers and Bluetooth dongles during diagnostics.",
    troubleshooting: [
      "Disconnect all USB/PS2 keyboards and reboot to test if the tone clears.",
      "Inspect rear USB ports for bent pins touching the metal shielding.",
      "Replace the keyboard or use a simple wired USB 2.0 keyboard."
    ]
  },
  {
    id: "award-contl",
    pattern: "Continuous Long Beeps",
    patternDescription: "▬ ▬ ▬ ▬...",
    patternType: "continuous",
    beepBeats: ['L', 'L', 'L', 'L'],
    biosBrand: "Award BIOS",
    possibleCause: "RAM module unseated, incompatible, or completely dead.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "DRAM Error",
    frequencyHz: 900,
    quickFixTime: "10–15 min",
    models: "Award BIOS desktops",
    technicalNote: "Listen closely: evenly spaced LONG repeating tones = RAM; rapid SHORT repeating tones = PSU/Power!",
    troubleshooting: [
      "Check RAM compatibility (DDR2/DDR3/DDR4 generation and maximum capacity).",
      "Press each RAM stick firmly down until side locking clips snap shut automatically.",
      "Test sticks one-by-one in the primary slot to identify the failed module."
    ]
  },
  {
    id: "award-conts",
    pattern: "Continuous Short Beeps",
    patternDescription: "• • • •...",
    patternType: "continuous",
    beepBeats: ['S', 'S', 'S', 'S'],
    biosBrand: "Award BIOS",
    possibleCause: "Power Supply (PSU) voltage fluctuation, bad rail, or motherboard power short.",
    affectedComponent: "Power Supply",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "PSU Fault / Cycling Power",
    frequencyHz: 950,
    quickFixTime: "20–40 min",
    models: "Award BIOS desktops",
    technicalNote: "Rapid short beeps almost always trace back to sagging +12V/+5V rails or a failing PSU capacitor.",
    troubleshooting: [
      "Verify the 24-pin ATX and 4/8-pin EPS CPU cables are seated flush without gaps.",
      "Confirm PSU wattage safely exceeds system demand (use the TechVanta PSU Calculator).",
      "Unplug extra drives and RGB hubs to check for power shorts.",
      "Swap in a known-good PSU to confirm voltage stability."
    ]
  },
  {
    id: "award-hilow",
    pattern: "High/Low Repeating Siren",
    patternDescription: "▲▼▲▼ repeating",
    patternType: "intervals",
    beepBeats: ['L', 'S', 'L', 'S'],
    biosBrand: "Award BIOS",
    possibleCause: "CPU overheat emergency siren or severe fan/voltage alarm.",
    affectedComponent: "Thermal",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "CPU Temp > 90°C Alarm",
    frequencyHz: 1100,
    quickFixTime: "15–30 min",
    models: "Award BIOS desktops",
    technicalNote: "Sounds like a classic police siren (two-tone alternating). Power down immediately to protect CPU silicon!",
    troubleshooting: [
      "Shut off power immediately so the processor does not suffer thermal damage.",
      "Inspect the CPU cooler fan/AIO pump—ensure blades spin freely and cables aren't obstructing it.",
      "Re-mount the CPU cooler with fresh thermal paste and remove any factory plastic film.",
      "Plug the cooler cable into the header labeled 'CPU_FAN' (not SYS_FAN)."
    ]
  },

  // =========================================================================
  // PHOENIX BIOS (Multi-group dotted sequences)
  // =========================================================================
  {
    id: "phx-113",
    pattern: "1-1-3 Beeps",
    patternDescription: "• [pause] • [pause] • • •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Phoenix BIOS",
    possibleCause: "CMOS read/write failure—motherboard cannot save or retrieve BIOS configuration bytes.",
    affectedComponent: "BIOS/CMOS",
    severity: "High",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "CMOS Fault",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "Phoenix 4.0 / OEM laptops & desktops",
    technicalNote: "Phoenix codes always group beeps with clear pauses (e.g., 1 – pause – 1 – pause – 3). Count the groups carefully!",
    troubleshooting: [
      "Replace the CR2032 CMOS battery with a new 3V lithium cell.",
      "Perform a full power drain (unplug AC, remove main battery if laptop, hold power 30s).",
      "Enter BIOS if accessible and save factory defaults."
    ]
  },
  {
    id: "phx-114",
    pattern: "1-1-4 Beeps",
    patternDescription: "• [pause] • [pause] • • • •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Phoenix BIOS",
    possibleCause: "BIOS ROM checksum failed—corrupted boot firmware blocks.",
    affectedComponent: "BIOS/CMOS",
    severity: "High",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "ROM Recovery Prompt",
    frequencyHz: 850,
    quickFixTime: "20–40 min",
    models: "Phoenix 4.0 & legacy OEM boards",
    technicalNote: "BIOS recovery via Crisis Disk / USB (Fn+Esc or Win+B on OEM laptops) can often recover this without replacing the board.",
    troubleshooting: [
      "Perform a hardware CMOS jumper reset with power completely disconnected.",
      "Attempt vendor-specific USB BIOS recovery using the exact model firmware file.",
      "If the BIOS chip is damaged, reprogram or replace the EEPROM."
    ]
  },
  {
    id: "phx-1223",
    pattern: "1-2-2-3 Beeps",
    patternDescription: "• •• •• •••",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Phoenix BIOS",
    possibleCause: "BIOS ROM checksum error during early boot block verification.",
    affectedComponent: "BIOS/CMOS",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Server"],
    ledOrIndicator: "Boot Block Error",
    frequencyHz: 850,
    quickFixTime: "Shop Repair",
    models: "Phoenix TrustedCore / Server & Laptop systems",
    technicalNote: "4-digit Phoenix 4.0 sequence—typical on enterprise laptops and rack servers after a brownout.",
    troubleshooting: [
      "Perform an EC/power reset and replace the CMOS battery.",
      "Try OEM BIOS crisis recovery from a FAT32 USB flash drive.",
      "If recovery fails repeatedly, reflash the SPI ROM chip using an external programmer."
    ]
  },
  {
    id: "phx-131",
    pattern: "1-3-1 Beeps",
    patternDescription: "• [pause] • • • [pause] •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S'],
    biosBrand: "Phoenix BIOS",
    possibleCause: "DRAM refresh verification failed inside the memory controller.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "Memory Refresh Fault",
    frequencyHz: 850,
    quickFixTime: "10–20 min",
    models: "Phoenix BIOS desktops & laptops",
    technicalNote: "Often caused by oxidized gold fingers on laptop SO-DIMMs or mismatched dual-rank sticks.",
    troubleshooting: [
      "Remove and reseat all RAM modules firmly at a 45° angle (SO-DIMM) until clips snap.",
      "Test each memory stick one at a time in Slot 1.",
      "Confirm RAM voltage matches motherboard spec (e.g., DDR3L 1.35V vs DDR3 1.5V)."
    ]
  },
  {
    id: "phx-1311",
    pattern: "1-3-1-1 Beeps",
    patternDescription: "• ••• • •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'P', 'S'],
    biosBrand: "Phoenix BIOS",
    possibleCause: "DRAM refresh test failed on 4-group Phoenix 4.0 firmware.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Laptop", "Desktop", "Workstation"],
    ledOrIndicator: "RAM Error LED",
    frequencyHz: 850,
    quickFixTime: "10–20 min",
    models: "Phoenix 4.0 Laptops (Toshiba, Sony, HP Legacy)",
    technicalNote: "Identical root cause to 1-3-1—always isolate a single known-good stick before blaming the motherboard.",
    troubleshooting: [
      "Clean gold contacts and blow dust from DIMM/SO-DIMM sockets.",
      "Test each stick individually in both memory slots.",
      "Reset CMOS by removing the coin battery for 5 minutes."
    ]
  },
  {
    id: "phx-1341",
    pattern: "1-3-4-1 Beeps",
    patternDescription: "• ••• •••• •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S'],
    biosBrand: "Phoenix BIOS",
    possibleCause: "RAM address line failure in the lower 512KB region.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "DIMM Channel Halt",
    frequencyHz: 850,
    quickFixTime: "15–25 min",
    models: "Phoenix 4.0 Desktops & Workstations",
    technicalNote: "Address line failures point to a dead memory IC chip on a stick or a bent CPU socket pin handling memory channels.",
    troubleshooting: [
      "Swap out RAM sticks one by one until the faulty module is isolated.",
      "Try a different memory channel slot (e.g. Slot B instead of Slot A).",
      "Inspect CPU socket pins if the issue started right after a processor upgrade."
    ]
  },
  {
    id: "phx-324",
    pattern: "3-2-4 Beeps",
    patternDescription: "••• •• ••••",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Phoenix BIOS",
    possibleCause: "Keyboard controller test failure during POST initialization.",
    affectedComponent: "Keyboard",
    severity: "Medium",
    deviceTypes: ["Desktop", "Laptop"],
    ledOrIndicator: "Caps/Num Lock Stuck",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "Phoenix 4.0 Laptops & Desktops",
    technicalNote: "Liquid spills on laptop keyboards commonly short matrix lines and trigger 3-2-4 on power-up.",
    troubleshooting: [
      "Check for stuck keys or debris under keycaps.",
      "On desktops, unplug all keyboards/USB hubs and test with a basic wired keyboard.",
      "On laptops, disconnect the internal keyboard ribbon temporarily and test with a USB keyboard."
    ]
  },
  {
    id: "phx-334",
    pattern: "3-3-4 Beeps",
    patternDescription: "••• ••• ••••",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Phoenix BIOS",
    possibleCause: "Video memory initialization test failure—no display adapter detected.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "No Video Output",
    frequencyHz: 850,
    quickFixTime: "10–25 min",
    models: "Phoenix 4.0 Desktops & Workstations",
    technicalNote: "One of the most common Phoenix desktop errors—verify GPU power rails and PCIe latching first.",
    troubleshooting: [
      "Remove and reseat the graphics card firmly in its PCIe slot.",
      "Verify all external GPU power cables are fully connected.",
      "Connect an external monitor via HDMI/VGA on laptops to rule out a disconnected LCD flex cable."
    ]
  },
  {
    id: "phx-421",
    pattern: "4-2-1 Beeps",
    patternDescription: "•••• •• •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'P', 'S'],
    biosBrand: "Phoenix BIOS",
    possibleCause: "Timer tick failure—motherboard system timer chip is not responding.",
    affectedComponent: "Motherboard/Chipset",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop"],
    ledOrIndicator: "System Board Failure",
    frequencyHz: 850,
    quickFixTime: "Shop Repair",
    models: "Phoenix BIOS desktops & laptops",
    technicalNote: "A classic indicator of chipset/crystal failure or severely low standby rail voltage.",
    troubleshooting: [
      "Drain all residual power and replace the CMOS coin cell battery.",
      "Disconnect all drives and add-on cards to rule out a shorted component pulling down 3.3V.",
      "If persistent, the system board requires chip-level repair or replacement."
    ]
  },

  // =========================================================================
  // DELL (OptiPlex, Latitude, Inspiron, XPS, Precision)
  // =========================================================================
  {
    id: "dell-1b",
    pattern: "1 Beep",
    patternDescription: "•",
    patternType: "short",
    beepBeats: ['S'],
    biosBrand: "Dell",
    possibleCause: "Possible motherboard / BIOS ROM checksum corruption.",
    affectedComponent: "Motherboard/Chipset",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "Power LED 1 Amber",
    frequencyHz: 950,
    quickFixTime: "15–30 min",
    models: "Dell OptiPlex, Inspiron, Latitude, XPS",
    technicalNote: "Dell BIOS Recovery Shortcut: Unplug power, hold Ctrl + Esc, plug power back in, keep holding until recovery screen appears.",
    troubleshooting: [
      "Perform a hard flea-power reset: unplug AC, hold power button 20 seconds, reconnect.",
      "Hold Ctrl + Esc while connecting AC power to launch Dell BIOS Recovery.",
      "If recovery fails to launch, the SPI BIOS chip or system board may require replacement."
    ]
  },
  {
    id: "dell-2b",
    pattern: "2 Beeps",
    patternDescription: "• •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S'],
    biosBrand: "Dell",
    possibleCause: "No RAM (memory) detected by the system board.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "All-in-One"],
    ledOrIndicator: "Amber 2-1 or 2-3 Blink",
    frequencyHz: 950,
    quickFixTime: "10–15 min",
    models: "Dell Latitude, Inspiron, OptiPlex, Vostro",
    technicalNote: "Home Dell systems do NOT support ECC memory—installing server ECC sticks immediately triggers 2 beeps.",
    troubleshooting: [
      "Confirm RAM sticks are compatible non-ECC DDR3/DDR4/DDR5 modules.",
      "Remove memory, clean dust from DIMM/SO-DIMM slots, and reseat until latches snap.",
      "Boot with one single stick in Slot A / DIMM 1 to identify a bad stick or slot."
    ]
  },
  {
    id: "dell-3b",
    pattern: "3 Beeps",
    patternDescription: "• • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S'],
    biosBrand: "Dell",
    possibleCause: "System board / chipset / DMA controller error.",
    affectedComponent: "Motherboard/Chipset",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "Amber 3-1 / Solid Amber",
    frequencyHz: 950,
    quickFixTime: "Shop Repair",
    models: "Dell Inspiron, Latitude, OptiPlex",
    technicalNote: "Strip the machine down to bare minimum (PSU + CPU + 1 RAM stick) before declaring the board faulty.",
    troubleshooting: [
      "Disconnect SSD/HDD, Wi-Fi card, optical drive, and all USB devices.",
      "Perform a 30-second power drain and remove the CMOS battery for 5 minutes.",
      "If 3 beeps continue with minimal hardware, the motherboard requires replacement."
    ]
  },
  {
    id: "dell-4b",
    pattern: "4 Beeps",
    patternDescription: "• • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Dell",
    possibleCause: "RAM read/write verification failure—memory stick detected but failing byte tests.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "All-in-One"],
    ledOrIndicator: "Amber 2-5 (Invalid Memory)",
    frequencyHz: 950,
    quickFixTime: "10–15 min",
    models: "Dell Latitude, Inspiron, XPS, OptiPlex",
    technicalNote: "On newer XPS/Latitude models, mixing high-speed XMP kits with stock OEM RAM often triggers 4 beeps.",
    troubleshooting: [
      "Test each stick of RAM individually in Slot 1.",
      "Remove mismatched aftermarket upgrades and revert to the original matched kit.",
      "Replace the stick that fails solo testing."
    ]
  },
  {
    id: "dell-5b",
    pattern: "5 Beeps",
    patternDescription: "• • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Dell",
    possibleCause: "Real-Time Clock (RTC) power failure—dead or weak CMOS coin battery.",
    affectedComponent: "BIOS/CMOS",
    severity: "Medium",
    deviceTypes: ["Desktop", "Laptop", "All-in-One"],
    ledOrIndicator: "Amber 3-1 RTC Battery",
    frequencyHz: 950,
    quickFixTime: "5–15 min",
    models: "Dell OptiPlex, Latitude, Inspiron, Vostro",
    technicalNote: "Very easy fix! Most Dell desktops use a standard CR2032 cell; some slim laptops use a 2-pin wrapped CR2032 lead.",
    troubleshooting: [
      "Locate the CR2032 CMOS battery on the motherboard (or wrapped cable pack in laptops).",
      "Replace it with a brand-new 3V CR2032 cell (check polarity: '+' facing up).",
      "Boot into BIOS (F2), set accurate date/time, save, and exit."
    ]
  },
  {
    id: "dell-6b",
    pattern: "6 Beeps",
    patternDescription: "• • • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Dell",
    possibleCause: "Video card / graphics subsystem chip failure (dGPU or integrated).",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "Amber 3-2 / GPU Fault",
    frequencyHz: 950,
    quickFixTime: "15–30 min / Shop",
    models: "Dell XPS, Precision, Alienware, OptiPlex",
    technicalNote: "On Dell laptops with solder-down GPUs, test an external HDMI monitor first; if both are dead, the GPU BGA rail needs specialist service.",
    troubleshooting: [
      "Desktops: Remove, clean, and firmly reseat the PCIe graphics card and all PSU power cables.",
      "Laptops: Perform a hard reset and test output via HDMI/DisplayPort to an external display.",
      "Check Dell ePSA diagnostics (hold Fn + Power button on boot) if video returns intermittently."
    ]
  },
  {
    id: "dell-7b",
    pattern: "7 Beeps",
    patternDescription: "• • • • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Dell",
    possibleCause: "Processor (CPU) failure or CPU cache initialization crash.",
    affectedComponent: "CPU",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "Amber 2-1 CPU Failure",
    frequencyHz: 950,
    quickFixTime: "Shop Repair",
    models: "Dell Inspiron, Latitude, Precision, OptiPlex",
    technicalNote: "On Dell laptops with soldered CPUs, 7 beeps often signals failed CPU VCore MOSFET power delivery rather than the die itself.",
    troubleshooting: [
      "Desktops: Reseat CPU, inspect socket pins, and verify 4/8-pin EPS 12V cable is plugged in.",
      "Check that the CPU fan spins and heatsink has fresh thermal paste.",
      "Laptops: Try a full battery disconnect + 60-second power button discharge; otherwise seek board-level repair."
    ]
  },
  {
    id: "dell-8b",
    pattern: "8 Beeps",
    patternDescription: "• • • • • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Dell",
    possibleCause: "LCD Display panel detection failure (common on Dell laptops & All-in-Ones).",
    affectedComponent: "Display",
    severity: "High",
    deviceTypes: ["Laptop", "All-in-One"],
    ledOrIndicator: "Amber 2-8 LCD Power Rail",
    frequencyHz: 950,
    quickFixTime: "15–30 min",
    models: "Dell Inspiron, Latitude, XPS, Vostro Laptops",
    technicalNote: "Quick test: hold the 'D' key while pressing Power to run Dell's built-in LCD color-cycle BIST test!",
    troubleshooting: [
      "Connect an external monitor via HDMI or USB-C. If external video works, the GPU is healthy.",
      "Run LCD BIST by holding the 'D' key + Power button to verify if the panel displays solid colors.",
      "Disconnect battery and reseat the internal eDP/LVDS LCD flex cable at both motherboard and panel ends.",
      "Replace the eDP display cable or LCD panel if still failing."
    ]
  },
  {
    id: "dell-132",
    pattern: "1-3-2 Beeps (Classic OptiPlex)",
    patternDescription: "• [pause] ••• [pause] ••",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S'],
    biosBrand: "Dell",
    possibleCause: "Memory initialization error on Dell OptiPlex / Precision desktops.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "Diagnostic Lights 1-3",
    frequencyHz: 900,
    quickFixTime: "10–15 min",
    models: "Dell OptiPlex, Dimension, Precision",
    technicalNote: "Very common on Dell desktops after moving/shipping the tower when a RAM stick loosens slightly.",
    troubleshooting: [
      "Open the side latch and remove all RAM sticks.",
      "Blow compressed air into the slots and clean contacts.",
      "Reinstall one stick in DIMM 1 (white tab slot) and test before adding the remaining sticks."
    ]
  },
  {
    id: "dell-21-amber",
    pattern: "2 Short + 1 Pause (Modern 2-1)",
    patternDescription: "• • [pause] •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'P', 'S'],
    biosBrand: "Dell",
    possibleCause: "CPU failure or VCore power rail error on modern Dell LED + Beep diagnostic platforms.",
    affectedComponent: "CPU",
    severity: "Critical",
    deviceTypes: ["Laptop", "Desktop", "Workstation"],
    ledOrIndicator: "2 Amber + 1 White LED",
    frequencyHz: 950,
    quickFixTime: "Shop Repair",
    models: "Modern Dell Latitude, XPS, Precision, OptiPlex (2018+)",
    technicalNote: "Modern Dells pair amber/white power LED flashes with beeps: count the amber flashes first, short pause, then white flashes.",
    troubleshooting: [
      "Unplug charger and all USB-C docks, hold power button 30 seconds to reset the embedded controller.",
      "Try a verified genuine Dell AC adapter with the proper wattage.",
      "On desktops, recheck the 8-pin CPU cable and clear CMOS."
    ]
  },

  // =========================================================================
  // HP (Pavilion, Envy, Omen, ProBook, EliteBook, Z-Workstation)
  // =========================================================================
  {
    id: "hp-1l1s",
    pattern: "1 Long + 1 Short Beeps",
    patternDescription: "▬ •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S'],
    biosBrand: "HP",
    possibleCause: "Primary Memory (RAM) failure or unseated SO-DIMM/DIMM.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "All-in-One"],
    ledOrIndicator: "Caps Lock 3-2 Blink",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "HP ProDesk, EliteDesk, Pavilion, ProBook",
    technicalNote: "HP desktops and laptops often mirror beep codes via Caps Lock / Power LED blinks (3 long + 2 short = RAM).",
    troubleshooting: [
      "Power off, unplug AC, and remove all memory modules.",
      "Test a single RAM stick in Slot 1 (closest to CPU).",
      "Blow dust from slots and ensure side retaining clips lock cleanly."
    ]
  },
  {
    id: "hp-1l2s",
    pattern: "1 Long + 2 Short Beeps",
    patternDescription: "▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S'],
    biosBrand: "HP",
    possibleCause: "Integrated or dedicated graphics (GPU) initialization error.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation", "All-in-One"],
    ledOrIndicator: "3 Long + 3 Short Blink",
    frequencyHz: 850,
    quickFixTime: "10–20 min",
    models: "HP Z-Series, EliteDesk, Omen, Pavilion Desktops",
    technicalNote: "Ensure your monitor cable is not plugged into a disabled motherboard port when a discrete GPU is installed.",
    troubleshooting: [
      "Reseat the dedicated graphics card and verify PCIe power connectors are fully locked.",
      "If equipped with integrated graphics, remove the GPU and test the motherboard output port.",
      "Swap display cables (HDMI / DisplayPort) and test an alternate monitor."
    ]
  },
  {
    id: "hp-2l2s",
    pattern: "2 Long + 2 Short Beeps",
    patternDescription: "▬ ▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'L', 'P', 'S', 'P', 'S'],
    biosBrand: "HP",
    possibleCause: "Corrupted BIOS image — BIOS recovery mode failed to find a valid backup.",
    affectedComponent: "BIOS/CMOS",
    severity: "High",
    deviceTypes: ["Desktop", "Laptop", "All-in-One"],
    ledOrIndicator: "Caps Lock 2-2 Blink",
    frequencyHz: 850,
    quickFixTime: "15–30 min",
    models: "HP Pavilion, Envy, EliteBook, ProBook, Omen",
    technicalNote: "HP BIOS Recovery Shortcut: Hold Win + B (or Win + V), then press Power for 2–3 seconds while keeping Win + B held until you hear beeps or see the recovery screen!",
    troubleshooting: [
      "Hold Win + B and press the Power button for 2–3 seconds to trigger HP BIOS Recovery.",
      "If internal recovery fails, create an HP BIOS Recovery USB on another PC (FAT32) using HP's official updater.",
      "Plug in AC power securely before starting any BIOS reflash."
    ]
  },
  {
    id: "hp-3l2s",
    pattern: "3 Long + 2 Short Beeps",
    patternDescription: "▬ ▬ ▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'L', 'P', 'L', 'P', 'S', 'P', 'S'],
    biosBrand: "HP",
    possibleCause: "Memory initialization failed / bad RAM module or bank mismatch.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "Red Power 3L-2S Blink",
    frequencyHz: 800,
    quickFixTime: "10–20 min",
    models: "HP ProDesk, EliteDesk, Z-Workstation, Omen, Envy",
    technicalNote: "HP's signature modern RAM blink/beep code! Non-Z HP systems reject ECC memory and require standard DDR4/DDR5 non-ECC sticks.",
    troubleshooting: [
      "Reset CMOS to clear stale fast-boot memory training data.",
      "Boot with a single verified non-ECC RAM stick in Slot 1.",
      "Verify all modules match identical capacity, frequency, and latency.",
      "If one stick works and another fails, replace the defective module."
    ]
  },
  {
    id: "hp-3l3s",
    pattern: "3 Long + 3 Short Beeps",
    patternDescription: "▬ ▬ ▬ • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'L', 'P', 'L', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "HP",
    possibleCause: "Graphics controller initialization failed or bad PCIe expansion slot.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "Red Power 3L-3S Blink",
    frequencyHz: 800,
    quickFixTime: "15–30 min",
    models: "HP EliteDesk, ProDesk, Z-Workstation",
    technicalNote: "Check that any low-profile workstation GPU is fully clipped in and drawing adequate slot/auxiliary power.",
    troubleshooting: [
      "Inspect the PCIe x16 slot for dust or bent pins.",
      "Try removing the discrete GPU and booting on integrated graphics.",
      "Reset BIOS CMOS and verify power cable seating to the GPU."
    ]
  },
  {
    id: "hp-3l4s",
    pattern: "3 Long + 4 Short Beeps",
    patternDescription: "▬ ▬ ▬ • • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'L', 'P', 'L', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "HP",
    possibleCause: "Power system failure — defective PSU rail, DC jack, or shorted motherboard power rail.",
    affectedComponent: "Power Supply",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "Red Power 3L-4S Blink",
    frequencyHz: 800,
    quickFixTime: "20–40 min / Shop",
    models: "HP ProDesk, EliteDesk, Pavilion, Omen",
    technicalNote: "Note that many HP desktops use proprietary 4/6/7-pin PSU power connectors—only replace with an HP-compatible unit.",
    troubleshooting: [
      "Disconnect all external USB accessories, monitors, and secondary drives.",
      "Test with a verified HP AC adapter (laptop) or compatible PSU (desktop).",
      "Perform a 30-second power button drain before reconnecting AC."
    ]
  },
  {
    id: "hp-4l2s",
    pattern: "4 Long + 2 Short Beeps",
    patternDescription: "▬ ▬ ▬ ▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'L', 'P', 'L', 'P', 'L', 'P', 'S', 'P', 'S'],
    biosBrand: "HP",
    possibleCause: "CPU thermal shutdown / overheating protection circuit tripped.",
    affectedComponent: "Thermal",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "All-in-One"],
    ledOrIndicator: "Thermal Shutdown Alert",
    frequencyHz: 800,
    quickFixTime: "20–30 min",
    models: "HP Pavilion, Envy, Omen, EliteDesk",
    technicalNote: "Blocked exhaust vents and dried factory paste are the #1 cause of 4L+2S on machines older than 2 years.",
    troubleshooting: [
      "Let the device cool down completely before attempting another restart.",
      "Clean dust thoroughly from heatsink fins and fan blades with compressed air.",
      "Confirm the CPU fan spins freely and is plugged into the CPU_FAN header.",
      "Remove dried paste, apply fresh quality thermal paste, and tighten cooler screws diagonally."
    ]
  },
  {
    id: "hp-5l2s",
    pattern: "5 Long + 2 Short Beeps",
    patternDescription: "▬ ▬ ▬ ▬ ▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'L', 'P', 'L', 'P', 'L', 'P', 'L', 'P', 'S', 'P', 'S'],
    biosBrand: "HP",
    possibleCause: "Embedded Controller (EC) handshake timed out while booting.",
    affectedComponent: "Motherboard/Chipset",
    severity: "Critical",
    deviceTypes: ["Laptop", "Desktop", "All-in-One"],
    ledOrIndicator: "EC Timeout / 5L-2S",
    frequencyHz: 800,
    quickFixTime: "15–20 min",
    models: "HP EliteBook, ProBook, ZBook, EliteDesk",
    technicalNote: "HP EC chips frequently recover cleanly after a full 60-second flea-power discharge and 10-minute rest.",
    troubleshooting: [
      "Unplug AC power and disconnect the internal laptop battery if accessible.",
      "Hold the power button continuously for 60 seconds to fully discharge capacitors.",
      "Leave unplugged for 10 minutes, then plug directly into a wall outlet and boot."
    ]
  },
  {
    id: "hp-5s",
    pattern: "5 Short Beeps",
    patternDescription: "• • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "HP",
    possibleCause: "General system board failure — chipset, VRM, or EC unable to complete boot handoff.",
    affectedComponent: "Motherboard/Chipset",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation", "All-in-One"],
    ledOrIndicator: "Red Power 5-Blink",
    frequencyHz: 850,
    quickFixTime: "Shop Repair",
    models: "HP Compaq, ProDesk, EliteDesk, Pavilion",
    technicalNote: "Always strip peripherals and verify RAM + CMOS battery first so you don't condemn a healthy board.",
    troubleshooting: [
      "Remove all expansion cards, drives, and USB devices.",
      "Replace the CR2032 CMOS battery and perform a 30-second hard power drain.",
      "If 5 short beeps persist with only CPU, PSU, and 1 RAM stick, the motherboard is faulty."
    ]
  },

  // =========================================================================
  // LENOVO (ThinkPad, ThinkCentre, IdeaPad, Legion)
  // =========================================================================
  {
    id: "lenovo-1l2s",
    pattern: "1 Long + 2 Short Beeps",
    patternDescription: "▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S'],
    biosBrand: "Lenovo",
    possibleCause: "Graphics card / display output failure on ThinkCentre & ThinkStation desktops.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "No Video POST",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "Lenovo ThinkCentre, ThinkStation, Legion Tower",
    technicalNote: "Ensure DisplayPort/HDMI cables are firmly clicked into the GPU, not the motherboard.",
    troubleshooting: [
      "Remove and reseat the graphics card cleanly in the PCIe slot.",
      "Check external GPU power connectors and swap video cables.",
      "Test integrated graphics output with the discrete GPU removed."
    ]
  },
  {
    id: "lenovo-1l3s",
    pattern: "1 Long + 3 Short Beeps",
    patternDescription: "▬ • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Lenovo",
    possibleCause: "Display adapter error or shared system memory (RAM) fault.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Laptop", "Desktop"],
    ledOrIndicator: "ThinkPad Red LED Flash",
    frequencyHz: 850,
    quickFixTime: "10–25 min",
    models: "Lenovo ThinkPad, ThinkCentre, IdeaPad",
    technicalNote: "On ThinkPads using integrated graphics, defective RAM frequently surfaces as a graphics/display beep code!",
    troubleshooting: [
      "Test an external monitor via HDMI or USB-C DisplayPort.",
      "Reseat RAM SO-DIMM modules and test one stick at a time.",
      "Inspect the internal eDP LCD flex cable if only the built-in screen stays dark."
    ]
  },
  {
    id: "lenovo-1331",
    pattern: "1-3-3-1 Beeps",
    patternDescription: "• ••• ••• •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S'],
    biosBrand: "Lenovo",
    possibleCause: "Classic ThinkPad memory (RAM) or DIMM slot error (auto-detect failed).",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Laptop", "Workstation"],
    ledOrIndicator: "Blank Screen + Power LED",
    frequencyHz: 900,
    quickFixTime: "10–15 min",
    models: "Lenovo ThinkPad T-Series, X-Series, W/P-Series",
    technicalNote: "ThinkPad classic hallmark code: nearly always a loose or dirty SO-DIMM module or oxidized slot pin.",
    troubleshooting: [
      "Flip the ThinkPad over, disable built-in battery in BIOS (if possible) or unplug it internally.",
      "Clean gold contacts on the SO-DIMM stick and reseat firmly.",
      "Test one stick per slot to locate a faulty stick or motherboard slot."
    ]
  },
  {
    id: "lenovo-3s1s",
    pattern: "3 Short + 1 Short Beeps",
    patternDescription: "• • • [pause] •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'P', 'S'],
    biosBrand: "Lenovo",
    possibleCause: "Memory (RAM) initialization failure — common on modern IdeaPad, Legion & ThinkCentre systems.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Laptop", "Desktop", "All-in-One"],
    ledOrIndicator: "DRAM Error / Boot Loop",
    frequencyHz: 850,
    quickFixTime: "10–20 min",
    models: "Lenovo ThinkCentre, ThinkPad, IdeaPad, Legion",
    technicalNote: "Wait up to 90 seconds after installing new DDR5 sticks—Lenovo memory training can take over a minute on first boot!",
    troubleshooting: [
      "Verify RAM speed and voltage match your CPU's supported JEDEC profile.",
      "Reseat DDR4/DDR5 modules firmly and clean contacts with isopropyl alcohol.",
      "Test each stick individually to rule out a bad DIMM."
    ]
  },
  {
    id: "lenovo-4scont",
    pattern: "4 Short Beeps (repeating)",
    patternDescription: "• • • • [pause] • • • •...",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P'],
    biosBrand: "Lenovo",
    possibleCause: "TPM / Security Chip initialization failure (dTPM / Security Subsystem).",
    affectedComponent: "Motherboard/Chipset",
    severity: "High",
    deviceTypes: ["Laptop", "Desktop", "Workstation"],
    ledOrIndicator: "Security Chip Halt",
    frequencyHz: 850,
    quickFixTime: "15–30 min / Shop",
    models: "Lenovo ThinkPad T/X/P Series & ThinkCentre",
    technicalNote: "On ThinkPads, pressing the recessed Emergency Reset pinhole on the bottom cover (10s) often clears transient TPM lockups.",
    troubleshooting: [
      "Unplug AC and press the bottom-cover Emergency Reset pinhole with a paperclip for 10 seconds.",
      "Disconnect CMOS coin battery for 5 minutes to clear cached security states.",
      "Enter BIOS if accessible and reset Security Chip / TPM to defaults (back up BitLocker key first!).",
      "If persistent, the motherboard security chip may require authorized service."
    ]
  },
  {
    id: "lenovo-melody",
    pattern: "Musical Chime (ThinkPad Smart Beep)",
    patternDescription: "♪ ♫ ♪ ♫ (multi-pitch)",
    patternType: "intervals",
    beepBeats: ['S', 'S', 'L', 'S', 'L'],
    biosBrand: "Lenovo",
    possibleCause: "Lenovo Smart Beep diagnostic melody—encodes an exact 4-digit hex fault code in audio tones.",
    affectedComponent: "Motherboard/Chipset",
    severity: "High",
    deviceTypes: ["Laptop"],
    ledOrIndicator: "Fn + ESC Melody Replay",
    frequencyHz: 1050,
    quickFixTime: "10–15 min",
    models: "Modern Lenovo ThinkPad (T14, X1 Carbon, P-Series, L-Series)",
    technicalNote: "Pressing Fn + Esc replays the musical diagnostic code! You can decode it with Lenovo's SmartBeep mobile diagnostic tool or check RAM/EC reset first.",
    troubleshooting: [
      "Hold the laptop power button for 30 seconds or press the bottom Emergency Reset pinhole.",
      "Disconnect USB-C docks and chargers, then try a verified 65W/100W Lenovo PD charger.",
      "Record the chime code using Lenovo's official SmartBeep tool for the exact subsystem error."
    ]
  },

  // =========================================================================
  // ASUS / GIGABYTE / MSI (Custom PC Motherboards)
  // =========================================================================
  {
    id: "asus-1s",
    pattern: "1 Short Beep",
    patternDescription: "•",
    patternType: "short",
    beepBeats: ['S'],
    biosBrand: "ASUS / Gigabyte / MSI",
    possibleCause: "Normal successful POST — VGA, DRAM, CPU, and Boot checks all passed.",
    affectedComponent: "Other",
    severity: "Low",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "All Q-LEDs Off / Green Boot",
    frequencyHz: 900,
    quickFixTime: "2–5 min",
    models: "ASUS ROG/TUF/Prime, Gigabyte AORUS, MSI MAG/MPG/PRO",
    technicalNote: "On custom gaming PCs with no speaker buzzer attached, check the 4 tiny Q-LED / EZ Debug LEDs on the right edge of the motherboard instead!",
    troubleshooting: [
      "System passed hardware self-test successfully.",
      "If no image shows, verify the display cable is connected to the GPU and the monitor is set to the correct input.",
      "Wait 10–15 seconds on first boot as some monitors wake slowly over DisplayPort."
    ]
  },
  {
    id: "asus-1l2s",
    pattern: "1 Long + 2 Short Beeps",
    patternDescription: "▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S'],
    biosBrand: "ASUS / Gigabyte / MSI",
    possibleCause: "Memory (RAM) detection error or unstable XMP / EXPO overclock profile.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "Q-LED / EZ Debug DRAM (Yellow/Orange)",
    frequencyHz: 900,
    quickFixTime: "5–15 min",
    models: "ASUS, Gigabyte, MSI AM4/AM5/LGA1700 boards",
    technicalNote: "First-time DDR5 memory training on AM5 boards can stay on the yellow DRAM LED for 1–3 minutes before completing POST.",
    troubleshooting: [
      "Confirm RAM sticks are clicked firmly into recommended slots A2 and B2 (2nd and 4th from CPU).",
      "Clear CMOS to disable unstable XMP, EXPO, or DOCP memory profiles.",
      "Clean dust from DIMM channels and test a single stick at a time.",
      "Check if the motherboard diagnostic DRAM LED stays lit solid yellow/orange."
    ]
  },
  {
    id: "asus-1l3s",
    pattern: "1 Long + 3 Short Beeps",
    patternDescription: "▬ • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "ASUS / Gigabyte / MSI",
    possibleCause: "Graphics card (GPU) not detected, bad PCIe seating, or missing auxiliary power.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "Q-LED / EZ Debug VGA (White)",
    frequencyHz: 900,
    quickFixTime: "10–15 min",
    models: "ASUS ROG/TUF/Prime, Gigabyte, MSI",
    technicalNote: "On ASUS boards, this happens almost every time a PCIe riser cable is loose or a monitor is turned off during cold boot!",
    troubleshooting: [
      "Ensure PCIe 6+2 or 12VHPWR power cables are plugged completely flush into both GPU and PSU.",
      "Power on your monitor before pressing the PC power button.",
      "Remove any vertical GPU riser cable and test the card plugged straight into the top PCIe x16 slot.",
      "Test another PCIe slot or spare graphics card if the white VGA LED stays lit."
    ]
  },
  {
    id: "asus-1l4s",
    pattern: "1 Long + 4 Short Beeps",
    patternDescription: "▬ • • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "ASUS / Gigabyte / MSI",
    possibleCause: "Hardware component failure — commonly CPU Fan RPM error, unstable CPU voltage, or corrupted BIOS.",
    affectedComponent: "Thermal",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "CPU / Fan Error Halt",
    frequencyHz: 900,
    quickFixTime: "10–20 min",
    models: "ASUS ROG/TUF/Prime motherboards",
    technicalNote: "If using an AIO liquid cooler, make sure a fan or tachometer cable is connected to 'CPU_FAN' (not just AIO_PUMP).",
    troubleshooting: [
      "Verify the CPU cooler fan is plugged securely into the 'CPU_FAN' header.",
      "Check for wires obstructing fan blades or a stopped AIO pump.",
      "Clear CMOS to restore safe CPU voltage defaults."
    ]
  },
  {
    id: "asus-3l",
    pattern: "3 Long Beeps",
    patternDescription: "▬ ▬ ▬",
    patternType: "long",
    beepBeats: ['L', 'P', 'L', 'P', 'L'],
    biosBrand: "ASUS / Gigabyte / MSI",
    possibleCause: "MSI motherboard RAM detection failure — no working memory initialized.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "MSI EZ Debug DRAM LED",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "MSI MAG, MPG, MEG, PRO Series",
    technicalNote: "3 loud long beeps is MSI's hallmark 'no RAM detected' signal—DDR4/DDR5 must click solidly on BOTH ends (even single-latch slots).",
    troubleshooting: [
      "Remove all RAM sticks and reinsert one firmly into slot A2 until you hear a crisp click.",
      "Clear CMOS via the JBAT1 jumper for 15 seconds.",
      "Test each stick solo to pinpoint a dead RAM module."
    ]
  },
  {
    id: "asus-4l",
    pattern: "4 Long Beeps",
    patternDescription: "▬ ▬ ▬ ▬",
    patternType: "long",
    beepBeats: ['L', 'P', 'L', 'P', 'L', 'P', 'L'],
    biosBrand: "ASUS / Gigabyte / MSI",
    possibleCause: "CPU Fan speed below safety threshold or fan header unplugged.",
    affectedComponent: "Thermal",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "CPU Fan Warning",
    frequencyHz: 900,
    quickFixTime: "5–10 min",
    models: "ASUS, Gigabyte, MSI Gaming Boards",
    technicalNote: "Some ultra-quiet low-RPM fans dip below 600 RPM at idle—set CPU Fan Speed Low Limit to 300 RPM or 'Ignore' in BIOS (only if cooling is confirmed working!).",
    troubleshooting: [
      "Confirm the CPU cooler fan spins freely at startup.",
      "Move the fan plug to the header specifically labeled 'CPU_FAN'.",
      "Check cables aren't snagging fan blades."
    ]
  },
  {
    id: "asus-5s",
    pattern: "5 Short Beeps",
    patternDescription: "• • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "ASUS / Gigabyte / MSI",
    possibleCause: "Gigabyte / ASUS CPU fault or missing VGA/display handshake during UEFI boot.",
    affectedComponent: "CPU",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "CPU / VGA Q-LED",
    frequencyHz: 900,
    quickFixTime: "15–30 min",
    models: "Gigabyte AORUS / Ultra Durable, ASUS, MSI",
    technicalNote: "On Gigabyte AMD/Intel boards, 5 short beeps happens frequently when CSM is disabled with an older GPU lacking UEFI GOP support!",
    troubleshooting: [
      "Verify the 8-pin CPU EPS cable and monitor cables are plugged in firmly.",
      "Turn the monitor on BEFORE powering on the PC.",
      "Try a different GPU/cable or clear CMOS to reset CSM / PCIe compatibility settings.",
      "If still failing, check CPU socket pins for damage."
    ]
  },

  // =========================================================================
  // APPLE / MAC (Intel Macs & EFI Firmware Tones)
  // =========================================================================
  {
    id: "mac-1t",
    pattern: "1 Beep (Repeating every 5s)",
    patternDescription: "• [5s pause] • ...",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S'],
    biosBrand: "Apple / Mac",
    possibleCause: "No RAM detected on Intel Mac — memory slots empty or completely unseated.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Mac", "Laptop", "Desktop"],
    ledOrIndicator: "Front Sleep LED Flash",
    frequencyHz: 720,
    quickFixTime: "10–15 min",
    models: "Intel MacBook Pro, iMac, Mac mini, Mac Pro",
    technicalNote: "Always use Apple-recommended SO-DIMM voltage and timing specs (especially on 2011–2019 iMac and MacBook Pro upgrades).",
    troubleshooting: [
      "Shut down and unplug power from the Mac.",
      "Open the RAM access door (iMac) or bottom case (legacy MacBook Pro/mini) and reseat all sticks firmly.",
      "Verify installed memory matches Apple's exact DDR generation and speed specification.",
      "Test one known-good stick at a time."
    ]
  },
  {
    id: "mac-2t",
    pattern: "2 Beeps (Quick Burst)",
    patternDescription: "• • [pause] • •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'P', 'S', 'P', 'S'],
    biosBrand: "Apple / Mac",
    possibleCause: "Incompatible RAM types detected (e.g., mismatched speeds or unsupported capacity).",
    affectedComponent: "RAM",
    severity: "High",
    deviceTypes: ["Mac", "Desktop"],
    ledOrIndicator: "No Boot Chime",
    frequencyHz: 720,
    quickFixTime: "10–15 min",
    models: "Intel iMac, Mac mini, Mac Pro",
    technicalNote: "Mixing DDR3 and DDR3L or incompatible XMP modules triggers this instant EFI rejection.",
    troubleshooting: [
      "Remove recently installed aftermarket RAM modules.",
      "Boot with only the original Apple factory memory kit to confirm.",
      "Replace incompatible modules with a matched kit certified for your exact Mac year."
    ]
  },
  {
    id: "mac-3t",
    pattern: "3 Beeps (Every 5s)",
    patternDescription: "• • • [5s pause] • • •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Apple / Mac",
    possibleCause: "No RAM banks passed data integrity testing — failed module or logic board RAM slot.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Mac", "Laptop", "Desktop"],
    ledOrIndicator: "Sleep LED 3x Pulse",
    frequencyHz: 720,
    quickFixTime: "15–30 min",
    models: "Intel MacBook Pro (2010–2012), iMac, Mac mini",
    technicalNote: "On 2012 non-Retina MacBook Pros, the lower RAM slot solder joints sometimes crack over time—try booting with a single stick in the upper slot!",
    troubleshooting: [
      "Remove both sticks and test one stick individually in Slot 1, then Slot 2.",
      "Clean gold contacts gently with isopropyl alcohol.",
      "If one slot fails with every stick, the logic board slot needs micro-soldering repair.",
      "Reset NVRAM (Cmd + Option + P + R) after memory changes."
    ]
  },
  {
    id: "mac-333",
    pattern: "3 Short + 3 Long + 3 Short (SOS)",
    patternDescription: "• • •  ▬ ▬ ▬  • • •",
    patternType: "mixed",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'L', 'P', 'L', 'P', 'L', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Apple / Mac",
    possibleCause: "EFI ROM firmware corruption — Mac has entered automatic SOS firmware recovery mode.",
    affectedComponent: "BIOS/CMOS",
    severity: "Critical",
    deviceTypes: ["Mac", "Laptop", "Desktop"],
    ledOrIndicator: "Progress Bar Recovery",
    frequencyHz: 800,
    quickFixTime: "20–45 min",
    models: "Intel MacBook Air, MacBook Pro, iMac, Mac Pro",
    technicalNote: "Literally Morse code for 'SOS' (··· --- ···)! Do NOT force-shut off while the recovery progress bar moves across the screen.",
    troubleshooting: [
      "Ensure the Mac is plugged into its original Apple MagSafe/USB-C charger.",
      "Allow automatic EFI firmware restoration 10–15 minutes to complete without interruption.",
      "If recovery loops endlessly, use Apple Configurator 2 (T2 Macs) or authorized EFI restoration service."
    ]
  },
  {
    id: "mac-1l-fw",
    pattern: "1 Long Continuous Tone",
    patternDescription: "▬▬▬▬▬▬▬▬",
    patternType: "long",
    beepBeats: ['L', 'L'],
    biosBrand: "Apple / Mac",
    possibleCause: "EFI firmware update in progress (normal when holding power button during legacy update).",
    affectedComponent: "BIOS/CMOS",
    severity: "Low",
    deviceTypes: ["Mac", "Laptop", "Desktop"],
    ledOrIndicator: "Flashing Power Indicator",
    frequencyHz: 600,
    quickFixTime: "5–10 min",
    models: "Intel Mac systems",
    technicalNote: "Keep AC power connected until the Mac finishes updating and restarts cleanly to macOS.",
    troubleshooting: [
      "Wait patiently—do NOT unplug the charger or interrupt the firmware flash.",
      "Allow the gray progress bar to complete and auto-reboot.",
      "If it occurs on every boot without updating, the power button may be stuck held down."
    ]
  },

  // =========================================================================
  // ACER (Aspire, Nitro, Predator, Veriton)
  // =========================================================================
  {
    id: "acer-2s",
    pattern: "2 Short Beeps",
    patternDescription: "• •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S'],
    biosBrand: "Acer",
    possibleCause: "POST / CMOS configuration error on Acer Aspire, Veriton, or Predator systems.",
    affectedComponent: "BIOS/CMOS",
    severity: "Medium",
    deviceTypes: ["Desktop", "Laptop"],
    ledOrIndicator: "POST Error Message",
    frequencyHz: 850,
    quickFixTime: "5–10 min",
    models: "Acer Aspire, Veriton, Nitro, Predator",
    technicalNote: "Check for an on-screen error message immediately after the 2 short tones.",
    troubleshooting: [
      "Enter BIOS setup (F2 or DEL) and load default settings, then save & exit.",
      "Replace the CR2032 CMOS battery if the date/time keeps resetting.",
      "Disconnect USB boot devices that might be confusing the boot order."
    ]
  },
  {
    id: "acer-1l2s",
    pattern: "1 Long + 2 Short Beeps",
    patternDescription: "▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S'],
    biosBrand: "Acer",
    possibleCause: "Graphics card / video BIOS initialization failure.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop"],
    ledOrIndicator: "No Video Signal",
    frequencyHz: 850,
    quickFixTime: "10–20 min",
    models: "Acer Predator, Nitro, Aspire, Veriton",
    technicalNote: "Common after transporting an Acer desktop tower or after a GPU driver/BIOS reset.",
    troubleshooting: [
      "Reseat the graphics card securely and confirm auxiliary PCIe power cables are clicked in.",
      "Plug monitor cable directly into the GPU, not the motherboard rear panel.",
      "On laptops, test output on an external HDMI monitor."
    ]
  },
  {
    id: "acer-cont",
    pattern: "Continuous Beep",
    patternDescription: "▬ ▬ ▬ ▬...",
    patternType: "continuous",
    beepBeats: ['L', 'L', 'L', 'L'],
    biosBrand: "Acer",
    possibleCause: "RAM module not detected, loose SO-DIMM/DIMM, or shorted keyboard key.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop"],
    ledOrIndicator: "Blank Screen + Power On",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "Acer Aspire, Swift, Nitro, Predator, Veriton",
    technicalNote: "If the continuous beep is rapid and stops right before Windows login, a key on the keyboard is physically stuck!",
    troubleshooting: [
      "Check for stuck keys on the keyboard (especially Escape, F2, Space, or Arrow keys).",
      "Reseat all RAM sticks and clean contacts gently.",
      "Test one RAM stick at a time to identify a failed memory module."
    ]
  },

  // =========================================================================
  // INTEL NUC / SUPERMICRO / ENTERPRISE SERVERS
  // =========================================================================
  {
    id: "intel-2b",
    pattern: "2 Beeps (Intel NUC / Desktop)",
    patternDescription: "• •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S'],
    biosBrand: "Intel / Server",
    possibleCause: "Video error — Intel NUC or server board cannot detect a connected display.",
    affectedComponent: "GPU/Video",
    severity: "High",
    deviceTypes: ["Desktop", "Server", "Workstation"],
    ledOrIndicator: "Power LED 2 Blinks",
    frequencyHz: 950,
    quickFixTime: "5–10 min",
    models: "Intel NUC, Intel Desktop Boards, Xeon Systems",
    technicalNote: "Intel NUCs often give 2 blinks/beeps when using broken HDMI-to-VGA dongles or waking up without a live display handshake.",
    troubleshooting: [
      "Swap the HDMI or Thunderbolt/DisplayPort cable directly to a monitor.",
      "Verify the monitor is awake and set to the correct input source.",
      "Clear BIOS settings using the internal security jumper if video remains blank."
    ]
  },
  {
    id: "intel-3b",
    pattern: "3 Beeps (Intel NUC / Desktop)",
    patternDescription: "• • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S'],
    biosBrand: "Intel / Server",
    possibleCause: "Memory (RAM) error — no usable SO-DIMM/DIMM detected.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Server", "Workstation"],
    ledOrIndicator: "Power LED 3 Blinks",
    frequencyHz: 950,
    quickFixTime: "10–15 min",
    models: "Intel NUC, Intel Server Boards",
    technicalNote: "Intel NUC units are sensitive to high-density XMP kits—use standard JEDEC DDR4/DDR5 1.1V/1.2V SO-DIMMs.",
    troubleshooting: [
      "Reseat the SO-DIMM memory firmly at a 45° angle until clips click shut.",
      "Test each stick separately in Slot 1.",
      "Try a standard JEDEC RAM module instead of overclocked kits."
    ]
  },
  {
    id: "sm-5s1l",
    pattern: "5 Short + 1 Long (Supermicro)",
    patternDescription: "• • • • •  ▬",
    patternType: "mixed",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'L'],
    biosBrand: "Intel / Server",
    possibleCause: "No system memory (RDIMM/LRDIMM) detected on Supermicro server motherboard.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Server", "Workstation"],
    ledOrIndicator: "BMC / IPMI Event Log",
    frequencyHz: 1000,
    quickFixTime: "15–30 min",
    models: "Supermicro X9/X10/X11/X12/X13 Server Boards",
    technicalNote: "Always populate the BLUE DIMM slots first on Supermicro boards, and never mix RDIMM with UDIMM or LRDIMM sticks!",
    troubleshooting: [
      "Verify compatible ECC Registered (RDIMM) memory is seated in primary blue slots (e.g. A1/B1).",
      "Never mix UDIMM, RDIMM, and LRDIMM modules in the same system.",
      "Check the IPMI / BMC web interface System Event Log for the exact failing DIMM locator."
    ]
  },
  {
    id: "sm-5s",
    pattern: "5 Short Beeps (Supermicro)",
    patternDescription: "• • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Intel / Server",
    possibleCause: "No console output / VGA display or USB keyboard detected on server boot.",
    affectedComponent: "Display",
    severity: "Medium",
    deviceTypes: ["Server", "Workstation"],
    ledOrIndicator: "VGA Jumper / IPMI KVM",
    frequencyHz: 1000,
    quickFixTime: "5–10 min",
    models: "Supermicro Enterprise Servers",
    technicalNote: "Totally harmless on headless rack servers! Access the server via IPMI KVM or plug in a VGA monitor to silence it.",
    troubleshooting: [
      "Connect a VGA monitor or verify onboard BMC/VGA jumper (JPG1) is enabled.",
      "Log into the IPMI web console to inspect POST status and boot logs.",
      "Ensure no USB KVM switch is shorting or failing enumeration."
    ]
  },
  {
    id: "sm-cont",
    pattern: "Continuous High-Pitch (Server)",
    patternDescription: "▬▬▬▬▬▬▬▬ (loud)",
    patternType: "continuous",
    beepBeats: ['L', 'L', 'L', 'L'],
    biosBrand: "Intel / Server",
    possibleCause: "Server overheat alarm or redundant PSU failure warning.",
    affectedComponent: "Thermal",
    severity: "Critical",
    deviceTypes: ["Server", "Workstation"],
    ledOrIndicator: "Red OH / Fan Fail LED",
    frequencyHz: 1250,
    quickFixTime: "10–25 min",
    models: "Supermicro, Dell PowerEdge, HP ProLiant Rack Servers",
    technicalNote: "Loud continuous whine on rack servers typically signals either a dead hot-swap PSU module or CPU temperature crossing > 85°C.",
    troubleshooting: [
      "Check the front chassis LEDs: solid Red OH = Overheat, flashing = Fan/PSU fault.",
      "Inspect both redundant hot-swap PSUs—confirm green OK LEDs on each power supply.",
      "Verify chassis fan array RPMs and CPU heatsink airflow via IPMI / iDRAC / iLO.",
      "Mute the buzzer temporarily via IPMI only while actively resolving airflow/PSU faults."
    ]
  },

  // =========================================================================
  // TOSHIBA / SONY VAIO / SAMSUNG (Consumer & Business Laptops)
  // =========================================================================
  {
    id: "toshiba-1l2s",
    pattern: "1 Long + 2 Short Beeps (Toshiba)",
    patternDescription: "▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S'],
    biosBrand: "Toshiba / Sony / Samsung",
    possibleCause: "Video / LCD controller initialization failure on Toshiba Satellite, Tecra, or Portégé laptops.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Laptop"],
    ledOrIndicator: "Power LED Orange Blink",
    frequencyHz: 850,
    quickFixTime: "15–30 min",
    models: "Toshiba Satellite, Tecra, Portégé, Dynabook",
    recoveryShortcut: "Hold Power 30s (Hard Reset)",
    technicalNote: "Toshiba Phoenix/Insyde laptops often output clean HDMI video even if the internal backlight or eDP flex ribbon failed.",
    troubleshooting: [
      "Unplug charger and battery, hold power button 30 seconds to reset the embedded controller.",
      "Connect an external monitor via HDMI or VGA to verify GPU output.",
      "Reseat the internal display flex cable or test RAM sticks one at a time."
    ]
  },
  {
    id: "toshiba-3s",
    pattern: "3 Short Beeps (Toshiba / Dynabook)",
    patternDescription: "• • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S'],
    biosBrand: "Toshiba / Sony / Samsung",
    possibleCause: "RAM base memory error or unseated SO-DIMM module.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Laptop"],
    ledOrIndicator: "Power LED 3x Blink",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "Toshiba Satellite, Dynabook Tecra, Portégé",
    recoveryShortcut: "F2 (BIOS Setup)",
    technicalNote: "Use DDR3L (1.35V) on 4th–6th gen Intel Toshiba laptops—standard 1.5V DDR3 sticks will refuse to POST.",
    troubleshooting: [
      "Open the rear memory service hatch and remove both SO-DIMM sticks.",
      "Clean gold contacts gently and test one stick at a time in Slot A.",
      "Confirm RAM voltage matches motherboard spec (1.35V DDR3L vs 1.2V DDR4)."
    ]
  },
  {
    id: "sony-1l2s",
    pattern: "1 Long + 2 Short Beeps (Sony VAIO)",
    patternDescription: "▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S'],
    biosBrand: "Toshiba / Sony / Samsung",
    possibleCause: "Graphics adapter / VRAM failure on Sony VAIO laptops or All-in-One PCs.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Laptop", "All-in-One"],
    ledOrIndicator: "Blank Screen + Power Green",
    frequencyHz: 850,
    quickFixTime: "15–30 min / Shop",
    models: "Sony VAIO E/S/F/Z/VPC Series",
    recoveryShortcut: "ASSIST Button (Power Off)",
    technicalNote: "Sony VAIOs feature a dedicated ASSIST button—pressing it while powered off boots directly into VAIO Care Rescue & BIOS recovery.",
    troubleshooting: [
      "Power off completely, remove battery and AC, hold power for 30 seconds.",
      "Connect an external HDMI display and press Fn + F7 to toggle video output.",
      "Press the ASSIST button to attempt rescue BIOS access; otherwise inspect GPU rail."
    ]
  },
  {
    id: "sony-1l3s",
    pattern: "1 Long + 3 Short Beeps (Sony VAIO)",
    patternDescription: "▬ • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Toshiba / Sony / Samsung",
    possibleCause: "Memory (RAM) read/write failure or incompatible SO-DIMM kit.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Laptop"],
    ledOrIndicator: "Caps/Num LED Off",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "Sony VAIO Fit, Pro, S, E Series",
    recoveryShortcut: "ASSIST → BIOS Setup",
    technicalNote: "Always install matched SO-DIMM pairs on VAIO notebooks; single-sided vs dual-sided mismatches frequently fail POST.",
    troubleshooting: [
      "Remove any aftermarket memory upgrades and test with the original factory stick.",
      "Clean dust from SO-DIMM sockets and reseat firmly at a 45° angle.",
      "Boot with one stick solo to isolate the faulty module."
    ]
  },
  {
    id: "samsung-3s",
    pattern: "3 Short Beeps (Samsung)",
    patternDescription: "• • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S'],
    biosBrand: "Toshiba / Sony / Samsung",
    possibleCause: "Base RAM failure or CMOS checksum mismatch on Samsung Series 5/7/9 & Galaxy Book laptops.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Laptop", "All-in-One"],
    ledOrIndicator: "Blue Power LED Solid / Blink",
    frequencyHz: 880,
    quickFixTime: "10–20 min",
    models: "Samsung ATIV Book, Chronos, NP300/NP550, Galaxy Book",
    recoveryShortcut: "F2 (BIOS) / F4 (Recovery)",
    technicalNote: "On Samsung ultrabooks with soldered RAM, a hard battery reset (pinhole on bottom panel) is the best first check before board diagnostics.",
    troubleshooting: [
      "Use a paperclip to press the bottom-cover battery reset pinhole for 10 seconds.",
      "If equipped with removable SO-DIMM slots, reseat and test each stick individually.",
      "Clear CMOS by disconnecting the main battery and RTC coin cell for 5 minutes."
    ]
  },
  {
    id: "samsung-1l2s",
    pattern: "1 Long + 2 Short Beeps (Samsung)",
    patternDescription: "▬ • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S'],
    biosBrand: "Toshiba / Sony / Samsung",
    possibleCause: "Video subsystem or eDP display panel handshake error.",
    affectedComponent: "Display",
    severity: "High",
    deviceTypes: ["Laptop", "All-in-One"],
    ledOrIndicator: "Power On / Backlight Off",
    frequencyHz: 880,
    quickFixTime: "15–30 min",
    models: "Samsung ATIV, Galaxy Book, Odyssey",
    recoveryShortcut: "Fn + F4 (Display Switch)",
    technicalNote: "Shine a bright phone flashlight close to the dark screen—if you faintly see the Samsung logo, the backlight fuse or inverter failed rather than the GPU.",
    troubleshooting: [
      "Attach an external monitor via HDMI or USB-C DisplayPort to test GPU output.",
      "Toggle display output with Fn + F4 once the OS chime loads.",
      "Inspect the internal eDP ribbon connector if external video works cleanly."
    ]
  },

  // =========================================================================
  // IBM / FUJITSU (Enterprise Workstations, Legacy PCs & Lifebook)
  // =========================================================================
  {
    id: "ibm-1s",
    pattern: "1 Short Beep (IBM Normal POST)",
    patternDescription: "•",
    patternType: "short",
    beepBeats: ['S'],
    biosBrand: "IBM / Fujitsu",
    possibleCause: "Normal POST passed on IBM PC / NetVista / ThinkSystem servers.",
    affectedComponent: "Other",
    severity: "Low",
    deviceTypes: ["Desktop", "Server", "Workstation"],
    ledOrIndicator: "Green System OK LED",
    frequencyHz: 900,
    quickFixTime: "2–5 min",
    models: "IBM PC, NetVista, Intellistation, System x",
    recoveryShortcut: "F1 (Setup Menu)",
    technicalNote: "IBM popularized the single healthy POST chirp. If you hear 1 short beep followed by no OS, check boot drive selection in BIOS.",
    troubleshooting: [
      "Confirm monitor cable and input source are active.",
      "Press F1 during startup to confirm SSD/HDD detection in BIOS setup."
    ]
  },
  {
    id: "ibm-1l3s",
    pattern: "1 Long + 3 Short Beeps (IBM)",
    patternDescription: "▬ • • •",
    patternType: "mixed",
    beepBeats: ['L', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "IBM / Fujitsu",
    possibleCause: "Conventional / extended memory (RAM) test error or video card failure (IBM EGA/VGA).",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Desktop", "Workstation", "Server"],
    ledOrIndicator: "Amber Fault LED",
    frequencyHz: 900,
    quickFixTime: "10–20 min",
    models: "IBM NetVista, ThinkCentre Legacy, System x",
    recoveryShortcut: "F1 (BIOS Defaults)",
    technicalNote: "On IBM enterprise desktops, 1L+3S indicates RAM first; on older servers with add-on PCI/AGP video cards, reseat the VGA card as well.",
    troubleshooting: [
      "Power off, remove RAM modules, and test one stick at a time in Slot 1.",
      "Reseat the graphics adapter and clean PCIe/PCI contact pins.",
      "Load setup defaults via F1 if boot succeeds intermittently."
    ]
  },
  {
    id: "ibm-3s",
    pattern: "3 Short + 3 Short (IBM Memory)",
    patternDescription: "• • •  • • •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "IBM / Fujitsu",
    possibleCause: "No valid RAM detected or mismatched ECC registered memory modules.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Server", "Workstation"],
    ledOrIndicator: "Light Path MEM LED",
    frequencyHz: 920,
    quickFixTime: "15–25 min",
    models: "IBM System x, Intellistation, xSeries",
    recoveryShortcut: "Check IMM / Light Path LED",
    technicalNote: "Look at the Light Path Diagnostics panel inside IBM servers—an amber LED lights right beside the exact faulty DIMM slot!",
    troubleshooting: [
      "Open the server lid and inspect the lit amber DIMM indicator LED.",
      "Verify all sticks are identical ECC RDIMM/UDIMM type and speed.",
      "Reseat or replace the flagged memory module."
    ]
  },
  {
    id: "fujitsu-131",
    pattern: "1-3-1 Beeps (Fujitsu Lifebook / Esprimo)",
    patternDescription: "• [pause] ••• [pause] •",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S'],
    biosBrand: "IBM / Fujitsu",
    possibleCause: "DRAM refresh / memory controller test failure.",
    affectedComponent: "RAM",
    severity: "Critical",
    deviceTypes: ["Laptop", "Desktop", "Workstation"],
    ledOrIndicator: "DRAM Error / Blink",
    frequencyHz: 850,
    quickFixTime: "10–15 min",
    models: "Fujitsu Lifebook, Esprimo, Celsius Workstation",
    recoveryShortcut: "F2 (BIOS Setup)",
    technicalNote: "Fujitsu boards primarily inherit Phoenix BIOS beep sequences—count the pauses cleanly between groups.",
    troubleshooting: [
      "Reseat SO-DIMM/DIMM memory sticks and clean gold contacts.",
      "Test each memory module individually in Slot 1.",
      "Reset BIOS CMOS if recently upgraded RAM fails timing training."
    ]
  },
  {
    id: "fujitsu-334",
    pattern: "3-3-4 Beeps (Fujitsu Graphics)",
    patternDescription: "••• [pause] ••• [pause] ••••",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "IBM / Fujitsu",
    possibleCause: "Video screen memory test failed — GPU or display cable not detected.",
    affectedComponent: "GPU/Video",
    severity: "Critical",
    deviceTypes: ["Desktop", "Laptop", "Workstation"],
    ledOrIndicator: "Blank Screen / Video Halt",
    frequencyHz: 850,
    quickFixTime: "10–25 min",
    models: "Fujitsu Esprimo, Celsius, Lifebook",
    recoveryShortcut: "Fn + F10 (Toggle Display)",
    technicalNote: "Always verify the internal DisplayPort/HDMI riser or PCIe card latch on Celsius workstations.",
    troubleshooting: [
      "Desktops: Reseat graphics card and check supplemental power cables.",
      "Laptops: Test an external monitor via HDMI/VGA to confirm GPU health.",
      "Clear CMOS to restore primary display adapter auto-detection."
    ]
  },

  // =========================================================================
  // ASROCK & ALIENWARE (Dedicated Add-ons)
  // =========================================================================
  {
    id: "asrock-5s",
    pattern: "5 Short Beeps (ASRock UEFI)",
    patternDescription: "• • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "ASUS / Gigabyte / MSI",
    possibleCause: "No GPU / display signal detected (ASRock F-series CPU) or CPU initialization failure.",
    affectedComponent: "GPU/Video",
    severity: "High",
    deviceTypes: ["Desktop", "Workstation"],
    ledOrIndicator: "Post Status Checker VGA / CPU",
    frequencyHz: 900,
    quickFixTime: "10–15 min",
    models: "ASRock B450/B550/B650, Z690/Z790 Steel Legend, Taichi",
    recoveryShortcut: "Clear CMOS Jumper (CLRCMOS1)",
    technicalNote: "The #1 ASRock support call! Even a healthy PC emits 5 short beeps if your HDMI/DP cable is loose or the monitor is turned off before boot.",
    troubleshooting: [
      "Power on the monitor first, and plug HDMI/DP directly into the GPU (not motherboard).",
      "Confirm PCIe power cables are clicked fully flush into both GPU and PSU.",
      "If using a GPU riser cable, test the graphics card directly in the top PCIe x16 slot.",
      "Check the ASRock Post Status Checker red LEDs (BOOT/VGA/DRAM/CPU) on the board edge."
    ]
  },
  {
    id: "alienware-8b",
    pattern: "8 Beeps (Alienware Laptop)",
    patternDescription: "• • • • • • • •",
    patternType: "short",
    beepBeats: ['S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S', 'P', 'S'],
    biosBrand: "Dell",
    possibleCause: "Internal LCD panel failure or detached eDP cable on Alienware gaming laptops.",
    affectedComponent: "Display",
    severity: "High",
    deviceTypes: ["Laptop"],
    ledOrIndicator: "Alienhead Power 2-8 Blink",
    frequencyHz: 960,
    quickFixTime: "15–30 min",
    models: "Alienware m15, m17, x15, x17, Area-51m",
    recoveryShortcut: "Hold 'D' + Power (LCD BIST)",
    technicalNote: "Alienware laptops mirror Dell's diagnostic codes via the glowing Alienhead power button (Amber flashes followed by Blue flashes).",
    troubleshooting: [
      "Test output via HDMI/Mini-DP/USB-C to an external gaming monitor.",
      "Hold 'D' while pressing Power to verify whether the panel cycles solid R/G/B colors.",
      "Unplug battery and reseat the high-refresh eDP display flex connector carefully."
    ]
  },

  // =========================================================================
  // MODERN LED-BLINK LAPTOPS (Razer / Framework / Microsoft Surface)
  // =========================================================================
  {
    id: "razer-led-ram",
    pattern: "Flashing Green/White LED (No Beep)",
    patternDescription: "◎ ◎ ◎ (visual blink)",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'S', 'P', 'S'],
    biosBrand: "Razer / Framework / Surface",
    possibleCause: "Memory training / EC lockup on modern Razer Blade laptops (no internal piezo speaker).",
    affectedComponent: "RAM",
    severity: "High",
    deviceTypes: ["Laptop"],
    ledOrIndicator: "Front Status LED White/Green Pulse",
    frequencyHz: 780,
    quickFixTime: "10–15 min",
    models: "Razer Blade 14, 15, 16, 17, 18, Book",
    recoveryShortcut: "Hold Power 15s (EC Reset)",
    technicalNote: "Modern ultrabooks omit PC buzzers completely. Count the front LED blinks and wait up to 2 minutes for DDR5 memory retraining after upgrades.",
    troubleshooting: [
      "Disconnect charger and Thunderbolt docks, then hold Power for 15–20 seconds.",
      "Reconnect the original Razer barrel/USB-C charger and wait 90 seconds for memory training.",
      "If RAM is replaceable, reseat both DDR4/DDR5 SO-DIMMs and test one stick at a time."
    ]
  },
  {
    id: "framework-blink",
    pattern: "Red/Green/Blue Side LED Diagnostic",
    patternDescription: "R · G · B · Code",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'L', 'P', 'S', 'P', 'S'],
    biosBrand: "Razer / Framework / Surface",
    possibleCause: "Framework Laptop modular POST LED sequence reports exact subsystem status (Green=OK, Red=Fault).",
    affectedComponent: "Motherboard/Chipset",
    severity: "Medium",
    deviceTypes: ["Laptop"],
    ledOrIndicator: "Side Power LED RGB Sequence",
    frequencyHz: 800,
    quickFixTime: "10–20 min",
    models: "Framework Laptop 13, Framework Laptop 16",
    recoveryShortcut: "F2 (BIOS) / Unplug Mainboard Battery 2m",
    technicalNote: "Framework blinks 12 green pulses (core subsystems), pauses, then 8 green/blue/red diagnostic bits! Red during early pulses usually flags RAM or expansion card power.",
    troubleshooting: [
      "Record the exact Red/Green blink order on the left/right side status LED.",
      "Remove all USB-C/HDMI expansion cards and attempt a minimal bare boot.",
      "Reseat RAM SO-DIMM modules and press the mainboard power button directly to test."
    ]
  },
  {
    id: "surface-uefi-icon",
    pattern: "No Beep + Flashing Windows/Thermometer Icon",
    patternDescription: "◇ [UEFI Visual POST]",
    patternType: "intervals",
    beepBeats: ['S', 'P', 'P', 'S'],
    biosBrand: "Razer / Framework / Surface",
    possibleCause: "Microsoft Surface UEFI boot fault, critical battery cutoff, or thermal protection lock.",
    affectedComponent: "Thermal",
    severity: "Medium",
    deviceTypes: ["Laptop", "All-in-One"],
    ledOrIndicator: "On-Screen SSD / Thermometer / Logo",
    frequencyHz: 750,
    quickFixTime: "5–15 min",
    models: "Surface Pro, Surface Laptop, Surface Book, Surface Studio",
    recoveryShortcut: "Vol Up + Power (15s Force UEFI)",
    technicalNote: "Microsoft Surface devices never beep! A thermometer icon = overheat; crossed-out SSD icon = drive/firmware fault; low battery icon = deep discharge.",
    troubleshooting: [
      "If showing a thermometer icon, let the Surface cool in an air-conditioned space for 15 minutes.",
      "Hold Power for 20 seconds to force a full shutdown, then hold Volume Up + Power to enter UEFI.",
      "Charge with the official Surface Connect charger for at least 30 minutes before retrying."
    ]
  },
  {
    id: "surface-ssd-halt",
    pattern: "Flashing Logo / No Boot Device (Surface)",
    patternDescription: "◎ [Boot Loop]",
    patternType: "intervals",
    beepBeats: ['L', 'P', 'S', 'P', 'S'],
    biosBrand: "Razer / Framework / Surface",
    possibleCause: "NVMe SSD not detected or corrupted Surface UEFI bootloader.",
    affectedComponent: "BIOS/CMOS",
    severity: "High",
    deviceTypes: ["Laptop", "All-in-One"],
    ledOrIndicator: "No-SSD / Circle-X Icon",
    frequencyHz: 750,
    quickFixTime: "15–30 min",
    models: "Surface Pro 7+/8/9/10/11, Surface Laptop 3/4/5/6",
    recoveryShortcut: "Vol Down + Power (USB Boot)",
    technicalNote: "On modern Surface devices with removable M.2 2230 SSDs, check that the SSD screw didn't loosen before reinstalling Windows.",
    troubleshooting: [
      "Force enter UEFI (Volume Up + Power) and verify Boot Configuration lists Internal Storage.",
      "Check if a removable M.2 2230 SSD (under magnetic kickstand door) is fully seated.",
      "Create a Surface Recovery USB drive to repair UEFI firmware and Windows bootloader."
    ]
  }
];
