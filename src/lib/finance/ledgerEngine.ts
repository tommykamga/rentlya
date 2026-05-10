/**
 * RENTLYA — Financial Ledger Engine V2
 * ====================================
 *
 * SINGLE SOURCE OF TRUTH for every rent / aid / payment / debt computation.
 *
 * Why this exists
 * ---------------
 * Before V2, the same business question ("how much did this tenant pay this
 * month?") was answered by 4+ duplicated implementations spread across
 * `tenant-situation.ts`, `payment-notices.ts`, `BulkReceipts.tsx`,
 * `Forecast.tsx`, `action-center.ts`, etc. They diverged and produced
 * different numbers on different screens for the exact same reality.
 *
 * Business rules enforced here
 * ----------------------------
 *  1. expectedTotal = rent + charges (rent-revision aware via getMonthlyAmountAt).
 *  2. Housing aid (CAF / APL / etc.) — payee="landlord":
 *       a. aidExpected = configured aid window/amount (forecast only),
 *       b. aidReceived = ONLY explicit payments with category "aid",
 *       c. aidReceived is capped at expectedTotal so it never inflates collected revenue,
 *       d. expected aid is NEVER treated as collected (no hidden presumption).
 *     Housing aid — payee="tenant":
 *       a. is informational. It is NOT auto-deducted.
 *  3. tenantPaid   = sum of payments with category "rent".
 *     aidReceived  = sum of payments with category "aid" (explicit only).
 *     otherPaid    = sum of payments with category in {fees, deposit, other,
 *                    seasonal} — these are NOT recurring rental income and
 *                    are reported separately.
 *     debtPlanPaid = repayment_allocations belonging to the tenant.
 *  4. totalCollected = tenantPaid + aidReceived (capped on a per-month basis
 *                      below) + otherPaid handled OUTSIDE rent collected to
 *                      avoid inflating recurring income.
 *  5. cappedCollected = min(totalCollected_rent_sources, expectedTotal).
 *  6. surplus         = max(0, totalCollected_rent_sources - expectedTotal).
 *  7. remaining       = max(0, expectedTotal - totalCollected_rent_sources).
 *  8. status          = paid | partial | late | unpaid | future
 *       - future  : dueDate > today AND nothing paid yet
 *       - paid    : remaining == 0
 *       - partial : 0 < paid < expected AND not past due
 *       - late    : remaining > 0 AND today > dueDate
 *       - unpaid  : remaining > 0 AND today > dueDate AND nothing paid at all
 *  9. Multi-currency: the engine NEVER aggregates across different currencies.
 *     computePortfolioLedger returns a Map<currency, totals>.
 * 10. Rounding: 2 decimals, banker-safe via round2().
 *
 * This module is PURE: no DB, no React, no I/O. Easy to unit test.
 */

import { getMonthlyRentAt, getMonthlyChargesAt, type RevisionLike } from "../rent-revision";
import type { RepaymentPlan, RepaymentAllocation } from "../repayment-plans";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type LedgerLeaseInput = {
  id: string;
  tenant_id?: string | null;
  property_id?: string | null;
  start_date: string;
  end_date?: string | null;
  rent: number | string;
  charges?: number | string | null;
  due_day?: number | null;
  frequency?: string | null;
  currency?: string | null;
  // Housing aid configuration
  housing_aid_enabled?: boolean | null;
  housing_aid_amount?: number | string | null;
  /** "landlord" = paid directly to landlord (counts as collected). "tenant" = informational. */
  housing_aid_payee?: string | null;
  housing_aid_start_date?: string | null;
  housing_aid_end_date?: string | null;
};

export type LedgerPaymentInput = {
  id?: string;
  amount: number | string;
  paid_on?: string | null;
  period_start?: string | null;
  /** "rent" | "aid" | "deposit" | "fees" | "other" | "seasonal" | ... */
  category?: string | null;
  lease_id?: string | null;
};

export type LedgerStatus = "paid" | "partial" | "late" | "unpaid" | "future";

/** A single month-level row for one lease. */
export type LedgerMonth = {
  /** YYYY-MM-01 */
  periodStart: string;
  /** YYYY-MM-DD (last day of month) */
  periodEnd: string;
  /** YYYY-MM-DD due date for this month */
  dueDate: string;
  expectedRent: number;
  expectedCharges: number;
  /**
   * Legacy field (kept): total expected for the month.
   * Sprint 1.0: aligned with expectedTotal (= expectedCurrent + expectedDebt).
   */
  expectedTotal: number;
  /** Expected rent + charges for the month. */
  expectedCurrent: number;
  /** Expected bundled debt installment for the month (include_in_rent=true only). */
  expectedDebt: number;
  /** Aid theoretically due to this month (per lease config), capped at expectedTotal. */
  aidExpected: number;
  /** Aid actually collected toward this month — explicit "aid" payments only. */
  aidReceived: number;
  /** Sum of category=rent payments matched to this month. */
  tenantPaid: number;
  /** Sum of category in {fees, deposit, other, seasonal} matched to this month — info only. */
  otherPaid: number;
  /** Repayment plan installment due this month (informational, summed at lease level). */
  debtPlanExpected: number;
  /** Repayment allocations actually applied this month. */
  debtPlanPaid: number;
  /** Collected on current rent sources (tenantPaid + explicit landlord aid). */
  collectedCurrent: number;
  /** Collected on bundled debt (allocations), capped to expectedDebt for the month. */
  collectedDebt: number;
  /**
   * Legacy field (kept): total collected for the month.
   * Sprint 1.0: aligned with collectedTotal (= collectedCurrent + collectedDebt).
   */
  totalCollected: number;
  /**
   * Legacy field (kept): capped collected for the month.
   * Sprint 1.0: aligned with collectedTotal capped at expectedTotal.
   */
  cappedCollected: number;
  /** Still owed on current rent sources (after tenantPaid + aidReceived). */
  remainingCurrent: number;
  /** Still owed on bundled debt (after allocations). */
  remainingDebt: number;
  /**
   * Legacy field (kept): total remaining for the month.
   * Sprint 1.0: aligned with remainingTotal (= remainingCurrent + remainingDebt).
   */
  remaining: number;
  /** collectedCurrent + collectedDebt */
  collectedTotal: number;
  /** remainingCurrent + remainingDebt */
  remainingTotal: number;
  /** Overpayment beyond expectedTotal. >= 0. */
  surplus: number;
  /** What the TENANT specifically still owes (excludes aid expected). */
  tenantRemaining: number;
  /** True when dueDate <= today. */
  isPastDue: boolean;
  /** Days late (0 if not late). */
  daysLate: number;
  status: LedgerStatus;
};

/** Aggregated situation for one lease across many months. */
export type LedgerLease = {
  leaseId: string;
  tenantId: string | null;
  propertyId: string | null;
  currency: string;
  months: LedgerMonth[];
  expectedTotal: number;
  tenantPaid: number;
  aidReceived: number;
  otherPaid: number;
  debtPlanExpected: number;
  debtPlanPaid: number;
  totalCollected: number;
  cappedCollected: number;
  remaining: number;
  surplus: number;
  tenantRemaining: number;
  paidMonths: number;
  partialMonths: number;
  lateMonths: number;
  futureMonths: number;
  /** Ratio collected / expected, capped at 1. */
  paymentRate: number;
  /** Same, *100 rounded to 2 decimals. */
  paymentRateDisplay: number;
};

/** Per-currency aggregate. Multi-currency portfolios return one entry per currency. */
export type LedgerCurrencyTotals = {
  currency: string;
  expectedTotal: number;
  tenantPaid: number;
  aidReceived: number;
  otherPaid: number;
  debtPlanExpected: number;
  debtPlanPaid: number;
  totalCollected: number;
  cappedCollected: number;
  remaining: number;
  surplus: number;
  paymentRate: number;
  paymentRateDisplay: number;
  leaseCount: number;
  lateLeaseCount: number;
};

export type PortfolioLedger = {
  /** Per-lease detail. */
  leases: LedgerLease[];
  /** Aggregates split by currency — never mixed. */
  byCurrency: LedgerCurrencyTotals[];
};

/** Categorized breakdown of payments — used by Finances page. */
export type PaymentBreakdown = {
  rent: number;
  aid: number;
  deposit: number;
  fees: number;
  debt: number;
  other: number;
  /** Sum of rent + aid — this is the only "recurring rental income" total. */
  rentalIncome: number;
  /** Sum of everything (informational total). */
  grand: number;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const toMoney = (v: number | string | null | undefined): number => {
  const n = typeof v === "string" ? parseFloat(v) : Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, n);
};

const round2 = (v: number): number =>
  Math.round((v + Number.EPSILON) * 100) / 100;

const ymd = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const monthKeyOf = (s: string | null | undefined): string | null => {
  if (!s || s.length < 7) return null;
  return s.slice(0, 7);
};

/** Resolve effective currency for a lease, falling back to a sane default. */
function leaseCurrency(lease: LedgerLeaseInput, fallback = "EUR"): string {
  return (lease.currency ?? fallback) as string;
}

/** True if a lease is active in a given month. */
function leaseCoversMonth(lease: LedgerLeaseInput, ps: Date): boolean {
  if (!lease.start_date) return false;
  const start = new Date(lease.start_date + "T00:00:00");
  if (isNaN(start.getTime())) return false;
  const startMonth = new Date(start.getFullYear(), start.getMonth(), 1);
  if (ps < startMonth) return false;
  if (lease.end_date) {
    const end = new Date(lease.end_date + "T00:00:00");
    if (isNaN(end.getTime())) return false;
    const endMonth = new Date(end.getFullYear(), end.getMonth(), 1);
    if (ps > endMonth) return false;
  }
  return true;
}

/** True if lease aid window covers the given month. */
function aidWindowCovers(lease: LedgerLeaseInput, ps: Date): boolean {
  if (lease.housing_aid_start_date) {
    const s = new Date(lease.housing_aid_start_date + "T00:00:00");
    const sm = new Date(s.getFullYear(), s.getMonth(), 1);
    if (ps < sm) return false;
  }
  if (lease.housing_aid_end_date) {
    const e = new Date(lease.housing_aid_end_date + "T00:00:00");
    const em = new Date(e.getFullYear(), e.getMonth(), 1);
    if (ps > em) return false;
  }
  return true;
}

/** Aid amount configured for this month (forecast only). */
function expectedAidForMonth(lease: LedgerLeaseInput, ps: Date): number {
  if (!lease.housing_aid_enabled) return 0;
  if ((lease.housing_aid_payee ?? "landlord") !== "landlord") return 0;
  const amt = toMoney(lease.housing_aid_amount);
  if (amt <= 0) return 0;
  if (!aidWindowCovers(lease, ps)) return 0;
  return amt;
}

// ---------------------------------------------------------------------------
// 1) Per-month per-lease ledger
// ---------------------------------------------------------------------------

export type ComputeMonthOptions = {
  today?: Date;
  revisions?: RevisionLike[] | null;
  /** Monthly bundled debt installment scheduled for this month (defaults to 0). */
  debtPlanExpected?: number;
  /** Bundled debt allocations applied this month (defaults to 0). */
  debtPlanPaid?: number;
};

/**
 * Compute a single month's ledger row for one lease.
 *
 * `payments` should already be filtered down to the SAME lease as `lease`
 * (or have lease_id null/undefined). The function further filters them down
 * to the right month using period_start (preferred) then paid_on.
 */
export function computeLeaseMonthLedger(
  lease: LedgerLeaseInput,
  periodStart: Date,
  payments: LedgerPaymentInput[],
  opts: ComputeMonthOptions = {},
): LedgerMonth {
  const today = opts.today ?? new Date();
  const ps = new Date(periodStart.getFullYear(), periodStart.getMonth(), 1);
  const pe = new Date(ps.getFullYear(), ps.getMonth() + 1, 0);
  const dueDay = Number(lease.due_day ?? 5) || 5;
  const dueDate = new Date(ps.getFullYear(), ps.getMonth(), dueDay);

  const expectedRent = toMoney(getMonthlyRentAt(lease, ps, opts.revisions));
  const expectedCharges = toMoney(getMonthlyChargesAt(lease, ps, opts.revisions));
  const expectedCurrent = round2(expectedRent + expectedCharges);
  const expectedDebt = round2(opts.debtPlanExpected ?? 0);
  const expectedTotal = round2(expectedCurrent + expectedDebt);

  const mKey = `${ps.getFullYear()}-${String(ps.getMonth() + 1).padStart(2, "0")}`;

  // Bucket payments belonging to this month by category.
  let tenantPaid = 0;
  let aidExplicit = 0;
  let otherPaid = 0;
  for (const p of payments) {
    const k = monthKeyOf(p.period_start) ?? monthKeyOf(p.paid_on);
    if (k !== mKey) continue;
    const amt = toMoney(p.amount);
    if (amt <= 0) continue;
    const cat = (p.category ?? "rent") as string;
    if (cat === "rent") tenantPaid += amt;
    else if (cat === "aid") aidExplicit += amt;
    else otherPaid += amt;
  }

  // Expected landlord aid (forecast only): NEVER counted as collected.
  const expectedAid = expectedAidForMonth(lease, ps);

  // Aid applies ONLY to current rent sources, never to debt.
  const aidExpected = round2(Math.min(expectedAid, expectedCurrent));
  const aidReceived = round2(Math.min(aidExplicit, expectedCurrent));

  // Current vs debt collections stay strictly separated.
  const collectedCurrent = round2(tenantPaid + aidReceived);
  const collectedDebtRaw = round2(opts.debtPlanPaid ?? 0);
  const collectedDebt = round2(Math.min(collectedDebtRaw, expectedDebt));
  const collectedTotal = round2(collectedCurrent + collectedDebt);

  const cappedCollected = round2(Math.min(collectedTotal, expectedTotal));
  const surplus = round2(Math.max(collectedTotal - expectedTotal, 0));

  const remainingCurrent = round2(Math.max(expectedCurrent - collectedCurrent, 0));
  const remainingDebt = round2(Math.max(expectedDebt - collectedDebt, 0));
  const remainingTotal = round2(remainingCurrent + remainingDebt);

  // What the tenant specifically still owes (excludes aid expected, includes debt).
  const tenantRemainingCurrent = round2(Math.max(expectedCurrent - aidReceived - tenantPaid, 0));
  const tenantRemaining = round2(tenantRemainingCurrent + remainingDebt);

  const isPastDue = today >= dueDate;
  const daysLate = isPastDue && remainingTotal > 0
    ? Math.max(0, Math.floor((today.getTime() - dueDate.getTime()) / 86400000))
    : 0;

  let status: LedgerStatus;
  if (!isPastDue && collectedTotal === 0) status = "future";
  else if (remainingTotal === 0 && expectedTotal > 0) status = "paid";
  else if (remainingTotal > 0 && collectedTotal === 0 && isPastDue) status = "unpaid";
  else if (remainingTotal > 0 && isPastDue) status = "late";
  else if (collectedTotal > 0 && remainingTotal > 0) status = "partial";
  else status = "future";

  return {
    periodStart: ymd(ps),
    periodEnd: ymd(pe),
    dueDate: ymd(dueDate),
    expectedRent,
    expectedCharges,
    expectedTotal,
    expectedCurrent,
    expectedDebt,
    aidExpected,
    aidReceived,
    tenantPaid: round2(tenantPaid),
    otherPaid: round2(otherPaid),
    debtPlanExpected: expectedDebt,
    debtPlanPaid: collectedDebt,
    collectedCurrent,
    collectedDebt,
    totalCollected: collectedTotal,
    cappedCollected,
    remainingCurrent,
    remainingDebt,
    remaining: remainingTotal,
    collectedTotal,
    remainingTotal,
    surplus,
    tenantRemaining,
    isPastDue,
    daysLate,
    status,
  };
}

// ---------------------------------------------------------------------------
// 2) Whole-lease ledger
// ---------------------------------------------------------------------------

export type ComputeLeaseOptions = {
  today?: Date;
  revisions?: RevisionLike[] | null;
  /** Optional repayment plans for this lease's tenant. */
  plans?: RepaymentPlan[] | null;
  allocations?: RepaymentAllocation[] | null;
  /** Default "EUR" — only used when lease.currency is missing. */
  currencyFallback?: string;
};

/**
 * Compute ledger for one lease from start to today (or end_date if earlier).
 * Aggregates monthly rows into lease-level totals.
 */
export function computeLeaseLedger(
  lease: LedgerLeaseInput,
  payments: LedgerPaymentInput[],
  opts: ComputeLeaseOptions = {},
): LedgerLease {
  const today = opts.today ?? new Date();
  const fallback = opts.currencyFallback ?? "EUR";
  const currency = leaseCurrency(lease, fallback);

  const empty: LedgerLease = {
    leaseId: lease.id,
    tenantId: lease.tenant_id ?? null,
    propertyId: lease.property_id ?? null,
    currency,
    months: [],
    expectedTotal: 0,
    tenantPaid: 0,
    aidReceived: 0,
    otherPaid: 0,
    debtPlanExpected: 0,
    debtPlanPaid: 0,
    totalCollected: 0,
    cappedCollected: 0,
    remaining: 0,
    surplus: 0,
    tenantRemaining: 0,
    paidMonths: 0,
    partialMonths: 0,
    lateMonths: 0,
    futureMonths: 0,
    paymentRate: 0,
    paymentRateDisplay: 0,
  };

  if (!lease.start_date) return empty;
  const start = new Date(lease.start_date + "T00:00:00");
  if (isNaN(start.getTime())) return empty;

  const lastBoundary = lease.end_date
    ? new Date(lease.end_date + "T00:00:00")
    : today;
  const last = lastBoundary < today ? lastBoundary : today;

  // Filter payments to this lease (or unattached payments). Other-lease
  // payments are excluded to avoid cross-contamination.
  const myPayments = payments.filter(
    (p) => !p.lease_id || p.lease_id === lease.id,
  );

  // Pre-compute scheduled debt by month if plans exist (per tenant, but the
  // engine accepts plans for the whole tenant — we attribute installments to
  // months chronologically for informational display only).
  const planMonthly = new Map<string, { expected: number; paid: number }>();
  if (opts.plans && opts.plans.length > 0) {
    for (const plan of opts.plans) {
      // Sprint 1.0: only ACTIVE + bundled plans contribute to expected/collected debt totals.
      if (plan.status !== "active") continue;
      if (!plan.include_in_rent) continue;
      const totalDebt = toMoney(plan.total_debt);
      const monthly = toMoney(plan.monthly_amount);
      if (totalDebt <= 0 || monthly <= 0 || !plan.start_date) continue;
      const ps0 = new Date(plan.start_date + "T00:00:00");
      if (isNaN(ps0.getTime())) continue;
      const cursor = new Date(ps0.getFullYear(), ps0.getMonth(), 1);
      const stop = plan.end_date
        ? new Date(plan.end_date + "T00:00:00")
        : today;
      let cumulative = 0;
      while (cursor <= stop && cursor <= today && cumulative < totalDebt) {
        const installment = Math.min(monthly, totalDebt - cumulative);
        const k = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`;
        const prev = planMonthly.get(k) ?? { expected: 0, paid: 0 };
        prev.expected += installment;
        planMonthly.set(k, prev);
        cumulative += installment;
        cursor.setMonth(cursor.getMonth() + 1);
      }
      // Attribute allocations to the month they were applied
      const planAllocs = (opts.allocations ?? []).filter(
        (a) => a.plan_id === plan.id,
      );
      for (const a of planAllocs) {
        const paidAt = (a as Record<string, unknown>)["paid_at"];
        const paidAtIso = typeof paidAt === "string" ? paidAt : null;
        const monthSource = paidAtIso ?? a.created_at ?? a.allocated_on ?? null;
        const k = monthSource ? monthSource.slice(0, 7) : null;
        if (!k) continue;
        const prev = planMonthly.get(k) ?? { expected: 0, paid: 0 };
        prev.paid += toMoney(a.amount);
        planMonthly.set(k, prev);
      }
    }
  }

  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const stopMonth = new Date(last.getFullYear(), last.getMonth(), 1);
  const months: LedgerMonth[] = [];

  while (cursor <= stopMonth) {
    const ps = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const k = `${ps.getFullYear()}-${String(ps.getMonth() + 1).padStart(2, "0")}`;
    const debtSlot = planMonthly.get(k);
    months.push(
      computeLeaseMonthLedger(lease, ps, myPayments, {
        today,
        revisions: opts.revisions,
        debtPlanExpected: debtSlot?.expected ?? 0,
        debtPlanPaid: debtSlot?.paid ?? 0,
      }),
    );
    cursor.setMonth(cursor.getMonth() + 1);
  }

  // Aggregate
  let expectedTotal = 0,
    tenantPaid = 0,
    aidReceived = 0,
    otherPaid = 0,
    debtPlanExpected = 0,
    debtPlanPaid = 0,
    totalCollected = 0,
    cappedCollected = 0,
    remaining = 0,
    surplus = 0,
    tenantRemaining = 0,
    paidMonths = 0,
    partialMonths = 0,
    lateMonths = 0,
    futureMonths = 0;

  for (const m of months) {
    expectedTotal += m.expectedTotal;
    tenantPaid += m.tenantPaid;
    aidReceived += m.aidReceived;
    otherPaid += m.otherPaid;
    debtPlanExpected += m.debtPlanExpected;
    debtPlanPaid += m.debtPlanPaid;
    totalCollected += m.totalCollected;
    cappedCollected += m.cappedCollected;
    remaining += m.remaining;
    surplus += m.surplus;
    tenantRemaining += m.tenantRemaining;
    if (m.status === "paid") paidMonths++;
    else if (m.status === "partial") partialMonths++;
    else if (m.status === "late" || m.status === "unpaid") lateMonths++;
    else if (m.status === "future") futureMonths++;
  }

  const paymentRate = expectedTotal > 0
    ? Math.min(totalCollected / expectedTotal, 1)
    : 0;

  return {
    leaseId: lease.id,
    tenantId: lease.tenant_id ?? null,
    propertyId: lease.property_id ?? null,
    currency,
    months,
    expectedTotal: round2(expectedTotal),
    tenantPaid: round2(tenantPaid),
    aidReceived: round2(aidReceived),
    otherPaid: round2(otherPaid),
    debtPlanExpected: round2(debtPlanExpected),
    debtPlanPaid: round2(debtPlanPaid),
    totalCollected: round2(totalCollected),
    cappedCollected: round2(cappedCollected),
    remaining: round2(remaining),
    surplus: round2(surplus),
    tenantRemaining: round2(tenantRemaining),
    paidMonths,
    partialMonths,
    lateMonths,
    futureMonths,
    paymentRate,
    paymentRateDisplay: round2(paymentRate * 100),
  };
}

// ---------------------------------------------------------------------------
// 3) Portfolio aggregate (multi-currency safe)
// ---------------------------------------------------------------------------

export type ComputePortfolioOptions = ComputeLeaseOptions & {
  /** Optional date range filter applied to monthly rows. */
  from?: Date | string | null;
  to?: Date | string | null;
};

/**
 * Compute portfolio-wide totals split by currency.
 * Currencies are NEVER mixed.
 */
export function computePortfolioLedger(
  leases: LedgerLeaseInput[],
  payments: LedgerPaymentInput[],
  opts: ComputePortfolioOptions = {},
): PortfolioLedger {
  const fromIso = opts.from
    ? typeof opts.from === "string" ? opts.from : ymd(opts.from)
    : null;
  const toIso = opts.to
    ? typeof opts.to === "string" ? opts.to : ymd(opts.to)
    : null;

  // Group payments + plans/allocs per lease (allocations are per-tenant but
  // per-tenant grouping happens via opts.plans/allocations passed by caller).
  const paymentsByLease = new Map<string, LedgerPaymentInput[]>();
  for (const p of payments) {
    const k = p.lease_id ?? "__unattached__";
    const arr = paymentsByLease.get(k) ?? [];
    arr.push(p);
    paymentsByLease.set(k, arr);
  }

  const leaseLedgers: LedgerLease[] = [];
  for (const lease of leases) {
    const ll = computeLeaseLedger(
      lease,
      [
        ...(paymentsByLease.get(lease.id) ?? []),
        ...(paymentsByLease.get("__unattached__") ?? []),
      ],
      opts,
    );
    // Apply optional date filter to months.
    if (fromIso || toIso) {
      ll.months = ll.months.filter((m) => {
        if (fromIso && m.periodStart < fromIso) return false;
        if (toIso && m.periodStart > toIso) return false;
        return true;
      });
      // Recompute lease totals from filtered months for currency aggregation.
      let expectedTotal = 0, tenantPaid = 0, aidReceived = 0, otherPaid = 0,
        debtPlanExpected = 0, debtPlanPaid = 0, totalCollected = 0,
        cappedCollected = 0, remaining = 0, surplus = 0, tenantRemaining = 0;
      let paidMonths = 0, partialMonths = 0, lateMonths = 0, futureMonths = 0;
      for (const m of ll.months) {
        expectedTotal += m.expectedTotal;
        tenantPaid += m.tenantPaid;
        aidReceived += m.aidReceived;
        otherPaid += m.otherPaid;
        debtPlanExpected += m.debtPlanExpected;
        debtPlanPaid += m.debtPlanPaid;
        totalCollected += m.totalCollected;
        cappedCollected += m.cappedCollected;
        remaining += m.remaining;
        surplus += m.surplus;
        tenantRemaining += m.tenantRemaining;
        if (m.status === "paid") paidMonths++;
        else if (m.status === "partial") partialMonths++;
        else if (m.status === "late" || m.status === "unpaid") lateMonths++;
        else if (m.status === "future") futureMonths++;
      }
      ll.expectedTotal = round2(expectedTotal);
      ll.tenantPaid = round2(tenantPaid);
      ll.aidReceived = round2(aidReceived);
      ll.otherPaid = round2(otherPaid);
      ll.debtPlanExpected = round2(debtPlanExpected);
      ll.debtPlanPaid = round2(debtPlanPaid);
      ll.totalCollected = round2(totalCollected);
      ll.cappedCollected = round2(cappedCollected);
      ll.remaining = round2(remaining);
      ll.surplus = round2(surplus);
      ll.tenantRemaining = round2(tenantRemaining);
      ll.paidMonths = paidMonths;
      ll.partialMonths = partialMonths;
      ll.lateMonths = lateMonths;
      ll.futureMonths = futureMonths;
      const rate = ll.expectedTotal > 0
        ? Math.min(ll.totalCollected / ll.expectedTotal, 1)
        : 0;
      ll.paymentRate = rate;
      ll.paymentRateDisplay = round2(rate * 100);
    }
    leaseLedgers.push(ll);
  }

  // Group by currency.
  const byCurr = new Map<string, LedgerCurrencyTotals>();
  for (const ll of leaseLedgers) {
    const cur = ll.currency;
    const existing = byCurr.get(cur) ?? {
      currency: cur,
      expectedTotal: 0,
      tenantPaid: 0,
      aidReceived: 0,
      otherPaid: 0,
      debtPlanExpected: 0,
      debtPlanPaid: 0,
      totalCollected: 0,
      cappedCollected: 0,
      remaining: 0,
      surplus: 0,
      paymentRate: 0,
      paymentRateDisplay: 0,
      leaseCount: 0,
      lateLeaseCount: 0,
    };
    existing.expectedTotal += ll.expectedTotal;
    existing.tenantPaid += ll.tenantPaid;
    existing.aidReceived += ll.aidReceived;
    existing.otherPaid += ll.otherPaid;
    existing.debtPlanExpected += ll.debtPlanExpected;
    existing.debtPlanPaid += ll.debtPlanPaid;
    existing.totalCollected += ll.totalCollected;
    existing.cappedCollected += ll.cappedCollected;
    existing.remaining += ll.remaining;
    existing.surplus += ll.surplus;
    existing.leaseCount += 1;
    if (ll.lateMonths > 0) existing.lateLeaseCount += 1;
    byCurr.set(cur, existing);
  }
  const byCurrency = Array.from(byCurr.values()).map((c) => {
    const rate = c.expectedTotal > 0
      ? Math.min(c.totalCollected / c.expectedTotal, 1)
      : 0;
    return {
      ...c,
      expectedTotal: round2(c.expectedTotal),
      tenantPaid: round2(c.tenantPaid),
      aidReceived: round2(c.aidReceived),
      otherPaid: round2(c.otherPaid),
      debtPlanExpected: round2(c.debtPlanExpected),
      debtPlanPaid: round2(c.debtPlanPaid),
      totalCollected: round2(c.totalCollected),
      cappedCollected: round2(c.cappedCollected),
      remaining: round2(c.remaining),
      surplus: round2(c.surplus),
      paymentRate: rate,
      paymentRateDisplay: round2(rate * 100),
    };
  });

  return { leases: leaseLedgers, byCurrency };
}

// ---------------------------------------------------------------------------
// 4) Payment breakdown (used by Finances)
// ---------------------------------------------------------------------------

/**
 * Categorize a list of payments into rental income vs. other buckets.
 * - rent / aid → rentalIncome (recurring revenue).
 * - deposit, fees, other, seasonal → reported separately.
 */
export function computePaymentBreakdown(
  payments: LedgerPaymentInput[],
): PaymentBreakdown {
  let rent = 0, aid = 0, deposit = 0, fees = 0, debt = 0, other = 0;
  for (const p of payments) {
    const amt = toMoney(p.amount);
    if (amt <= 0) continue;
    const cat = (p.category ?? "rent") as string;
    switch (cat) {
      case "rent": rent += amt; break;
      case "aid": aid += amt; break;
      case "deposit": deposit += amt; break;
      case "fees": fees += amt; break;
      case "debt":
      case "debt_repayment":
        debt += amt; break;
      default: other += amt;
    }
  }
  const rentalIncome = round2(rent + aid);
  const grand = round2(rent + aid + deposit + fees + debt + other);
  return {
    rent: round2(rent),
    aid: round2(aid),
    deposit: round2(deposit),
    fees: round2(fees),
    debt: round2(debt),
    other: round2(other),
    rentalIncome,
    grand,
  };
}
