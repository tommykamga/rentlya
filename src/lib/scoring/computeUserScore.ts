// User maturity score — pure derivation from existing frontend values.
// No backend, no business logic mutation.

export type UserLevel = "beginner" | "growing" | "optimized";

export interface UserScore {
  score: number;
  level: UserLevel;
  label: string;
}

export interface ComputeUserScoreParams {
  propertiesCount: number;
  tenantsCount: number;
  leasesCount: number;
  hasPayments: boolean;
}

export function computeUserScore(params: ComputeUserScoreParams): UserScore {
  let score = 0;
  if (params.propertiesCount >= 1) score += 25;
  if (params.tenantsCount >= 1) score += 25;
  if (params.leasesCount >= 1) score += 25;
  if (params.hasPayments) score += 25;

  let level: UserLevel = "beginner";
  let label = "Débutant";
  if (score >= 80) {
    level = "optimized";
    label = "Portefeuille optimisé";
  } else if (score >= 50) {
    level = "growing";
    label = "En croissance";
  }

  return { score, level, label };
}

// Lightweight trend helper — neutral when no baseline available.
export type TrendDirection = "up" | "down" | "flat" | "none";

export interface Trend {
  direction: TrendDirection;
  percent: number;
}

export function computeTrend(current: number, previous?: number): Trend {
  if (previous === undefined || previous === null || !isFinite(previous)) {
    return { direction: "none", percent: 0 };
  }
  if (previous === 0) {
    if (current === 0) return { direction: "flat", percent: 0 };
    return { direction: current > 0 ? "up" : "down", percent: 100 };
  }
  const delta = ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Math.round(delta);
  if (rounded === 0) return { direction: "flat", percent: 0 };
  return { direction: rounded > 0 ? "up" : "down", percent: Math.abs(rounded) };
}
