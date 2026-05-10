import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  CircleDashed,
  Download,
  Loader2,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  ReceiptText,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { fr as frLocale } from "date-fns/locale";
import { formatMoney, FALLBACK_UI_CURRENCY, resolveDisplayCurrency } from "@/lib/format";
import { generateReceiptPdf, receiptFileName } from "@/lib/pdf";
import { generateTenantHistory } from "@/lib/receipts-history";
import {
  buildMailtoUrl,
  buildWhatsAppUrl,
  type ShareReceiptArgs,
} from "@/lib/share";
import { RENT_REVISION_DATE, RENT_REVISION_DELTA } from "@/lib/rent-revision";
import type { TenantSituation } from "@/lib/tenant-situation";
import type { RepaymentPlan, RepaymentAllocation } from "@/lib/repayment-plans";
import {
  computeLeaseLedger,
  type LedgerLease,
  type LedgerMonth,
} from "@/lib/finance/ledgerEngine";
import TenantReminderHistory from "@/components/TenantReminderHistory";
import RepaymentPlanCard from "@/components/RepaymentPlanCard";
import TenantStatement from "@/components/TenantStatement";
import FormalNoticeCard from "@/components/FormalNoticeCard";
import PaymentNoticesCard from "@/components/PaymentNoticesCard";
import type { receipt_type, currency_code } from "@/types/db";
import { track } from "@/lib/analytics/track";
import { toAmountBucket, toBatchSizeBucket } from "@/lib/analytics/buckets";

type Receipt = {
  id: string;
  type: receipt_type;
  status: string;
  number: string | null;
  amount: number;
  currency: any;
  period_start: string;
  period_end: string;
  issued_on: string;
  property_id: string | null;
  lease_id: string | null;
  paid?: number;
  properties?: { name: string; address: string | null; currency: any } | null;
};

type Tenant = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  property_id: string | null;
  properties?: { name: string; address: string | null; currency: any } | null;
};

type StatusFilter = "all" | "paid" | "partial" | "late";

function normalizePeriodStart(iso: string): string {
  if (!iso) return iso;
  if (iso.length >= 10) return iso.slice(0, 10);
  return `${iso.slice(0, 7)}-01`;
}

export default function TenantDetail() {
  const { id } = useParams();
  const { currentEntity } = useEntity();
  const { t } = useTranslation();

  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [leases, setLeases] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [plans, setPlans] = useState<RepaymentPlan[]>([]);
  const [allocations, setAllocations] = useState<RepaymentAllocation[]>([]);
  const [score, setScore] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [tab, setTab] = useState<receipt_type>("receipt");
  const [topTab, setTopTab] = useState<"documents" | "statement">("documents");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [debugOpen, setDebugOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [target, setTarget] = useState<Receipt | null>(null);
  const [payForm, setPayForm] = useState({
    amount: "",
    paid_on: format(new Date(), "yyyy-MM-dd"),
    note: "",
  });

  const load = async () => {
    if (!currentEntity || !id) return;
    setLoading(true);

    const [{ data: tn }, { data: rc }, { data: ls }, { data: pays }, { data: pl }, { data: al }] =
      await Promise.all([
        supabase
          .from("tenants")
          .select("id, full_name, email, phone, property_id, properties(name, address, currency)")
          .eq("id", id)
          .maybeSingle(),
        supabase
          .from("receipts")
          .select("*, properties(name, address, currency)")
          .eq("entity_id", currentEntity.id)
          .eq("tenant_id", id)
          .order("period_start", { ascending: false }),
        supabase
          .from("leases")
          .select("id, rent, charges, start_date, end_date, due_day, frequency, status, property_id, housing_aid_enabled, housing_aid_type, housing_aid_amount, housing_aid_payee, housing_aid_start_date, housing_aid_end_date, properties(currency)")
          .eq("entity_id", currentEntity.id)
          .eq("tenant_id", id),
        supabase
          .from("payments")
          .select("id, lease_id, receipt_id, amount, category, paid_on, period_start")
          .eq("entity_id", currentEntity.id)
          .eq("tenant_id", id),
        supabase
          .from("repayment_plans")
          .select("*")
          .eq("entity_id", currentEntity.id)
          .eq("tenant_id", id),
        supabase.from("repayment_allocations").select("*").eq("entity_id", currentEntity.id),
      ]);

    // Build a per-month paid map (YYYY-MM → amount). This is the source of
    // truth for what was paid for each month, regardless of receipt linking.
    // Only category=rent feeds receipt hydration so APL/other don't pollute it.
    const paidByMonth = new Map<string, number>();
    for (const p of pays ?? []) {
      if ((p.category ?? "rent") !== "rent") continue;
      const key =
        (p.period_start ?? p.paid_on ?? "").slice(0, 7);
      if (!key) continue;
      const amt = Number(p.amount) || 0;
      paidByMonth.set(key, (paidByMonth.get(key) ?? 0) + amt);
    }

    // Override receipt.paid from per-month aggregation so partial monthly
    // payments are reflected even when payment.receipt_id is null.
    const hydrated = (rc ?? []).map((r: any) => {
      const key = (r.period_start ?? "").slice(0, 7);
      const paid = paidByMonth.get(key) ?? 0;
      return { ...r, paid } as Receipt;
    });

    const { data: scoreData } = await supabase.rpc("tenant_reliability_score", {
      _tenant: id,
    });

    const planList = (pl ?? []) as RepaymentPlan[];
    const planIds = new Set(planList.map((p) => p.id));
    const tenantAllocs = ((al ?? []) as RepaymentAllocation[]).filter((a) =>
      planIds.has(a.plan_id),
    );

    setTenant(tn as any);
    setReceipts(hydrated);
    setLeases(ls ?? []);
    setPayments(pays ?? []);
    setPlans(planList);
    setAllocations(tenantAllocs);
    setScore(typeof scoreData === "number" ? scoreData : null);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentEntity?.id, id]);

  /**
   * UX RULE — QUICK ACTION
   * Toute action critique doit être accessible en ≤ 2 clics
   * Auto-open du flow d'encaissement si on arrive avec ?pay=1 (depuis liste locataires).
   */
  const [searchParams, setSearchParams] = useSearchParams();
  const autoPayTriggered = useRef(false);

  const leaseLedgersById = useMemo(() => {
    const today = new Date();
    const map = new Map<string, LedgerLease>();
    for (const l of leases) {
      if (!l.start_date || l.status === "archived") continue;
      const ll = computeLeaseLedger(
        l as any,
        payments.filter((p) => !p.lease_id || p.lease_id === l.id) as any,
        {
          today,
          plans: plans as any,
          allocations: allocations as any,
          currencyFallback:
            (l.properties?.currency as string) ??
            (currentEntity?.currency as string) ??
            FALLBACK_UI_CURRENCY,
        },
      );
      map.set(l.id, ll);
    }
    return map;
  }, [leases, payments, plans, allocations, currentEntity?.currency]);

  const getLedgerMonthForReceipt = useCallback(
    (r: Receipt): LedgerMonth | null => {
      const leaseId =
        r.lease_id ??
        leases.find((l) => l.status === "active")?.id ??
        leases[0]?.id ??
        null;
      if (!leaseId) return null;
      const ll = leaseLedgersById.get(leaseId);
      if (!ll) return null;
      const ps = normalizePeriodStart(r.period_start);
      return ll.months.find((m) => m.periodStart === ps) ?? null;
    },
    [leaseLedgersById, leases],
  );

  /**
   * LedgerEngine — agrégation (même devise uniquement) des champs month-level.
   */
  const ledger = useMemo(() => {
    const acc = {
      expectedCurrent: 0,
      expectedDebt: 0,
      expectedTotal: 0,
      collectedCurrent: 0,
      collectedDebt: 0,
      collectedTotal: 0,
      remainingCurrent: 0,
      remainingDebt: 0,
      remainingTotal: 0,
      tenantPaid: 0,
      aidReceived: 0,
      aidExpected: 0,
      otherPaid: 0,
      totalCollected: 0,
      cappedCollected: 0,
      remaining: 0,
      surplus: 0,
      tenantRemaining: 0,
      paidMonths: 0,
      partialMonths: 0,
      lateMonths: 0,
      futureMonths: 0,
      currency: "" as string,
    };
    for (const ll of leaseLedgersById.values()) {
      if (!acc.currency) acc.currency = ll.currency;
      if (ll.currency !== acc.currency) continue;
      for (const m of ll.months) {
        acc.expectedCurrent += m.expectedCurrent;
        acc.expectedDebt += m.expectedDebt;
        acc.expectedTotal += m.expectedTotal;
        acc.collectedCurrent += m.collectedCurrent;
        acc.collectedDebt += m.collectedDebt;
        acc.collectedTotal += m.collectedTotal;
        acc.remainingCurrent += m.remainingCurrent;
        acc.remainingDebt += m.remainingDebt;
        acc.remainingTotal += m.remainingTotal;
        acc.aidExpected += m.aidExpected;
        acc.tenantPaid += m.tenantPaid;
        acc.aidReceived += m.aidReceived;
        acc.otherPaid += m.otherPaid;
        acc.cappedCollected += m.cappedCollected;
        acc.surplus += m.surplus;
        acc.tenantRemaining += m.tenantRemaining;
      }
      acc.paidMonths += ll.paidMonths;
      acc.partialMonths += ll.partialMonths;
      acc.lateMonths += ll.lateMonths;
      acc.futureMonths += ll.futureMonths;
    }
    acc.totalCollected = acc.collectedTotal;
    acc.remaining = acc.remainingTotal;
    return acc;
  }, [leaseLedgersById]);

  const globalLedgerSituation = useMemo((): Pick<
    TenantSituation,
    "status" | "paidMonths" | "partialMonths" | "lateMonths"
  > => {
    const {
      expectedTotal,
      remainingTotal,
      collectedTotal,
      surplus,
      paidMonths,
      partialMonths,
      lateMonths,
    } = ledger;
    let status: TenantSituation["status"];
    if (expectedTotal <= 0) status = "upcoming";
    else if (remainingTotal <= 0) status = surplus > 0 ? "paid_with_credit" : "paid";
    else if (lateMonths > 0) status = "late";
    else if (collectedTotal > 0) status = "partial";
    else status = "upcoming";
    return { status, paidMonths, partialMonths, lateMonths };
  }, [ledger]);

  const computeStatus = useCallback((r: Receipt) => {
    const m = getLedgerMonthForReceipt(r);
    if (m && m.expectedTotal > 0) {
      if (m.remainingTotal <= 0) {
        return {
          key: "paid" as const,
          label: t("receipts.statusPaid"),
          tone: "bg-emerald-100 text-emerald-700",
        };
      }
      if (m.collectedTotal > 0 && m.remainingTotal > 0) {
        return {
          key: "partial" as const,
          label: t("receipts.statusPartial"),
          tone: "bg-amber-100 text-amber-700",
        };
      }
      if (m.remainingTotal > 0 && (m.status === "late" || m.status === "unpaid")) {
        return {
          key: "late" as const,
          label: t("receipts.statusLate"),
          tone: "bg-rose-100 text-rose-700",
        };
      }
      return {
        key: "pending" as const,
        label: t("receipts.statusPending"),
        tone: "bg-slate-100 text-slate-700",
      };
    }
    const remaining = Number(r.amount) - Number(r.paid ?? 0);
    if (remaining <= 0)
      return {
        key: "paid" as const,
        label: t("receipts.statusPaid"),
        tone: "bg-emerald-100 text-emerald-700",
      };
    if (Number(r.paid ?? 0) > 0)
      return {
        key: "partial" as const,
        label: t("receipts.statusPartial"),
        tone: "bg-amber-100 text-amber-700",
      };
    const dueDate = parseISO(r.period_start);
    const dueDay = new Date(dueDate.getFullYear(), dueDate.getMonth(), 5);
    if (new Date() > dueDay)
      return {
        key: "late" as const,
        label: t("receipts.statusLate"),
        tone: "bg-rose-100 text-rose-700",
      };
    return {
      key: "pending" as const,
      label: t("receipts.statusPending"),
      tone: "bg-slate-100 text-slate-700",
    };
  }, [getLedgerMonthForReceipt, t]);

  const docTypeLabel = (r: Receipt) => {
    if (r.type === "notice") return "Avis d'échéance";
    const m = getLedgerMonthForReceipt(r);
    if (m && m.expectedTotal > 0) {
      if (m.remainingTotal <= 0) return "Quittance";
      if (m.collectedTotal > 0 && m.remainingTotal > 0) return "Reçu partiel";
      return "Avis d'échéance";
    }
    const remaining = Number(r.amount) - Number(r.paid ?? 0);
    if (remaining <= 0) return "Quittance";
    if (Number(r.paid ?? 0) > 0) return "Reçu partiel";
    return "Avis d'échéance";
  };

  const visible = useMemo(() => {
    let list = receipts.filter((r) => r.type === tab);
    if (statusFilter !== "all") {
      list = list.filter((r) => computeStatus(r).key === statusFilter);
    }
    return list;
  }, [receipts, tab, statusFilter, computeStatus]);

  const counts = useMemo(() => {
    const own = receipts.filter((r) => r.type === tab);
    const acc = { all: own.length, paid: 0, partial: 0, late: 0 };
    for (const r of own) {
      const k = computeStatus(r).key;
      if (k === "paid" || k === "partial" || k === "late") acc[k]++;
    }
    return acc;
  }, [receipts, tab, computeStatus]);

  /**
   * Sanity check between receipts table totals and the ledger.
   * IMPORTANT: receipts.paid is hydrated from category=rent payments only,
   * so we compare it to ledger.tenantPaid (NOT to totalCollected which
   * would inflate the diff with APL).
   */
  const debugReport = useMemo(() => {
    const totalFromReceipts = receipts
      .filter((r) => r.type === "receipt")
      .reduce((s, r) => s + Number(r.amount ?? 0), 0);
    const totalPaidFromReceipts = receipts
      .filter((r) => r.type === "receipt")
      .reduce((s, r) => s + Number(r.paid ?? 0), 0);
    const dueDiff = Math.abs(totalFromReceipts - ledger.expectedTotal);
    const paidDiff = Math.abs(totalPaidFromReceipts - ledger.tenantPaid);
    const inconsistent = dueDiff > 1 || paidDiff > 1;
    return {
      totalFromReceipts,
      totalPaidFromReceipts,
      dueDiff,
      paidDiff,
      inconsistent,
    };
  }, [receipts, ledger]);

  const generateHistory = async () => {
    if (!id) return;
    setGenerating(true);
    try {
      const r = await generateTenantHistory(id);
      const total = r.createdReceipts + r.createdNotices;
      if (total === 0 && r.linkedPayments === 0) {
        toast.info("Historique déjà à jour");
      } else {
        toast.success(
          `Quittances générées : ${r.createdReceipts} • Avis : ${r.createdNotices} • Paiements liés : ${r.linkedPayments}`,
        );
      }
      await load();
    } catch (e: any) {
      toast.error(e.message ?? "Erreur de génération");
    } finally {
      setGenerating(false);
    }
  };

  const openPayment = useCallback(
    (r: Receipt) => {
      const m = getLedgerMonthForReceipt(r);
      const remaining =
        m && m.expectedTotal > 0
          ? m.remainingTotal
          : Math.max(0, Number(r.amount) - Number(r.paid ?? 0));
      setTarget(r);
      setPayForm({
        amount: String(remaining || ""),
        paid_on: format(new Date(), "yyyy-MM-dd"),
        note: "",
      });
      setPayOpen(true);
    },
    [getLedgerMonthForReceipt],
  );

  useEffect(() => {
    if (loading) return;
    if (autoPayTriggered.current) return;
    if (searchParams.get("pay") !== "1") return;
    if (!leases.some((l) => l.status === "active") && leases.length === 0) return;

    const nowKey = format(new Date(), "yyyy-MM");
    const receiptRemaining = (r: Receipt) => {
      const m = getLedgerMonthForReceipt(r);
      if (m && m.expectedTotal > 0) return m.remainingTotal;
      return Math.max(0, Number(r.amount) - Number(r.paid ?? 0));
    };
    const candidate =
      receipts.find(
        (r) =>
          r.type === "receipt" &&
          r.status !== "paid" &&
          (r.period_start ?? "").slice(0, 7) === nowKey &&
          receiptRemaining(r) > 0,
      ) ??
      receipts.find(
        (r) =>
          r.type === "receipt" &&
          r.status !== "paid" &&
          receiptRemaining(r) > 0,
      );

    if (candidate) {
      autoPayTriggered.current = true;
      openPayment(candidate);
      const next = new URLSearchParams(searchParams);
      next.delete("pay");
      setSearchParams(next, { replace: true });
    }
  }, [
    loading,
    searchParams,
    receipts,
    leases,
    setSearchParams,
    getLedgerMonthForReceipt,
    openPayment,
  ]);

  const savePayment = async () => {
    if (!target || !currentEntity) return;
    const amt = Number(payForm.amount);
    if (!amt || amt <= 0) return toast.error(t("receipts.invalidAmount"));

    // Check for an active repayment plan: priority = debt first, then rent.
    const { fetchTenantPlans, summarizePlan, allocateIncomingPayment, addAllocation } =
      await import("@/lib/repayment-plans");
    let toRent = amt;
    let toDebt = 0;
    let activePlan: any = null;
    try {
      const { plans, allocations } = await fetchTenantPlans(currentEntity.id, id!);
      activePlan = plans.find((p) => p.status === "active" && p.include_in_rent) ?? null;
      if (activePlan) {
        const s = summarizePlan(activePlan, allocations);
        const split = allocateIncomingPayment(amt, s.monthlyExpectedNow, s.remaining);
        toDebt = split.toDebt;
        toRent = split.toRent;
      }
    } catch {
      // If plan lookup fails, fall back to full rent allocation
      toDebt = 0;
      toRent = amt;
    }

    // Insert the rent payment portion (if any)
    let paymentId: string | null = null;
    if (toRent > 0) {
      const { data: paymentRow, error } = await supabase
        .from("payments")
        .insert({
          entity_id: currentEntity.id,
          receipt_id: target.id,
          lease_id: target.lease_id,
          tenant_id: id,
          property_id: target.property_id,
          amount: toRent,
          currency: target.currency,
          category: "rent",
          paid_on: payForm.paid_on,
          note: payForm.note || null,
        })
        .select("id")
        .maybeSingle();
      if (error) return toast.error(error.message);
      paymentId = paymentRow?.id ?? null;
    }

    // Record debt allocation (linked to payment if any)
    if (toDebt > 0 && activePlan) {
      try {
        await addAllocation({
          entity_id: currentEntity.id,
          plan_id: activePlan.id,
          amount: toDebt,
          payment_id: paymentId,
          allocated_on: payForm.paid_on,
          note: payForm.note || null,
        });
      } catch (e: any) {
        toast.error("Erreur allocation dette : " + (e.message ?? ""));
      }
    }

    const newPaid = Number(target.paid ?? 0) + toRent;
    const monthBefore = getLedgerMonthForReceipt(target);
    const settledByLedger =
      monthBefore &&
      monthBefore.expectedTotal > 0 &&
      monthBefore.remainingTotal <= toRent + toDebt + 0.02;
    if (settledByLedger || (toRent > 0 && newPaid >= Number(target.amount))) {
      await supabase.from("receipts").update({ status: "paid" }).eq("id", target.id);
    }

    if (toRent > 0) {
      const receiptFullySettled =
        settledByLedger || (toRent > 0 && newPaid >= Number(target.amount) - 0.02);
      void track("payment.recorded", {
        payment_source: "tenant_receipt_panel",
        payment_category: "rent",
        amount_bucket: toAmountBucket(toRent),
        currency: target.currency as currency_code,
        is_partial: !receiptFullySettled,
      });
    }

    if (toDebt > 0) {
      const payCur = resolveDisplayCurrency(target.currency as string | null, currentEntity.currency);
      toast.success(
        `Paiement réparti : ${formatMoney(toDebt, payCur)} → dette · ${formatMoney(toRent, payCur)} → loyer`,
      );
    } else {
      toast.success(t("receipts.paymentAdded"));
    }
    setPayOpen(false);
    load();
  };

  /** Build full PDF args for a receipt (loads lease + property). */
  const buildPdfArgs = async (r: Receipt) => {
    if (!currentEntity || !tenant) return null;

    const leaseRowForLedger = r.lease_id
      ? leases.find((l) => l.id === r.lease_id)
      : leases.find((l) => l.status === "active") ?? leases[0];

    let ledgerMonth: LedgerMonth | null = null;
    if (leaseRowForLedger?.start_date && leaseRowForLedger.status !== "archived") {
      const ll = computeLeaseLedger(
        leaseRowForLedger as any,
        payments.filter((p) => !p.lease_id || p.lease_id === leaseRowForLedger.id) as any,
        {
          today: new Date(),
          plans: plans as any,
          allocations: allocations as any,
          currencyFallback:
            (leaseRowForLedger.properties?.currency as string) ??
            (currentEntity?.currency as string) ??
            FALLBACK_UI_CURRENCY,
        },
      );
      const ps = normalizePeriodStart(r.period_start);
      ledgerMonth = ll.months.find((x) => x.periodStart === ps) ?? null;
    }

    let rent: number | null = null;
    let charges: number | null = null;
    let deposit: number | null = null;
    let aidActiveForPeriod = 0;
    let aidPayee: "landlord" | "tenant" = "landlord";
    let aidType: string | null = null;
    if (r.lease_id) {
      const { data: lease } = await supabase
        .from("leases")
        .select(
          "rent, charges, deposit, housing_aid_enabled, housing_aid_amount, housing_aid_payee, housing_aid_type, housing_aid_start_date, housing_aid_end_date",
        )
        .eq("id", r.lease_id)
        .maybeSingle();
      if (lease) {
        rent = Number(lease.rent ?? 0);
        charges = Number(lease.charges ?? 0);
        deposit = Number(lease.deposit ?? 0);

        // Aid is active for this period iff enabled, amount > 0, and the
        // receipt's period_start month falls inside [start ; end] (inclusive).
        const enabled = !!lease.housing_aid_enabled;
        const amt = Number(lease.housing_aid_amount ?? 0) || 0;
        if (enabled && amt > 0) {
          const ps = new Date(r.period_start + "T00:00:00");
          const psMonth = new Date(ps.getFullYear(), ps.getMonth(), 1);
          const aStart = lease.housing_aid_start_date
            ? new Date(lease.housing_aid_start_date + "T00:00:00")
            : null;
          const aEnd = lease.housing_aid_end_date
            ? new Date(lease.housing_aid_end_date + "T00:00:00")
            : null;
          const inRange =
            (!aStart || psMonth >= new Date(aStart.getFullYear(), aStart.getMonth(), 1)) &&
            (!aEnd || psMonth <= new Date(aEnd.getFullYear(), aEnd.getMonth(), 1));
          if (inRange) {
            aidActiveForPeriod = amt;
            aidPayee = (lease.housing_aid_payee as "landlord" | "tenant") ?? "landlord";
            aidType = (lease.housing_aid_type as string | null) ?? null;
          }
        }
      }
    }
    const propId = r.property_id ?? tenant.property_id;
    let prop: any = r.properties ?? tenant.properties ?? null;
    if (propId) {
      const { data: p } = await supabase
        .from("properties")
        .select("name, address, city, country, type, currency")
        .eq("id", propId)
        .maybeSingle();
      if (p) prop = { ...prop, ...p };
    }

    let debtRepayment = 0;
    if (ledgerMonth && ledgerMonth.expectedTotal > 0) {
      rent = ledgerMonth.expectedRent;
      charges = ledgerMonth.expectedCharges;
      debtRepayment = ledgerMonth.expectedDebt;
      const payeeFromLease =
        ((leaseRowForLedger as any)?.housing_aid_payee as string | undefined) ??
        aidPayee;
      if (payeeFromLease === "landlord" && ledgerMonth.aidExpected > 0) {
        aidActiveForPeriod = ledgerMonth.aidExpected;
        aidPayee = "landlord";
      }
    }

    const pdfBaseAmount =
      ledgerMonth && ledgerMonth.expectedTotal > 0
        ? ledgerMonth.expectedCurrent
        : Math.max(0, Number(r.amount) - debtRepayment);
    const paidPdf =
      ledgerMonth && ledgerMonth.expectedTotal > 0
        ? ledgerMonth.collectedTotal
        : Number(r.paid ?? 0);
    const totalDueMeta =
      ledgerMonth && ledgerMonth.expectedTotal > 0
        ? ledgerMonth.expectedTotal
        : Number(r.amount);
    const isPartial =
      r.type === "receipt" &&
      (ledgerMonth && ledgerMonth.expectedTotal > 0
        ? ledgerMonth.collectedTotal > 0 && ledgerMonth.remainingTotal > 0
        : paidPdf > 0 && paidPdf < totalDueMeta);

    return {
      args: {
        type: r.type,
        number: r.number ?? "—",
        entityName: currentEntity.name,
        entityEmail: currentEntity.contact_email ?? null,
        entityPhone: currentEntity.contact_phone ?? null,
        tenantName: tenant.full_name,
        tenantEmail: tenant.email ?? null,
        tenantPhone: tenant.phone ?? null,
        leaseReference: r.lease_id
          ? r.lease_id.replace(/-/g, "").slice(0, 10).toUpperCase()
          : null,
        propertyName: prop?.name ?? "",
        propertyAddress: prop?.address ?? null,
        propertyCity: prop?.city ?? null,
        propertyCountry: prop?.country ?? null,
        propertyType: prop?.type ?? null,
        amount: pdfBaseAmount,
        rent,
        charges,
        deposit: r.type === "receipt" ? null : deposit,
        paid: paidPdf,
        housingAid: aidActiveForPeriod > 0 ? aidActiveForPeriod : null,
        housingAidPayee: aidActiveForPeriod > 0 ? aidPayee : null,
        housingAidType: aidActiveForPeriod > 0 ? aidType : null,
        debtRepayment: debtRepayment > 0 ? debtRepayment : null,
        currency: r.currency,
        periodStart: r.period_start,
        periodEnd: r.period_end,
        issuedOn: r.issued_on,
      },
      meta: {
        isPartial,
        paid: paidPdf,
        totalDue: totalDueMeta,
        propName: prop?.name ?? "",
        ledgerMonth,
      },
    };
  };

  const downloadPdf = async (r: Receipt) => {
    const built = await buildPdfArgs(r);
    if (!built) return;
    const blob = generateReceiptPdf(built.args);
    void track("receipt.pdf_generated", {
      doc_type: r.type === "notice" ? "notice" : "receipt",
      batch_size_bucket: toBatchSizeBucket(1),
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = receiptFileName({
      type: r.type,
      tenantName: tenant!.full_name,
      propertyName: built.meta.propName,
      periodStart: r.period_start,
      isPartial: built.meta.isPartial,
    });
    a.click();
    URL.revokeObjectURL(url);
  };

  const buildShareArgs = (
    r: Receipt,
    propName: string,
    month?: LedgerMonth | null,
  ): ShareReceiptArgs => {
    const m = month ?? getLedgerMonthForReceipt(r);
    if (m && m.expectedTotal > 0) {
      return {
        type: r.type,
        isPartial: r.type === "receipt" && m.collectedTotal > 0 && m.remainingTotal > 0,
        isFullyPaid: r.type === "receipt" && m.remainingTotal <= 0 && m.expectedTotal > 0,
        tenantName: tenant!.full_name,
        tenantEmail: tenant!.email,
        tenantPhone: tenant!.phone,
        entityName: currentEntity!.name,
        propertyName: propName,
        periodStart: r.period_start,
        periodEnd: r.period_end,
        amount: m.expectedTotal,
        paid: m.collectedTotal,
        remaining: m.remainingTotal,
        currency: r.currency,
      };
    }
    const paid = Number(r.paid ?? 0);
    const totalDue = Number(r.amount);
    const remaining = Math.max(0, totalDue - paid);
    return {
      type: r.type,
      isPartial: r.type === "receipt" && paid > 0 && paid < totalDue,
      isFullyPaid: r.type === "receipt" && paid >= totalDue && totalDue > 0,
      tenantName: tenant!.full_name,
      tenantEmail: tenant!.email,
      tenantPhone: tenant!.phone,
      entityName: currentEntity!.name,
      propertyName: propName,
      periodStart: r.period_start,
      periodEnd: r.period_end,
      amount: totalDue,
      paid,
      remaining,
      currency: r.currency,
    };
  };

  const sendEmail = async (r: Receipt) => {
    if (!tenant?.email) {
      toast.error("Adresse email du locataire non renseignée");
      return;
    }
    const built = await buildPdfArgs(r);
    if (!built) return;
    const url = buildMailtoUrl(
      buildShareArgs(r, built.meta.propName, built.meta.ledgerMonth),
    );
    if (url) window.location.href = url;
  };

  const sendWhatsApp = async (r: Receipt) => {
    if (!tenant?.phone) {
      toast.error("Numéro WhatsApp du locataire non renseigné");
      return;
    }
    const built = await buildPdfArgs(r);
    if (!built) return;
    const url = buildWhatsAppUrl(
      buildShareArgs(r, built.meta.propName, built.meta.ledgerMonth),
    );
    if (url) window.open(url, "_blank", "noopener");
  };

  const sendReminder = async () => {
    try {
      const { error } = await supabase.functions.invoke("send-rent-reminders");
      if (error) throw error;
      toast.success(t("receipts.reminderTriggered"));
    } catch (e: any) {
      toast.error(e.message ?? "Error");
    }
  };

  if (loading) {
    return <Loader2 className="mx-auto mt-12 h-6 w-6 animate-spin text-primary" />;
  }
  if (!tenant) {
    return <EmptyState title={t("common.notFound")} />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={tenant.full_name}
        subtitle={tenant.properties?.name ?? undefined}
        back
        right={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={generateHistory}
              disabled={generating}
            >
              {generating ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-1 h-4 w-4" />
              )}
              Générer les quittances
            </Button>
            <Button variant="outline" size="sm" className="rounded-xl" onClick={sendReminder}>
              <Bell className="mr-1 h-4 w-4" />
              {t("receipts.sendReminder")}
            </Button>
          </div>
        }
      />

      {/* Tenant card */}
      <div className="card-surface space-y-3 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {tenant.email && (
              <span className="inline-flex items-center gap-1">
                <Mail className="h-3.5 w-3.5" />
                {tenant.email}
              </span>
            )}
            {tenant.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3.5 w-3.5" />
                {tenant.phone}
              </span>
            )}
          </div>
          {score !== null && (
            <div
              className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary"
              title={t("receipts.scoreTitle")}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {t("receipts.score")} {score}
            </div>
          )}
        </div>
      </div>

      {/* ============================================================== */}
      {/* Smart "Encaisser le loyer de [mois]" — 1-clic, pré-rempli       */}
      {/* Réutilise openPayment(r) : ouvre payOpen avec montant restant   */}
      {/* + date du jour. L'utilisateur peut modifier avant validation.   */}
      {/* ============================================================== */}
      {(() => {
        const nowKey = format(new Date(), "yyyy-MM");
        const candidate = receipts.find((r) => {
          if (r.type !== "receipt") return false;
          if (r.status === "paid") return false;
          const m = getLedgerMonthForReceipt(r);
          const remaining =
            m && m.expectedTotal > 0
              ? m.remainingTotal
              : Math.max(0, Number(r.amount) - Number(r.paid ?? 0));
          if (remaining <= 0) return false;
          return (r.period_start ?? "").slice(0, 7) === nowKey;
        });
        if (!candidate) return null;
        const m0 = getLedgerMonthForReceipt(candidate);
        const remaining = Math.max(
          0,
          m0 && m0.expectedTotal > 0
            ? m0.remainingTotal
            : Number(candidate.amount) - Number(candidate.paid ?? 0),
        );
        const monthLabel = format(parseISO(candidate.period_start), "MMMM", {
          locale: frLocale,
        });
        return (
          <button
            type="button"
            onClick={() => openPayment(candidate)}
            className="card-surface group flex w-full items-center gap-3 bg-gradient-primary p-4 text-left text-primary-foreground shadow-elevated transition hover:opacity-95"
          >
            <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur">
              <Wallet className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold sm:text-base">
                  Encaisser le loyer de {monthLabel}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider backdrop-blur">
                  <Sparkles className="h-3 w-3" /> Suggestion
                </span>
              </div>
              <div className="mt-0.5 text-xs opacity-90">
                {remaining.toLocaleString("fr-FR")} {String(candidate.currency)} · pré-rempli, modifiable
              </div>
            </div>
            <Plus className="h-5 w-5 transition group-hover:scale-110" />
          </button>
        );
      })()}

      {/* Rent revision notice — legacy rule applies only to XAF (FCFA) leases */}
      {receipts.some((r) => r.period_start < RENT_REVISION_DATE && r.currency === "XAF") && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Loyer révisé au {format(parseISO(RENT_REVISION_DATE), "dd/MM/yyyy")} :
          {" +"}
          {formatMoney(RENT_REVISION_DELTA, "XAF")}
        </div>
      )}

      {/* Quick lease edit shortcut */}
      {leases.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {leases.slice(0, 3).map((l) => (
            <Button key={l.id} asChild variant="outline" size="sm" className="rounded-xl text-xs">
              <Link to={`/leases/${l.id}/edit`}>
                <Pencil className="mr-1.5 h-3 w-3" />
                {t("leases.edit")}
                {leases.length > 1 ? ` · ${l.start_date}` : ""}
              </Link>
            </Button>
          ))}
        </div>
      )}

      {/* Reminder history + manual send */}
      {currentEntity && (
        <TenantReminderHistory entityId={currentEntity.id} tenantId={tenant.id} />
      )}

      {/* Global accounting summary — single source of truth (LedgerEngine V2).
          Each amount is shown explicitly so the landlord understands what was
          paid by the tenant vs what came from housing aid (APL/CAF). */}
      {leases.length > 0 && (() => {
        const cur = resolveDisplayCurrency(ledger.currency || tenant.properties?.currency, currentEntity?.currency);
        return (
        <div className="card-surface space-y-3 p-4">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Situation globale
            </div>
            <Badge
              className={`border-0 ${
                globalLedgerSituation.status === "paid" ||
                globalLedgerSituation.status === "paid_with_credit"
                  ? "bg-emerald-100 text-emerald-700"
                  : globalLedgerSituation.status === "late"
                    ? "bg-rose-100 text-rose-700"
                    : globalLedgerSituation.status === "partial"
                      ? "bg-amber-100 text-amber-700"
                      : "bg-sky-100 text-sky-700"
              }`}
            >
              {globalLedgerSituation.status === "paid"
                ? "Payé"
                : globalLedgerSituation.status === "paid_with_credit"
                  ? "Payé (avance)"
                  : globalLedgerSituation.status === "late"
                    ? "En retard"
                    : globalLedgerSituation.status === "partial"
                      ? "Partiel"
                      : "À venir"}
            </Badge>
          </div>

          {/* Detailed breakdown — clear separation of payment sources */}
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
            <div className="rounded-lg bg-muted/40 p-2">
              <div className="text-muted-foreground">Loyer + charges</div>
              <div className="font-semibold tabular-nums">
                {formatMoney(ledger.expectedCurrent, cur)}
              </div>
            </div>
            {ledger.expectedDebt > 0 && (
              <div className="rounded-lg bg-muted/40 p-2 ring-1 ring-border/60">
                <div className="text-muted-foreground">Dette bundlée (échéance)</div>
                <div className="font-semibold tabular-nums">
                  {formatMoney(ledger.expectedDebt, cur)}
                </div>
              </div>
            )}
            <div className="rounded-lg bg-muted/40 p-2">
              <div className="text-muted-foreground">Dû total période</div>
              <div className="font-semibold tabular-nums">
                {formatMoney(ledger.expectedTotal, cur)}
              </div>
            </div>
            <div className="rounded-lg bg-muted/40 p-2">
              <div className="text-muted-foreground">Payé par le locataire</div>
              <div className="font-semibold tabular-nums">
                {formatMoney(ledger.tenantPaid, cur)}
              </div>
            </div>
            <div className="rounded-lg bg-muted/40 p-2">
              <div className="text-muted-foreground">APL / aide attendue</div>
              <div className="font-semibold tabular-nums">
                {formatMoney(ledger.aidExpected, cur)}
              </div>
            </div>
            <div className="rounded-lg bg-muted/40 p-2">
              <div className="text-muted-foreground">APL / aide reçue</div>
              <div className="font-semibold tabular-nums">
                {formatMoney(ledger.aidReceived, cur)}
              </div>
            </div>
            {ledger.expectedDebt > 0 && (
              <div className="rounded-lg bg-muted/40 p-2 ring-1 ring-border/60">
                <div className="text-muted-foreground">Encaissé dette</div>
                <div className="font-semibold tabular-nums">
                  {formatMoney(ledger.collectedDebt, cur)}
                </div>
              </div>
            )}
            <div className="rounded-lg bg-emerald-50 p-2">
              <div className="text-emerald-700/80">Total encaissé</div>
              <div className="font-semibold tabular-nums text-emerald-700">
                {formatMoney(ledger.collectedTotal, cur)}
              </div>
            </div>
            <div className="rounded-lg bg-muted/40 p-2">
              <div className="text-muted-foreground">Reste loyer courant</div>
              <div className="font-semibold tabular-nums">
                {formatMoney(ledger.remainingCurrent, cur)}
              </div>
            </div>
            {ledger.expectedDebt > 0 && (
              <div className="rounded-lg bg-muted/40 p-2 ring-1 ring-border/60">
                <div className="text-muted-foreground">Reste dette</div>
                <div className="font-semibold tabular-nums">
                  {formatMoney(ledger.remainingDebt, cur)}
                </div>
              </div>
            )}
            <div className={`rounded-lg p-2 ${ledger.remainingTotal > 0 ? "bg-rose-50" : "bg-emerald-50"}`}>
              <div className={ledger.remainingTotal > 0 ? "text-rose-700/80" : "text-emerald-700/80"}>
                Reste total
              </div>
              <div className={`font-semibold tabular-nums ${ledger.remainingTotal > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                {formatMoney(ledger.remainingTotal, cur)}
              </div>
            </div>
            {ledger.otherPaid > 0 && (
              <div className="rounded-lg bg-muted/40 p-2">
                <div className="text-muted-foreground">Autres paiements</div>
                <div className="font-semibold tabular-nums">
                  {formatMoney(ledger.otherPaid, cur)}
                </div>
                <div className="text-[10px] text-muted-foreground">Caution, frais, hors loyer</div>
              </div>
            )}
          </div>

          {ledger.surplus > 0 && (
            <div className="text-xs text-emerald-700">
              Avance : {formatMoney(ledger.surplus, cur)}
            </div>
          )}

          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              {globalLedgerSituation.paidMonths} payés · {globalLedgerSituation.partialMonths} partiels ·{" "}
              <span className={globalLedgerSituation.lateMonths > 0 ? "text-rose-600 font-semibold" : ""}>
                {globalLedgerSituation.lateMonths} en retard
              </span>
            </span>
            <button
              type="button"
              onClick={() => setDebugOpen((v) => !v)}
              className="rounded-md px-2 py-1 hover:bg-muted"
            >
              {debugOpen ? "Masquer" : "Contrôler les calculs"}
            </button>
          </div>
          {debugOpen && (
            <div className="mt-2 space-y-1 rounded-lg border border-border bg-muted/30 p-3 text-[11px]">
              <div className="font-semibold text-foreground">Audit interne</div>
              <div className="text-muted-foreground">
                Comparaison loyers attendus / payés par le locataire (hors APL).
              </div>
              <div>
                Total attendu (engine) :{" "}
                <span className="font-mono">{ledger.expectedTotal.toLocaleString("fr-FR")}</span>
              </div>
              <div>
                Total attendu (somme reçus) :{" "}
                <span className="font-mono">
                  {debugReport.totalFromReceipts.toLocaleString("fr-FR")}
                </span>
              </div>
              <div>
                Payé locataire (engine) :{" "}
                <span className="font-mono">{ledger.tenantPaid.toLocaleString("fr-FR")}</span>
              </div>
              <div>
                Payé locataire (somme reçus) :{" "}
                <span className="font-mono">
                  {debugReport.totalPaidFromReceipts.toLocaleString("fr-FR")}
                </span>
              </div>
              <div>
                APL reçue (engine) :{" "}
                <span className="font-mono">{ledger.aidReceived.toLocaleString("fr-FR")}</span>
              </div>
              <div>
                Total encaissé (engine) :{" "}
                <span className="font-mono">{ledger.collectedTotal.toLocaleString("fr-FR")}</span>
              </div>
              {debugReport.inconsistent ? (
                <div className="mt-1 rounded-md bg-amber-100 px-2 py-1 text-amber-800">
                  ⚠️ Incohérence détectée : recalcul requis. Cliquez sur «&nbsp;Générer
                  les quittances&nbsp;» pour réaligner.
                </div>
              ) : (
                <div className="mt-1 text-emerald-700">✓ Cohérent</div>
              )}
            </div>
          )}
        </div>
        );
      })()}

      {/* Repayment plan (debt installment) */}
      {currentEntity && leases.length > 0 && (
        <RepaymentPlanCard
          entityId={currentEntity.id}
          tenantId={tenant.id}
          leaseId={(leases.find((l) => l.status === "active")?.id ?? leases[0]?.id) ?? null}
          suggestedDebt={ledger.remainingDebt}
          currency={resolveDisplayCurrency(tenant.properties?.currency, currentEntity?.currency)}
          onChanged={load}
        />
      )}

      {/* Formal notice (mise en demeure) */}
      {currentEntity && (
        <FormalNoticeCard
          entityId={currentEntity.id}
          entityName={currentEntity.name}
          entityEmail={currentEntity.contact_email}
          entityPhone={currentEntity.contact_phone}
          tenantId={tenant.id}
          tenantName={tenant.full_name}
          tenantEmail={tenant.email}
          tenantPhone={tenant.phone}
          propertyName={tenant.properties?.name ?? ""}
          propertyAddress={tenant.properties?.address ?? null}
          leaseId={
            (leases.find((l) => l.status === "active")?.id ?? leases[0]?.id) ?? null
          }
          leaseStartDate={
            leases.find((l) => l.status === "active")?.start_date ??
            leases[0]?.start_date ??
            null
          }
          rent={
            leases.find((l) => l.status === "active")?.rent ??
            leases[0]?.rent ??
            null
          }
          charges={
            leases.find((l) => l.status === "active")?.charges ??
            leases[0]?.charges ??
            null
          }
          housingAidEnabled={
            !!(leases.find((l) => l.status === "active")?.housing_aid_enabled ??
              leases[0]?.housing_aid_enabled)
          }
          housingAidPayee={
            (leases.find((l) => l.status === "active")?.housing_aid_payee ??
              leases[0]?.housing_aid_payee ??
              null) as "landlord" | "tenant" | null
          }
          currency={resolveDisplayCurrency(tenant.properties?.currency, currentEntity?.currency)}
        />
      )}

      {/* Payment notices (avis d'échéance M+1) */}
      {currentEntity && (
        <PaymentNoticesCard
          entityId={currentEntity.id}
          entityName={currentEntity.name}
          entityEmail={currentEntity.contact_email}
          entityPhone={currentEntity.contact_phone}
          tenantId={tenant.id}
          tenantName={tenant.full_name}
          tenantEmail={tenant.email}
          tenantPhone={tenant.phone}
          propertyId={tenant.property_id}
          propertyName={tenant.properties?.name ?? ""}
          propertyAddress={tenant.properties?.address ?? null}
          leases={leases as any}
          currency={resolveDisplayCurrency(tenant.properties?.currency, currentEntity?.currency)}
        />
      )}

      <Tabs value={topTab} onValueChange={(v) => setTopTab(v as "documents" | "statement")}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="statement">Relevé locataire</TabsTrigger>
        </TabsList>

        <TabsContent value="statement" className="mt-3">
          {currentEntity && (
            <TenantStatement
              entityId={currentEntity.id}
              entityName={currentEntity.name}
              tenantId={tenant.id}
              tenantName={tenant.full_name}
              tenantEmail={tenant.email}
              propertyName={tenant.properties?.name ?? null}
              currency={resolveDisplayCurrency(tenant.properties?.currency, currentEntity?.currency)}
              leases={leases}
              payments={payments}
              receipts={receipts.map((r) => ({
                id: r.id,
                type: r.type as "receipt" | "notice",
                period_start: r.period_start,
                issued_on: r.issued_on,
                number: r.number,
                amount: Number(r.amount),
              }))}
            />
          )}
        </TabsContent>

        <TabsContent value="documents" className="mt-3 space-y-3">
          <Tabs value={tab} onValueChange={(v) => setTab(v as receipt_type)}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="notice">{t("receipts.notices")}</TabsTrigger>
              <TabsTrigger value="receipt">{t("receipts.receipts")}</TabsTrigger>
            </TabsList>

        {/* Filter pills */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {(
            [
              { k: "all", label: `Tous (${counts.all})` },
              { k: "paid", label: `Payé (${counts.paid})` },
              { k: "partial", label: `Partiel (${counts.partial})` },
              { k: "late", label: `En retard (${counts.late})` },
            ] as const
          ).map((p) => (
            <button
              key={p.k}
              type="button"
              onClick={() => setStatusFilter(p.k)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                statusFilter === p.k
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:bg-muted"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {(["notice", "receipt"] as receipt_type[]).map((kind) => (
          <TabsContent key={kind} value={kind} className="space-y-2">
            {visible.length === 0 ? (
              <div className="space-y-3">
                <EmptyState
                  icon={kind === "receipt" ? ReceiptText : CalendarClock}
                  title={
                    kind === "receipt"
                      ? t("receipts.noneReceipts")
                      : t("receipts.noneNotices")
                  }
                />
                <div className="flex justify-center">
                  <Button
                    onClick={generateHistory}
                    disabled={generating}
                    className="rounded-xl"
                  >
                    {generating ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="mr-2 h-4 w-4" />
                    )}
                    Générer l'historique depuis le bail
                  </Button>
                </div>
              </div>
            ) : (
              (() => {
                const groups = new Map<string, typeof visible>();
                for (const r of visible) {
                  const y = r.period_start.slice(0, 4);
                  if (!groups.has(y)) groups.set(y, [] as typeof visible);
                  groups.get(y)!.push(r);
                }
                const years = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));
                for (const y of years) {
                  groups.get(y)!.sort((a, b) => b.period_start.localeCompare(a.period_start));
                }
                const defaultOpen = years[0] ? [years[0]] : [];
                return (
                  <Accordion type="multiple" defaultValue={defaultOpen} className="space-y-2">
                    {years.map((year) => {
                      const items = groups.get(year)!;
                      return (
                        <AccordionItem
                          key={year}
                          value={year}
                          className="rounded-xl border bg-card px-3"
                        >
                          <AccordionTrigger className="py-3 hover:no-underline">
                            <div className="flex w-full items-center justify-between gap-3 pr-2">
                              <span className="text-sm font-semibold">{year}</span>
                              <span className="text-xs text-muted-foreground">
                                {items.length} document{items.length > 1 ? "s" : ""}
                              </span>
                            </div>
                          </AccordionTrigger>
                          <AccordionContent>
                            <ol className="relative space-y-3 border-l border-border pl-5 pb-2 pt-1">
                              {items.map((r) => {
                                const status = computeStatus(r);
                                const lm = getLedgerMonthForReceipt(r);
                                const due =
                                  lm && lm.expectedTotal > 0
                                    ? lm.expectedTotal
                                    : Number(r.amount);
                                const paid =
                                  lm && lm.expectedTotal > 0
                                    ? lm.collectedTotal
                                    : Number(r.paid ?? 0);
                                const remaining =
                                  lm && lm.expectedTotal > 0
                                    ? lm.remainingTotal
                                    : Math.max(0, Number(r.amount) - Number(r.paid ?? 0));
                                return (
                                  <li key={r.id} className="relative">
                                    <span className="absolute -left-[26px] top-3 grid h-4 w-4 place-items-center rounded-full bg-background ring-2 ring-primary">
                                      {status.key === "paid" ? (
                                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                      ) : (
                                        <CircleDashed className="h-3 w-3 text-primary" />
                                      )}
                                    </span>
                                    <div className="card-surface space-y-2 p-4">
                                      <div className="flex items-start justify-between gap-3">
                                        <div>
                                          <div className="text-sm font-semibold capitalize">
                                            {format(parseISO(r.period_start), "MMMM yyyy", {
                                              locale: frLocale,
                                            })}
                                          </div>
                                          <div className="text-xs text-muted-foreground">
                                            {docTypeLabel(r)} · {r.number ?? "—"}
                                          </div>
                                        </div>
                                        <Badge className={`${status.tone} border-0`}>
                                          {status.label}
                                        </Badge>
                                      </div>
                                      <div className="grid grid-cols-3 gap-2 text-xs">
                                        <div>
                                          <div className="text-muted-foreground">{t("receipts.due")}</div>
                                          <div className="font-semibold">
                                            {formatMoney(due, r.currency)}
                                          </div>
                                        </div>
                                        <div>
                                          <div className="text-muted-foreground">{t("receipts.paid")}</div>
                                          <div className="font-semibold">
                                            {formatMoney(paid, r.currency)}
                                          </div>
                                        </div>
                                        <div>
                                          <div className="text-muted-foreground">{t("receipts.remaining")}</div>
                                          <div
                                            className={`font-semibold ${remaining > 0 ? "text-rose-600" : "text-emerald-600"}`}
                                          >
                                            {formatMoney(remaining, r.currency)}
                                          </div>
                                        </div>
                                      </div>
                                      {lm && lm.expectedDebt > 0 && (
                                        <div className="text-[10px] text-muted-foreground">
                                          Dette bundlée : {formatMoney(lm.expectedDebt, r.currency)} · Encaissé
                                          dette : {formatMoney(lm.collectedDebt, r.currency)} · Reste dette :{" "}
                                          {formatMoney(lm.remainingDebt, r.currency)}
                                        </div>
                                      )}
                                      <div className="flex flex-wrap items-center gap-2 pt-1">
                                        {remaining > 0 && (
                                          <Button
                                            size="sm"
                                            className="h-8 rounded-lg"
                                            onClick={() => openPayment(r)}
                                          >
                                            <Wallet className="mr-1 h-3.5 w-3.5" />
                                            {t("receipts.addPayment")}
                                          </Button>
                                        )}
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="h-8 rounded-lg"
                                          onClick={() => downloadPdf(r)}
                                        >
                                          <Download className="mr-1 h-3.5 w-3.5" />
                                          PDF
                                        </Button>
                                        <DropdownMenu>
                                          <DropdownMenuTrigger asChild>
                                            <Button
                                              size="sm"
                                              variant="outline"
                                              className="h-8 rounded-lg"
                                            >
                                              <Send className="mr-1 h-3.5 w-3.5" />
                                              Envoyer
                                            </Button>
                                          </DropdownMenuTrigger>
                                          <DropdownMenuContent align="end" className="w-48">
                                            <DropdownMenuItem onClick={() => sendEmail(r)}>
                                              <Mail className="mr-2 h-4 w-4" />
                                              Email
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => sendWhatsApp(r)}>
                                              <MessageCircle className="mr-2 h-4 w-4" />
                                              WhatsApp
                                            </DropdownMenuItem>
                                          </DropdownMenuContent>
                                        </DropdownMenu>
                                      </div>
                                    </div>
                                  </li>
                                );
                              })}
                            </ol>
                          </AccordionContent>
                        </AccordionItem>
                      );
                    })}
                  </Accordion>
                );
              })()
            )}
          </TabsContent>
        ))}
          </Tabs>
        </TabsContent>
      </Tabs>

      {/* Payment sheet */}
      <Sheet open={payOpen} onOpenChange={setPayOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl">
          <SheetHeader>
            <SheetTitle>{t("receipts.addPayment")}</SheetTitle>
          </SheetHeader>
          <div className="space-y-3 py-4">
            <div className="space-y-1.5">
              <Label>{t("common.amount")}</Label>
              <Input
                type="number"
                step="0.01"
                value={payForm.amount}
                onChange={(e) =>
                  setPayForm({ ...payForm, amount: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("common.date")}</Label>
              <Input
                type="date"
                value={payForm.paid_on}
                onChange={(e) =>
                  setPayForm({ ...payForm, paid_on: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("common.note")}</Label>
              <Input
                value={payForm.note}
                onChange={(e) =>
                  setPayForm({ ...payForm, note: e.target.value })
                }
              />
            </div>
            <Button className="w-full rounded-xl" onClick={savePayment}>
              <Plus className="mr-1 h-4 w-4" />
              {t("common.save")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
