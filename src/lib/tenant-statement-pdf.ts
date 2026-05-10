// PDF generator for the tenant bank-style statement.
// Uses jsPDF (already a dependency for receipts).

import { jsPDF } from "jspdf";
import type { currency_code } from "@/types/db";
import { formatMoneyPdf } from "./format";
import type { StatementEntry, StatementSummary } from "./tenant-statement";

export type StatementPdfArgs = {
  entityName: string;
  tenantName: string;
  propertyName?: string | null;
  periodFrom?: string | null;
  periodTo?: string | null;
  currency: currency_code;
  summary: StatementSummary;
};

const fileSafe = (s: string, max = 32) =>
  s.replace(/[^a-z0-9_-]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, max) || "x";

export function statementFileName(a: { tenantName: string; from?: string | null; to?: string | null }) {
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

export function generateStatementPdf(a: StatementPdfArgs): Blob {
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
  const { totalDebit, totalCredit, finalBalance, remaining, advance } = a.summary;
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
  drawBox(margin, "Total dû", formatMoneyPdf(totalDebit, a.currency), [15, 23, 42]);
  drawBox(margin + boxW + 8, "Total payé", formatMoneyPdf(totalCredit, a.currency), [22, 163, 74]);
  drawBox(
    margin + (boxW + 8) * 2,
    "Reste dû",
    formatMoneyPdf(remaining, a.currency),
    remaining > 0 ? [220, 38, 38] : [22, 163, 74],
  );
  drawBox(
    margin + (boxW + 8) * 3,
    "Avance",
    formatMoneyPdf(advance, a.currency),
    advance > 0 ? [22, 163, 74] : [100, 116, 139],
  );
  y += 70;

  // Table header
  type Col = { label: string; x: number; w: number; align?: "right" | "left" };
  const cols: Col[] = [
    { label: "Date", x: margin, w: 70 },
    { label: "Libellé", x: margin + 70, w: 240 },
    { label: "Débit", x: margin + 320, w: 70, align: "right" },
    { label: "Crédit", x: margin + 392, w: 70, align: "right" },
    { label: "Solde", x: margin + 464, w: W - margin - (margin + 464), align: "right" },
  ];
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, W - margin * 2, 22, "F");
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 41, 59);
  for (const c of cols) {
    doc.text(c.label, c.align === "right" ? c.x + c.w : c.x + 4, y + 15, {
      align: c.align ?? "left",
    });
  }
  y += 22;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);

  // Table body
  const drawRow = (e: StatementEntry, alt: boolean) => {
    if (alt) {
      doc.setFillColor(249, 250, 251);
      doc.rect(margin, y, W - margin * 2, 18, "F");
    }
    doc.setTextColor(30, 41, 59);
    doc.text(fmtDate(e.date), cols[0].x + 4, y + 13);
    const labelTrim = e.label.length > 55 ? e.label.slice(0, 55) + "…" : e.label;
    doc.text(labelTrim, cols[1].x + 4, y + 13);
    if (e.debit > 0) {
      doc.text(formatMoneyPdf(e.debit, a.currency), cols[2].x + cols[2].w, y + 13, {
        align: "right",
      });
    } else {
      doc.setTextColor(148, 163, 184);
      doc.text("—", cols[2].x + cols[2].w, y + 13, { align: "right" });
      doc.setTextColor(30, 41, 59);
    }
    if (e.credit > 0) {
      doc.setTextColor(22, 163, 74);
      doc.text(formatMoneyPdf(e.credit, a.currency), cols[3].x + cols[3].w, y + 13, {
        align: "right",
      });
      doc.setTextColor(30, 41, 59);
    } else {
      doc.setTextColor(148, 163, 184);
      doc.text("—", cols[3].x + cols[3].w, y + 13, { align: "right" });
      doc.setTextColor(30, 41, 59);
    }
    if (e.balance > 0) doc.setTextColor(220, 38, 38);
    else if (e.balance < 0) doc.setTextColor(22, 163, 74);
    doc.text(
      formatMoneyPdf(Math.abs(e.balance), a.currency),
      cols[4].x + cols[4].w,
      y + 13,
      { align: "right" },
    );
    doc.setTextColor(30, 41, 59);
    y += 18;
  };

  a.summary.entries.forEach((e, i) => {
    if (y > H - 60) {
      doc.addPage();
      y = margin;
    }
    drawRow(e, i % 2 === 1);
  });

  // Footer
  if (y > H - 60) {
    doc.addPage();
    y = margin;
  }
  y += 10;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, W - margin, y);
  y += 16;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Solde final :", margin, y);
  if (finalBalance > 0) doc.setTextColor(220, 38, 38);
  else if (finalBalance < 0) doc.setTextColor(22, 163, 74);
  doc.text(
    `${finalBalance > 0 ? "Dette : " : finalBalance < 0 ? "Avance : " : ""}${formatMoneyPdf(Math.abs(finalBalance), a.currency)}`,
    W - margin,
    y,
    { align: "right" },
  );
  doc.setTextColor(100, 116, 139);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  y = H - 30;
  doc.text(`Document généré le ${fmtDate(new Date().toISOString().slice(0, 10))}`, margin, y);

  return doc.output("blob");
}

/** CSV export — same data as the table. */
export function buildStatementCsv(a: StatementPdfArgs): Blob {
  const rows: string[] = [];
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  rows.push(["Date", "Libellé", "Débit", "Crédit", "Solde"].map(esc).join(";"));
  for (const e of a.summary.entries) {
    rows.push(
      [
        fmtDate(e.date),
        e.label,
        e.debit || "",
        e.credit || "",
        e.balance,
      ]
        .map(esc)
        .join(";"),
    );
  }
  rows.push("");
  rows.push(["", "Total", a.summary.totalDebit, a.summary.totalCredit, a.summary.finalBalance].map(esc).join(";"));
  return new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8" });
}
