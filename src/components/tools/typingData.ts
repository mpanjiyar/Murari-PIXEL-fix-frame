export type TypingDifficulty = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export type TypingCategory =
  | 'general'
  | 'common_words'
  | 'difficult_words'
  | 'technical'
  | 'coding'
  | 'office'
  | 'sentences'
  | 'numbers_symbols';

export type PracticeDrillId =
  | 'beginner_home_row'
  | 'common_flow'
  | 'difficult_accuracy'
  | 'speed_burst'
  | 'symbols_precision'
  | 'numpad_sprint'
  | 'code_fluency';

export interface TypingCategoryMeta {
  id: TypingCategory;
  label: string;
  shortLabel: string;
  description: string;
}

export interface PracticeDrillMeta {
  id: PracticeDrillId;
  label: string;
  focus: string;
  category: TypingCategory;
  difficulty: TypingDifficulty;
  tip: string;
}

export interface BadgeDef {
  id: string;
  name: string;
  description: string;
  tone: 'blue' | 'emerald' | 'amber' | 'violet' | 'rose';
}

export const TYPING_CATEGORIES: TypingCategoryMeta[] = [
  { id: 'general', label: 'General English', shortLabel: 'General', description: 'Balanced everyday paragraphs and clear phrasing.' },
  { id: 'common_words', label: 'Common English Words', shortLabel: 'Common', description: 'High-frequency words to build automatic muscle memory.' },
  { id: 'difficult_words', label: 'Difficult Words', shortLabel: 'Difficult', description: 'Complex spelling and uncommon consonant clusters.' },
  { id: 'technical', label: 'Technical & Computer', shortLabel: 'Tech', description: 'Hardware, networking, OS, and diagnostics vocabulary.' },
  { id: 'coding', label: 'Programming & Coding', shortLabel: 'Coding', description: 'Real code snippets with brackets, operators, and syntax.' },
  { id: 'office', label: 'Professional Office', shortLabel: 'Office', description: 'Emails, reports, proposals, and business communication.' },
  { id: 'sentences', label: 'Random Sentences', shortLabel: 'Sentences', description: 'Crisp standalone sentences with varied punctuation.' },
  { id: 'numbers_symbols', label: 'Numbers & Symbols', shortLabel: 'Num/Sym', description: 'Digits, currencies, percentages, dates, and symbols.' }
];

export const PRACTICE_DRILLS: PracticeDrillMeta[] = [
  {
    id: 'beginner_home_row',
    label: 'Home Row Foundations',
    focus: 'Finger placement & steady rhythm',
    category: 'common_words',
    difficulty: 'beginner',
    tip: 'Keep your index fingers anchored on F and J. Aim for smooth, even strokes before chasing speed.'
  },
  {
    id: 'common_flow',
    label: 'Common Word Fluency',
    focus: 'Build effortless rhythm on everyday words',
    category: 'common_words',
    difficulty: 'intermediate',
    tip: 'Read two words ahead while your fingers finish the current word.'
  },
  {
    id: 'difficult_accuracy',
    label: 'Accuracy Trainer',
    focus: 'Precision on tricky spelling patterns',
    category: 'difficult_words',
    difficulty: 'advanced',
    tip: 'Pause briefly before unfamiliar letter pairs rather than guessing and hitting backspace.'
  },
  {
    id: 'speed_burst',
    label: 'Speed Improvement',
    focus: 'Push pacing on clean short sentences',
    category: 'sentences',
    difficulty: 'intermediate',
    tip: 'Relax your shoulders and keep your wrists floating lightly above the desk.'
  },
  {
    id: 'symbols_precision',
    label: 'Special Characters',
    focus: 'Master brackets, slashes, and shift keys',
    category: 'numbers_symbols',
    difficulty: 'advanced',
    tip: 'Use the opposite hand pinky for Shift so your typing rhythm stays balanced.'
  },
  {
    id: 'numpad_sprint',
    label: 'Number Typing',
    focus: 'Fast digits, invoices, IP addresses, and dates',
    category: 'numbers_symbols',
    difficulty: 'intermediate',
    tip: 'Memorize number clusters in groups of two or three digits.'
  },
  {
    id: 'code_fluency',
    label: 'Developer Syntax',
    focus: 'Type modern TypeScript and JavaScript cleanly',
    category: 'coding',
    difficulty: 'expert',
    tip: 'Keep your eyes on punctuation pairs like =>, ===, {}, and template literals.'
  }
];

export const TYPING_BADGES: BadgeDef[] = [
  { id: 'first_test', name: 'First Keystroke', description: 'Complete your first timed typing test.', tone: 'blue' },
  { id: 'speed_40', name: 'Steady Typist', description: 'Reach 40+ Net WPM in any timed test.', tone: 'emerald' },
  { id: 'speed_60', name: 'Pro Velocity', description: 'Reach 60+ Net WPM in any timed test.', tone: 'blue' },
  { id: 'speed_80', name: 'Speed Specialist', description: 'Reach 80+ Net WPM in any timed test.', tone: 'violet' },
  { id: 'speed_100', name: 'Century Club', description: 'Break 100+ Net WPM in a timed test.', tone: 'amber' },
  { id: 'acc_98', name: 'Sharp Precision', description: 'Finish a test with 98%+ accuracy.', tone: 'emerald' },
  { id: 'acc_100', name: 'Zero Mistakes', description: 'Complete a timed test with 100% accuracy.', tone: 'amber' },
  { id: 'streak_3', name: '3-Day Streak', description: 'Practice typing for 3 consecutive days.', tone: 'rose' },
  { id: 'streak_7', name: 'Weekly Habit', description: 'Practice typing for 7 consecutive days.', tone: 'violet' },
  { id: 'daily_champ', name: 'Daily Challenger', description: 'Complete a Daily Typing Challenge.', tone: 'blue' },
  { id: 'marathon', name: 'Endurance Runner', description: 'Finish a 2-minute or longer test.', tone: 'emerald' },
  { id: 'coder_ready', name: 'Syntax Master', description: 'Finish a Coding test at 92%+ accuracy.', tone: 'violet' }
];

const TEXT_BANKS: Record<TypingCategory, string[]> = {
  general: [
    'Good design feels effortless because every small detail has been carefully aligned. When text is readable, spacing is balanced, and controls respond right away, visitors naturally stay longer and get more done.',
    'Consistency builds momentum faster than rare bursts of intensity. Spending just ten quiet minutes each morning practicing steady typing habits will noticeably sharpen both accuracy and confidence over a few weeks.',
    'Clear thinking often shows up in clear writing. When your fingers keep pace with your thoughts, you can capture ideas before they fade, edit sentences cleanly, and communicate without friction across every screen.',
    'Modern tools should support human focus instead of fighting for attention. A calm workspace with high contrast, crisp typography, and immediate feedback helps you stay deeply absorbed in whatever you are creating.',
    'Small improvements compound quietly over time. Reducing your error rate by only two percent saves far more effort than pushing recklessly for speed and spending half the paragraph fixing typos.'
  ],
  common_words: [
    'the quick way to work is to keep your hands calm and move through each word with steady pace and clean focus every single day when you sit down at the desk to read write plan and build something useful for people around you',
    'time and care make great work happen because most things get better when you stay with them long enough to learn what works best and what you can leave out to keep the path clear and simple for every person who uses it',
    'we often think speed comes from rushing but real speed grows from trust in where each key sits right under your fingers so you can look ahead at the next line and let your hands follow smoothly without stopping or guessing',
    'every good habit starts small with just a short session each day that builds skill step by step until what once felt slow and hard begins to feel light easy natural and even fun to do whenever you have a spare minute'
  ],
  difficult_words: [
    'acknowledgement conscientious entrepreneur bureaucracy chrysanthemum exhilarating maneuverable miscellaneous perseverance phenomenon questionnaire rhythm simultaneous subtle thorough vacuum',
    'accommodate acquaintance architecture asymmetric characteristic coincidence collaborator controversy deterioration equilibrium hierarchy idiosyncrasy implementation infrastructure jurisdiction labyrinth',
    'maintenance mediocre mischievous necessary occasional parallel parliament privilege pronunciation psychiatrist recommendation resilience souvenir susceptible temperament ubiquitous',
    'unfortunately verification vulnerable xylophone zealous acceleration bibliography catastrophe conscientiousness differentiation encyclopedia fluorescent guerrilla hypothesis inevitability kaleidoscope'
  ],
  technical: [
    'Diagnosing a computer that fails to POST begins with isolating the power supply, reseating RAM modules in the primary channels, inspecting motherboard beep codes, and verifying UEFI firmware boot priority before replacing hardware.',
    'Solid-state NVMe drives use PCIe lanes for substantially lower latency than SATA controllers. Monitoring SMART health attributes, maintaining free over-provisioning space, and enabling TRIM help preserve write endurance.',
    'Structured troubleshooting combines clear observation with repeatable testing. Check thermal paste contact under sustained CPU load, measure fan RPM curves, update chipset drivers, and verify voltage rail stability.',
    'Symmetric encryption such as AES-256-GCM provides both confidentiality and authentication tags for stored records. Pairing strong key derivation like scrypt with rotating backup snapshots reduces accidental loss risk.',
    'Network performance depends on DNS resolution speed, packet loss, MTU sizing, and wireless channel congestion. Switching from crowded 2.4 GHz bands to 5 GHz often stabilizes throughput immediately.'
  ],
  coding: [
    'const calculateNetWpm = (typed: number, errors: number, sec: number): number => { if (sec <= 0) return 0; const minutes = sec / 60; return Math.max(0, Math.round(((typed - errors) / 5) / minutes)); };',
    'function debounce<T extends (...args: unknown[]) => void>(fn: T, delay = 180) { let timer: ReturnType<typeof setTimeout>; return (...args: Parameters<T>) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); }; }',
    'export async function fetchRates(base = "USD"): Promise<Record<string, number>> { const res = await fetch(`https://open.er-api.com/v6/latest/${base}`); if (!res.ok) throw new Error("Network error"); const data = await res.json(); return data.rates; }',
    'const activeItems = items.filter((item) => !item.deletedAt).sort((a, b) => a.name.localeCompare(b.name)); const totalBytes = activeItems.reduce((sum, entry) => sum + entry.sizeBytes, 0);',
    'try { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) return parsed.slice(0, 120); } catch (error) { console.warn("Invalid local cache", error); } return [];'
  ],
  office: [
    'Thank you for sharing the updated project timeline. We have reviewed all milestones with the operations team and confirmed that phase two deliverables remain on schedule for Friday afternoon.',
    'Please find the itemized GST invoice attached for this quarter. Kindly verify the billing address, taxable value, and IGST calculation, and let us know before the end of the week if any revision is required.',
    'During today\'s review meeting we aligned on three immediate priorities: tightening response times for customer inquiries, documenting standard handover checklists, and publishing weekly performance summaries.',
    'We appreciate your patience while our engineering team resolved the synchronization delay. All records are now verified, backup snapshots are current, and normal service has resumed across every branch.'
  ],
  sentences: [
    'Sharp tools make hard jobs simple, yet quiet patience makes good work great.',
    'Sunlight crossed the wide glass desk while the clock ticked softly behind the door.',
    'Always verify your assumptions against real numbers before jumping to a conclusion.',
    'Fresh rain washed the city streets clean just before the evening traffic began to glow.',
    'A well-structured checklist prevents costly mistakes on the busiest days of the month.',
    'Every expert once hesitated on the very first step and simply decided to keep practicing.',
    'Clear documentation saves future teammates hours of guesswork and frustration.',
    'Measure twice, save a backup first, and test every change on a clean environment.'
  ],
  numbers_symbols: [
    'Invoice #TV-2026-0849: Subtotal $1,450.00 + 18% GST ($261.00) = $1,711.00 | Paid via ref [TXN_94827-A] on 27/12/2026.',
    'Server IP: 192.168.10.24:3000 | Subnet: 255.255.255.0 | Latency: 14.2ms (99.95% uptime) | Temp: 46°C @ 2,150 RPM.',
    'Formula check: (125 * 1.18) - (42.50 / 2) = 126.25 | Ratio: 3:4 | Delta: +12.75% | Flag: {active: true, retries: 3}.',
    'Order IDs: #4810, #5092, #6374, #7128 | Phone: +91-98765-43210 | Code: A7-B9#K2! | Total: ₹24,890.50 (incl. 5% tax).'
  ]
};

const BEGINNER_SIMPLE_WORDS = [
  'ask', 'all', 'add', 'and', 'are', 'art', 'day', 'end', 'far', 'for', 'fun', 'get', 'had', 'has', 'her', 'his',
  'how', 'job', 'key', 'lad', 'let', 'log', 'low', 'man', 'map', 'may', 'new', 'not', 'now', 'off', 'old', 'one',
  'our', 'out', 'own', 'pad', 'pay', 'put', 'ran', 'red', 'run', 'sad', 'sat', 'saw', 'say', 'see', 'set', 'she',
  'sit', 'six', 'sun', 'tap', 'ten', 'the', 'top', 'try', 'two', 'use', 'way', 'web', 'who', 'win', 'yes', 'you'
];

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function getTodayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function generateTypingPrompt(
  category: TypingCategory,
  difficulty: TypingDifficulty,
  minWords = 65,
  dailySeedKey?: string
): string {
  let rng: () => number = Math.random;
  if (dailySeedKey) {
    let hash = 0;
    for (let i = 0; i < dailySeedKey.length; i++) {
      hash = ((hash << 5) - hash + dailySeedKey.charCodeAt(i)) | 0;
    }
    rng = seededRand(Math.abs(hash) + 97);
  }

  // Beginner + common words gets crisp short words for smooth onboarding
  if (difficulty === 'beginner' && (category === 'common_words' || category === 'general')) {
    const picked: string[] = [];
    for (let i = 0; i < Math.max(40, minWords); i++) {
      picked.push(BEGINNER_SIMPLE_WORDS[Math.floor(rng() * BEGINNER_SIMPLE_WORDS.length)]);
    }
    return picked.join(' ');
  }

  const pool = TEXT_BANKS[category] || TEXT_BANKS.general;
  const chunks: string[] = [];
  let wordCount = 0;
  let lastIdx = -1;

  while (wordCount < minWords) {
    let idx = Math.floor(rng() * pool.length);
    if (pool.length > 1 && idx === lastIdx) {
      idx = (idx + 1) % pool.length;
    }
    lastIdx = idx;
    let chunk = pool[idx];

    if (difficulty === 'beginner') {
      // Gentle simplification for beginner level (keep numbers/coding meaningful)
      if (category !== 'coding' && category !== 'numbers_symbols') {
        chunk = chunk.toLowerCase().replace(/[^a-z0-9\s.,]/g, '');
      }
    } else if (difficulty === 'expert') {
      // Expert adds extra realistic punctuation/numbers mix for sentences/general
      if (category === 'general' || category === 'sentences') {
        const suffix = ` [${Math.floor(10 + rng() * 89)}%]`;
        chunk = `${chunk}${suffix}`;
      }
    }

    chunks.push(chunk);
    wordCount += chunk.trim().split(/\s+/).length;
  }

  return chunks.join(' ').replace(/\s+/g, ' ').trim();
}

export function getDailyChallengeConfig(dateKey = getTodayKey()): {
  dateKey: string;
  category: TypingCategory;
  difficulty: TypingDifficulty;
  durationSec: number;
  prompt: string;
  goalWpm: number;
  goalAcc: number;
} {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = ((hash << 5) - hash + dateKey.charCodeAt(i)) | 0;
  }
  const abs = Math.abs(hash);
  const categories: TypingCategory[] = ['general', 'technical', 'office', 'sentences', 'coding', 'numbers_symbols'];
  const diffs: TypingDifficulty[] = ['intermediate', 'advanced', 'intermediate', 'expert'];
  const category = categories[abs % categories.length];
  const difficulty = diffs[abs % diffs.length];
  const durationSec = [30, 60, 60, 120][abs % 4];
  const goalWpm = difficulty === 'expert' ? 50 : difficulty === 'advanced' ? 45 : 40;
  const goalAcc = 94;
  return {
    dateKey,
    category,
    difficulty,
    durationSec,
    prompt: generateTypingPrompt(category, difficulty, Math.max(70, durationSec * 2), `daily_${dateKey}`),
    goalWpm,
    goalAcc
  };
}
