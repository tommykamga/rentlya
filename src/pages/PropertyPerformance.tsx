import { useCallback, useEffect, useMemo, useState, type ComponentType } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import PageHeader from "@/components/PageHeader";
import { formatMoney, FALLBACK_UI_CURRENCY } from "@/lib/format";
import { computeFinancials } from "@/lib/financial-engine";
import { computePerformanceScore, gradeBadgeClass } from "@/lib/property-score";
import {
  computeLeaseLedger,
  computePaymentBreakdown,
  type LedgerLeaseInput,
  type LedgerPaymentInput,
} from "@/lib/finance/ledgerEngine";
import {
  TrendingUp, TrendingDown, Sparkles, ArrowUpRight, ArrowDownRight,
  AlertTriangle, Banknote, Receipt, Wallet, Lightbulb, User, CheckCircle2, Clock,
  Calendar, Percent, Wrench, Home,
} from "lucide-react";
import { PerformanceSkeleton } from "@/components/skeletons/PageSkeletons";
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis,
} from "recharts";
import { format, subMonths, startOfMonth, parseISO, differenceInDays } from "date-fns";
import YoumbiaPartnerCard from "@/components/partners/YoumbiaPartnerCard";

const VARIABLE_CATS = new Set(["maintenance", "cleaning", "utilities", "other"]);
const FIXED_CATS = new Set(["taxes", "insurance"]);

type PropertyRow = {
  id: string;
  name: string;
  rent: number | string | null;
  charges: number | string | null;
  currency: string | null;
  status?: string | null;
};

type TenantRow = {
  id: string;
  full_name: string | null;
  email?: string | null;
  phone?: string | null;
};

type LeaseRow = {
  id: string;
  status: string | null;
  start_date: string | null;
  end_date: string | null;
  tenant_id?: string | null;
  property_id?: string | null;
  currency?: string | null;
  tenants?: TenantRow | null;
};

type PaymentRow = {
  id: string;
  amount: number | string;
  currency: string | null;
  category: string | null;
  paid_on: string | null;
  period_start?: string | null;
  lease_id: string | null;
  property_id?: string | null;
};

type ExpenseRow = {
  id: string;
  amount: number | string;
  currency: string | null;
  category: string | null;
  spent_on: string | null;
  property_id?: string | null;
};

type PerformanceMonthRow = {
  key: string;
  label: string;
  income: number;
  expenses: number;
};

type IconLike = ComponentType<{ className?: string }>;

function toNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function toIsoDate(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function getMonthKey(date: Date): string {
  return format(date, "yyyy-MM");
}

function normalizeCurrency(value: unknown, fallback: string): string {
  return typeof value === "string" && value ? value : fallback;
}

function asLedgerPayments(rows: PaymentRow[]): LedgerPaymentInput[] {
  return rows.map((p) => ({
    amount: p.amount,
    paid_on: toIsoDate(p.paid_on),
    period_start: toIsoDate(p.period_start),
    category: typeof p.category === "string" ? p.category : null,
    lease_id: typeof p.lease_id === "string" ? p.lease_id : null,
  }));
}

function asLedgerLeaseInput(lease: LeaseRow): LedgerLeaseInput {
  return lease as unknown as LedgerLeaseInput;
}

export default function PropertyPerformance() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const [property, setProperty] = useState<PropertyRow | null>(null);
  const [leases, setLeases] = useState<LeaseRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!id || !currentEntity) return;
    const since = format(subMonths(new Date(), 12), "yyyy-MM-dd");
    const [{ data: prop }, { data: ls }, { data: pays }, { data: exps }] = await Promise.all([
      supabase.from("properties").select("*").eq("id", id).maybeSingle(),
      supabase
        .from("leases")
        .select("*, tenants(id, full_name, email, phone)")
        .eq("property_id", id)
        .order("start_date", { ascending: false }),
      supabase
        .from("payments")
        .select("*")
        .eq("entity_id", currentEntity.id)
        .eq("property_id", id)
        .gte("paid_on", since)
        .order("paid_on", { ascending: false }),
      supabase
        .from("expenses")
        .select("*")
        .eq("entity_id", currentEntity.id)
        .eq("property_id", id)
        .gte("spent_on", since)
        .order("spent_on", { ascending: false }),
    ]);
    setProperty((prop ?? null) as PropertyRow | null);
    setLeases((ls ?? []) as LeaseRow[]);
    setPayments((pays ?? []) as PaymentRow[]);
    setExpenses((exps ?? []) as ExpenseRow[]);
  }, [id, currentEntity]);

  useEffect(() => {
    if (!id || !currentEntity) return;
    let active = true;
    (async () => {
      setLoading(true);
      await load();
      if (!active) return;
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [id, currentEntity, load]);

  const activeLease = useMemo(() => leases.find((l) => l.status === "active") ?? leases[0], [leases]);

  // Time series — 12 months
  const series = useMemo(() => {
    const months: PerformanceMonthRow[] = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = startOfMonth(subMonths(now, i));
      months.push({ key: getMonthKey(d), label: format(d, "MMM"), income: 0, expenses: 0 });
    }
    const idx = new Map(months.map((m, i) => [m.key, i]));
    payments.forEach((p) => {
      const cat = (p.category ?? "rent") as string;
      if (cat !== "rent" && cat !== "aid") return; // recurring rental income only
      const i = idx.get((p.paid_on ?? "").slice(0, 7));
      if (i != null) months[i].income += toNumber(p.amount, 0);
    });
    expenses.forEach((e) => {
      const i = idx.get((e.spent_on ?? "").slice(0, 7));
      if (i != null) months[i].expenses += toNumber(e.amount, 0);
    });
    return months;
  }, [payments, expenses]);

  // Core metrics
  const metrics = useMemo(() => {
    if (!property) return null;
    return computeFinancials({
      rent: toNumber(property.rent, 0),
      charges: toNumber(property.charges, 0),
      expenses: expenses.map((e) => ({ amount: toNumber(e.amount, 0), spent_on: e.spent_on })),
      windowMonths: 12,
    });
  }, [property, expenses]);

  // ===== LedgerEngine V2 — REAL collected vs THEORETICAL expected =====
  // Aggregates the per-lease ledgers attached to this property over the
  // last 12 months. Aid is treated as a payment source (capped) so the
  // recovery rate is mathematically <= 100% and never inflated.
  const ledger = useMemo(() => {
    const today = new Date();
    const acc = {
      expectedTotal: 0,
      tenantPaid: 0,
      aidReceived: 0,
      cappedCollected: 0,
      remaining: 0,
      paymentRate: 0,
    };
    if (!property) return acc;
    for (const l of leases) {
      if (!l.start_date) continue;
      const leasePays = payments.filter((p) => !p.lease_id || p.lease_id === l.id);
      const ll = computeLeaseLedger(
        asLedgerLeaseInput(l),
        asLedgerPayments(leasePays),
        { today, currencyFallback: property.currency ?? undefined },
      );
      acc.expectedTotal += ll.expectedTotal;
      acc.tenantPaid += ll.tenantPaid;
      acc.aidReceived += ll.aidReceived;
      acc.cappedCollected += ll.cappedCollected;
      acc.remaining += ll.remaining;
    }
    acc.paymentRate = acc.expectedTotal > 0
      ? Math.min(1, acc.cappedCollected / acc.expectedTotal)
      : 0;
    return acc;
  }, [property, leases, payments]);

  // Recurring rental income (rent + aid only) over the same window — used in
  // the KPI grid so deposits/fees/seasonal payments don't pretend to be
  // recurring revenue.
  const rentalIncome12 = useMemo(
    () => computePaymentBreakdown(asLedgerPayments(payments)).rentalIncome,
    [payments],
  );

  // KPIs
  const kpis = useMemo(() => {
    const incomeYear = rentalIncome12;
    const expensesYear = series.reduce((s, m) => s + m.expenses, 0);

    // Occupancy: months with active lease over the last 12
    const now = new Date();
    let occupiedMonths = 0;
    for (let i = 0; i < 12; i++) {
      const monthStart = startOfMonth(subMonths(now, i));
      const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0);
      const occ = leases.some((l) => {
        const start = l.start_date ? parseISO(l.start_date) : null;
        const end = l.end_date ? parseISO(l.end_date) : null;
        if (!start) return false;
        return start <= monthEnd && (!end || end >= monthStart);
      });
      if (occ) occupiedMonths++;
    }
    const occupancyRate = (occupiedMonths / 12) * 100;

    // Late payments: months with active lease but no rent payment recorded
    let latePayments = 0;
    for (let i = 0; i < 12; i++) {
      const monthStart = startOfMonth(subMonths(now, i));
      const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0);
      const monthKey = format(monthStart, "yyyy-MM");
      const occ = leases.some((l) => {
        const start = l.start_date ? parseISO(l.start_date) : null;
        const end = l.end_date ? parseISO(l.end_date) : null;
        if (!start) return false;
        return start <= monthEnd && (!end || end >= monthStart);
      });
      if (!occ) continue;
      const paid = payments.some((p) => p.category === "rent" && (p.paid_on ?? "").startsWith(monthKey));
      if (!paid && i > 0) latePayments++; // exclude current month (still in progress)
    }

    return { incomeYear, expensesYear, occupancyRate, latePayments, occupiedMonths };
  }, [series, leases, payments, rentalIncome12]);

  // Financial breakdown
  const breakdown = useMemo(() => {
    if (!property) return null;
    const rent = toNumber(property.rent, 0);
    const fixedCharges = toNumber(property.charges, 0);

    const variableYear = expenses
      .filter((e) => VARIABLE_CATS.has(e.category))
      .reduce((s, e) => s + toNumber(e.amount, 0), 0);
    const fixedExtraYear = expenses
      .filter((e) => FIXED_CATS.has(e.category))
      .reduce((s, e) => s + toNumber(e.amount, 0), 0);

    const variableMonthly = variableYear / 12;
    const fixedExtraMonthly = fixedExtraYear / 12;
    const totalCharges = fixedCharges + variableMonthly + fixedExtraMonthly;
    const net = rent + fixedCharges - (fixedCharges + variableMonthly + fixedExtraMonthly);

    return {
      rent,
      fixedCharges,
      fixedExtraMonthly,
      variableMonthly,
      totalCharges,
      net: rent - variableMonthly - fixedExtraMonthly,
    };
  }, [property, expenses]);

  // Tenant payment status
  const tenantStatus = useMemo(() => {
    if (!activeLease) return null;
    const tenant = activeLease.tenants;
    const tenantPayments = payments
      .filter((p) => p.category === "rent" && p.lease_id === activeLease.id)
      .sort((a, b) => (b.paid_on ?? "").localeCompare(a.paid_on ?? ""));
    const lastPayment = tenantPayments[0] ?? null;
    const currentMonth = format(new Date(), "yyyy-MM");
    const paidThisMonth = tenantPayments.some((p) => (p.paid_on ?? "").startsWith(currentMonth));
    const daysSinceLast = lastPayment ? differenceInDays(new Date(), parseISO(lastPayment.paid_on)) : null;
    return { tenant, lastPayment, paidThisMonth, daysSinceLast };
  }, [activeLease, payments]);

  // Alerts
  const alerts = useMemo(() => {
    const out: { id: string; type: "warn" | "danger"; title: string; subtitle: string }[] = [];
    if (!metrics || !kpis) return out;
    if (kpis.latePayments > 0) {
      out.push({
        id: "late",
        type: "danger",
        title: t("perf.alertLate").replace("{n}", String(kpis.latePayments)),
        subtitle: t("perf.alertLateDesc"),
      });
    }
    if (metrics.profitability < 5 && metrics.monthlyIncome > 0) {
      out.push({
        id: "lowprof",
        type: "warn",
        title: t("perf.alertLowProf"),
        subtitle: `${metrics.profitability.toFixed(1)}%`,
      });
    }
    if (kpis.occupancyRate < 75) {
      out.push({
        id: "occ",
        type: "warn",
        title: t("perf.alertOcc"),
        subtitle: `${kpis.occupancyRate.toFixed(0)}%`,
      });
    }
    if (tenantStatus && !tenantStatus.paidThisMonth && tenantStatus.daysSinceLast != null && tenantStatus.daysSinceLast > 35) {
      out.push({
        id: "tenant-late",
        type: "danger",
        title: t("perf.alertTenantLate"),
        subtitle: `${tenantStatus.daysSinceLast} ${t("perf.daysAgo")}`,
      });
    }
    return out;
  }, [metrics, kpis, tenantStatus, t]);

  // Recommendations
  const recommendations = useMemo(() => {
    const recs: { id: string; icon: IconLike; title: string; desc: string }[] = [];
    if (!metrics || !breakdown || !kpis || !property) return recs;
    if (metrics.profitability < 15 && breakdown.variableMonthly > breakdown.rent * 0.15) {
      recs.push({
        id: "reduce-var",
        icon: Wrench,
        title: t("perf.recReduceVar"),
        desc: t("perf.recReduceVarDesc"),
      });
    }
    if (kpis.occupancyRate < 90) {
      recs.push({
        id: "improve-occ",
        icon: Calendar,
        title: t("perf.recOcc"),
        desc: t("perf.recOccDesc"),
      });
    }
    if (metrics.profitability >= 5 && metrics.profitability < 25 && property.rent > 0) {
      recs.push({
        id: "review-rent",
        icon: Percent,
        title: t("perf.recRent"),
        desc: t("perf.recRentDesc"),
      });
    }
    if (kpis.latePayments >= 2) {
      recs.push({
        id: "auto-reminders",
        icon: Sparkles,
        title: t("perf.recReminders"),
        desc: t("perf.recRemindersDesc"),
      });
    }
    if (recs.length === 0) {
      recs.push({
        id: "all-good",
        icon: CheckCircle2,
        title: t("perf.recAllGood"),
        desc: t("perf.recAllGoodDesc"),
      });
    }
    return recs.slice(0, 4);
  }, [metrics, breakdown, kpis, property, t]);

  if (loading) return <PerformanceSkeleton />;
  if (!property || !metrics || !kpis || !breakdown) {
    return <div className="p-6 text-center text-muted-foreground">{t("common.notFound")}</div>;
  }

  const cur = normalizeCurrency(property.currency, currentEntity?.currency ?? FALLBACK_UI_CURRENCY);
  const positive = metrics.netCashflow >= 0;
  const performance = computePerformanceScore({
    monthlyCashflow: metrics.netCashflow,
    profitability: metrics.profitability,
    occupancyRate: kpis.occupancyRate,
    latePayments: kpis.latePayments,
  });

  return (
    <div className="space-y-5 pb-24">
      <PageHeader title={t("perf.title")} subtitle={property.name} back />

      {/* HERO */}
      <section className="card-surface relative overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-primary/8 via-primary/3 to-transparent pointer-events-none" />
        <div className="relative p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted-foreground">
              <Sparkles className="h-3 w-3 text-primary" />
              {t("dashboardFin.cashflowNet")}
            </div>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${gradeBadgeClass(performance.grade)}`}>
              <span>{performance.grade}</span>
              <span className="opacity-70 font-semibold">· {performance.score}/100</span>
            </span>
          </div>

          <div className="mt-3 flex items-baseline gap-2">
            <span className={`text-4xl font-bold tracking-tight ${positive ? "text-success" : "text-destructive"}`}>
              {positive ? "+" : ""}{formatMoney(metrics.netCashflow, cur)}
            </span>
            <span className="text-xs text-muted-foreground">/ {t("perf.month")}</span>
          </div>

          <div className="mt-2 inline-flex items-center gap-1.5 text-xs">
            {positive ? <TrendingUp className="h-3.5 w-3.5 text-success" /> : <TrendingDown className="h-3.5 w-3.5 text-destructive" />}
            <span className="font-medium">
              {t("perf.profitability")} :{" "}
              <span className={positive ? "text-success" : "text-destructive"}>
                {metrics.profitability.toFixed(1)}%
              </span>
            </span>
          </div>
        </div>
      </section>

      {/* KPI GRID */}
      <section className="grid grid-cols-2 gap-3">
        <Kpi
          icon={ArrowUpRight}
          tone="success"
          label={t("perf.income12")}
          value={formatMoney(kpis.incomeYear, cur)}
        />
        <Kpi
          icon={ArrowDownRight}
          tone="destructive"
          label={t("perf.expenses12")}
          value={formatMoney(kpis.expensesYear, cur)}
        />
        <Kpi
          icon={Home}
          tone="primary"
          label={t("perf.occupancy")}
          value={`${kpis.occupancyRate.toFixed(0)}%`}
          sub={`${kpis.occupiedMonths}/12 ${t("perf.months")}`}
        />
        <Kpi
          icon={Clock}
          tone={kpis.latePayments > 0 ? "destructive" : "neutral"}
          label={t("perf.latePayments")}
          value={String(kpis.latePayments)}
          sub={t("perf.last12Months")}
        />
      </section>

      {/* THEORETICAL vs REAL — sourced from ledgerEngine V2.
          Makes it explicit that profitability/score (above) are based on the
          theoretical contractual rent, while the figures below reflect what
          was actually collected. Recovery rate is mathematically capped at
          100% and accounts for housing aid as a payment source. */}
      {ledger.expectedTotal > 0 && (
        <section className="card-surface p-5">
          <h2 className="mb-3 text-sm font-semibold">{t("perf.realVsTheo")}</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Kpi
              icon={Wallet}
              tone="neutral"
              label={t("perf.theoreticalIncome")}
              value={formatMoney(ledger.expectedTotal, cur)}
              sub={t("perf.last12Months")}
            />
            <Kpi
              icon={CheckCircle2}
              tone="success"
              label={t("perf.realCollected")}
              value={formatMoney(ledger.cappedCollected, cur)}
              sub={ledger.aidReceived > 0 ? `${t("finances.categories.aid")} : ${formatMoney(ledger.aidReceived, cur)}` : undefined}
            />
            <Kpi
              icon={AlertTriangle}
              tone={ledger.remaining > 0 ? "destructive" : "neutral"}
              label={t("perf.remaining")}
              value={formatMoney(ledger.remaining, cur)}
            />
            <Kpi
              icon={Percent}
              tone={ledger.paymentRate >= 0.9 ? "success" : ledger.paymentRate >= 0.6 ? "primary" : "destructive"}
              label={t("perf.recoveryRate")}
              value={`${Math.min(100, Math.round(ledger.paymentRate * 100))}%`}
              sub={t("perf.realBased")}
            />
          </div>
          <p className="mt-3 text-[11px] text-muted-foreground">
            {t("perf.scoreTheoreticalHint")}
          </p>
        </section>
      )}

      <section className="card-surface p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">{t("perf.trend")}</h2>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-success" />{t("finances.income")}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-destructive/70" />{t("finances.expenses")}</span>
          </div>
        </div>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="incFillP" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--success))" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="hsl(var(--success))" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="expFillP" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--destructive))" stopOpacity={0.2} />
                  <stop offset="100%" stopColor="hsl(var(--destructive))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
              <YAxis hide />
              <RTooltip
                contentStyle={{ background: "hsl(var(--background))", border: "1px solid hsl(var(--border))", borderRadius: 12, fontSize: 12 }}
                formatter={(v: unknown) => formatMoney(toNumber(v, 0), cur)}
              />
              <Area type="monotone" dataKey="income" stroke="hsl(var(--success))" strokeWidth={2} fill="url(#incFillP)" />
              <Area type="monotone" dataKey="expenses" stroke="hsl(var(--destructive))" strokeWidth={2} fill="url(#expFillP)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* ALERTS */}
      {alerts.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("perf.alerts")}</h2>
          <ul className="space-y-2">
            {alerts.map((a) => (
              <li
                key={a.id}
                className={`flex items-start gap-3 rounded-2xl border p-3 ${
                  a.type === "danger" ? "border-destructive/20 bg-destructive/5" : "border-warning/20 bg-warning/5"
                }`}
              >
                <AlertTriangle className={`mt-0.5 h-4 w-4 flex-shrink-0 ${a.type === "danger" ? "text-destructive" : "text-warning"}`} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{a.title}</div>
                  <div className="text-xs text-muted-foreground">{a.subtitle}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* FINANCIAL BREAKDOWN */}
      <section className="card-surface p-5">
        <h2 className="mb-3 text-sm font-semibold">{t("perf.breakdown")}</h2>
        <ul className="divide-y divide-border/60">
          <BreakdownRow label={t("perf.rent")} value={formatMoney(breakdown.rent, cur)} tone="success" />
          <BreakdownRow label={t("perf.fixedCharges")} value={formatMoney(breakdown.fixedCharges + breakdown.fixedExtraMonthly, cur)} sub={t("perf.fixedHint")} />
          <BreakdownRow label={t("perf.variableCharges")} value={formatMoney(breakdown.variableMonthly, cur)} sub={t("perf.variableHint")} />
        </ul>
        <div className="mt-3 flex items-center justify-between rounded-xl bg-primary-soft px-4 py-3">
          <span className="text-sm font-semibold text-primary">{t("perf.netResult")}</span>
          <span className={`text-base font-bold ${breakdown.net >= 0 ? "text-success" : "text-destructive"}`}>
            {breakdown.net >= 0 ? "+" : ""}{formatMoney(breakdown.net, cur)}
          </span>
        </div>
      </section>

      {/* TENANT */}
      {tenantStatus?.tenant && (
        <section className="card-surface p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <User className="h-4 w-4 text-primary" /> {t("perf.tenant")}
          </h2>
          <Link to={`/tenants/${tenantStatus.tenant.id}`} className="block rounded-xl border border-border/60 p-3 transition hover:bg-muted/30">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{tenantStatus.tenant.full_name}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {tenantStatus.lastPayment
                    ? `${t("perf.lastPayment")} : ${tenantStatus.lastPayment.paid_on} • ${formatMoney(tenantStatus.lastPayment.amount, tenantStatus.lastPayment.currency)}`
                    : t("perf.noPaymentYet")}
                </div>
              </div>
              <span
                className={`inline-flex flex-shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                  tenantStatus.paidThisMonth
                    ? "bg-success/10 text-success"
                    : "bg-warning/10 text-warning"
                }`}
              >
                {tenantStatus.paidThisMonth ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                {tenantStatus.paidThisMonth ? t("perf.upToDate") : t("perf.pending")}
              </span>
            </div>
          </Link>
        </section>
      )}

      {/* RECOMMENDATIONS */}
      <section className="card-surface p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Lightbulb className="h-4 w-4 text-primary" /> {t("perf.recommendations")}
        </h2>
        <ul className="space-y-2">
          {recommendations.map((r) => (
            <li key={r.id} className="flex items-start gap-3 rounded-xl border border-border/60 bg-background p-3">
              <div className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-primary-soft">
                <r.icon className="h-3.5 w-3.5 text-primary" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium">{r.title}</div>
                <div className="text-xs text-muted-foreground">{r.desc}</div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Partenaire YOUMBIA — sous les recommandations, jamais au-dessus du hero.
          Variant performance si score faible (< B) ou alerte performance, sinon equip. */}
      <YoumbiaPartnerCard
        placement="property_performance"
        variant={
          alerts.length > 0 ||
          (performance?.grade && !["A", "A+", "B"].includes(performance.grade))
            ? "performance"
            : "equip"
        }
      />

      {/* ACTIONS */}
      <section className="grid grid-cols-3 gap-2">
        <ActionTile icon={Banknote} label={t("finances.addPayment")} accent onClick={() => navigate("/finances")} />
        <ActionTile icon={Receipt} label={t("finances.addExpense")} onClick={() => navigate("/finances")} />
        <ActionTile icon={Wallet} label={t("finances.viewTx")} onClick={() => navigate("/finances")} />
      </section>
    </div>
  );
}

function Kpi({
  icon: Icon, tone, label, value, sub,
}: { icon: IconLike; tone: "success" | "destructive" | "primary" | "neutral"; label: string; value: string; sub?: string }) {
  const toneCls =
    tone === "success" ? "text-success bg-success/10"
    : tone === "destructive" ? "text-destructive bg-destructive/10"
    : tone === "primary" ? "text-primary bg-primary-soft"
    : "text-muted-foreground bg-muted";
  const valueCls =
    tone === "success" ? "text-success"
    : tone === "destructive" ? "text-destructive"
    : "text-foreground";
  return (
    <div className="card-surface p-4">
      <div className="flex items-center gap-2">
        <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${toneCls}`}>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      </div>
      <div className={`mt-2 text-lg font-bold ${valueCls}`}>{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

function BreakdownRow({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "success" }) {
  return (
    <li className="flex items-center justify-between py-3">
      <div>
        <div className="text-sm font-medium">{label}</div>
        {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
      </div>
      <div className={`text-sm font-bold ${tone === "success" ? "text-success" : "text-foreground"}`}>{value}</div>
    </li>
  );
}

function ActionTile({ icon: Icon, label, onClick, accent }: { icon: IconLike; label: string; onClick: () => void; accent?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`group flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 transition active:scale-[0.97] ${
        accent ? "border-primary/20 bg-primary-soft hover:bg-primary/10" : "card-surface hover:bg-muted/40"
      }`}
    >
      <Icon className={`h-5 w-5 ${accent ? "text-primary" : "text-foreground"}`} />
      <span className={`text-[11px] font-medium leading-tight text-center ${accent ? "text-primary" : "text-foreground"}`}>{label}</span>
    </button>
  );
}
