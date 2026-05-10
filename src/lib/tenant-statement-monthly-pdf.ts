// Simplified monthly statement PDF — one row per month.

import { jsPDF } from "jspdf";
import type { currency_code } from "@/types/db";
import { formatMoneyPdf } from "./format";
import type { MonthlyStatementSummary, MonthlyStatementStatus } from "./tenant-statement-monthly";

export type MonthlyStatementPdfArgs = {
  entityName: string;
  tenantName: string;
  propertyName?: string | null;
  periodFrom?: string | null;
  periodTo?: string | null;
  currency: currency_code;
  summary: MonthlyStatementSummary;
  /** Show "Détail des paiements" section at the bottom */
  includeDetails?: boolean;
};

const fileSafe = (s: string, max = 32) =>
  s.replace(/[^a-z0-9_-]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, max) || "x";

export function monthlyStatementFileName(a: { tenantName: string; from?: string | null; to?: string | null }) {
  const start = (a.from ?? "").replace(/-/g, "") || "tout";
  const end = (a.to ?? "").replace(/-/g, "") || "tout";
  return `Releve_${fileSafe(a.tenantName)}_${start}_${end}.pdf`;
}

const fmtDate = (iso: string) => {
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
};

const STATUS_LABEL: Record<MonthlyStatementStatus, string> = {
  paid: "Payé",
  partial: "Partiel",
  late: "En retard",
  upcoming: "À venir",
  advance: "En avance",
};

const STATUS_COLOR: Record<MonthlyStatementStatus, [number, number, number]> = {
  paid: [22, 163, 74],
  partial: [217, 119, 6],
  late: [220, 38, 38],
  upcoming: [100, 116, 139],
  advance: [37, 99, 235],
};

export function generateMonthlyStatementPdf(a: MonthlyStatementPdfArgs): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const margin = 36;
  let y = margin;

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, W, 70, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Relevé locataire", margin, 32);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(a.entityName, margin, 50);

  doc.setTextColor(30, 41, 59);
  y = 100;

  // Tenant block
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text(a.tenantName, margin, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  if (a.propertyName) {
    y += 14;
    doc.text(`Lot : ${a.propertyName}`, margin, y);
  }
  if (a.periodFrom || a.periodTo) {
    y += 14;
    doc.text(
      `Période : ${a.periodFrom ? fmtDate(a.periodFrom) : "—"} → ${a.periodTo ? fmtDate(a.periodTo) : "—"}`,
      margin,
      y,
    );
  }
  y += 22;

  // Summary boxes
  const { totalRent, totalPaid, totalRemaining, finalBalance, totalDebtScheduled = 0, totalDebtRepaid = 0 } = a.summary;
  const advance = finalBalance < 0 ? -finalBalance : 0;
  const boxW = (W - margin * 2 - 24) / 4;
  const drawBox = (x: number, label: string, value: string, color: [number, number, number]) => {
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, y, boxW, 50, 6, 6, "FD");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(label, x + 8, y + 16);
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(color[0], color[1], color[2]);
    doc.text(value, x + 8, y + 36);
    doc.setFont("helvetica", "normal");
  };
  drawBox(margin, "Total dû", formatMoneyPdf(totalRent, a.currency), [15, 23, 42]);
  drawBox(margin + boxW + 8, "Total payé", formatMoneyPdf(totalPaid, a.currency), [22, 163, 74]);
  drawBox(
    margin + (boxW + 8) * 2,
    "Reste dû",
    formatMoneyPdf(totalRemaining, a.currency),
    totalRemaining > 0 ? [220, 38, 38] : [22, 163, 74],
  );
  drawBox(
    margin + (boxW + 8) * 3,
    "Avance",
    formatMoneyPdf(advance, a.currency),
    advance > 0 ? [22, 163, 74] : [100, 116, 139],
  );
  y += 70;

  // Table header
  type Col = { label: string; x: number; w: number; align?: "right" | "left" | "center" };
  const cols: Col[] = [
    { label: "Mois", x: margin, w: 150 },
    { label: "Loyer", x: margin + 150, w: 90, align: "right" },
    { label: "Payé", x: margin + 240, w: 90, align: "right" },
    { label: "Reste", x: margin + 330, w: 90, align: "right" },
    { label: "Statut", x: margin + 420, w: W - margin - (margin + 420), align: "center" },
  ];
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, W - margin * 2, 22, "F");
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 41, 59);
  for (const c of cols) {
    const tx = c.align === "right" ? c.x + c.w - 4 : c.align === "center" ? c.x + c.w / 2 : c.x + 4;
    doc.text(c.label, tx, y + 15, { align: c.align ?? "left" });
  }
  y += 22;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);

  // Table body
  const drawRow = (
    label: string,
    rent: number,
    paid: number,
    remaining: number,
    status: MonthlyStatementStatus,
    alt: boolean,
  ) => {
    if (alt) {
      doc.setFillColor(249, 250, 251);
      doc.rect(margin, y, W - margin * 2, 22, "F");
    }
    doc.setTextColor(30, 41, 59);
    doc.text(label, cols[0].x + 4, y + 15);
    doc.text(formatMoneyPdf(rent, a.currency), cols[1].x + cols[1].w - 4, y + 15, { align: "right" });
    if (paid > 0) doc.setTextColor(22, 163, 74);
    doc.text(formatMoneyPdf(paid, a.currency), cols[2].x + cols[2].w - 4, y + 15, { align: "right" });
    doc.setTextColor(30, 41, 59);
    if (remaining > 0) doc.setTextColor(220, 38, 38);
    doc.text(formatMoneyPdf(remaining, a.currency), cols[3].x + cols[3].w - 4, y + 15, { align: "right" });
    doc.setTextColor(30, 41, 59);
    const c = STATUS_COLOR[status];
    doc.setTextColor(c[0], c[1], c[2]);
    doc.setFont("helvetica", "bold");
    doc.text(STATUS_LABEL[status], cols[4].x + cols[4].w / 2, y + 15, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setTextColor(30, 41, 59);
    y += 22;
  };

  if (a.summary.rows.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.text("Aucun mois sur la période sélectionnée.", margin + 4, y + 15);
    y += 22;
    doc.setTextColor(30, 41, 59);
  } else {
    a.summary.rows.forEach((r, i) => {
      if (y > H - 80) {
        doc.addPage();
        y = margin;
      }
      drawRow(r.label, r.rent, r.paid, r.remaining, r.status, i % 2 === 1);
    });
  }

  // Totals row
  if (y > H - 60) {
    doc.addPage();
    y = margin;
  }
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.6);
  doc.line(margin, y, W - margin, y);
  doc.setLineWidth(0.2);
  y += 4;
  doc.setFont("helvetica", "bold");
  doc.text("Total", cols[0].x + 4, y + 15);
  doc.text(formatMoneyPdf(totalRent, a.currency), cols[1].x + cols[1].w - 4, y + 15, { align: "right" });
  doc.setTextColor(22, 163, 74);
  doc.text(formatMoneyPdf(totalPaid, a.currency), cols[2].x + cols[2].w - 4, y + 15, { align: "right" });
  doc.setTextColor(totalRemaining > 0 ? 220 : 22, totalRemaining > 0 ? 38 : 163, totalRemaining > 0 ? 38 : 74);
  doc.text(formatMoneyPdf(totalRemaining, a.currency), cols[3].x + cols[3].w - 4, y + 15, { align: "right" });
  doc.setTextColor(30, 41, 59);
  doc.setFont("helvetica", "normal");
  y += 26;

  // Sprint 3 — Repayment plan recap (only if any debt was scheduled or repaid)
  if (totalDebtScheduled > 0 || totalDebtRepaid > 0) {
    if (y > H - 80) {
      doc.addPage();
      y = margin;
    }
    const debtRemaining = Math.max(0, totalDebtScheduled - totalDebtRepaid);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(255, 247, 237);
    doc.roundedRect(margin, y, W - margin * 2, 56, 6, 6, "FD");
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(154, 52, 18);
    doc.text("Plan de remboursement de dette", margin + 10, y + 18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text(
      `Échéances dues : ${formatMoneyPdf(totalDebtScheduled, a.currency)}`,
      margin + 10,
      y + 36,
    );
    doc.text(
      `Remboursé : ${formatMoneyPdf(totalDebtRepaid, a.currency)}`,
      margin + 200,
      y + 36,
    );
    doc.setTextColor(debtRemaining > 0 ? 220 : 22, debtRemaining > 0 ? 38 : 163, debtRemaining > 0 ? 38 : 74);
    doc.setFont("helvetica", "bold");
    doc.text(
      `Reste dette : ${formatMoneyPdf(debtRemaining, a.currency)}`,
      margin + 380,
      y + 36,
    );
    doc.setTextColor(30, 41, 59);
    doc.setFont("helvetica", "normal");
    y += 70;
  }

  // Optional payment details
  if (a.includeDetails) {
    const monthsWithPayments = a.summary.rows.filter((r) => r.payments.length > 0);
    if (monthsWithPayments.length > 0) {
      if (y > H - 80) {
        doc.addPage();
        y = margin;
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("Détail des paiements", margin, y);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      y += 14;
      for (const r of monthsWithPayments) {
        if (y > H - 60) {
          doc.addPage();
          y = margin;
        }
        doc.setFont("helvetica", "bold");
        doc.text(`${r.label} :`, margin, y);
        doc.setFont("helvetica", "normal");
        y += 12;
        for (const p of r.payments) {
          if (y > H - 60) {
            doc.addPage();
            y = margin;
          }
          doc.text(
            `• ${fmtDate(p.date)} : ${formatMoneyPdf(p.amount, a.currency)}`,
            margin + 12,
            y,
          );
          y += 12;
        }
        y += 4;
      }
    }
  }

  // Footer
  doc.setTextColor(100, 116, 139);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(
    `Document généré le ${fmtDate(new Date().toISOString().slice(0, 10))}`,
    margin,
    H - 24,
  );

  return doc.output("blob");
}

/** Simplified CSV — one row per month. */
export function buildMonthlyStatementCsv(a: MonthlyStatementPdfArgs): Blob {
  const rows: string[] = [];
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const hasDebt = (a.summary.totalDebtScheduled ?? 0) > 0 || (a.summary.totalDebtRepaid ?? 0) > 0;
  const header = hasDebt
    ? ["Mois", "Loyer", "Dette (échéance)", "Payé", "Remb. dette", "Reste", "Statut"]
    : ["Mois", "Loyer", "Payé", "Reste", "Statut"];
  rows.push(header.map(esc).join(";"));
  for (const r of a.summary.rows) {
    const line = hasDebt
      ? [r.label, r.rent, r.debtInstallment, r.paid, r.debtRepaid, r.remaining, STATUS_LABEL[r.status]]
      : [r.label, r.rent, r.paid, r.remaining, STATUS_LABEL[r.status]];
    rows.push(line.map(esc).join(";"));
  }
  rows.push("");
  const totalLine = hasDebt
    ? ["Total", a.summary.totalRent, a.summary.totalDebtScheduled ?? 0, a.summary.totalPaid, a.summary.totalDebtRepaid ?? 0, a.summary.totalRemaining, ""]
    : ["Total", a.summary.totalRent, a.summary.totalPaid, a.summary.totalRemaining, ""];
  rows.push(totalLine.map(esc).join(";"));
  return new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8" });
}
