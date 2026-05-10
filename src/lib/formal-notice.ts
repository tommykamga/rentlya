// Formal notice (mise en demeure) — non-invasive layer.
//
// Builds a formal payment demand document from real tenant/lease/payment data
// already present in the app. This module ONLY creates a new historical
// record (formal_notices) and a generated PDF. It does NOT mutate receipts,
// payments, leases, repayment plans, situations or any existing calculation.

import { supabase } from "@/integrations/supabase/client";
import type { currency_code } from "@/types/db";
import type { TenantSituation, MonthRow } from "./tenant-situation";
import type {
  LedgerLeaseInput,
  LedgerMonth,
  LedgerPaymentInput,
} from "./finance/ledgerEngine";
import { computeLeaseLedger } from "./finance/ledgerEngine";
import type { RepaymentPlan, RepaymentAllocation } from "./repayment-plans";
import type { RevisionLike } from "./rent-revision";

export type FormalNoticeStatus = "generated" | "sent" | "acknowledged";
export type FormalNoticeChannel = "email" | "whatsapp" | "manual" | null;

export type FormalNotice = {
  id: string;
  entity_id: string;
  tenant_id: string;
  lease_id: string | null;
  reference: string;
  amount_due: number;
  currency: string;
  deadline_date: string;
  issued_on: string;
  pdf_url: string | null;
  status: FormalNoticeStatus;
  channel: FormalNoticeChannel;
  sent_at: string | null;
  internal_note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

const fileSafe = (s: string, max = 32) =>
  s.replace(/[^a-z0-9_-]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, max) || "x";

/** Build the unique reference: MED-YYYYMM-NAME-XXXX */
export function buildNoticeReference(tenantName: string, today: Date = new Date()): string {
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, "0");
  const slug = fileSafe(tenantName, 16).toUpperCase();
  const short = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `MED-${y}${m}-${slug}-${short}`;
}

/** Filename for the generated PDF: Mise-en-demeure_Nom_MM-YYYY.pdf */
export function noticeFileName(tenantName: string, today: Date = new Date()): string {
  const m = String(today.getMonth() + 1).padStart(2, "0");
  const y = today.getFullYear();
  return `Mise-en-demeure_${fileSafe(tenantName)}_${m}-${y}.pdf`;
}

/** Default deadline: today + N days (default 8). */
export function defaultDeadline(days: number = 8, today: Date = new Date()): string {
  const d = new Date(today);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Months that are unpaid or partial (the ones we list in the PDF table). */
export function pickUnpaidMonths(situation: TenantSituation): MonthRow[] {
  return situation.months.filter(
    (m) => m.status === "late" || m.status === "partial",
  );
}

/** Whether the "Generate notice" button should be available. */
export function canGenerateNotice(situation: TenantSituation): boolean {
  if (situation.remaining <= 0) return false;
  return situation.lateMonths > 0 || situation.partialMonths > 0;
}

/** Détails MED issus du ledger — montants agrégés uniquement sur les mois retenus au tableau (impayés / partiels / exigibles). */
export type FormalNoticeFromLedger = {
  unpaidMonths: MonthRow[];
  /** Σ expectedTotal sur les mois retenus (loyer + charges + dette bundlée attendus). */
  totalDue: number;
  /** Σ collectedTotal sur ces mois — paiements réels + aide encaissée ; jamais d’aidExpected imputée. */
  totalPaid: number;
  /** Σ remainingTotal — reste exigible (remainingCurrent + remainingDebt par mois). */
  remaining: number;
  /** Σ remainingCurrent sur les mois retenus. */
  remainingCurrent: number;
  /** Σ remainingDebt sur les mois retenus (dette bundlée restante). */
  remainingDebt: number;
};

/**
 * Sprint 2 / 5.1 — ledgerEngine comme vérité pour la MED.
 * Convertit les lignes mensuelles en forme MonthRow attendue par le PDF.
 * Les totaux (totalDue, totalPaid, remaining) ne portent que sur les mois listés dans `unpaidMonths`.
 */
export function buildFormalNoticeFromLedger(args: {
  lease: LedgerLeaseInput;
  payments: LedgerPaymentInput[];
  plans?: RepaymentPlan[] | null;
  allocations?: RepaymentAllocation[] | null;
  revisions?: RevisionLike[] | null;
  currencyFallback?: string;
  today?: Date;
}): FormalNoticeFromLedger {
  const ll = computeLeaseLedger(args.lease, args.payments, {
    today: args.today ?? new Date(),
    plans: args.plans ?? undefined,
    allocations: args.allocations ?? undefined,
    revisions: args.revisions ?? undefined,
    currencyFallback: args.currencyFallback,
  });

  const retained = ll.months.filter(
    (m: LedgerMonth) =>
      m.remainingTotal > 0 &&
      (m.status === "late" || m.status === "unpaid" || m.status === "partial"),
  );

  const unpaidMonths: MonthRow[] = retained.map((m: LedgerMonth) => ({
    periodStart: m.periodStart,
    periodEnd: m.periodEnd,
    due: m.expectedTotal,
    paid: m.collectedTotal,
    paidTenant: m.tenantPaid,
    aid: m.aidReceived,
    remaining: m.remainingTotal,
    status: (m.status === "partial" ? "partial" : "late") as MonthRow["status"],
  }));

  const totalDue = retained.reduce((s, m) => s + m.expectedTotal, 0);
  const totalPaid = retained.reduce((s, m) => s + m.collectedTotal, 0);
  const remaining = retained.reduce((s, m) => s + m.remainingTotal, 0);
  const remainingCurrent = retained.reduce((s, m) => s + m.remainingCurrent, 0);
  const remainingDebt = retained.reduce((s, m) => s + m.remainingDebt, 0);

  return { unpaidMonths, totalDue, totalPaid, remaining, remainingCurrent, remainingDebt };
}

export type ReminderMini = {
  level: number;
  channel: string;
  status: string;
  created_at: string;
  period_start: string;
};

export type CreateNoticeInput = {
  entity_id: string;
  tenant_id: string;
  lease_id: string | null;
  reference: string;
  amount_due: number;
  currency: currency_code;
  deadline_date: string;
  internal_note?: string | null;
  created_by?: string | null;
};

/** Insert a formal_notices row. */
export async function createFormalNotice(input: CreateNoticeInput): Promise<FormalNotice> {
  const { data, error } = await supabase
    .from("formal_notices")
    .insert({
      entity_id: input.entity_id,
      tenant_id: input.tenant_id,
      lease_id: input.lease_id,
      reference: input.reference,
      amount_due: input.amount_due,
      currency: input.currency,
      deadline_date: input.deadline_date,
      internal_note: input.internal_note ?? null,
      created_by: input.created_by ?? null,
      status: "generated",
    })
    .select()
    .single();
  if (error) throw error;
  return data as FormalNotice;
}

/** Mark a notice as sent (channel + timestamp). */
export async function markNoticeSent(noticeId: string, channel: FormalNoticeChannel): Promise<void> {
  const { error } = await supabase
    .from("formal_notices")
    .update({
      status: "sent",
      channel,
      sent_at: new Date().toISOString(),
    })
    .eq("id", noticeId);
  if (error) throw error;
}

/** List notices for a tenant, newest first. */
export async function listTenantNotices(
  entityId: string,
  tenantId: string,
): Promise<FormalNotice[]> {
  const { data, error } = await supabase
    .from("formal_notices")
    .select("*")
    .eq("entity_id", entityId)
    .eq("tenant_id", tenantId)
    // Hide cancelled records from operational list; cancelled data remains available for audit.
    .is("cancelled_at", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as FormalNotice[];
}

/** Upload the PDF to the (private) `documents` bucket and store reference. */
export async function uploadNoticePdf(
  entityId: string,
  noticeId: string,
  blob: Blob,
  fileName: string,
): Promise<string> {
  // Opaque storage path (no PII in filename/path). Legacy URLs remain valid.
  const path = `${entityId}/formal-notices/${noticeId}-${crypto.randomUUID()}.pdf`;
  const { error: upErr } = await supabase.storage
    .from("documents")
    .upload(path, blob, { upsert: true, contentType: "application/pdf" });
  if (upErr) throw upErr;
  const { error: updErr } = await supabase
    .from("formal_notices")
    .update({ pdf_url: path })
    .eq("id", noticeId);
  if (updErr) {
    // Best-effort cleanup to avoid orphan files when DB write fails after upload.
    try {
      await supabase.storage.from("documents").remove([path]);
    } catch {
      if (import.meta.env.DEV) {
        console.warn("Storage cleanup failed for formal notice PDF:", { path, updErr });
      }
    }
    throw updErr;
  }
  return path;
}

export const SIGNED_URL_TTL_DOWNLOAD = 60;
export const SIGNED_URL_TTL_PREVIEW = 300;
export const SIGNED_URL_TTL_SHARE = 3600;

/** Get a temporary signed URL to share the PDF. */
export async function getNoticeSignedUrl(path: string, ttlSeconds: number = SIGNED_URL_TTL_SHARE): Promise<string> {
  const { data, error } = await supabase.storage
    .from("documents")
    .createSignedUrl(path, ttlSeconds);
  if (error) throw error;
  return data.signedUrl;
}
