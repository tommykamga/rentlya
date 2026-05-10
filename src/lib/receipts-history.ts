// Utilities to materialize monthly receipts/notices for a tenant lease,
// from lease.start_date up to current month, and to auto-link existing
// payments to the corresponding receipt by period.
//
// Idempotent: re-running never duplicates rows. Uses the tuple
// (lease_id, period_start, type) as the dedup key.
//
// Sprint 2 — Document coherence rule:
//   For each month, only ONE document type is materialized:
//     • paid in full        → "receipt"  (quittance)
//     • partial payment     → "receipt"  (reçu de paiement partiel — same enum, UI differentiates by remaining)
//     • unpaid / late /
//       upcoming month      → "notice"   (avis d'échéance)
//   We never create both a receipt AND a notice for the same period anymore.
//   Existing rows are preserved (non-destructive): if a row already exists for
//   the "wrong" type, it is left untouched but the correct type is also created
//   if missing. Stale amounts are still realigned to the latest revision.

import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import type { currency_code, receipt_type } from "@/types/db";
import { getMonthlyAmountAt, type RevisionLike } from "./rent-revision";
import {
  computeLeaseMonthLedger,
  type LedgerLeaseInput,
  type LedgerPaymentInput,
} from "./finance/ledgerEngine";

type Lease = {
  id: string;
  entity_id: string;
  tenant_id: string;
  property_id: string;
  rent: number;
  charges: number;
  start_date: string;
  end_date: string | null;
  due_day?: number | null;
  frequency: string;
  status: string;
  housing_aid_enabled?: boolean | null;
  housing_aid_amount?: number | null;
  housing_aid_payee?: string | null;
  housing_aid_start_date?: string | null;
  housing_aid_end_date?: string | null;
  properties?: { currency: currency_code; name?: string } | null;
};

type ReceiptRow = Pick<Tables<"receipts">, "id" | "period_start" | "type" | "amount">;
type ReceiptTypeOnlyRow = Pick<Tables<"receipts">, "id" | "period_start">;
type PaymentMonthRow = Pick<
  Tables<"payments">,
  "amount" | "paid_on" | "period_start" | "category"
>;
type PaymentLinkRow = Pick<
  Tables<"payments">,
  "id" | "paid_on" | "period_start" | "category"
>;

export type GenerateResult = {
  createdReceipts: number;
  createdNotices: number;
  linkedPayments: number;
  skipped: number;
};

/** Format YYYY-MM-DD without timezone surprises. */
function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Build receipt number like "QUI-202604-abc123". */
function buildNumber(prefix: "QUI" | "NOT", periodStart: Date, leaseId: string) {
  const y = periodStart.getFullYear();
  const m = String(periodStart.getMonth() + 1).padStart(2, "0");
  return `${prefix}-${y}${m}-${leaseId.slice(0, 6)}`;
}

/**
 * Generate missing monthly receipts/notices for a single lease
 * from lease.start_date to current month, then auto-link payments by period.
 */
export async function generateLeaseHistory(leaseId: string): Promise<GenerateResult> {
  const result: GenerateResult = {
    createdReceipts: 0,
    createdNotices: 0,
    linkedPayments: 0,
    skipped: 0,
  };

  // 1. Load lease + property
  const { data: lease, error: leaseErr } = await supabase
    .from("leases")
    .select(
      "id, entity_id, tenant_id, property_id, rent, charges, start_date, end_date, due_day, frequency, status, housing_aid_enabled, housing_aid_amount, housing_aid_payee, housing_aid_start_date, housing_aid_end_date, properties(currency, name)",
    )
    .eq("id", leaseId)
    .maybeSingle<Lease>();

  if (leaseErr) throw leaseErr;
  if (!lease) throw new Error("Lease not found");
  if (lease.frequency !== "monthly") {
    // Only monthly leases produce a regular receipt history for now.
    return result;
  }

  const currency =
    (lease.properties?.currency as currency_code | undefined) ?? "XAF";

  // 1b. Load DB rent revisions for this lease (Sprint 2 — DB revisions
  //     must drive the monthly amount, with legacy XAF fallback inside
  //     getMonthlyAmountAt).
  const { data: revData } = await supabase
    .from("rent_revisions")
    .select("effective_date, new_rent, new_charges")
    .eq("lease_id", lease.id)
    .order("effective_date", { ascending: true });
  const revisions = (revData ?? []) as RevisionLike[];

  // 2. Build month range
  const start = new Date(lease.start_date + "T00:00:00");
  const today = new Date();
  const lastBoundary = lease.end_date
    ? new Date(lease.end_date + "T00:00:00")
    : today;
  const last = lastBoundary < today ? lastBoundary : today;

  const months: { periodStart: Date; periodEnd: Date }[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const stop = new Date(last.getFullYear(), last.getMonth(), 1);
  while (cursor <= stop) {
    const ps = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const pe = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    months.push({ periodStart: ps, periodEnd: pe });
    cursor.setMonth(cursor.getMonth() + 1);
  }

  // 3. Load existing receipts for this lease
  const { data: existing } = await supabase
    .from("receipts")
    .select("id, period_start, type, amount")
    .eq("lease_id", lease.id);

  const existingByKey = new Map<string, { id: string; amount: number }>();
  for (const r of (existing ?? []) as ReceiptRow[]) {
    existingByKey.set(`${r.type}|${r.period_start}`, {
      id: r.id,
      amount: Number(r.amount),
    });
  }

  // 3b. Load payments per month so we can decide which document type to create.
  // Use the same doctrine everywhere: rent sources = rent + (explicit aid if recorded).
  const { data: payRows } = await supabase
    .from("payments")
    .select("amount, paid_on, period_start, category")
    .eq("lease_id", lease.id)
    .in("category", ["rent", "aid"]);

  // Group raw payment rows by month; the month ledger will decide what counts as collected.
  const paysByMonth = new Map<string, LedgerPaymentInput[]>(); // "YYYY-MM" → rows
  for (const p of (payRows ?? []) as PaymentMonthRow[]) {
    const ref = (p.period_start ?? p.paid_on)?.slice(0, 7);
    if (!ref) continue;
    const arr = paysByMonth.get(ref) ?? [];
    arr.push({
      amount: p.amount,
      paid_on: p.paid_on,
      period_start: p.period_start,
      category: p.category,
    });
    paysByMonth.set(ref, arr);
  }

  const todayMonth = `${today.getFullYear()}-${String(
    today.getMonth() + 1,
  ).padStart(2, "0")}`;

  // 4. Insert missing rows AND realign stale amounts (rent revision).
  //    NEW RULE: only one type per month based on paid status.
  const toInsert: TablesInsert<"receipts">[] = [];
  for (const m of months) {
    const ps = ymd(m.periodStart);
    const pe = ymd(m.periodEnd);
    const ym = ps.slice(0, 7);
    const monthlyAmount = getMonthlyAmountAt(lease, m.periodStart, revisions);
    const monthLedger = computeLeaseMonthLedger(
      lease as unknown as LedgerLeaseInput,
      m.periodStart,
      paysByMonth.get(ym) ?? [],
      { revisions },
    );
    const collected = monthLedger.totalCollected;

    // Decide expected document type for this month.
    //   paid >= due  → "receipt" (quittance complete)
    //   partial      → "receipt" (UI shows "reçu partiel")
    //   nothing paid → "notice"  (avis d'échéance)
    // Future months (> current month) should also be a "notice" (upcoming).
    const isFuture = ym > todayMonth;
    const expectedType: receipt_type =
      isFuture || collected <= 0 ? "notice" : "receipt";

    // Realign stale amount on ANY existing row for this period.
    for (const type of ["notice", "receipt"] as const) {
      const found = existingByKey.get(`${type}|${ps}`);
      if (found && Number(found.amount) !== monthlyAmount) {
        await supabase
          .from("receipts")
          .update({ amount: monthlyAmount })
          .eq("id", found.id);
      }
    }

    // Create the expected document if missing.
    const expectedKey = `${expectedType}|${ps}`;
    if (!existingByKey.has(expectedKey)) {
      toInsert.push({
        entity_id: lease.entity_id,
        lease_id: lease.id,
        tenant_id: lease.tenant_id,
        property_id: lease.property_id,
        type: expectedType,
        status: "draft",
        period_start: ps,
        period_end: pe,
        amount: monthlyAmount,
        currency,
        number: buildNumber(
          expectedType === "notice" ? "NOT" : "QUI",
          m.periodStart,
          lease.id,
        ),
      });
      if (expectedType === "notice") result.createdNotices++;
      else result.createdReceipts++;
    } else {
      result.skipped++;
    }
  }

  if (toInsert.length > 0) {
    const { error: insErr } = await supabase.from("receipts").insert(toInsert);
    if (insErr) {
      // 23505 = unique violation → benign, count as skipped
      const code =
        insErr && typeof insErr === "object" && "code" in insErr
          ? (insErr as { code?: unknown }).code
          : null;
      if (code !== "23505") throw insErr;
    }
  }

  // 5. Auto-link existing rent payments (with no receipt_id) to the matching
  //    "receipt" row of the same lease + month.
  const { data: receiptRows } = await supabase
    .from("receipts")
    .select("id, period_start")
    .eq("lease_id", lease.id)
    .eq("type", "receipt");

  const monthIndex = new Map<string, string>(); // "YYYY-MM" -> receipt id
  for (const r of (receiptRows ?? []) as ReceiptTypeOnlyRow[]) {
    monthIndex.set(r.period_start.slice(0, 7), r.id);
  }

  const { data: orphanPayments } = await supabase
    .from("payments")
    .select("id, paid_on, period_start, category")
    .eq("lease_id", lease.id)
    .is("receipt_id", null)
    .eq("category", "rent");

  for (const p of (orphanPayments ?? []) as PaymentLinkRow[]) {
    const ref = (p.period_start ?? p.paid_on)?.slice(0, 7);
    if (!ref) continue;
    const targetId = monthIndex.get(ref);
    if (!targetId) continue;
    const { error } = await supabase
      .from("payments")
      .update({ receipt_id: targetId })
      .eq("id", p.id);
    if (!error) result.linkedPayments++;
  }

  // 6. Refresh receipt status (paid / partial / draft) based on payments.
  for (const r of (receiptRows ?? []) as ReceiptTypeOnlyRow[]) {
    const { data: paidAmount } = await supabase.rpc("receipt_paid_rent_amount", {
      _receipt: r.id,
    });
    const paid = Number(paidAmount ?? 0);
    const { data: full } = await supabase
      .from("receipts")
      .select("amount, status")
      .eq("id", r.id)
      .maybeSingle();
    if (!full) continue;
    const target =
      paid >= Number(full.amount) && Number(full.amount) > 0
        ? "paid"
        : paid > 0
          ? "sent"
          : "draft";
    if (full.status !== target) {
      await supabase.from("receipts").update({ status: target }).eq("id", r.id);
    }
  }

  return result;
}

/** Generate history for every active lease of a tenant. */
export async function generateTenantHistory(
  tenantId: string,
): Promise<GenerateResult> {
  const { data: leases } = await supabase
    .from("leases")
    .select("id")
    .eq("tenant_id", tenantId)
    .in("status", ["active", "ended"]);

  const total: GenerateResult = {
    createdReceipts: 0,
    createdNotices: 0,
    linkedPayments: 0,
    skipped: 0,
  };
  for (const l of leases ?? []) {
    const r = await generateLeaseHistory(l.id);
    total.createdReceipts += r.createdReceipts;
    total.createdNotices += r.createdNotices;
    total.linkedPayments += r.linkedPayments;
    total.skipped += r.skipped;
  }
  return total;
}
