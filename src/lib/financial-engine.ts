/**
 * RENTLYA Financial Engine
 * Pure computation layer — uses existing data only (properties, expenses, payments, leases).
 * No backend writes, no schema changes.
 */

export type FinancialInputs = {
  /** Monthly rent (excluding charges) */
  rent: number;
  /** Monthly charges */
  charges: number;
  /** Expenses recorded for the property over the analysis window (raw amounts) */
  expenses: { amount: number | string; spent_on: string }[];
  /** Optional: actual payments received (for occupancy-adjusted income) */
  payments?: { amount: number | string; paid_on: string }[];
  /** Analysis window in months (default 12) */
  windowMonths?: number;
};

export type FinancialMetrics = {
  monthlyIncome: number;
  monthlyExpenses: number;
  netCashflow: number;
  /** Net cashflow / gross income, % */
  profitability: number;
  /** Letter grade derived from profitability */
  score: "A+" | "A" | "B" | "C" | "D";
  yearlyIncome: number;
  yearlyExpenses: number;
  yearlyNet: number;
  /** Monthly average of recorded expenses over the window */
  avgMonthlyExpenses: number;
};

const num = (v: number | string | null | undefined) =>
  typeof v === "string" ? parseFloat(v) || 0 : v ?? 0;

export function computeFinancials(input: FinancialInputs): FinancialMetrics {
  const window = input.windowMonths ?? 12;
  const rent = num(input.rent);
  const charges = num(input.charges);

  // Monthly expected income = rent + charges
  const monthlyIncome = rent + charges;

  // Average monthly expenses over window
  const totalExpenses = (input.expenses ?? []).reduce((s, e) => s + num(e.amount), 0);
  const avgMonthlyExpenses = totalExpenses / window;
  const monthlyExpenses = avgMonthlyExpenses;

  const netCashflow = monthlyIncome - monthlyExpenses;
  const profitability = monthlyIncome > 0 ? (netCashflow / monthlyIncome) * 100 : 0;

  let score: FinancialMetrics["score"] = "D";
  if (profitability >= 40) score = "A+";
  else if (profitability >= 25) score = "A";
  else if (profitability >= 15) score = "B";
  else if (profitability >= 5) score = "C";

  return {
    monthlyIncome,
    monthlyExpenses,
    netCashflow,
    profitability,
    score,
    yearlyIncome: monthlyIncome * 12,
    yearlyExpenses: monthlyExpenses * 12,
    yearlyNet: netCashflow * 12,
    avgMonthlyExpenses,
  };
}

/**
 * Simulation: project metrics with adjustments (e.g. +5% rent, -10% expenses).
 */
export type SimulationParams = {
  rentDeltaPct?: number; // e.g. +5 means +5%
  expenseDeltaPct?: number; // e.g. -10 means -10%
  occupancyPct?: number; // 0-100, multiplier on income
};

export function simulate(base: FinancialMetrics, params: SimulationParams): FinancialMetrics {
  const rentMul = 1 + (params.rentDeltaPct ?? 0) / 100;
  const expMul = 1 + (params.expenseDeltaPct ?? 0) / 100;
  const occ = (params.occupancyPct ?? 100) / 100;

  const monthlyIncome = base.monthlyIncome * rentMul * occ;
  const monthlyExpenses = base.monthlyExpenses * expMul;
  const netCashflow = monthlyIncome - monthlyExpenses;
  const profitability = monthlyIncome > 0 ? (netCashflow / monthlyIncome) * 100 : 0;

  let score: FinancialMetrics["score"] = "D";
  if (profitability >= 40) score = "A+";
  else if (profitability >= 25) score = "A";
  else if (profitability >= 15) score = "B";
  else if (profitability >= 5) score = "C";

  return {
    monthlyIncome,
    monthlyExpenses,
    netCashflow,
    profitability,
    score,
    yearlyIncome: monthlyIncome * 12,
    yearlyExpenses: monthlyExpenses * 12,
    yearlyNet: netCashflow * 12,
    avgMonthlyExpenses: monthlyExpenses,
  };
}

export function scoreColor(score: FinancialMetrics["score"]): string {
  switch (score) {
    case "A+": return "bg-success/15 text-success border-success/30";
    case "A": return "bg-success/10 text-success border-success/20";
    case "B": return "bg-primary-soft text-primary border-primary/20";
    case "C": return "bg-warning/10 text-warning border-warning/20";
    case "D": return "bg-destructive/10 text-destructive border-destructive/20";
  }
}
