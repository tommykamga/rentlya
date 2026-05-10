// ⚠️ LEGACY MODULE — being progressively replaced by ledgerEngine.
// =================================================================
// `src/lib/finance/ledgerEngine.ts` is now the SINGLE SOURCE OF TRUTH for
// every rent / aid / debt / collected / remaining computation.
//
// This module is kept ONLY for:
//   • TenantDetail status badge + month counters (legacy UI shape)
//   • Dashboard per-tenant rows (legacy `MonthRow` shape consumed by table)
//   • PaymentNoticesCard / FormalNoticeCard / TenantStatement PDFs
//
// DO NOT use this for new code. DO NOT recompute APL logic here.
// DO NOT aggregate currencies (the engine isolates them per-currency).
// If you need totals for KPIs, exports, forecasts → use computeLeaseLedger.
// -----------------------------------------------------------------
// Original docstring:
// Unified accounting engine — single source of truth used by both the
// receipts list (Receipts.tsx) and tenant detail (TenantDetail.tsx).
//
// Given a lease + payments, returns a per-month breakdown plus globals.
// Payments are attributed to a month by `period_start` (preferred) and
// fallback to `paid_on`. Multiple partial payments on the same month are
// summed before computing remaining/status.

import { getMonthlyAmountAt, type RevisionLike } from "./rent-revision";
import type { RepaymentPlan, RepaymentAllocation } from "./repayment-plans";

export type LeaseInput = {
  id: string;
  start_date: string;
  end_date?: string | null;
  rent: number | string;
  charges?: number | string | null;
  due_day?: number | null;
  frequency?: string;
  // Housing aid (APL / CAF / etc.)
  housing_aid_enabled?: boolean | null;
  housing_aid_amount?: number | string | null;
  /** "landlord" = counted as a payment, "tenant" = informational only */
  housing_aid_payee?: string | null;
  housing_aid_start_date?: string | null;
  housing_aid_end_date?: string | null;
};

export type PaymentInput = {
  amount: number | string;
  paid_on?: string | null;
  period_start?: string | null;
  category?: string | null;
};

export type MonthStatus = "paid" | "partial" | "late" | "upcoming";

export type MonthRow = {
  /** YYYY-MM-01 */
  periodStart: string;
  /** YYYY-MM-(end of month) */
  periodEnd: string;
  due: number;
  /** Tenant payments only (excludes housing aid) */
  paidTenant: number;
  /** Housing aid amount counted toward this month (capped at due) */
  aid: number;
  /** Total paid = paidTenant + aid (when paid to landlord) */
  paid: number;
  remaining: number;
  status: MonthStatus;
};

export type TenantSituation = {
  months: MonthRow[];
  totalDue: number;
  totalPaid: number;
  remaining: number;
  /** total paid - total due (positive when overpaid) */
  surplus: number;
  /** Number of past-due months where remaining > 0 */
  lateMonths: number;
  partialMonths: number;
  paidMonths: number;
  status: "paid" | "paid_with_credit" | "partial" | "late" | "upcoming" | "noLease";
  /** Total housing aid counted across all months (only when payee = landlord) */
  totalAid: number;
  /** Total paid by the tenant directly (excludes aid) */
  totalPaidTenant: number;
  /** Sprint 3 — Sum of all scheduled debt installments (active+completed plans). */
  totalDebtScheduled: number;
  /** Sprint 3 — Sum of all repayment allocations applied to plans. */
  totalDebtRepaid: number;
  /** Sprint 3 — Outstanding debt remaining across all non-cancelled plans. */
  debtRemaining: number;
};

function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Month key like "2026-04" used to index payments per period. */
function monthKey(s?: string | null): string | null {
  if (!s) return null;
  return s.slice(0, 7);
}

/**
 * Compute the full accounting situation for a tenant over a single lease.
 * Caller can sum results across multiple leases of the same tenant.
 */
export function computeLeaseSituation(
  lease: LeaseInput,
  payments: PaymentInput[],
  today: Date = new Date(),
  revisions?: RevisionLike[] | null,
): TenantSituation {
  const empty: TenantSituation = {
    months: [],
    totalDue: 0,
    totalPaid: 0,
    remaining: 0,
    surplus: 0,
    lateMonths: 0,
    partialMonths: 0,
    paidMonths: 0,
    status: "noLease",
    totalAid: 0,
    totalPaidTenant: 0,
    totalDebtScheduled: 0,
    totalDebtRepaid: 0,
    debtRemaining: 0,
  };

  if (!lease?.start_date) return empty;
  const start = new Date(lease.start_date + "T00:00:00");
  if (isNaN(start.getTime())) return empty;

  const dueDay = Number(lease.due_day ?? 5) || 5;
  const lastBoundary = lease.end_date
    ? new Date(lease.end_date + "T00:00:00")
    : today;
  const last = lastBoundary < today ? lastBoundary : today;

  // Housing-aid setup
  const aidEnabled = !!lease.housing_aid_enabled;
  const aidAmount = Number(lease.housing_aid_amount ?? 0) || 0;
  const aidPayee = (lease.housing_aid_payee ?? "landlord") as string;
  const aidStart = lease.housing_aid_start_date
    ? new Date(lease.housing_aid_start_date + "T00:00:00")
    : null;
  const aidEnd = lease.housing_aid_end_date
    ? new Date(lease.housing_aid_end_date + "T00:00:00")
    : null;

  // Aggregate tenant payments per month.
  const paidByMonth = new Map<string, number>();
  let totalPaidTenant = 0;
  for (const p of payments ?? []) {
    if (p.category && p.category !== "rent") continue;
    const key = monthKey(p.period_start) ?? monthKey(p.paid_on);
    if (!key) continue;
    const amt = Number(p.amount) || 0;
    if (amt <= 0) continue;
    paidByMonth.set(key, (paidByMonth.get(key) ?? 0) + amt);
    totalPaidTenant += amt;
  }

  // Build month rows from lease.start to last.
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const stop = new Date(last.getFullYear(), last.getMonth(), 1);
  const months: MonthRow[] = [];
  let totalAid = 0;

  while (cursor <= stop) {
    const ps = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const pe = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const key = `${ps.getFullYear()}-${String(ps.getMonth() + 1).padStart(2, "0")}`;
    const due = getMonthlyAmountAt(lease, ps, revisions);
    const paidTenant = paidByMonth.get(key) ?? 0;

    // Compute housing aid for this month
    let aid = 0;
    if (aidEnabled && aidAmount > 0 && aidPayee === "landlord") {
      const monthInRange =
        (!aidStart || ps >= new Date(aidStart.getFullYear(), aidStart.getMonth(), 1)) &&
        (!aidEnd || ps <= new Date(aidEnd.getFullYear(), aidEnd.getMonth(), 1));
      if (monthInRange) {
        // Cap aid at the amount due so excess isn't counted as overpayment
        aid = Math.min(aidAmount, due);
        totalAid += aid;
      }
    }

    const paid = paidTenant + aid;
    const remaining = Math.max(0, due - paid);

    const dueDate = new Date(ps.getFullYear(), ps.getMonth(), dueDay);
    const isPastDue = today > dueDate;

    let status: MonthStatus;
    if (remaining === 0 && due > 0) {
      status = "paid";
    } else if (paid > 0 && remaining > 0) {
      status = "partial";
    } else if (isPastDue && remaining > 0) {
      status = "late";
    } else {
      status = "upcoming";
    }

    months.push({
      periodStart: ymd(ps),
      periodEnd: ymd(pe),
      due,
      paidTenant,
      aid,
      paid,
      remaining,
      status,
    });
    cursor.setMonth(cursor.getMonth() + 1);
  }

  const totalDue = months.reduce((s, m) => s + m.due, 0);
  const sumRemaining = months.reduce((s, m) => s + m.remaining, 0);
  // totalPaid includes the aid only when the aid is paid to the landlord.
  const totalPaid = totalPaidTenant + totalAid;
  const remaining = sumRemaining;
  const surplus = sumRemaining === 0 ? Math.max(0, totalPaid - totalDue) : 0;

  let paidMonths = 0,
    partialMonths = 0,
    lateMonths = 0;
  for (const m of months) {
    if (m.status === "paid") paidMonths++;
    else if (m.status === "partial") partialMonths++;
    else if (m.status === "late") lateMonths++;
  }

  let status: TenantSituation["status"];
  if (months.length === 0) status = "noLease";
  else if (lateMonths > 0) status = "late";
  else if (sumRemaining > 0) status = totalPaid > 0 ? "partial" : "upcoming";
  else if (totalDue > 0) status = surplus > 0 ? "paid_with_credit" : "paid";
  else status = "upcoming";

  return {
    months,
    totalDue,
    totalPaid,
    remaining,
    surplus,
    lateMonths,
    partialMonths,
    paidMonths,
    status,
    totalAid,
    totalPaidTenant,
    totalDebtScheduled: 0,
    totalDebtRepaid: 0,
    debtRemaining: 0,
  };
}

/** Aggregate situations from several leases (same tenant). */
export function mergeSituations(parts: TenantSituation[]): TenantSituation {
  if (parts.length === 0)
    return {
      months: [],
      totalDue: 0,
      totalPaid: 0,
      remaining: 0,
      surplus: 0,
      lateMonths: 0,
      partialMonths: 0,
      paidMonths: 0,
      status: "noLease",
      totalAid: 0,
      totalPaidTenant: 0,
      totalDebtScheduled: 0,
      totalDebtRepaid: 0,
      debtRemaining: 0,
    };
  const months = parts.flatMap((p) => p.months);
  const totalDue = parts.reduce((s, p) => s + p.totalDue, 0);
  const totalPaid = parts.reduce((s, p) => s + p.totalPaid, 0);
  const remaining = parts.reduce((s, p) => s + p.remaining, 0);
  const lateMonths = parts.reduce((s, p) => s + p.lateMonths, 0);
  const partialMonths = parts.reduce((s, p) => s + p.partialMonths, 0);
  const paidMonths = parts.reduce((s, p) => s + p.paidMonths, 0);
  const totalAid = parts.reduce((s, p) => s + p.totalAid, 0);
  const totalPaidTenant = parts.reduce((s, p) => s + p.totalPaidTenant, 0);
  const totalDebtScheduled = parts.reduce((s, p) => s + p.totalDebtScheduled, 0);
  const totalDebtRepaid = parts.reduce((s, p) => s + p.totalDebtRepaid, 0);
  const debtRemaining = parts.reduce((s, p) => s + p.debtRemaining, 0);
  const surplus = remaining === 0 ? Math.max(0, totalPaid - totalDue) : 0;

  let status: TenantSituation["status"];
  if (months.length === 0) status = "noLease";
  else if (lateMonths > 0) status = "late";
  else if (remaining > 0) status = totalPaid > 0 ? "partial" : "upcoming";
  else if (totalDue > 0) status = surplus > 0 ? "paid_with_credit" : "paid";
  else status = "upcoming";

  return {
    months,
    totalDue,
    totalPaid,
    remaining,
    surplus,
    lateMonths,
    partialMonths,
    paidMonths,
    status,
    totalAid,
    totalPaidTenant,
    totalDebtScheduled,
    totalDebtRepaid,
    debtRemaining,
  };
}

/**
 * Sprint 3 — Apply tenant repayment plans on top of a (merged) situation.
 *
 * Plans/allocations live at the tenant level, not the lease level. To avoid
 * any double-counting we apply them once, AFTER mergeSituations, to fold
 * scheduled debt installments into `totalDue`/`remaining` and applied
 * allocations into `totalPaid`. Per-month rent rows stay untouched so all
 * existing UI/PDF/exports continue to work exactly as before.
 *
 * Rules:
 *  - "cancelled" plans are ignored entirely.
 *  - Scheduled = sum of installments due up to `today` (capped at total_debt).
 *  - Repaid    = sum of allocations.amount for the plan.
 *  - debtRemaining = max(0, total_debt - repaid) summed over plans.
 *  - The added debit is `Math.max(scheduled, repaid)` so that an over-
 *    payment of the debt does not artificially inflate the remaining amount.
 *  - Status escalates to "late" if any plan is past-due (scheduled > repaid).
 *
 * For tenants with NO plans, this function is a no-op (returns the input).
 */
export function applyRepaymentPlans(
  situation: TenantSituation,
  plans: RepaymentPlan[] | null | undefined,
  allocations: RepaymentAllocation[] | null | undefined,
  today: Date = new Date(),
): TenantSituation {
  const activePlans = (plans ?? []).filter((p) => p.status !== "cancelled");
  if (activePlans.length === 0) return situation;

  const allocs = allocations ?? [];
  let totalDebtScheduled = 0;
  let totalDebtRepaid = 0;
  let debtRemaining = 0;
  let anyLate = false;

  for (const plan of activePlans) {
    const totalDebt = Number(plan.total_debt) || 0;
    const monthly = Number(plan.monthly_amount) || 0;
    if (totalDebt <= 0 || monthly <= 0) continue;

    const start = new Date(plan.start_date + "T00:00:00");
    if (isNaN(start.getTime())) continue;

    // Months elapsed from start (inclusive) up to today
    const startMonth = new Date(start.getFullYear(), start.getMonth(), 1);
    const todayMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    let monthsElapsed = 0;
    if (todayMonth >= startMonth) {
      monthsElapsed =
        (todayMonth.getFullYear() - startMonth.getFullYear()) * 12 +
        (todayMonth.getMonth() - startMonth.getMonth()) +
        1;
    }
    const scheduled = Math.min(totalDebt, Math.max(0, monthsElapsed) * monthly);

    const repaid = allocs
      .filter((a) => a.plan_id === plan.id)
      .reduce((s, a) => s + (Number(a.amount) || 0), 0);

    const planRemaining = Math.max(0, totalDebt - repaid);

    totalDebtScheduled += scheduled;
    totalDebtRepaid += repaid;
    debtRemaining += planRemaining;
    if (scheduled > repaid && plan.status === "active") anyLate = true;
  }

  // Fold debt into the global financial picture.
  // - totalDue grows by what *should* have been repaid by today (or by what
  //   was actually repaid if more, so credit isn't lost).
  // - totalPaid grows by what was actually repaid.
  // - remaining grows by the still-unpaid portion of scheduled installments.
  const effectiveDebtDue = Math.max(totalDebtScheduled, totalDebtRepaid);
  const debtPastDue = Math.max(0, totalDebtScheduled - totalDebtRepaid);

  const totalDue = situation.totalDue + effectiveDebtDue;
  const totalPaid = situation.totalPaid + totalDebtRepaid;
  const remaining = situation.remaining + debtPastDue;
  const surplus = remaining === 0 ? Math.max(0, totalPaid - totalDue) : 0;

  let status = situation.status;
  if (anyLate || debtPastDue > 0) {
    if (status !== "late") status = remaining > 0 ? "late" : status;
  }
  if (remaining === 0 && totalDue > 0 && status !== "late") {
    status = surplus > 0 ? "paid_with_credit" : "paid";
  } else if (remaining > 0 && status === "paid") {
    status = "partial";
  }

  return {
    ...situation,
    totalDue,
    totalPaid,
    remaining,
    surplus,
    status,
    totalDebtScheduled,
    totalDebtRepaid,
    debtRemaining,
  };
}
