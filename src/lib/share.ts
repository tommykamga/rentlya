// Helpers to build email (mailto) and WhatsApp (wa.me) share URLs for receipts.
import { format, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import { formatMoneyPdf } from "./format";
import type { currency_code, receipt_type } from "@/types/db";

export type ShareReceiptArgs = {
  type: receipt_type;
  isPartial: boolean;
  isFullyPaid: boolean;
  tenantName: string;
  tenantEmail?: string | null;
  tenantPhone?: string | null;
  entityName: string;
  propertyName?: string | null;
  periodStart: string;
  periodEnd: string;
  amount: number;
  paid: number;
  remaining: number;
  currency: currency_code;
  pdfUrl?: string | null;
};

function periodLabel(start: string): string {
  return format(parseISO(start), "MMMM yyyy", { locale: fr });
}

function docLabel(a: ShareReceiptArgs): string {
  if (a.type === "notice") return "avis d'échéance";
  if (a.isFullyPaid) return "quittance de loyer";
  if (a.isPartial) return "reçu de paiement partiel";
  return "avis d'échéance";
}

export function buildEmailSubject(a: ShareReceiptArgs): string {
  const noun = docLabel(a);
  const cap = noun.charAt(0).toUpperCase() + noun.slice(1);
  return `${cap} — ${periodLabel(a.periodStart)}`;
}

export function buildEmailBody(a: ShareReceiptArgs): string {
  const ps = format(parseISO(a.periodStart), "dd/MM/yyyy", { locale: fr });
  const pe = format(parseISO(a.periodEnd), "dd/MM/yyyy", { locale: fr });
  const lines = [
    `Bonjour ${a.tenantName},`,
    "",
    `Veuillez trouver votre ${docLabel(a)} pour la période du ${ps} au ${pe}.`,
    "",
    `Montant dû : ${formatMoneyPdf(a.amount, a.currency)}`,
    `Montant payé : ${formatMoneyPdf(a.paid, a.currency)}`,
    `Reste dû : ${formatMoneyPdf(a.remaining, a.currency)}`,
  ];
  if (a.pdfUrl) {
    lines.push("", `Document : ${a.pdfUrl}`);
  }
  lines.push("", "Cordialement,", a.entityName);
  return lines.join("\n");
}

export function buildMailtoUrl(a: ShareReceiptArgs): string | null {
  if (!a.tenantEmail) return null;
  const subject = encodeURIComponent(buildEmailSubject(a));
  const body = encodeURIComponent(buildEmailBody(a));
  return `mailto:${a.tenantEmail}?subject=${subject}&body=${body}`;
}

/** Strip everything but digits, keep leading + if present. */
function normalizePhoneIntl(phone: string): string {
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  // wa.me requires no '+' and no spaces
  if (hasPlus) return digits;
  // If the user stored a Cameroon local number (e.g. 6XXXXXXXX), prefix 237.
  if (digits.length === 9 && digits.startsWith("6")) return `237${digits}`;
  return digits;
}

export function buildWhatsAppUrl(a: ShareReceiptArgs): string | null {
  if (!a.tenantPhone) return null;
  const phone = normalizePhoneIntl(a.tenantPhone);
  if (!phone) return null;
  const body = buildEmailBody(a);
  return `https://wa.me/${phone}?text=${encodeURIComponent(body)}`;
}
