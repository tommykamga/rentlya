import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "@/contexts/I18nContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { ChevronDown, Download, FileDown, Loader2, Mail, Printer, Send } from "lucide-react";
import { toast } from "sonner";
import { formatMoney } from "@/lib/format";
import {
  buildMonthlyStatement,
  type MonthlyStatementRow,
  type MonthlyStatementStatus,
} from "@/lib/tenant-statement-monthly";
import type { LeaseInput, PaymentInput } from "@/lib/tenant-situation";
import {
  generateMonthlyStatementPdf,
  buildMonthlyStatementCsv,
  monthlyStatementFileName,
} from "@/lib/tenant-statement-monthly-pdf";
import { fetchTenantPlans, type RepaymentPlan, type RepaymentAllocation } from "@/lib/repayment-plans";
import type { currency_code } from "@/types/db";

type Props = {
  entityId: string;
  entityName: string;
  tenantId: string;
  tenantName: string;
  tenantEmail?: string | null;
  propertyName?: string | null;
  currency: currency_code;
  /** preloaded data from parent to avoid double-fetching */
  leases: LeaseInput[];
  payments: PaymentInput[];
  /** receipts kept in props for backwards-compat with parent — not used in the simplified view */
  receipts?: { id: string; type: "receipt" | "notice"; period_start: string; issued_on: string; number: string | null; amount: number }[];
};

function errorMessage(e: unknown): string | null {
  if (!e || typeof e !== "object") return null;
  if (!("message" in e)) return null;
  const msg = (e as { message?: unknown }).message;
  return typeof msg === "string" ? msg : null;
}

const STATUS_TONE: Record<MonthlyStatementStatus, string> = {
  paid: "bg-emerald-100 text-emerald-700",
  partial: "bg-amber-100 text-amber-700",
  late: "bg-rose-100 text-rose-700",
  upcoming: "bg-muted text-muted-foreground",
  advance: "bg-sky-100 text-sky-700",
};
const STATUS_LABEL: Record<MonthlyStatementStatus, string> = {
  paid: "Payé",
  partial: "Partiel",
  late: "En retard",
  upcoming: "À venir",
  advance: "En avance",
};

export default function TenantStatement(props: Props) {
  const { t } = useTranslation();
  const [from, setFrom] = useState<string>("");
  const [to, setTo] = useState<string>("");
  const [exporting, setExporting] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [plans, setPlans] = useState<RepaymentPlan[]>([]);
  const [allocations, setAllocations] = useState<RepaymentAllocation[]>([]);

  // Sprint 3 — load tenant repayment plans + allocations (no-op if none).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { plans: p, allocations: a } = await fetchTenantPlans(props.entityId, props.tenantId);
        if (!cancelled) {
          setPlans(p);
          setAllocations(a);
        }
      } catch {
        if (!cancelled) {
          setPlans([]);
          setAllocations([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [props.entityId, props.tenantId]);

  const summary = useMemo(() => {
    return buildMonthlyStatement({
      leases: props.leases,
      payments: props.payments,
      plans,
      allocations,
      from: from || null,
      to: to || null,
    });
  }, [props.leases, props.payments, plans, allocations, from, to]);

  const monthsWithPayments = useMemo(
    () => summary.rows.filter((r) => r.payments.length > 0),
    [summary.rows],
  );

  const downloadPdf = () => {
    setExporting(true);
    try {
      const blob = generateMonthlyStatementPdf({
        entityName: props.entityName,
        tenantName: props.tenantName,
        propertyName: props.propertyName,
        periodFrom: from || null,
        periodTo: to || null,
        currency: props.currency,
        summary,
        includeDetails: showDetails && monthsWithPayments.length > 0,
      });
      const fname = monthlyStatementFileName({ tenantName: props.tenantName, from, to });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fname;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("PDF généré");
    } catch (e: unknown) {
      toast.error(errorMessage(e) ?? "Erreur PDF");
    } finally {
      setExporting(false);
    }
  };

  const downloadCsv = () => {
    try {
      const blob = buildMonthlyStatementCsv({
        entityName: props.entityName,
        tenantName: props.tenantName,
        propertyName: props.propertyName,
        periodFrom: from || null,
        periodTo: to || null,
        currency: props.currency,
        summary,
      });
      const fname = monthlyStatementFileName({
        tenantName: props.tenantName,
        from,
        to,
      }).replace(/\.pdf$/, ".csv");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fname;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("CSV exporté");
    } catch (e: unknown) {
      toast.error(errorMessage(e) ?? "Erreur CSV");
    }
  };

  const sendEmail = () => {
    if (!props.tenantEmail) {
      toast.error("Aucun email locataire");
      return;
    }
    const subject = encodeURIComponent(`Relevé locataire — ${props.tenantName}`);
    const periodLine =
      from || to ? `Période : ${from || "—"} → ${to || "—"}\n` : "";
    const body = encodeURIComponent(
      `Bonjour ${props.tenantName},\n\n` +
        `Veuillez trouver ci-dessous le récapitulatif de votre situation.\n` +
        periodLine +
        `Total dû : ${formatMoney(summary.totalRent, props.currency)}\n` +
        `Total payé : ${formatMoney(summary.totalPaid, props.currency)}\n` +
        `Reste dû : ${formatMoney(summary.totalRemaining, props.currency)}\n\n` +
        `Cordialement,\n${props.entityName}`,
    );
    window.location.href = `mailto:${props.tenantEmail}?subject=${subject}&body=${body}`;
  };

  const printStatement = () => window.print();

  const advance = summary.finalBalance < 0 ? -summary.finalBalance : 0;

  return (
    <div className="space-y-4">
      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard
          label="Total dû"
          value={formatMoney(summary.totalRent, props.currency)}
          tone="default"
        />
        <KpiCard
          label="Total payé"
          value={formatMoney(summary.totalPaid, props.currency)}
          tone="positive"
        />
        <KpiCard
          label="Reste dû"
          value={formatMoney(summary.totalRemaining, props.currency)}
          tone={summary.totalRemaining > 0 ? "negative" : "positive"}
        />
        <KpiCard
          label="Avance"
          value={formatMoney(advance, props.currency)}
          tone={advance > 0 ? "positive" : "muted"}
        />
      </div>

      {/* Toolbar */}
      <div className="card-surface space-y-3 p-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Du</Label>
            <Input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-9 w-40"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Au</Label>
            <Input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-9 w-40"
            />
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              className="rounded-xl"
              onClick={downloadPdf}
              disabled={exporting}
            >
              {exporting ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-1 h-4 w-4" />
              )}
              PDF
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-xl"
              onClick={downloadCsv}
            >
              <FileDown className="mr-1 h-4 w-4" />
              CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-xl"
              onClick={printStatement}
            >
              <Printer className="mr-1 h-4 w-4" />
              Imprimer
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" className="rounded-xl">
                  <Send className="mr-1 h-4 w-4" />
                  Envoyer
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={sendEmail}>
                  <Mail className="mr-2 h-4 w-4" />
                  Email
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {/* Statement table — one row per month */}
      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Mois</th>
                <th className="px-4 py-3 text-right font-semibold">Loyer</th>
                <th className="px-4 py-3 text-right font-semibold">Paiement</th>
                <th className="px-4 py-3 text-right font-semibold">Reste</th>
                <th className="px-4 py-3 text-center font-semibold">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {summary.rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-muted-foreground">
                    Aucun mois sur la période sélectionnée.
                  </td>
                </tr>
              ) : (
                summary.rows.map((r) => (
                  <MonthRow key={r.periodStart} r={r} currency={props.currency} />
                ))
              )}
            </tbody>
            {summary.rows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-foreground/20 bg-muted/30 font-semibold">
                  <td className="px-4 py-3">Total</td>
                  <td className="px-4 py-3 text-right font-mono">
                    {formatMoney(summary.totalRent, props.currency)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-600">
                    {formatMoney(summary.totalPaid, props.currency)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono ${
                      summary.totalRemaining > 0 ? "text-rose-600" : "text-emerald-600"
                    }`}
                  >
                    {formatMoney(summary.totalRemaining, props.currency)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Optional payment details (premium) */}
      {monthsWithPayments.length > 0 && (
        <Collapsible open={showDetails} onOpenChange={setShowDetails}>
          <div className="card-surface p-3">
            <CollapsibleTrigger asChild>
              <button className="flex w-full items-center justify-between text-sm font-semibold">
                <span>Détail des paiements</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${showDetails ? "rotate-180" : ""}`}
                />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-3">
              <div className="space-y-3">
                {monthsWithPayments.map((r) => (
                  <div key={r.periodStart} className="text-sm">
                    <div className="font-medium">{r.label} :</div>
                    <ul className="mt-1 space-y-0.5 pl-4 text-muted-foreground">
                      {r.payments.map((p, i) => (
                        <li key={i}>
                          • {formatDateFr(p.date)} : {formatMoney(p.amount, props.currency)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </CollapsibleContent>
          </div>
        </Collapsible>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "default" | "positive" | "negative" | "muted";
}) {
  const toneClass =
    tone === "positive"
      ? "text-emerald-600"
      : tone === "negative"
        ? "text-rose-600"
        : tone === "muted"
          ? "text-muted-foreground"
          : "text-foreground";
  return (
    <div className="card-surface p-4">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-1 text-xl font-bold ${toneClass}`}>{value}</div>
    </div>
  );
}

function MonthRow({ r, currency }: { r: MonthlyStatementRow; currency: currency_code }) {
  return (
    <tr className="hover:bg-muted/30">
      <td className="whitespace-nowrap px-4 py-3 font-medium">{r.label}</td>
      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-sm">
        {formatMoney(r.rent, currency)}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-sm text-emerald-600">
        {r.paid > 0 ? (
          formatMoney(r.paid, currency)
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td
        className={`whitespace-nowrap px-4 py-3 text-right font-mono text-sm font-semibold ${
          r.remaining > 0 ? "text-rose-600" : "text-emerald-600"
        }`}
      >
        {formatMoney(r.remaining, currency)}
      </td>
      <td className="px-4 py-3 text-center">
        <Badge className={`border-0 ${STATUS_TONE[r.status]}`}>{STATUS_LABEL[r.status]}</Badge>
      </td>
    </tr>
  );
}

function formatDateFr(iso: string) {
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}
