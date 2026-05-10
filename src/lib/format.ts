import { currency_code, country_code } from "@/types/db";

export const COUNTRIES: { code: country_code; name: string; flag: string; currency: currency_code; dial: string; phoneExample: string }[] = [
  { code: "CM", name: "Cameroun", flag: "🇨🇲", currency: "XAF", dial: "+237", phoneExample: "+237 6 12 34 56 78" },
  { code: "FR", name: "France", flag: "🇫🇷", currency: "EUR", dial: "+33", phoneExample: "+33 6 12 34 56 78" },
  { code: "US", name: "USA", flag: "🇺🇸", currency: "USD", dial: "+1", phoneExample: "+1 (555) 123-4567" },
  { code: "CA", name: "Canada", flag: "🇨🇦", currency: "CAD", dial: "+1", phoneExample: "+1 (555) 123-4567" },
  { code: "SN", name: "Sénégal", flag: "🇸🇳", currency: "XOF", dial: "+221", phoneExample: "+221 77 123 45 67" },
  { code: "CI", name: "Côte d'Ivoire", flag: "🇨🇮", currency: "XOF", dial: "+225", phoneExample: "+225 07 12 34 56 78" },
  { code: "GB", name: "Royaume-Uni", flag: "🇬🇧", currency: "GBP", dial: "+44", phoneExample: "+44 7700 900123" },
  { code: "CH", name: "Suisse", flag: "🇨🇭", currency: "CHF", dial: "+41", phoneExample: "+41 79 123 45 67" },
];

export const CURRENCIES: { code: currency_code; symbol: string; locale: string }[] = [
  { code: "EUR", symbol: "€", locale: "fr-FR" },
  { code: "USD", symbol: "$", locale: "en-US" },
  { code: "GBP", symbol: "£", locale: "en-GB" },
  { code: "CHF", symbol: "CHF", locale: "de-CH" },
  { code: "CAD", symbol: "$", locale: "en-CA" },
  { code: "XAF", symbol: "FCFA", locale: "fr-CM" },
  { code: "XOF", symbol: "CFA", locale: "fr-SN" },
];

/**
 * Centralized currency formatter (Sprint i18n).
 * Use this everywhere instead of hard-coded "€" / "$" symbols.
 * Falls back to EUR if currency is null/undefined/unknown.
 */
export function formatCurrency(
  amount: number | string | null | undefined,
  currency?: currency_code | string | null,
  locale?: string,
): string {
  const code = (currency as currency_code) || "EUR";
  const cur = CURRENCIES.find((x) => x.code === code);
  const useLocale = locale ?? cur?.locale ?? "fr-FR";
  const n = typeof amount === "string" ? parseFloat(amount) : amount ?? 0;
  const isZeroDecimal = code === "XAF" || code === "XOF";
  try {
    const out = new Intl.NumberFormat(useLocale, {
      style: "currency",
      currency: code,
      maximumFractionDigits: isZeroDecimal ? 0 : 2,
    }).format(Number.isFinite(n) ? n : 0);
    return out.replace(/[\u00A0\u202F\u2009]/g, " ");
  } catch {
    const sym = cur?.symbol ?? code;
    return `${(n || 0).toLocaleString()} ${sym}`;
  }
}

/**
 * Compact currency formatter — e.g. 415000 € → "415k €", 1_200_000 → "1,2M €".
 * Keeps the currency symbol so users never lose the financial context.
 */
export function formatShortCurrency(
  amount: number | string | null | undefined,
  currency?: currency_code | string | null,
): string {
  const code = (currency as currency_code) || "EUR";
  const cur = CURRENCIES.find((x) => x.code === code);
  const symbol = cur?.symbol ?? code;
  const useLocale = cur?.locale ?? "fr-FR";
  const n = typeof amount === "string" ? parseFloat(amount) : amount ?? 0;
  const v = Number.isFinite(n) ? n : 0;
  const abs = Math.abs(v);
  const fmt = (x: number, d: number) =>
    new Intl.NumberFormat(useLocale, { maximumFractionDigits: d }).format(x);

  let body: string;
  if (abs >= 1_000_000_000) body = `${fmt(v / 1_000_000_000, 1)}Md`;
  else if (abs >= 1_000_000) body = `${fmt(v / 1_000_000, abs >= 10_000_000 ? 0 : 1)}M`;
  else if (abs >= 1_000) body = `${fmt(v / 1_000, abs >= 10_000 ? 0 : 1)}k`;
  else return formatCurrency(v, code);

  return `${body} ${symbol}`.replace(/[\u00A0\u202F\u2009]/g, " ");
}

/**
 * Normalize whitespace characters that some PDF fonts (jsPDF Helvetica/WinAnsi)
 * cannot render — e.g. NARROW NO-BREAK SPACE (U+202F) and NO-BREAK SPACE (U+00A0)
 * which otherwise show up as "/" or other glyphs in generated PDFs.
 */
function normalizeSpaces(s: string): string {
  return s.replace(/[\u00A0\u202F\u2009]/g, " ");
}

export function formatMoney(amount: number | string | null | undefined, currency: currency_code = "USD") {
  const n = typeof amount === "string" ? parseFloat(amount) : amount ?? 0;
  const c = CURRENCIES.find((x) => x.code === currency)!;
  try {
    const out = new Intl.NumberFormat(c.locale, {
      style: "currency",
      currency,
      maximumFractionDigits: currency === "XAF" ? 0 : 2,
    }).format(n);
    return normalizeSpaces(out);
  } catch {
    return normalizeSpaces(`${n.toLocaleString()} ${c.symbol}`);
  }
}

/** Safe money formatter for PDFs (always uses regular ASCII spaces). */
export function formatMoneyPdf(amount: number | string | null | undefined, currency: currency_code = "USD") {
  return normalizeSpaces(formatMoney(amount, currency));
}

export function countryFlag(code: country_code | null | undefined) {
  return COUNTRIES.find((c) => c.code === code)?.flag ?? "🌍";
}

export function countryName(code: country_code | null | undefined) {
  return COUNTRIES.find((c) => c.code === code)?.name ?? "—";
}

/** Returns COUNTRIES with the priority country (e.g. current entity's country) first. */
export function sortedCountries(priority?: country_code | null) {
  if (!priority) return COUNTRIES;
  const top = COUNTRIES.find((c) => c.code === priority);
  if (!top) return COUNTRIES;
  return [top, ...COUNTRIES.filter((c) => c.code !== priority)];
}

/** Phone placeholder example for a given country (with dial code). */
export function phonePlaceholder(code: country_code | null | undefined) {
  return COUNTRIES.find((c) => c.code === code)?.phoneExample ?? "+___ _ __ __ __ __";
}

/** Dial code (e.g. "+237") for a country. */
export function dialCode(code: country_code | null | undefined) {
  return COUNTRIES.find((c) => c.code === code)?.dial ?? "";
}
