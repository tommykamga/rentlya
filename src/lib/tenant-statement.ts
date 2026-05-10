// Tenant statement engine — bank-account-style chronological ledger.
//
// Builds a unified, sorted list of debit/credit entries with a running
// balance from leases, payments, housing aid (APL), repayment plans and
// receipts/notices. This is a *view* layer on top of existing data:
// it does NOT mutate or duplicate any source data, so calculations made
// elsewhere (receipts, situation, dashboard, exports) are preserved.
//
// Sign convention:
//   debit  = amount the tenant owes (rent + charges, debt installment)
//   credit = amount received toward the debt (tenant payment, landlord-paid
//            housing aid). Aid paid to the tenant is informational only
//            and never added to credit.
//   balance = cumulative (debits - credits). >0 = tenant owes, <0 = advance.

import { getMonthlyAmountAt } from "./rent-revision";
import type { LeaseInput, PaymentInput } from "./tenant-situation";
import type { RepaymentPlan, RepaymentAllocation } from "./repayment-plans";

export type StatementEntryKind =
  | "rent"
  | "charges"
  | "aid"
  | "payment"
  | "debt_installment"
  | "debt_repayment"
  | "receipt"
  | "notice"
  | "advance"
  | "note";

export type StatementEntry = {
  /** YYYY-MM-DD — used to sort + display */
  date: string;
  kind: StatementEntryKind;
  label: string;
  /** YYYY-MM-01 of the affected period (for filtering / grouping) */
  periodStart?: string | null;
  debit: number;
  credit: number;
  /** running balance after this entry */
  balance: number;
  /** related document if any (receipt id) */
  documentId?: string | null;
  documentLabel?: string | null;
  status?: "paid" | "partial" | "late" | "info" | "advance" | null;
  /** optional informational note (e.g. aide versée au locataire) */
  note?: string | null;
};

export type StatementInput = {
  leases: LeaseInput[];
  payments: PaymentInput[];
  plans?: RepaymentPlan[];
  allocations?: RepaymentAllocation[];
  receipts?: {
    id: string;
    type: "receipt" | "notice";
    period_start: string;
    issued_on: string;
    number?: string | null;
    amount: number;
  }[];
  /** Optional period filter (inclusive). Format YYYY-MM-DD */
  from?: string | null;
  to?: string | null;
  /** Default: today */
  today?: Date;
};

export type StatementSummary = {
  entries: StatementEntry[];
  totalDebit: number;
  totalCredit: number;
  finalBalance: number;
  /** debt remaining (positive part of finalBalance) */
  remaining: number;
  /** advance (negative part of finalBalance, returned as positive number) */
  advance: number;
};

const ymd = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const MONTHS_FR = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];
const monthLabel = (iso: string) => {
  const d = new Date(iso + "T00:00:00");
  return `${MONTHS_FR[d.getMonth()]} ${d.getFullYear()}`;
};

const inRange = (date: string, from?: string | null, to?: string | null) => {
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
};

/**
 * Build the chronological tenant statement.
 * The function is pure — it never touches the database.
 */
export function buildTenantStatement(input: StatementInput): StatementSummary {
  const today = input.today ?? new Date();
  const raw: Omit<StatementEntry, "balance">[] = [];

  // 1) Lease-driven monthly debits (rent + charges) and credits (aid to landlord)
  for (const lease of input.leases ?? []) {
    if (!lease.start_date) continue;
    const start = new Date(lease.start_date + "T00:00:00");
    if (isNaN(start.getTime())) continue;

    const dueDay = Number(lease.due_day ?? 5) || 5;
    const lastBoundary = lease.end_date
      ? new Date(lease.end_date + "T00:00:00")
      : today;
    const last = lastBoundary < today ? lastBoundary : today;

    const aidEnabled = !!lease.housing_aid_enabled;
    const aidAmount = Number(lease.housing_aid_amount ?? 0) || 0;
    const aidPayee = (lease.housing_aid_payee ?? "landlord") as string;
    const aidStart = lease.housing_aid_start_date
      ? new Date(lease.housing_aid_start_date + "T00:00:00")
      : null;
    const aidEnd = lease.housing_aid_end_date
      ? new Date(lease.housing_aid_end_date + "T00:00:00")
      : null;

    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const stop = new Date(last.getFullYear(), last.getMonth(), 1);

    while (cursor <= stop) {
      const ps = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      const psIso = ymd(ps);
      const dueDate = new Date(ps.getFullYear(), ps.getMonth(), dueDay);
      const dueIso = ymd(dueDate);

      // Total monthly amount (rent + charges) — rev-aware
      const monthlyTotal = getMonthlyAmountAt(lease, ps);
      const charges = Number(lease.charges ?? 0) || 0;
      const rentOnly = Math.max(0, monthlyTotal - charges);

      if (rentOnly > 0) {
        raw.push({
          date: dueIso,
          kind: "rent",
          label: `Loyer ${monthLabel(psIso)}`,
          periodStart: psIso,
          debit: rentOnly,
          credit: 0,
          status: "info",
        });
      }
      if (charges > 0) {
        raw.push({
          date: dueIso,
          kind: "charges",
          label: `Charges ${monthLabel(psIso)}`,
          periodStart: psIso,
          debit: charges,
          credit: 0,
          status: "info",
        });
      }

      // Housing aid for this month
      if (aidEnabled && aidAmount > 0) {
        const monthInRange =
          (!aidStart || ps >= new Date(aidStart.getFullYear(), aidStart.getMonth(), 1)) &&
          (!aidEnd || ps <= new Date(aidEnd.getFullYear(), aidEnd.getMonth(), 1));
        if (monthInRange) {
          if (aidPayee === "landlord") {
            // counted as a credit, capped at monthly due
            const capped = Math.min(aidAmount, monthlyTotal);
            raw.push({
              date: dueIso,
              kind: "aid",
              label: `Aide au logement ${monthLabel(psIso)}`,
              periodStart: psIso,
              debit: 0,
              credit: capped,
              status: "info",
            });
          } else {
            // informational note only — no impact on balance
            raw.push({
              date: dueIso,
              kind: "note",
              label: `Aide au logement (versée au locataire) ${monthLabel(psIso)}`,
              periodStart: psIso,
              debit: 0,
              credit: 0,
              status: "info",
              note: `Information : ${aidAmount} versés au locataire`,
            });
          }
        }
      }
      cursor.setMonth(cursor.getMonth() + 1);
    }
  }

  // 2) Tenant payments — credits
  for (const p of input.payments ?? []) {
    const amt = Number(p.amount) || 0;
    if (amt <= 0) continue;
    const date = (p.paid_on ?? p.period_start ?? "") as string;
    if (!date) continue;
    const cat = (p.category ?? "rent") as string;
    let label = "Paiement locataire";
    if (cat === "deposit") label = "Caution";
    else if (cat === "fees") label = "Frais";
    else if (cat === "seasonal") label = "Paiement saisonnier";
    else if (cat !== "rent") label = `Paiement (${cat})`;
    if (p.period_start) {
      label += ` — ${monthLabel(p.period_start)}`;
    }
    raw.push({
      date,
      kind: "payment",
      label,
      periodStart: p.period_start ?? null,
      debit: 0,
      credit: amt,
      status: "info",
    });
  }

  // 3) Repayment plan installments (debit) and allocations (credit)
  for (const plan of input.plans ?? []) {
    if (plan.status === "cancelled") continue;
    const monthly = Number(plan.monthly_amount) || 0;
    if (monthly <= 0) continue;

    const start = new Date(plan.start_date + "T00:00:00");
    if (isNaN(start.getTime())) continue;

    // Compute total expected by today (months elapsed * monthly), capped at total_debt
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const stop = plan.end_date
      ? new Date(plan.end_date + "T00:00:00")
      : today;
    const stopMonth = new Date(stop.getFullYear(), stop.getMonth(), 1);
    let scheduled = 0;
    while (cursor <= stopMonth && cursor <= today && scheduled < Number(plan.total_debt)) {
      const remainingDebt = Number(plan.total_debt) - scheduled;
      const installment = Math.min(monthly, remainingDebt);
      const ps = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      const psIso = ymd(ps);
      raw.push({
        date: psIso,
        kind: "debt_installment",
        label: `Remboursement plan dette — ${monthLabel(psIso)}`,
        periodStart: psIso,
        debit: installment,
        credit: 0,
        status: "info",
      });
      scheduled += installment;
      cursor.setMonth(cursor.getMonth() + 1);
    }

    // Allocations actually applied (credits against debt installments)
    for (const a of input.allocations ?? []) {
      if (a.plan_id !== plan.id) continue;
      const amt = Number(a.amount) || 0;
      if (amt <= 0) continue;
      raw.push({
        date: a.allocated_on,
        kind: "debt_repayment",
        label: "Régularisation dette",
        debit: 0,
        credit: amt,
        status: "info",
        note: a.note ?? null,
      });
    }
  }

  // 4) Document markers (receipts / notices) — info-only entries
  for (const r of input.receipts ?? []) {
    raw.push({
      date: r.issued_on,
      kind: r.type,
      label: r.type === "receipt"
        ? `Quittance générée — ${monthLabel(r.period_start)}`
        : `Avis d'échéance généré — ${monthLabel(r.period_start)}`,
      periodStart: r.period_start,
      debit: 0,
      credit: 0,
      status: "info",
      documentId: r.id,
      documentLabel: r.number ?? (r.type === "receipt" ? "Quittance" : "Avis"),
    });
  }

  // Sort: by date ASC, then by ordering weight (debit before credit on same day
  // so the balance reads naturally: charge then payment).
  const orderWeight: Record<StatementEntryKind, number> = {
    rent: 1,
    charges: 2,
    debt_installment: 3,
    aid: 4,
    payment: 5,
    debt_repayment: 6,
    receipt: 7,
    notice: 7,
    advance: 8,
    note: 9,
  };
  raw.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (orderWeight[a.kind] ?? 99) - (orderWeight[b.kind] ?? 99);
  });

  // Apply optional date filter
  const filtered = raw.filter((e) => inRange(e.date, input.from, input.to));

  // Compute running balance + status
  let balance = 0;
  let totalDebit = 0;
  let totalCredit = 0;
  const entries: StatementEntry[] = filtered.map((e) => {
    balance += e.debit - e.credit;
    totalDebit += e.debit;
    totalCredit += e.credit;
    let status = e.status ?? "info";
    if (e.kind === "payment" || e.kind === "debt_repayment") {
      if (balance < 0) status = "advance";
      else if (balance === 0) status = "paid";
      else status = "partial";
    } else if (e.kind === "rent" || e.kind === "charges" || e.kind === "debt_installment") {
      if (balance > 0) status = "late";
      else status = "paid";
    }
    return { ...e, balance, status };
  });

  const finalBalance = balance;
  const remaining = Math.max(0, finalBalance);
  const advance = Math.max(0, -finalBalance);

  return { entries, totalDebit, totalCredit, finalBalance, remaining, advance };
}
