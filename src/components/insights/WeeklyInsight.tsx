import { TrendingUp, AlertTriangle, BarChart3 } from "lucide-react";

interface WeeklyInsightProps {
  totalRevenue: number;
  totalExpenses: number;
  latePaymentsCount: number;
  currency: string;
  formatMoney: (n: number, c: string) => string;
}

export function WeeklyInsight({
  totalRevenue,
  totalExpenses,
  latePaymentsCount,
  currency,
  formatMoney,
}: WeeklyInsightProps) {
  // No data → render nothing
  if (totalRevenue <= 0 && totalExpenses <= 0 && latePaymentsCount <= 0) {
    return null;
  }

  let icon = <BarChart3 className="h-4 w-4" />;
  let message = "📈 Votre portefeuille reste stable cette semaine.";
  let tone: "success" | "warning" | "neutral" = "neutral";

  const net = totalRevenue - totalExpenses;

  if (latePaymentsCount > 0) {
    icon = <AlertTriangle className="h-4 w-4" />;
    tone = "warning";
    message = `⚠️ Cette semaine : ${latePaymentsCount} retard${
      latePaymentsCount > 1 ? "s" : ""
    } de paiement détecté${latePaymentsCount > 1 ? "s" : ""}.`;
  } else if (net > 0) {
    icon = <TrendingUp className="h-4 w-4" />;
    tone = "success";
    message = `📊 Cette semaine, votre portefeuille a généré ${formatMoney(
      net,
      currency,
    )} net.`;
  }

  const ringCls =
    tone === "success"
      ? "ring-success/20"
      : tone === "warning"
        ? "ring-warning/20"
        : "ring-primary/20";
  const iconCls =
    tone === "success"
      ? "bg-success/10 text-success"
      : tone === "warning"
        ? "bg-warning/10 text-warning"
        : "bg-primary-soft text-primary";

  return (
    <div
      className={`card-surface flex items-center gap-3 p-4 ring-2 ${ringCls} animate-fade-in`}
    >
      <span
        className={`grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl ${iconCls}`}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Insight de la semaine
        </div>
        <p className="mt-0.5 text-sm font-medium text-foreground">{message}</p>
      </div>
    </div>
  );
}

export default WeeklyInsight;
