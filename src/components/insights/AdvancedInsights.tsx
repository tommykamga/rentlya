/**
 * UX RULE — PRO VALUE VISIBLE
 * Les insights avancés restent compréhensibles en FREE (aperçu unique),
 * sans rivaliser avec l’insight prioritaire du dashboard.
 */
import { useMemo } from "react";
import {
  Sparkles,
  Lock,
  AlertTriangle,
  TrendingUp,
  LineChart,
  type LucideIcon,
} from "lucide-react";
import { usePlan, openUpgrade } from "@/lib/billing/usePlan";
import { formatCurrency } from "@/lib/format";
import type { currency_code } from "@/types/db";
import { useTranslation } from "@/contexts/I18nContext";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  currency?: currency_code | string | null;
  /** Monthly collected revenue (already computed upstream). */
  collected: number;
  /** Total expenses for the same period. */
  expenses: number;
  /** Outstanding receivables. */
  remaining: number;
  /** Tenants currently late. */
  lateTenants: number;
  /** Total tenants for ratio calc. */
  totalTenants?: number;
};

type AdvInsightId = "risk_tenant" | "cashflow_forecast" | "performance";

type AdvInsight = {
  id: AdvInsightId;
  icon: LucideIcon;
  title: string;
  preview: string;
  detail: string;
  tone: "danger" | "primary" | "success";
};

const TONE: Record<AdvInsight["tone"], { dot: string; bg: string }> = {
  danger: { dot: "bg-danger text-danger-foreground", bg: "bg-danger/5" },
  primary: { dot: "bg-primary text-primary-foreground", bg: "bg-primary-soft/40" },
  success: { dot: "bg-success text-success-foreground", bg: "bg-success/5" },
};

export default function AdvancedInsights({
  currency,
  collected,
  expenses,
  remaining,
  lateTenants,
  totalTenants,
}: Props) {
  const { isPro } = usePlan();
  const { t } = useTranslation();

  const items: AdvInsight[] = useMemo(() => {
    const cashflow = collected - expenses;
    const forecast3m = cashflow * 3;
    const profitability = collected > 0 ? (cashflow / collected) * 100 : 0;
    const lateRatio =
      totalTenants && totalTenants > 0
        ? Math.round((lateTenants / totalTenants) * 100)
        : null;

    const forecastStr = `${forecast3m >= 0 ? "+" : ""}${formatCurrency(forecast3m, currency ?? undefined)}`;
    const monthlyStr = formatCurrency(cashflow, currency ?? undefined);

    const perfRatingKey =
      profitability >= 20
        ? "advancedInsights.performance.ratingExcellent"
        : profitability >= 10
          ? "advancedInsights.performance.ratingGood"
          : "advancedInsights.performance.ratingImprove";

    const riskPreview =
      lateTenants > 0
        ? lateRatio !== null
          ? t("advancedInsights.risk.previewLateRatio", { count: lateTenants, ratio: lateRatio })
          : t("advancedInsights.risk.previewLate", { count: lateTenants })
        : t("advancedInsights.risk.previewClear");

    const riskDetail =
      remaining > 0
        ? t("advancedInsights.risk.detailWithRemaining", {
            amount: formatCurrency(remaining, currency ?? undefined),
          })
        : t("advancedInsights.risk.detailDefault");

    return [
      {
        id: "risk_tenant",
        icon: AlertTriangle,
        title: t("advancedInsights.risk.title"),
        preview: riskPreview,
        detail: riskDetail,
        tone: lateTenants > 0 ? "danger" : "success",
      },
      {
        id: "cashflow_forecast",
        icon: LineChart,
        title: t("advancedInsights.cashflow.title"),
        preview: t("advancedInsights.cashflow.preview", { forecast: forecastStr }),
        detail: t("advancedInsights.cashflow.detail", { monthly: monthlyStr }),
        tone: forecast3m >= 0 ? "primary" : "danger",
      },
      {
        id: "performance",
        icon: TrendingUp,
        title: t("advancedInsights.performance.title"),
        preview: t("advancedInsights.performance.preview", {
          pct: profitability.toFixed(1),
          rating: t(perfRatingKey),
        }),
        detail: t("advancedInsights.performance.detail"),
        tone: profitability >= 20 ? "success" : profitability >= 10 ? "primary" : "danger",
      },
    ];
  }, [collected, expenses, remaining, lateTenants, totalTenants, currency, t]);

  const previewItem = items[0];
  const tonePreview = TONE[previewItem.tone];
  const IconPreview = previewItem.icon;

  return (
    <section className="space-y-3" aria-label={t("advancedInsights.title")}>
      <header className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-primary to-primary/70 text-primary-foreground shadow-sm shadow-primary/30">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div>
            <h2 className="text-sm font-bold leading-tight">{t("advancedInsights.title")}</h2>
            <p className="text-[11px] text-muted-foreground">
              {isPro ? t("advancedInsights.subtitlePro") : t("advancedInsights.subtitleFree")}
            </p>
          </div>
        </div>
        {!isPro && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
            <Sparkles className="h-2.5 w-2.5" aria-hidden />
            {t("advancedInsights.badgePro")}
          </span>
        )}
      </header>

      {isPro ? (
        <div className="grid gap-2.5">
          {items.map((it) => {
            const tone = TONE[it.tone];
            const Icon = it.icon;
            return (
              <article
                key={it.id}
                className={cn("card-surface flex items-start gap-3 rounded-xl p-3.5", tone.bg)}
              >
                <span className={cn("grid h-9 w-9 flex-shrink-0 place-items-center rounded-lg", tone.dot)}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold leading-tight">{it.title}</h3>
                  <p className="mt-0.5 text-[13px] font-medium text-foreground">{it.preview}</p>
                  <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{it.detail}</p>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3">
          <article
            className={cn(
              "card-surface flex items-start gap-3 rounded-xl border border-primary/15 p-3.5 shadow-sm",
              tonePreview.bg,
            )}
          >
            <span className={cn("grid h-9 w-9 flex-shrink-0 place-items-center rounded-lg", tonePreview.dot)}>
              <IconPreview className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold leading-tight">{previewItem.title}</h3>
              <p className="mt-0.5 text-[13px] font-medium leading-snug text-foreground">{previewItem.preview}</p>
              <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
                {t("advancedInsights.freePreviewHint")}
              </p>
            </div>
          </article>
          <Button
            type="button"
            variant="default"
            className="h-10 w-full rounded-xl text-xs font-semibold shadow-sm"
            onClick={() => openUpgrade("pro_insight")}
          >
            <Lock className="mr-2 h-3.5 w-3.5" aria-hidden />
            {t("advancedInsights.ctaUnlock")}
          </Button>
        </div>
      )}
    </section>
  );
}
