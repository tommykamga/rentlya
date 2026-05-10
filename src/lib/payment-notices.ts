// Payment notices (avis d'échéance) — client-side helpers.
//
// Build the structured "arrears + upcoming" breakdown for a lease and a target
// month. Used both for previewing/generating notices manually and for the PDF.
//
// LEGACY APL HANDLING — KEPT INTENTIONALLY
// ----------------------------------------
// This module pre-dates ledgerEngine and computes APL inline (aidActiveAt).
// It is preserved because the printed *notice* document must show aid as a
// separate line ("dont APL = X €") regardless of the canonical collected
// amount. Do NOT use these helpers for KPI / dashboard / status logic — the
// SOURCE OF TRUTH for collected/remaining is `src/lib/finance/ledgerEngine.ts`.
// If you need to display "what was actually collected", call computeLeaseLedger.

import { supabase } from "@/integrations/supabase/client";
import type { LeaseInput, TenantSituation } from "./tenant-situation";
import type { currency_code } from "@/types/db";
import {
  getMonthlyRentAt,
  getMonthlyChargesAt,
  type RevisionLike,
} from "./rent-revision";
import {
  computeLeaseLedger,
  type LedgerLeaseInput,
  type LedgerPaymentInput,
} from "./finance/ledgerEngine";
import type { RepaymentPlan, RepaymentAllocation } from "./repayment-plans";
import { FALLBACK_UI_CURRENCY } from "@/lib/format";

export type ArrearsLine = {
  /** YYYY-MM-01 */
  period: string;
  /** "avril 2026" */
  label: string;
  due: number;
  paid: number;
  remaining: number;
};

export type UpcomingLine = {
  period: string;
  label: string;
  rent: number;
  charges: number;
  /** Aid expected for this month (informational only). */
  aid: number;
  /** Aid actually received (explicit payments only). */
  aid_received?: number;
  aid_payee: "landlord" | "tenant" | string;
  /** Bundled debt expected for this month (include_in_rent=true only). */
  debt?: number;
  /** Total due for this month (expectedTotal). */
  total_due?: number;
  /** Collected total for this month (collectedTotal). */
  total_paid?: number;
  /** Remaining total for this month (remainingTotal). */
  remaining?: number;
  /** Legacy field kept: should now equal total_due (never subtract expected aid). */
  net: number;
};

export type NoticeBreakdown = {
  arrears: ArrearsLine[];
  upcoming: UpcomingLine;
  currency: currency_code | string;
};

export type PaymentNotice = {
  id: string;
  entity_id: string;
  lease_id: string | null;
  tenant_id: string | null;
  property_id: string | null;
  type: "notice";
  status: string;
  number: string | null;
  amount: number;
  currency: string;
  period_start: string;
  period_end: string;
  issued_on: string;
  arrears_breakdown: NoticeBreakdown | null;
  arrears_total: number | null;
  upcoming_amount: number | null;
  custom_message: string | null;
  due_date: string | null;
  last_sent_at: string | null;
  last_sent_channel: string | null;
  auto_generated: boolean;
};

const FR_MONTHS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

export function frMonthLabel(d: Date): string {
  return `${FR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function aidActiveAt(lease: LeaseInput, d: Date): number {
  if (!lease.housing_aid_enabled) return 0;
  if ((lease.housing_aid_payee ?? "landlord") !== "landlord") return 0;
  const amt = Number(lease.housing_aid_amount ?? 0) || 0;
  if (amt <= 0) return 0;
  const ms = new Date(d.getFullYear(), d.getMonth(), 1);
  if (lease.housing_aid_start_date) {
    const s = new Date(lease.housing_aid_start_date + "T00:00:00");
    const sm = new Date(s.getFullYear(), s.getMonth(), 1);
    if (ms < sm) return 0;
  }
  if (lease.housing_aid_end_date) {
    const e = new Date(lease.housing_aid_end_date + "T00:00:00");
    const em = new Date(e.getFullYear(), e.getMonth(), 1);
    if (ms > em) return 0;
  }
  return amt;
}

/** Build a notice breakdown — montants exclusivement via computeLeaseLedger. */
export function buildNoticeBreakdown(args: {
  lease: LeaseInput;
  /**
   * @deprecated Ignoré (Sprint 5.2 bis). Conservé optionnel pour compatibilité d’appels tiers.
   */
  situation?: TenantSituation;
  targetMonth: Date; // any date in M+1
  currency: currency_code | string;
  /** Optional DB-stored rent revisions for this lease — used to compute the upcoming month rent/charges. */
  revisions?: RevisionLike[] | null;
  /** Payments for the tenant/lease (all categories). */
  payments?: LedgerPaymentInput[] | null;
  /** Repayment plans for this tenant (all statuses). */
  plans?: RepaymentPlan[] | null;
  /** Repayment allocations for the tenant plans. */
  allocations?: RepaymentAllocation[] | null;
}): { breakdown: NoticeBreakdown; arrearsTotal: number; upcomingNet: number; total: number; dueDate: string } {
  const { lease, targetMonth, currency, revisions, payments, plans, allocations } = args;
  const targetMs = new Date(targetMonth.getFullYear(), targetMonth.getMonth(), 1);

  // Ensure ledger includes the target month even if it's in the future.
  const today = new Date(targetMs.getFullYear(), targetMs.getMonth() + 1, 0);
  const leaseForLedger: LedgerLeaseInput = {
    id: lease.id,
    start_date: lease.start_date,
    end_date: lease.end_date ?? null,
    rent: lease.rent,
    charges: lease.charges ?? 0,
    due_day: lease.due_day ?? 5,
    frequency: lease.frequency ?? "monthly",
    // Optional fields (safe to omit if absent)
    housing_aid_enabled: lease.housing_aid_enabled ?? null,
    housing_aid_amount: lease.housing_aid_amount ?? null,
    housing_aid_payee: lease.housing_aid_payee ?? null,
    housing_aid_start_date: lease.housing_aid_start_date ?? null,
    housing_aid_end_date: lease.housing_aid_end_date ?? null,
  };
  const ll = computeLeaseLedger(leaseForLedger, payments ?? [], {
    today,
    revisions: revisions ?? undefined,
    plans: plans ?? undefined,
    allocations: allocations ?? undefined,
    currencyFallback: typeof currency === "string" && currency ? currency : FALLBACK_UI_CURRENCY,
  });

  const targetIso = ymd(targetMs);

  const arrears: ArrearsLine[] = [];
  for (const m of ll.months) {
    const ps = new Date(m.periodStart + "T00:00:00");
    if (ps >= targetMs) continue;
    if (m.remainingTotal <= 0) continue;
    arrears.push({
      period: m.periodStart,
      label: frMonthLabel(ps),
      due: m.expectedTotal,
      paid: m.collectedTotal,
      remaining: m.remainingTotal,
    });
  }
  const arrearsTotal = arrears.reduce((s, a) => s + a.remaining, 0);

  // Upcoming month from ledgerEngine (no expected aid deduction).
  const month =
    ll.months.find((m) => m.periodStart === targetIso) ?? null;

  // Fallback (should be rare): use revision engine for rent/charges, but never deduct expected aid.
  const rent = month ? month.expectedRent : getMonthlyRentAt(lease, targetMs, revisions);
  const charges = month ? month.expectedCharges : getMonthlyChargesAt(lease, targetMs, revisions);
  const aidExpected = month ? month.aidExpected : aidActiveAt(lease, targetMs);
  const aidReceived = month ? month.aidReceived : 0;
  const debt = month ? month.expectedDebt : 0;
  const totalDue = month ? month.expectedTotal : Math.max(0, rent + charges + debt);
  const totalPaid = month ? month.collectedTotal : 0;
  const remaining = month ? month.remainingTotal : Math.max(0, totalDue - totalPaid);

  const upcoming: UpcomingLine = {
    period: ymd(targetMs),
    label: frMonthLabel(targetMs),
    rent,
    charges,
    aid: aidExpected,
    aid_received: aidReceived,
    aid_payee: lease.housing_aid_payee ?? "landlord",
    debt,
    total_due: totalDue,
    total_paid: totalPaid,
    remaining,
    net: totalDue,
  };

  const dueDay = Number(lease.due_day ?? 5) || 5;
  const dueDate = ymd(new Date(targetMs.getFullYear(), targetMs.getMonth(), dueDay));

  const upcomingNet = upcoming.net;
  return {
    breakdown: { arrears, upcoming, currency },
    arrearsTotal,
    upcomingNet,
    total: arrearsTotal + upcomingNet,
    dueDate,
  };
}

/** List notices for a tenant. */
export async function listTenantNotices(
  entityId: string,
  tenantId: string,
): Promise<PaymentNotice[]> {
  const { data, error } = await supabase
    .from("receipts")
    .select(
      "id, entity_id, lease_id, tenant_id, property_id, type, status, number, amount, currency, period_start, period_end, issued_on, arrears_breakdown, arrears_total, upcoming_amount, custom_message, due_date, last_sent_at, last_sent_channel, auto_generated",
    )
    .eq("entity_id", entityId)
    .eq("tenant_id", tenantId)
    .eq("type", "notice")
    .order("period_start", { ascending: false })
    .limit(36);
  if (error) throw error;
  return (data ?? []) as unknown as PaymentNotice[];
}

export type CreateNoticeInput = {
  entity_id: string;
  lease_id: string;
  tenant_id: string;
  property_id: string | null;
  period_start: string;
  period_end: string;
  amount: number;
  currency: currency_code | string;
  arrears_breakdown: NoticeBreakdown;
  arrears_total: number;
  upcoming_amount: number;
  due_date: string;
  custom_message?: string | null;
  number?: string | null;
};

export async function createOrUpdateNotice(
  input: CreateNoticeInput,
): Promise<PaymentNotice> {
  // Anti-duplicate: try insert, fallback to update if violation
  const number =
    input.number ??
    `NOT-${input.period_start.slice(0, 4)}${input.period_start.slice(5, 7)}-${input.lease_id.slice(0, 6)}`;

  const insertPayload = {
    entity_id: input.entity_id,
    lease_id: input.lease_id,
    tenant_id: input.tenant_id,
    property_id: input.property_id,
    type: "notice" as const,
    status: "draft",
    period_start: input.period_start,
    period_end: input.period_end,
    amount: input.amount,
    currency: input.currency,
    number,
    arrears_breakdown: input.arrears_breakdown as unknown,
    arrears_total: input.arrears_total,
    upcoming_amount: input.upcoming_amount,
    due_date: input.due_date,
    custom_message: input.custom_message ?? null,
    auto_generated: false,
  };

  const { data, error } = await supabase
    .from("receipts")
    .insert(insertPayload as unknown as Record<string, unknown>)
    .select(
      "id, entity_id, lease_id, tenant_id, property_id, type, status, number, amount, currency, period_start, period_end, issued_on, arrears_breakdown, arrears_total, upcoming_amount, custom_message, due_date, last_sent_at, last_sent_channel, auto_generated",
    )
    .maybeSingle();

  const code = (error as unknown as { code?: string }).code ?? null;
  if (error && code === "23505") {
    // Already exists — update existing
    const { data: existing } = await supabase
      .from("receipts")
      .select("id")
      .eq("lease_id", input.lease_id)
      .eq("type", "notice")
      .eq("period_start", input.period_start)
      .maybeSingle();
    if (!existing?.id) throw error;
    const { data: upd, error: updErr } = await supabase
      .from("receipts")
      .update({
        amount: input.amount,
        arrears_breakdown: input.arrears_breakdown as unknown,
        arrears_total: input.arrears_total,
        upcoming_amount: input.upcoming_amount,
        due_date: input.due_date,
        custom_message: input.custom_message ?? null,
      })
      .eq("id", existing.id)
      .select(
        "id, entity_id, lease_id, tenant_id, property_id, type, status, number, amount, currency, period_start, period_end, issued_on, arrears_breakdown, arrears_total, upcoming_amount, custom_message, due_date, last_sent_at, last_sent_channel, auto_generated",
      )
      .maybeSingle();
    if (updErr) throw updErr;
    return upd as unknown as PaymentNotice;
  }
  if (error) throw error;
  return data as unknown as PaymentNotice;
}

export async function updateNotice(
  id: string,
  patch: Partial<{
    custom_message: string | null;
    due_date: string;
    arrears_breakdown: NoticeBreakdown;
    arrears_total: number;
    upcoming_amount: number;
    amount: number;
    status: string;
  }>,
): Promise<void> {
  const { error } = await supabase
    .from("receipts")
    .update(patch as unknown as Record<string, unknown>)
    .eq("id", id);
  if (error) throw error;
}

export async function logNoticeSend(args: {
  entity_id: string;
  receipt_id: string;
  tenant_id: string;
  lease_id: string | null;
  period_start: string;
  channel: "email" | "whatsapp" | "manual";
  recipient: string | null;
  status?: "sent" | "failed" | "skipped";
  error?: string | null;
  triggered_by?: "auto" | "manual";
}): Promise<void> {
  await supabase.from("notice_send_logs").insert({
    entity_id: args.entity_id,
    receipt_id: args.receipt_id,
    tenant_id: args.tenant_id,
    lease_id: args.lease_id,
    period_start: args.period_start,
    channel: args.channel,
    status: args.status ?? "sent",
    recipient: args.recipient,
    error: args.error ?? null,
    triggered_by: args.triggered_by ?? "manual",
  } as Record<string, unknown>);

  if ((args.status ?? "sent") === "sent") {
    await supabase
      .from("receipts")
      .update({
        last_sent_at: new Date().toISOString(),
        last_sent_channel: args.channel,
      } as Record<string, unknown>)
      .eq("id", args.receipt_id);
  }
}

/** Trigger the edge function manually for the current user's entity. */
export async function runMonthlyNoticesNow(entityId: string) {
  const { data, error } = await supabase.functions.invoke(
    "generate-monthly-notices",
    { body: { entityId, force: true, sendNow: false } },
  );
  if (error) throw error;
  return data;
}
