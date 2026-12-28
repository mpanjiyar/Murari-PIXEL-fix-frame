/**
 * Safe Mathematical Expression Parser (Shunting-Yard -> RPN evaluator)
 * Strictly NO eval(), NO Function(), NO dynamic code execution.
 */

export type AngleMode = 'deg' | 'rad';

type Token =
  | { type: 'number'; value: number }
  | { type: 'op'; value: string }
  | { type: 'func'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  'π': Math.PI,
  e: Math.E
};

const FUNCTIONS = new Set([
  'sin', 'cos', 'tan',
  'asin', 'acos', 'atan',
  'log', 'ln', 'sqrt', 'cbrt',
  'abs', 'exp', 'floor', 'ceil', 'round'
]);

const PRECEDENCE: Record<string, number> = {
  '+': 1,
  '-': 1,
  '*': 2,
  '/': 2,
  'u-': 3,
  'u+': 3,
  '^': 4,
  '%': 5, // postfix percent (/100)
  '!': 5  // postfix factorial
};

const RIGHT_ASSOC = new Set(['^', 'u-', 'u+']);

function factorial(n: number): number {
  if (!Number.isFinite(n) || n < 0) return NaN;
  if (n > 170) return Infinity;
  if (!Number.isInteger(n)) return NaN;
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}

function normalizeSymbols(raw: string): string {
  return raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/√/g, 'sqrt')
    .replace(/sin⁻¹/g, 'asin')
    .replace(/cos⁻¹/g, 'acos')
    .replace(/tan⁻¹/g, 'atan')
    .replace(/\s+/g, '');
}

function tokenize(expr: string): Token[] {
  const s = normalizeSymbols(expr);
  if (!s) throw new Error('Empty expression');
  if (s.length > 300) throw new Error('Expression is too long');

  const rawTokens: Token[] = [];
  let i = 0;

  while (i < s.length) {
    const ch = s[i];

    // Number (including scientific notation like 1.5e-4)
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < s.length && (/[0-9]/.test(s[i]) || (s[i] === '.' && dotCount === 0))) {
        if (s[i] === '.') dotCount += 1;
        numStr += s[i];
        i += 1;
      }
      // Scientific exponent notation e.g. 2e5 or 3.1e-4
      if (i < s.length && (s[i] === 'e' || s[i] === 'E') && /[0-9+-]/.test(s[i + 1] || '')) {
        const nextIsSign = s[i + 1] === '+' || s[i + 1] === '-';
        const hasDigitAfter = nextIsSign ? /[0-9]/.test(s[i + 2] || '') : /[0-9]/.test(s[i + 1] || '');
        if (hasDigitAfter) {
          numStr += s[i];
          i += 1;
          if (s[i] === '+' || s[i] === '-') {
            numStr += s[i];
            i += 1;
          }
          while (i < s.length && /[0-9]/.test(s[i])) {
            numStr += s[i];
            i += 1;
          }
        }
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) throw new Error(`Invalid number "${numStr}"`);
      rawTokens.push({ type: 'number', value: val });
      continue;
    }

    // Identifier (function or constant)
    if (/[a-zA-Z]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z]/.test(s[i])) {
        id += s[i];
        i += 1;
      }
      const lower = id.toLowerCase();
      if (FUNCTIONS.has(lower)) {
        rawTokens.push({ type: 'func', value: lower });
      } else if (Object.prototype.hasOwnProperty.call(CONSTANTS, lower)) {
        rawTokens.push({ type: 'number', value: CONSTANTS[lower] });
      } else {
        throw new Error(`Unknown identifier "${id}"`);
      }
      continue;
    }

    if (ch === '(') {
      rawTokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      rawTokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    if ('+-*/^%!'.includes(ch)) {
      rawTokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    throw new Error(`Unsupported character "${ch}"`);
  }

  // Insert implicit multiplication (e.g. 2(3), (2)(3), 2pi, 2sin(30), 3!2)
  const withImplicit: Token[] = [];
  for (let idx = 0; idx < rawTokens.length; idx++) {
    const curr = rawTokens[idx];
    const prev = withImplicit[withImplicit.length - 1];
    if (prev) {
      const prevEndsValue =
        prev.type === 'number' ||
        prev.type === 'rparen' ||
        (prev.type === 'op' && (prev.value === '!' || prev.value === '%'));
      const currStartsValue =
        curr.type === 'number' ||
        curr.type === 'lparen' ||
        curr.type === 'func';
      if (prevEndsValue && currStartsValue) {
        withImplicit.push({ type: 'op', value: '*' });
      }
    }
    // Disambiguate unary + and -
    if (curr.type === 'op' && (curr.value === '-' || curr.value === '+')) {
      const isUnary =
        !prev ||
        prev.type === 'lparen' ||
        prev.type === 'func' ||
        (prev.type === 'op' && prev.value !== '!' && prev.value !== '%');
      if (isUnary) {
        withImplicit.push({ type: 'op', value: curr.value === '-' ? 'u-' : 'u+' });
        continue;
      }
    }
    withImplicit.push(curr);
  }

  return withImplicit;
}

export function evaluateMathExpression(
  expr: string,
  angleMode: AngleMode = 'deg'
): { ok: true; value: number; formatted: string } | { ok: false; error: string } {
  try {
    const tokens = tokenize(expr);
    const output: Token[] = [];
    const opStack: Token[] = [];

    for (const tok of tokens) {
      if (tok.type === 'number') {
        output.push(tok);
      } else if (tok.type === 'func') {
        opStack.push(tok);
      } else if (tok.type === 'lparen') {
        opStack.push(tok);
      } else if (tok.type === 'rparen') {
        let foundLeft = false;
        while (opStack.length > 0) {
          const top = opStack.pop()!;
          if (top.type === 'lparen') {
            foundLeft = true;
            break;
          }
          output.push(top);
        }
        if (!foundLeft) throw new Error('Mismatched parentheses');
        if (opStack.length > 0 && opStack[opStack.length - 1].type === 'func') {
          output.push(opStack.pop()!);
        }
      } else if (tok.type === 'op') {
        const prec1 = PRECEDENCE[tok.value];
        while (opStack.length > 0) {
          const top = opStack[opStack.length - 1];
          if (top.type === 'op') {
            const prec2 = PRECEDENCE[top.value];
            if (
              (!RIGHT_ASSOC.has(tok.value) && prec1 <= prec2) ||
              (RIGHT_ASSOC.has(tok.value) && prec1 < prec2)
            ) {
              output.push(opStack.pop()!);
              continue;
            }
          } else if (top.type === 'func') {
            output.push(opStack.pop()!);
            continue;
          }
          break;
        }
        opStack.push(tok);
      }
    }

    while (opStack.length > 0) {
      const top = opStack.pop()!;
      if (top.type === 'lparen' || top.type === 'rparen') throw new Error('Mismatched parentheses');
      output.push(top);
    }

    const stack: number[] = [];
    const toRad = (v: number) => (angleMode === 'deg' ? (v * Math.PI) / 180 : v);
    const fromRad = (v: number) => (angleMode === 'deg' ? (v * 180) / Math.PI : v);

    for (const tok of output) {
      if (tok.type === 'number') {
        stack.push(tok.value);
      } else if (tok.type === 'op') {
        if (tok.value === 'u-' || tok.value === 'u+' || tok.value === '%' || tok.value === '!') {
          if (stack.length < 1) throw new Error('Incomplete expression');
          const a = stack.pop()!;
          if (tok.value === 'u-') stack.push(-a);
          else if (tok.value === 'u+') stack.push(+a);
          else if (tok.value === '%') stack.push(a / 100);
          else stack.push(factorial(a));
        } else {
          if (stack.length < 2) throw new Error('Incomplete expression');
          const b = stack.pop()!;
          const a = stack.pop()!;
          switch (tok.value) {
            case '+': stack.push(a + b); break;
            case '-': stack.push(a - b); break;
            case '*': stack.push(a * b); break;
            case '/':
              if (b === 0) throw new Error('Cannot divide by zero');
              stack.push(a / b);
              break;
            case '^': stack.push(Math.pow(a, b)); break;
            default: throw new Error(`Invalid operator "${tok.value}"`);
          }
        }
      } else if (tok.type === 'func') {
        if (stack.length < 1) throw new Error(`Missing input for ${tok.value}()`);
        const a = stack.pop()!;
        let r: number;
        switch (tok.value) {
          case 'sin': r = Math.sin(toRad(a)); break;
          case 'cos': r = Math.cos(toRad(a)); break;
          case 'tan': {
            const rad = toRad(a);
            if (Math.abs(Math.cos(rad)) < 1e-12) throw new Error('tan undefined at this angle');
            r = Math.tan(rad);
            break;
          }
          case 'asin': r = fromRad(Math.asin(a)); break;
          case 'acos': r = fromRad(Math.acos(a)); break;
          case 'atan': r = fromRad(Math.atan(a)); break;
          case 'log':
            if (a <= 0) throw new Error('log requires positive input');
            r = Math.log10(a);
            break;
          case 'ln':
            if (a <= 0) throw new Error('ln requires positive input');
            r = Math.log(a);
            break;
          case 'sqrt':
            if (a < 0) throw new Error('sqrt of negative number');
            r = Math.sqrt(a);
            break;
          case 'cbrt': r = Math.cbrt(a); break;
          case 'abs': r = Math.abs(a); break;
          case 'exp': r = Math.exp(a); break;
          case 'floor': r = Math.floor(a); break;
          case 'ceil': r = Math.ceil(a); break;
          case 'round': r = Math.round(a); break;
          default: throw new Error(`Unknown function "${tok.value}"`);
        }
        stack.push(r);
      }
    }

    if (stack.length !== 1) throw new Error('Invalid expression');
    const finalVal = stack[0];
    if (Number.isNaN(finalVal)) throw new Error('Result is undefined (NaN)');
    if (!Number.isFinite(finalVal)) throw new Error('Result exceeds numeric range');

    const cleanVal = Math.abs(finalVal) < 1e-12 ? 0 : finalVal;
    return {
      ok: true,
      value: cleanVal,
      formatted: formatCalcNumber(cleanVal)
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid expression'
    };
  }
}

export function formatCalcNumber(value: number, forceScientific = false): string {
  if (!Number.isFinite(value)) return 'Error';
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (forceScientific || abs >= 1e12 || (abs > 0 && abs < 1e-7)) {
    return value.toExponential(6).replace(/\.?0+e/, 'e');
  }
  const rounded = Number(value.toPrecision(12));
  return rounded.toLocaleString(undefined, { maximumFractionDigits: 10 });
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatMoney(n: number, currency = 'INR'): string {
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(round2(n));
  } catch {
    return `${currency} ${round2(n).toFixed(2)}`;
  }
}

const ONES_WORDS = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen'
];

const TENS_WORDS = [
  '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'
];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES_WORDS[n];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return ones ? `${TENS_WORDS[tens]} ${ONES_WORDS[ones]}` : TENS_WORDS[tens];
}

function integerToIndianWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];

  const crore = Math.floor(n / 10_000_000);
  if (crore > 0) {
    parts.push(`${integerToIndianWords(crore)} Crore`);
    n %= 10_000_000;
  }

  const lakh = Math.floor(n / 100_000);
  if (lakh > 0) {
    parts.push(`${twoDigitsToWords(lakh)} Lakh`);
    n %= 100_000;
  }

  const thousand = Math.floor(n / 1000);
  if (thousand > 0) {
    parts.push(`${twoDigitsToWords(thousand)} Thousand`);
    n %= 1000;
  }

  const hundred = Math.floor(n / 100);
  if (hundred > 0) {
    parts.push(`${ONES_WORDS[hundred]} Hundred`);
    n %= 100;
  }

  if (n > 0) {
    parts.push(twoDigitsToWords(n));
  }

  return parts.join(' ').trim();
}

export function numberToIndianWords(amount: number): string {
  if (!Number.isFinite(amount)) return 'Zero Rupees Only';
  const isNegative = amount < 0;
  const rounded = round2(Math.abs(amount));
  const totalPaise = Math.round(rounded * 100);
  const rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;

  if (rupees > 1e13) {
    return 'Amount exceeds supported word range';
  }

  const prefix = isNegative ? 'Minus ' : '';
  if (rupees === 0 && paise === 0) {
    return 'Zero Rupees Only';
  }

  const rupeeText =
    rupees > 0 ? `${integerToIndianWords(rupees)} ${rupees === 1 ? 'Rupee' : 'Rupees'}` : '';
  const paiseText =
    paise > 0 ? `${twoDigitsToWords(paise)} ${paise === 1 ? 'Paisa' : 'Paise'}` : '';

  if (rupeeText && paiseText) {
    return `${prefix}${rupeeText} and ${paiseText} Only`;
  }
  return `${prefix}${rupeeText || paiseText} Only`;
}

// ---------------------------------------------------------------------------
// GST CALCULATOR (Explicit intra-state vs inter-state selection)
// ---------------------------------------------------------------------------

export type GstMode = 'add' | 'remove';
export type GstTaxType = 'intra' | 'inter';

export interface GstResult {
  mode: GstMode;
  taxType: GstTaxType;
  rate: number;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
}

export function calculateGst(
  amount: number,
  rate: number,
  mode: GstMode,
  taxType: GstTaxType
): GstResult {
  const safeAmt = Math.max(0, Number.isFinite(amount) ? amount : 0);
  const safeRate = Math.max(0, Math.min(100, Number.isFinite(rate) ? rate : 0));

  let baseAmount: number;
  let gstAmount: number;
  let totalAmount: number;

  if (mode === 'add') {
    baseAmount = round2(safeAmt);
    gstAmount = round2((baseAmount * safeRate) / 100);
    totalAmount = round2(baseAmount + gstAmount);
  } else {
    totalAmount = round2(safeAmt);
    baseAmount = round2(totalAmount / (1 + safeRate / 100));
    gstAmount = round2(totalAmount - baseAmount);
  }

  if (taxType === 'intra') {
    const halfRate = round2(safeRate / 2);
    const cgstAmount = round2(gstAmount / 2);
    const sgstAmount = round2(gstAmount - cgstAmount); // ensures exact sum = gstAmount
    return {
      mode,
      taxType,
      rate: safeRate,
      baseAmount,
      gstAmount,
      totalAmount,
      cgstRate: halfRate,
      cgstAmount,
      sgstRate: halfRate,
      sgstAmount,
      igstRate: 0,
      igstAmount: 0
    };
  }

  return {
    mode,
    taxType,
    rate: safeRate,
    baseAmount,
    gstAmount,
    totalAmount,
    cgstRate: 0,
    cgstAmount: 0,
    sgstRate: 0,
    sgstAmount: 0,
    igstRate: safeRate,
    igstAmount: gstAmount
  };
}

// ---------------------------------------------------------------------------
// EMI CALCULATOR + AMORTIZATION SCHEDULE
// ---------------------------------------------------------------------------

export interface AmortizationRow {
  month: number;
  year: number;
  emi: number;
  principal: number;
  interest: number;
  balance: number;
}

export interface EmiResult {
  principal: number;
  annualRate: number;
  months: number;
  monthlyEmi: number;
  totalPayment: number;
  totalInterest: number;
  principalPct: number;
  interestPct: number;
  schedule: AmortizationRow[];
}

export function calculateEmi(
  principal: number,
  annualRate: number,
  tenureValue: number,
  tenureUnit: 'years' | 'months'
): EmiResult {
  const P = Math.max(0, Number.isFinite(principal) ? principal : 0);
  const annual = Math.max(0, Number.isFinite(annualRate) ? annualRate : 0);
  const months = Math.max(1, Math.min(600, Math.round(tenureUnit === 'years' ? tenureValue * 12 : tenureValue) || 1));
  const r = annual / 12 / 100;

  let rawEmi = 0;
  if (P > 0) {
    if (r === 0) rawEmi = P / months;
    else {
      const factor = Math.pow(1 + r, months);
      rawEmi = (P * r * factor) / (factor - 1);
    }
  }

  const monthlyEmi = round2(rawEmi);
  let balance = P;
  let totalInterestExact = 0;
  const schedule: AmortizationRow[] = [];

  for (let m = 1; m <= months; m++) {
    const interest = round2(balance * r);
    let princ = round2(monthlyEmi - interest);
    if (m === months || princ > balance) {
      princ = round2(balance);
    }
    const payment = round2(princ + interest);
    balance = Math.max(0, round2(balance - princ));
    totalInterestExact += interest;
    schedule.push({
      month: m,
      year: Math.ceil(m / 12),
      emi: payment,
      principal: princ,
      interest,
      balance
    });
  }

  const totalInterest = round2(totalInterestExact);
  const totalPayment = round2(P + totalInterest);
  const base = Math.max(0.01, totalPayment);
  const principalPct = Math.round((P / base) * 1000) / 10;
  const interestPct = round2(100 - principalPct);

  return {
    principal: round2(P),
    annualRate: annual,
    months,
    monthlyEmi,
    totalPayment,
    totalInterest,
    principalPct,
    interestPct,
    schedule
  };
}

// ---------------------------------------------------------------------------
// DATE / AGE / UNIT CONVERTERS
// ---------------------------------------------------------------------------

export function calculateDateDiff(startIso: string, endIso: string) {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
  const [from, to] = s <= e ? [s, e] : [e, s];

  let years = to.getFullYear() - from.getFullYear();
  let months = to.getMonth() - from.getMonth();
  let days = to.getDate() - from.getDate();

  if (days < 0) {
    months -= 1;
    const prevMonthEnd = new Date(to.getFullYear(), to.getMonth(), 0).getDate();
    days += prevMonthEnd;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const totalDays = Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));
  const totalWeeks = Math.floor(totalDays / 7);
  const remainingDaysAfterWeeks = totalDays % 7;

  return {
    years,
    months,
    days,
    totalDays,
    totalWeeks,
    remainingDaysAfterWeeks,
    totalHours: totalDays * 24,
    swapped: s > e
  };
}

export type UnitCategory = 'length' | 'weight' | 'temperature' | 'storage' | 'time';

export interface UnitDef {
  id: string;
  label: string;
  toBase: number; // ignored for temperature
}

export const UNIT_DEFS: Record<UnitCategory, UnitDef[]> = {
  length: [
    { id: 'mm', label: 'Millimeters (mm)', toBase: 0.001 },
    { id: 'cm', label: 'Centimeters (cm)', toBase: 0.01 },
    { id: 'm', label: 'Meters (m)', toBase: 1 },
    { id: 'km', label: 'Kilometers (km)', toBase: 1000 },
    { id: 'in', label: 'Inches (in)', toBase: 0.0254 },
    { id: 'ft', label: 'Feet (ft)', toBase: 0.3048 },
    { id: 'yd', label: 'Yards (yd)', toBase: 0.9144 },
    { id: 'mi', label: 'Miles (mi)', toBase: 1609.344 }
  ],
  weight: [
    { id: 'mg', label: 'Milligrams (mg)', toBase: 0.001 },
    { id: 'g', label: 'Grams (g)', toBase: 1 },
    { id: 'kg', label: 'Kilograms (kg)', toBase: 1000 },
    { id: 't', label: 'Metric Tons (t)', toBase: 1_000_000 },
    { id: 'oz', label: 'Ounces (oz)', toBase: 28.349523125 },
    { id: 'lb', label: 'Pounds (lb)', toBase: 453.59237 }
  ],
  temperature: [
    { id: 'c', label: 'Celsius (°C)', toBase: 1 },
    { id: 'f', label: 'Fahrenheit (°F)', toBase: 1 },
    { id: 'k', label: 'Kelvin (K)', toBase: 1 }
  ],
  storage: [
    { id: 'b', label: 'Bytes (B)', toBase: 1 },
    { id: 'kb', label: 'Kilobytes (KB · 1024)', toBase: 1024 },
    { id: 'mb', label: 'Megabytes (MB · 1024²)', toBase: 1024 ** 2 },
    { id: 'gb', label: 'Gigabytes (GB · 1024³)', toBase: 1024 ** 3 },
    { id: 'tb', label: 'Terabytes (TB · 1024⁴)', toBase: 1024 ** 4 }
  ],
  time: [
    { id: 'ms', label: 'Milliseconds (ms)', toBase: 0.001 },
    { id: 's', label: 'Seconds (s)', toBase: 1 },
    { id: 'min', label: 'Minutes (min)', toBase: 60 },
    { id: 'hr', label: 'Hours (hr)', toBase: 3600 },
    { id: 'd', label: 'Days (d)', toBase: 86400 },
    { id: 'wk', label: 'Weeks (wk)', toBase: 604800 }
  ]
};

export function convertUnit(category: UnitCategory, value: number, fromId: string, toId: string): number {
  if (!Number.isFinite(value)) return 0;
  if (fromId === toId) return value;

  if (category === 'temperature') {
    let celsius = value;
    if (fromId === 'f') celsius = ((value - 32) * 5) / 9;
    else if (fromId === 'k') celsius = value - 273.15;

    if (toId === 'f') return (celsius * 9) / 5 + 32;
    if (toId === 'k') return celsius + 273.15;
    return celsius;
  }

  const list = UNIT_DEFS[category];
  const from = list.find((u) => u.id === fromId);
  const to = list.find((u) => u.id === toId);
  if (!from || !to) return 0;
  return (value * from.toBase) / to.toBase;
}
