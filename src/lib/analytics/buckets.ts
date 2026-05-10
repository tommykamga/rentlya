import type { AnalyticsPriority } from "./types";

/** Buckets montant (aucune valeur exacte). */
export const ANALYTICS_AMOUNT_BUCKETS = [
  "amt_0",
  "amt_1_99",
  "amt_100_499",
  "amt_500_1999",
  "amt_2000_9999",
  "amt_10000_plus",
] as const;

/** Buckets taille de lot PDF / quittances. */
export const ANALYTICS_BATCH_SIZE_BUCKETS = ["bs_1", "bs_2_5", "bs_6_20", "bs_21_plus"] as const;

/** Buckets nombre d’actions ouvertes (centre d’actions). */
export const ANALYTICS_OPEN_COUNT_BUCKETS = ["open_0", "open_1_5", "open_6_20", "open_21_plus"] as const;

/** Buckets nombre d’actions critiques. */
export const ANALYTICS_CRITICAL_COUNT_BUCKETS = ["crit_0", "crit_1_3", "crit_4_plus"] as const;

export type AnalyticsAmountBucket = (typeof ANALYTICS_AMOUNT_BUCKETS)[number];
export type AnalyticsBatchSizeBucket = (typeof ANALYTICS_BATCH_SIZE_BUCKETS)[number];
export type AnalyticsOpenCountBucket = (typeof ANALYTICS_OPEN_COUNT_BUCKETS)[number];
export type AnalyticsCriticalCountBucket = (typeof ANALYTICS_CRITICAL_COUNT_BUCKETS)[number];

/**
 * Bucketise un montant (>0) sans exposer la valeur exacte dans les props analytics.
 */
export function toAmountBucket(amount: number): AnalyticsAmountBucket {
  const a = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (a <= 0) return "amt_0";
  if (a < 100) return "amt_1_99";
  if (a < 500) return "amt_100_499";
  if (a < 2000) return "amt_500_1999";
  if (a < 10000) return "amt_2000_9999";
  return "amt_10000_plus";
}

export function toBatchSizeBucket(count: number): AnalyticsBatchSizeBucket {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (n <= 1) return "bs_1";
  if (n <= 5) return "bs_2_5";
  if (n <= 20) return "bs_6_20";
  return "bs_21_plus";
}

export function toOpenCountBucket(n: number): AnalyticsOpenCountBucket {
  const v = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  if (v === 0) return "open_0";
  if (v <= 5) return "open_1_5";
  if (v <= 20) return "open_6_20";
  return "open_21_plus";
}

export function toCriticalCountBucket(n: number): AnalyticsCriticalCountBucket {
  const v = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  if (v === 0) return "crit_0";
  if (v <= 3) return "crit_1_3";
  return "crit_4_plus";
}

/**
 * Règles d’échantillonnage par priorité (multiplicateur sur sample_rate global).
 * P0 reste à 1 pour ne pas sous-échantillonner les signaux critiques par défaut.
 */
const PRIORITY_SAMPLE_MULTIPLIER: Record<AnalyticsPriority, number> = {
  p0: 1,
  p1: 0.75,
  p2: 0.5,
};

/**
 * Taux effectif après plafonnement [0, 1].
 */
export function getEffectiveSampleRate(priority: AnalyticsPriority, globalSampleRate: number): number {
  const g = Number.isFinite(globalSampleRate) ? Math.min(1, Math.max(0, globalSampleRate)) : 1;
  const m = PRIORITY_SAMPLE_MULTIPLIER[priority] ?? 1;
  return Math.min(1, Math.max(0, g * m));
}

/**
 * Décision d’échantillonnage (non déterministe — acceptable pour analytics agrégés).
 */
export function shouldEmitSampledEvent(effectiveRate: number): boolean {
  if (effectiveRate >= 1) return true;
  if (effectiveRate <= 0) return false;
  return Math.random() < effectiveRate;
}
