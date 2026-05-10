import AdCard from "./AdCard";

interface Props {
  /** Default placement is below KPI; pass below-insights when used there. */
  variant?: "below_kpi" | "below_insights";
  className?: string;
}

export default function DashboardAdCard({ variant = "below_kpi", className }: Props) {
  return (
    <AdCard
      placement={
        variant === "below_insights"
          ? "dashboard_below_insights"
          : "dashboard_below_kpi"
      }
      className={className}
    />
  );
}
