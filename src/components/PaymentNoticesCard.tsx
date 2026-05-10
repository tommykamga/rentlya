// PaymentNoticesCard — manage avis d'échéance (M+1) for a tenant.
//
// Shows the upcoming notice preview, lists historical notices, allows
// manual generation, edition (custom message + due date), PDF download
// and email/WhatsApp dispatch via mailto/wa.me.

import { useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { fr as frLocale } from "date-fns/locale";
import { toast } from "sonner";
import {
  CalendarClock,
  Download,
  FileWarning,
  Loader2,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Send,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

import { formatMoney } from "@/lib/format";
import {
  buildNoticeBreakdown,
  createOrUpdateNotice,
  frMonthLabel,
  listTenantNotices,
  logNoticeSend,
  updateNotice,
  type PaymentNotice,
} from "@/lib/payment-notices";
import { generateNoticePdf, noticePdfFileName } from "@/lib/payment-notice-pdf";
import type { LeaseInput } from "@/lib/tenant-situation";
import type { LedgerPaymentInput } from "@/lib/finance/ledgerEngine";
import { fetchRevisions, type RentRevision } from "@/lib/lease-revisions";
import type { RepaymentPlan, RepaymentAllocation } from "@/lib/repayment-plans";
import type { Tables } from "@/integrations/supabase/types";
import type { currency_code } from "@/types/db";

type PaymentRow = Pick<
  Tables<"payments">,
  "amount" | "paid_on" | "period_start" | "category" | "lease_id"
>;

function asRows<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : [];
}

function getErrorMessage(e: unknown): string | null {
  if (e && typeof e === "object" && "message" in e) {
    const msg = (e as { message?: unknown }).message;
    return typeof msg === "string" ? msg : null;
  }
  return null;
}

type Props = {
  entityId: string;
  entityName: string;
  entityEmail?: string | null;
  entityPhone?: string | null;
  entityAddress?: string | null;
  entityCity?: string | null;
  tenantId: string;
  tenantName: string;
  tenantEmail?: string | null;
  tenantPhone?: string | null;
  tenantAddress?: string | null;
  propertyId?: string | null;
  propertyName: string;
  propertyAddress?: string | null;
  leases: LeaseInput[];
  currency: currency_code;
};

function nextMonth(d: Date = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 1);
}

export default function PaymentNoticesCard(props: Props) {
  const [notices, setNotices] = useState<PaymentNotice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revisions, setRevisions] = useState<RentRevision[]>([]);
  const [payments, setPayments] = useState<LedgerPaymentInput[]>([]);
  const [plans, setPlans] = useState<RepaymentPlan[]>([]);
  const [allocations, setAllocations] = useState<RepaymentAllocation[]>([]);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<PaymentNotice | null>(null);
  const [targetDate, setTargetDate] = useState<string>(
    format(nextMonth(), "yyyy-MM-01"),
  );
  const [dueDate, setDueDate] = useState<string>("");
  const [customMessage, setCustomMessage] = useState<string>("");

  // Pick the most recent active lease as default
  const activeLease = useMemo<LeaseInput | null>(() => {
    if (!props.leases?.length) return null;
    // prefer one without end_date or whose end_date is in the future
    const sorted = [...props.leases].sort((a, b) =>
      (b.start_date ?? "").localeCompare(a.start_date ?? ""),
    );
    return sorted[0];
  }, [props.leases]);

  // Load DB rent revisions for the active lease so the upcoming month
  // amount uses the same source of truth as the rest of the app.
  useEffect(() => {
    let mounted = true;
    if (!activeLease?.id) { setRevisions([]); return; }
    fetchRevisions(activeLease.id)
      .then((rows) => { if (mounted) setRevisions(rows); })
      .catch(() => { if (mounted) setRevisions([]); });
    return () => { mounted = false; };
  }, [activeLease?.id]);

  // Load tenant payments + repayment plans/allocations for ledger-only breakdown.
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [{ data: pays }, { data: pl }, { data: al }] = await Promise.all([
          supabase
            .from("payments")
            .select("amount, paid_on, period_start, category, lease_id, tenant_id")
            .eq("tenant_id", props.tenantId)
            .eq("entity_id", props.entityId),
          supabase
            .from("repayment_plans")
            .select("*")
            .eq("entity_id", props.entityId)
            .eq("tenant_id", props.tenantId),
          supabase.from("repayment_allocations").select("*").eq("entity_id", props.entityId),
        ]);
        const planList = (pl ?? []) as RepaymentPlan[];
        const planIds = new Set(planList.map((p) => p.id));
        const allocs = ((al ?? []) as RepaymentAllocation[]).filter((a) =>
          planIds.has(a.plan_id),
        );
        if (!mounted) return;
        const payRows = asRows<PaymentRow>(pays);
        setPayments(
          payRows.map((p): LedgerPaymentInput => ({
            amount: p.amount,
            paid_on: p.paid_on,
            period_start: p.period_start,
            category: p.category,
            lease_id: p.lease_id,
          })),
        );
        setPlans(planList);
        setAllocations(allocs);
      } catch {
        if (!mounted) return;
        setPayments([]);
        setPlans([]);
        setAllocations([]);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [props.entityId, props.tenantId]);

  const upcomingPreview = useMemo(() => {
    if (!activeLease) return null;
    return buildNoticeBreakdown({
      lease: activeLease,
      targetMonth: parseISO(targetDate),
      currency: props.currency,
      revisions,
      payments,
      plans,
      allocations,
    });
  }, [activeLease, props.currency, targetDate, revisions, payments, plans, allocations]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const list = await listTenantNotices(props.entityId, props.tenantId);
        if (mounted) setNotices(list);
      } catch (e: unknown) {
        if (mounted) toast.error(getErrorMessage(e) ?? "Erreur de chargement des avis");
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [props.entityId, props.tenantId]);

  const reload = async () => {
    const list = await listTenantNotices(props.entityId, props.tenantId);
    setNotices(list);
  };

  function openGenerate() {
    setEditing(null);
    setTargetDate(format(nextMonth(), "yyyy-MM-01"));
    setDueDate("");
    setCustomMessage("");
    setOpen(true);
  }

  function openEdit(n: PaymentNotice) {
    setEditing(n);
    setTargetDate(n.period_start);
    setDueDate(n.due_date ?? "");
    setCustomMessage(n.custom_message ?? "");
    setOpen(true);
  }

  async function handleSave() {
    if (!activeLease) {
      toast.error("Aucun bail actif trouvé pour ce locataire.");
      return;
    }
    if (!upcomingPreview) return;
    setBusy(true);
    try {
      if (editing) {
        await updateNotice(editing.id, {
          custom_message: customMessage || null,
          due_date: dueDate || upcomingPreview.dueDate,
          arrears_breakdown: upcomingPreview.breakdown,
          arrears_total: upcomingPreview.arrearsTotal,
          upcoming_amount: upcomingPreview.upcomingNet,
          amount: upcomingPreview.total,
        });
        toast.success("Avis mis à jour");
      } else {
        await createOrUpdateNotice({
          entity_id: props.entityId,
          lease_id: activeLease.id,
          tenant_id: props.tenantId,
          property_id: props.propertyId ?? null,
          period_start: format(parseISO(targetDate), "yyyy-MM-01"),
          period_end: format(
            new Date(parseISO(targetDate).getFullYear(), parseISO(targetDate).getMonth() + 1, 0),
            "yyyy-MM-dd",
          ),
          amount: upcomingPreview.total,
          currency: props.currency,
          arrears_breakdown: upcomingPreview.breakdown,
          arrears_total: upcomingPreview.arrearsTotal,
          upcoming_amount: upcomingPreview.upcomingNet,
          due_date: dueDate || upcomingPreview.dueDate,
          custom_message: customMessage || null,
        });
        toast.success("Avis d'échéance généré");
      }
      setOpen(false);
      await reload();
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) ?? "Erreur lors de l'enregistrement");
    } finally {
      setBusy(false);
    }
  }

  function buildPdfBlob(n: PaymentNotice): Blob | null {
    if (!n.arrears_breakdown) return null;
    return generateNoticePdf({
      number: n.number ?? `NOT-${n.period_start.slice(0, 7).replace("-", "")}`,
      entityName: props.entityName,
      entityAddress: props.entityAddress,
      entityCity: props.entityCity,
      entityPhone: props.entityPhone,
      entityEmail: props.entityEmail,
      tenantName: props.tenantName,
      tenantAddress: props.tenantAddress,
      tenantEmail: props.tenantEmail,
      tenantPhone: props.tenantPhone,
      propertyName: props.propertyName,
      propertyAddress: props.propertyAddress,
      periodStart: n.period_start,
      periodEnd: n.period_end,
      issuedOn: n.issued_on,
      dueDate: n.due_date ?? n.period_start,
      currency: props.currency,
      total: Number(n.amount) || 0,
      breakdown: n.arrears_breakdown,
      customMessage: n.custom_message,
    });
  }

  function downloadNotice(n: PaymentNotice) {
    const blob = buildPdfBlob(n);
    if (!blob) {
      toast.error("Données de l'avis incomplètes");
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = noticePdfFileName({ tenantName: props.tenantName, periodStart: n.period_start });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function sendEmail(n: PaymentNotice) {
    if (!props.tenantEmail) {
      toast.error("Email du locataire manquant");
      return;
    }
    downloadNotice(n);
    const subject = `Avis d'échéance — ${frMonthLabel(parseISO(n.period_start))}`;
    const body = `Bonjour ${props.tenantName},\n\nVeuillez trouver ci-joint votre avis d'échéance pour ${frMonthLabel(parseISO(n.period_start))}.\n\nMontant à régler : ${formatMoney(Number(n.amount) || 0, props.currency)}\nDate limite : ${n.due_date ? format(parseISO(n.due_date), "dd/MM/yyyy", { locale: frLocale }) : "—"}\n\nCordialement,\n${props.entityName}`;
    window.location.href = `mailto:${props.tenantEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    await logNoticeSend({
      entity_id: props.entityId,
      receipt_id: n.id,
      tenant_id: props.tenantId,
      lease_id: n.lease_id,
      period_start: n.period_start,
      channel: "email",
      recipient: props.tenantEmail,
    });
    await reload();
  }

  async function sendWhatsApp(n: PaymentNotice) {
    if (!props.tenantPhone) {
      toast.error("Téléphone du locataire manquant");
      return;
    }
    downloadNotice(n);
    const phone = props.tenantPhone.replace(/[^0-9]/g, "");
    const text = `Bonjour ${props.tenantName},\n\nVotre avis d'échéance pour ${frMonthLabel(parseISO(n.period_start))} est disponible.\nMontant à régler : ${formatMoney(Number(n.amount) || 0, props.currency)}\nDate limite : ${n.due_date ? format(parseISO(n.due_date), "dd/MM/yyyy", { locale: frLocale }) : "—"}\n\n${props.entityName}`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, "_blank");
    await logNoticeSend({
      entity_id: props.entityId,
      receipt_id: n.id,
      tenant_id: props.tenantId,
      lease_id: n.lease_id,
      period_start: n.period_start,
      channel: "whatsapp",
      recipient: props.tenantPhone,
    });
    await reload();
  }

  function statusBadge(n: PaymentNotice) {
    if (n.status === "paid")
      return <Badge className="bg-emerald-500/15 text-emerald-700 border-emerald-300/50">Payé</Badge>;
    if (n.last_sent_at)
      return <Badge className="bg-blue-500/15 text-blue-700 border-blue-300/50">Envoyé</Badge>;
    if (n.auto_generated)
      return <Badge variant="outline">Auto-généré</Badge>;
    return <Badge variant="secondary">Généré</Badge>;
  }

  return (
    <div className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-base font-semibold flex items-center gap-2">
            <CalendarClock className="size-4 text-primary" />
            Avis d'échéance
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            Générés automatiquement en fin de mois pour le mois suivant.
          </p>
        </div>
        <Button size="sm" onClick={openGenerate} disabled={!activeLease}>
          <Plus className="size-4 mr-1.5" />
          Générer
        </Button>
      </div>

      {/* Upcoming preview */}
      {activeLease && upcomingPreview && (
        <div className="rounded-lg border bg-muted/30 p-3 mb-4">
          <div className="flex items-center justify-between mb-2">
            <div className="text-sm font-medium">
              Aperçu — {frMonthLabel(parseISO(targetDate))}
            </div>
            <div className="text-xs text-muted-foreground">
              {upcomingPreview.breakdown.arrears.length} mois antérieur(s) dû(s)
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">Arriérés</div>
              <div className="font-semibold text-destructive">
                {formatMoney(upcomingPreview.arrearsTotal, props.currency)}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Mois à venir</div>
              <div className="font-semibold">
                {formatMoney(upcomingPreview.upcomingNet, props.currency)}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Total</div>
              <div className="font-bold text-primary">
                {formatMoney(upcomingPreview.total, props.currency)}
              </div>
            </div>
          </div>
          {(() => {
            const u = upcomingPreview.breakdown.upcoming;
            const needsCheck =
              (u.aid ?? 0) > (u.aid_received ?? 0);
            if (!needsCheck && !(u.debt && u.debt > 0)) return null;
            return (
              <div className="mt-2 text-[11px] text-muted-foreground space-y-0.5">
                {u.debt && u.debt > 0 && (
                  <div>
                    Dette bundlée : {formatMoney(u.debt, props.currency)}
                  </div>
                )}
                {(u.aid ?? 0) > 0 && (
                  <div className={needsCheck ? "text-amber-700" : ""}>
                    Aide attendue : {formatMoney(u.aid, props.currency)}
                    {u.aid_received != null && (
                      <> · encaissée : {formatMoney(u.aid_received, props.currency)}</>
                    )}
                    {needsCheck ? " · à vérifier" : ""}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* History */}
      {loading ? (
        <div className="flex items-center justify-center py-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin mr-2" /> Chargement…
        </div>
      ) : notices.length === 0 ? (
        <div className="text-sm text-muted-foreground text-center py-6">
          <FileWarning className="size-5 mx-auto mb-1.5 opacity-50" />
          Aucun avis d'échéance pour ce locataire.
        </div>
      ) : (
        (() => {
          const groups = new Map<string, typeof notices>();
          for (const n of notices) {
            const y = n.period_start.slice(0, 4);
            if (!groups.has(y)) groups.set(y, [] as typeof notices);
            groups.get(y)!.push(n);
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
                    className="rounded-md border bg-background px-3"
                  >
                    <AccordionTrigger className="py-2.5 hover:no-underline">
                      <div className="flex w-full items-center justify-between gap-3 pr-2">
                        <span className="text-sm font-semibold">{year}</span>
                        <span className="text-xs text-muted-foreground">
                          {items.length} document{items.length > 1 ? "s" : ""}
                        </span>
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <ul className="divide-y">
                        {items.map((n) => {
                          const arrearsCount = n.arrears_breakdown?.arrears?.length ?? 0;
                          return (
                            <li key={n.id} className="p-3 flex items-center gap-3">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-medium text-sm capitalize">
                                    {frMonthLabel(parseISO(n.period_start))}
                                  </span>
                                  {statusBadge(n)}
                                  {arrearsCount > 0 && (
                                    <Badge variant="outline" className="text-[10px]">
                                      +{arrearsCount} arriéré{arrearsCount > 1 ? "s" : ""}
                                    </Badge>
                                  )}
                                </div>
                                <div className="text-xs text-muted-foreground mt-0.5">
                                  {formatMoney(Number(n.amount) || 0, props.currency)}
                                  {n.due_date &&
                                    ` · échéance ${format(parseISO(n.due_date), "dd/MM/yyyy", { locale: frLocale })}`}
                                  {n.last_sent_at &&
                                    ` · envoyé le ${format(parseISO(n.last_sent_at), "dd/MM/yyyy", { locale: frLocale })}`}
                                </div>
                              </div>
                              <div className="flex items-center gap-1">
                                <Button size="icon" variant="ghost" onClick={() => downloadNotice(n)} title="Télécharger PDF">
                                  <Download className="size-4" />
                                </Button>
                                <Button size="icon" variant="ghost" onClick={() => openEdit(n)} title="Modifier">
                                  <Pencil className="size-4" />
                                </Button>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button size="icon" variant="ghost" title="Envoyer">
                                      <Send className="size-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem onClick={() => sendEmail(n)} disabled={!props.tenantEmail}>
                                      <Mail className="size-4 mr-2" /> Email
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => sendWhatsApp(n)} disabled={!props.tenantPhone}>
                                      <MessageCircle className="size-4 mr-2" /> WhatsApp
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          );
        })()
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Modifier l'avis" : "Générer un avis d'échéance"}
            </DialogTitle>
            <DialogDescription>
              L'avis intègre les arriérés non soldés et le mois à venir.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {!editing && (
              <div>
                <Label className="text-xs">Mois concerné</Label>
                <Input
                  type="month"
                  value={targetDate.slice(0, 7)}
                  onChange={(e) => setTargetDate(`${e.target.value}-01`)}
                />
              </div>
            )}

            {upcomingPreview && (
              <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1.5">
                {upcomingPreview.breakdown.arrears.length > 0 && (
                  <>
                    <div className="text-xs font-semibold text-destructive">
                      Mois antérieurs dus
                    </div>
                    {upcomingPreview.breakdown.arrears.map((a) => (
                      <div key={a.period} className="flex justify-between text-xs">
                        <span className="capitalize">{a.label}</span>
                        <span className="font-mono">{formatMoney(a.remaining, props.currency)}</span>
                      </div>
                    ))}
                  </>
                )}
                <div className="text-xs font-semibold text-primary pt-1.5">
                  Mois à venir
                </div>
                <div className="flex justify-between text-xs">
                  <span className="capitalize">{upcomingPreview.breakdown.upcoming.label}</span>
                  <span className="font-mono">
                    {formatMoney(upcomingPreview.upcomingNet, props.currency)}
                  </span>
                </div>
                <div className="border-t pt-2 mt-2 flex justify-between font-bold text-sm">
                  <span>Total à régler</span>
                  <span className="text-primary">
                    {formatMoney(upcomingPreview.total, props.currency)}
                  </span>
                </div>
              </div>
            )}

            <div>
              <Label className="text-xs">Date limite de paiement</Label>
              <Input
                type="date"
                value={dueDate || upcomingPreview?.dueDate || ""}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>

            <div>
              <Label className="text-xs">Message personnalisé (optionnel)</Label>
              <Textarea
                rows={3}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Ajouté en bas de l'avis…"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Annuler
            </Button>
            <Button onClick={handleSave} disabled={busy || !activeLease}>
              {busy && <Loader2 className="size-4 mr-1.5 animate-spin" />}
              {editing ? "Mettre à jour" : "Générer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
