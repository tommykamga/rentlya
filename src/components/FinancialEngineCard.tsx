import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { formatMoney } from "@/lib/format";
import { computeFinancials, simulate, scoreColor, type SimulationParams } from "@/lib/financial-engine";
import { TrendingUp, TrendingDown, Sparkles, Calendar, SlidersHorizontal } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import type { currency_code } from "@/types/db";

type ExpenseRow = Pick<Tables<"expenses">, "amount" | "spent_on">;
type PaymentRow = Pick<Tables<"payments">, "amount" | "paid_on">;

function asExpenseRows(data: unknown): ExpenseRow[] {
  return Array.isArray(data) ? (data as ExpenseRow[]) : [];
}

function asPaymentRows(data: unknown): PaymentRow[] {
  return Array.isArray(data) ? (data as PaymentRow[]) : [];
}

type Props = {
  propertyId: string;
  entityId: string;
  rent: number;
  charges: number;
  currency: currency_code;
};

export default function FinancialEngineCard({ propertyId, entityId, rent, charges, currency }: Props) {
  const [expenses, setExpenses] = useState<{ amount: number; spent_on: string }[]>([]);
  const [payments, setPayments] = useState<{ amount: number; paid_on: string }[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [sim, setSim] = useState<SimulationParams>({ rentDeltaPct: 0, expenseDeltaPct: 0, occupancyPct: 100 });

  useEffect(() => {
    let active = true;
    (async () => {
      const since = new Date();
      since.setMonth(since.getMonth() - 12);
      const sinceStr = since.toISOString().slice(0, 10);
      const [{ data: exp }, { data: pay }] = await Promise.all([
        supabase
          .from("expenses")
          .select("amount, spent_on")
          .eq("entity_id", entityId)
          .eq("property_id", propertyId)
          .gte("spent_on", sinceStr),
        supabase
          .from("payments")
          .select("amount, paid_on")
          .eq("entity_id", entityId)
          .eq("property_id", propertyId)
          .gte("paid_on", sinceStr),
      ]);
      if (!active) return;
      const expRows = asExpenseRows(exp);
      const payRows = asPaymentRows(pay);
      setExpenses(expRows.map((e) => ({ amount: Number(e.amount), spent_on: e.spent_on })));
      setPayments(payRows.map((p) => ({ amount: Number(p.amount), paid_on: p.paid_on })));
      setLoaded(true);
    })();
    return () => { active = false; };
  }, [propertyId, entityId]);

  const base = useMemo(
    () => computeFinancials({ rent, charges, expenses, payments, windowMonths: 12 }),
    [rent, charges, expenses, payments],
  );
  const projected = useMemo(() => simulate(base, sim), [base, sim]);
  const m = simOpen ? projected : base;
  const positive = m.netCashflow >= 0;

  return (
    <section className="card-surface overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border/50 px-5 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Performance financière</h2>
        </div>
        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${scoreColor(m.score)}`}>
          Score {m.score}
        </span>
      </div>

      {/* Hero metric */}
      <div className="px-5 pt-5">
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Cashflow net mensuel</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className={`text-3xl font-bold tracking-tight ${positive ? "text-success" : "text-destructive"}`}>
            {positive ? "+" : ""}{formatMoney(m.netCashflow, currency)}
          </span>
          <span className="text-xs text-muted-foreground">/ mois</span>
        </div>
        <div className="mt-2 inline-flex items-center gap-1.5 text-xs">
          {positive ? (
            <TrendingUp className="h-3.5 w-3.5 text-success" />
          ) : (
            <TrendingDown className="h-3.5 w-3.5 text-destructive" />
          )}
          <span className="font-medium text-foreground">
            Rentabilité : <span className={positive ? "text-success" : "text-destructive"}>{m.profitability.toFixed(1)}%</span>
          </span>
        </div>
      </div>

      {/* Breakdown grid */}
      <div className="grid grid-cols-2 gap-3 p-5">
        <Metric label="Revenus / mois" value={formatMoney(m.monthlyIncome, currency)} tone="neutral" />
        <Metric label="Charges / mois" value={formatMoney(m.monthlyExpenses, currency)} tone="neutral" />
      </div>

      {/* Yearly projection */}
      <div className="mx-5 mb-5 rounded-xl border border-border/60 bg-muted/30 p-4">
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          <Calendar className="h-3 w-3" /> Projection annuelle
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <YearStat label="Revenus" value={formatMoney(m.yearlyIncome, currency)} />
          <YearStat label="Charges" value={formatMoney(m.yearlyExpenses, currency)} />
          <YearStat
            label="Net"
            value={`${m.yearlyNet >= 0 ? "+" : ""}${formatMoney(m.yearlyNet, currency)}`}
            highlight={m.yearlyNet >= 0 ? "success" : "destructive"}
          />
        </div>
      </div>

      {/* Simulation toggle */}
      <div className="border-t border-border/50 px-5 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-medium">Simulation</span>
          </div>
          <Switch checked={simOpen} onCheckedChange={setSimOpen} />
        </div>

        {simOpen && (
          <div className="mt-4 space-y-4">
            <SimSlider
              label="Loyer"
              value={sim.rentDeltaPct ?? 0}
              min={-20} max={30} step={1}
              suffix="%"
              onChange={(v) => setSim((s) => ({ ...s, rentDeltaPct: v }))}
            />
            <SimSlider
              label="Charges"
              value={sim.expenseDeltaPct ?? 0}
              min={-50} max={50} step={1}
              suffix="%"
              onChange={(v) => setSim((s) => ({ ...s, expenseDeltaPct: v }))}
            />
            <SimSlider
              label="Occupation"
              value={sim.occupancyPct ?? 100}
              min={0} max={100} step={5}
              suffix="%"
              onChange={(v) => setSim((s) => ({ ...s, occupancyPct: v }))}
            />
          </div>
        )}
      </div>

      {!loaded && (
        <div className="border-t border-border/50 px-5 py-2 text-[11px] text-muted-foreground">
          Chargement des données réelles…
        </div>
      )}
    </section>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone: "neutral" | "success" | "destructive" }) {
  const toneClass =
    tone === "success" ? "text-success" : tone === "destructive" ? "text-destructive" : "text-foreground";
  return (
    <div className="rounded-xl border border-border/60 bg-background p-3">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-0.5 text-base font-semibold ${toneClass}`}>{value}</div>
    </div>
  );
}

function YearStat({ label, value, highlight }: { label: string; value: string; highlight?: "success" | "destructive" }) {
  const c = highlight === "success" ? "text-success" : highlight === "destructive" ? "text-destructive" : "text-foreground";
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`text-sm font-bold ${c}`}>{value}</div>
    </div>
  );
}

function SimSlider({
  label, value, min, max, step, suffix, onChange,
}: { label: string; value: number; min: number; max: number; step: number; suffix: string; onChange: (v: number) => void }) {
  const sign = value > 0 ? "+" : "";
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">{label}</span>
        <span className="font-mono text-muted-foreground">{sign}{value}{suffix}</span>
      </div>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(v) => onChange(v[0])}
      />
    </div>
  );
}
