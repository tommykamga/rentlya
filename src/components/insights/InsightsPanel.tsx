import { Link } from "react-router-dom";
import { ChevronRight, AlertTriangle, AlertCircle, Info, CheckCircle2, Sparkles, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Insight, InsightLevel } from "@/lib/insights/computeInsights";
import { usePlan, openUpgrade } from "@/lib/billing/usePlan";
import { formatCurrency } from "@/lib/format";
import type { currency_code } from "@/types/db";

interface InsightsPanelProps {
  insights: Insight[];
  max?: number;
  /** Currency used to format any financial impact (Sprint i18n). Falls back to EUR. */
  currency?: currency_code | string | null;
}

const MAX_MESSAGE = 90;

const levelStyles: Record<
  InsightLevel,
  { border: string; badge: string; icon: JSX.Element; label: string }
> = {
  critical: {
    border: "border-l-danger",
    badge: "bg-danger text-danger-foreground",
    icon: <AlertCircle className="h-4 w-4" />,
    label: "Critique",
  },
  warning: {
    border: "border-l-warning",
    badge: "bg-warning text-warning-foreground",
    icon: <AlertTriangle className="h-4 w-4" />,
    label: "Attention",
  },
  info: {
    border: "border-l-muted",
    badge: "bg-primary text-primary-foreground",
    icon: <Info className="h-4 w-4" />,
    label: "Info",
  },
  positive: {
    border: "border-l-success",
    badge: "bg-success text-success-foreground",
    icon: <CheckCircle2 className="h-4 w-4" />,
    label: "Positif",
  },
};

function truncate(text: string, max = MAX_MESSAGE) {
  if (!text) return text;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Build a localized "+X/mois" preview from the structured impact field. */
function buildValuePreview(
  insight: Insight,
  currency?: currency_code | string | null,
): string | null {
  const amount = insight.impact?.amountPerMonth;
  if (!amount || amount <= 0) return null;
  return `+${formatCurrency(amount, currency ?? undefined)}/mois`;
}

export function InsightsPanel({ insights, max = 3, currency }: InsightsPanelProps) {
  const { isPro } = usePlan();
  if (!insights || insights.length === 0) return null;

  // Show same number of items, but free users see PRO ones blurred at the end.
  const sorted = [...insights].sort((a, b) => {
    const ap = a.pro && !isPro ? 1 : 0;
    const bp = b.pro && !isPro ? 1 : 0;
    return ap - bp;
  });
  const items = sorted.slice(0, max);

  const hasIssue = items.some(
    (i) => i.level === "critical" || i.level === "warning",
  );
  const summary = hasIssue
    ? "⚠️ Des actions sont nécessaires pour optimiser votre portefeuille."
    : "🎯 Votre portefeuille performe bien.";

  return (
    <div className="space-y-3 animate-fade-in">
      <p className="text-xs text-muted-foreground px-1">{summary}</p>

      {items.map((ins, idx) => {
        const s = levelStyles[ins.level];
        const isFirst = idx === 0;
        const locked = !!ins.pro && !isPro;
        const valuePreview = buildValuePreview(ins, currency);
        return (
          <div
            key={ins.id}
            className={`relative card-surface rounded-xl border border-l-4 p-4 ${s.border} ${
              isFirst && !locked ? "ring-2 ring-primary/20 shadow-elevated" : ""
            }`}
          >
            {locked && valuePreview && (
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-bold text-success">
                  {valuePreview} potentiel
                </span>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-primary-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary">
                  <Sparkles className="h-2.5 w-2.5" /> PRO
                </span>
              </div>
            )}
            <div className={`flex items-start gap-3 ${locked ? "blur-sm opacity-60 select-none pointer-events-none" : ""}`}>
              <span
                className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${s.badge}`}
              >
                {s.icon}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge className={`${s.badge} border-transparent`}>
                    {s.label}
                  </Badge>
                  {ins.pro && !locked && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-primary-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary">
                      <Sparkles className="h-2.5 w-2.5" /> PRO
                    </span>
                  )}
                  <h3 className="text-sm font-semibold text-foreground">
                    {ins.title}
                  </h3>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {truncate(ins.message)}
                </p>
                {ins.actionLabel && ins.actionHref && (
                  <Link
                    to={ins.actionHref}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline transition-all duration-200 hover:gap-1.5"
                  >
                    <span>{ins.actionLabel}</span>
                    <span aria-hidden>→</span>
                  </Link>
                )}
              </div>
            </div>
            {locked && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    openUpgrade("pro_insight", {
                      valuePreview: valuePreview ?? undefined,
                    })
                  }
                  className="absolute inset-x-0 top-8 bottom-6 flex items-center justify-center rounded-xl text-xs font-bold text-primary"
                  aria-label="Débloquer cet insight PRO"
                >
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-background/90 px-3 py-1.5 shadow-elevated backdrop-blur">
                    <Lock className="h-3 w-3" /> Débloquer PRO
                  </span>
                </button>
                <p className="mt-2 text-center text-[10px] text-muted-foreground">
                  Allez plus loin avec les insights PRO
                </p>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default InsightsPanel;
