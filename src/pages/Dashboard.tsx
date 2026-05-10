/**
 * UX RULE — TODAY
 * 1 écran = 1 décision
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import { formatMoney, FALLBACK_UI_CURRENCY } from "@/lib/format";
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  AlertTriangle,
  CheckCircle2,
  Users,
  ArrowUpRight,
  FileText,
  CalendarClock,
  ChevronDown as ChevronDownIcon,
  ChevronRight,
} from "lucide-react";
import {
  startOfMonth,
  endOfMonth,
  format,
  subMonths,
  addMonths,
  isWithinInterval,
} from "date-fns";
import { fr as frLocale, enUS } from "date-fns/locale";
import { Link } from "react-router-dom";
import { useTranslation } from "@/contexts/I18nContext";
import { useAlertCount } from "@/hooks/use-alert-count";
import { type TenantSituation } from "@/lib/tenant-situation";
import type { RepaymentPlan, RepaymentAllocation } from "@/lib/repayment-plans";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { computeInsights } from "@/lib/insights/computeInsights";
import {
  computePortfolioLedger,
  type LedgerCurrencyTotals,
} from "@/lib/finance/ledgerEngine";
import { InsightsPanel } from "@/components/insights/InsightsPanel";
import AdvancedInsights from "@/components/insights/AdvancedInsights";
import YoumbiaPartnerCard from "@/components/partners/YoumbiaPartnerCard";
import { DashboardSkeleton, KpiGridSkeleton } from "@/components/skeletons/PageSkeletons";
import ActivationChecklist from "@/components/onboarding/ActivationChecklist";
import { computeTrend, type Trend } from "@/lib/scoring/computeUserScore";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type RangeKey = "1m" | "3m" | "12m";

type TenantRow = {
  tenantId: string;
  tenantName: string;
  propertyName: string;
  monthlyRent: number;
  totalDue: number;
  totalPaid: number;
  remaining: number;
  remainingDebt: number;
  status: TenantSituation["status"];
  lateMonths: number;
  aidOk: boolean;
  aidExpected: number;
};

export default function Dashboard() {
  const { activeEntity, currentEntity, loading: entLoading } = useEntity();
  const { t, lang } = useTranslation();
  const locale = lang === "fr" ? frLocale : enUS;

  const [range, setRange] = useState<RangeKey>("1m");
  const [loading, setLoading] = useState(true);
  const { count: actionCount, unseen: criticalCount } = useAlertCount();
  const [mobileChartOpen, setMobileChartOpen] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(max-width: 767px)").matches) setMobileChartOpen(false);
  }, []);

  const [leases, setLeases] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [tenantsMap, setTenantsMap] = useState<Map<string, string>>(new Map());
  const [propertiesMap, setPropertiesMap] = useState<Map<string, string>>(new Map());
  const [plans, setPlans] = useState<RepaymentPlan[]>([]);
  const [allocations, setAllocations] = useState<RepaymentAllocation[]>([]);

  useEffect(() => {
    if (!currentEntity) return;
    (async () => {
      setLoading(true);
      const eid = currentEntity.id;

      // Fetch a 12-month window of payments + expenses (we filter client-side per range).
      const windowStart = startOfMonth(subMonths(new Date(), 11));
      const winStartStr = format(windowStart, "yyyy-MM-dd");

      const [le, pa, ex, te, pr, pl, al] = await Promise.all([
        supabase
          .from("leases")
          .select(
            "id, tenant_id, property_id, start_date, end_date, rent, charges, due_day, frequency, status, housing_aid_enabled, housing_aid_amount, housing_aid_payee, housing_aid_start_date, housing_aid_end_date",
          )
          .eq("entity_id", eid),
        supabase
          .from("payments")
          .select("amount, paid_on, period_start, category, lease_id, tenant_id")
          .eq("entity_id", eid)
          .gte("paid_on", winStartStr),
        supabase
          .from("expenses")
          .select("amount, spent_on")
          .eq("entity_id", eid)
          .gte("spent_on", winStartStr),
        supabase.from("tenants").select("id, full_name").eq("entity_id", eid),
        supabase.from("properties").select("id, name").eq("entity_id", eid),
        supabase.from("repayment_plans").select("*").eq("entity_id", eid),
        supabase.from("repayment_allocations").select("*").eq("entity_id", eid),
      ]);

      setLeases(le.data ?? []);
      setPayments(pa.data ?? []);
      setExpenses(ex.data ?? []);
      setTenantsMap(new Map((te.data ?? []).map((x: any) => [x.id, x.full_name])));
      setPropertiesMap(new Map((pr.data ?? []).map((x: any) => [x.id, x.name])));
      setPlans((pl.data ?? []) as RepaymentPlan[]);
      setAllocations((al.data ?? []) as RepaymentAllocation[]);
      setLoading(false);
    })();
  }, [currentEntity?.id]);

  // ======= Period boundaries =======
  const { rangeStart, rangeEnd } = useMemo(() => {
    const end = endOfMonth(new Date());
    const months = range === "1m" ? 1 : range === "3m" ? 3 : 12;
    const start = startOfMonth(subMonths(new Date(), months - 1));
    return { rangeStart: start, rangeEnd: end };
  }, [range]);

  // ======= Per-tenant situations (use full lease history then filter months) =======
  const { tenantRows, totals, monthlyChart, alerts, topLate, trends, ledgerByCurrency, endingLeasesCount } = useMemo(() => {
    const cur = activeEntity?.currency ?? FALLBACK_UI_CURRENCY;

    // ===== LedgerEngine V2 — single source of truth for KPIs =====
    // Multi-currency safe: per-currency aggregates (never mixed).
    // Aid is treated as a payment source (capped) so payment rate is always <= 100%.
    const portfolio = computePortfolioLedger(leases as any, payments as any, {
      from: rangeStart,
      to: rangeEnd,
      plans: plans as any,
      allocations: allocations as any,
      currencyFallback: cur,
    });
    const ledgerByCurrency: LedgerCurrencyTotals[] = portfolio.byCurrency;

    // Regrouper les baux par locataire (les montants de ligne proviennent uniquement du ledgerEngine).
    const tenantBuckets = new Map<string, { leaseInfo: any[] }>();
    for (const l of leases) {
      if (!tenantBuckets.has(l.tenant_id)) {
        tenantBuckets.set(l.tenant_id, { leaseInfo: [] });
      }
      tenantBuckets.get(l.tenant_id)!.leaseInfo.push(l);
    }

    // Range filter helper
    const inRange = (ymd: string) => {
      const d = new Date(ymd + "T00:00:00");
      return isWithinInterval(d, { start: rangeStart, end: rangeEnd });
    };

    let totalDue = 0;
    let totalCollected = 0;
    let totalAid = 0;
    let totalRemaining = 0;
    const rows: TenantRow[] = [];

    // Pre-bucket plans/allocations by tenant for ledgerEngine (bundled-only logic lives inside it).
    const plansByTenant = new Map<string, RepaymentPlan[]>();
    for (const p of plans) {
      const arr = plansByTenant.get(p.tenant_id) ?? [];
      arr.push(p);
      plansByTenant.set(p.tenant_id, arr);
    }
    const tenantByPlan = new Map<string, string>();
    for (const p of plans) tenantByPlan.set(p.id, p.tenant_id);
    const allocsByTenant = new Map<string, RepaymentAllocation[]>();
    for (const a of allocations) {
      const tid = tenantByPlan.get(a.plan_id);
      if (!tid) continue;
      const arr = allocsByTenant.get(tid) ?? [];
      arr.push(a);
      allocsByTenant.set(tid, arr);
    }

    for (const [tid, bucket] of tenantBuckets) {
      let tDue = 0,
        tPaid = 0,
        tAid = 0,
        tRem = 0,
        tRemDebt = 0,
        tLate = 0,
        tMonthly = 0,
        tAidExpected = 0;
      let tAidOk = true;
      let propName = "";

      for (let i = 0; i < bucket.leaseInfo.length; i++) {
        const lease = bucket.leaseInfo[i];
        propName = propertiesMap.get(lease.property_id) ?? propName;

        // Active monthly rent (for column display): take latest lease still in range
        if (lease.frequency === "monthly" || !lease.frequency) {
          tMonthly = Math.max(
            tMonthly,
            Number(lease.rent || 0) + Number(lease.charges || 0),
          );
        }

        // LedgerEngine month-level totals (single source of truth).
        const ll = portfolio.leases.find((x) => x.leaseId === lease.id);
        if (!ll) continue;
        for (const m of ll.months) {
          tDue += m.expectedTotal;
          tPaid += m.collectedTotal;
          tAid += m.aidReceived;
          tRem += m.remainingTotal;
          tRemDebt += m.remainingDebt;
          if (m.status === "late" || m.status === "unpaid") tLate += 1;

          // Aid expected vs received in range (landlord payee only) — using ledgerEngine.
          tAidExpected += m.aidExpected;
          if (
            new Date(m.periodStart) < startOfMonth(new Date()) &&
            m.aidExpected > 0 &&
            m.aidReceived <= 0
          ) {
            tAidOk = false;
          }
        }
      }

      totalDue += tDue;
      totalCollected += tPaid;
      totalAid += tAid;
      totalRemaining += tRem;

      let status: TenantSituation["status"];
      if (tLate > 0) status = "late";
      else if (tRem > 0) status = tPaid > 0 ? "partial" : "upcoming";
      else if (tDue > 0) status = "paid";
      else status = "upcoming";

      rows.push({
        tenantId: tid,
        tenantName: tenantsMap.get(tid) ?? "—",
        propertyName: propName || "—",
        monthlyRent: tMonthly,
        totalDue: tDue,
        totalPaid: tPaid,
        remaining: tRem,
        remainingDebt: tRemDebt,
        status,
        lateMonths: tLate,
        aidOk: tAidOk,
        aidExpected: tAidExpected,
      });
    }

    rows.sort((a, b) => b.remaining - a.remaining);

    // Expenses in range
    const totalExpenses = expenses
      .filter((e) => inRange(e.spent_on))
      .reduce((s, e) => s + Number(e.amount), 0);

    // ====== Monthly chart data (full range buckets, expected/collected/remaining)
    const months = range === "1m" ? 1 : range === "3m" ? 3 : 12;
    const buckets: { key: string; label: string; due: number; collected: number; remaining: number }[] = [];
    for (let i = months - 1; i >= 0; i--) {
      const d = subMonths(new Date(), i);
      const key = format(d, "yyyy-MM");
      buckets.push({
        key,
        label: format(d, months > 6 ? "MMM" : "MMM yy", { locale }),
        due: 0,
        collected: 0,
        remaining: 0,
      });
    }
    const bucketMap = new Map(buckets.map((b) => [b.key, b]));
    for (const ll of portfolio.leases) {
      for (const m of ll.months) {
        const k = m.periodStart.slice(0, 7);
        const target = bucketMap.get(k);
        if (!target) continue;
        target.due += m.expectedTotal;
        target.collected += m.collectedTotal;
        target.remaining += m.remainingTotal;
      }
    }

    // ====== Alerts
    const alertsList: { kind: string; text: string; tone: "warning" | "danger" | "info" }[] = [];
    const lateRows = rows.filter((r) => r.status === "late");
    if (lateRows.length > 0) {
      alertsList.push({
        kind: "lateTenants",
        text: t("dashboardFin.alertLateTenants", { count: lateRows.length }),
        tone: "danger",
      });
    }
    if (totalRemaining > 0) {
      alertsList.push({
        kind: "unpaid",
        text: t("dashboardFin.alertUnpaid", {
          amount: formatMoney(totalRemaining, cur),
        }),
        tone: "warning",
      });
    }
    const aidIssues = rows.filter((r) => !r.aidOk);
    if (aidIssues.length > 0) {
      alertsList.push({
        kind: "aid",
        text: t("dashboardFin.alertAid", { count: aidIssues.length }),
        tone: "warning",
      });
    }

    // Lease ending in 30d
    const soon = addMonths(new Date(), 1);
    const endingLeases = leases.filter(
      (l: any) =>
        l.status === "active" &&
        l.end_date &&
        new Date(l.end_date) < soon &&
        new Date(l.end_date) >= new Date(),
    );
    if (endingLeases.length > 0) {
      alertsList.push({
        kind: "ending",
        text: t("dashboardFin.alertLeaseEnding", { count: endingLeases.length }),
        tone: "info",
      });
    }

    // Trends: compare last bucket vs previous bucket (single-month delta).
    // For 1m range we only have one bucket → no previous, trends will hide.
    const lastB = buckets[buckets.length - 1];
    const prevB = buckets.length >= 2 ? buckets[buckets.length - 2] : undefined;
    // Expenses per month bucket (aggregate)
    const expensesByMonth = new Map<string, number>();
    for (const e of expenses) {
      const k = (e.spent_on as string).slice(0, 7);
      expensesByMonth.set(k, (expensesByMonth.get(k) ?? 0) + Number(e.amount));
    }
    const lastExp = lastB ? (expensesByMonth.get(lastB.key) ?? 0) : 0;
    const prevExp = prevB ? (expensesByMonth.get(prevB.key) ?? 0) : undefined;

    return {
      tenantRows: rows,
      totals: {
        due: totalDue,
        collected: totalCollected,
        aid: totalAid,
        remaining: totalRemaining,
        expenses: totalExpenses,
        cashflow: totalCollected - totalExpenses,
        rate: totalDue > 0 ? Math.round((totalCollected / totalDue) * 100) : 0,
        lateTenants: lateRows.length,
        avgDebt:
          lateRows.length > 0
            ? Math.round(
                lateRows.reduce((s, r) => s + r.remaining, 0) / lateRows.length,
              )
            : 0,
      },
      trends: {
        revenue: computeTrend(lastB?.collected ?? 0, prevB?.collected),
        expenses: computeTrend(lastExp, prevExp),
        cashflow: computeTrend(
          (lastB?.collected ?? 0) - lastExp,
          prevB ? (prevB.collected - (prevExp ?? 0)) : undefined,
        ),
      },
      monthlyChart: buckets,
      alerts: alertsList,
      topLate: lateRows.slice(0, 3),
      endingLeasesCount: endingLeases.length,
      ledgerByCurrency,
    };
  }, [leases, payments, expenses, tenantsMap, propertiesMap, plans, allocations, range, rangeStart, rangeEnd, activeEntity?.currency, t, locale]);

  if (entLoading) return <DashboardSkeleton />;
  if (!currentEntity || !activeEntity) return null;

  const cur = activeEntity.currency;

  const alertsSummary =
    criticalCount > 0
      ? t("dashboard.actionsCritical", { count: criticalCount })
      : actionCount > 0
        ? t("dashboard.actionsPending", { count: actionCount })
        : t("dashboard.noUrgentActions");

  return (
    <div className="space-y-8 pb-8">
      <PageHeader
        title={t("dashboardFin.title")}
        subtitle={format(new Date(), "MMMM yyyy", { locale })}
      />

      {/* —— Priorité —— */}
      <section className="space-y-3" aria-labelledby="dash-section-priority">
        <DashboardSectionTitle id="dash-section-priority">{t("dashboard.priority")}</DashboardSectionTitle>
        <Link
          to="/alerts"
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs shadow-sm transition",
            criticalCount > 0
              ? "border-destructive/25 bg-destructive/[0.06] hover:border-destructive/40"
              : actionCount > 0
                ? "border-border/80 bg-card hover:border-primary/35"
                : "border-border/60 bg-muted/30 hover:border-primary/30",
          )}
        >
          <span
            className={cn(
              "min-w-0 flex-1 font-medium leading-snug",
              criticalCount > 0 ? "text-destructive" : actionCount > 0 ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {alertsSummary}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary">
            {t("dashboard.viewActions")}
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </span>
        </Link>

        {!loading && (
          <ActivationChecklist
            state={{
              hasProperty: propertiesMap.size > 0,
              hasTenant: tenantsMap.size > 0,
              hasLease: leases.length > 0,
              hasPayment: payments.length > 0,
            }}
          />
        )}

        {!loading &&
          (() => {
            const actions: { icon: any; label: string; sub: string; to: string; tone: "danger" | "warning" | "info" }[] = [];
            if (totals.lateTenants > 0) {
              actions.push({
                icon: AlertTriangle,
                label: t("dashboardFin.actionLateTenants", { count: totals.lateTenants }),
                sub: formatMoney(totals.remaining, cur),
                to: "/alerts",
                tone: "danger",
              });
            }
            if (tenantRows.length > 0) {
              actions.push({
                icon: FileText,
                label: t("dashboardFin.actionReceiptsToSend"),
                sub: t("dashboardFin.actionReceiptsSubTenants", { count: tenantRows.length }),
                to: "/bulk-receipts",
                tone: "info",
              });
            }
            if (endingLeasesCount > 0) {
              actions.push({
                icon: CalendarClock,
                label:
                  endingLeasesCount === 1
                    ? t("dashboardFin.actionLeaseRenewOne")
                    : t("dashboardFin.actionLeaseRenewMany", { count: endingLeasesCount }),
                sub: t("dashboardFin.actionLeaseRenewSub"),
                to: "/leases",
                tone: "warning",
              });
            }
            const top = actions.slice(0, 3);
            if (top.length === 0) {
              return (
                <div className="card-surface flex items-center gap-3 p-4 text-sm">
                  <CheckCircle2 className="h-5 w-5 text-success" />
                  <span className="text-muted-foreground">{t("dashboardFin.allClear")}</span>
                </div>
              );
            }
            return (
              <div
                className="space-y-2 rounded-2xl border border-primary/20 bg-gradient-to-b from-primary/[0.07] to-transparent p-3 shadow-sm"
                role="region"
                aria-label={t("dashboardFin.todoTodaySection")}
              >
                <h2 className="px-0.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
                  {t("dashboardFin.todoTodaySection")}
                </h2>
                <div className="space-y-2">
                  {top.map((a, i) => (
                    <Link
                      key={i}
                      to={a.to}
                      className="card-surface group flex items-center gap-3 p-3.5 transition hover:border-primary/30"
                    >
                      <span
                        className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl ${
                          a.tone === "danger"
                            ? "bg-destructive/10 text-destructive"
                            : a.tone === "warning"
                              ? "bg-warning/10 text-warning"
                              : "bg-primary-soft text-primary"
                        }`}
                      >
                        <a.icon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{a.label}</div>
                        <div className="text-xs text-muted-foreground">{a.sub}</div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted-foreground transition group-hover:translate-x-0.5" />
                    </Link>
                  ))}
                </div>
              </div>
            );
          })()}

        {loading && <Skeleton className="h-20 w-full rounded-2xl" aria-hidden />}
      </section>

      {/* —— Situation —— */}
      <section className="space-y-3" aria-labelledby="dash-section-situation">
        <DashboardSectionTitle id="dash-section-situation">{t("dashboard.situation")}</DashboardSectionTitle>
        <div className="flex flex-wrap gap-2">
          {(["1m", "3m", "12m"] as RangeKey[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setRange(k)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                range === k
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-muted text-muted-foreground hover:bg-muted/70"
              }`}
            >
              {t(`dashboardFin.range.${k}`)}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-36 w-full rounded-2xl" />
            <KpiGridSkeleton count={3} />
          </div>
        ) : (
          <>
            {(() => {
              const primary =
                ledgerByCurrency.find((c) => c.currency === cur) ??
                ledgerByCurrency[0];
              if (!primary) return null;

              const lastB = monthlyChart[monthlyChart.length - 1];
              const prevB =
                monthlyChart.length >= 2 ? monthlyChart[monthlyChart.length - 2] : undefined;
              const delta =
                lastB && prevB && prevB.collected > 0
                  ? Math.round(((lastB.collected - prevB.collected) / prevB.collected) * 100)
                  : null;
              const deltaPositive = (delta ?? 0) >= 0;

              return (
                <div className="card-surface overflow-hidden bg-gradient-primary p-6 text-primary-foreground shadow-elevated">
                  <div className="text-[11px] font-medium uppercase tracking-wider opacity-80">
                    {t("dashboardFin.kpiCollected")} · {format(new Date(), "MMMM", { locale })}
                  </div>
                  <div className="mt-2 text-4xl font-bold tracking-tight sm:text-5xl">
                    {formatMoney(primary.cappedCollected, primary.currency as any)}
                  </div>
                  {delta !== null && (
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 font-semibold backdrop-blur">
                        {deltaPositive ? (
                          <TrendingUp className="h-3.5 w-3.5" />
                        ) : (
                          <TrendingDown className="h-3.5 w-3.5" />
                        )}
                        {t("dashboardFin.deltaVsPrev", {
                          sign: deltaPositive ? "+" : "",
                          percent: String(delta),
                        })}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}

            {(() => {
              const primary =
                ledgerByCurrency.find((c) => c.currency === cur) ??
                ledgerByCurrency[0];
              const remaining = primary?.remaining ?? totals.remaining;
              const rate = primary ? Math.round(primary.paymentRateDisplay) : totals.rate;
              return (
                <div className="grid grid-cols-3 gap-2.5">
                  <MiniStat
                    label={t("dashboardFin.kpiUnpaid")}
                    value={formatMoney(remaining, cur)}
                    tone={remaining > 0 ? "danger" : "success"}
                  />
                  <MiniStat
                    label={t("dashboardFin.kpiRate")}
                    value={`${Math.min(100, rate)}%`}
                    tone={rate >= 90 ? "success" : rate >= 60 ? "warning" : "danger"}
                  />
                  <MiniStat
                    label={t("dashboardFin.tenantsCount")}
                    value={String(tenantRows.length)}
                    tone="neutral"
                  />
                </div>
              );
            })()}
          </>
        )}
      </section>

      {/* —— Analyse —— */}
      <section className="space-y-3" aria-labelledby="dash-section-analysis">
        <DashboardSectionTitle id="dash-section-analysis">{t("dashboard.analysis")}</DashboardSectionTitle>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-52 w-full rounded-2xl" />
            <Skeleton className="h-28 w-full rounded-xl" />
          </div>
        ) : (
          <>
            <div className="card-surface overflow-hidden p-4">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 py-0.5 text-left md:hidden"
                onClick={() => setMobileChartOpen((o) => !o)}
                aria-expanded={mobileChartOpen}
                aria-controls="dash-chart-panel"
              >
                <span className="text-sm font-semibold text-foreground">{t("dashboard.periodEvolution")}</span>
                <ChevronDownIcon
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
                    mobileChartOpen && "rotate-180",
                  )}
                  aria-hidden
                />
              </button>
              <h3 className="mb-3 hidden text-sm font-semibold md:block">{t("dashboard.periodEvolution")}</h3>
              <p className="mb-2 hidden text-xs text-muted-foreground md:block">{t("dashboardFin.chartTitle")}</p>
              <div id="dash-chart-panel" className={cn("h-44 w-full", !mobileChartOpen && "hidden md:block")}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyChart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke="hsl(var(--muted-foreground))"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke="hsl(var(--muted-foreground))"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => {
                        if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
                        if (v >= 1000) return `${Math.round(v / 1000)}k`;
                        return `${v}`;
                      }}
                    />
                    <Tooltip
                      cursor={{ fill: "hsl(var(--muted) / 0.4)" }}
                      contentStyle={{
                        background: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: "0.5rem",
                        fontSize: "12px",
                      }}
                      formatter={(value: any) => formatMoney(Number(value), cur)}
                    />
                    <Bar
                      dataKey="collected"
                      name={t("dashboardFin.chart.collected")}
                      fill="hsl(var(--primary))"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {(() => {
              const insights = computeInsights({
                totalRevenue: totals.collected,
                totalExpenses: totals.expenses,
                latePaymentsCount: totals.lateTenants,
                unpaidAmount: totals.remaining,
              });
              const priority = { critical: 0, warning: 1, info: 2, success: 3 } as Record<string, number>;
              const top = [...insights].sort(
                (a, b) => (priority[a.level] ?? 9) - (priority[b.level] ?? 9),
              )[0];
              if (!top) return null;
              return <InsightsPanel currency={cur} insights={[top]} />;
            })()}

            <AdvancedInsights
              currency={cur}
              collected={totals.collected}
              expenses={totals.expenses}
              remaining={totals.remaining}
              lateTenants={totals.lateTenants}
              totalTenants={tenantRows.length}
            />

            <YoumbiaPartnerCard placement="dashboard" variant="default" />

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Link
                to="/finances"
                className="card-surface flex items-center justify-between p-3 text-sm font-medium transition hover:border-primary/30"
              >
                <span className="inline-flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-muted-foreground" /> {t("nav.finances")}
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />
              </Link>
              <Link
                to="/tenants"
                className="card-surface flex items-center justify-between p-3 text-sm font-medium transition hover:border-primary/30"
              >
                <span className="inline-flex items-center gap-2">
                  <Users className="h-4 w-4 text-muted-foreground" /> {t("dashboardFin.tenantsTitle")}
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />
              </Link>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function DashboardSectionTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="scroll-m-20 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </h2>
  );
}

function MiniStat({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "neutral" | "success" | "warning" | "danger";
}) {
  const toneClass =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning"
        : tone === "danger"
          ? "text-destructive"
          : "text-foreground";
  return (
    <div className="card-surface p-3">
      <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className={`mt-1 text-base font-bold tabular-nums ${toneClass}`}>{value}</div>
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  tone = "neutral",
  trend,
  trendInverse = false,
  hint,
}: {
  icon: any;
  label: string;
  value: string;
  tone?: "neutral" | "success" | "warning" | "danger";
  trend?: Trend;
  /** When true, "up" is bad (e.g. expenses) */
  trendInverse?: boolean;
  /** Short pedagogical hint shown under the value. */
  hint?: string;
}) {
  const { t } = useTranslation();
  const toneClass =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning"
        : tone === "danger"
          ? "text-destructive"
          : "text-foreground";

  const showTrend = trend && (trend.direction === "up" || trend.direction === "down");
  const trendGood =
    trend?.direction === "up" ? !trendInverse : trendInverse;
  const trendCls = trendGood ? "text-success" : "text-destructive";
  const arrow = trend?.direction === "up" ? "↑" : "↓";

  return (
    <div className="card-surface p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </div>
      <div className={`mt-1.5 text-xl font-bold ${toneClass}`}>{value}</div>
      {hint && (
        <div className="mt-1 text-[11px] text-muted-foreground">{hint}</div>
      )}
      {showTrend && (
        <div className={`mt-1 text-[11px] font-semibold ${trendCls}`}>
          {t("dashboardFin.trendVsPrev", { arrow, percent: String(trend!.percent) })}
        </div>
      )}
    </div>
  );
}

function StatusPill({ status, t }: { status: TenantSituation["status"]; t: any }) {
  const map: Record<string, { cls: string; key: string }> = {
    paid: { cls: "bg-success/15 text-success", key: "receipts.statusPaid" },
    paid_with_credit: { cls: "bg-success/15 text-success", key: "receipts.statusPaid" },
    partial: { cls: "bg-warning/15 text-warning", key: "receipts.statusPartial" },
    late: { cls: "bg-destructive/15 text-destructive", key: "receipts.statusLate" },
    upcoming: { cls: "bg-muted text-muted-foreground", key: "receipts.statusUpcoming" },
    noLease: { cls: "bg-muted text-muted-foreground", key: "receipts.noLease" },
  };
  const m = map[status] ?? map.upcoming;
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${m.cls}`}>
      {t(m.key)}
    </span>
  );
}
