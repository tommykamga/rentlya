// PDF generator for formal notice (mise en demeure).
// Sober, official-looking layout. Uses jsPDF (already in deps).

import { jsPDF } from "jspdf";
import type { currency_code } from "@/types/db";
import { formatMoneyPdf } from "./format";
import type { MonthRow } from "./tenant-situation";
import type { LedgerPdfTotals } from "./pdf";

export type FormalNoticePdfArgs = {
  reference: string;
  issuedOn: string; // YYYY-MM-DD
  deadlineDate: string; // YYYY-MM-DD

  // Bailleur
  entityName: string;
  entityAddress?: string | null;
  entityPhone?: string | null;
  entityEmail?: string | null;
  entityCity?: string | null;

  // Locataire
  tenantName: string;
  tenantAddress?: string | null;
  tenantEmail?: string | null;
  tenantPhone?: string | null;

  // Bail / lot
  propertyName: string;
  propertyAddress?: string | null;
  leaseReference?: string | null;
  leaseStartDate?: string | null;
  rent?: number | null;
  charges?: number | null;
  housingAidEnabled?: boolean;
  housingAidPayee?: "landlord" | "tenant" | null;

  // Situation
  unpaidMonths: MonthRow[];
  totalDue: number;
  totalPaid: number;
  remaining: number;
  currency: currency_code;

  // Champs ledger (optionnels, rétrocompatibles)
  remainingDebt?: number;
  remainingCurrent?: number;
  ledgerTotals?: LedgerPdfTotals;

  // Relances
  reminders?: { date: string; level: number; channel: string; status: string }[];
};

const fmtDate = (iso: string) => {
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
};

const MONTHS_FR = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];
const monthLabel = (iso: string) => {
  const d = new Date(iso + "T00:00:00");
  return `${MONTHS_FR[d.getMonth()]} ${d.getFullYear()}`;
};

const channelLabel = (c: string) => {
  if (c === "email") return "Email";
  if (c === "whatsapp") return "WhatsApp";
  if (c === "in_app") return "Notification";
  return c;
};

const statusLabel = (s: string) => {
  if (s === "sent") return "Envoyée";
  if (s === "failed") return "Échec";
  if (s === "skipped") return "Ignorée";
  return s;
};

export function generateFormalNoticePdf(a: FormalNoticePdfArgs): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const margin = 48;
  let y = margin;

  // Helper: ensure room or add a page
  const ensure = (need: number) => {
    if (y + need > H - margin) {
      doc.addPage();
      y = margin;
    }
  };

  // ── Reference (top right) ──
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Réf. ${a.reference}`, W - margin, margin - 16, { align: "right" });

  // ── Bailleur block (top left) ──
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text(a.entityName, margin, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  if (a.entityAddress) { y += 12; doc.text(a.entityAddress, margin, y); }
  if (a.entityCity) { y += 12; doc.text(a.entityCity, margin, y); }
  if (a.entityPhone) { y += 12; doc.text(`Tél : ${a.entityPhone}`, margin, y); }
  if (a.entityEmail) { y += 12; doc.text(`Email : ${a.entityEmail}`, margin, y); }

  // ── Tenant block (right column) ──
  let yRight = margin;
  const rightX = W - margin - 200;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("Destinataire", rightX, yRight);
  yRight += 13;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(a.tenantName, rightX, yRight);
  doc.setFontSize(9);
  if (a.tenantAddress) { yRight += 12; doc.text(a.tenantAddress, rightX, yRight); }
  if (a.tenantEmail) { yRight += 12; doc.text(a.tenantEmail, rightX, yRight); }
  if (a.tenantPhone) { yRight += 12; doc.text(a.tenantPhone, rightX, yRight); }

  y = Math.max(y, yRight) + 22;

  // ── City + date (right aligned) ──
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const cityDate = `${a.entityCity ? a.entityCity + ", le " : "Le "}${fmtDate(a.issuedOn)}`;
  doc.text(cityDate, W - margin, y, { align: "right" });
  y += 30;

  // ── Title ──
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("MISE EN DEMEURE DE PAYER", W / 2, y, { align: "center" });
  y += 16;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text("Loyers et charges impayés", W / 2, y, { align: "center" });
  doc.setTextColor(15, 23, 42);
  y += 22;

  // ── Salutation ──
  doc.setFontSize(10);
  doc.text(`Madame, Monsieur ${a.tenantName},`, margin, y);
  y += 18;

  // ── Body intro ──
  const introLines = doc.splitTextToSize(
    `Sauf erreur de notre part, votre situation locative présente à ce jour un solde impayé de ${formatMoneyPdf(a.remaining, a.currency)} au titre du logement situé à ${a.propertyAddress || a.propertyName}.`,
    W - margin * 2,
  );
  doc.text(introLines, margin, y);
  y += introLines.length * 13 + 6;

  // ── Lease info (compact line) ──
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const leaseBits: string[] = [];
  if (a.leaseReference) leaseBits.push(`Bail : ${a.leaseReference}`);
  if (a.leaseStartDate) leaseBits.push(`Début : ${fmtDate(a.leaseStartDate)}`);
  if (a.rent != null) leaseBits.push(`Loyer : ${formatMoneyPdf(a.rent, a.currency)}`);
  if (a.charges != null && a.charges > 0) leaseBits.push(`Charges : ${formatMoneyPdf(a.charges, a.currency)}`);
  if (leaseBits.length > 0) {
    doc.text(leaseBits.join("  •  "), margin, y);
    y += 14;
  }
  doc.setTextColor(15, 23, 42);
  y += 6;

  // ── Detail table ──
  ensure(40);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Détail des sommes dues", margin, y);
  y += 8;

  const showAid = !!a.housingAidEnabled;
  const tableW = W - margin * 2;
  const cols = showAid
    ? [
        { label: "Mois", w: 110, align: "left" as const },
        { label: "Loyer", w: 90, align: "right" as const },
        { label: "Aide", w: 80, align: "right" as const },
        { label: "Payé", w: 90, align: "right" as const },
        { label: "Reste dû", w: 90, align: "right" as const },
        { label: "Statut", w: tableW - 460, align: "left" as const },
      ]
    : [
        { label: "Mois", w: 130, align: "left" as const },
        { label: "Loyer + charges", w: 120, align: "right" as const },
        { label: "Payé", w: 100, align: "right" as const },
        { label: "Reste dû", w: 110, align: "right" as const },
        { label: "Statut", w: tableW - 460, align: "left" as const },
      ];
  const xs: number[] = [];
  let cx = margin;
  for (const c of cols) { xs.push(cx); cx += c.w; }

  // header row
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, tableW, 22, "F");
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  cols.forEach((c, i) => {
    const tx = c.align === "right" ? xs[i] + c.w - 4 : xs[i] + 4;
    doc.text(c.label, tx, y + 14, { align: c.align });
  });
  y += 22;
  doc.setFont("helvetica", "normal");

  // body rows
  doc.setFontSize(9);
  a.unpaidMonths.forEach((m, idx) => {
    ensure(20);
    if (idx % 2 === 1) {
      doc.setFillColor(249, 250, 251);
      doc.rect(margin, y, tableW, 18, "F");
    }
    doc.setTextColor(30, 41, 59);
    const monthCell = monthLabel(m.periodStart);
    doc.text(monthCell, xs[0] + 4, y + 13);
    if (showAid) {
      doc.text(formatMoneyPdf(m.due, a.currency), xs[1] + cols[1].w - 4, y + 13, { align: "right" });
      doc.text(m.aid > 0 ? formatMoneyPdf(m.aid, a.currency) : "—", xs[2] + cols[2].w - 4, y + 13, { align: "right" });
      doc.text(formatMoneyPdf(m.paidTenant, a.currency), xs[3] + cols[3].w - 4, y + 13, { align: "right" });
      doc.setTextColor(220, 38, 38);
      doc.text(formatMoneyPdf(m.remaining, a.currency), xs[4] + cols[4].w - 4, y + 13, { align: "right" });
      doc.setTextColor(30, 41, 59);
      doc.text(m.status === "late" ? "En retard" : "Partiel", xs[5] + 4, y + 13);
    } else {
      doc.text(formatMoneyPdf(m.due, a.currency), xs[1] + cols[1].w - 4, y + 13, { align: "right" });
      doc.text(formatMoneyPdf(m.paid, a.currency), xs[2] + cols[2].w - 4, y + 13, { align: "right" });
      doc.setTextColor(220, 38, 38);
      doc.text(formatMoneyPdf(m.remaining, a.currency), xs[3] + cols[3].w - 4, y + 13, { align: "right" });
      doc.setTextColor(30, 41, 59);
      doc.text(m.status === "late" ? "En retard" : "Partiel", xs[4] + 4, y + 13);
    }
    y += 18;
  });

  // totals row
  ensure(28);
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, margin + tableW, y);
  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Total dû", margin + 4, y + 12);
  doc.text(formatMoneyPdf(a.totalDue, a.currency), margin + tableW - 4, y + 12, { align: "right" });
  y += 18;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text("Total payé", margin + 4, y + 12);
  doc.text(formatMoneyPdf(a.totalPaid, a.currency), margin + tableW - 4, y + 12, { align: "right" });
  y += 16;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Reste dû", margin + 4, y + 12);
  doc.setTextColor(220, 38, 38);
  doc.text(formatMoneyPdf(a.remaining, a.currency), margin + tableW - 4, y + 12, { align: "right" });
  doc.setTextColor(15, 23, 42);
  y += 22;

  // Ledger-only: dette distinguée si disponible (sans déduire d'aide attendue)
  const remainingDebt = a.ledgerTotals?.remainingDebt ?? a.remainingDebt;
  if (typeof remainingDebt === "number" && remainingDebt > 0) {
    ensure(18);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Dont dette (dans le reste dû) : ${formatMoneyPdf(remainingDebt, a.currency)}`,
      margin + 4,
      y,
    );
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "normal");
    y += 16;
  }

  // Aid note
  if (a.housingAidEnabled && a.housingAidPayee === "tenant") {
    ensure(28);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const note = doc.splitTextToSize(
      "Aide au logement versée au locataire : non comptabilisée comme paiement reçu par le bailleur.",
      W - margin * 2,
    );
    doc.text(note, margin, y);
    y += note.length * 11 + 6;
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "normal");
  }

  // ── Demand text ──
  ensure(60);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const demand = doc.splitTextToSize(
    `Nous vous demandons de bien vouloir régulariser cette situation au plus tard le ${fmtDate(a.deadlineDate)}.`,
    W - margin * 2,
  );
  doc.text(demand, margin, y);
  y += demand.length * 13 + 6;

  const consequence = doc.splitTextToSize(
    "À défaut de régularisation dans ce délai, le bailleur se réserve la possibilité d'engager toutes les démarches prévues par le bail et par la réglementation applicable.",
    W - margin * 2,
  );
  doc.text(consequence, margin, y);
  y += consequence.length * 13 + 16;

  // ── Reminder history (optional) ──
  if (a.reminders && a.reminders.length > 0) {
    ensure(40 + a.reminders.length * 12);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("Historique des relances envoyées", margin, y);
    y += 12;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    a.reminders.slice(0, 8).forEach((r) => {
      doc.text(
        `• ${fmtDate(r.date.slice(0, 10))} — Niveau ${r.level} — ${channelLabel(r.channel)} — ${statusLabel(r.status)}`,
        margin,
        y,
      );
      y += 11;
    });
    doc.setTextColor(15, 23, 42);
    y += 8;
  }

  // ── Closing ──
  ensure(70);
  y += 6;
  doc.setFontSize(10);
  doc.text(
    `Fait à ${a.entityCity || "—"}, le ${fmtDate(a.issuedOn)}.`,
    margin,
    y,
  );
  y += 30;
  doc.setFont("helvetica", "bold");
  doc.text(a.entityName, margin, y);
  doc.setFont("helvetica", "normal");

  // ── Footer disclaimer ──
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  const footer = "Document généré à titre d'aide à la gestion locative. À adapter selon la législation applicable.";
  doc.text(footer, W / 2, H - 20, { align: "center" });

  return doc.output("blob");
}
