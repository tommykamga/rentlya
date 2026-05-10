// Edge Function: generate-monthly-notices
//
// Génère et envoie les avis d'échéance du mois M+1.
// - Mode auto (cron quotidien) : exécute uniquement le dernier jour du mois (sauf si forceRun)
// - Mode manuel : POST { entityId?, force?: true, sendNow?: true }
//
// Sprint 6 — règle mono-document :
//   - mois payé complet (rent + debt installment) → AUCUNE ligne d'arriéré
//   - mois partiel → ligne d'arriéré uniquement si reste dû > 0
//   - mois impayé / futur → inclus dans l'avis
//
// L'avis intègre :
//   - les arriérés (mois antérieurs avec reste dû > 0, 1 ligne par mois)
//   - le mois M+1 (loyer + charges - aide logement bailleur + échéance dette)
//
// Anti-doublon : index unique (lease_id, period_start) WHERE type='notice'.
// Si l'avis existe déjà, on met à jour uniquement si les montants ont changé.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// ---- P0 anti-abuse caps (Sprint 7.2.1) ----
const MAX_LEASES_PER_RUN = 500;
const MAX_NOTICES_PER_RUN = 300;
const MAX_LOGS_PER_RUN = 500;
const DAILY_LIMIT_PER_ENTITY = 200; // generate-monthly-notices per entity/day

// ---- PII minimization helpers (Sprint 7.2.2) ----
function maskRecipient(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  if (v.includes("@")) {
    const [userRaw, domainRaw] = v.split("@");
    const user = (userRaw ?? "").trim();
    const domain = (domainRaw ?? "").trim();
    const domParts = domain.split(".");
    const domName = domParts[0] ?? "";
    const domTld = domParts.slice(1).join(".") || "";
    const userMasked =
      user.length <= 2 ? `${user[0] ?? "*"}***` : `${user.slice(0, 2)}***`;
    const domMasked =
      domName.length <= 2 ? `${domName[0] ?? "*"}***` : `${domName.slice(0, 2)}***`;
    return `${userMasked}@${domMasked}${domTld ? "." + domTld : ""}`;
  }
  const digits = v.replace(/\D/g, "");
  if (digits.length >= 7) {
    const keep = digits.length >= 12 ? 4 : 2;
    return `${"*".repeat(Math.max(0, digits.length - keep))}${digits.slice(-keep)}`;
  }
  return "[masked]";
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hashValue(value: string | null | undefined): Promise<string | null> {
  const v = (value ?? "").trim();
  if (!v) return null;
  return await sha256Hex(v);
}

function toErrorCode(err: unknown): string {
  const msg =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const m = String(msg || "").toLowerCase();
  if (m.includes("quota")) return "QUOTA_EXCEEDED";
  if (m.includes("insert") || m.includes("update")) return "DB_INSERT_FAILED";
  if (m.includes("email") || m.includes("resend")) return "EMAIL_SEND_FAILED";
  if (m.includes("sms") || m.includes("whatsapp")) return "SMS_SEND_FAILED";
  return "UNKNOWN_ERROR";
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

type Lease = {
  id: string;
  entity_id: string;
  tenant_id: string;
  property_id: string;
  start_date: string;
  end_date: string | null;
  rent: number;
  charges: number;
  due_day: number;
  housing_aid_enabled: boolean;
  housing_aid_amount: number;
  housing_aid_payee: string;
  housing_aid_start_date: string | null;
  housing_aid_end_date: string | null;
  properties: { name: string; currency: string } | null;
  tenants: { full_name: string; email: string | null; phone: string | null } | null;
  entities: { name: string; contact_email: string | null } | null;
};

type RentRevisionRow = {
  effective_date: string;
  new_rent: number | string;
  new_charges: number | string | null;
};

type RepaymentPlanRow = {
  id: string;
  tenant_id: string;
  total_debt: number | string;
  monthly_amount: number | string;
  start_date: string;
  status: string;
  include_in_rent: boolean;
};

type PaymentRow = {
  amount: number | string;
  paid_on: string | null;
  period_start: string | null;
  category: string | null;
};

type ReceiptRow = {
  id: string;
  amount: number | string;
  arrears_total: number | string | null;
  upcoming_amount: number | string | null;
  status: string | null;
};

type RepaymentAllocationRow = {
  plan_id: string;
  amount: number | string;
  allocated_on: string;
  created_at?: string | null;
  /** Optional legacy field observed in some datasets. */
  paid_at?: string | null;
};

// MUST stay in sync with src/lib/rent-revision.ts — legacy XAF +1000 rule
// applied on 2026-01-01. The DB `leases.rent` already stores the NEW rent;
// for any month strictly before this date on an XAF lease, we subtract 1000
// so historical arrears match what the UI / receipts have always shown.
const RENT_REVISION_DATE = "2026-01-01";
const RENT_REVISION_DELTA = 1000;

function toNumber(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function monthStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function monthEnd(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

function isLastDayOfMonth(d: Date): boolean {
  const tomorrow = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return tomorrow.getMonth() !== d.getMonth();
}

function frMonthLabel(d: Date): string {
  const months = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
  ];
  return `${months[d.getMonth()]} ${d.getFullYear()}`;
}

function aidActiveAt(lease: Lease, d: Date): number {
  if (!lease.housing_aid_enabled) return 0;
  if (lease.housing_aid_payee !== "landlord") return 0;
  const amt = toNumber(lease.housing_aid_amount ?? 0, 0);
  if (amt <= 0) return 0;
  const ms = monthStart(d);
  if (lease.housing_aid_start_date) {
    const s = monthStart(new Date(lease.housing_aid_start_date + "T00:00:00"));
    if (ms < s) return 0;
  }
  if (lease.housing_aid_end_date) {
    const e = monthStart(new Date(lease.housing_aid_end_date + "T00:00:00"));
    if (ms > e) return 0;
  }
  return amt;
}

/** Pick the most recent DB revision applicable on/before a period. */
function pickRevision(revisions: RentRevisionRow[], ps: Date): RentRevisionRow | null {
  let chosen: RentRevisionRow | null = null;
  for (const r of revisions) {
    if (!r?.effective_date) continue;
    const ed = new Date(r.effective_date + "T00:00:00");
    if (isNaN(ed.getTime())) continue;
    if (ed <= ps) {
      if (!chosen || r.effective_date > chosen.effective_date) chosen = r;
    }
  }
  return chosen;
}

/** Source of truth for rent at a given month. DB revisions take priority,
 *  then the legacy XAF -1000 rule for periods strictly before 2026-01-01. */
function getMonthlyRentAt(lease: Lease, ps: Date, revisions: RentRevisionRow[]): number {
  const rev = pickRevision(revisions, ps);
  if (rev) return toNumber(rev.new_rent ?? 0, 0);
  const baseRent = toNumber(lease.rent, 0);
  const currency = lease.properties?.currency ?? null;
  if (currency === "XAF") {
    const cutoff = new Date(RENT_REVISION_DATE + "T00:00:00");
    if (ps < cutoff) return Math.max(0, baseRent - RENT_REVISION_DELTA);
  }
  return baseRent;
}

function getMonthlyChargesAt(lease: Lease, ps: Date, revisions: RentRevisionRow[]): number {
  const rev = pickRevision(revisions, ps);
  if (rev) return toNumber(rev.new_charges ?? 0, 0);
  return toNumber(lease.charges, 0);
}

function getMonthlyAmountAt(lease: Lease, ps: Date, revisions: RentRevisionRow[]): number {
  return getMonthlyRentAt(lease, ps, revisions) + getMonthlyChargesAt(lease, ps, revisions);
}

/** Mirror of src/lib/repayment-plans.ts → computeDebtInstallmentForMonth.
 *  Only "active" + bundled (`include_in_rent`) plans contribute.
 *  Capped so total scheduled never exceeds total_debt. */
function computeDebtInstallmentForMonth(
  plans: RepaymentPlanRow[],
  periodStart: Date,
): number {
  if (!plans || plans.length === 0) return 0;
  const psMonth = new Date(periodStart.getFullYear(), periodStart.getMonth(), 1);
  let total = 0;
  for (const plan of plans) {
    if (plan.status !== "active") continue;
    if (!plan.include_in_rent) continue;
    const totalDebt = Number(plan.total_debt) || 0;
    const monthly = Number(plan.monthly_amount) || 0;
    if (totalDebt <= 0 || monthly <= 0) continue;
    const start = new Date(plan.start_date + "T00:00:00");
    if (isNaN(start.getTime())) continue;
    const startMonth = new Date(start.getFullYear(), start.getMonth(), 1);
    if (psMonth < startMonth) continue;
    const monthsSinceStart =
      (psMonth.getFullYear() - startMonth.getFullYear()) * 12 +
      (psMonth.getMonth() - startMonth.getMonth()) + 1;
    const previous = (monthsSinceStart - 1) * monthly;
    if (previous >= totalDebt) continue;
    const installment = Math.min(monthly, totalDebt - previous);
    total += Math.max(0, installment);
  }
  return total;
}

/** Sum repayment_allocations effectively credited up to and including a month.
 *  Uses allocated_on as the credit date. */
function allocationMonthKey(a: { paid_at?: string | null; created_at?: string | null; allocated_on?: string | null }): string | null {
  const paidAt = (a as Record<string, unknown>)["paid_at"];
  const paidAtIso = typeof paidAt === "string" ? paidAt : null;
  const src = paidAtIso ?? a.created_at ?? a.allocated_on ?? null;
  if (!src || src.length < 7) return null;
  return src.slice(0, 7);
}

function debtPaidForMonth(
  allocations: RepaymentAllocationRow[],
  planIds: Set<string>,
  monthKey: string,
): number {
  let total = 0;
  for (const a of allocations) {
    if (!planIds.has(a.plan_id)) continue;
    const k = allocationMonthKey(a);
    if (k !== monthKey) continue;
    total += toNumber(a.amount, 0);
  }
  return total;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  let lockAcquired = false;
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const CRON_SECRET = Deno.env.get("CRON_SECRET");
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);

    let body: unknown = {};
    if (req.method === "POST") {
      try { body = await req.json(); } catch (_) { body = {}; }
    }
    const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
    const force = !!b.force;
    const sendNow = b.sendNow !== false; // default true
    const entityFilter: string | null = (typeof b.entityId === "string" && b.entityId) ? b.entityId : null;

    // ===== AUTH GUARD =====
    const cronHeader = req.headers.get("x-cron-secret");
    const isCron = !!CRON_SECRET && cronHeader === CRON_SECRET;
    let authUserId: string | null = null;
    if (!isCron) {
      const authHeader = req.headers.get("Authorization") ?? "";
      if (!authHeader.startsWith("Bearer ")) {
        return new Response(
          JSON.stringify({ ok: false, error: "unauthorized" }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      });
      const token = authHeader.replace("Bearer ", "");
      const { data: claimsData, error: claimsErr } = await userClient.auth.getClaims(token);
      if (claimsErr || !claimsData?.claims?.sub) {
        return new Response(
          JSON.stringify({ ok: false, error: "unauthorized" }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      authUserId = claimsData.claims.sub as string;

      // Manual calls MUST target a specific entity, and caller must be owner/manager/accountant.
      if (!entityFilter) {
        return new Response(
          JSON.stringify({ ok: false, error: "entity_id_required_for_manual_call" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const { data: roleOk } = await supabase.rpc("has_entity_role", {
        _entity: entityFilter,
        _user: authUserId,
        _roles: ["owner", "manager", "accountant"],
      });
      if (!roleOk) {
        return new Response(
          JSON.stringify({ ok: false, error: "forbidden" }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }

    // ===== ANTI-CONCURRENCY (cron/auto only) =====
    if (isCron) {
      const { data: ok } = await supabase.rpc("try_edge_function_lock", {
        _lock_key: "generate-monthly-notices",
      });
      lockAcquired = !!ok;
      if (!lockAcquired) {
        return new Response(
          JSON.stringify({ ok: true, skipped: true, reason: "already_running" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }


    const today = new Date();

    // Auto run only on the last day of the month (unless forced)
    if (!force && !isLastDayOfMonth(today)) {
      return new Response(
        JSON.stringify({ ok: true, skipped: "not last day of month", date: ymd(today) }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Target month = next month
    const target = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    const periodStart = ymd(monthStart(target));
    const periodEnd = ymd(monthEnd(target));

    // Load active leases
    let q = supabase
      .from("leases")
      .select(`
        id, entity_id, tenant_id, property_id, start_date, end_date,
        rent, charges, due_day,
        housing_aid_enabled, housing_aid_amount, housing_aid_payee,
        housing_aid_start_date, housing_aid_end_date,
        properties(name, currency),
        tenants(full_name, email, phone),
        entities(name, contact_email)
      `)
      .eq("status", "active")
      .eq("frequency", "monthly");
    if (entityFilter) q = q.eq("entity_id", entityFilter);

    const { data: leases, error: leasesErr } = await q;
    if (leasesErr) throw leasesErr;

    let created = 0, updated = 0, unchanged = 0, skipped = 0, sent = 0;
    let skippedQuota = 0;
    let logsWritten = 0;
    let noticesMutated = 0;
    let processed = 0;
    let limited = false;
    const sendErrors = 0;
    const details: { lease: string; error: string }[] = [];

    for (const l of (leases as unknown as Lease[]) ?? []) {
      if (processed >= MAX_LEASES_PER_RUN) {
        limited = true;
        break;
      }
      if (noticesMutated >= MAX_NOTICES_PER_RUN) {
        limited = true;
        break;
      }
      if (logsWritten >= MAX_LOGS_PER_RUN) {
        limited = true;
        break;
      }
      processed++;
      // Skip if lease ends before target month
      if (l.end_date) {
        const endMs = monthStart(new Date(l.end_date + "T00:00:00"));
        if (endMs < monthStart(target)) { skipped++; continue; }
      }

      const currency = l.properties?.currency ?? "EUR";

      // Load DB-stored rent revisions for this lease (single source of truth).
      const { data: revRows } = await supabase
        .from("rent_revisions")
        .select("effective_date, new_rent, new_charges")
        .eq("lease_id", l.id)
        .order("effective_date", { ascending: true });
      const revisions = (revRows ?? []) as RentRevisionRow[];

      // Load tenant repayment plans + allocations (Sprint 6 — debt aware).
      const { data: planRows } = await supabase
        .from("repayment_plans")
        .select("id, tenant_id, total_debt, monthly_amount, start_date, status, include_in_rent")
        .eq("entity_id", l.entity_id)
        .eq("tenant_id", l.tenant_id);
      const plans = (planRows ?? []) as RepaymentPlanRow[];
      const planIds = new Set(plans.map((p) => p.id));

      let allocations: RepaymentAllocationRow[] = [];
      if (planIds.size > 0) {
        const { data: allocRows } = await supabase
          .from("repayment_allocations")
          .select("plan_id, amount, allocated_on, created_at")
          .in("plan_id", Array.from(planIds));
        allocations = (allocRows ?? []) as unknown as RepaymentAllocationRow[];
      }

      // Compute past unpaid months from lease start to month before target
      const cursor = monthStart(new Date(l.start_date + "T00:00:00"));
      const stop = monthStart(new Date(target.getFullYear(), target.getMonth() - 1, 1));

      // Aggregate paid by month for this lease.
      // IMPORTANT: separate tenant rent payments from explicit aid payments.
      // We must NOT double-count aid: if an explicit "aid" payment exists for a month,
      // it overrides the presumed aidActiveAt() credit.
      const { data: pays } = await supabase
        .from("payments")
        .select("amount, paid_on, period_start, category")
        .eq("lease_id", l.id);
      const rentPaidByMonth = new Map<string, number>();
      const aidPaidByMonth = new Map<string, number>();
      for (const p of (pays ?? []) as unknown as PaymentRow[]) {
        const cat = p.category ?? "rent";
        if (cat !== "rent" && cat !== "aid") continue;
        // Only count explicit aid payments for landlord-paid aid leases.
        if (cat === "aid" && l.housing_aid_payee !== "landlord") continue;
        const k = (p.period_start ?? p.paid_on ?? "").slice(0, 7);
        if (!k) continue;
        const amt = toNumber(p.amount, 0);
        if (cat === "aid") {
          aidPaidByMonth.set(k, (aidPaidByMonth.get(k) ?? 0) + amt);
        } else {
          rentPaidByMonth.set(k, (rentPaidByMonth.get(k) ?? 0) + amt);
        }
      }

      // Sprint 6: build arrears with debt-aware totals.
      // For each past month: expectedTotal = expectedCurrent + expectedDebt;
      // collectedTotal = collectedCurrent + collectedDebt (capped to monthly expectedDebt);
      // remainingTotal = max(0, expectedTotal - collectedTotal).
      // Only include months where remaining > 0 (mono-document rule).
      const arrears: { period: string; label: string; due: number; paid: number; remaining: number }[] = [];
      let arrearsTotal = 0;
      const c = new Date(cursor);
      while (c <= stop) {
        const ps = new Date(c.getFullYear(), c.getMonth(), 1);
        const pe = new Date(c.getFullYear(), c.getMonth() + 1, 0);
        const key = `${ps.getFullYear()}-${String(ps.getMonth() + 1).padStart(2, "0")}`;
        // Rent + charges (revision-aware) + scheduled debt installment for the month
        const expectedCurrent = getMonthlyAmountAt(l, ps, revisions);
        const expectedDebt = computeDebtInstallmentForMonth(plans, ps);
        const expectedTotal = expectedCurrent + expectedDebt;

        // Collected: tenant rent payments + explicit aid (capped to expectedCurrent) + allocations of this month (capped to expectedDebt).
        const aidCollected = Math.min(aidPaidByMonth.get(key) ?? 0, expectedCurrent);
        const tenantPaid = rentPaidByMonth.get(key) ?? 0;
        const collectedCurrent = tenantPaid + aidCollected;

        const debtPaidRaw = debtPaidForMonth(allocations, planIds, key);
        const collectedDebt = Math.min(debtPaidRaw, expectedDebt);

        const collectedTotal = collectedCurrent + collectedDebt;
        const remaining = Math.max(0, expectedTotal - collectedTotal);
        if (remaining > 0) {
          arrears.push({ period: ymd(ps), label: frMonthLabel(ps), due: expectedTotal, paid: collectedTotal, remaining });
          arrearsTotal += remaining;
        }
        c.setMonth(c.getMonth() + 1);
      }

      // Upcoming month — also revision-aware + debt-aware
      const upcomingRent = getMonthlyRentAt(l, target, revisions);
      const upcomingCharges = getMonthlyChargesAt(l, target, revisions);
      // Informational only (expected aid) — not deducted from due unless collected.
      const upcomingAidExpected = aidActiveAt(l, target);
      const upcomingDebt = computeDebtInstallmentForMonth(plans, target);
      const upcomingGross = upcomingRent + upcomingCharges + upcomingDebt;
      const upcomingNet = Math.max(0, upcomingGross); // no aid deduction unless collected
      const totalAmount = arrearsTotal + upcomingNet;

      // Due date = due_day of target month
      const dueDate = ymd(new Date(target.getFullYear(), target.getMonth(), Number(l.due_day) || 5));

      const number = `NOT-${target.getFullYear()}${String(target.getMonth() + 1).padStart(2, "0")}-${l.id.slice(0, 6)}`;

      const arrearsBreakdown = {
        arrears,
        upcoming: {
          period: periodStart,
          label: frMonthLabel(target),
          rent: upcomingRent,
          charges: upcomingCharges,
          aid_expected: upcomingAidExpected,
          aid_payee: l.housing_aid_payee,
          debt: upcomingDebt,
          net: upcomingNet,
        },
        currency,
      };

      // Anti-doublon: check if an existing notice exists for this (lease, period).
      // If yes, update only if amounts changed; otherwise leave untouched.
      const { data: existing } = await supabase
        .from("receipts")
        .select("id, amount, arrears_total, upcoming_amount, status")
        .eq("lease_id", l.id)
        .eq("type", "notice")
        .eq("period_start", periodStart)
        .maybeSingle();

      let receiptId: string | null = null;
      let action: "created" | "updated" | "unchanged" = "created";

      if (existing) {
        const ex = existing as unknown as ReceiptRow;
        receiptId = ex.id;
        const sameAmount = toNumber(ex.amount) === totalAmount;
        const sameArrears = toNumber(ex.arrears_total ?? 0) === arrearsTotal;
        const sameUpcoming = toNumber(ex.upcoming_amount ?? 0) === upcomingNet;
        // Only update drafts; never overwrite a notice already sent or paid.
        const isDraft = (ex.status ?? null) === "draft";
        if (sameAmount && sameArrears && sameUpcoming) {
          action = "unchanged";
          unchanged++;
        } else if (!isDraft) {
          // Status promoted past draft — leave alone, just count as unchanged.
          action = "unchanged";
          unchanged++;
        } else {
          if (noticesMutated >= MAX_NOTICES_PER_RUN) {
            limited = true;
            break;
          }
          const { error: updErr } = await supabase
            .from("receipts")
            .update({
              amount: totalAmount,
              arrears_breakdown: arrearsBreakdown,
              arrears_total: arrearsTotal,
              upcoming_amount: upcomingNet,
              due_date: dueDate,
            })
            .eq("id", receiptId!);
          if (updErr) {
            const code = toErrorCode(updErr);
            console.error("notice update failed", { lease_id: l.id, code });
            details.push({ lease: l.id, error: code });
            continue;
          }
          action = "updated";
          updated++;
          noticesMutated++;
        }
      } else {
        if (noticesMutated >= MAX_NOTICES_PER_RUN) {
          limited = true;
          break;
        }
        const { data: inserted, error: insErr } = await supabase
          .from("receipts")
          .insert({
            entity_id: l.entity_id,
            lease_id: l.id,
            tenant_id: l.tenant_id,
            property_id: l.property_id,
            type: "notice",
            status: "draft",
            period_start: periodStart,
            period_end: periodEnd,
            amount: totalAmount,
            currency,
            number,
            arrears_breakdown: arrearsBreakdown,
            arrears_total: arrearsTotal,
            upcoming_amount: upcomingNet,
            due_date: dueDate,
            auto_generated: true,
          })
          .select("id")
          .maybeSingle();

        if (insErr) {
          const code = (insErr as unknown as { code?: string }).code ?? null;
          if (code === "23505") { skipped++; continue; }
          const errCode = toErrorCode(insErr);
          console.error("notice insert failed", { lease_id: l.id, code: errCode });
          details.push({ lease: l.id, error: errCode });
          continue;
        }
        receiptId = inserted?.id ?? null;
        created++;
        noticesMutated++;
      }

      // Auto-send (queued only — no real Resend/Twilio call yet, per Sprint 6 scope).
      // Skip dispatch logging if the row was unchanged: we already logged it last run.
      if (sendNow && receiptId && action !== "unchanged") {
        if (logsWritten >= MAX_LOGS_PER_RUN) {
          limited = true;
          break;
        }
        const { data: allowed } = await supabase.rpc("increment_edge_function_usage", {
          _entity_id: l.entity_id,
          _function_name: "generate-monthly-notices",
          _increment: 1,
          _daily_limit: DAILY_LIMIT_PER_ENTITY,
        });
        if (!allowed) {
          skippedQuota++;
          continue;
        }
        const tenant = l.tenants;
        const channel = tenant?.email ? "email" : tenant?.phone ? "whatsapp" : null;
        if (!channel) {
          const recipient = null;
          await supabase.from("notice_send_logs").insert({
            entity_id: l.entity_id,
            receipt_id: receiptId,
            tenant_id: l.tenant_id,
            lease_id: l.id,
            period_start: periodStart,
            channel: "none",
            status: "skipped",
            recipient,
            recipient_masked: maskRecipient(recipient),
            recipient_hash: await hashValue(recipient),
            error: "no contact",
            error_code: "UNKNOWN_ERROR",
            triggered_by: "auto",
          });
          logsWritten++;
        } else {
          const recipient = channel === "email" ? tenant?.email ?? null : tenant?.phone ?? null;
          await supabase.from("notice_send_logs").insert({
            entity_id: l.entity_id,
            receipt_id: receiptId,
            tenant_id: l.tenant_id,
            lease_id: l.id,
            period_start: periodStart,
            channel,
            status: "queued",
            recipient,
            recipient_masked: maskRecipient(recipient),
            recipient_hash: await hashValue(recipient),
            error_code: null,
            triggered_by: "auto",
          });
          sent++;
          logsWritten++;
        }
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        created, updated, unchanged, skipped, sent, sendErrors,
        processed,
        skippedQuota,
        limited,
        periodStart, periodEnd, details: details.slice(0, 10),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown";
    console.error("generate-monthly-notices fatal:", { code: toErrorCode(e) });
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } finally {
    try {
      const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
      const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      if (lockAcquired && SUPABASE_URL && SERVICE_ROLE) {
        const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);
        await supabase.rpc("release_edge_function_lock", { _lock_key: "generate-monthly-notices" });
      }
    } catch {
      // best effort
    }
  }
});
