// Repayment plan engine — non-invasive layer on top of existing payments/leases.
//
// A repayment plan stores a tenant debt that is reimbursed monthly,
// optionally bundled with the rent. We DO NOT modify the rent itself or
// existing payment categories, so all current accounting (receipts, APL,
// situations, alerts) keeps working unchanged.
//
// The plan tracks total_debt and computes "repaid" by summing
// repayment_allocations rows. A "rent" payment can be split: the planner
// caller decides how much of an incoming payment goes to the debt
// (priority) vs the rent — see allocateIncomingPayment().

import { supabase } from "@/integrations/supabase/client";

export type RepaymentPlanStatus = "active" | "completed" | "cancelled" | "paused";

export type RepaymentPlan = {
  id: string;
  entity_id: string;
  tenant_id: string;
  lease_id: string | null;
  total_debt: number;
  monthly_amount: number;
  start_date: string;
  end_date: string | null;
  include_in_rent: boolean;
  status: RepaymentPlanStatus;
  note: string | null;
  created_at: string;
  updated_at: string;
};

export type RepaymentAllocation = {
  id: string;
  entity_id: string;
  plan_id: string;
  payment_id: string | null;
  amount: number;
  allocated_on: string;
  note: string | null;
  created_at: string;
};

export type PlanSummary = {
  plan: RepaymentPlan;
  totalRepaid: number;
  remaining: number;
  progress: number; // 0..1
  monthlyExpectedNow: number; // current monthly installment (capped at remaining)
  estimatedEndDate: string | null;
  isCompleted: boolean;
};

/** Sum allocations for a plan and derive a summary view. */
export function summarizePlan(
  plan: RepaymentPlan,
  allocations: RepaymentAllocation[],
): PlanSummary {
  const totalRepaid = allocations
    .filter((a) => a.plan_id === plan.id)
    .reduce((s, a) => s + Number(a.amount || 0), 0);
  const remaining = Math.max(0, Number(plan.total_debt) - totalRepaid);
  const progress = plan.total_debt > 0 ? Math.min(1, totalRepaid / Number(plan.total_debt)) : 0;
  const monthlyExpectedNow = Math.min(Number(plan.monthly_amount), remaining);
  const isCompleted = remaining <= 0;

  let estimatedEndDate: string | null = plan.end_date;
  if (!isCompleted && Number(plan.monthly_amount) > 0) {
    const monthsLeft = Math.ceil(remaining / Number(plan.monthly_amount));
    const start = new Date(plan.start_date + "T00:00:00");
    const end = new Date(start.getFullYear(), start.getMonth() + monthsLeft - 1, 1);
    estimatedEndDate = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-01`;
  }

  return { plan, totalRepaid, remaining, progress, monthlyExpectedNow, estimatedEndDate, isCompleted };
}

/** True if the plan is active and the period is on or after start_date. */
export function isPlanActiveForMonth(plan: RepaymentPlan, periodStart: Date): boolean {
  if (plan.status !== "active") return false;
  const start = new Date(plan.start_date + "T00:00:00");
  const ps = new Date(periodStart.getFullYear(), periodStart.getMonth(), 1);
  const startMonth = new Date(start.getFullYear(), start.getMonth(), 1);
  return ps >= startMonth;
}

/**
 * Allocate an incoming payment between debt and rent.
 * Priority: debt first (when plan active and bundled), then rent.
 * Returns the amount that should go to the plan; remainder is the rent payment.
 */
export function allocateIncomingPayment(
  incoming: number,
  planMonthlyDue: number, // 0 if no active bundled plan
  planRemaining: number,
): { toDebt: number; toRent: number } {
  if (incoming <= 0) return { toDebt: 0, toRent: 0 };
  const debtTarget = Math.min(planMonthlyDue, planRemaining);
  const toDebt = Math.min(incoming, debtTarget);
  const toRent = Math.max(0, incoming - toDebt);
  return { toDebt, toRent };
}

/** Fetch active plan(s) for a tenant. */
export async function fetchTenantPlans(
  entityId: string,
  tenantId: string,
): Promise<{ plans: RepaymentPlan[]; allocations: RepaymentAllocation[] }> {
  const { data: plans, error: pErr } = await supabase
    .from("repayment_plans")
    .select("*")
    .eq("entity_id", entityId)
    .eq("tenant_id", tenantId)
    // Hide archived records from operational list; archived data remains available for audit.
    .is("archived_at", null)
    .order("created_at", { ascending: false });
  if (pErr) throw pErr;

  const planIds = (plans ?? []).map((p) => p.id);
  let allocations: RepaymentAllocation[] = [];
  if (planIds.length > 0) {
    const { data: allocs, error: aErr } = await supabase
      .from("repayment_allocations")
      .select("*")
      .in("plan_id", planIds);
    if (aErr) throw aErr;
    allocations = (allocs ?? []) as RepaymentAllocation[];
  }
  return { plans: (plans ?? []) as RepaymentPlan[], allocations };
}

/** Create a new plan. */
export async function createPlan(input: {
  entity_id: string;
  tenant_id: string;
  lease_id: string | null;
  total_debt: number;
  monthly_amount: number;
  start_date: string;
  include_in_rent: boolean;
  note?: string | null;
}): Promise<RepaymentPlan> {
  const months = Math.ceil(input.total_debt / Math.max(1, input.monthly_amount));
  const start = new Date(input.start_date + "T00:00:00");
  const end = new Date(start.getFullYear(), start.getMonth() + months - 1, 1);
  const end_date = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-01`;

  const { data, error } = await supabase
    .from("repayment_plans")
    .insert({
      entity_id: input.entity_id,
      tenant_id: input.tenant_id,
      lease_id: input.lease_id,
      total_debt: input.total_debt,
      monthly_amount: input.monthly_amount,
      start_date: input.start_date,
      end_date,
      include_in_rent: input.include_in_rent,
      status: "active",
      note: input.note ?? null,
    })
    .select()
    .single();
  if (error) throw error;
  return data as RepaymentPlan;
}

/** Add an allocation row and auto-complete the plan if reimbursed. */
export async function addAllocation(input: {
  entity_id: string;
  plan_id: string;
  amount: number;
  payment_id?: string | null;
  allocated_on?: string;
  note?: string | null;
}): Promise<void> {
  const { error } = await supabase.from("repayment_allocations").insert({
    entity_id: input.entity_id,
    plan_id: input.plan_id,
    amount: input.amount,
    payment_id: input.payment_id ?? null,
    allocated_on: input.allocated_on ?? new Date().toISOString().slice(0, 10),
    note: input.note ?? null,
  });
  if (error) throw error;

  // Auto-complete if remaining = 0
  const { data: plan } = await supabase
    .from("repayment_plans")
    .select("total_debt, status")
    .eq("id", input.plan_id)
    .maybeSingle();
  if (!plan || plan.status !== "active") return;

  const { data: allocs } = await supabase
    .from("repayment_allocations")
    .select("amount")
    .eq("plan_id", input.plan_id);
  const total = (allocs ?? []).reduce((s, a) => s + Number(a.amount || 0), 0);
  if (total >= Number(plan.total_debt)) {
    await supabase
      .from("repayment_plans")
      .update({ status: "completed" })
      .eq("id", input.plan_id);
  }
}

/** Update plan status (pause / cancel / reactivate). */
export async function updatePlanStatus(planId: string, status: RepaymentPlanStatus): Promise<void> {
  const { error } = await supabase.from("repayment_plans").update({ status }).eq("id", planId);
  if (error) throw error;
}

/**
 * Compute the debt installment owed for a given month across active plans for
 * a tenant. Mirrors the logic used by TenantDetail / Dashboard so all surfaces
 * (TenantStatement, Receipts, BulkReceipts, Forecast) agree.
 *
 * Returns 0 if no active plan covers the month — tenants without plans stay
 * strictly unchanged.
 *
 * @param plans       Plans for this tenant (any status). Only "active" + bundled
 *                    (`include_in_rent`) ones contribute, unless `requireBundled`
 *                    is false (Forecast uses true to match receipt logic).
 * @param periodStart First day of the month (YYYY-MM-DD or Date).
 */
export function computeDebtInstallmentForMonth(
  plans: RepaymentPlan[] | null | undefined,
  periodStart: string | Date,
  opts: { requireBundled?: boolean } = {},
): number {
  if (!plans || plans.length === 0) return 0;
  const requireBundled = opts.requireBundled ?? true;
  const ps =
    typeof periodStart === "string"
      ? new Date(periodStart + "T00:00:00")
      : periodStart;
  const psMonth = new Date(ps.getFullYear(), ps.getMonth(), 1);

  let total = 0;
  for (const plan of plans) {
    if (plan.status !== "active") continue;
    if (requireBundled && !plan.include_in_rent) continue;
    const totalDebt = Number(plan.total_debt) || 0;
    const monthly = Number(plan.monthly_amount) || 0;
    if (totalDebt <= 0 || monthly <= 0) continue;
    const start = new Date(plan.start_date + "T00:00:00");
    if (isNaN(start.getTime())) continue;
    const startMonth = new Date(start.getFullYear(), start.getMonth(), 1);
    if (psMonth < startMonth) continue;
    const monthsSinceStart =
      (psMonth.getFullYear() - startMonth.getFullYear()) * 12 +
      (psMonth.getMonth() - startMonth.getMonth()) +
      1;
    const previous = (monthsSinceStart - 1) * monthly;
    if (previous >= totalDebt) continue;
    const installment = Math.min(monthly, totalDebt - previous);
    total += Math.max(0, installment);
  }
  return total;
}
