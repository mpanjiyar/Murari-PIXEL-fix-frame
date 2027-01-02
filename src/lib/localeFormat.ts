/**
 * Country & locale-aware date and currency formatters using built-in Intl APIs.
 * Automatically adapts to the visitor's browser locale (e.g. en-IN, en-US, en-GB).
 */

export function getUserLocale(): string {
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en-IN';
}

export function formatMoneyByLocale(
  amount: number,
  currency: string = 'INR',
  locale?: string
): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const resolvedLocale = locale || getUserLocale();
  try {
    return new Intl.NumberFormat(resolvedLocale, {
      style: 'currency',
      currency,
      maximumFractionDigits: safeAmount % 1 === 0 ? 0 : 2
    }).format(safeAmount);
  } catch {
    return `${currency} ${safeAmount.toFixed(2)}`;
  }
}

export function formatDateByLocale(
  input: string | number | Date,
  options?: Intl.DateTimeFormatOptions,
  locale?: string
): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return '—';
  const resolvedLocale = locale || getUserLocale();
  try {
    return new Intl.DateTimeFormat(
      resolvedLocale,
      options || { year: 'numeric', month: 'short', day: 'numeric' }
    ).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatDateTimeByLocale(
  input: string | number | Date,
  locale?: string
): string {
  return formatDateByLocale(
    input,
    { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
    locale
  );
}
