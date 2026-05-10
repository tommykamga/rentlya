/**
 * UX RULE — VOCABULAIRE UNIFIÉ
 * UI FR : "Quittances groupées" (jamais "Envoi groupé" / "Bulk").
 * "Quittance" / "Quittance partielle" / "Avis d'échéance" — pas de "Reçu".
 * Les types TS (Receipt, ReceiptType, etc.) ne changent pas.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { format, startOfMonth, endOfMonth, subMonths, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import JSZip from "jszip";
import { toast } from "sonner";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  FileWarning,
  History,
  Layers,
  Loader2,
  Mail,
  MessageCircle,
  Send,
  ShieldAlert,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import { useAuth } from "@/contexts/AuthContext";

import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { ListBlockSkeleton } from "@/components/skeletons/PageSkeletons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import { generateReceiptPdf, receiptFileName } from "@/lib/pdf";
import { formatMoney, FALLBACK_UI_CURRENCY } from "@/lib/format";
import { type RevisionLike } from "@/lib/rent-revision";
import { buildEmailBody, buildEmailSubject } from "@/lib/share";
import type { RepaymentPlan, RepaymentAllocation } from "@/lib/repayment-plans";
import { computeLeaseLedger } from "@/lib/finance/ledgerEngine";
import type { receipt_type, currency_code } from "@/types/db";
import { track } from "@/lib/analytics/track";
import { toBatchSizeBucket } from "@/lib/analytics/buckets";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type DocType = "receipt" | "partial" | "notice";
type SendStatus =
  | "pending"
  | "sent_email"
  | "sent_whatsapp"
  | "sent_both"
  | "error"
  | "missing_email"
  | "missing_phone"
  | "missing_pdf";
type StatusFilter = "all" | "to_send" | "sent" | "error";
type TypeFilter = "all" | "receipt" | "partial" | "notice";
type PeriodPreset = "current" | "previous" | "custom";

type LeaseRow = {
  id: string;
  tenant_id: string;
  property_id: string;
  rent: number;
  charges: number;
  start_date: string;
  end_date: string | null;
  status: string;
  housing_aid_enabled: boolean;
  housing_aid_amount: number;
  housing_aid_payee: string;
  housing_aid_start_date: string | null;
  housing_aid_end_date: string | null;
  tenants: {
    full_name: string;
    email: string | null;
    phone: string | null;
  } | null;
  properties: {
    name: string;
    address: string | null;
    city: string | null;
    country: string | null;
    type: string | null;
    currency: currency_code;
  } | null;
};

type SendChannelLog = "email" | "whatsapp" | "download";

type Row = {
  leaseId: string;
  tenantId: string;
  tenantName: string;
  tenantEmail: string | null;
  tenantPhone: string | null;
  propertyId: string;
  propertyName: string;
  propertyAddress: string | null;
  propertyCity: string | null;
  propertyCountry: string | null;
  propertyType: string | null;
  currency: currency_code;
  periodStart: string;
  periodEnd: string;
  amount: number;
  rent: number;
  charges: number;
  housingAid: number;
  debtRepayment: number;
  debtPaid: number;
  paid: number;
  remaining: number;
  docType: DocType;
  receiptId: string | null;
  receiptNumber: string | null;
  pdfUrl: string | null;
  emailSent: boolean;
  whatsappSent: boolean;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// NOTE — Aid (APL) is now handled exclusively by ledgerEngine.computeLeaseMonthLedger.
// Do NOT recompute APL here; the engine arbitrates explicit `category="aid"`
// payments vs. presumed landlord aid in a single, consistent place.

function buildDocNumber(type: DocType, periodStart: string, leaseId: string): string {
  const prefix = type === "notice" ? "NOT" : type === "partial" ? "RCP" : "QUI";
  const ym = periodStart.slice(0, 7).replace("-", "");
  return `${prefix}-${ym}-${leaseId.slice(0, 4).toUpperCase()}`;
}

function inferDocType(remaining: number, paid: number): DocType {
  if (remaining <= 0) return "receipt";
  if (paid > 0 && remaining > 0) return "partial";
  return "notice";
}

function periodPresetRange(preset: PeriodPreset): { start: string; end: string } {
  if (preset === "previous") {
    const d = subMonths(new Date(), 1);
    return {
      start: format(startOfMonth(d), "yyyy-MM-dd"),
      end: format(endOfMonth(d), "yyyy-MM-dd"),
    };
  }
  return {
    start: format(startOfMonth(new Date()), "yyyy-MM-dd"),
    end: format(endOfMonth(new Date()), "yyyy-MM-dd"),
  };
}

function leaseActiveInPeriod(l: LeaseRow, periodStart: string, periodEnd: string): boolean {
  if (l.start_date > periodEnd) return false;
  if (l.end_date && l.end_date < periodStart) return false;
  return true;
}

function normalizePhoneIntl(phone: string): string {
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (hasPlus) return digits;
  if (digits.length === 9 && digits.startsWith("6")) return `237${digits}`;
  return digits;
}

function buildShareArgs(r: Row, entityName: string) {
  return {
    type: (r.docType === "notice" ? "notice" : "receipt") as receipt_type,
    isPartial: r.docType === "partial",
    isFullyPaid: r.docType === "receipt",
    tenantName: r.tenantName,
    tenantEmail: r.tenantEmail,
    tenantPhone: r.tenantPhone,
    entityName,
    propertyName: r.propertyName,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    amount: r.amount,
    paid: r.paid,
    remaining: r.remaining,
    currency: r.currency,
    pdfUrl: r.pdfUrl,
  };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function BulkReceipts() {
  const { currentEntity } = useEntity();
  const { user } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("current");
  const [periodStart, setPeriodStart] = useState(() => periodPresetRange("current").start);
  const [periodEnd, setPeriodEnd] = useState(() => periodPresetRange("current").end);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"email" | "whatsapp" | null>(null);

  // -------------------------------------------------------------------------
  // Period preset → date range
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (periodPreset === "custom") return;
    const r = periodPresetRange(periodPreset);
    setPeriodStart(r.start);
    setPeriodEnd(r.end);
  }, [periodPreset]);

  // -------------------------------------------------------------------------
  // Data load
  // -------------------------------------------------------------------------
  const load = async () => {
    if (!currentEntity) return;
    setLoading(true);
    try {
      const [{ data: ls }, { data: rc }, { data: pays }, { data: sends }, { data: revs }, { data: rpPlans }, { data: rpAllocs }] =
        await Promise.all([
          supabase
            .from("leases")
            .select(
              "id, tenant_id, property_id, rent, charges, start_date, end_date, status, housing_aid_enabled, housing_aid_amount, housing_aid_payee, housing_aid_start_date, housing_aid_end_date, tenants(full_name, email, phone), properties(name, address, city, country, type, currency)",
            )
            .eq("entity_id", currentEntity.id)
            .in("status", ["active", "ended"]),
          supabase
            .from("receipts")
            .select("id, lease_id, tenant_id, period_start, period_end, amount, currency, type, status, number, pdf_url")
            .eq("entity_id", currentEntity.id)
            .gte("period_start", periodStart)
            .lte("period_start", periodEnd),
          supabase
            .from("payments")
            .select("lease_id, tenant_id, receipt_id, amount, period_start, category, paid_on")
            .eq("entity_id", currentEntity.id)
            .gte("paid_on", periodStart)
            .lte("paid_on", periodEnd),
          supabase
            .from("bulk_send_logs")
            .select("receipt_id, channel, status")
            .eq("entity_id", currentEntity.id)
            .gte("period_start", periodStart)
            .lte("period_start", periodEnd)
            .eq("status", "sent"),
          supabase
            .from("rent_revisions")
            .select("lease_id, effective_date, new_rent, new_charges")
            .eq("entity_id", currentEntity.id)
            .order("effective_date", { ascending: true }),
          supabase
            .from("repayment_plans")
            .select("*")
            .eq("entity_id", currentEntity.id),
          supabase
            .from("repayment_allocations")
            .select("*")
            .eq("entity_id", currentEntity.id)
        ]);

      const leases = (ls ?? []) as unknown as LeaseRow[];
      const receipts = rc ?? [];
      const payments = pays ?? [];
      const sendLogs = sends ?? [];
      const plans = (rpPlans ?? []) as RepaymentPlan[];
      const allocs = (rpAllocs ?? []) as RepaymentAllocation[];

      // Index revisions per lease for the rent engine.
      const revisionsByLease = new Map<string, RevisionLike[]>();
      for (const r of revs ?? []) {
        const rr = r as unknown as { lease_id: string } & RevisionLike;
        const k = rr.lease_id;
        if (!revisionsByLease.has(k)) revisionsByLease.set(k, []);
        revisionsByLease.get(k)!.push(rr);
      }

      // Group plans + allocations by tenant
      const plansByTenant = new Map<string, RepaymentPlan[]>();
      for (const p of plans) {
        const arr = plansByTenant.get(p.tenant_id) ?? [];
        arr.push(p);
        plansByTenant.set(p.tenant_id, arr);
      }
      // Allocations are per-tenant (via plan_id), but ledgerEngine keeps them
      // separated from rent sources automatically.
      const allocsByTenant = new Map<string, RepaymentAllocation[]>();
      const tenantByPlan = new Map<string, string>();
      for (const p of plans) tenantByPlan.set(p.id, p.tenant_id);
      for (const a of allocs) {
        const tid = tenantByPlan.get(a.plan_id);
        if (!tid) continue;
        const arr = allocsByTenant.get(tid) ?? [];
        arr.push(a);
        allocsByTenant.set(tid, arr);
      }

      // Index helpers
      const sentByReceipt: Record<string, { email: boolean; whatsapp: boolean }> = {};
      for (const s of sendLogs) {
        const k = s.receipt_id as string;
        if (!sentByReceipt[k]) sentByReceipt[k] = { email: false, whatsapp: false };
        if (s.channel === "email") sentByReceipt[k].email = true;
        if (s.channel === "whatsapp") sentByReceipt[k].whatsapp = true;
      }

      const out: Row[] = [];

      for (const l of leases) {
        if (!leaseActiveInPeriod(l, periodStart, periodEnd)) continue;

        const revs = revisionsByLease.get(l.id) ?? null;
        const tenantPlans = plansByTenant.get(l.tenant_id) ?? null;
        const tenantAllocs = allocsByTenant.get(l.tenant_id) ?? null;

        // Use ledgerEngine month-level fields as the single source of truth
        // for expected/collected/remaining, including bundled debt only.
        const leasePayments = payments.filter(
          (p) => !p.lease_id || p.lease_id === l.id,
        );

        type ComputeArgs = Parameters<typeof computeLeaseLedger>;
        const leaseLedger = computeLeaseLedger(
          l as unknown as ComputeArgs[0],
          leasePayments as unknown as ComputeArgs[1],
          { revisions: revs ?? undefined },
          {
            revisions: revs ?? undefined,
            plans: tenantPlans as unknown as NonNullable<ComputeArgs[2]>["plans"],
            allocations: tenantAllocs as unknown as NonNullable<ComputeArgs[2]>["allocations"],
          },
        );
        const month = leaseLedger.months.find((m) => m.periodStart === periodStart) ?? null;
        if (!month) continue;

        const amount = month.expectedTotal;
        const aid = month.aidReceived;
        const effectivePaid = month.collectedTotal;
        const remaining = month.remainingTotal;
        const docType = inferDocType(remaining, effectivePaid);

        // Find existing receipt for this lease & period
        const r = receipts.find(
          (x) => x.lease_id === l.id && x.period_start === periodStart,
        );
        const sent = r ? sentByReceipt[r.id] ?? { email: false, whatsapp: false } : { email: false, whatsapp: false };

        out.push({
          leaseId: l.id,
          tenantId: l.tenant_id,
          tenantName: l.tenants?.full_name ?? "—",
          tenantEmail: l.tenants?.email ?? null,
          tenantPhone: l.tenants?.phone ?? null,
          propertyId: l.property_id,
          propertyName: l.properties?.name ?? "—",
          propertyAddress: l.properties?.address ?? null,
          propertyCity: l.properties?.city ?? null,
          propertyCountry: l.properties?.country ?? null,
          propertyType: l.properties?.type ?? null,
          currency: (l.properties?.currency ?? currentEntity.currency ?? FALLBACK_UI_CURRENCY) as currency_code,
          periodStart,
          periodEnd,
          amount,
          rent: month.expectedRent,
          charges: month.expectedCharges,
          housingAid: aid,
          debtRepayment: month.expectedDebt,
          debtPaid: month.collectedDebt,
          paid: effectivePaid,
          remaining,
          docType,
          receiptId: r?.id ?? null,
          receiptNumber: (r?.number as string | null) ?? null,
          pdfUrl: (r?.pdf_url as string | null) ?? null,
          emailSent: sent.email,
          whatsappSent: sent.whatsapp,
        });
      }

      out.sort((a, b) => a.tenantName.localeCompare(b.tenantName));
      setRows(out);
      setSelected({});
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentEntity?.id, periodStart, periodEnd]);

  // -------------------------------------------------------------------------
  // Filters
  // -------------------------------------------------------------------------
  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (typeFilter !== "all" && r.docType !== typeFilter) return false;
      if (statusFilter === "sent" && !(r.emailSent || r.whatsappSent)) return false;
      if (statusFilter === "to_send" && (r.emailSent || r.whatsappSent)) return false;
      if (statusFilter === "error") {
        const hasError =
          (!r.tenantEmail && !r.tenantPhone) ||
          (r.docType === "receipt" && r.remaining > 0);
        if (!hasError) return false;
      }
      return true;
    });
  }, [rows, typeFilter, statusFilter]);

  const isBulkDataEmpty = rows.length === 0;
  const isBulkFilteredEmpty = rows.length > 0 && filtered.length === 0;

  const clearBulkFilters = () => {
    setStatusFilter("all");
    setTypeFilter("all");
  };

  const bulkValueChips = [
    { label: t("bulkReceipts.emptyChipBatch"), Icon: Layers },
    { label: t("bulkReceipts.emptyChipHistory"), Icon: History },
    { label: t("bulkReceipts.emptyChipPdf"), Icon: FileText },
    { label: t("bulkReceipts.emptyChipShare"), Icon: Send },
  ] as const;

  const allSelected =
    filtered.length > 0 && filtered.every((r) => selected[r.leaseId]);
  const someSelected = filtered.some((r) => selected[r.leaseId]);
  const selectedRows = filtered.filter((r) => selected[r.leaseId]);

  const summary = useMemo(() => {
    let toSend = 0;
    let sent = 0;
    let missingEmail = 0;
    let missingPhone = 0;
    for (const r of rows) {
      if (r.emailSent || r.whatsappSent) sent += 1;
      else toSend += 1;
      if (!r.tenantEmail) missingEmail += 1;
      if (!r.tenantPhone) missingPhone += 1;
    }
    return { toSend, sent, missingEmail, missingPhone };
  }, [rows]);

  // -------------------------------------------------------------------------
  // PDF generation + storage
  // -------------------------------------------------------------------------
  const ensurePdfForRow = async (row: Row): Promise<{ blob: Blob; url: string | null; receiptId: string }> => {
    if (!currentEntity) throw new Error("no entity");

    const number =
      row.receiptNumber ?? buildDocNumber(row.docType, row.periodStart, row.leaseId);

    const blob = generateReceiptPdf({
      type: (row.docType === "notice" ? "notice" : "receipt") as receipt_type,
      number,
      entityName: currentEntity.name,
      entityEmail: currentEntity.contact_email ?? null,
      entityPhone: currentEntity.contact_phone ?? null,
      tenantName: row.tenantName,
      tenantEmail: row.tenantEmail,
      tenantPhone: row.tenantPhone,
      leaseReference: row.leaseId.replace(/-/g, "").slice(0, 10).toUpperCase(),
      propertyName: row.propertyName,
      propertyAddress: row.propertyAddress,
      propertyCity: row.propertyCity,
      propertyCountry: row.propertyCountry,
      propertyType: row.propertyType,
      amount: row.amount - row.debtRepayment, // pdf.ts re-adds debt to totalDue
      rent: row.rent,
      charges: row.charges,
      housingAid: row.housingAid > 0 ? row.housingAid : null,
      housingAidPayee: row.housingAid > 0 ? "landlord" : null,
      debtRepayment: row.debtRepayment > 0 ? row.debtRepayment : null,
      paid: row.paid,
      currency: row.currency,
      periodStart: row.periodStart,
      periodEnd: row.periodEnd,
      issuedOn: format(new Date(), "yyyy-MM-dd"),
    });

    // Upsert receipt row if missing
    let receiptId = row.receiptId;
    const baseStatus =
      row.docType === "receipt" ? "paid" : row.docType === "partial" ? "sent" : "draft";

    if (!receiptId) {
      const { data: ins, error } = await supabase
        .from("receipts")
        .insert({
          entity_id: currentEntity.id,
          lease_id: row.leaseId,
          tenant_id: row.tenantId,
          property_id: row.propertyId,
          type: row.docType === "notice" ? "notice" : "receipt",
          status: baseStatus as "draft" | "sent" | "paid",
          period_start: row.periodStart,
          period_end: row.periodEnd,
          amount: row.amount,
          currency: row.currency,
          number,
        })
        .select("id")
        .single();
      if (error) throw error;
      receiptId = ins!.id as string;
    }

    // Upload PDF to private storage if not yet uploaded
    let pdfUrl = row.pdfUrl;
    if (!pdfUrl) {
      const path = `${currentEntity.id}/bulk/${row.periodStart}/${receiptId}.pdf`;
      const { error: upErr } = await supabase.storage
        .from("receipts")
        .upload(path, blob, { contentType: "application/pdf", upsert: true });
      if (!upErr) {
        pdfUrl = path;
        await supabase
          .from("receipts")
          .update({ pdf_url: path })
          .eq("id", receiptId);
      }
    }

    // Refresh row in state
    setRows((prev) =>
      prev.map((r) =>
        r.leaseId === row.leaseId
          ? { ...r, receiptId, receiptNumber: number, pdfUrl }
          : r,
      ),
    );

    void track("receipt.pdf_generated", {
      doc_type: row.docType === "notice" ? "notice" : row.docType === "partial" ? "partial" : "receipt",
      batch_size_bucket: toBatchSizeBucket(1),
    });

    return { blob, url: pdfUrl, receiptId: receiptId! };
  };

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  const toggleAll = (v: boolean) => {
    const next: Record<string, boolean> = {};
    if (v) for (const r of filtered) next[r.leaseId] = true;
    setSelected(next);
  };

  const downloadBlob = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const logSend = async (
    row: Row,
    receiptId: string,
    channel: SendChannelLog,
    recipient: string | null,
    status: "sent" | "error" | "skipped",
    error?: string,
  ) => {
    if (!currentEntity) return;
    await supabase.from("bulk_send_logs").insert({
      entity_id: currentEntity.id,
      receipt_id: receiptId,
      tenant_id: row.tenantId,
      lease_id: row.leaseId,
      period_start: row.periodStart,
      channel,
      recipient,
      status,
      error: error ?? null,
      triggered_by: user?.id ?? null,
    });
  };

  const generatePdfsBulk = async () => {
    if (selectedRows.length === 0) return toast.error(t("bulkReceipts.selectFirst"));
    setBusy(true);
    setProgress(0);
    setProgressTotal(selectedRows.length);
    let done = 0;
    let errors = 0;
    for (const row of selectedRows) {
      try {
        await ensurePdfForRow(row);
      } catch (e: unknown) {
        errors += 1;
        if (import.meta.env.DEV) console.error(e);
      }
      done += 1;
      setProgress(done);
    }
    setBusy(false);
    toast.success(
      t("bulkReceipts.pdfsGenerated", { count: done - errors, errors }),
    );
    load();
  };

  const downloadZip = async () => {
    if (selectedRows.length === 0) return toast.error(t("bulkReceipts.selectFirst"));
    setBusy(true);
    setProgress(0);
    setProgressTotal(selectedRows.length);
    const zip = new JSZip();
    let done = 0;
    for (const row of selectedRows) {
      try {
        const { blob, receiptId } = await ensurePdfForRow(row);
        zip.file(
          receiptFileName({
            type: row.docType === "notice" ? "notice" : "receipt",
            tenantName: row.tenantName,
            propertyName: row.propertyName,
            periodStart: row.periodStart,
            isPartial: row.docType === "partial",
          }),
          blob,
        );
        await logSend(row, receiptId, "download", null, "sent");
      } catch (e) {
        if (import.meta.env.DEV) console.error(e);
      }
      done += 1;
      setProgress(done);
    }
    const content = await zip.generateAsync({ type: "blob" });
    downloadBlob(content, `quittances-${periodStart}.zip`);
    setBusy(false);
    toast.success(t("bulkReceipts.zipReady", { count: done }));
    load();
  };

  const sendOne = async (row: Row, channel: "email" | "whatsapp"): Promise<{ ok: boolean; reason?: string; receiptId?: string }> => {
    if (!currentEntity) return { ok: false };

    // Anti-doublon
    if (channel === "email" && row.emailSent) {
      return { ok: false, reason: "already_sent" };
    }
    if (channel === "whatsapp" && row.whatsappSent) {
      return { ok: false, reason: "already_sent" };
    }

    // Validation
    if (channel === "email" && !row.tenantEmail) {
      if (row.receiptId) await logSend(row, row.receiptId, "email", null, "error", "missing_email");
      return { ok: false, reason: "missing_email" };
    }
    if (channel === "whatsapp" && !row.tenantPhone) {
      if (row.receiptId) await logSend(row, row.receiptId, "whatsapp", null, "error", "missing_phone");
      return { ok: false, reason: "missing_phone" };
    }

    let receiptId = row.receiptId;
    let pdfUrl = row.pdfUrl;
    if (!receiptId || !pdfUrl) {
      try {
        const r = await ensurePdfForRow(row);
        receiptId = r.receiptId;
        pdfUrl = r.url;
      } catch (e: unknown) {
        return { ok: false, reason: "pdf_error" };
      }
    }

    // Generate signed URL for sharing
    const SIGNED_URL_TTL_SHARE = 60 * 60 * 24; // 24h max for sharing sensitive PDFs
    let signed: string | null = null;
    if (pdfUrl) {
      const { data } = await supabase.storage
        .from("receipts")
        .createSignedUrl(pdfUrl, SIGNED_URL_TTL_SHARE);
      signed = data?.signedUrl ?? null;
    }

    const args = buildShareArgs({ ...row, pdfUrl: signed }, currentEntity.name);

    if (channel === "email") {
      const subject = encodeURIComponent(buildEmailSubject(args));
      const body = encodeURIComponent(buildEmailBody(args));
      const url = `mailto:${row.tenantEmail}?subject=${subject}&body=${body}`;
      window.open(url, "_blank");
      await logSend(row, receiptId!, "email", row.tenantEmail, "sent");
      return { ok: true, receiptId: receiptId! };
    } else {
      const phone = normalizePhoneIntl(row.tenantPhone!);
      const body = encodeURIComponent(buildEmailBody(args));
      const url = `https://wa.me/${phone}?text=${body}`;
      window.open(url, "_blank");
      await logSend(row, receiptId!, "whatsapp", row.tenantPhone, "sent");
      return { ok: true, receiptId: receiptId! };
    }
  };

  const sendBulk = async (channel: "email" | "whatsapp") => {
    if (selectedRows.length === 0) return toast.error(t("bulkReceipts.selectFirst"));
    setBusy(true);
    setProgress(0);
    setProgressTotal(selectedRows.length);
    let ok = 0;
    let errors = 0;
    let missing = 0;
    let already = 0;
    let done = 0;
    for (const row of selectedRows) {
      // Skip full receipt with remaining > 0
      if (row.docType === "receipt" && row.remaining > 0) {
        errors += 1;
        done += 1;
        setProgress(done);
        continue;
      }
      const r = await sendOne(row, channel);
      if (r.ok) ok += 1;
      else if (r.reason === "missing_email" || r.reason === "missing_phone") missing += 1;
      else if (r.reason === "already_sent") already += 1;
      else errors += 1;
      done += 1;
      setProgress(done);
      // Slight pause so popup blockers behave
      await new Promise((res) => setTimeout(res, 250));
    }
    setBusy(false);
    toast.success(
      t("bulkReceipts.sendSummary", { ok, errors, missing, already }),
    );
    load();
  };

  const askConfirm = (action: "email" | "whatsapp") => {
    if (selectedRows.length === 0) return toast.error(t("bulkReceipts.selectFirst"));
    setConfirmAction(action);
    setConfirmOpen(true);
  };

  // -------------------------------------------------------------------------
  // Row UI helpers
  // -------------------------------------------------------------------------
  const docTypeLabel = (d: DocType) => {
    if (d === "receipt") return t("bulkReceipts.typeReceipt");
    if (d === "partial") return t("bulkReceipts.typePartial");
    return t("bulkReceipts.typeNotice");
  };

  const sendStatusBadge = (r: Row) => {
    if (!r.tenantEmail && !r.tenantPhone) {
      return (
        <Badge variant="destructive" className="gap-1">
          <ShieldAlert className="h-3 w-3" />
          {t("bulkReceipts.statusMissingContact")}
        </Badge>
      );
    }
    if (r.emailSent && r.whatsappSent) {
      return (
        <Badge className="gap-1 bg-emerald-500 text-white hover:bg-emerald-600">
          <CheckCircle2 className="h-3 w-3" />
          {t("bulkReceipts.statusSentBoth")}
        </Badge>
      );
    }
    if (r.emailSent) {
      return (
        <Badge className="gap-1 bg-emerald-500 text-white hover:bg-emerald-600">
          <Mail className="h-3 w-3" />
          {t("bulkReceipts.statusSentEmail")}
        </Badge>
      );
    }
    if (r.whatsappSent) {
      return (
        <Badge className="gap-1 bg-emerald-500 text-white hover:bg-emerald-600">
          <MessageCircle className="h-3 w-3" />
          {t("bulkReceipts.statusSentWhatsapp")}
        </Badge>
      );
    }
    if (!r.pdfUrl) {
      return (
        <Badge variant="outline" className="gap-1">
          <FileWarning className="h-3 w-3" />
          {t("bulkReceipts.statusPdfMissing")}
        </Badge>
      );
    }
    return (
      <Badge variant="secondary" className="gap-1">
        {t("bulkReceipts.statusToSend")}
      </Badge>
    );
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <div className="space-y-4">
      <PageHeader
        title={t("bulkReceipts.title")}
        subtitle={t("bulkReceipts.subtitle")}
      />

      {/* Filters */}
      <div className="card-surface space-y-3 p-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div>
            <Label className="text-xs">{t("bulkReceipts.period")}</Label>
            <Select value={periodPreset} onValueChange={(v) => setPeriodPreset(v as PeriodPreset)}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="current">{t("bulkReceipts.periodCurrent")}</SelectItem>
                <SelectItem value="previous">{t("bulkReceipts.periodPrevious")}</SelectItem>
                <SelectItem value="custom">{t("bulkReceipts.periodCustom")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">{t("bulkReceipts.from")}</Label>
            <Input
              type="date"
              className="h-9"
              value={periodStart}
              onChange={(e) => {
                setPeriodPreset("custom");
                setPeriodStart(e.target.value);
              }}
            />
          </div>
          <div>
            <Label className="text-xs">{t("bulkReceipts.to")}</Label>
            <Input
              type="date"
              className="h-9"
              value={periodEnd}
              onChange={(e) => {
                setPeriodPreset("custom");
                setPeriodEnd(e.target.value);
              }}
            />
          </div>
          <div>
            <Label className="text-xs">{t("bulkReceipts.status")}</Label>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("bulkReceipts.statusAll")}</SelectItem>
                <SelectItem value="to_send">{t("bulkReceipts.statusToSend")}</SelectItem>
                <SelectItem value="sent">{t("bulkReceipts.statusSent")}</SelectItem>
                <SelectItem value="error">{t("bulkReceipts.statusError")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <Label className="text-xs">{t("bulkReceipts.docType")}</Label>
            <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as TypeFilter)}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("bulkReceipts.typeAll")}</SelectItem>
                <SelectItem value="receipt">{t("bulkReceipts.typeReceipt")}</SelectItem>
                <SelectItem value="partial">{t("bulkReceipts.typePartial")}</SelectItem>
                <SelectItem value="notice">{t("bulkReceipts.typeNotice")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="card-surface p-3">
          <div className="text-[11px] text-muted-foreground">{t("bulkReceipts.toSend")}</div>
          <div className="text-lg font-semibold">{summary.toSend}</div>
        </div>
        <div className="card-surface p-3">
          <div className="text-[11px] text-muted-foreground">{t("bulkReceipts.sent")}</div>
          <div className="text-lg font-semibold text-emerald-600">{summary.sent}</div>
        </div>
        <div className="card-surface p-3">
          <div className="text-[11px] text-muted-foreground">{t("bulkReceipts.missingEmail")}</div>
          <div className="text-lg font-semibold text-amber-600">{summary.missingEmail}</div>
        </div>
        <div className="card-surface p-3">
          <div className="text-[11px] text-muted-foreground">{t("bulkReceipts.missingPhone")}</div>
          <div className="text-lg font-semibold text-amber-600">{summary.missingPhone}</div>
        </div>
      </div>

      {/* Bulk actions */}
      <div className="card-surface flex flex-wrap items-center gap-2 p-3">
        <div className="flex items-center gap-2">
          <Checkbox
            checked={allSelected}
            onCheckedChange={(v) => toggleAll(Boolean(v))}
            aria-label={t("bulkReceipts.selectAll")}
          />
          <span className="text-sm">
            {selectedRows.length} / {filtered.length} {t("bulkReceipts.selected")}
          </span>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !someSelected}
            onClick={generatePdfsBulk}
          >
            <FileWarning className="mr-1 h-4 w-4" />
            {t("bulkReceipts.actionGenerate")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !someSelected}
            onClick={downloadZip}
          >
            <Download className="mr-1 h-4 w-4" />
            {t("bulkReceipts.actionZip")}
          </Button>
          <Button
            size="sm"
            disabled={busy || !someSelected}
            onClick={() => askConfirm("email")}
          >
            <Mail className="mr-1 h-4 w-4" />
            {t("bulkReceipts.actionEmail")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || !someSelected}
            onClick={() => askConfirm("whatsapp")}
          >
            <MessageCircle className="mr-1 h-4 w-4" />
            {t("bulkReceipts.actionWhatsapp")}
          </Button>
        </div>
      </div>

      {busy && (
        <div className="card-surface space-y-2 p-3">
          <div className="flex items-center gap-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("bulkReceipts.processing", { done: progress, total: progressTotal })}
          </div>
          <Progress value={progressTotal ? (progress / progressTotal) * 100 : 0} />
        </div>
      )}

      {/* List */}
      {loading ? (
        <ListBlockSkeleton rows={6} height={72} minHeight={300} />
      ) : isBulkDataEmpty ? (
        <div className="mx-auto w-full max-w-xl space-y-3">
          <EmptyState
            className="max-w-xl"
            icon={Send}
            title={t("bulkReceipts.emptyDataTitle")}
            description={t("bulkReceipts.emptyDataDesc")}
            action={{ label: t("bulkReceipts.emptyDataCta"), onClick: () => navigate("/leases") }}
            valueChips={[...bulkValueChips]}
          />
          <p className="px-2 text-center">
            <Link
              to="/receipts"
              className="text-xs font-medium text-muted-foreground/75 underline-offset-4 transition hover:text-muted-foreground hover:underline"
            >
              {t("bulkReceipts.emptyDataLinkReceipts")}
            </Link>
          </p>
        </div>
      ) : isBulkFilteredEmpty ? (
        <EmptyState
          className="max-w-xl"
          variant="filtered"
          icon={Send}
          title={t("bulkReceipts.emptyFilteredTitle")}
          description={t("bulkReceipts.emptyFilteredDesc")}
          action={{ label: t("bulkReceipts.clearFilters"), onClick: clearBulkFilters }}
          valueChips={[...bulkValueChips]}
        />
      ) : (
        <ul className="space-y-2">
          {filtered.map((r) => (
            <li key={r.leaseId} className="card-surface p-3">
              <div className="flex items-start gap-3">
                <Checkbox
                  className="mt-1"
                  checked={!!selected[r.leaseId]}
                  onCheckedChange={(v) =>
                    setSelected((prev) => ({ ...prev, [r.leaseId]: Boolean(v) }))
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="truncate text-sm font-semibold">{r.tenantName}</div>
                    <span className="text-xs text-muted-foreground">·</span>
                    <div className="truncate text-xs text-muted-foreground">{r.propertyName}</div>
                    <span className="ml-auto text-[11px] text-muted-foreground">
                      {format(parseISO(r.periodStart), "MMM yyyy", { locale: fr })}
                    </span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="text-[10px]">
                      {docTypeLabel(r.docType)}
                    </Badge>
                    {sendStatusBadge(r)}
                  </div>

                  <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <div className="text-muted-foreground">{t("bulkReceipts.due")}</div>
                      <div className="font-semibold">{formatMoney(r.amount, r.currency)}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">{t("bulkReceipts.paid")}</div>
                      <div className="font-semibold text-emerald-600">
                        {formatMoney(r.paid, r.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">{t("bulkReceipts.remaining")}</div>
                      <div
                        className={`font-semibold ${
                          r.remaining > 0 ? "text-rose-600" : "text-emerald-600"
                        }`}
                      >
                        {formatMoney(r.remaining, r.currency)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Mail className="h-3 w-3" />
                    <span className={r.tenantEmail ? "" : "italic"}>
                      {r.tenantEmail ?? t("bulkReceipts.noEmail")}
                    </span>
                    <span>·</span>
                    <MessageCircle className="h-3 w-3" />
                    <span className={r.tenantPhone ? "" : "italic"}>
                      {r.tenantPhone ?? t("bulkReceipts.noPhone")}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      disabled={busy}
                      onClick={async () => {
                        const { blob } = await ensurePdfForRow(r);
                        downloadBlob(
                          blob,
                          receiptFileName({
                            type: r.docType === "notice" ? "notice" : "receipt",
                            tenantName: r.tenantName,
                            propertyName: r.propertyName,
                            periodStart: r.periodStart,
                            isPartial: r.docType === "partial",
                          }),
                        );
                      }}
                    >
                      <Download className="mr-1 h-3 w-3" />
                      {t("bulkReceipts.rowDownload")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      disabled={busy || !r.tenantEmail}
                      onClick={async () => {
                        const res = await sendOne(r, "email");
                        if (res.ok) toast.success(t("bulkReceipts.emailOpened"));
                        else if (res.reason === "already_sent") toast.info(t("bulkReceipts.alreadySent"));
                        else toast.error(t("bulkReceipts.sendFailed"));
                        load();
                      }}
                    >
                      <Mail className="mr-1 h-3 w-3" />
                      {t("bulkReceipts.rowEmail")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      disabled={busy || !r.tenantPhone}
                      onClick={async () => {
                        const res = await sendOne(r, "whatsapp");
                        if (res.ok) toast.success(t("bulkReceipts.whatsappOpened"));
                        else if (res.reason === "already_sent") toast.info(t("bulkReceipts.alreadySent"));
                        else toast.error(t("bulkReceipts.sendFailed"));
                        load();
                      }}
                    >
                      <MessageCircle className="mr-1 h-3 w-3" />
                      {t("bulkReceipts.rowWhatsapp")}
                    </Button>
                  </div>

                  {r.docType === "receipt" && r.remaining > 0 && (
                    <div className="mt-2 flex items-center gap-1 text-[11px] text-rose-600">
                      <AlertCircle className="h-3 w-3" />
                      {t("bulkReceipts.warningReceiptUnpaid")}
                    </div>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (open) void track("receipt.flow_opened", { surface: "bulk_receipts_send_confirm" });
          setConfirmOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("bulkReceipts.confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("bulkReceipts.confirmDesc", { count: selectedRows.length })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmAction) sendBulk(confirmAction);
                setConfirmOpen(false);
              }}
            >
              {t("common.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
