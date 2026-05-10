// PDF generator for "Avis d'échéance" (payment notice).
//
// Distinct from generateReceiptPdf because it must list past unpaid months
// AND the upcoming month + a clear "Total à régler".

import jsPDF from "jspdf";
import { format, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import { formatMoneyPdf } from "./format";
import type { currency_code } from "@/types/db";
import type { NoticeBreakdown } from "./payment-notices";
import type { LedgerPdfMonth } from "./pdf";

export type NoticePdfArgs = {
  number: string;
  entityName: string;
  entityAddress?: string | null;
  entityCity?: string | null;
  entityPhone?: string | null;
  entityEmail?: string | null;

  tenantName: string;
  tenantAddress?: string | null;
  tenantEmail?: string | null;
  tenantPhone?: string | null;

  propertyName: string;
  propertyAddress?: string | null;

  periodStart: string; // YYYY-MM-01 of upcoming month
  periodEnd: string;
  issuedOn: string; // ISO date
  dueDate: string;  // ISO date
  currency: currency_code;
  total: number;

  breakdown: NoticeBreakdown;
  customMessage?: string | null;
};

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

type UpcomingLedgerLegacyFields = Partial<{
  debt: number;
  total_due: number;
  aid_received: number;
  total_paid: number;
  remaining: number;
  remaining_debt: number;
}>;

function fileSafe(s: string, max = 32): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, max);
}

export function noticePdfFileName(args: {
  tenantName: string;
  periodStart: string;
}): string {
  const d = new Date(args.periodStart);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yy = d.getFullYear();
  const last = (args.tenantName || "").trim().split(/\s+/).slice(-1)[0]?.toUpperCase() ?? "";
  return `Avis-Echeance_${fileSafe(last)}_${mm}-${yy}.pdf`;
}

export function generateNoticePdf(a: NoticePdfArgs): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48;

  const ACCENT: [number, number, number] = [37, 99, 235];
  const INK: [number, number, number] = [17, 24, 39];
  const SUBTLE: [number, number, number] = [107, 114, 128];
  const BORDER: [number, number, number] = [229, 231, 235];
  const SOFT_BG: [number, number, number] = [249, 250, 251];
  const DANGER: [number, number, number] = [185, 28, 28];

  const setColor = (rgb: [number, number, number]) => doc.setTextColor(rgb[0], rgb[1], rgb[2]);
  const setFill = (rgb: [number, number, number]) => doc.setFillColor(rgb[0], rgb[1], rgb[2]);
  const setDraw = (rgb: [number, number, number]) => doc.setDrawColor(rgb[0], rgb[1], rgb[2]);

  // Top accent bar
  setFill(ACCENT);
  doc.rect(0, 0, W, 4, "F");

  let y = M + 8;

  // Header — issuer
  setColor(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(a.entityName.toUpperCase(), M, y);

  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  let yL = y + 14;
  if (a.entityAddress) { doc.text(a.entityAddress, M, yL, { maxWidth: W / 2 - M }); yL += 12; }
  if (a.entityPhone) { doc.text(`Tél. ${a.entityPhone}`, M, yL); yL += 12; }
  if (a.entityEmail) { doc.text(a.entityEmail, M, yL); yL += 12; }

  setColor(INK);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const issued = format(parseISO(a.issuedOn), "dd/MM/yyyy", { locale: fr });
  const cityDate = a.entityCity ? `${a.entityCity.toUpperCase()}, le ${issued}` : `Le ${issued}`;
  doc.text(cityDate, W - M, y, { align: "right" });

  y = Math.max(yL, y + 60);

  // Tenant block
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text("LOCATAIRE", M, y);
  y += 14;
  setColor(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(a.tenantName, M, y);
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  if (a.tenantAddress) { y += 14; doc.text(a.tenantAddress, M, y, { maxWidth: W - M * 2 }); }
  const tc = [a.tenantEmail, a.tenantPhone].filter(Boolean).join(" • ");
  if (tc) { y += 12; doc.text(tc, M, y); }

  y += 36;

  // Title
  setColor(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("AVIS D'ÉCHÉANCE", W / 2, y, { align: "center" });
  y += 18;
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Loyer à régler pour ${a.breakdown.upcoming.label}`, W / 2, y, { align: "center" });

  // Reference
  y += 16;
  setColor(ACCENT);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text(`Réf. ${a.number}`, W / 2, y, { align: "center" });

  y += 18;
  setDraw(BORDER);
  doc.setLineWidth(0.5);
  doc.line(M, y, W - M, y);
  y += 18;

  // Lot info
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text("LOGEMENT CONCERNÉ", M, y);
  y += 14;
  setColor(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(a.propertyName || "—", M, y);
  if (a.propertyAddress) {
    y += 13;
    setColor(SUBTLE);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.text(a.propertyAddress, M, y, { maxWidth: W - M * 2 });
  }
  y += 22;

  // Intro
  setColor(INK);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const intro = `Madame, Monsieur ${a.tenantName.split(/\s+/).slice(-1)[0] ?? ""},\n\nVeuillez trouver ci-dessous le détail des sommes dues au titre du logement mentionné ci-dessus. Nous vous remercions de bien vouloir procéder à leur règlement avant la date d'échéance indiquée.`;
  doc.text(intro, M, y, { maxWidth: W - M * 2, lineHeightFactor: 1.45 });
  y += Math.ceil(doc.getTextDimensions(intro, { maxWidth: W - M * 2 }).h) + 10;

  // ==== TABLE — DÉTAIL DES SOMMES DUES ====
  setColor(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("DÉTAIL DES SOMMES DUES", M, y);
  y += 14;

  const tableX = M;
  const tableW = W - M * 2;
  const rowH = 22;

  // Table header
  setFill(SOFT_BG);
  doc.rect(tableX, y, tableW, rowH, "F");
  setColor(SUBTLE);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("PÉRIODE", tableX + 12, y + 14);
  doc.text("MONTANT", tableX + tableW - 12, y + 14, { align: "right" });
  setDraw(BORDER);
  doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
  y += rowH;

  // Arrears section
  if (a.breakdown.arrears.length > 0) {
    setColor(DANGER);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.text("Mois antérieurs dus", tableX + 12, y + 14);
    setDraw(BORDER);
    doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
    y += rowH;

    for (const ar of a.breakdown.arrears) {
      // Page break safety
      if (y > H - 200) {
        doc.addPage();
        y = M;
      }
      setColor(INK);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      const cap = ar.label.charAt(0).toUpperCase() + ar.label.slice(1);
      doc.text(cap, tableX + 18, y + 14);
      doc.text(formatMoneyPdf(ar.remaining, a.currency), tableX + tableW - 12, y + 14, { align: "right" });
      setDraw(BORDER);
      doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
      y += rowH;
    }
  }

  // Upcoming section
  setColor(ACCENT);
  doc.setFont("helvetica", "italic");
  doc.setFontSize(9);
  doc.text("Mois à venir", tableX + 12, y + 14);
  setDraw(BORDER);
  doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
  y += rowH;

  const up = a.breakdown.upcoming;
  const upLabel = up.label.charAt(0).toUpperCase() + up.label.slice(1);
  const upx = up as typeof up & UpcomingLedgerLegacyFields & { ledgerMonth?: LedgerPdfMonth };
  const lm = upx.ledgerMonth;

  // Priority:
  // 1) upcoming.ledgerMonth (preferred)
  // 2) legacy ledger fields (buildNoticeBreakdown)
  // 3) historical fallback: up.net (no debt/aids split)
  const expectedDebt = n(lm?.expectedDebt ?? upx.debt ?? 0);
  const expectedTotal = n(lm?.expectedTotal ?? upx.total_due ?? up.net);
  const aidExpected = n(lm?.aidExpected ?? up.aid ?? 0);
  const aidReceived = n(lm?.aidReceived ?? upx.aid_received ?? 0);
  const collectedTotal = n(lm?.collectedTotal ?? upx.total_paid ?? 0);
  const remainingTotal = n(lm?.remainingTotal ?? upx.remaining ?? 0);
  const remainingDebt = n(lm?.remainingDebt ?? upx.remaining_debt ?? 0);

  // Ledger doctrine: never deduct expected aid from due.
  setColor(INK);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`${upLabel} — Loyer`, tableX + 18, y + 14);
  doc.text(formatMoneyPdf(up.rent, a.currency), tableX + tableW - 12, y + 14, { align: "right" });
  doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
  y += rowH;

  if (up.charges > 0) {
    doc.text(`${upLabel} — Charges`, tableX + 18, y + 14);
    doc.text(formatMoneyPdf(up.charges, a.currency), tableX + tableW - 12, y + 14, { align: "right" });
    doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
    y += rowH;
  }

  if (expectedDebt > 0) {
    doc.text(`${upLabel} — Dette bundlée`, tableX + 18, y + 14);
    doc.text(formatMoneyPdf(expectedDebt, a.currency), tableX + tableW - 12, y + 14, { align: "right" });
    doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
    y += rowH;
  }

  doc.setFont("helvetica", "bold");
  doc.text(`${upLabel} — Total dû`, tableX + 18, y + 14);
  doc.text(formatMoneyPdf(expectedTotal, a.currency), tableX + tableW - 12, y + 14, { align: "right" });
  doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
  y += rowH;
  doc.setFont("helvetica", "normal");

  if (aidExpected > 0) {
    setColor(SUBTLE);
    doc.text(`${upLabel} — Aide attendue (info)`, tableX + 18, y + 14);
    doc.text(formatMoneyPdf(aidExpected, a.currency), tableX + tableW - 12, y + 14, { align: "right" });
    setColor(INK);
    doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
    y += rowH;
  }

  if (aidReceived > 0) {
    doc.text(`${upLabel} — Aide encaissée`, tableX + 18, y + 14);
    doc.text(formatMoneyPdf(aidReceived, a.currency), tableX + tableW - 12, y + 14, { align: "right" });
    doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
    y += rowH;
  }

  if (collectedTotal > 0) {
    doc.text(`${upLabel} — Déjà encaissé`, tableX + 18, y + 14);
    doc.text(formatMoneyPdf(collectedTotal, a.currency), tableX + tableW - 12, y + 14, { align: "right" });
    doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
    y += rowH;
  }

  if (remainingTotal > 0) {
    setColor(DANGER);
    doc.setFont("helvetica", "bold");
    doc.text(`${upLabel} — Reste à payer`, tableX + 18, y + 14);
    doc.text(formatMoneyPdf(remainingTotal, a.currency), tableX + tableW - 12, y + 14, { align: "right" });
    setColor(INK);
    doc.setFont("helvetica", "normal");
    doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
    y += rowH;
  }

  if (remainingDebt > 0) {
    setColor(SUBTLE);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.text(
      `Reste dette (dans le total) : ${formatMoneyPdf(remainingDebt, a.currency)}`,
      tableX + 18,
      y + 14,
    );
    setColor(INK);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    y += rowH;
  }

  // TOTAL row
  setFill([254, 242, 242]);
  doc.rect(tableX, y, tableW, rowH + 6, "F");
  setColor(DANGER);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("TOTAL À RÉGLER", tableX + 12, y + 17);
  doc.text(formatMoneyPdf(a.total, a.currency), tableX + tableW - 12, y + 17, { align: "right" });
  y += rowH + 14;

  // Aid-to-tenant note
  if (up.aid > 0 && up.aid_payee !== "landlord") {
    setColor(SUBTLE);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    const m = "Aide au logement versée au locataire, non déduite du montant à régler.";
    doc.text(m, M, y, { maxWidth: W - M * 2, lineHeightFactor: 1.4 });
    y += Math.ceil(doc.getTextDimensions(m, { maxWidth: W - M * 2 }).h) + 8;
  }

  // Due date highlight
  setColor(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  const dueLabel = format(parseISO(a.dueDate), "dd MMMM yyyy", { locale: fr });
  doc.text(`Date limite de paiement : ${dueLabel}`, M, y);
  y += 18;

  // Custom message
  if (a.customMessage && a.customMessage.trim()) {
    setColor(INK);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9.5);
    doc.text(a.customMessage.trim(), M, y, { maxWidth: W - M * 2, lineHeightFactor: 1.4 });
    y += Math.ceil(doc.getTextDimensions(a.customMessage.trim(), { maxWidth: W - M * 2 }).h) + 10;
  }

  // Mandatory mention
  if (y > H - 80) { doc.addPage(); y = M; }
  setDraw(BORDER);
  doc.line(M, y, W - M, y);
  y += 14;
  setColor(SUBTLE);
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8.5);
  doc.text(
    "Ce document est un avis d'échéance et ne constitue pas une quittance de loyer.",
    M,
    y,
    { maxWidth: W - M * 2 },
  );

  // Footer
  const footerY = H - 36;
  setDraw(BORDER);
  doc.line(M, footerY - 12, W - M, footerY - 12);
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text("Généré par RENTLYA", M, footerY);
  doc.text(`Réf. ${a.number}`, W / 2, footerY, { align: "center" });
  doc.text(`Émis le ${issued}`, W - M, footerY, { align: "right" });

  return doc.output("blob");
}
