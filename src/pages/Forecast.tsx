import { useCallback, useEffect, useMemo, useState, type ComponentType } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import { formatMoney, FALLBACK_UI_CURRENCY } from "@/lib/format";
import { useTranslation } from "@/contexts/I18nContext";
import {
  Loader2,
  ShieldCheck,
  AlertTriangle,
  TrendingUp,
  Percent,
  Wallet,
  Info,
} from "lucide-react";
import { addMonths, format, startOfMonth, subMonths } from "date-fns";
import { fr as frLocale, enUS } from "date-fns/locale";
import { Link } from "react-router-dom";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import {
  computeLeaseLedger,
  type LedgerLeaseInput,
  type LedgerPaymentInput,
} from "@/lib/finance/ledgerEngine";
import { getMonthlyAmountAt, type RevisionLike } from "@/lib/rent-revision";
import {
  computeDebtInstallmentForMonth,
  type RepaymentPlan,
  type RepaymentAllocation,
} from "@/lib/repayment-plans";
import {
  Tooltip as UiTooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type RangeKey = "3m" | "6m" | "12m";
type Reliability = "reliable" | "average" | "risky";

type TenantRow = { id: string; full_name: string | null };

type PropertyRow = { id: string; name: string };

type LeaseRow = {
  id: string;
  tenant_id: string;
  property_id: string | null;
  start_date: string;
  end_date: string | null;
  rent: number | string | null;
  charges: number | string | null;
  due_day: number | string | null;
  frequency: string | null;
  status: string | null;
  currency: string | null;
  housing_aid_enabled: boolean | null;
  housing_aid_amount: number | string | null;
  housing_aid_payee: string | null;
  housing_aid_start_date: string | null;
  housing_aid_end_date: string | null;
};

type PaymentRow = {
  amount: number | string;
  paid_on: string | null;
  period_start: string | null;
  category: string | null;
  lease_id: string | null;
  tenant_id: string | null;
};

type RentRevisionRow = {
  lease_id: string;
  effective_date: string;
  new_rent: number | string | null;
  new_charges: number | string | null;
};

type ForecastMonthRow = {
  key: string;
  label: string;
  expected: number;
  secured: number;
  probable: number;
  atRisk: number;
  estimated: number;
};

type TFunc = (key: string, vars?: Record<string, unknown>) => string;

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

type TenantForecast = {
  tenantId: string;
  tenantName: string;
  propertyName: string;
  propertyId: string;
  currency: string;
  monthlyRent: number;
  monthlyAid: number;
  aidToLandlord: boolean;
  /** True if any explicit category="aid" payment exists in the history window. */
  aidTracked: boolean;
  score: number; // 0..100
  reliability: Reliability;
  expectedRate: number; // 0..1 of tenant share
  forecastTenant: number; // estimated tenant payment per month
  forecastAid: number; // aid per month — fully secured ONLY if not tracked
  forecastAidProbable: number; // tracked aid: probable (not auto-secured)
  riskAmount: number;
};

const RELIABILITY_RATE: Record<Reliability, number> = {
  reliable: 1.0,
  average: 0.8,
  risky: 0.45,
};
/** Tracked aid — treated as probable, not 100% secured. */
const TRACKED_AID_PROBABILITY = 0.85;

export default function Forecast() {
  const { currentEntity, loading: entLoading } = useEntity();
  const { t, lang } = useTranslation();
  const locale = lang === "fr" ? frLocale : enUS;

  const [range, setRange] = useState<RangeKey>("6m");
  const [propertyFilter, setPropertyFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);

  const [leases, setLeases] = useState<LeaseRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [tenantsMap, setTenantsMap] = useState<Map<string, string>>(new Map());
  const [properties, setProperties] = useState<PropertyRow[]>([]);
  const [revisionsByLease, setRevisionsByLease] = useState<Map<string, RevisionLike[]>>(new Map());
  const [plansByTenant, setPlansByTenant] = useState<Map<string, RepaymentPlan[]>>(new Map());
  const [allocationsByPlan, setAllocationsByPlan] = useState<Map<string, RepaymentAllocation[]>>(new Map());

  const load = useCallback(async () => {
    if (!currentEntity) return;
    setLoading(true);
    const eid = currentEntity.id;
    // History window for scoring: 12 months back
    const winStart = format(startOfMonth(subMonths(new Date(), 11)), "yyyy-MM-dd");
    const [le, pa, te, pr, rv, rpPlans, rpAllocs] = await Promise.all([
      supabase
        .from("leases")
        .select(
          "id, tenant_id, property_id, start_date, end_date, rent, charges, due_day, frequency, status, currency, housing_aid_enabled, housing_aid_amount, housing_aid_payee, housing_aid_start_date, housing_aid_end_date",
        )
        .eq("entity_id", eid)
        .eq("status", "active"),
      supabase
        .from("payments")
        .select("amount, paid_on, period_start, category, lease_id, tenant_id")
        .eq("entity_id", eid)
        .gte("paid_on", winStart),
      supabase.from("tenants").select("id, full_name").eq("entity_id", eid),
      supabase.from("properties").select("id, name").eq("entity_id", eid).neq("status", "archived"),
      supabase
        .from("rent_revisions")
        .select("lease_id, effective_date, new_rent, new_charges")
        .eq("entity_id", eid)
        .order("effective_date", { ascending: true }),
      supabase.from("repayment_plans").select("*").eq("entity_id", eid),
      supabase.from("repayment_allocations").select("*").eq("entity_id", eid),
    ]);
    setLeases((le.data ?? []) as LeaseRow[]);
    setPayments((pa.data ?? []) as PaymentRow[]);
    setTenantsMap(
      new Map(((te.data ?? []) as TenantRow[]).map((x) => [x.id, x.full_name ?? "—"])),
    );
    setProperties((pr.data ?? []) as PropertyRow[]);

    const revMap = new Map<string, RevisionLike[]>();
    for (const r of (rv.data ?? []) as RentRevisionRow[]) {
      const k = r.lease_id;
      if (!revMap.has(k)) revMap.set(k, []);
      revMap.get(k)!.push(r as unknown as RevisionLike);
    }
    setRevisionsByLease(revMap);

    const planMap = new Map<string, RepaymentPlan[]>();
    for (const p of (rpPlans.data ?? []) as RepaymentPlan[]) {
      const arr = planMap.get(p.tenant_id) ?? [];
      arr.push(p);
      planMap.set(p.tenant_id, arr);
    }
    setPlansByTenant(planMap);

    const allocMap = new Map<string, RepaymentAllocation[]>();
    for (const a of (rpAllocs.data ?? []) as RepaymentAllocation[]) {
      const arr = allocMap.get(a.plan_id) ?? [];
      arr.push(a);
      allocMap.set(a.plan_id, arr);
    }
    setAllocationsByPlan(allocMap);

    setLoading(false);
  }, [currentEntity]);

  useEffect(() => {
    void load();
  }, [load]);

  const months = range === "3m" ? 3 : range === "6m" ? 6 : 12;

  // Build forecast per tenant
  const tenants: TenantForecast[] = useMemo(() => {
    const paymentsByLease = new Map<string, PaymentRow[]>();
    for (const p of payments) {
      const k = p.lease_id ?? "_";
      if (!paymentsByLease.has(k)) paymentsByLease.set(k, []);
      paymentsByLease.get(k)!.push(p);
    }

    const propMap = new Map(properties.map((p) => [p.id, p.name]));
    const out: TenantForecast[] = [];

    // Filter active leases by property if needed
    const filtered = leases.filter(
      (l) => propertyFilter === "all" || l.property_id === propertyFilter,
    );

    // Group by tenant (one row per tenant; if multiple active leases, sum)
    const byTenant = new Map<string, LeaseRow[]>();
    for (const l of filtered) {
      if (!byTenant.has(l.tenant_id)) byTenant.set(l.tenant_id, []);
      byTenant.get(l.tenant_id)!.push(l);
    }

    for (const [tid, leaseList] of byTenant) {
      let monthlyRent = 0;
      let monthlyAid = 0;
      let aidToLandlord = false;
      let aidTracked = false;
      let propName = "";
      let propId = "";
      let leaseCurrency = currentEntity?.currency ?? FALLBACK_UI_CURRENCY;

      // Score: based on past months across all this tenant's leases
      let scoreAcc = 0;
      let scoreMonths = 0;

      const today = new Date();
      const scoreWindowStart = startOfMonth(subMonths(today, 11));
      const lastFullMonth = startOfMonth(subMonths(today, 1));

      for (const lease of leaseList) {
        propName = propMap.get(lease.property_id) ?? propName;
        propId = lease.property_id ?? propId;
        leaseCurrency = normalizeCurrency(lease.currency, leaseCurrency);

        const leaseRevs = revisionsByLease.get(lease.id) ?? null;

        // Future monthly amount uses next month
        const nextMonth = addMonths(startOfMonth(today), 1);
        monthlyRent += getMonthlyAmountAt(lease, nextMonth, leaseRevs);

        if (
          lease.housing_aid_enabled &&
          Number(lease.housing_aid_amount || 0) > 0
        ) {
          const aidAmt = Number(lease.housing_aid_amount);
          const aidStart = lease.housing_aid_start_date
            ? new Date(lease.housing_aid_start_date + "T00:00:00")
            : null;
          const aidEnd = lease.housing_aid_end_date
            ? new Date(lease.housing_aid_end_date + "T00:00:00")
            : null;
          const inRange =
            (!aidStart || nextMonth >= startOfMonth(aidStart)) &&
            (!aidEnd || nextMonth <= startOfMonth(aidEnd));
          if (inRange) {
            monthlyAid += aidAmt;
            if ((lease.housing_aid_payee ?? "landlord") === "landlord") {
              aidToLandlord = true;
            }
          }
        }

        // Detect tracked aid: any explicit category="aid" payment in window.
        const leasePays = paymentsByLease.get(lease.id) ?? [];
        if (leasePays.some((p) => (p.category ?? "rent") === "aid")) {
          aidTracked = true;
        }

        // Score from ledgerEngine — uses the same per-month statuses as the
        // rest of the app, so APL-covered months never count as "late".
        const ledger = computeLeaseLedger(asLedgerLeaseInput(lease), asLedgerPayments(leasePays), {
          today,
          revisions: leaseRevs,
        });
        for (const m of ledger.months) {
          const ms = new Date(m.periodStart + "T00:00:00");
          if (ms < scoreWindowStart || ms > lastFullMonth) continue;
          scoreMonths += 1;
          if (m.status === "paid") scoreAcc += 1;
          else if (m.status === "partial") scoreAcc += 0.4;
          else if (m.status === "late" || m.status === "unpaid") scoreAcc -= 0.5;
          // future: ignored
        }
      }

      // Score normalisation 0..100
      let score = 100;
      if (scoreMonths > 0) {
        const raw = scoreAcc / scoreMonths; // approx -0.5..1
        score = Math.round(Math.max(0, Math.min(1, (raw + 0.5) / 1.5)) * 100);
      }

      // Sprint 5 — Penalize score if active debt plan is behind schedule.
      const tenantPlans = plansByTenant.get(tid) ?? null;
      if (tenantPlans && tenantPlans.length > 0) {
        let scheduledToDate = 0;
        let repaidToDate = 0;
        const todayMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        for (const plan of tenantPlans) {
          if (plan.status !== "active") continue;
          const totalDebt = Number(plan.total_debt) || 0;
          const monthly = Number(plan.monthly_amount) || 0;
          if (totalDebt <= 0 || monthly <= 0) continue;
          const start = new Date(plan.start_date + "T00:00:00");
          if (isNaN(start.getTime())) continue;
          const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
          let cumulative = 0;
          while (cursor <= todayMonth && cumulative < totalDebt) {
            const inst = Math.min(monthly, totalDebt - cumulative);
            scheduledToDate += inst;
            cumulative += inst;
            cursor.setMonth(cursor.getMonth() + 1);
          }
          for (const a of allocationsByPlan.get(plan.id) ?? []) {
            repaidToDate += Number(a.amount) || 0;
          }
        }
        if (scheduledToDate > 0 && repaidToDate < scheduledToDate) {
          const ratio = repaidToDate / scheduledToDate; // 0..1
          const penalty = Math.round((1 - ratio) * 25);
          score = Math.max(0, score - penalty);
        }
      }

      const reliability: Reliability =
        score >= 80 ? "reliable" : score >= 50 ? "average" : "risky";
      const expectedRate = RELIABILITY_RATE[reliability];

      // Tenant share = rent - aid (if landlord receives aid)
      const tenantShare = aidToLandlord
        ? Math.max(0, monthlyRent - monthlyAid)
        : monthlyRent;

      const forecastTenant = Math.round(tenantShare * expectedRate);
      // Aid handling:
      //   - Not tracked + landlord-paid → presumed received → fully secured.
      //   - Tracked (explicit aid payments exist) → don't presume; treat as
      //     probable at TRACKED_AID_PROBABILITY.
      //   - Tenant-paid aid → not secured at all (informational).
      const forecastAid =
        aidToLandlord && !aidTracked ? monthlyAid : 0;
      const forecastAidProbable =
        aidToLandlord && aidTracked
          ? Math.round(monthlyAid * TRACKED_AID_PROBABILITY)
          : 0;
      const aidRisk =
        aidToLandlord && aidTracked
          ? Math.round(monthlyAid * (1 - TRACKED_AID_PROBABILITY))
          : 0;
      const riskAmount = Math.round(tenantShare * (1 - expectedRate)) + aidRisk;

      out.push({
        tenantId: tid,
        tenantName: tenantsMap.get(tid) ?? "—",
        propertyName: propName || "—",
        propertyId: propId,
        currency: leaseCurrency,
        monthlyRent,
        monthlyAid,
        aidToLandlord,
        aidTracked,
        score,
        reliability,
        expectedRate,
        forecastTenant,
        forecastAid,
        forecastAidProbable,
        riskAmount,
      });
    }

    return out.sort((a, b) => b.riskAmount - a.riskAmount);
  }, [leases, payments, tenantsMap, properties, propertyFilter, revisionsByLease, plansByTenant, allocationsByPlan, currentEntity?.currency]);

  // Build monthly forecast buckets
  const { monthly, totals, mixedCurrencyWarning } = useMemo(() => {
    const entityCur = currentEntity?.currency ?? FALLBACK_UI_CURRENCY;
    const buckets: ForecastMonthRow[] = [];
    for (let i = 0; i < months; i++) {
      const d = addMonths(startOfMonth(new Date()), i);
      buckets.push({
        key: getMonthKey(d),
        label: format(d, months > 6 ? "MMM" : "MMM yy", { locale }),
        expected: 0,
        secured: 0,
        probable: 0,
        atRisk: 0,
        estimated: 0,
      });
    }

    let nextExpected = 0;
    let nextSecured = 0;
    let nextProbable = 0;
    let nextRisk = 0;
    let nextEstimated = 0;
    let mixedCurrencyWarning = false;

    for (const tf of tenants) {
      // Multi-currency safety: skip leases not in the entity's display currency.
      if (tf.currency && tf.currency !== entityCur) {
        mixedCurrencyWarning = true;
        continue;
      }
      const tenantPlans = plansByTenant.get(tf.tenantId) ?? null;

      for (const b of buckets) {
        const monthStart = new Date(b.key + "-01T00:00:00");
        const myLeases = leases.filter(
          (l) =>
            l.tenant_id === tf.tenantId &&
            (propertyFilter === "all" || l.property_id === propertyFilter) &&
            ((l.currency ?? entityCur) === entityCur),
        );
        let monthRent = 0;
        let monthAid = 0;
        let aidLandlord = false;
        for (const lease of myLeases) {
          const ls = new Date(lease.start_date + "T00:00:00");
          const le = lease.end_date ? new Date(lease.end_date + "T00:00:00") : null;
          if (monthStart < startOfMonth(ls)) continue;
          if (le && monthStart > startOfMonth(le)) continue;
          monthRent += getMonthlyAmountAt(lease, monthStart, revisionsByLease.get(lease.id) ?? null);
          if (
            lease.housing_aid_enabled &&
            Number(lease.housing_aid_amount || 0) > 0
          ) {
            const aidAmt = Number(lease.housing_aid_amount);
            const aidStart = lease.housing_aid_start_date
              ? new Date(lease.housing_aid_start_date + "T00:00:00")
              : null;
            const aidEnd = lease.housing_aid_end_date
              ? new Date(lease.housing_aid_end_date + "T00:00:00")
              : null;
            const inRange =
              (!aidStart || monthStart >= startOfMonth(aidStart)) &&
              (!aidEnd || monthStart <= startOfMonth(aidEnd));
            if (inRange) {
              monthAid += aidAmt;
              if ((lease.housing_aid_payee ?? "landlord") === "landlord") {
                aidLandlord = true;
              }
            }
          }
        }
        const monthDebt = computeDebtInstallmentForMonth(tenantPlans, monthStart);

        if (monthRent <= 0 && monthDebt <= 0) continue;
        const tenantShare = aidLandlord ? Math.max(0, monthRent - monthAid) : monthRent;

        // Aid bucketization (mirrors per-tenant logic):
        //   - tracked aid → probable, not auto-secured
        //   - untracked landlord aid → secured
        const aidSecured = aidLandlord && !tf.aidTracked ? monthAid : 0;
        const aidProbable =
          aidLandlord && tf.aidTracked
            ? Math.round(monthAid * TRACKED_AID_PROBABILITY)
            : 0;
        const aidRisk =
          aidLandlord && tf.aidTracked
            ? Math.round(monthAid * (1 - TRACKED_AID_PROBABILITY))
            : 0;

        const tenantSharePlusDebt = tenantShare + monthDebt;
        const tenantSecured = Math.round(tenantSharePlusDebt * tf.expectedRate);
        const tenantRisk = Math.round(tenantSharePlusDebt * (1 - tf.expectedRate));

        b.expected += monthRent + monthDebt;
        b.secured += aidSecured + tenantSecured;
        b.probable += aidProbable;
        b.atRisk += tenantRisk + aidRisk;
        // estimated cashflow = secured + probable (best-case realistic)
        b.estimated += aidSecured + aidProbable + tenantSecured;
        // Cap each bucket at expected (never > 100%)
        if (b.estimated > b.expected) b.estimated = b.expected;
        if (b.secured > b.expected) b.secured = b.expected;
      }
    }

    if (buckets.length > 0) {
      const first = buckets[0];
      nextExpected = first.expected;
      nextSecured = first.secured;
      nextProbable = first.probable;
      nextRisk = first.atRisk;
      nextEstimated = first.estimated;
    }

    const riskRate =
      nextExpected > 0 ? Math.min(100, Math.round((nextRisk / nextExpected) * 100)) : 0;

    return {
      monthly: buckets,
      totals: {
        nextExpected,
        nextSecured,
        nextProbable,
        nextRisk,
        nextEstimated,
        riskRate,
      },
      mixedCurrencyWarning,
    };
  }, [tenants, leases, propertyFilter, months, locale, revisionsByLease, plansByTenant, currentEntity?.currency]);

  if (entLoading)
    return <Loader2 className="mx-auto mt-12 h-6 w-6 animate-spin text-primary" />;
  if (!currentEntity) return null;
  const cur = currentEntity.currency;

  // Alerts
  const alerts: { tone: "danger" | "warning" | "info"; text: string }[] = [];
  if (totals.nextRisk > 0) {
    alerts.push({
      tone: "danger",
      text: t("forecast.alertRiskNext", {
        amount: formatMoney(totals.nextRisk, cur),
      }),
    });
  }
  const riskyTenants = tenants.filter((t) => t.reliability === "risky");
  if (riskyTenants.length > 0) {
    alerts.push({
      tone: "warning",
      text: t("forecast.alertRiskyTenants", { count: riskyTenants.length }),
    });
  }
  const aidUnsec = tenants.filter(
    (t) => t.monthlyAid > 0 && !t.aidToLandlord,
  );
  if (aidUnsec.length > 0) {
    alerts.push({
      tone: "warning",
      text: t("forecast.alertAidUnsecured", { count: aidUnsec.length }),
    });
  }
  const aidTrackedTenants = tenants.filter((t) => t.aidTracked && t.aidToLandlord);
  if (aidTrackedTenants.length > 0) {
    alerts.push({
      tone: "info",
      text: `${aidTrackedTenants.length} ${aidTrackedTenants.length > 1 ? "locataires avec APL trackée" : "locataire avec APL trackée"} : aide considérée comme probable, pas garantie.`,
    });
  }
  if (mixedCurrencyWarning) {
    alerts.push({
      tone: "warning",
      text: `Certains baux dans une autre devise sont exclus de la prévision (devise affichée : ${cur}).`,
    });
  }

  return (
    <TooltipProvider>
      <div className="space-y-5 pb-6">
        <PageHeader
          title={t("forecast.title")}
          subtitle={t("forecast.subtitle")}
        />

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {(["3m", "6m", "12m"] as RangeKey[]).map((k) => (
            <button
              key={k}
              onClick={() => setRange(k)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                range === k
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-muted text-muted-foreground hover:bg-muted/70"
              }`}
            >
              {t(`forecast.range.${k}`)}
            </button>
          ))}
          <div className="ml-auto w-44">
            <Select value={propertyFilter} onValueChange={setPropertyFilter}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("forecast.allProperties")}</SelectItem>
                {properties.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {loading ? (
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
        ) : (
          <>
            {/* Hero KPI */}
            <div className="card-surface overflow-hidden bg-gradient-primary p-5 text-primary-foreground shadow-elevated">
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider opacity-80">
                {t("forecast.estimatedCashflow")}
                <UiTooltip>
                  <TooltipTrigger>
                    <Info className="h-3 w-3 opacity-80" />
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    <p className="max-w-xs text-xs">{t("forecast.tooltipEstimate")}</p>
                  </TooltipContent>
                </UiTooltip>
              </div>
              <div className="mt-1 text-3xl font-bold">
                {formatMoney(totals.nextEstimated, cur)}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1 opacity-90">
                  <ShieldCheck className="h-3.5 w-3.5" />{" "}
                  {formatMoney(totals.nextSecured, cur)}
                </span>
                <span className="inline-flex items-center gap-1 opacity-90">
                  <AlertTriangle className="h-3.5 w-3.5" />{" "}
                  {formatMoney(totals.nextRisk, cur)}
                </span>
                <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold backdrop-blur">
                  <Percent className="h-3 w-3" /> {totals.riskRate}% {t("forecast.risk")}
                </span>
              </div>
            </div>

            {/* KPI cards */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat
                icon={Wallet}
                label={t("forecast.kpiExpected")}
                value={formatMoney(totals.nextExpected, cur)}
                tone="neutral"
              />
              <Stat
                icon={ShieldCheck}
                label={t("forecast.kpiSecured")}
                value={formatMoney(totals.nextSecured, cur)}
                tone="success"
              />
              <Stat
                icon={AlertTriangle}
                label={t("forecast.kpiAtRisk")}
                value={formatMoney(totals.nextRisk, cur)}
                tone={totals.nextRisk > 0 ? "danger" : "success"}
              />
              <Stat
                icon={TrendingUp}
                label={t("forecast.kpiEstimated")}
                value={formatMoney(totals.nextEstimated, cur)}
                tone="success"
              />
            </div>

            {/* Stacked chart */}
            <section className="card-surface p-4">
              <h2 className="mb-3 text-sm font-semibold">{t("forecast.chartTitle")}</h2>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthly} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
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
                      formatter={(value: unknown) => formatMoney(toNumber(value, 0), cur)}
                    />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                    <Bar
                      dataKey="secured"
                      name={t("forecast.chart.secured")}
                      stackId="a"
                      fill="hsl(var(--success))"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="probable"
                      name="Probable"
                      stackId="a"
                      fill="hsl(var(--warning))"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="atRisk"
                      name={t("forecast.chart.atRisk")}
                      stackId="a"
                      fill="hsl(var(--destructive))"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Monthly table */}
            <section className="card-surface overflow-hidden">
              <div className="border-b border-border/60 p-4">
                <h2 className="text-sm font-semibold">{t("forecast.monthlyTable")}</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">{t("forecast.col.month")}</th>
                      <th className="px-3 py-2 text-right font-medium">{t("forecast.col.expected")}</th>
                      <th className="px-3 py-2 text-right font-medium">{t("forecast.col.estimated")}</th>
                      <th className="px-3 py-2 text-right font-medium">{t("forecast.col.atRisk")}</th>
                      <th className="px-3 py-2 text-right font-medium">{t("forecast.col.realCash")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthly.map((m) => (
                      <tr key={m.key} className="border-t border-border/40 hover:bg-muted/20">
                        <td className="px-3 py-2 font-medium capitalize">{m.label}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatMoney(m.expected, cur)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-success">{formatMoney(m.secured, cur)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-destructive">{formatMoney(m.atRisk, cur)}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold">{formatMoney(m.estimated, cur)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Tenant forecast table */}
            <section className="card-surface overflow-hidden">
              <div className="border-b border-border/60 p-4">
                <h2 className="text-sm font-semibold">{t("forecast.tenantsTable")}</h2>
              </div>
              {tenants.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  {t("forecast.noTenants")}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">{t("forecast.col.tenant")}</th>
                        <th className="px-3 py-2 text-right font-medium">{t("forecast.col.rent")}</th>
                        <th className="px-3 py-2 text-center font-medium">{t("forecast.col.score")}</th>
                        <th className="px-3 py-2 text-right font-medium">{t("forecast.col.forecastPay")}</th>
                        <th className="px-3 py-2 text-right font-medium">{t("forecast.col.risk")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tenants.map((tf) => (
                        <tr key={tf.tenantId} className="border-t border-border/40 hover:bg-muted/20">
                          <td className="px-3 py-2">
                            <Link to={`/tenants/${tf.tenantId}`} className="font-medium hover:text-primary">
                              {tf.tenantName}
                            </Link>
                            <div className="text-[11px] text-muted-foreground">{tf.propertyName}</div>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatMoney(tf.monthlyRent, cur)}</td>
                          <td className="px-3 py-2 text-center">
                            <ScorePill reliability={tf.reliability} score={tf.score} t={t} />
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatMoney(tf.forecastTenant + tf.forecastAid, cur)}
                          </td>
                          <td
                            className={`px-3 py-2 text-right tabular-nums font-semibold ${
                              tf.riskAmount > 0 ? "text-destructive" : "text-muted-foreground"
                            }`}
                          >
                            {formatMoney(tf.riskAmount, cur)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Alerts */}
            <section>
              <h2 className="mb-2 text-sm font-semibold text-muted-foreground">
                {t("forecast.alertsTitle")}
              </h2>
              {alerts.length === 0 ? (
                <div className="card-surface flex items-center gap-3 p-4 text-sm text-muted-foreground">
                  <ShieldCheck className="h-5 w-5 text-success" />
                  {t("forecast.allClear")}
                </div>
              ) : (
                <ul className="card-surface divide-y divide-border/60">
                  {alerts.map((a, i) => (
                    <li key={i} className="flex items-center gap-3 p-4 text-sm">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          a.tone === "danger"
                            ? "bg-destructive"
                            : a.tone === "warning"
                              ? "bg-warning"
                              : "bg-primary"
                        }`}
                      />
                      <span className="flex-1">{a.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </TooltipProvider>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  tone = "neutral",
}: {
  icon: ComponentType<{ className?: string }>;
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
    <div className="card-surface p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </div>
      <div className={`mt-1.5 text-xl font-bold ${toneClass}`}>{value}</div>
    </div>
  );
}

function ScorePill({
  reliability,
  score,
  t,
}: {
  reliability: Reliability;
  score: number;
  t: TFunc;
}) {
  const map: Record<Reliability, { cls: string; key: string }> = {
    reliable: { cls: "bg-success/15 text-success", key: "forecast.reliable" },
    average: { cls: "bg-warning/15 text-warning", key: "forecast.average" },
    risky: { cls: "bg-destructive/15 text-destructive", key: "forecast.risky" },
  };
  const m = map[reliability];
  return (
    <UiTooltip>
      <TooltipTrigger asChild>
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${m.cls}`}>
          {t(m.key)} · {score}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <p className="text-xs">{t("forecast.tooltipScore")}</p>
      </TooltipContent>
    </UiTooltip>
  );
}
