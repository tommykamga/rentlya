/**
 * UX RULE — VOCABULAIRE UNIFIÉ
 * UI FR : "Quittance(s)" pour Receipt, "Avis d'échéance" pour Notice,
 * "Mise en demeure" pour Formal Notice, "Quittances groupées" pour Bulk.
 * Ne pas réintroduire "Reçu" / "Bulk" côté UI (les types/identifiants TS restent inchangés).
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  ChevronRight,
  Download,
  Filter,
  History,
  Layers,
  ReceiptText,
  Search,
  Share2,
  Sparkles,
} from "lucide-react";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { toast } from "sonner";
import { formatMoney, FALLBACK_UI_CURRENCY } from "@/lib/format";
import { ListBlockSkeleton } from "@/components/skeletons/PageSkeletons";
import { generateReceiptPdf, receiptFileName } from "@/lib/pdf";
import JSZip from "jszip";
import type { currency_code, receipt_type } from "@/types/db";
import { track } from "@/lib/analytics/track";
import { toBatchSizeBucket } from "@/lib/analytics/buckets";
import type { RepaymentPlan, RepaymentAllocation } from "@/lib/repayment-plans";
// SOURCE OF TRUTH for rent / aid / debt totals — do NOT recompute APL here.
// Currencies must never be aggregated; ledgerEngine isolates them per lease.
import {
  computeLeaseLedger,
  computeLeaseMonthLedger,
  type LedgerLeaseInput,
  type LedgerPaymentInput,
} from "@/lib/finance/ledgerEngine";
import type { RevisionLike } from "@/lib/rent-revision";

type TenantRow = {
  id: string;
  full_name: string;
  property_id: string | null;
  properties?: { name?: string | null; currency?: currency_code | string | null; address?: string | null } | null;
};

type ReceiptRow = {
  id: string;
  tenant_id: string | null;
  amount: number | string;
  currency: currency_code | string | null;
  period_start: string;
  type: receipt_type;
  status: string;
};

type LeaseRow = {
  id: string;
  tenant_id: string;
  property_id: string;
  start_date: string | null;
  end_date: string | null;
  rent: number | string;
  charges: number | string | null;
  due_day: number | string | null;
  frequency: string | null;
  housing_aid_enabled: boolean | null;
  housing_aid_amount: number | string | null;
  housing_aid_payee: string | null;
  housing_aid_start_date: string | null;
  housing_aid_end_date: string | null;
  tenants?: { full_name?: string | null; email?: string | null; phone?: string | null } | null;
  properties?: { name?: string | null; currency?: currency_code | string | null; address?: string | null; city?: string | null; country?: unknown; type?: unknown } | null;
};

type PaymentRow = {
  tenant_id: string | null;
  lease_id: string | null;
  receipt_id: string | null;
  amount: number | string;
  category: string | null;
  paid_on: string | null;
  period_start: string | null;
};

type RentRevisionRow = RevisionLike & { lease_id: string };

function toNumber(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function asLedgerLeaseInput(l: LeaseRow): LedgerLeaseInput {
  return {
    id: l.id,
    tenant_id: l.tenant_id,
    property_id: l.property_id,
    start_date: l.start_date ?? "",
    end_date: l.end_date ?? null,
    rent: l.rent,
    charges: l.charges ?? 0,
    due_day: toNumber(l.due_day, 5) || 5,
    frequency: l.frequency ?? "monthly",
    currency: (l.properties?.currency as string | null) ?? null,
    housing_aid_enabled: l.housing_aid_enabled,
    housing_aid_amount: l.housing_aid_amount,
    housing_aid_payee: l.housing_aid_payee,
    housing_aid_start_date: l.housing_aid_start_date,
    housing_aid_end_date: l.housing_aid_end_date,
  };
}

function asLedgerPayments(rows: PaymentRow[]): LedgerPaymentInput[] {
  return rows.map((p) => ({
    amount: p.amount,
    paid_on: p.paid_on,
    period_start: p.period_start,
    category: p.category,
    lease_id: p.lease_id,
  }));
}

type RowStatus =
  | "paid"
  | "paid_with_credit"
  | "partial"
  | "late"
  | "upcoming"
  | "noLease";

type Row = {
  tenantId: string;
  tenantName: string;
  propertyName: string;
  currency: currency_code | string;
  totalDue: number;
  totalPaid: number;
  remaining: number;
  status: RowStatus;
  lastPeriod?: string;
  hasLease: boolean;
  /** debug counters */
  paidMonths: number;
  partialMonths: number;
  lateMonths: number;
};

type StatusFilter = "all" | "paid" | "partial" | "late" | "upcoming";
type SortKey = "name" | "remaining" | "lastPeriod";

export default function Receipts() {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [paidByReceipt, setPaidByReceipt] = useState<Record<string, number>>({});
  const [paidByTenant, setPaidByTenant] = useState<Record<string, number>>({});
  const [leases, setLeases] = useState<LeaseRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [plans, setPlans] = useState<RepaymentPlan[]>([]);
  const [allocations, setAllocations] = useState<RepaymentAllocation[]>([]);
  const [revisions, setRevisions] = useState<RentRevisionRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("remaining");

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulk, setBulk] = useState({
    period_start: format(startOfMonth(new Date()), "yyyy-MM-dd"),
    period_end: format(endOfMonth(new Date()), "yyyy-MM-dd"),
    type: "notice" as receipt_type,
  });

  const load = async () => {
    if (!currentEntity) return;
    setLoading(true);
    const [
      { data: tn },
      { data: rc },
      { data: ls },
      { data: allPays },
      { data: pl },
      { data: al },
      { data: rev },
    ] =
      await Promise.all([
        supabase
          .from("tenants")
          .select(
            "id, full_name, property_id, properties(name, currency, address)",
          )
          .eq("entity_id", currentEntity.id)
          .eq("is_former", false)
          // Hide archived records from operational list; archived data remains available for audit.
          .is("archived_at", null),
        supabase
          .from("receipts")
          .select("id, tenant_id, amount, currency, period_start, type, status")
          .eq("entity_id", currentEntity.id)
          .order("period_start", { ascending: false }),
        supabase
          .from("leases")
          .select(
            "id, rent, charges, start_date, end_date, due_day, frequency, tenant_id, property_id, housing_aid_enabled, housing_aid_amount, housing_aid_payee, housing_aid_start_date, housing_aid_end_date, tenants(full_name, email, phone), properties(name, currency, address, city, country, type)",
          )
          .eq("entity_id", currentEntity.id)
          .eq("status", "active")
          // Hide archived records from operational list; archived data remains available for audit.
          .is("archived_at", null),
        supabase
          .from("payments")
          .select("tenant_id, lease_id, receipt_id, amount, category, paid_on, period_start")
          .eq("entity_id", currentEntity.id),
        supabase.from("repayment_plans").select("*").eq("entity_id", currentEntity.id),
        supabase.from("repayment_allocations").select("*").eq("entity_id", currentEntity.id),
        supabase
          .from("rent_revisions")
          .select("lease_id, effective_date, new_rent, new_charges")
          .eq("entity_id", currentEntity.id)
          .order("effective_date", { ascending: true }),
      ]);

    const paidMap: Record<string, number> = {};
    const paidTenantMap: Record<string, number> = {};
    for (const p of (allPays ?? []) as unknown as PaymentRow[]) {
      const amt = toNumber(p.amount, 0);
      if (p.receipt_id) paidMap[p.receipt_id] = (paidMap[p.receipt_id] ?? 0) + amt;
      if (p.tenant_id) paidTenantMap[p.tenant_id] = (paidTenantMap[p.tenant_id] ?? 0) + amt;
    }

    setTenants((tn ?? []) as unknown as TenantRow[]);
    setReceipts((rc ?? []) as unknown as ReceiptRow[]);
    setPaidByReceipt(paidMap);
    setPaidByTenant(paidTenantMap);
    setLeases((ls ?? []) as unknown as LeaseRow[]);
    setPayments((allPays ?? []) as unknown as PaymentRow[]);
    setPlans((pl ?? []) as RepaymentPlan[]);
    setAllocations((al ?? []) as RepaymentAllocation[]);
    setRevisions((rev ?? []) as unknown as RentRevisionRow[]);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentEntity?.id]);

  const rows: Row[] = useMemo(() => {
    const today = new Date();

    return tenants.map((tn): Row => {
      const tenantLeases = leases.filter((l) => l.tenant_id === tn.id);
      const tenantReceipts = receipts.filter((r) => r.tenant_id === tn.id);
      // All categories — ledgerEngine sorts rent / aid / other internally.
      const tenantPayments = payments.filter((p) => p.tenant_id === tn.id);
      const tenantPlans = plans.filter((p) => p.tenant_id === tn.id);
      const planIds = new Set(tenantPlans.map((p) => p.id));
      const tenantAllocations = allocations.filter((a) => planIds.has(a.plan_id));

      // Build a per-tenant aggregated ledger from each lease.
      // Currencies are isolated per lease; if a tenant has multiple leases in
      // different currencies, totals are aggregated per the tenant's primary
      // property currency for display, but each lease ledger remains internally
      // currency-correct (the engine never mixes).
      let totalDue = 0;
      let cappedCollected = 0;
      let remaining = 0;
      let paidMonths = 0;
      let partialMonths = 0;
      let lateMonths = 0;
      let futureMonths = 0;
      let lastPeriod: string | undefined;

      for (const l of tenantLeases) {
        if (!l.start_date) continue;
        const leasePayments = tenantPayments.filter(
          (p) => !p.lease_id || p.lease_id === l.id,
        );
        const ledger = computeLeaseLedger(asLedgerLeaseInput(l), asLedgerPayments(leasePayments), {
          today,
          plans: tenantPlans,
          allocations: tenantAllocations,
          currencyFallback:
            (l.properties?.currency as string) ??
            (currentEntity?.currency as string) ??
            FALLBACK_UI_CURRENCY,
        });
        totalDue += ledger.expectedTotal;
        cappedCollected += ledger.cappedCollected;
        remaining += ledger.remaining;
        paidMonths += ledger.paidMonths;
        partialMonths += ledger.partialMonths;
        lateMonths += ledger.lateMonths;
        futureMonths += ledger.futureMonths;
        if (ledger.months.length > 0) {
          const last = ledger.months[ledger.months.length - 1].periodStart;
          if (!lastPeriod || last > lastPeriod) lastPeriod = last;
        }
      }

      for (const r of tenantReceipts) {
        if (!lastPeriod || r.period_start > lastPeriod) lastPeriod = r.period_start;
      }

      const hasLease = tenantLeases.length > 0;

      // Status synthesis — mirror prior tenant-situation semantics.
      let status: Row["status"] = "noLease";
      if (hasLease) {
        if (remaining === 0 && totalDue > 0) status = "paid";
        else if (lateMonths > 0) status = "late";
        else if (partialMonths > 0 || (cappedCollected > 0 && remaining > 0)) status = "partial";
        else if (totalDue === 0 && futureMonths > 0) status = "upcoming";
        else if (remaining > 0) status = "late";
        else status = "upcoming";
      }

      return {
        tenantId: tn.id,
        tenantName: tn.full_name,
        propertyName: tn.properties?.name ?? "—",
        currency:
          (tn.properties?.currency as string) ??
          (currentEntity?.currency as string) ??
          FALLBACK_UI_CURRENCY,
        totalDue,
        totalPaid: cappedCollected,
        remaining,
        status,
        lastPeriod,
        hasLease,
        paidMonths,
        partialMonths,
        lateMonths,
      };
    });
  }, [tenants, receipts, leases, payments, plans, allocations, currentEntity?.currency]);

  const filtered = useMemo(() => {
    let list = rows;
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (r) =>
          r.tenantName.toLowerCase().includes(q) ||
          r.propertyName.toLowerCase().includes(q),
      );
    }
    if (statusFilter !== "all") {
      list = list.filter((r) => {
        if (statusFilter === "paid")
          return r.status === "paid" || r.status === "paid_with_credit";
        return r.status === statusFilter;
      });
    }
    list = [...list].sort((a, b) => {
      if (sortBy === "name") return a.tenantName.localeCompare(b.tenantName);
      if (sortBy === "remaining") return b.remaining - a.remaining;
      return (b.lastPeriod ?? "").localeCompare(a.lastPeriod ?? "");
    });
    return list;
  }, [rows, search, statusFilter, sortBy]);

  const isPortfolioEmpty = rows.length === 0;
  const isFilteredEmpty = rows.length > 0 && filtered.length === 0;

  const receiptValueChips = [
    { label: t("receipts.emptyChipAuto"), Icon: Sparkles },
    { label: t("receipts.emptyChipHistory"), Icon: History },
    { label: t("receipts.emptyChipShare"), Icon: Share2 },
  ] as const;

  const clearReceiptFilters = () => {
    setSearch("");
    setStatusFilter("all");
  };

  const statusBadge = (s: Row["status"]) => {
    switch (s) {
      case "paid":
        return { tone: "bg-emerald-100 text-emerald-700", label: t("receipts.statusPaid") };
      case "paid_with_credit":
        return { tone: "bg-emerald-100 text-emerald-700", label: "Payé (avance)" };
      case "partial":
        return { tone: "bg-amber-100 text-amber-700", label: t("receipts.statusPartial") };
      case "late":
        return { tone: "bg-rose-100 text-rose-700", label: t("receipts.statusLate") };
      case "upcoming":
        return { tone: "bg-sky-100 text-sky-700", label: t("receipts.statusUpcoming") };
      case "noLease":
        return { tone: "bg-muted text-muted-foreground", label: t("receipts.noLease") };
      default:
        return { tone: "bg-muted text-muted-foreground", label: t("common.none") };
    }
  };

  const bulkGenerate = async () => {
    if (!currentEntity || leases.length === 0)
      return toast.error(t("receipts.noActiveLeases"));
    const zip = new JSZip();
    const inserts: Record<string, unknown>[] = [];
    const skippedReceipts: string[] = [];
    const periodStartIso = bulk.period_start;
    const psDate = new Date(`${periodStartIso}T00:00:00`);
    const psMonth = new Date(psDate.getFullYear(), psDate.getMonth(), 1);

    const revisionsByLease = new Map<string, RevisionLike[]>();
    for (const r of revisions ?? []) {
      const arr = revisionsByLease.get(r.lease_id) ?? [];
      arr.push(r);
      revisionsByLease.set(r.lease_id, arr);
    }

    for (const l of leases) {
      const number = `${bulk.type === "receipt" ? "RCP" : "NOT"}-${Date.now().toString().slice(-6)}-${l.id.slice(0, 4)}`;
      const leasePays = payments.filter((p) => !p.lease_id || p.lease_id === l.id);

      // Month doctrine (rent + charges - aid_to_landlord) — revision-aware.
      // Bulk quittances MUST NOT be generated when a tenant still has remaining > 0.
      const month = computeLeaseMonthLedger(
        asLedgerLeaseInput(l),
        psMonth,
        asLedgerPayments(leasePays),
        { revisions: revisionsByLease.get(l.id) ?? null },
      );

      if (bulk.type === "receipt" && month.remaining > 0) {
        skippedReceipts.push(l.id);
        continue;
      }

      // Amount shown on the PDF / saved into receipts:
      // - Notice: full contractual due (rent + charges). Expected aid is NOT
      //           treated as collected; it remains informational.
      // - Receipt: only allowed when remaining == 0 based on collected (rent+aid).
      const amount = month.expectedTotal;

      if (month.aidExpected > 0 && month.aidReceived <= 0) {
        toast.error(
          `Aide bailleur attendue non encaissée : aucun paiement "aid" enregistré pour ${l.tenants?.full_name ?? "ce locataire"}.`,
        );
      }

      const blob = generateReceiptPdf({
        type: bulk.type,
        number,
        entityName: currentEntity.name,
        entityEmail: currentEntity.contact_email ?? null,
        entityPhone: currentEntity.contact_phone ?? null,
        tenantName: l.tenants?.full_name ?? "",
        tenantEmail: l.tenants?.email ?? null,
        tenantPhone: l.tenants?.phone ?? null,
        leaseReference: l.id.replace(/-/g, "").slice(0, 10).toUpperCase(),
        propertyName: l.properties?.name ?? "",
        propertyAddress: l.properties?.address ?? null,
        propertyCity: l.properties?.city ?? null,
        propertyCountry: l.properties?.country ?? null,
        propertyType: l.properties?.type ?? null,
        amount,
        rent: month.expectedRent,
        charges: month.expectedCharges,
        currency: l.properties.currency,
        periodStart: bulk.period_start,
        periodEnd: bulk.period_end,
        issuedOn: format(new Date(), "yyyy-MM-dd"),
      });
      zip.file(
        receiptFileName({
          type: bulk.type,
          tenantName: l.tenants?.full_name ?? "",
          propertyName: l.properties?.name ?? "",
          periodStart: bulk.period_start,
        }),
        blob,
      );
      inserts.push({
        entity_id: currentEntity.id,
        lease_id: l.id,
        tenant_id: l.tenant_id,
        property_id: l.property_id,
        type: bulk.type,
        status: "draft",
        period_start: bulk.period_start,
        period_end: bulk.period_end,
        amount,
        currency: l.properties.currency,
        number,
      });
    }
    // Best-effort insert (ignore duplicates from unique index)
    await supabase.from("receipts").insert(inserts);
    const content = await zip.generateAsync({ type: "blob" });
    if (inserts.length > 0) {
      void track("receipt.pdf_generated", {
        doc_type: bulk.type === "notice" ? "notice" : "receipt",
        batch_size_bucket: toBatchSizeBucket(inserts.length),
      });
    }
    const url = URL.createObjectURL(content);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${bulk.type}s-${bulk.period_start}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(
      t("receipts.generated", {
        count: leases.length,
        type:
          bulk.type === "receipt"
            ? t("receipts.receipts")
            : t("receipts.notices"),
      }),
    );
    if (bulk.type === "receipt" && skippedReceipts.length > 0) {
      toast.error(
        t("receipts.warningReceiptUnpaid", { count: skippedReceipts.length }) ||
          `Quittance complète bloquée : ${skippedReceipts.length} bail(aux) ont un solde non nul.`,
      );
    }
    setBulkOpen(false);
    load();
  };

  const exportCsv = () => {
    if (filtered.length === 0) return toast.error(t("finances.nothingExport"));
    const headers = [
      t("common.name"),
      t("receipts.property"),
      t("receipts.due"),
      t("receipts.paid"),
      t("receipts.remaining"),
      t("common.status"),
    ];
    const rowsCsv = filtered.map((r) => [
      r.tenantName,
      r.propertyName,
      r.totalDue,
      r.totalPaid,
      r.remaining,
      r.status,
    ]);
    const csv = [headers, ...rowsCsv]
      .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `receipts-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("receipts.title")}
        right={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={exportCsv}
            >
              <Download className="mr-1 h-4 w-4" />
              CSV
            </Button>
            <Button
              size="sm"
              className="rounded-xl"
              onClick={() => setBulkOpen(true)}
            >
              <Layers className="mr-1 h-4 w-4" />
              {t("receipts.bulk")}
            </Button>
          </div>
        }
      />

      {/* Filters bar */}
      <div className="card-surface space-y-3 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("common.search")}
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Select
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as StatusFilter)}
          >
            <SelectTrigger>
              <Filter className="mr-1 h-3.5 w-3.5" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("receipts.filterAll")}</SelectItem>
              <SelectItem value="paid">{t("receipts.statusPaid")}</SelectItem>
              <SelectItem value="partial">
                {t("receipts.statusPartial")}
              </SelectItem>
              <SelectItem value="late">{t("receipts.statusLate")}</SelectItem>
              <SelectItem value="upcoming">{t("receipts.statusUpcoming")}</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={sortBy}
            onValueChange={(v) => setSortBy(v as SortKey)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="remaining">
                {t("receipts.sortRemaining")}
              </SelectItem>
              <SelectItem value="name">{t("receipts.sortName")}</SelectItem>
              <SelectItem value="lastPeriod">
                {t("receipts.sortDate")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {loading ? (
        <ListBlockSkeleton rows={6} height={80} minHeight={320} />
      ) : isPortfolioEmpty ? (
        <EmptyState
          icon={ReceiptText}
          title={t("receipts.emptyPortfolioTitle")}
          description={t("receipts.emptyPortfolioDesc")}
          action={{
            label: t("receipts.emptyPrimaryTenants"),
            onClick: () => navigate("/tenants"),
          }}
          valueChips={[...receiptValueChips]}
        />
      ) : isFilteredEmpty ? (
        <EmptyState
          icon={ReceiptText}
          variant="filtered"
          title={t("receipts.emptyFilteredTitle")}
          description={t("receipts.emptyFilteredDesc")}
          action={{ label: t("receipts.clearFilters"), onClick: clearReceiptFilters }}
          valueChips={[...receiptValueChips]}
        />
      ) : (
        <ul className="space-y-2">
          {filtered.map((r) => {
            const badge = statusBadge(r.status);
            return (
              <li key={r.tenantId}>
                <Link
                  to={`/tenants/${r.tenantId}`}
                  className="card-surface flex items-center gap-3 p-4 transition hover:shadow-md"
                >
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary font-semibold">
                    {r.tenantName.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <div className="truncate text-sm font-semibold">
                        {r.tenantName}
                      </div>
                      <Badge className={`${badge.tone} border-0 text-[10px]`}>
                        {badge.label}
                      </Badge>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {r.propertyName}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                      <span className="text-muted-foreground">
                        {t("receipts.due")}:{" "}
                        <span className="font-semibold text-foreground">
                          {formatMoney(r.totalDue, r.currency)}
                        </span>
                      </span>
                      <span className="text-muted-foreground">
                        {t("receipts.paid")}:{" "}
                        <span className="font-semibold text-foreground">
                          {formatMoney(r.totalPaid, r.currency)}
                        </span>
                      </span>
                      {!r.hasLease ? (
                        <span className="font-semibold text-muted-foreground">
                          {t("receipts.noLease")}
                        </span>
                      ) : r.remaining > 0 ? (
                        <span className="font-semibold text-rose-600">
                          {t("receipts.remaining")}: {formatMoney(r.remaining, r.currency)}
                        </span>
                      ) : r.totalDue > 0 ? (
                        <span className="font-semibold text-emerald-600">
                          {t("receipts.allPaid")}
                        </span>
                      ) : (
                        <span className="font-semibold text-sky-600">
                          {t("receipts.statusUpcoming")}
                        </span>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet
        open={bulkOpen}
        onOpenChange={(open) => {
          if (open) void track("receipt.flow_opened", { surface: "receipts_bulk_generate_sheet" });
          setBulkOpen(open);
        }}
      >
        <SheetContent side="bottom" className="rounded-t-3xl">
          <SheetHeader>
            <SheetTitle>{t("receipts.bulkGenerate")}</SheetTitle>
          </SheetHeader>
          <div className="space-y-3 py-4">
            <p className="text-sm text-muted-foreground">
              {t("receipts.bulkDesc", { count: leases.length })}
            </p>
            <div className="space-y-1.5">
              <Label>{t("common.type")}</Label>
              <Select
                value={bulk.type}
                onValueChange={(v) =>
                  setBulk({ ...bulk, type: v as receipt_type })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="notice">{t("receipts.notices")}</SelectItem>
                  <SelectItem value="receipt">
                    {t("receipts.receipts")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("common.from")}</Label>
                <Input
                  type="date"
                  value={bulk.period_start}
                  onChange={(e) =>
                    setBulk({ ...bulk, period_start: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("common.to")}</Label>
                <Input
                  type="date"
                  value={bulk.period_end}
                  onChange={(e) =>
                    setBulk({ ...bulk, period_end: e.target.value })
                  }
                />
              </div>
            </div>
            <Button className="w-full rounded-xl" onClick={bulkGenerate}>
              <Download className="mr-2 h-4 w-4" />
              {t("receipts.generateZip")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
