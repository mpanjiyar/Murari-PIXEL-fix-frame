export interface CurrencyInfo {
  code: string;
  name: string;
  symbol: string;
}

export const MAJOR_CURRENCIES: CurrencyInfo[] = [
  { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
  { code: 'USD', name: 'US Dollar', symbol: '$' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
  { code: 'GBP', name: 'British Pound', symbol: '£' },
  { code: 'AED', name: 'UAE Dirham', symbol: 'د.إ' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$' },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥' },
  { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$' },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$' },
  { code: 'SAR', name: 'Saudi Riyal', symbol: '﷼' },
  { code: 'QAR', name: 'Qatari Riyal', symbol: '﷼' },
  { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KD' },
  { code: 'OMR', name: 'Omani Rial', symbol: '﷼' },
  { code: 'BHD', name: 'Bahraini Dinar', symbol: 'BD' },
  { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳' },
  { code: 'NPR', name: 'Nepalese Rupee', symbol: 'रू' },
  { code: 'LKR', name: 'Sri Lankan Rupee', symbol: 'Rs' },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: 'Rs' },
  { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM' },
  { code: 'THB', name: 'Thai Baht', symbol: '฿' },
  { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp' },
  { code: 'PHP', name: 'Philippine Peso', symbol: '₱' },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩' },
  { code: 'VND', name: 'Vietnamese Dong', symbol: '₫' },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R' },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$' },
  { code: 'MXN', name: 'Mexican Peso', symbol: '$' },
  { code: 'RUB', name: 'Russian Ruble', symbol: '₽' },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺' },
  { code: 'SEK', name: 'Swedish Krona', symbol: 'kr' },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr' },
  { code: 'DKK', name: 'Danish Krone', symbol: 'kr' },
  { code: 'PLN', name: 'Polish Zloty', symbol: 'zł' },
  { code: 'EGP', name: 'Egyptian Pound', symbol: '£' },
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦' },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh' }
];

export interface CachedRates {
  base: string;
  rates: Record<string, number>;
  fetchedAt: number;
  provider: string;
}

export interface RatesFetchResult {
  status: 'live' | 'cached' | 'unavailable';
  data: CachedRates | null;
  errorMessage?: string;
}

const RATES_CACHE_KEY = 'tv_currency_rates_cache_v1';
const CACHE_FRESH_MS = 60 * 60 * 1000; // 1 hour

export function loadCachedRates(): CachedRates | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(RATES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedRates;
    if (!parsed || typeof parsed !== 'object' || !parsed.rates || typeof parsed.fetchedAt !== 'number') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function saveCachedRates(data: CachedRates): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(RATES_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota error
  }
}

/**
 * Fetches live USD-based exchange rates from open public APIs with caching.
 * NEVER fabricates or invents rates when offline or when APIs fail.
 */
export async function getExchangeRates(forceRefresh = false): Promise<RatesFetchResult> {
  const cached = loadCachedRates();
  const now = Date.now();

  if (!forceRefresh && cached && now - cached.fetchedAt < CACHE_FRESH_MS) {
    return { status: 'cached', data: cached };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (cached) {
      return {
        status: 'cached',
        data: cached,
        errorMessage: 'You are offline. Showing previously cached rates.'
      };
    }
    return {
      status: 'unavailable',
      data: null,
      errorMessage: 'Internet connection is required to fetch live currency exchange rates.'
    };
  }

  // Primary provider: open.er-api.com (covers 160+ currencies including INR, AED, NPR, BDT)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      if (json && json.result === 'success' && json.rates && typeof json.rates === 'object') {
        const fresh: CachedRates = {
          base: 'USD',
          rates: json.rates,
          fetchedAt: Date.now(),
          provider: 'ExchangeRate-API'
        };
        saveCachedRates(fresh);
        return { status: 'live', data: fresh };
      }
    }
  } catch {
    // fall through to secondary provider
  }

  // Fallback provider: Frankfurter (ECB daily rates)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch('https://api.frankfurter.app/latest?from=USD', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      if (json && json.rates && typeof json.rates === 'object') {
        const fresh: CachedRates = {
          base: 'USD',
          rates: { USD: 1, ...json.rates },
          fetchedAt: Date.now(),
          provider: 'Frankfurter (ECB)'
        };
        saveCachedRates(fresh);
        return { status: 'live', data: fresh };
      }
    }
  } catch {
    // fall through to cache/unavailable
  }

  if (cached) {
    return {
      status: 'cached',
      data: cached,
      errorMessage: 'Could not reach live exchange-rate server. Showing last cached rates.'
    };
  }

  return {
    status: 'unavailable',
    data: null,
    errorMessage: 'Live exchange rates are currently unavailable. Check your internet connection and tap Refresh.'
  };
}

export function convertCurrencyAmount(
  amount: number,
  fromCode: string,
  toCode: string,
  rates: Record<string, number>
): number | null {
  if (!Number.isFinite(amount)) return null;
  if (fromCode === toCode) return amount;
  const fromRate = rates[fromCode];
  const toRate = rates[toCode];
  if (typeof fromRate !== 'number' || typeof toRate !== 'number' || fromRate <= 0) {
    return null;
  }
  const usdValue = amount / fromRate;
  return usdValue * toRate;
}
