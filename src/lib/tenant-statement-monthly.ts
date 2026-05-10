// Monthly tenant statement — one consolidated row per month.
//
// Aggregates rent (incl. charges) as the monthly debit and the sum of
// tenant payments for that month as the credit, producing a simple,
// finance-oriented view. Housing aid paid to the landlord is added to
// the credit (it reduces the tenant's amount owed), in line with the
// rest of the app (computeLeaseSituation).
//
// This module is *additive*: the existing chronological engine in
// tenant-statement.ts is untouched and still used elsewhere (PDF v1,
// CSV chronological export, etc.).

import type { LeaseInput, PaymentInput } from "./tenant-situation";
import type { RepaymentPlan, RepaymentAllocation } from "./repayment-plans";
import { computeLeaseLedger } from "./finance/ledgerEngine";

export type MonthlyStatementStatus = "paid" | "partial" | "late" | "upcoming" | "advance";

export type MonthlyStatementRow = {
  /** YYYY-MM-01 */
  periodStart: string;
  /** Display label, e.g. "Novembre 2025" */
  label: string;
  /** Rent + charges due for the month (after rent revisions) */
  rent: number;
  /**
   * Sum collected on current rent sources for this month.
   * Sprint 1.1: uses ledgerEngine.collectedCurrent (tenant + explicit aid).
   */
  paid: number;
  /**
   * Legacy display field kept for backward compatibility.
   * Sprint 1.1: set to 0 because we don't recompute aid here (ledgerEngine is source of truth).
   */
  aid: number;
  /** Scheduled bundled debt installment for this month. */
  debtInstallment: number;
  /** Allocations applied for this month (bundled debt only). */
  debtRepaid: number;
  /** RemainingTotal = remainingCurrent + remainingDebt (ledgerEngine) */
  remaining: number;
  status: MonthlyStatementStatus;
  /** Detailed list of payments for the optional bottom section */
  payments: { date: string; amount: number; note?: string | null }[];
};

export type MonthlyStatementInput = {
  leases: LeaseInput[];
  payments: PaymentInput[];
  /** Sprint 3 — Optional repayment plans + allocations to fold debt into the view. */
  plans?: RepaymentPlan[];
  allocations?: RepaymentAllocation[];
  /** Optional period filter (inclusive). Format YYYY-MM-DD */
  from?: string | null;
  to?: string | null;
  today?: Date;
};

export type MonthlyStatementSummary = {
  rows: MonthlyStatementRow[];
  totalRent: number;
  totalPaid: number;
  totalAid: number;
  totalRemaining: number;
  finalBalance: number; // rent - paid - aid (can be negative = advance)
  /** Sprint 3 — totals for the debt portion (0 when no plans). */
  totalDebtScheduled: number;
  totalDebtRepaid: number;
};

const MONTHS_FR = [
  "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
  "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre",
];

const ymd = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const monthLabel = (iso: string) => {
  const d = new Date(iso + "T00:00:00");
  return `${MONTHS_FR[d.getMonth()]} ${d.getFullYear()}`;
};

const inRange = (iso: string, from?: string | null, to?: string | null) => {
  if (from && iso < from) return false;
  if (to && iso > to) return false;
  return true;
};

export function buildMonthlyStatement(input: MonthlyStatementInput): MonthlyStatementSummary {
  const today = input.today ?? new Date();
  const map = new Map<string, MonthlyStatementRow>();

  // 1) Use ledgerEngine as the single source of truth for monthly expected/collected/remaining
  // (including bundled debt only). No local recomputation of aid, debt schedule, allocations,
  // or remaining.
  const plans = (input.plans ?? []) as RepaymentPlan[];
  const allocations = (input.allocations ?? []) as RepaymentAllocation[];

  // Bucket plans/allocations by tenant so we can feed computeLeaseLedger.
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

  for (const lease of input.leases ?? []) {
    if (!lease.start_date) continue;
    const tenantId = (lease as any).tenant_id as string | undefined;
    const tenantPlans = tenantId ? (plansByTenant.get(tenantId) ?? null) : null;
    const tenantAllocs = tenantId ? (allocsByTenant.get(tenantId) ?? null) : null;

    const leasePayments = (input.payments ?? []).filter(
      (p) => !(p as any).lease_id || (p as any).lease_id === (lease as any).id,
    );

    const ll = computeLeaseLedger(
      lease as any,
      leasePayments as any,
      {
        today,
        plans: tenantPlans as any,
        allocations: tenantAllocs as any,
      },
    );

    for (const m of ll.months) {
      if (!inRange(m.periodStart, input.from, input.to)) continue;
      const existing = map.get(m.periodStart);
      if (!existing) {
        map.set(m.periodStart, {
          periodStart: m.periodStart,
          label: monthLabel(m.periodStart),
          rent: m.expectedCurrent,
          paid: m.collectedCurrent,
          aid: 0,
          debtInstallment: m.expectedDebt,
          debtRepaid: m.collectedDebt,
          remaining: m.remainingTotal,
          status: "upcoming",
          payments: [],
        });
      } else {
        existing.rent += m.expectedCurrent;
        existing.paid += m.collectedCurrent;
        existing.debtInstallment += m.expectedDebt;
        existing.debtRepaid += m.collectedDebt;
        existing.remaining += m.remainingTotal;
      }
    }
  }

  // 2) Optional bottom section: keep listing rent payments (informational only)
  // without using them for computations.
  for (const p of input.payments ?? []) {
    const amt = Number(p.amount) || 0;
    if (amt <= 0) continue;
    const cat = (p.category ?? "rent") as string;
    if (cat !== "rent") continue;
    const periodIso =
      p.period_start ??
      (p.paid_on ? ymd(new Date(p.paid_on + "T00:00:00")).slice(0, 7) + "-01" : null);
    if (!periodIso) continue;
    const monthIso = periodIso.slice(0, 7) + "-01";
    const row = map.get(monthIso);
    if (!row) continue;
    if (p.paid_on) row.payments.push({ date: p.paid_on, amount: amt, note: null });
  }

  // 3) Compute remaining + status, apply optional filter, sort by month
  const todayMonthIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
  const rows: MonthlyStatementRow[] = [];
  for (const r of map.values()) {
    if (!inRange(r.periodStart, input.from, input.to)) continue;
    const due = r.rent + r.debtInstallment;
    const collected = r.paid + r.debtRepaid; // paid=collectedCurrent, debtRepaid=collectedDebt
    const remaining = Math.max(0, r.remaining);
    let status: MonthlyStatementStatus;
    if (remaining === 0 && due > 0) status = "paid";
    else if (collected > 0 && remaining > 0) status = "partial";
    else if (r.periodStart > todayMonthIso) status = "upcoming";
    else status = "late";
    // Advance when collected exceeded due for that month
    if (collected > due && due > 0) status = "advance";
    rows.push({ ...r, remaining, status });
  }
  rows.sort((a, b) => (a.periodStart < b.periodStart ? -1 : 1));
  // Sort detail payments by date asc
  for (const r of rows) {
    r.payments.sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  const totalRent = rows.reduce((s, r) => s + r.rent, 0);
  const totalPaid = rows.reduce((s, r) => s + r.paid, 0);
  const totalAid = rows.reduce((s, r) => s + r.aid, 0);
  const totalRemaining = rows.reduce((s, r) => s + r.remaining, 0);
  const totalDebtScheduled = rows.reduce((s, r) => s + r.debtInstallment, 0);
  const totalDebtRepaid = rows.reduce((s, r) => s + r.debtRepaid, 0);
  const finalBalance =
    totalRent + totalDebtScheduled - totalPaid - totalAid - totalDebtRepaid;

  return {
    rows,
    totalRent,
    totalPaid,
    totalAid,
    totalRemaining,
    finalBalance,
    totalDebtScheduled,
    totalDebtRepaid,
  };
}
