// Read-only insights engine. Pure derivation from already-computed KPIs.
// Does NOT modify any business logic, calculations or types elsewhere.

export type InsightLevel = "positive" | "warning" | "critical" | "info";

/**
 * Structured financial impact attached to an insight.
 * Lets the UI format the amount with the proper currency at render time
 * (Sprint i18n) — no currency symbol is ever baked into `message`.
 */
export interface InsightImpact {
  /** Estimated monthly amount in the user's currency (positive = upside). */
  amountPerMonth: number;
}

export interface Insight {
  id: string;
  level: InsightLevel;
  title: string;
  message: string;
  actionLabel?: string;
  actionHref?: string;
  scoreImpact?: number;
  /** PRO-only insight (advanced: projections, recommendations, trends). */
  pro?: boolean;
  /** Optional structured financial projection — formatted at render. */
  impact?: InsightImpact;
}

export interface ComputeInsightsParams {
  totalRevenue: number;
  totalExpenses: number;
  occupancyRate?: number;
  latePaymentsCount?: number;
  unpaidAmount?: number;
  propertiesCount?: number;
}

export function computeInsights(params: ComputeInsightsParams): Insight[] {
  const {
    totalRevenue,
    totalExpenses,
    occupancyRate,
    latePaymentsCount,
    unpaidAmount,
  } = params;

  const insights: Insight[] = [];

  // 1. Profitability
  const profit = totalRevenue - totalExpenses;
  const profitability = totalRevenue > 0 ? profit / totalRevenue : 0;

  if (totalRevenue > 0) {
    if (profitability >= 0.2) {
      insights.push({
        id: "profitability",
        level: "positive",
        title: "Excellente rentabilité",
        message: "Votre portefeuille génère une marge solide.",
        actionLabel: "Analyser",
        actionHref: "/dashboard",
      });
    } else if (profitability >= 0.1) {
      insights.push({
        id: "profitability",
        level: "info",
        title: "Rentabilité correcte",
        message: "Votre performance est stable, mais peut être optimisée.",
        actionLabel: "Analyser",
        actionHref: "/dashboard",
      });
    } else if (profitability >= 0) {
      insights.push({
        id: "profitability",
        level: "warning",
        title: "Rentabilité faible",
        message: "Une rentabilité faible réduit vos revenus nets.",
        actionLabel: "Analyser",
        actionHref: "/dashboard",
      });
    } else {
      insights.push({
        id: "profitability",
        level: "critical",
        title: "Rentabilité négative",
        message: "Vos dépenses dépassent vos revenus — agissez vite.",
        actionLabel: "Analyser",
        actionHref: "/dashboard",
      });
    }
  }

  // 2. Occupancy
  if (typeof occupancyRate === "number") {
    if (occupancyRate >= 0.9) {
      insights.push({
        id: "occupancy",
        level: "positive",
        title: "Taux d’occupation optimal",
        message: "Vos biens sont occupés à un niveau optimal.",
        actionLabel: "Remplir",
        actionHref: "/properties",
      });
    } else if (occupancyRate >= 0.75) {
      insights.push({
        id: "occupancy",
        level: "info",
        title: "Occupation correcte",
        message: "L’occupation est bonne mais peut progresser.",
        actionLabel: "Remplir",
        actionHref: "/properties",
      });
    } else if (occupancyRate >= 0.6) {
      insights.push({
        id: "occupancy",
        level: "warning",
        title: "Occupation faible",
        message: "Plusieurs biens restent vacants.",
        actionLabel: "Remplir",
        actionHref: "/properties",
      });
    } else {
      insights.push({
        id: "occupancy",
        level: "critical",
        title: "Trop de vacance locative",
        message: "Une part importante de vos biens n’est pas louée.",
        actionLabel: "Remplir",
        actionHref: "/properties",
      });
    }
  }

  // 3. Late payments
  if (typeof latePaymentsCount === "number" && latePaymentsCount > 0) {
    if (latePaymentsCount === 1) {
      insights.push({
        id: "late-payments",
        level: "warning",
        title: "Retard de paiement",
        message: "Un retard impacte votre cashflow ce mois-ci.",
        actionLabel: "Agir",
        actionHref: "/tenants",
      });
    } else {
      insights.push({
        id: "late-payments",
        level: "critical",
        title: "Retards multiples",
        message: "Plusieurs retards réduisent vos revenus à venir.",
        actionLabel: "Agir",
        actionHref: "/tenants",
      });
    }
  }

  // 4. Unpaid amount
  if (typeof unpaidAmount === "number" && unpaidAmount > 0) {
    if (unpaidAmount < 500) {
      insights.push({
        id: "unpaid-amount",
        level: "warning",
        title: "Loyers impayés",
        message: "Des impayés pèsent sur votre trésorerie.",
        actionLabel: "Encaisser",
        actionHref: "/tenants",
      });
    } else {
      insights.push({
        id: "unpaid-amount",
        level: "critical",
        title: "Impayés élevés",
        message: "Vos impayés dégradent fortement votre cashflow.",
        actionLabel: "Encaisser",
        actionHref: "/tenants",
      });
    }
  }

  // 5. All-good fallback
  const hasIssue = insights.some(
    (i) => i.level === "warning" || i.level === "critical",
  );
  if (!hasIssue) {
    insights.push({
      id: "all-good",
      level: "positive",
      title: "Situation excellente",
      message: "Aucun problème détecté. Votre gestion est optimale.",
    });
  }

  // 6. Smart recommendations with simple projections (heuristic, additive).
  // ⚠️ i18n: NEVER concatenate a currency symbol in `message`.
  // The amount goes in `impact.amountPerMonth` and is formatted by the UI.
  const round = (n: number) => Math.round(n / 10) * 10;

  if (totalRevenue > 0 && profitability < 0.15) {
    const estimate = round(totalRevenue * 0.05);
    insights.push({
      id: "recommendation_rent",
      level: "info",
      title: "Recommandation",
      message:
        estimate > 0
          ? "💡 Augmenter le loyer de 5% boosterait vos revenus mensuels."
          : "💡 Une légère hausse de loyer améliorerait votre rentabilité.",
      actionLabel: "Voir les biens",
      actionHref: "/properties",
      pro: true,
      ...(estimate > 0 ? { impact: { amountPerMonth: estimate } } : {}),
    });
  }
  if (typeof occupancyRate === "number" && occupancyRate < 1 && totalRevenue > 0) {
    const estimate = round(totalRevenue * (1 - occupancyRate));
    if (occupancyRate < 0.8 || estimate > 0) {
      insights.push({
        id: "recommendation_occupancy",
        level: "info",
        title: "Recommandation",
        message:
          estimate > 0
            ? "💡 Remplir les biens vacants récupérerait du revenu mensuel."
            : "💡 Remplir les biens vacants ferait progresser vos revenus.",
        actionLabel: "Remplir",
        actionHref: "/properties",
        pro: true,
        ...(estimate > 0 ? { impact: { amountPerMonth: estimate } } : {}),
      });
    }
  }
  if (!hasIssue) {
    insights.push({
      id: "recommendation_optimize",
      level: "info",
      title: "Recommandation",
      message: "💡 Tout est stable — optimiser vos charges boosterait votre marge.",
      actionLabel: "Voir les dépenses",
      actionHref: "/finances",
      pro: true,
    });
  }

  // Business-weighted prioritization: highest impact first.
  const levelWeight: Record<InsightLevel, number> = {
    critical: 3,
    warning: 2,
    info: 1,
    positive: 0,
  };
  const financialBoost = (id: string) =>
    id === "unpaid-amount" || id === "late-payments" ? 1 : 0;
  const score = (i: Insight) => levelWeight[i.level] + financialBoost(i.id);
  insights.sort((a, b) => score(b) - score(a));

  return insights;
}
