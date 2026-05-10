import { useCallback, useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney, CURRENCIES, FALLBACK_UI_CURRENCY } from "@/lib/format";
import {
  Wallet, Download, Plus, TrendingUp, TrendingDown,
  ArrowUpRight, ArrowDownRight, AlertTriangle, Sparkles, Receipt, Banknote,
  History, LayoutGrid,
} from "lucide-react";
import { toast } from "sonner";
import { format, subMonths, startOfMonth, isAfter } from "date-fns";
import type { currency_code, expense_category, payment_category } from "@/types/db";
import { track } from "@/lib/analytics/track";
import { toAmountBucket } from "@/lib/analytics/buckets";
import { useTranslation } from "@/contexts/I18nContext";
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis,
} from "recharts";
import { ListBlockSkeleton } from "@/components/skeletons/PageSkeletons";
import { computeFinancials } from "@/lib/financial-engine";
import { computePerformanceScore, gradeBadgeClass } from "@/lib/property-score";
import {
  computePaymentBreakdown,
  type LedgerPaymentInput,
  type PaymentBreakdown,
} from "@/lib/finance/ledgerEngine";

type PropertyRow = {
  id: string;
  name: string;
  rent: number | string | null;
  charges: number | string | null;
  currency: string | null;
  status: string | null;
};

type PaymentRow = {
  id: string;
  entity_id: string;
  tenant_id: string | null;
  lease_id: string | null;
  property_id: string | null;
  amount: number | string;
  currency: string | null;
  category: string | null;
  paid_on: string | null;
  period_start: string | null;
  note: string | null;
  properties?: { name?: string | null } | null;
};

type ExpenseRow = {
  id: string;
  entity_id: string;
  property_id: string | null;
  amount: number | string;
  currency: string | null;
  category: string | null;
  spent_on: string | null;
  note: string | null;
  properties?: { name?: string | null } | null;
};

type FormState = {
  amount: string;
  currency: string;
  date: string;
  category: string;
  property_id: string;
  note: string;
};

type PaymentInsertPayload = {
  entity_id: string;
  amount: number;
  currency: currency_code;
  property_id: string | null;
  note: string | null;
  paid_on: string;
  category: payment_category;
};

type ExpenseInsertPayload = {
  entity_id: string;
  amount: number;
  currency: currency_code;
  property_id: string | null;
  note: string | null;
  spent_on: string;
  category: expense_category;
};

function toNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function normalizeCurrency(value: unknown, fallback: string): string {
  if (typeof value === "string" && value) return value;
  return fallback;
}

function normalizeIncomeCategory(value: unknown): payment_category {
  const v = typeof value === "string" ? value : "";
  if (v === "rent" || v === "aid" || v === "deposit" || v === "fees" || v === "seasonal" || v === "other") {
    return v as payment_category;
  }
  return "rent" as payment_category;
}

function normalizeExpenseCategory(value: unknown): expense_category {
  const v = typeof value === "string" ? value : "";
  if (v === "maintenance" || v === "taxes" || v === "insurance" || v === "utilities" || v === "cleaning" || v === "other") {
    return v as expense_category;
  }
  return "maintenance" as expense_category;
}

function asLedgerPayments(rows: PaymentRow[]): LedgerPaymentInput[] {
  return rows.map((p) => ({
    amount: p.amount,
    paid_on: p.paid_on ?? null,
    period_start: p.period_start ?? null,
    category: p.category ?? null,
    lease_id: p.lease_id ?? null,
  }));
}

export default function Finances() {
  const { activeEntity } = useEntity();
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<"income" | "expenses">("income");
  const [pays, setPays] = useState<PaymentRow[]>([]);
  const [exps, setExps] = useState<ExpenseRow[]>([]);
  const [props, setProps] = useState<PropertyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const [currencyView, setCurrencyView] = useState<string>(() => "");
  const [form, setForm] = useState<FormState>(() => ({
    amount: "",
    currency: activeEntity?.currency ?? FALLBACK_UI_CURRENCY,
    date: format(new Date(), "yyyy-MM-dd"),
    category: "rent",
    property_id: "",
    note: "",
  }));

  const load = useCallback(async () => {
    if (!activeEntity) return;
    setLoading(true);
    const [{ data: p }, { data: e }, { data: pr }] = await Promise.all([
      supabase.from("payments").select("*, properties(name)").eq("entity_id", activeEntity.id).order("paid_on", { ascending: false }),
      supabase.from("expenses").select("*, properties(name)").eq("entity_id", activeEntity.id).order("spent_on", { ascending: false }),
      supabase.from("properties").select("id,name,rent,charges,currency,status").eq("entity_id", activeEntity.id),
    ]);
    setPays((p ?? []) as PaymentRow[]);
    setExps((e ?? []) as ExpenseRow[]);
    setProps((pr ?? []) as PropertyRow[]);
    setLoading(false);
  }, [activeEntity]);

  useEffect(() => {
    void load();
  }, [load]);

  // Currency view: NEVER aggregate cross-currency silently.
  // If the entity contains multiple currencies, we render KPIs/series for the
  // selected currency only (user-controlled), while still showing the full
  // per-currency breakdown tiles below.
  useEffect(() => {
    if (!activeEntity) return;
    const preferred = activeEntity.currency ?? FALLBACK_UI_CURRENCY;
    setCurrencyView(preferred);
  }, [activeEntity?.id]);

  const availableCurrencies = useMemo(() => {
    const set = new Set<string>();
    for (const p of pays) set.add((p.currency ?? activeEntity?.currency ?? FALLBACK_UI_CURRENCY) as string);
    for (const e of exps) set.add((e.currency ?? activeEntity?.currency ?? FALLBACK_UI_CURRENCY) as string);
    return Array.from(set.values()).sort();
  }, [pays, exps, activeEntity?.currency]);

  useEffect(() => {
    if (availableCurrencies.length === 0) return;
    if (!availableCurrencies.includes(currencyView)) {
      setCurrencyView(activeEntity?.currency ?? availableCurrencies[0]);
    }
  }, [availableCurrencies, currencyView, activeEntity?.currency]);

  const paysView = useMemo(
    () =>
      pays.filter(
        (p) => ((p.currency ?? activeEntity?.currency ?? FALLBACK_UI_CURRENCY) as string) === currencyView,
      ),
    [pays, currencyView, activeEntity?.currency],
  );
  const expsView = useMemo(
    () =>
      exps.filter(
        (e) => ((e.currency ?? activeEntity?.currency ?? FALLBACK_UI_CURRENCY) as string) === currencyView,
      ),
    [exps, currencyView, activeEntity?.currency],
  );

  useEffect(() => {
    setForm((f) => ({ ...f, category: tab === "income" ? "rent" : "maintenance" }));
  }, [tab]);

  useEffect(() => {
    if (!activeEntity) return;
    setForm((f) => ({ ...f, currency: activeEntity.currency ?? FALLBACK_UI_CURRENCY }));
  }, [activeEntity?.id]);

  useEffect(() => {
    const shouldOpenPayment = searchParams.get("type") === "income" && searchParams.has("amount");
    if (!shouldOpenPayment) return;
    setTab("income");
    setForm((f) => ({
      ...f,
      amount: searchParams.get("amount") ?? "",
      currency: searchParams.get("currency") ?? activeEntity?.currency ?? f.currency ?? FALLBACK_UI_CURRENCY,
      property_id: searchParams.get("propertyId") ?? "",
      date: format(new Date(), "yyyy-MM-dd"),
      category: "rent",
    }));
    setOpen(true);
    setSearchParams({}, { replace: true });
  }, [activeEntity?.currency, searchParams, setSearchParams]);

  const save = async () => {
    if (!activeEntity || !form.amount) return toast.error(t("finances.amountReq"));
    const currency = normalizeCurrency(form.currency, activeEntity.currency ?? FALLBACK_UI_CURRENCY) as currency_code;
    const amount = toNumber(form.amount, 0);
    const base = {
      entity_id: activeEntity.id,
      amount,
      currency,
      property_id: nullableString(form.property_id),
      note: nullableString(form.note),
    };
    let error;
    if (tab === "income") {
      const payload: PaymentInsertPayload = {
        ...base,
        paid_on: form.date,
        category: normalizeIncomeCategory(form.category),
      };
      ({ error } = await supabase.from("payments").insert({
        ...payload,
      }));
    } else {
      const payload: ExpenseInsertPayload = {
        ...base,
        spent_on: form.date,
        category: normalizeExpenseCategory(form.category),
      };
      ({ error } = await supabase.from("expenses").insert({
        ...payload,
      }));
    }
    if (error) return toast.error(error.message);
    if (tab === "income") {
      void track("payment.recorded", {
        payment_source: "finances_income",
        payment_category: normalizeIncomeCategory(form.category),
        amount_bucket: toAmountBucket(amount),
        currency,
        is_partial: false,
      });
    }
    toast.success(t("common.saved")); setOpen(false); load();
    setForm({
      amount: "",
      currency: form.currency,
      date: format(new Date(), "yyyy-MM-dd"),
      category: tab === "income" ? "rent" : "maintenance",
      property_id: "",
      note: "",
    });
  };

  // ===== LedgerEngine V2 — categorized payment breakdown =====
  // The naive sum (Σ payments.amount) is replaced by computePaymentBreakdown,
  // which separates rent / aid / deposit / fees / debt / other. Only rent + aid
  // count as recurring rental income.
  // Multi-currency safe: we keep a per-currency map (no FX conversion).
  const breakdownByCurrency = useMemo(() => {
    const map = new Map<string, PaymentBreakdown>();
    const groups = new Map<string, PaymentRow[]>();
    for (const p of pays) {
      const c = (p.currency ?? activeEntity?.currency ?? FALLBACK_UI_CURRENCY) as string;
      if (!groups.has(c)) groups.set(c, []);
      groups.get(c)!.push(p);
    }
    for (const [c, list] of groups) {
      map.set(c, computePaymentBreakdown(asLedgerPayments(list)));
    }
    return map;
  }, [pays, activeEntity?.currency]);

  // Headline totals for the selected currency view ONLY (never mixed).
  const totals = useMemo(() => {
    const b = computePaymentBreakdown(asLedgerPayments(paysView));
    const out = expsView.reduce((s, p) => s + toNumber(p.amount, 0), 0);
    return { inc: b.rentalIncome, out };
  }, [paysView, expsView]);

  // 12-month series for chart + projection.
  // Income series uses ONLY rent + aid so the curve reflects real rental
  // performance and is not spiked by one-off deposits or fees.
  const series = useMemo(() => {
    const months: { key: string; label: string; income: number; expenses: number }[] = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = startOfMonth(subMonths(now, i));
      months.push({
        key: format(d, "yyyy-MM"),
        label: format(d, "MMM"),
        income: 0,
        expenses: 0,
      });
    }
    const idx = new Map(months.map((m, i) => [m.key, i]));
    paysView.forEach((p) => {
      const cat = (p.category ?? "rent") as string;
      // Only recurring rental sources contribute to the trend curve.
      if (cat !== "rent" && cat !== "aid") return;
      const k = (p.paid_on ?? "").slice(0, 7);
      const i = idx.get(k);
      if (i != null) months[i].income += toNumber(p.amount, 0);
    });
    expsView.forEach((e) => {
      const k = (e.spent_on ?? "").slice(0, 7);
      const i = idx.get(k);
      if (i != null) months[i].expenses += toNumber(e.amount, 0);
    });
    return months;
  }, [paysView, expsView]);

  // Period totals (current month vs full year)
  const periodMetrics = useMemo(() => {
    if (period === "monthly") {
      const last = series[series.length - 1] ?? { income: 0, expenses: 0 };
      return { income: last.income, expenses: last.expenses, net: last.income - last.expenses, label: t("finances.thisMonth") };
    }
    const inc = series.reduce((s, m) => s + m.income, 0);
    const out = series.reduce((s, m) => s + m.expenses, 0);
    return { income: inc, expenses: out, net: inc - out, label: t("finances.last12") };
  }, [period, series, t]);

  // 12-month projection: avg of last 3 months extrapolated
  const projection = useMemo(() => {
    const recent = series.slice(-3);
    const avgInc = recent.reduce((s, m) => s + m.income, 0) / Math.max(recent.length, 1);
    const avgExp = recent.reduce((s, m) => s + m.expenses, 0) / Math.max(recent.length, 1);
    return { income: avgInc * 12, expenses: avgExp * 12, net: (avgInc - avgExp) * 12 };
  }, [series]);

  // Property breakdown
  const propertyBreakdown = useMemo(() => {
    const since = subMonths(new Date(), 12);
    const currentMonthKey = format(new Date(), "yyyy-MM");
    return props.map((p) => {
      const propExps = exps
        .filter((e) => e.property_id === p.id && isAfter(new Date(e.spent_on), since))
        .map((e) => ({ amount: toNumber(e.amount, 0), spent_on: e.spent_on }));
      const m = computeFinancials({
        rent: toNumber(p.rent, 0),
        charges: toNumber(p.charges, 0),
        expenses: propExps,
        windowMonths: 12,
      });

      // Occupancy & late payments proxies (lease data not loaded on this screen)
      const propPays = paysView.filter((py) => py.property_id === p.id && py.category === "rent");
      const monthsWithPayment = new Set<string>();
      propPays.forEach((py) => {
        const k = (py.paid_on ?? "").slice(0, 7);
        if (k) monthsWithPayment.add(k);
      });
      let paidMonths12 = 0;
      let lateMonths = 0;
      for (let i = 0; i < 12; i++) {
        const key = format(subMonths(new Date(), i), "yyyy-MM");
        const paid = monthsWithPayment.has(key);
        if (paid) paidMonths12++;
        // count late only for past months on properties expected to bring rent
        if (i > 0 && toNumber(p.rent, 0) > 0 && p.status === "occupied" && !paid) lateMonths++;
      }
      const occupancyRate = p.status === "occupied"
        ? Math.max((paidMonths12 / 12) * 100, 100) // currently occupied → at least 100%
        : (paidMonths12 / 12) * 100;
      const occupancyClamped = Math.min(occupancyRate, 100);

      const perf = computePerformanceScore({
        monthlyCashflow: m.netCashflow,
        profitability: m.profitability,
        occupancyRate: occupancyClamped,
        latePayments: lateMonths,
      });

      return { id: p.id, name: p.name, currency: p.currency, ...m, perf };
    })
      // Only keep properties of the selected currency to avoid cross-currency ranking.
      .filter((p) => (p.currency ?? activeEntity?.currency ?? FALLBACK_UI_CURRENCY) === currencyView)
      .sort((a, b) => b.netCashflow - a.netCashflow);
  }, [props, exps, paysView, currencyView, activeEntity?.currency]);

  // Alerts: low profitability or no income recorded for active props
  const alerts = useMemo(() => {
    const list: { id: string; type: "warn" | "danger"; title: string; subtitle: string }[] = [];
    propertyBreakdown.forEach((p) => {
      if (p.monthlyIncome > 0 && p.profitability < 5) {
        list.push({
          id: `${p.id}-prof`,
          type: "warn",
          title: t("finances.alertLowProf").replace("{name}", p.name),
          subtitle: `${p.profitability.toFixed(1)}%`,
        });
      }
    });
    // late payments: properties with rent > 0 but no payment in current month
    const currentMonthKey = format(new Date(), "yyyy-MM");
    const paidThisMonth = new Set(
      paysView.filter((p) => p.paid_on?.startsWith(currentMonthKey) && p.category === "rent").map((p) => p.property_id),
    );
    props.forEach((p) => {
      if (Number(p.rent) > 0 && p.status === "occupied" && !paidThisMonth.has(p.id)) {
        list.push({
          id: `${p.id}-late`,
          type: "danger",
          title: t("finances.alertLate").replace("{name}", p.name),
          subtitle: t("finances.noRentMonth"),
        });
      }
    });
    return list.slice(0, 4);
  }, [propertyBreakdown, paysView, props, t]);

  const exportCsv = () => {
    const rows = tab === "income"
      ? pays.map((p) => ({ date: p.paid_on, category: p.category, property: p.properties?.name ?? "", amount: p.amount, currency: p.currency, note: p.note ?? "" }))
      : exps.map((p) => ({ date: p.spent_on, category: p.category, property: p.properties?.name ?? "", amount: p.amount, currency: p.currency, note: p.note ?? "" }));
    if (rows.length === 0) return toast.error(t("finances.nothingExport"));
    const headers = Object.keys(rows[0]);
    const csv = [
      headers.join(","),
      ...rows.map((r) =>
        headers
          .map((h) => `"${String((r as Record<string, unknown>)[h] ?? "").replace(/"/g, '""')}"`)
          .join(","),
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `${tab}-${format(new Date(),"yyyyMMdd")}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const list = tab === "income" ? paysView : expsView;
  const dateField = tab === "income" ? "paid_on" : "spent_on";
  const cur = (currencyView || activeEntity?.currency || FALLBACK_UI_CURRENCY) as currency_code;
  const positive = periodMetrics.net >= 0;
  const incomeTabCount = paysView.length;
  const expenseTabCount = expsView.length;

  const financeIncomeChips = [
    { label: t("finances.emptyIncomeChip1"), Icon: TrendingUp },
    { label: t("finances.emptyIncomeChip2"), Icon: History },
    { label: t("finances.emptyIncomeChip3"), Icon: LayoutGrid },
  ] as const;
  const financeExpenseChips = [
    { label: t("finances.emptyExpenseChip1"), Icon: Receipt },
    { label: t("finances.emptyExpenseChip2"), Icon: History },
    { label: t("finances.emptyExpenseChip3"), Icon: LayoutGrid },
  ] as const;

  const openSheet = (mode: "income" | "expenses") => {
    setTab(mode);
    setOpen(true);
  };

  return (
    <div className="space-y-5 pb-24">
      <PageHeader
        title={t("finances.title")}
        right={
          <Button variant="outline" size="sm" className="rounded-xl" onClick={exportCsv}>
            <Download className="mr-1 h-4 w-4" />CSV
          </Button>
        }
      />

      {/* HERO CARD */}
      <section className="card-surface relative overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-primary/8 via-primary/3 to-transparent pointer-events-none" />
        <div className="relative p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted-foreground">
              <Sparkles className="h-3 w-3 text-primary" />
              {t("dashboardFin.cashflowNet")}
            </div>
            {availableCurrencies.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {t("finances.perCurrency")}
                </span>
                <Select value={currencyView} onValueChange={setCurrencyView}>
                  <SelectTrigger className="h-8 w-[110px] rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableCurrencies.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="inline-flex rounded-full bg-muted p-0.5">
              <button
                onClick={() => setPeriod("monthly")}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${period === "monthly" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground"}`}
              >
                {t("finances.monthly")}
              </button>
              <button
                onClick={() => setPeriod("yearly")}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${period === "yearly" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground"}`}
              >
                {t("finances.yearly")}
              </button>
            </div>
          </div>

          <div className="mt-3 flex items-baseline gap-2">
            <span className={`text-4xl font-bold tracking-tight ${positive ? "text-success" : "text-destructive"}`}>
              {positive ? "+" : ""}{formatMoney(periodMetrics.net, cur)}
            </span>
          </div>
          <div className="mt-1 text-xs text-muted-foreground">{periodMetrics.label}</div>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-border/60 bg-background/60 p-3">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                <ArrowUpRight className="h-3 w-3 text-success" />
                {t("finances.income")}
              </div>
              <div className="mt-1 text-base font-bold text-success">{formatMoney(periodMetrics.income, cur)}</div>
            </div>
            <div className="rounded-2xl border border-border/60 bg-background/60 p-3">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                <ArrowDownRight className="h-3 w-3 text-destructive" />
                {t("finances.expenses")}
              </div>
              <div className="mt-1 text-base font-bold text-foreground">{formatMoney(periodMetrics.expenses, cur)}</div>
            </div>
          </div>
        </div>
      </section>

      {/* CHART */}
      <section className="card-surface p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">{t("finances.trend12")}</h2>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-success" />{t("finances.income")}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-destructive/70" />{t("finances.expenses")}</span>
          </div>
        </div>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="incFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--success))" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="hsl(var(--success))" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="expFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--destructive))" stopOpacity={0.2} />
                  <stop offset="100%" stopColor="hsl(var(--destructive))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
              <YAxis hide />
              <RTooltip
                contentStyle={{
                  background: "hsl(var(--background))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: 12,
                  fontSize: 12,
                }}
                formatter={(v: unknown) => formatMoney(toNumber(v, 0), cur)}
              />
              <Area type="monotone" dataKey="income" stroke="hsl(var(--success))" strokeWidth={2} fill="url(#incFill)" />
              <Area type="monotone" dataKey="expenses" stroke="hsl(var(--destructive))" strokeWidth={2} fill="url(#expFill)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* CATEGORY BREAKDOWN — sourced from computePaymentBreakdown.
          Clearly separates recurring rental income (rent + aid) from one-off
          deposits, fees, debt repayments and other categories. Shown per
          currency: currencies are NEVER summed together. */}
      {breakdownByCurrency.size > 0 && (
        <section className="card-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t("finances.byCategory")}</h2>
            {breakdownByCurrency.size > 1 && (
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("finances.perCurrency")}
              </span>
            )}
          </div>
          <div className="space-y-4">
            {Array.from(breakdownByCurrency.entries()).map(([curCode, b]) => (
              <div key={curCode} className="space-y-2">
                {breakdownByCurrency.size > 1 && (
                  <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-foreground">{curCode}</span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <CategoryTile label={t("finances.categories.rent")} value={formatMoney(b.rent, curCode as currency_code)} accent />
                  <CategoryTile label={t("finances.categories.aid")} value={formatMoney(b.aid, curCode as currency_code)} accent />
                  <CategoryTile label={t("finances.categories.deposit")} value={formatMoney(b.deposit, curCode as currency_code)} muted />
                  <CategoryTile label={t("finances.categories.fees")} value={formatMoney(b.fees, curCode as currency_code)} muted />
                  <CategoryTile label={t("finances.categories.debt")} value={formatMoney(b.debt, curCode as currency_code)} muted />
                  <CategoryTile label={t("finances.categories.other")} value={formatMoney(b.other, curCode as currency_code)} muted />
                </div>
                <div className="flex flex-col gap-1 rounded-xl bg-primary-soft px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-xs font-semibold text-primary">
                    {t("finances.rentalIncome")}
                  </span>
                  <span className="text-sm font-bold text-primary tabular-nums">
                    {formatMoney(b.rentalIncome, curCode as currency_code)}
                  </span>
                </div>
                <p className="px-1 text-[11px] text-muted-foreground">
                  {t("finances.rentalIncomeHint")}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {alerts.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("finances.alerts")}</h2>
          <ul className="space-y-2">
            {alerts.map((a) => (
              <li
                key={a.id}
                className={`flex items-start gap-3 rounded-2xl border p-3 ${
                  a.type === "danger"
                    ? "border-destructive/20 bg-destructive/5"
                    : "border-warning/20 bg-warning/5"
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

      {/* PROPERTY BREAKDOWN */}
      {propertyBreakdown.length > 0 && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("finances.byProperty")}</h2>
            <span className="text-[11px] text-muted-foreground">{propertyBreakdown.length}</span>
          </div>
          <ul className="space-y-2">
            {propertyBreakdown.slice(0, 6).map((p) => {
              const pos = p.netCashflow >= 0;
              return (
                <li key={p.id} className="card-surface flex items-center justify-between p-4">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{p.name}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        {pos ? <TrendingUp className="h-3 w-3 text-success" /> : <TrendingDown className="h-3 w-3 text-destructive" />}
                        {p.profitability.toFixed(1)}%
                      </span>
                      <span>•</span>
                      <span>{formatMoney(p.monthlyIncome, p.currency)}/mo</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className={`text-right text-sm font-bold ${pos ? "text-success" : "text-destructive"}`}>
                      {pos ? "+" : ""}{formatMoney(p.netCashflow, p.currency)}
                    </div>
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${gradeBadgeClass(p.perf.grade)}`}
                      title={`${p.perf.score}/100`}
                    >
                      {p.perf.grade}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* PROJECTION */}
      <section className="card-surface p-5">
        <div className="mb-3 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">{t("finances.projection12")}</h2>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border border-border/60 bg-background p-3">
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("finances.income")}</div>
            <div className="mt-1 text-sm font-bold text-success">{formatMoney(projection.income, cur)}</div>
          </div>
          <div className="rounded-xl border border-border/60 bg-background p-3">
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("finances.expenses")}</div>
            <div className="mt-1 text-sm font-bold text-foreground">{formatMoney(projection.expenses, cur)}</div>
          </div>
          <div className="rounded-xl border border-primary/20 bg-primary-soft p-3">
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("dashboardFin.cashflowNet")}</div>
            <div className={`mt-1 text-sm font-bold ${projection.net >= 0 ? "text-success" : "text-destructive"}`}>
              {projection.net >= 0 ? "+" : ""}{formatMoney(projection.net, cur)}
            </div>
          </div>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">{t("finances.projectionHint")}</p>
      </section>

      {/* QUICK ACTIONS */}
      <section className="grid grid-cols-3 gap-2">
        <ActionTile icon={Banknote} label={t("finances.addPayment")} onClick={() => openSheet("income")} accent />
        <ActionTile icon={Receipt} label={t("finances.addExpense")} onClick={() => openSheet("expenses")} />
        <ActionTile icon={Wallet} label={t("finances.viewTx")} onClick={() => {
          document.getElementById("tx-list")?.scrollIntoView({ behavior: "smooth" });
        }} />
      </section>

      {/* TRANSACTIONS */}
      <section id="tx-list" className="space-y-3">
        <Tabs
          value={tab}
          onValueChange={(v) => {
            if (v === "income" || v === "expenses") setTab(v);
          }}
        >
          <TabsList className="grid w-full grid-cols-2 rounded-xl">
            <TabsTrigger value="income" className="rounded-lg">
              {t("finances.income")} ({incomeTabCount})
            </TabsTrigger>
            <TabsTrigger value="expenses" className="rounded-lg">
              {t("finances.expenses")} ({expenseTabCount})
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="grid grid-cols-2 gap-3">
          <div className="card-surface p-4">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{t("finances.totalIncome")}</div>
            <div className="mt-1 text-lg font-bold text-success">{formatMoney(totals.inc, cur)}</div>
          </div>
          <div className="card-surface p-4">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{t("finances.totalExpenses")}</div>
            <div className="mt-1 text-lg font-bold text-foreground">{formatMoney(totals.out, cur)}</div>
          </div>
        </div>

        {loading ? (
          <ListBlockSkeleton rows={6} height={68} minHeight={280} />
        ) :
         list.length === 0 ? (
           <EmptyState
             icon={Wallet}
             title={tab === "income" ? t("finances.emptyIncomeTitle") : t("finances.emptyExpenseTitle")}
             description={tab === "income" ? t("finances.emptyIncomeDesc") : t("finances.emptyExpenseDesc")}
             action={{ label: t("finances.emptyPrimaryCta"), onClick: () => setOpen(true) }}
             valueChips={[...(tab === "income" ? financeIncomeChips : financeExpenseChips)]}
           />
         ) :
         <ul className="space-y-2">
           {list.map((it) => (
             <li key={it.id} className="card-surface flex items-center justify-between p-4">
               <div className="min-w-0 flex-1">
                 <div className="text-sm font-semibold">{t(`finances.categories.${it.category}`)}</div>
                 <div className="text-xs text-muted-foreground">{it[dateField]} • {it.properties?.name ?? "—"}</div>
                 {it.note && <div className="mt-0.5 truncate text-xs text-muted-foreground">{it.note}</div>}
               </div>
               <div className={`font-bold ${tab==="income" ? "text-success" : "text-destructive"}`}>
                 {tab==="income" ? "+" : "−"}{formatMoney(it.amount, it.currency)}
               </div>
             </li>
           ))}
         </ul>}
      </section>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl max-h-[92vh] overflow-y-auto">
          <SheetHeader><SheetTitle>{tab === "income" ? t("finances.newIncome") : t("finances.newExpense")}</SheetTitle></SheetHeader>
          <div className="space-y-3 py-4">
            <div className="grid grid-cols-2 gap-3">
              <F label={t("common.amount")}><Input type="number" min="0" step="0.01" value={form.amount} onChange={(e)=>setForm({...form, amount: e.target.value})}/></F>
              <F label={t("common.currency")}>
                <Select value={form.currency} onValueChange={(v)=>setForm({...form, currency: v})}>
                  <SelectTrigger><SelectValue/></SelectTrigger>
                  <SelectContent>{CURRENCIES.map(c=> <SelectItem key={c.code} value={c.code}>{c.code}</SelectItem>)}</SelectContent>
                </Select>
              </F>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <F label={t("common.date")}><Input type="date" value={form.date} onChange={(e)=>setForm({...form, date: e.target.value})}/></F>
              <F label={t("common.category")}>
                <Select value={form.category} onValueChange={(v)=>setForm({...form, category: v})}>
                  <SelectTrigger><SelectValue/></SelectTrigger>
                  <SelectContent>
                    {(tab==="income" ? ["rent","aid","deposit","fees","seasonal","other"] : ["maintenance","taxes","insurance","utilities","cleaning","other"]).map(c =>
                      <SelectItem key={c} value={c}>{t(`finances.categories.${c}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </F>
            </div>
            <F label={t("finances.propertyOpt")}>
              <Select value={form.property_id} onValueChange={(v)=>setForm({...form, property_id: v})}>
                <SelectTrigger><SelectValue placeholder={t("common.none")}/></SelectTrigger>
                <SelectContent>{props.map(p=> <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
              </Select>
            </F>
            <F label={t("common.note")}><Textarea value={form.note} onChange={(e)=>setForm({...form, note: e.target.value})} maxLength={500}/></F>
            <Button className="w-full rounded-xl" onClick={save}><Plus className="mr-1 h-4 w-4"/>{t("common.save")}</Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function ActionTile({
  icon: Icon,
  label,
  onClick,
  accent,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  accent?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`group flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 transition active:scale-[0.97] ${
        accent
          ? "border-primary/20 bg-primary-soft hover:bg-primary/10"
          : "card-surface hover:bg-muted/40"
      }`}
    >
      <Icon className={`h-5 w-5 ${accent ? "text-primary" : "text-foreground"}`} />
      <span className={`text-[11px] font-medium leading-tight text-center ${accent ? "text-primary" : "text-foreground"}`}>{label}</span>
    </button>
  );
}

function F({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function CategoryTile({ label, value, accent, muted }: { label: string; value: string; accent?: boolean; muted?: boolean }) {
  return (
    <div
      className={`rounded-xl border p-2.5 ${
        accent
          ? "border-primary/20 bg-primary-soft"
          : muted
          ? "border-border/60 bg-muted/30"
          : "border-border/60 bg-background"
      }`}
    >
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-0.5 text-sm font-bold tabular-nums ${accent ? "text-primary" : "text-foreground"}`}>
        {value}
      </div>
    </div>
  );
}
