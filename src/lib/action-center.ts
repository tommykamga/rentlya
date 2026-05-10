// Action Center engine — V3.
//
// Detects actionable items. Since phase 2, ALL overdue/late computations
// delegate to ledgerEngine.computeLeaseLedger so housing aid (CAF / APL) is
// correctly treated as a payment source. This fixes the "fake late" bug
// where a tenant fully covered by landlord-paid aid was flagged as 1+ month
// overdue with the full rent amount as debt.
//
// The engine still:
//  - tiers severity by number of unpaid months (1 = warning, 2+ = critical),
//  - computes delay from the FIRST unpaid due date,
//  - picks the best contact channel (whatsapp / email / sms),
//  - persists per-action status in localStorage.

import { FALLBACK_UI_CURRENCY } from "@/lib/format";
import { computeLeaseLedger, type LedgerLeaseInput } from "./finance/ledgerEngine";

export type ActionType =
  | "overdue_rent"
  | "lease_ending"
  | "no_payment_month"
  | "low_profitability"
  | "receipt_to_prepare";

export type ActionSeverity = "critical" | "warning" | "todo";
export type ActionStatus = "open" | "done" | "dismissed";

/** Smart CTA hint computed by the engine — UI maps this to a label/icon. */
export type ActionCtaHint =
  | "remind"          // 1 unpaid month
  | "follow_up"       // 2-3 unpaid months
  | "legal"           // 4+ unpaid months
  | "complete_contact" // tenant has no email/phone
  | "add_payment"
  | "view_lease"
  | "analyze"
  | "generate_receipt";

export type ActionItem = {
  id: string;
  type: ActionType;
  severity: ActionSeverity;
  title: string;
  /** Short one-line context. Long human details go in `detail`. */
  description: string;
  /** Long-form detail shown on demand (not on the card). */
  detail?: string;
  propertyId?: string | null;
  propertyName?: string | null;
  tenantId?: string | null;
  tenantName?: string | null;
  leaseId?: string | null;
  amount?: number;
  currency?: string;
  /** ISO date string (YYYY-MM-DD) of the FIRST unpaid due date when relevant. */
  dueDate?: string | null;
  /** Days since `dueDate`; negative = overdue, positive = upcoming. */
  daysToDue?: number;
  /** Number of consecutive unpaid months for overdue actions. */
  unpaidMonths?: number;
  /** ISO YYYY-MM of the first unpaid month (e.g. "2024-04"). */
  firstUnpaidMonth?: string;
  /** Smart CTA hint for the UI. */
  ctaHint?: ActionCtaHint;
  /** Best available outbound channel for this tenant. */
  contactChannel?: "whatsapp" | "email" | "sms" | "none";
  tenantPhone?: string | null;
  tenantEmail?: string | null;
};

type LeaseRow = {
  id: string;
  tenant_id: string;
  property_id: string;
  rent: number | string;
  charges: number | string;
  start_date: string;
  end_date: string | null;
  status: string;
  due_day: number | null;
  housing_aid_enabled?: boolean | null;
  housing_aid_amount?: number | string | null;
  housing_aid_payee?: string | null;
  housing_aid_start_date?: string | null;
  housing_aid_end_date?: string | null;
};

type PaymentRow = {
  id: string;
  amount: number | string;
  paid_on: string;
  category: string;
  property_id: string | null;
  tenant_id: string | null;
  lease_id: string | null;
  receipt_id: string | null;
};

type ExpenseRow = {
  amount: number | string;
  spent_on: string;
  property_id: string | null;
};

type TenantRow = { id: string; full_name: string; email?: string | null; phone?: string | null };
type PropertyRow = {
  id: string;
  name: string;
  rent: number | string;
  charges: number | string;
  currency: string;
  status: string;
  country?: string | null;
};

export type ActionEngineInput = {
  leases: LeaseRow[];
  payments: PaymentRow[];
  expenses: ExpenseRow[];
  tenants: TenantRow[];
  properties: PropertyRow[];
  /** Country code of the active entity (used to bias contact channel). */
  entityCountry?: string | null;
  /** Devise de l’entité active (fallback si `property.currency` absent / incohérent). */
  entityCurrency?: string | null;
  today?: Date;
};

function propertyDisplayCurrency(prop: PropertyRow, entityCurrency?: string | null): string {
  const c = prop.currency;
  if (typeof c === "string" && c.trim()) return c;
  if (entityCurrency && String(entityCurrency).trim()) return String(entityCurrency);
  return FALLBACK_UI_CURRENCY;
}

const num = (v: number | string | null | undefined) =>
  typeof v === "string" ? parseFloat(v) || 0 : v ?? 0;

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** Pick the best outbound channel for a tenant. WhatsApp is preferred when a phone exists in CM/SN/CI. */
export function pickContactChannel(
  tenant: TenantRow | undefined,
  entityCountry?: string | null,
): "whatsapp" | "email" | "sms" | "none" {
  if (!tenant) return "none";
  const hasPhone = !!tenant.phone?.trim();
  const hasEmail = !!tenant.email?.trim();
  const waCountries = new Set(["CM", "SN", "CI"]);
  if (hasPhone && entityCountry && waCountries.has(entityCountry)) return "whatsapp";
  if (hasEmail) return "email";
  if (hasPhone) return "sms";
  return "none";
}

/** Severity tier for overdue rent based on the number of unpaid months. */
export function computeOverdueSeverity(unpaidMonths: number): ActionSeverity {
  if (unpaidMonths >= 2) return "critical";
  if (unpaidMonths === 1) return "warning";
  return "todo";
}

/** Smart CTA hint for an overdue rent item. */
export function computeOverdueCta(
  unpaidMonths: number,
  channel: "whatsapp" | "email" | "sms" | "none",
): ActionCtaHint {
  if (channel === "none") return "complete_contact";
  if (unpaidMonths >= 4) return "legal";
  if (unpaidMonths >= 2) return "follow_up";
  return "remind";
}

export function computeActionItems(input: ActionEngineInput): ActionItem[] {
  const today = input.today ?? new Date();
  const currentMonth = monthKey(today);
  const items: ActionItem[] = [];

  const tenantById = new Map(input.tenants.map((t) => [t.id, t]));
  const propertyById = new Map(input.properties.map((p) => [p.id, p]));

  // Group rent payments per lease per month
  const rentByLeaseMonth = new Map<string, PaymentRow[]>();
  for (const p of input.payments) {
    if (p.category !== "rent" || !p.lease_id || !p.paid_on) continue;
    const k = `${p.lease_id}|${p.paid_on.slice(0, 7)}`;
    const arr = rentByLeaseMonth.get(k) ?? [];
    arr.push(p);
    rentByLeaseMonth.set(k, arr);
  }

  for (const lease of input.leases) {
    if (lease.status !== "active") continue;
    const tenant = tenantById.get(lease.tenant_id);
    const property = propertyById.get(lease.property_id);
    if (!property) continue;

    const rentTotal = num(lease.rent) + num(lease.charges);
    const paidThisMonth = rentByLeaseMonth.get(`${lease.id}|${currentMonth}`) ?? [];

    // 1. OVERDUE RENT — delegate to ledgerEngine so housing aid is correctly
    // deducted from remaining due. Fixes the audit "fake late APL" bug.
    const leaseLedger = computeLeaseLedger(
      lease as LedgerLeaseInput,
      input.payments
        .filter((p) => p.lease_id === lease.id)
        .map((p) => ({
          amount: p.amount,
          paid_on: p.paid_on,
          category: p.category,
          lease_id: p.lease_id,
        })),
      { today, currencyFallback: propertyDisplayCurrency(property, input.entityCurrency) },
    );

    // Only past months with remaining > 0 count as unpaid.
    const earliest = new Date(today.getFullYear(), today.getMonth() - 24, 1);
    const earliestIso = `${earliest.getFullYear()}-${String(earliest.getMonth() + 1).padStart(2, "0")}-01`;
    let totalDebt = 0;
    let unpaidMonths = 0;
    let firstUnpaidDueDate: Date | null = null;
    let firstUnpaidMonthKey: string | null = null;
    for (const m of leaseLedger.months) {
      if (m.periodStart < earliestIso) continue;
      if (!m.isPastDue || m.remaining <= 0) continue;
      totalDebt += m.remaining;
      unpaidMonths += 1;
      if (!firstUnpaidDueDate) {
        firstUnpaidDueDate = new Date(m.dueDate + "T00:00:00");
        firstUnpaidMonthKey = m.periodStart.slice(0, 7);
      }
    }

    if (totalDebt > 0 && firstUnpaidDueDate && firstUnpaidMonthKey) {
      // Delay is ALWAYS counted from the first unpaid due date.
      const overdueDays = Math.max(
        0,
        Math.floor((today.getTime() - firstUnpaidDueDate.getTime()) / 86400000),
      );
      const channel = pickContactChannel(tenant, input.entityCountry);
      const severity = computeOverdueSeverity(unpaidMonths);
      const ctaHint = computeOverdueCta(unpaidMonths, channel);
      items.push({
        id: `overdue:${lease.id}:${currentMonth}`,
        type: "overdue_rent",
        severity,
        title: "Loyer en retard",
        description:
          unpaidMonths > 1
            ? `${unpaidMonths} mois impayés`
            : `1 mois impayé`,
        detail: `Depuis le ${firstUnpaidDueDate.toISOString().slice(0, 10)} · ${overdueDays} j de retard`,
        propertyId: property.id,
        propertyName: property.name,
        tenantId: tenant?.id,
        tenantName: tenant?.full_name,
        leaseId: lease.id,
        amount: totalDebt,
        currency: propertyDisplayCurrency(property, input.entityCurrency),
        dueDate: firstUnpaidDueDate.toISOString().slice(0, 10),
        daysToDue: -overdueDays,
        unpaidMonths,
        firstUnpaidMonth: firstUnpaidMonthKey,
        ctaHint,
        contactChannel: channel,
        tenantPhone: tenant?.phone ?? null,
        tenantEmail: tenant?.email ?? null,
      });
    }

    // 2. LEASE ENDING SOON — within next 30 days
    if (lease.end_date) {
      const end = new Date(lease.end_date);
      const days = Math.ceil((end.getTime() - today.getTime()) / 86400000);
      if (days >= 0 && days <= 30) {
        items.push({
          id: `lease-end:${lease.id}`,
          type: "lease_ending",
          severity: days <= 7 ? "warning" : "todo",
          title: `Bail expirant dans ${days} jour${days > 1 ? "s" : ""}`,
          description: tenant?.full_name
            ? `Bail de ${tenant.full_name}`
            : `Échéance le ${lease.end_date}`,
          detail: `Le bail se termine le ${lease.end_date}`,
          propertyId: property.id,
          propertyName: property.name,
          tenantId: tenant?.id,
          tenantName: tenant?.full_name,
          leaseId: lease.id,
          dueDate: lease.end_date,
          daysToDue: days,
          ctaHint: "view_lease",
        });
      }
    }

    // 5. RECEIPT TO PREPARE — paid rent without linked receipt
    for (const p of paidThisMonth) {
      if (!p.receipt_id) {
        items.push({
          id: `receipt:${p.id}`,
          type: "receipt_to_prepare",
          severity: "todo",
          title: `Quittance à générer`,
          description: tenant?.full_name ?? property.name,
          detail: `Paiement du ${p.paid_on} non rattaché à une quittance`,
          propertyId: property.id,
          propertyName: property.name,
          tenantId: tenant?.id,
          tenantName: tenant?.full_name,
          leaseId: lease.id,
          amount: num(p.amount),
          currency: propertyDisplayCurrency(property, input.entityCurrency),
          ctaHint: "generate_receipt",
        });
      }
    }
  }

  // 3. OCCUPIED PROPERTY without ANY payment recorded for current month
  const occupiedProps = input.properties.filter((p) => p.status === "occupied");
  const propsWithPaymentThisMonth = new Set(
    input.payments
      .filter((p) => p.paid_on?.startsWith(currentMonth) && p.property_id)
      .map((p) => p.property_id),
  );
  for (const prop of occupiedProps) {
    if (!propsWithPaymentThisMonth.has(prop.id)) {
      const alreadyOverdue = items.some(
        (it) => it.type === "overdue_rent" && it.propertyId === prop.id,
      );
      if (alreadyOverdue) continue;
      const lease = input.leases.find((l) => l.property_id === prop.id && l.status === "active");
      const tenant = lease ? tenantById.get(lease.tenant_id) : undefined;
      items.push({
        id: `no-payment:${prop.id}:${currentMonth}`,
        type: "no_payment_month",
        severity: "warning",
        title: `Aucun paiement ce mois`,
        description: prop.name,
        detail: tenant
          ? `Aucun paiement reçu de ${tenant.full_name} pour ${currentMonth}`
          : `Aucun paiement enregistré pour ${currentMonth}`,
        propertyId: prop.id,
        propertyName: prop.name,
        tenantId: tenant?.id,
        tenantName: tenant?.full_name,
        leaseId: lease?.id,
        amount: lease ? num(lease.rent) + num(lease.charges) : num(prop.rent) + num(prop.charges),
        currency: propertyDisplayCurrency(prop, input.entityCurrency),
        ctaHint: "add_payment",
        contactChannel: pickContactChannel(tenant, input.entityCountry),
        tenantPhone: tenant?.phone ?? null,
        tenantEmail: tenant?.email ?? null,
      });
    }
  }

  // 4. LOW PROFITABILITY — < 5% over last 12 months
  const since = new Date(today);
  since.setMonth(since.getMonth() - 12);
  for (const prop of input.properties) {
    const monthlyIncome = num(prop.rent) + num(prop.charges);
    if (monthlyIncome <= 0) continue;
    const propExpenses = input.expenses
      .filter((e) => e.property_id === prop.id && new Date(e.spent_on) >= since)
      .reduce((s, e) => s + num(e.amount), 0);
    const monthlyExpenses = propExpenses / 12;
    const net = monthlyIncome - monthlyExpenses;
    const profitability = (net / monthlyIncome) * 100;
    if (profitability < 5) {
      items.push({
        id: `low-prof:${prop.id}`,
        type: "low_profitability",
        severity: profitability < 0 ? "critical" : "todo",
        title: `Rentabilité faible`,
        description: prop.name,
        detail: `Rentabilité actuelle : ${profitability.toFixed(1)}% (cible > 5%)`,
        propertyId: prop.id,
        propertyName: prop.name,
        currency: propertyDisplayCurrency(prop, input.entityCurrency),
        amount: net,
        ctaHint: "analyze",
      });
    }
  }

  // Sort: critical → warning → todo, then most overdue first
  const sevOrder: Record<ActionSeverity, number> = { critical: 0, warning: 1, todo: 2 };
  items.sort((a, b) => {
    const s = sevOrder[a.severity] - sevOrder[b.severity];
    if (s !== 0) return s;
    return (a.daysToDue ?? 9999) - (b.daysToDue ?? 9999);
  });

  return items;
}

// ----- localStorage status persistence (per-user, per-browser) -----

const STATUS_KEY = "rentlya.actionStatus";

type StatusMap = Record<string, ActionStatus>;

function loadStatusMap(): StatusMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STATUS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveStatusMap(map: StatusMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STATUS_KEY, JSON.stringify(map));
  } catch { /* ignore */ }
}

export function getActionStatus(id: string): ActionStatus {
  return loadStatusMap()[id] ?? "open";
}

export function setActionStatus(id: string, status: ActionStatus): void {
  const map = loadStatusMap();
  if (status === "open") delete map[id];
  else map[id] = status;
  saveStatusMap(map);
}

export function applyStatuses(items: ActionItem[]): (ActionItem & { status: ActionStatus })[] {
  const map = loadStatusMap();
  return items.map((it) => ({ ...it, status: map[it.id] ?? "open" }));
}
