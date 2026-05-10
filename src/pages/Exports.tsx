import { useEffect, useMemo, useState } from "react";
import { format, startOfMonth, endOfMonth, parseISO } from "date-fns";
import JSZip from "jszip";
import { toast } from "sonner";
import {
  FileText,
  Wallet,
  BarChart3,
  Download,
  Loader2,
  FileArchive,
} from "lucide-react";

import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import { generateReceiptPdf, receiptFileName } from "@/lib/pdf";
// SOURCE OF TRUTH for rent / aid / debt totals — do NOT recompute APL here.
// Use computeLeaseLedger so CSV exports stay consistent with Dashboard / Receipts.
import {
  computeLeaseLedger,
  type LedgerLeaseInput,
  type LedgerMonth,
  type LedgerPaymentInput,
} from "@/lib/finance/ledgerEngine";
import type { RepaymentPlan, RepaymentAllocation } from "@/lib/repayment-plans";
import { FALLBACK_UI_CURRENCY } from "@/lib/format";
import { useFeatureGate } from "@/lib/billing/usePlan";
import { Sparkles } from "lucide-react";
import SocialProof from "@/components/billing/SocialProof";

type Tenant = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  property_id: string | null;
};
type Lease = {
  id: string;
  tenant_id: string;
  property_id: string;
  start_date: string;
  end_date: string | null;
  rent: number;
  charges: number;
  deposit: number;
  due_day: number;
  frequency: string;
  housing_aid_enabled: boolean;
  housing_aid_amount: number;
  housing_aid_payee: string;
  housing_aid_type: string | null;
  housing_aid_start_date: string | null;
  housing_aid_end_date: string | null;
  status: string;
};
type Property = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  country: string | null;
  type: string | null;
  currency: string;
};
type Receipt = {
  id: string;
  type: "receipt" | "notice";
  number: string | null;
  tenant_id: string | null;
  property_id: string | null;
  lease_id: string | null;
  period_start: string;
  period_end: string;
  amount: number;
  currency: string;
  status: string;
  issued_on: string;
};
type Payment = {
  id: string;
  tenant_id: string | null;
  lease_id: string | null;
  receipt_id: string | null;
  amount: number;
  currency: string | null;
  category: string;
  paid_on: string;
  period_start: string | null;
  note: string | null;
};

// --- Local row types used by exports (minimal, non-invasive) ---
type TenantRow = Tenant;
type LeaseRow = Lease & { currency?: string | null };
type PropertyRow = Property;
type ReceiptRow = Receipt;
type PaymentRow = Pick<
  Payment,
  "tenant_id" | "lease_id" | "receipt_id" | "amount" | "category" | "paid_on" | "period_start"
>;
type RepaymentPlanRow = RepaymentPlan;
type RepaymentAllocationRow = RepaymentAllocation;
type RentRevisionRow = { effective_date: string; new_rent: number | string; new_charges: number | string | null };

function toNumber(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return "Erreur inconnue";
  }
}

function asHousingAidPayee(v: unknown): "landlord" | "tenant" | null {
  if (v === "landlord" || v === "tenant") return v;
  return null;
}

function asLedgerLeaseInput(l: LeaseRow): LedgerLeaseInput {
  return {
    id: l.id,
    tenant_id: l.tenant_id,
    property_id: l.property_id,
    start_date: l.start_date,
    end_date: l.end_date ?? null,
    rent: l.rent,
    charges: l.charges ?? 0,
    due_day: l.due_day ?? null,
    frequency: l.frequency ?? null,
    housing_aid_enabled: l.housing_aid_enabled ?? null,
    housing_aid_amount: l.housing_aid_amount ?? null,
    housing_aid_payee: l.housing_aid_payee ?? null,
    housing_aid_start_date: l.housing_aid_start_date ?? null,
    housing_aid_end_date: l.housing_aid_end_date ?? null,
  };
}

function asLedgerPayments(rows: PaymentRow[]): LedgerPaymentInput[] {
  return rows.map((p) => ({
    amount: p.amount,
    paid_on: p.paid_on ?? null,
    period_start: p.period_start ?? null,
    category: p.category ?? null,
    lease_id: p.lease_id ?? null,
  }));
}

function getLedgerMonthForPeriod(leaseLedger: { months: LedgerMonth[] }, periodStart: string): LedgerMonth | null {
  return leaseLedger.months.find((m) => m.periodStart === periodStart) ?? null;
}

const csvEscape = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  if (/[",;\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};
const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};
const downloadCsv = (rows: (string | number)[][], filename: string) => {
  const csv = "\uFEFF" + rows.map((r) => r.map(csvEscape).join(";")).join("\n");
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), filename);
};
const safeName = (s: string) =>
  (s || "").replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);

export default function Exports() {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();

  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [leases, setLeases] = useState<Lease[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [plans, setPlans] = useState<RepaymentPlan[]>([]);
  const [allocations, setAllocations] = useState<RepaymentAllocation[]>([]);
  const [loading, setLoading] = useState(true);

  const today = new Date();
  const defStart = format(startOfMonth(new Date(today.getFullYear(), today.getMonth() - 2, 1)), "yyyy-MM-dd");
  const defEnd = format(endOfMonth(today), "yyyy-MM-dd");

  // Bloc 1 — Quittances & avis
  const [doc, setDoc] = useState({
    start: defStart,
    end: defEnd,
    tenantId: "all",
    leaseId: "all",
  });
  const [busyDoc, setBusyDoc] = useState<null | "receipts" | "notices" | "all">(null);

  // Bloc 2 — Paiements & soldes
  const [fin, setFin] = useState({
    start: defStart,
    end: defEnd,
    tenantId: "all",
  });
  const [busyFin, setBusyFin] = useState<null | "payments" | "balances">(null);

  // Bloc 3 — Situation
  const [busySit, setBusySit] = useState(false);

  // FREE vs PRO — exports are PRO-only
  const exportsGate = useFeatureGate("exports");
  const guardExport = (): boolean => {
    if (exportsGate.allowed) return true;
    exportsGate.requireUpgrade();
    return false;
  };

  useEffect(() => {
    const load = async () => {
      if (!currentEntity) return;
      setLoading(true);
      const [
        { data: tn },
        { data: ls },
        { data: pr },
        { data: pl },
        { data: al },
      ] = await Promise.all([
        supabase
          .from("tenants")
          .select("id, full_name, email, phone, property_id")
          .eq("entity_id", currentEntity.id)
          .order("full_name"),
        supabase
          .from("leases")
          .select(
            "id, tenant_id, property_id, start_date, end_date, rent, charges, deposit, due_day, frequency, housing_aid_enabled, housing_aid_amount, housing_aid_payee, housing_aid_type, housing_aid_start_date, housing_aid_end_date, status",
          )
          .eq("entity_id", currentEntity.id),
        supabase
          .from("properties")
          .select("id, name, address, city, country, type, currency")
          .eq("entity_id", currentEntity.id),
        supabase.from("repayment_plans").select("*").eq("entity_id", currentEntity.id),
        supabase.from("repayment_allocations").select("*").eq("entity_id", currentEntity.id),
      ]);
      setTenants((tn ?? []) as Tenant[]);
      setLeases((ls ?? []) as Lease[]);
      setProperties((pr ?? []) as Property[]);
      setPlans((pl ?? []) as RepaymentPlan[]);
      setAllocations((al ?? []) as RepaymentAllocation[]);
      setLoading(false);
    };
    load();
  }, [currentEntity]);

  const propsById = useMemo(
    () => Object.fromEntries(properties.map((p) => [p.id, p])),
    [properties],
  );
  const tenantsById = useMemo(
    () => Object.fromEntries(tenants.map((t) => [t.id, t])),
    [tenants],
  );

  const filteredLeases = useMemo(() => {
    if (doc.tenantId === "all") return leases;
    return leases.filter((l) => l.tenant_id === doc.tenantId);
  }, [doc.tenantId, leases]);

  // ───────────────── BLOC 1 ─────────────────
  const generateDocs = async (
    kind: "receipts" | "notices" | "all",
  ) => {
    if (!currentEntity) return;
    if (!guardExport()) return;
    setBusyDoc(kind);
    try {
      let q = supabase
        .from("receipts")
        .select(
          "id, type, number, tenant_id, property_id, lease_id, period_start, period_end, amount, currency, status, issued_on",
        )
        .eq("entity_id", currentEntity.id)
        .gte("period_start", doc.start)
        .lte("period_start", doc.end)
        .order("period_start", { ascending: true });

      if (kind === "receipts") q = q.eq("type", "receipt");
      if (kind === "notices") q = q.eq("type", "notice");
      if (doc.tenantId !== "all") q = q.eq("tenant_id", doc.tenantId);
      if (doc.leaseId !== "all") q = q.eq("lease_id", doc.leaseId);

      const { data: receipts, error } = await q;
      if (error) throw error;
      const list = (receipts ?? []) as ReceiptRow[];
      if (list.length === 0) {
        toast.info("Aucun résultat sur cette période");
        return;
      }

      // Load payments for amounts paid
      const ids = list.map((r) => r.id);
      const { data: receiptPays } = await supabase
        .from("payments")
        .select("receipt_id, amount, tenant_id, lease_id, category, paid_on, period_start")
        .in("receipt_id", ids);
      const paidById: Record<string, number> = {};
      for (const p of receiptPays ?? []) {
        if (!p.receipt_id) continue;
        paidById[p.receipt_id] = (paidById[p.receipt_id] ?? 0) + Number(p.amount);
      }

      // Load leases for housing aid info
      const leaseIds = Array.from(
        new Set(list.map((r) => r.lease_id).filter(Boolean)),
      ) as string[];
      const leasesMap: Record<string, Partial<LeaseRow> & { id: string }> = {};
      if (leaseIds.length > 0) {
        const { data: lz } = await supabase
          .from("leases")
          .select(
            "id, rent, charges, deposit, housing_aid_enabled, housing_aid_amount, housing_aid_payee, housing_aid_type, housing_aid_start_date, housing_aid_end_date",
          )
          .in("id", leaseIds);
        for (const l of (lz ?? []) as unknown as Array<Partial<LeaseRow> & { id: string }>) leasesMap[l.id] = l;
      }

      // Load lease payments (not only receipt-linked), so ledgerEngine reflects real collections.
      const { data: leasePays } = leaseIds.length > 0
        ? await supabase
            .from("payments")
            .select("tenant_id, lease_id, amount, category, paid_on, period_start")
            .in("lease_id", leaseIds)
        : { data: [] as PaymentRow[] };

      const zip = new JSZip();
      let success = 0;

      // Plans/allocations by tenant for ledgerEngine
      const plansByTenant = new Map<string, RepaymentPlan[]>();
      for (const p of plans) {
        const arr = plansByTenant.get(p.tenant_id) ?? [];
        arr.push(p);
        plansByTenant.set(p.tenant_id, arr);
      }
      const tenantByPlan = new Map<string, string>();
      for (const p of plans) tenantByPlan.set(p.id, p.tenant_id);
      const allocsByTenant = new Map<string, RepaymentAllocation[]>();
      for (const a of allocations) {
        const tid = tenantByPlan.get(a.plan_id);
        if (!tid) continue;
        const arr = allocsByTenant.get(tid) ?? [];
        arr.push(a);
        allocsByTenant.set(tid, arr);
      }

      // Ledger-first month lookup. Fallback is used only when month is missing.
      for (const r of list) {
        const tenant = r.tenant_id ? tenantsById[r.tenant_id] : null;
        if (!tenant) continue;
        const prop = r.property_id ? propsById[r.property_id] : null;
        const lease = r.lease_id ? leasesMap[r.lease_id] : null;

        const paidFallback = paidById[r.id] ?? 0;
        const totalDueFallback = Number(r.amount);
        const leaseRowForLedger: LeaseRow | null = r.lease_id
          ? leases.find((lz) => lz.id === r.lease_id)
          : null;
        const lMonth = leaseRowForLedger?.start_date
          ? (() => {
              const leasePaymentRows = (leasePays ?? []).filter(
                (p: PaymentRow) =>
                  (!p.lease_id || p.lease_id === leaseRowForLedger.id) &&
                  (p.tenant_id ? p.tenant_id === tenant.id : true),
              );
              const ledger = computeLeaseLedger(
                asLedgerLeaseInput(leaseRowForLedger),
                asLedgerPayments(leasePaymentRows),
                {
                  today: parseISO(r.period_end),
                  plans: plansByTenant.get(tenant.id) ?? undefined,
                  allocations: allocsByTenant.get(tenant.id) ?? undefined,
                  currencyFallback: prop?.currency ?? currentEntity.currency ?? FALLBACK_UI_CURRENCY,
                },
              );
              return getLedgerMonthForPeriod(ledger, r.period_start);
            })()
          : null;

        const totalDue = lMonth ? lMonth.expectedTotal : totalDueFallback;
        const paid = lMonth ? lMonth.collectedTotal : paidFallback;
        const remaining = lMonth ? lMonth.remainingTotal : Math.max(0, totalDue - paid);
        const isPartial = r.type === "receipt" && paid > 0 && remaining > 0;

        const blob = generateReceiptPdf({
          type: r.type,
          number: r.number ?? "—",
          entityName: currentEntity.name,
          entityEmail: currentEntity.contact_email ?? null,
          entityPhone: currentEntity.contact_phone ?? null,
          tenantName: tenant.full_name,
          tenantEmail: tenant.email ?? null,
          tenantPhone: tenant.phone ?? null,
          leaseReference: lease?.id
            ? lease.id.replace(/-/g, "").slice(0, 10).toUpperCase()
            : null,
          propertyName: prop?.name ?? "",
          propertyAddress: prop?.address ?? null,
          propertyCity: prop?.city ?? null,
          propertyCountry: prop?.country ?? null,
          propertyType: prop?.type ?? null,
          amount: lMonth ? lMonth.expectedCurrent : totalDue,
          rent: lMonth ? lMonth.expectedRent : (lease ? Number(lease.rent ?? 0) : null),
          charges: lMonth ? lMonth.expectedCharges : (lease ? Number(lease.charges ?? 0) : null),
          deposit: r.type === "receipt" ? null : (lease ? Number(lease.deposit ?? 0) : null),
          paid,
          expectedCurrent: lMonth ? lMonth.expectedCurrent : null,
          expectedDebt: lMonth ? lMonth.expectedDebt : null,
          expectedTotal: lMonth ? lMonth.expectedTotal : null,
          collectedCurrent: lMonth ? lMonth.collectedCurrent : null,
          collectedDebt: lMonth ? lMonth.collectedDebt : null,
          collectedTotal: lMonth ? lMonth.collectedTotal : null,
          remainingCurrent: lMonth ? lMonth.remainingCurrent : null,
          remainingDebt: lMonth ? lMonth.remainingDebt : null,
          remainingTotal: lMonth ? lMonth.remainingTotal : null,
          debtRepayment: lMonth && lMonth.expectedDebt > 0 ? lMonth.expectedDebt : null,
          debtPaid: lMonth && lMonth.collectedDebt > 0 ? lMonth.collectedDebt : null,
          housingAidExpected: lMonth && lMonth.aidExpected > 0 ? lMonth.aidExpected : null,
          housingAidReceived: lMonth && lMonth.aidReceived > 0 ? lMonth.aidReceived : null,
          housingAidPayee: lease?.housing_aid_payee ? asHousingAidPayee(lease.housing_aid_payee) : null,
          housingAidType: lease?.housing_aid_type ?? null,
          currency: r.currency,
          periodStart: r.period_start,
          periodEnd: r.period_end,
          issuedOn: r.issued_on,
        });

        const fname = receiptFileName({
          type: r.type,
          tenantName: tenant.full_name,
          propertyName: prop?.name ?? "",
          periodStart: r.period_start,
          isPartial,
        });
        zip.file(fname, blob);
        success++;
      }

      if (success === 0) {
        toast.info("Aucun résultat sur cette période");
        return;
      }

      const blob = await zip.generateAsync({ type: "blob" });
      const label = kind === "receipts" ? "quittances" : kind === "notices" ? "avis" : "documents";
      downloadBlob(
        blob,
        `${label}_${safeName(currentEntity.name)}_${doc.start}_${doc.end}.zip`,
      );
      toast.success(`Téléchargement prêt — ${success} fichier${success > 1 ? "s" : ""}`);
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) || "Erreur d'export");
    } finally {
      setBusyDoc(null);
    }
  };

  // ───────────────── BLOC 2 ─────────────────
  const exportPayments = async () => {
    if (!currentEntity) return;
    if (!guardExport()) return;
    setBusyFin("payments");
    try {
      let q = supabase
        .from("payments")
        .select(
          "id, tenant_id, lease_id, property_id, amount, currency, category, paid_on, period_start, note",
        )
        .eq("entity_id", currentEntity.id)
        .gte("paid_on", fin.start)
        .lte("paid_on", fin.end)
        .order("paid_on", { ascending: true });
      if (fin.tenantId !== "all") q = q.eq("tenant_id", fin.tenantId);
      const { data, error } = await q;
      if (error) throw error;
      const list = (data ?? []) as Array<{
        paid_on: string;
        tenant_id: string | null;
        property_id: string | null;
        category: string | null;
        period_start: string | null;
        amount: number | string;
        currency: string | null;
        note: string | null;
      }>;
      if (list.length === 0) {
        toast.info("Aucun résultat sur cette période");
        return;
      }
      const rows: (string | number)[][] = [
        ["Date", "Locataire", "Bien", "Catégorie", "Période", "Montant", "Devise", "Note"],
      ];
      for (const p of list) {
        const tenant = p.tenant_id ? tenantsById[p.tenant_id] : null;
        const prop = p.property_id ? propsById[p.property_id] : null;
        rows.push([
          p.paid_on,
          tenant?.full_name ?? "",
          prop?.name ?? "",
          p.category,
          p.period_start ?? "",
          toNumber(p.amount),
          p.currency ?? "",
          p.note ?? "",
        ]);
      }
      downloadCsv(
        rows,
        `paiements_${safeName(currentEntity.name)}_${fin.start}_${fin.end}.csv`,
      );
      toast.success(`Téléchargement prêt — ${list.length} ligne${list.length > 1 ? "s" : ""}`);
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) || "Erreur d'export");
    } finally {
      setBusyFin(null);
    }
  };

  const exportBalances = async () => {
    if (!currentEntity) return;
    if (!guardExport()) return;
    setBusyFin("balances");
    try {
      const targetTenants =
        fin.tenantId === "all" ? tenants : tenants.filter((t) => t.id === fin.tenantId);
      if (targetTenants.length === 0) {
        toast.info("Aucun locataire");
        return;
      }
      const tenantIds = targetTenants.map((t) => t.id);
      const { data: pays } = await supabase
        .from("payments")
        .select("tenant_id, lease_id, amount, paid_on, period_start, category")
        .eq("entity_id", currentEntity.id)
        .in("tenant_id", tenantIds);
      const payByTenant: Record<string, PaymentRow[]> = {};
      for (const p of pays ?? []) {
        if (!p.tenant_id) continue;
        (payByTenant[p.tenant_id] ??= []).push(p as unknown as PaymentRow);
      }
      const startDate = parseISO(fin.start);
      const endDate = parseISO(fin.end);
      const inRange = (d?: string | null) => {
        if (!d) return false;
        const dt = parseISO(d);
        return dt >= startDate && dt <= endDate;
      };

      const rows: (string | number)[][] = [
        ["Locataire", "Bien", "Devise", "Dû total", "Payé total", "Reste total", "Dû dette", "Payé dette", "Reste dette", "Statut"],
      ];
      for (const tnt of targetTenants) {
        const tLeases = leases.filter((l) => l.tenant_id === tnt.id);
        if (tLeases.length === 0) continue;

        // Multi-currency strict: one row per (tenant, currency).
        const byCurrency = new Map<
          string,
          { due: number; paid: number; remaining: number; debtDue: number; debtPaid: number; debtRemaining: number; lateMonths: number }
        >();
        for (const l of tLeases) {
          const allPays = payByTenant[tnt.id] ?? [];
          const filtered = allPays.filter(
            (p) => !p.lease_id || p.lease_id === l.id,
          );
          const tenantPlans = plans.filter((p) => p.tenant_id === tnt.id);
          const planIds = new Set(tenantPlans.map((p) => p.id));
          const tenantAllocs = allocations.filter((a) => planIds.has(a.plan_id));
          const ledger = computeLeaseLedger(
            asLedgerLeaseInput(l),
            asLedgerPayments(filtered),
            {
              today: endDate,
              plans: tenantPlans,
              allocations: tenantAllocs,
              currencyFallback: propsById[l.property_id]?.currency ?? currentEntity.currency ?? FALLBACK_UI_CURRENCY,
            },
          );
          // Restrict to months in the export range
          for (const m of ledger.months) {
            const ms = parseISO(m.periodStart);
            if (ms < startDate || ms > endDate) continue;
            const slot =
              byCurrency.get(ledger.currency) ??
              { due: 0, paid: 0, remaining: 0, debtDue: 0, debtPaid: 0, debtRemaining: 0, lateMonths: 0 };
            slot.due += m.expectedTotal;
            slot.paid += m.collectedTotal;
            slot.remaining += m.remainingTotal;
            slot.debtDue += m.expectedDebt;
            slot.debtPaid += m.collectedDebt;
            slot.debtRemaining += m.remainingDebt;
            if (m.status === "late" || m.status === "unpaid") slot.lateMonths += 1;
            byCurrency.set(ledger.currency, slot);
          }
        }
        const propName =
          tnt.property_id && propsById[tnt.property_id]?.name
            ? propsById[tnt.property_id].name
            : tLeases[0]?.property_id && propsById[tLeases[0].property_id]?.name
              ? propsById[tLeases[0].property_id].name
              : "";
        for (const [currency, slot] of byCurrency) {
          const status =
            slot.due === 0
              ? "—"
              : slot.remaining === 0
                ? "Payé"
                : slot.lateMonths > 0
                  ? "En retard"
                  : slot.paid > 0
                    ? "Partiel"
                    : "À venir";
          rows.push([
            tnt.full_name,
            propName,
            currency,
            slot.due,
            slot.paid,
            slot.remaining,
            slot.debtDue,
            slot.debtPaid,
            slot.debtRemaining,
            status,
          ]);
        }
      }
      if (rows.length === 1) {
        toast.info("Aucun résultat sur cette période");
        return;
      }
      downloadCsv(
        rows,
        `soldes_${safeName(currentEntity.name)}_${fin.start}_${fin.end}.csv`,
      );
      toast.success(`Téléchargement prêt — ${rows.length - 1} locataire${rows.length > 2 ? "s" : ""}`);
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) || "Erreur d'export");
    } finally {
      setBusyFin(null);
    }
  };

  // ───────────────── BLOC 3 ─────────────────
  const exportSituation = async () => {
    if (!currentEntity) return;
    if (!guardExport()) return;
    setBusySit(true);
    try {
      const tenantIds = tenants.map((t) => t.id);
      if (tenantIds.length === 0) {
        toast.info("Aucun locataire");
        return;
      }
      const { data: pays } = await supabase
        .from("payments")
        .select("tenant_id, lease_id, amount, paid_on, period_start, category")
        .eq("entity_id", currentEntity.id)
        .in("tenant_id", tenantIds);
      const payByTenant: Record<string, PaymentRow[]> = {};
      for (const p of pays ?? []) {
        if (!p.tenant_id) continue;
        (payByTenant[p.tenant_id] ??= []).push(p as unknown as PaymentRow);
      }

      const rows: (string | number)[][] = [
        ["Locataire", "Lot", "Devise", "Loyer mensuel", "Statut", "Reste total", "Reste dette", "Mois en retard"],
      ];
      for (const tnt of tenants) {
        const tLeases = leases.filter((l) => l.tenant_id === tnt.id);
        if (tLeases.length === 0) {
          rows.push([
            tnt.full_name,
            tnt.property_id ? (propsById[tnt.property_id]?.name ?? "") : "",
            "",
            0,
            "Pas de bail",
            0,
            0,
            0,
          ]);
          continue;
        }
        // Aggregate per-tenant via ledgerEngine (same source of truth as
        // Dashboard / Receipts). APL is folded into cappedCollected; remaining
        // matches what the landlord sees in the UI.
        const byCurrency = new Map<string, { remaining: number; remainingDebt: number; lateMonths: number; totalDue: number; totalPaid: number }>();
        const tenantPlans = plans.filter((p) => p.tenant_id === tnt.id);
        const tenantPlanIds = new Set(tenantPlans.map((p) => p.id));
        const tenantAllocs = allocations.filter((a) => tenantPlanIds.has(a.plan_id));
        for (const l of tLeases) {
        const ledger = computeLeaseLedger(
          asLedgerLeaseInput(l),
          asLedgerPayments(
            (payByTenant[tnt.id] ?? []).filter(
              (p) => !p.lease_id || p.lease_id === l.id,
            ),
          ),
          {
            plans: tenantPlans,
            allocations: tenantAllocs,
            currencyFallback: propsById[l.property_id]?.currency ?? currentEntity.currency ?? FALLBACK_UI_CURRENCY,
          },
        );
          const slot =
            byCurrency.get(ledger.currency) ??
            { remaining: 0, remainingDebt: 0, lateMonths: 0, totalDue: 0, totalPaid: 0 };
          slot.totalDue += ledger.expectedTotal;
          slot.totalPaid += ledger.totalCollected;
          slot.remaining += ledger.remaining;
          slot.lateMonths += ledger.lateMonths;
          // Remaining debt: sum month remainingDebt (ledger.remaining includes debt too)
          slot.remainingDebt += ledger.months.reduce((s, m) => s + m.remainingDebt, 0);
          byCurrency.set(ledger.currency, slot);
        }
        const activeLease = tLeases.find((l) => l.status === "active") ?? tLeases[0];
        const propName = activeLease?.property_id
          ? propsById[activeLease.property_id]?.name ?? ""
          : "";
        const monthlyRent = Number(activeLease?.rent ?? 0) + Number(activeLease?.charges ?? 0);
        for (const [currency, slot] of byCurrency) {
          const statusLabel =
            slot.totalDue === 0
              ? "—"
              : slot.remaining === 0
                ? "À jour"
                : slot.lateMonths > 0
                  ? "En retard"
                  : slot.totalPaid > 0
                    ? "Partiel"
                    : "À venir";
          rows.push([
            tnt.full_name,
            propName,
            currency,
            monthlyRent,
            statusLabel,
            slot.remaining,
            slot.remainingDebt,
            slot.lateMonths,
          ]);
        }
      }
      downloadCsv(
        rows,
        `situation_locative_${safeName(currentEntity.name)}_${format(new Date(), "yyyy-MM-dd")}.csv`,
      );
      toast.success("Téléchargement prêt");
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) || "Erreur d'export");
    } finally {
      setBusySit(false);
    }
  };

  const tenantOptions = tenants.map((t) => ({ value: t.id, label: t.full_name }));
  const leaseOptions = filteredLeases.map((l) => {
    const p = propsById[l.property_id];
    const tn = tenantsById[l.tenant_id];
    return {
      value: l.id,
      label: `${tn?.full_name ?? "—"} • ${p?.name ?? "—"} (${l.start_date})`,
    };
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Exports" subtitle="Téléchargez vos documents et données en un clic" />

      {!exportsGate.isPro && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => exportsGate.requireUpgrade()}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary-soft/40 p-3 text-left transition hover:bg-primary-soft"
          >
            <div className="flex items-center gap-2 text-sm">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-primary text-primary-foreground">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <span>
                <span className="font-semibold">Exports réservés au plan PRO</span>
                <span className="ml-2 text-muted-foreground">— débloquez CSV & PDF en un clic</span>
              </span>
            </div>
            <span className="text-xs font-semibold text-primary">Passer en PRO →</span>
          </button>
          <SocialProof className="ml-1" />
        </div>
      )}

      {loading ? (
        <div className="flex justify-center p-10 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {/* BLOC 1 — Quittances & avis */}
          <Card className="flex flex-col">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-primary">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-lg">Quittances & avis</CardTitle>
                  <CardDescription>Télécharger les documents locatifs</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs">Du</Label>
                  <Input
                    type="date"
                    value={doc.start}
                    onChange={(e) => setDoc({ ...doc, start: e.target.value })}
                  />
                </div>
                <div>
                  <Label className="text-xs">Au</Label>
                  <Input
                    type="date"
                    value={doc.end}
                    onChange={(e) => setDoc({ ...doc, end: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs">Locataire (facultatif)</Label>
                <Select
                  value={doc.tenantId}
                  onValueChange={(v) => setDoc({ ...doc, tenantId: v, leaseId: "all" })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tous les locataires</SelectItem>
                    {tenantOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Bail (facultatif)</Label>
                <Select
                  value={doc.leaseId}
                  onValueChange={(v) => setDoc({ ...doc, leaseId: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tous les baux</SelectItem>
                    {leaseOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="mt-auto grid gap-2 pt-2">
                <Button
                  onClick={() => generateDocs("receipts")}
                  disabled={busyDoc !== null}
                  variant="outline"
                  className="justify-start"
                >
                  {busyDoc === "receipts" ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  Quittances (PDF/ZIP)
                </Button>
                <Button
                  onClick={() => generateDocs("notices")}
                  disabled={busyDoc !== null}
                  variant="outline"
                  className="justify-start"
                >
                  {busyDoc === "notices" ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  Avis d'échéance (PDF/ZIP)
                </Button>
                <Button
                  onClick={() => generateDocs("all")}
                  disabled={busyDoc !== null}
                  className="justify-start"
                >
                  {busyDoc === "all" ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <FileArchive className="mr-2 h-4 w-4" />
                  )}
                  Tout télécharger (ZIP)
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* BLOC 2 — Paiements & soldes */}
          <Card className="flex flex-col">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-primary">
                  <Wallet className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-lg">Paiements & soldes</CardTitle>
                  <CardDescription>Exporter les données financières</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs">Du</Label>
                  <Input
                    type="date"
                    value={fin.start}
                    onChange={(e) => setFin({ ...fin, start: e.target.value })}
                  />
                </div>
                <div>
                  <Label className="text-xs">Au</Label>
                  <Input
                    type="date"
                    value={fin.end}
                    onChange={(e) => setFin({ ...fin, end: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs">Locataire (facultatif)</Label>
                <Select
                  value={fin.tenantId}
                  onValueChange={(v) => setFin({ ...fin, tenantId: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tous les locataires</SelectItem>
                    {tenantOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="mt-auto grid gap-2 pt-2">
                <Button
                  onClick={exportPayments}
                  disabled={busyFin !== null}
                  variant="outline"
                  className="justify-start"
                >
                  {busyFin === "payments" ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  Export paiements (CSV)
                </Button>
                <Button
                  onClick={exportBalances}
                  disabled={busyFin !== null}
                  className="justify-start"
                >
                  {busyFin === "balances" ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  Export soldes locataires (CSV)
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* BLOC 3 — Situation locative */}
          <Card className="flex flex-col">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-primary">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-lg">Situation locative</CardTitle>
                  <CardDescription>Vue globale des loyers</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                Synthèse complète : un locataire par ligne avec son lot, son loyer mensuel,
                son statut, le reste dû et le nombre de mois en retard.
              </p>
              <div className="mt-auto pt-2">
                <Button
                  onClick={exportSituation}
                  disabled={busySit}
                  className="w-full justify-start"
                >
                  {busySit ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  Export état locatif (CSV)
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
