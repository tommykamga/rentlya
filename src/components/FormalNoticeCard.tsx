/**
 * UX RULE — VOCABULAIRE UNIFIÉ
 * UI FR : "Mise en demeure" exclusivement (jamais "Formal Notice" / "Notice formelle").
 * Les types TS (FormalNotice, FormalNoticeStatus...) restent inchangés.
 */
// FormalNoticeCard — UI surface to generate, list and share formal notices.
//
// MED — `buildFormalNoticeFromLedger` lorsque le bail est chargé intégralement depuis Supabase.
// Sans bail complet : pas de génération (TenantDetail ne fournit plus de situation legacy).
// Si un parent passe `situation` (optionnel) : fallback `canGenerateNotice` / `pickUnpaidMonths` inchangé.

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { format, parseISO } from "date-fns";
import { fr as frLocale } from "date-fns/locale";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Mail,
  MessageCircle,
  ScrollText,
  Send,
  ShieldAlert,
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

import { formatMoney, FALLBACK_UI_CURRENCY } from "@/lib/format";
import {
  buildNoticeReference,
  canGenerateNotice,
  buildFormalNoticeFromLedger,
  createFormalNotice,
  defaultDeadline,
  getNoticeSignedUrl,
  SIGNED_URL_TTL_SHARE,
  listTenantNotices,
  markNoticeSent,
  noticeFileName,
  pickUnpaidMonths,
  uploadNoticePdf,
  type FormalNotice,
} from "@/lib/formal-notice";
import { getFriendlyErrorMessage } from "@/lib/errors/friendlyError";
import { generateFormalNoticePdf } from "@/lib/formal-notice-pdf";
import type { TenantSituation } from "@/lib/tenant-situation";
import type { RepaymentPlan, RepaymentAllocation } from "@/lib/repayment-plans";
import type { currency_code } from "@/types/db";
import { fetchRevisions } from "@/lib/lease-revisions";
import type { RevisionLike } from "@/lib/rent-revision";
import type { LedgerLeaseInput, LedgerPaymentInput } from "@/lib/finance/ledgerEngine";

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return "Erreur inconnue";
  }
}

type ReminderRow = {
  created_at: string;
  level: number;
  channel: string;
  status: string;
};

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
  propertyName: string;
  propertyAddress?: string | null;
  leaseId: string | null;
  leaseReference?: string | null;
  leaseStartDate?: string | null;
  rent?: number | null;
  charges?: number | null;
  housingAidEnabled?: boolean;
  housingAidPayee?: "landlord" | "tenant" | null;
  currency: currency_code;
  /** Optionnel — si absent, seul le chemin ledger (bail complet) peut autoriser la MED. */
  situation?: TenantSituation | null;
};

export default function FormalNoticeCard(props: Props) {
  const [notices, setNotices] = useState<FormalNotice[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [generating, setGenerating] = useState(false);

  // Form state
  const [deadline, setDeadline] = useState<string>(defaultDeadline(8));
  const [internalNote, setInternalNote] = useState<string>("");

  const [payments, setPayments] = useState<LedgerPaymentInput[]>([]);
  const [plans, setPlans] = useState<RepaymentPlan[]>([]);
  const [allocations, setAllocations] = useState<RepaymentAllocation[]>([]);
  /** Bail réel pour le ledger MED (plus de stub). */
  const [medLeaseRow, setMedLeaseRow] = useState<Record<string, unknown> | null>(null);
  const [medRevisions, setMedRevisions] = useState<RevisionLike[]>([]);
  const [medLeaseLoading, setMedLeaseLoading] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setMedLeaseLoading(!!props.leaseId);
      try {
        const leaseQuery = props.leaseId
          ? supabase
              .from("leases")
              .select(
                "id, tenant_id, property_id, rent, charges, start_date, end_date, due_day, frequency, status, housing_aid_enabled, housing_aid_amount, housing_aid_payee, housing_aid_start_date, housing_aid_end_date, properties(currency)",
              )
              .eq("id", props.leaseId)
              .maybeSingle()
          : Promise.resolve({ data: null } as { data: null });

        const [{ data: pays }, { data: pl }, { data: al }, { data: lease }, revisions] =
          await Promise.all([
            supabase
              .from("payments")
              .select("amount, paid_on, period_start, category, lease_id, tenant_id")
              .eq("entity_id", props.entityId)
              .eq("tenant_id", props.tenantId),
            supabase
              .from("repayment_plans")
              .select("*")
              .eq("entity_id", props.entityId)
              .eq("tenant_id", props.tenantId),
            supabase.from("repayment_allocations").select("*").eq("entity_id", props.entityId),
            leaseQuery,
            props.leaseId ? fetchRevisions(props.leaseId) : Promise.resolve([] as RevisionLike[]),
          ]);

        const planList = (pl ?? []) as RepaymentPlan[];
        const planIds = new Set(planList.map((p) => p.id));
        const allocs = ((al ?? []) as RepaymentAllocation[]).filter((a) =>
          planIds.has(a.plan_id),
        );
        if (!mounted) return;
        setPayments(
          (pays ?? []).filter((p) => !props.leaseId || p.lease_id === props.leaseId) as LedgerPaymentInput[],
        );
        setPlans(planList);
        setAllocations(allocs);
        if (props.leaseId) {
          setMedLeaseRow((lease ?? null) as Record<string, unknown> | null);
          setMedRevisions(revisions);
        } else {
          setMedLeaseRow(null);
          setMedRevisions([]);
        }
      } catch {
        if (!mounted) return;
        setPayments([]);
        setPlans([]);
        setAllocations([]);
        setMedLeaseRow(null);
        setMedRevisions([]);
      } finally {
        if (mounted) setMedLeaseLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [props.entityId, props.tenantId, props.leaseId]);

  /**
   * MED via ledger : uniquement si le bail ciblé est chargé intégralement depuis Supabase
   * (start_date, montants, aide, devise, etc.). Sinon fallback explicite tenant-situation.
   */
  const medLedgerComplete =
    !!props.leaseId &&
    !medLeaseLoading &&
    !!medLeaseRow &&
    medLeaseRow.id === props.leaseId &&
    typeof medLeaseRow.start_date === "string" &&
    (medLeaseRow.start_date as string).length > 0;

  const ledgerFormal = useMemo(() => {
    if (!medLedgerComplete || !medLeaseRow) return null;
    const row = medLeaseRow as {
      id: string;
      tenant_id?: string | null;
      property_id?: string | null;
      rent: unknown;
      charges?: unknown;
      start_date: string;
      end_date?: string | null;
      due_day?: unknown;
      frequency?: unknown;
      housing_aid_enabled?: unknown;
      housing_aid_amount?: unknown;
      housing_aid_payee?: unknown;
      housing_aid_start_date?: unknown;
      housing_aid_end_date?: unknown;
      properties?: { currency?: string | null } | null;
    };
    const currencyFallback =
      (row.properties?.currency as string) || (props.currency as string) || FALLBACK_UI_CURRENCY;
    const leaseInput: LedgerLeaseInput = {
      id: row.id,
      tenant_id: row.tenant_id ?? props.tenantId,
      property_id: row.property_id ?? null,
      start_date: row.start_date,
      end_date: row.end_date ?? null,
      rent: Number(row.rent ?? 0),
      charges: row.charges ?? 0,
      due_day: Number(row.due_day ?? 5) || 5,
      frequency: (row.frequency as string) ?? "monthly",
      currency: row.properties?.currency ?? null,
      housing_aid_enabled: !!row.housing_aid_enabled,
      housing_aid_amount: row.housing_aid_amount ?? null,
      housing_aid_payee: (row.housing_aid_payee as string) ?? null,
      housing_aid_start_date: (row.housing_aid_start_date as string) ?? null,
      housing_aid_end_date: (row.housing_aid_end_date as string) ?? null,
    };
    return buildFormalNoticeFromLedger({
      lease: leaseInput,
      payments,
      plans,
      allocations,
      revisions: medRevisions,
      currencyFallback,
      today: new Date(),
    });
  }, [medLedgerComplete, medLeaseRow, medRevisions, props.tenantId, props.currency, payments, plans, allocations]);

  const usesMedLedger = medLedgerComplete && ledgerFormal !== null;
  const hasLegacySituation = !!props.situation;
  const allowed = usesMedLedger
    ? ledgerFormal!.remaining > 0
    : hasLegacySituation &&
      (!props.leaseId || !medLeaseLoading) &&
      canGenerateNotice(props.situation!);
  const unpaidMonths = useMemo(
    () =>
      usesMedLedger && ledgerFormal
        ? ledgerFormal.unpaidMonths
        : props.situation
          ? pickUnpaidMonths(props.situation)
          : [],
    [usesMedLedger, ledgerFormal, props.situation],
  );

  const synthRemaining =
    usesMedLedger && ledgerFormal
      ? ledgerFormal.remaining
      : props.situation
        ? props.situation.remaining
        : 0;
  const synthLateMonths =
    usesMedLedger && ledgerFormal
      ? ledgerFormal.unpaidMonths.filter((m) => m.status === "late").length
      : props.situation
        ? props.situation.lateMonths
        : 0;
  const synthPartialMonths =
    usesMedLedger && ledgerFormal
      ? ledgerFormal.unpaidMonths.filter((m) => m.status === "partial").length
      : props.situation
        ? props.situation.partialMonths
        : 0;

  const reload = async () => {
    setLoading(true);
    try {
      const list = await listTenantNotices(props.entityId, props.tenantId);
      setNotices(list);
    } catch (e: unknown) {
      // silent fail — non-critical UI
      if (import.meta.env.DEV) {
        console.warn("formal_notices load:", getErrorMessage(e));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.entityId, props.tenantId]);

  const handleGenerate = async () => {
    if (!allowed) return;
    setGenerating(true);
    try {
      // Get current user for created_by
      const { data: au } = await supabase.auth.getUser();
      const reference = buildNoticeReference(props.tenantName);
      const today = new Date().toISOString().slice(0, 10);

      // Pull recent reminders to include in the PDF
      const { data: reminders } = await supabase
        .from("reminder_logs")
        .select("created_at, level, channel, status")
        .eq("entity_id", props.entityId)
        .eq("tenant_id", props.tenantId)
        .order("created_at", { ascending: false })
        .limit(15);
      const reminderRows = (reminders ?? []) as unknown as ReminderRow[];

      // Build PDF
      const blob = generateFormalNoticePdf({
        reference,
        issuedOn: today,
        deadlineDate: deadline,
        entityName: props.entityName,
        entityAddress: props.entityAddress ?? null,
        entityPhone: props.entityPhone ?? null,
        entityEmail: props.entityEmail ?? null,
        entityCity: props.entityCity ?? null,
        tenantName: props.tenantName,
        tenantAddress: props.tenantAddress ?? null,
        tenantEmail: props.tenantEmail ?? null,
        tenantPhone: props.tenantPhone ?? null,
        propertyName: props.propertyName,
        propertyAddress: props.propertyAddress ?? null,
        leaseReference: props.leaseReference ?? null,
        leaseStartDate: props.leaseStartDate ?? null,
        rent: props.rent ?? null,
        charges: props.charges ?? null,
        housingAidEnabled: !!props.housingAidEnabled,
        housingAidPayee: props.housingAidPayee ?? null,
        unpaidMonths,
        totalDue: usesMedLedger && ledgerFormal ? ledgerFormal.totalDue : (props.situation?.totalDue ?? 0),
        totalPaid: usesMedLedger && ledgerFormal ? ledgerFormal.totalPaid : (props.situation?.totalPaid ?? 0),
        remaining: usesMedLedger && ledgerFormal ? ledgerFormal.remaining : (props.situation?.remaining ?? 0),
        currency: props.currency,
        remainingDebt: usesMedLedger && ledgerFormal ? ledgerFormal.remainingDebt : undefined,
        remainingCurrent: usesMedLedger && ledgerFormal ? ledgerFormal.remainingCurrent : undefined,
        ledgerTotals:
          usesMedLedger && ledgerFormal
            ? {
                remainingTotal: ledgerFormal.remaining,
                remainingCurrent: ledgerFormal.remainingCurrent,
                remainingDebt: ledgerFormal.remainingDebt,
                expectedTotal: ledgerFormal.totalDue,
                collectedTotal: ledgerFormal.totalPaid,
              }
            : undefined,
        reminders: reminderRows.map((r) => ({
          date: r.created_at,
          level: r.level,
          channel: r.channel,
          status: r.status,
        })),
      });

      // Persist DB row first (so we have an id to namespace storage)
      const created = await createFormalNotice({
        entity_id: props.entityId,
        tenant_id: props.tenantId,
        lease_id: props.leaseId,
        reference,
        amount_due: usesMedLedger && ledgerFormal ? ledgerFormal.remaining : (props.situation?.remaining ?? 0),
        currency: props.currency,
        deadline_date: deadline,
        internal_note: internalNote || null,
        created_by: au?.user?.id ?? null,
      });

      // Upload PDF and link
      const fileName = noticeFileName(props.tenantName);
      try {
        await uploadNoticePdf(props.entityId, created.id, blob, fileName);
      } catch (e: unknown) {
        // PDF upload is best-effort — DB row is still useful
        if (import.meta.env.DEV) {
          console.warn("PDF upload failed:", getErrorMessage(e));
        }
      }

      // Trigger immediate download
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);

      toast.success("Mise en demeure générée");
      setOpen(false);
      setInternalNote("");
      setDeadline(defaultDeadline(8));
      await reload();
    } catch (e: unknown) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setGenerating(false);
    }
  };

  const downloadNoticePdf = async (n: FormalNotice) => {
    if (!n.pdf_url) {
      toast.error("PDF indisponible");
      return;
    }
    try {
      const url = await getNoticeSignedUrl(n.pdf_url, 3600);
      window.open(url, "_blank", "noopener");
    } catch (e: unknown) {
      toast.error(getFriendlyErrorMessage(e));
    }
  };

  const sendByEmail = async (n: FormalNotice) => {
    if (!props.tenantEmail) {
      toast.error("Email du locataire manquant");
      return;
    }
    let pdfLink = "";
    if (n.pdf_url) {
      try {
        pdfLink = await getNoticeSignedUrl(n.pdf_url, SIGNED_URL_TTL_SHARE);
      } catch {
        pdfLink = "";
      }
    }
    const subject = encodeURIComponent(
      `Mise en demeure de payer — ${props.propertyName}`,
    );
    const body = encodeURIComponent(
      [
        `Bonjour ${props.tenantName},`,
        "",
        `Veuillez trouver ci-joint une mise en demeure relative aux loyers et charges impayés du logement ${props.propertyName}.`,
        "",
        `Montant restant dû : ${formatMoney(n.amount_due, props.currency)}`,
        `Date limite de régularisation : ${format(parseISO(n.deadline_date), "dd/MM/yyyy")}`,
        pdfLink ? `\nDocument : ${pdfLink}` : "",
        "",
        "Cordialement,",
        props.entityName,
      ].join("\n"),
    );
    window.location.href = `mailto:${props.tenantEmail}?subject=${subject}&body=${body}`;
    try {
      await markNoticeSent(n.id, "email");
      await reload();
    } catch {
      /* ignore */
    }
  };

  const sendByWhatsApp = async (n: FormalNotice) => {
    if (!props.tenantPhone) {
      toast.error("Téléphone du locataire manquant");
      return;
    }
    let pdfLink = "";
    if (n.pdf_url) {
      try {
        pdfLink = await getNoticeSignedUrl(n.pdf_url, SIGNED_URL_TTL_SHARE);
      } catch {
        pdfLink = "";
      }
    }
    const phone = props.tenantPhone.replace(/\D/g, "");
    const text = encodeURIComponent(
      [
        `Bonjour ${props.tenantName},`,
        "",
        `Veuillez trouver votre mise en demeure relative aux loyers impayés du logement ${props.propertyName}.`,
        `Montant restant dû : ${formatMoney(n.amount_due, props.currency)}`,
        `Date limite de régularisation : ${format(parseISO(n.deadline_date), "dd/MM/yyyy")}`,
        pdfLink ? `\nLien sécurisé : ${pdfLink}` : "",
        "",
        "Cordialement,",
        props.entityName,
      ].join("\n"),
    );
    window.open(`https://wa.me/${phone}?text=${text}`, "_blank", "noopener");
    try {
      await markNoticeSent(n.id, "whatsapp");
      await reload();
    } catch {
      /* ignore */
    }
  };

  const markAsSentManual = async (n: FormalNotice) => {
    try {
      await markNoticeSent(n.id, "manual");
      toast.success("Marquée comme envoyée");
      await reload();
    } catch (e: unknown) {
      toast.error(getFriendlyErrorMessage(e));
    }
  };

  const hasSent = notices.some((n) => n.status === "sent");

  return (
    <div className="card-surface space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ScrollText className="h-4 w-4 text-muted-foreground" />
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Mise en demeure
            </div>
            {hasSent && (
              <Badge className="border-0 bg-rose-100 text-rose-700">
                <ShieldAlert className="mr-1 h-3 w-3" />
                Mise en demeure envoyée
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Document officiel à générer en cas d'impayé persistant. À envoyer après plusieurs relances.
          </p>
        </div>
        <Button
          size="sm"
          variant={allowed ? "default" : "outline"}
          className="rounded-xl"
          disabled={!allowed}
          onClick={() => setOpen(true)}
          title={
            allowed
              ? "Générer une mise en demeure"
              : "Aucun impayé actif : génération désactivée"
          }
        >
          <FileText className="mr-1.5 h-3.5 w-3.5" />
          Générer mise en demeure
        </Button>
      </div>

      {/* History */}
      {loading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          Chargement de l'historique…
        </div>
      ) : notices.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          Aucune mise en demeure générée pour ce locataire.
        </div>
      ) : (
        <ul className="space-y-2">
          {notices.slice(0, 6).map((n) => (
            <li
              key={n.id}
              className="flex items-start justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {n.reference}
                  </span>
                  {n.status === "sent" ? (
                    <Badge className="border-0 bg-emerald-100 text-emerald-700">
                      <CheckCircle2 className="mr-1 h-3 w-3" />
                      Envoyée
                    </Badge>
                  ) : (
                    <Badge className="border-0 bg-amber-100 text-amber-700">
                      <AlertTriangle className="mr-1 h-3 w-3" />
                      Générée
                    </Badge>
                  )}
                </div>
                <div className="text-xs text-foreground">
                  {formatMoney(n.amount_due, n.currency as currency_code)} ·
                  Limite&nbsp;
                  {format(parseISO(n.deadline_date), "dd MMM yyyy", {
                    locale: frLocale,
                  })}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Émise le {format(parseISO(n.issued_on), "dd/MM/yyyy")}
                  {n.channel ? ` · ${n.channel}` : ""}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {n.pdf_url && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg"
                    onClick={() => downloadNoticePdf(n)}
                  >
                    <Download className="h-3.5 w-3.5" />
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="outline" className="h-8 rounded-lg">
                      <Send className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onClick={() => sendByEmail(n)}>
                      <Mail className="mr-2 h-4 w-4" />
                      Email
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => sendByWhatsApp(n)}>
                      <MessageCircle className="mr-2 h-4 w-4" />
                      WhatsApp
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => markAsSentManual(n)}>
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                      Marquer envoyée
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Generation dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Générer une mise en demeure</DialogTitle>
            <DialogDescription>
              Document généré à titre d'aide à la gestion locative. À adapter selon la législation applicable.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="font-semibold">Synthèse</div>
              <div className="mt-1 grid grid-cols-3 gap-2">
                <div>
                  <div className="text-[10px] uppercase text-amber-700">Reste dû</div>
                  <div className="font-mono font-semibold">
                    {formatMoney(synthRemaining, props.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-amber-700">Mois en retard</div>
                  <div className="font-mono font-semibold">{synthLateMonths}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-amber-700">Mois partiels</div>
                  <div className="font-mono font-semibold">{synthPartialMonths}</div>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="deadline">Date limite de régularisation</Label>
              <Input
                id="deadline"
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                Par défaut : 8 jours après émission.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="note">Note interne (facultatif)</Label>
              <Textarea
                id="note"
                rows={2}
                placeholder="Notes pour vos archives, non incluses dans le PDF"
                value={internalNote}
                onChange={(e) => setInternalNote(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={generating}>
              Annuler
            </Button>
            <Button onClick={handleGenerate} disabled={generating || !allowed}>
              {generating ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <FileText className="mr-1 h-4 w-4" />
              )}
              Confirmer & générer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
