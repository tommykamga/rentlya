/**
 * RENTLYA Property Performance Scoring Engine
 * Pure helper — converts performance signals into a 0–100 score and an A+→D grade.
 * No backend writes, no schema changes. Reusable across Finances and PropertyPerformance.
 */

export type PerformanceInputs = {
  /** Net monthly cashflow in the property's currency (income - expenses) */
  monthlyCashflow: number;
  /** Profitability ratio in % (e.g. 8.4 means 8.4%) */
  profitability: number;
  /** Occupancy rate in % over the analysis window (0–100) */
  occupancyRate: number;
  /** Number of late payments over the analysis window */
  latePayments: number;
};

export type PerformanceGrade = "A+" | "A" | "B" | "C" | "D";

export type PerformanceScore = {
  /** Final weighted score 0–100 */
  score: number;
  grade: PerformanceGrade;
  subscores: {
    cashflow: number;
    profitability: number;
    occupancy: number;
    payment: number;
  };
};

function cashflowSubscore(cashflow: number): number {
  if (cashflow >= 300) return 100;
  if (cashflow >= 100) return 80;
  if (cashflow >= 0) return 60;
  if (cashflow >= -100) return 35;
  return 10;
}

function profitabilitySubscore(profitability: number): number {
  if (profitability >= 10) return 100;
  if (profitability >= 7) return 85;
  if (profitability >= 5) return 70;
  if (profitability >= 2) return 45;
  if (profitability >= 0) return 25;
  return 10;
}

function occupancySubscore(occupancy: number): number {
  if (occupancy >= 95) return 100;
  if (occupancy >= 85) return 80;
  if (occupancy >= 70) return 60;
  if (occupancy >= 50) return 35;
  return 10;
}

function paymentSubscore(latePayments: number): number {
  if (latePayments <= 0) return 100;
  if (latePayments === 1) return 75;
  if (latePayments === 2) return 50;
  if (latePayments <= 4) return 25;
  return 5;
}

export function scoreToGrade(score: number): PerformanceGrade {
  if (score >= 90) return "A+";
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  if (score >= 55) return "C";
  return "D";
}

export function computePerformanceScore(input: PerformanceInputs): PerformanceScore {
  const cashflow = cashflowSubscore(input.monthlyCashflow);
  const profitability = profitabilitySubscore(input.profitability);
  const occupancy = occupancySubscore(input.occupancyRate);
  const payment = paymentSubscore(input.latePayments);

  const score =
    cashflow * 0.35 +
    profitability * 0.30 +
    occupancy * 0.20 +
    payment * 0.15;

  const rounded = Math.round(score);

  return {
    score: rounded,
    grade: scoreToGrade(rounded),
    subscores: {
      cashflow,
      profitability,
      occupancy,
      payment,
    },
  };
}

/**
 * Tailwind class set for grade badges.
 * A+ green/gold, A green, B blue/neutral, C orange, D red.
 */
export function gradeBadgeClass(grade: PerformanceGrade): string {
  switch (grade) {
    case "A+":
      return "bg-gradient-to-r from-success/20 to-warning/20 text-success border-success/40";
    case "A":
      return "bg-success/15 text-success border-success/30";
    case "B":
      return "bg-primary-soft text-primary border-primary/30";
    case "C":
      return "bg-warning/15 text-warning border-warning/30";
    case "D":
      return "bg-destructive/15 text-destructive border-destructive/30";
  }
}

export function gradeLabel(grade: PerformanceGrade): string {
  return grade;
}
