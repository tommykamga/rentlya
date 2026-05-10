import jsPDF from "jspdf";
import { format, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import qrcode from "qrcode-generator";
import { formatMoneyPdf } from "./format";
import type { currency_code, receipt_type } from "@/types/db";

export type LedgerPdfMonth = {
  expectedCurrent?: number;
  expectedDebt?: number;
  expectedTotal?: number;
  collectedCurrent?: number;
  collectedDebt?: number;
  collectedTotal?: number;
  remainingCurrent?: number;
  remainingDebt?: number;
  remainingTotal?: number;
  aidExpected?: number;
  aidReceived?: number;
};

export type LedgerPdfTotals = {
  expectedTotal?: number;
  collectedTotal?: number;
  remainingTotal?: number;
  remainingCurrent?: number;
  remainingDebt?: number;
};

type Args = {
  type: receipt_type;
  number: string;
  // Issuer (entity)
  entityName: string;
  entityAddress?: string | null;
  entityCity?: string | null;
  entityPhone?: string | null;
  entityEmail?: string | null;
  // Tenant
  tenantName: string;
  tenantAddress?: string | null;
  tenantEmail?: string | null;
  tenantPhone?: string | null;
  /** Référence bail / contrat (affichage PDF uniquement). */
  leaseReference?: string | null;
  // Property / lot
  propertyName: string;
  propertyAddress?: string | null;
  propertyType?: string | null;
  propertyCity?: string | null;
  propertyCountry?: string | null;
  propertyArea?: number | null;
  propertyRooms?: number | null;
  residenceName?: string | null;
  // Money
  /**
   * Legacy base amount (rent + charges [+ deposit]).
   * When ledger month-level fields are provided (expectedTotal/...), this is ignored.
   */
  amount: number;
  rent?: number | null;
  charges?: number | null;
  deposit?: number | null;
  /**
   * Legacy total collected for the period.
   * When ledger month-level fields are provided (collectedTotal/...), this is ignored.
   */
  paid?: number;
  /**
   * Legacy (backward compatible): housing aid amount applied to this period.
   * For receipts, this can be counted toward paid when payee="landlord".
   * For notices, prefer housingAidExpected for informational display.
   */
  housingAid?: number | null;
  /** Aid expected for the period (informational only; never deducted from due). */
  housingAidExpected?: number | null;
  /** Aid actually received for the period (explicit payment; can be counted toward paid). */
  housingAidReceived?: number | null;
  /** Aid type label (APL, CAF...) for the legal mention */
  housingAidType?: string | null;
  /** "landlord" = deducted from tenant payment ; "tenant" = informational only */
  housingAidPayee?: "landlord" | "tenant" | null;
  /** Debt repayment installment due for this period (Sprint 4). 0/null when no active plan. */
  debtRepayment?: number | null;
  /** Bundled debt actually paid/allocated for this period (informational line; already included in paid when using ledger fields). */
  debtPaid?: number | null;
  /**
   * Preferred ledger-first shape for month-level amounts.
   * When provided, takes precedence over legacy scalar fields below.
   */
  ledgerMonth?: LedgerPdfMonth;
  /**
   * Reserved for future use (not all PDFs need totals at generation time).
   * Kept here to make the surface consistent and progressively adoptable.
   */
  ledgerTotals?: LedgerPdfTotals;
  // LedgerEngine month-level fields (optional, preferred when available)
  expectedCurrent?: number | null;
  expectedDebt?: number | null;
  expectedTotal?: number | null;
  collectedCurrent?: number | null;
  collectedDebt?: number | null;
  collectedTotal?: number | null;
  remainingCurrent?: number | null;
  remainingDebt?: number | null;
  remainingTotal?: number | null;
  currency: currency_code;
  // Period
  periodStart: string;
  periodEnd: string;
  issuedOn: string;
};

/** Métriques de mise en page (tests / garde-fous), sans logique métier. */
export type ReceiptPdfLayoutProbe = {
  pageCount: number;
  finCardBottom: number;
  sepY: number;
  securityFooterBottom: number;
  bottomBarY: number;
  /** Espace vertical entre la carte financière et la ligne de séparation du pied sécurité. */
  minGapAfterFinCard: number;
};

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  apartment: "Appartement",
  house: "Maison",
  room: "Chambre",
  commercial: "Local commercial",
};

const ACCENT: [number, number, number] = [22, 163, 74];
const ACCENT_SOFT: [number, number, number] = [236, 253, 245];
const INK: [number, number, number] = [15, 23, 42];
const INK_MUTED: [number, number, number] = [71, 85, 105];
const SUBTLE: [number, number, number] = [100, 116, 139];
const BORDER: [number, number, number] = [226, 232, 240];
const PAGE_BG: [number, number, number] = [255, 255, 255];
const SHADOW: [number, number, number] = [241, 245, 249];
const DANGER: [number, number, number] = [220, 38, 38];
const DANGER_BG: [number, number, number] = [254, 242, 242];
const WARN: [number, number, number] = [234, 88, 12];
const WARN_BG: [number, number, number] = [255, 247, 237];

/** Sanitize text for PDF filenames (no diacritics, no special chars). */
function fileSafe(s: string, max = 32): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, max);
}

/** "Quittance_NOM_NomLot_MM-YYYY.pdf" / "Recu-Partiel_…" / "Avis-Echeance_…" */
export function receiptFileName(a: {
  type: receipt_type;
  tenantName: string;
  propertyName: string;
  periodStart: string;
  isPartial?: boolean;
}) {
  const d = new Date(a.periodStart);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yy = d.getFullYear();
  const prefix =
    a.type === "receipt"
      ? a.isPartial
        ? "Recu-Partiel"
        : "Quittance"
      : "Avis-Echeance";
  const lastName = (a.tenantName || "").trim().split(/\s+/).slice(-1)[0]?.toUpperCase() ?? "";
  return `${prefix}_${fileSafe(lastName)}_${fileSafe(a.propertyName)}_${mm}-${yy}.pdf`;
}

function buildReference(a: Args): string {
  const code = (s: string, n: number) =>
    (s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9]/g, "")
      .toUpperCase()
      .slice(0, n)
      .padEnd(n, "X");
  const d = parseISO(a.periodStart);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yy = d.getFullYear();
  return `Ref. n° ${code(a.entityName, 4)}${code(a.propertyName, 4)}${mm}${yy}`;
}

function fnv1a32Hex(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function tenantInitials(name: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function drawQrModules(
  doc: jsPDF,
  payload: string,
  x: number,
  y: number,
  totalSize: number,
): void {
  const qr = qrcode(0, "M");
  qr.addData(payload);
  qr.make();
  const n = qr.getModuleCount();
  if (n <= 0) return;
  const cell = totalSize / n;
  doc.setFillColor(255, 255, 255);
  doc.rect(x, y, totalSize, totalSize, "F");
  doc.setFillColor(15, 23, 42);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) {
        doc.rect(x + c * cell, y + r * cell, cell + 0.15, cell + 0.15, "F");
      }
    }
  }
}

function drawBuildingIcon(
  doc: jsPDF,
  x: number,
  y: number,
  s: number,
  rgb: [number, number, number],
) {
  doc.setFillColor(rgb[0], rgb[1], rgb[2]);
  const w1 = s * 0.26;
  const w2 = s * 0.3;
  const w3 = s * 0.26;
  const h1 = s * 0.62;
  const h2 = s;
  const h3 = s * 0.72;
  doc.rect(x, y + (s - h1), w1, h1, "F");
  doc.rect(x + s * 0.35, y, w2, h2, "F");
  doc.rect(x + s - w3, y + (s - h3), w3, h3, "F");
}

function cardShadow(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  doc.setFillColor(SHADOW[0], SHADOW[1], SHADOW[2]);
  doc.roundedRect(x + 1.5, y + 2, w, h, r, r, "F");
}

function cardFace(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  doc.setFillColor(PAGE_BG[0], PAGE_BG[1], PAGE_BG[2]);
  doc.roundedRect(x, y, w, h, r, r, "F");
  doc.setDrawColor(BORDER[0], BORDER[1], BORDER[2]);
  doc.setLineWidth(0.35);
  doc.roundedRect(x, y, w, h, r, r, "S");
}

function fillReceiptPdfDocument(doc: InstanceType<typeof jsPDF>, a: Args): void {
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  /** Marges page — détail pied calculé après choix du palier vertical. */
  const M = 34;
  const CONTENT_W = W - M * 2;

  const setColor = (rgb: [number, number, number]) =>
    doc.setTextColor(rgb[0], rgb[1], rgb[2]);
  const setFill = (rgb: [number, number, number]) =>
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
  const setDraw = (rgb: [number, number, number]) =>
    doc.setDrawColor(rgb[0], rgb[1], rgb[2]);

  const num = (v: number | string | null | undefined): number => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.max(0, x) : 0;
  };

  const ledgerMonth = a.ledgerMonth;

  const rent = Number(a.rent ?? 0) || 0;
  const charges = Number(a.charges ?? 0) || 0;
  const deposit = Number(a.deposit ?? 0) || 0;
  const hasLedger =
    ledgerMonth?.expectedTotal != null ||
    ledgerMonth?.collectedTotal != null ||
    ledgerMonth?.remainingTotal != null ||
    a.expectedTotal != null ||
    a.collectedTotal != null ||
    a.remainingTotal != null;

  const expectedCurrent = Math.max(
    0,
    num(ledgerMonth?.expectedCurrent ?? a.expectedCurrent ?? 0),
  );
  const expectedDebt = Math.max(
    0,
    num(ledgerMonth?.expectedDebt ?? a.expectedDebt ?? 0),
  );
  const expectedTotal = Math.max(
    0,
    num(ledgerMonth?.expectedTotal ?? a.expectedTotal ?? 0),
  );
  const collectedTotalLedger = Math.max(
    0,
    num(ledgerMonth?.collectedTotal ?? a.collectedTotal ?? 0),
  );
  const remainingTotalLedger = Math.max(
    0,
    num(ledgerMonth?.remainingTotal ?? a.remainingTotal ?? 0),
  );

  const debtRepayment = hasLedger
    ? expectedDebt
    : Math.max(0, Number(a.debtRepayment ?? 0) || 0);
  const baseAmount = hasLedger
    ? expectedCurrent
    : Number(a.amount) || (rent + charges + deposit) || 0;
  const totalDue = hasLedger ? expectedTotal : baseAmount + debtRepayment;

  const isReceipt = a.type === "receipt";
  const paid = hasLedger
    ? collectedTotalLedger
    : Math.max(0, Number(a.paid ?? (isReceipt ? totalDue : 0)) || 0);
  const remaining = hasLedger
    ? remainingTotalLedger
    : Math.max(0, totalDue - paid);

  const isFullyPaid = isReceipt && remaining <= 0 && totalDue > 0;
  const isPartial = isReceipt && paid > 0 && remaining > 0;
  const isLate = isReceipt && paid <= 0 && remaining > 0 && totalDue > 0;
  const creditBalance =
    isReceipt && remaining <= 0 && totalDue > 0 ? Math.max(0, paid - totalDue) : 0;
  const hasCredit = creditBalance > 0.5;

  const docFingerprint = fnv1a32Hex(
    `${a.number}|${a.periodStart}|${a.periodEnd}|${paid}|${totalDue}|${a.tenantName}|${a.entityName}|${a.propertyName}`,
  );
  const docId = `RTY-${docFingerprint.slice(0, 10).toUpperCase()}`;
  const qrPayload = `RENTLYA|v1|${docId}|${a.number}|${a.periodStart}|${fnv1a32Hex(a.issuedOn + a.entityName).slice(0, 6)}`;
  const issuedAtDisplay = format(new Date(), "dd/MM/yyyy HH:mm", { locale: fr });
  const issuedDate = format(parseISO(a.issuedOn), "d MMMM yyyy", { locale: fr });
  const periodHuman = `${format(parseISO(a.periodStart), "d MMM", { locale: fr })} – ${format(parseISO(a.periodEnd), "d MMM yyyy", { locale: fr })}`;
  const periodLabelFull = `Du ${format(parseISO(a.periodStart), "dd/MM/yyyy", { locale: fr })} au ${format(parseISO(a.periodEnd), "dd/MM/yyyy", { locale: fr })}`;
  const refBuilt = buildReference(a);

  type PayStatus = "PAYÉ" | "PARTIEL" | "EN RETARD" | "À RÉGLER";
  let payStatus: PayStatus;
  let statusBg: [number, number, number];
  let statusFg: [number, number, number];
  if (!isReceipt) {
    payStatus = "À RÉGLER";
    statusBg = [239, 246, 255];
    statusFg = [30, 64, 175];
  } else if (isPartial) {
    payStatus = "PARTIEL";
    statusBg = WARN_BG;
    statusFg = WARN;
  } else if (isLate) {
    payStatus = "EN RETARD";
    statusBg = DANGER_BG;
    statusFg = DANGER;
  } else if (isFullyPaid) {
    // Surpaiement : statut principal PAYÉ ; le crédit est indiqué par un badge séparé.
    payStatus = "PAYÉ";
    statusBg = ACCENT_SOFT;
    statusFg = ACCENT;
  } else {
    payStatus = "À RÉGLER";
    statusBg = [239, 246, 255];
    statusFg = [30, 64, 175];
  }

  // ── Pré-calculs financiers & textes (inchangés, avant layout vertical) ───
  const aidExpectedRaw = Math.max(
    0,
    num(ledgerMonth?.aidExpected ?? a.housingAidExpected ?? 0),
  );
  const aidReceivedRaw = Math.max(
    0,
    num(ledgerMonth?.aidReceived ?? a.housingAidReceived ?? a.housingAid ?? 0),
  );
  const aidPayee = a.housingAidPayee ?? "landlord";
  const aidActive = aidReceivedRaw > 0 || aidExpectedRaw > 0;
  const aidLandlord = aidActive && aidPayee === "landlord";
  const aidEffective = aidLandlord ? Math.min(aidReceivedRaw, totalDue) : aidReceivedRaw;

  const rows: { label: string; value: number; negative?: boolean; muted?: boolean }[] = [];
  if (rent > 0) rows.push({ label: "Loyer", value: rent });
  if (charges > 0) rows.push({ label: "Charges", value: charges });
  if (deposit > 0) rows.push({ label: "Dépôt de garantie", value: deposit });
  if (debtRepayment > 0) rows.push({ label: "Remboursement dette", value: debtRepayment });
  if (rows.length === 0) rows.push({ label: "Loyer", value: totalDue });

  const collectedDebtLedger = num(ledgerMonth?.collectedDebt ?? a.collectedDebt ?? 0);
  const debtPaid = Math.max(
    0,
    Number(a.debtPaid ?? (hasLedger ? collectedDebtLedger : 0)) || 0,
  );

  const legalText =
    isReceipt
      ? "Cette quittance est délivrée sous réserve de tous suppléments pouvant être dus, notamment au titre des charges, taxes, indemnités et autres sommes dont le locataire reste redevable. Le bailleur reconnaît avoir reçu du locataire désigné ci-dessus la somme indiquée ci-après, au titre du loyer et des charges pour la période mentionnée."
      : "Le présent avis d'échéance vous est adressé à titre informatif. Vous êtes prié(e) de bien vouloir régler la somme indiquée ci-dessous avant la date d'échéance prévue par votre contrat de bail.";
  const partialNote =
    "Ce document atteste uniquement du montant effectivement reçu et ne vaut pas quittance complète tant que le solde restant dû n'a pas été intégralement réglé.";
  const aidLabel = a.housingAidType ? `${a.housingAidType.toUpperCase()} ` : "";
  const aidMention = aidActive
    ? isReceipt
      ? aidLandlord
        ? `Une aide au logement ${aidLabel}d'un montant de ${formatMoneyPdf(aidEffective, a.currency)} a été prise en compte pour cette période.`
        : `Aide au logement ${aidLabel}de ${formatMoneyPdf(aidReceivedRaw, a.currency)} versée au locataire (non incluse dans ce paiement).`
      : aidExpectedRaw > 0
        ? `Aide au logement ${aidLabel}attendue : ${formatMoneyPdf(aidExpectedRaw, a.currency)} (information — non déduite automatiquement du dû).`
        : `Aide au logement ${aidLabel}de ${formatMoneyPdf(aidReceivedRaw, a.currency)} versée au locataire (information).`
    : "";

  type LayoutTier = "normal" | "compact" | "tight";
  type LM = {
    heroH: number;
    cardH: number;
    cardPad: number;
    cardGap: number;
    avR: number;
    rowH: number;
    periodBlockH: number;
    rowPadX: number;
    badgeH: number;
    badgeMargin: number;
    legalFs: number;
    legalLh: number;
    partialFs: number;
    aidFs: number;
    finCardPadB: number;
    qrTextGap: number;
    rCard: number;
  };
  const TIER: Record<LayoutTier, LM> = {
    normal: {
      heroH: 100,
      cardH: 88,
      cardPad: 14,
      cardGap: 12,
      avR: 20,
      rowH: 26,
      periodBlockH: 36,
      rowPadX: 15,
      badgeH: 24,
      badgeMargin: 10,
      legalFs: 7.5,
      legalLh: 1.3,
      partialFs: 7.25,
      aidFs: 7.25,
      finCardPadB: 10,
      qrTextGap: 12,
      rCard: 11,
    },
    compact: {
      heroH: 92,
      cardH: 82,
      cardPad: 12,
      cardGap: 10,
      avR: 19,
      rowH: 24,
      periodBlockH: 32,
      rowPadX: 13,
      badgeH: 22,
      badgeMargin: 8,
      legalFs: 7.25,
      legalLh: 1.27,
      partialFs: 7,
      aidFs: 7,
      finCardPadB: 8,
      qrTextGap: 10,
      rCard: 10,
    },
    tight: {
      heroH: 90,
      cardH: 76,
      cardPad: 11,
      cardGap: 10,
      avR: 18,
      rowH: 22,
      periodBlockH: 28,
      rowPadX: 12,
      badgeH: 20,
      badgeMargin: 6,
      legalFs: 7,
      legalLh: 1.24,
      partialFs: 6.75,
      aidFs: 6.75,
      finCardPadB: 6,
      qrTextGap: 8,
      rCard: 10,
    },
  };

  const FOOTER_BLOCK_H = 58;
  const FOOTER_DISC_H = 16;
  const FOOTER_STRIP_H = 11;
  const FOOTER_GAP = 5;
  const FOOTER_TOTAL =
    FOOTER_GAP + FOOTER_BLOCK_H + FOOTER_DISC_H + FOOTER_STRIP_H + FOOTER_GAP;
  const CONTENT_FLOOR = H * 0.88 - FOOTER_TOTAL;
  const CONTENT_TARGET = H * 0.91 - FOOTER_TOTAL;

  /** Espace ligne + marge avant le bloc « totaux » (séparateur visuel). */
  const FIN_DETAIL_TO_TOTALS_GAP = 13;
  const finRowsFor = (m: LM) =>
    rows.length * m.rowH +
    FIN_DETAIL_TO_TOTALS_GAP +
    m.rowH +
    (isReceipt
      ? (aidLandlord ? m.rowH : 0) +
        m.rowH +
        (debtPaid > 0 ? m.rowH : 0) +
        m.rowH +
        (hasCredit ? m.rowH : 0) +
        m.rowH
      : 0);
  const finCardHFor = (m: LM) => m.periodBlockH + finRowsFor(m) + m.finCardPadB;

  /** Hauteur du bandeau trop-perçu (quittance avec crédit uniquement). */
  const measureCreditBandH = (): number => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    const innerW = CONTENT_W - 24;
    const mainLine = `Trop-perçu / crédit reportable : +${formatMoneyPdf(creditBalance, a.currency)}`;
    const hMain = Math.ceil(doc.getTextDimensions(mainLine, { maxWidth: innerW }).h);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.75);
    const subLine = "Ce montant pourra être imputé sur les prochaines échéances.";
    const hSub = Math.ceil(
      doc.getTextDimensions(subLine, { maxWidth: innerW, lineHeightFactor: 1.12 }).h,
    );
    return 10 + hMain + 4 + hSub + 9;
  };

  const estimateHeaderH = (): number => {
    let yH = M + 2;
    yH += 16;
    yH += 8;
    yH += 10;
    const entityY = yH;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11.5);
    let yL = entityY + Math.ceil(
      doc.getTextDimensions(a.entityName, { maxWidth: CONTENT_W * 0.58, lineHeightFactor: 1.12 }).h,
    );
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    if (a.entityAddress) {
      yL += Math.ceil(doc.getTextDimensions(a.entityAddress, { maxWidth: CONTENT_W * 0.52, lineHeightFactor: 1.28 }).h);
    }
    if (a.entityPhone) yL += 10;
    if (a.entityEmail) yL += 10;
    const rightH = 34;
    return Math.max(yL, entityY + rightH) + 6;
  };

  const estimateLegalH = (m: LM) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(m.legalFs);
    return Math.ceil(
      doc.getTextDimensions(legalText, { maxWidth: CONTENT_W, lineHeightFactor: m.legalLh }).h,
    );
  };
  const estimatePartialH = (m: LM) => {
    if (!isPartial) return 0;
    doc.setFont("helvetica", "italic");
    doc.setFontSize(m.partialFs);
    return (
      Math.ceil(
        doc.getTextDimensions(partialNote, {
          maxWidth: CONTENT_W,
          lineHeightFactor: 1.2,
        }).h,
      ) + 6
    );
  };
  const estimateAidH = (m: LM) => {
    if (!aidActive) return 0;
    doc.setFont("helvetica", "italic");
    doc.setFontSize(m.aidFs);
    return (
      Math.ceil(
        doc.getTextDimensions(aidMention, {
          maxWidth: CONTENT_W,
          lineHeightFactor: 1.2,
        }).h,
      ) + 3
    );
  };

  const minGaps = [8, 10, 8, 10, 10, 16];
  const gapWeights = [1.1, 1.35, 1, 1.15, 1.05, 1.45];

  let L: LM = TIER.tight;
  for (const t of ["normal", "compact", "tight"] as LayoutTier[]) {
    const cand = TIER[t];
    const headerH = estimateHeaderH();
    const receiptBadgeBand =
      !isReceipt
        ? 0
        : hasCredit
          ? measureCreditBandH() + cand.badgeMargin * 2
          : remaining > 0.5
            ? cand.badgeH + cand.badgeMargin * 2
            : 0;
    const badgeExtra = receiptBadgeBand + 2;
    const timelineExtra = 0;
    const legalH = estimateLegalH(cand);
    const partialH = estimatePartialH(cand);
    const aidH = estimateAidH(cand);
    const finH = finCardHFor(cand) + 14;
    const fixed =
      headerH +
      minGaps[0] +
      cand.heroH +
      minGaps[1] +
      timelineExtra +
      minGaps[2] +
      cand.cardH +
      minGaps[3] +
      badgeExtra +
      minGaps[4] * 2 +
      legalH +
      partialH +
      finH +
      aidH +
      minGaps[5];
    if (fixed <= CONTENT_FLOOR) {
      L = cand;
      break;
    }
    L = cand;
  }

  const headerH0 = estimateHeaderH();
  const receiptBadgeBand0 =
    !isReceipt
      ? 0
      : hasCredit
        ? measureCreditBandH() + L.badgeMargin * 2
        : remaining > 0.5
          ? L.badgeH + L.badgeMargin * 2
          : 0;
  const badgeExtra0 = receiptBadgeBand0 + 2;
  const timelineExtra0 = 0;
  const legalH0 = estimateLegalH(L);
  const partialH0 = estimatePartialH(L);
  const aidH0 = estimateAidH(L);
  const finH0 = finCardHFor(L) + 14;
  const fixedCore =
    headerH0 +
    minGaps[0] +
    L.heroH +
    minGaps[1] +
    timelineExtra0 +
    minGaps[2] +
    L.cardH +
    minGaps[3] +
    badgeExtra0 +
    minGaps[4] * 2 +
    legalH0 +
    partialH0 +
    finH0 +
    aidH0 +
    minGaps[5];
  const slack = Math.max(0, CONTENT_TARGET - M - fixedCore);
  const wSum = gapWeights.reduce((s, v) => s + v, 0);
  const gapExtra = gapWeights.map((w) => (slack * w) / wSum);
  const g0 = minGaps[0] + gapExtra[0];
  const g1 = minGaps[1] + gapExtra[1];
  const g2 = minGaps[2] + gapExtra[2];
  const g3 = minGaps[3] + gapExtra[3];
  const g4raw = minGaps[4] + gapExtra[4];
  const g4a = g4raw * 0.55;
  const g4b = g4raw * 0.45;
  const g5 = minGaps[5] + gapExtra[5];

  const R_CARD = L.rCard;

  let y = M;

  /** Politique une page : ne jamais appeler addPage(). */
  const ensureSpace = (_need: number): void => {
    void _need;
  };

  const bodyCapLegal = H - FOOTER_TOTAL - g5 - 10;

  // ── Top bar ─────────────────────────────────────────────────────────────
  setFill(ACCENT);
  doc.rect(0, 0, W, 2.5, "F");

  // ── Header premium — marque RENTLYA ─────────────────────────────────────
  setColor(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("RENT", M, y);
  const rentW0 = doc.getTextWidth("RENT");
  setColor(ACCENT);
  doc.text("LYA", M + rentW0, y);
  y += 14;
  y += 8;

  const badgeOfficial = isReceipt ? "QUITTANCE OFFICIELLE" : "AVIS D'ÉCHÉANCE";
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.25);
  const badgeOW = doc.getTextWidth(badgeOfficial) + 14;
  const badgeOX = W - M - badgeOW;
  const badgeY0 = M + 2;
  setFill(ACCENT_SOFT);
  doc.roundedRect(badgeOX, badgeY0 - 6, badgeOW, 14, 5, 5, "F");
  setColor(ACCENT);
  doc.text(badgeOfficial, badgeOX + badgeOW / 2, badgeY0 + 3.5, { align: "center" });

  setColor(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.text(a.entityName, M, y, { maxWidth: CONTENT_W * 0.58, lineHeightFactor: 1.12 });
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  let yMeta = y + 14;
  if (a.entityAddress) {
    doc.text(a.entityAddress, M, yMeta, { maxWidth: CONTENT_W * 0.52, lineHeightFactor: 1.28 });
    yMeta += Math.ceil(doc.getTextDimensions(a.entityAddress, { maxWidth: CONTENT_W * 0.52 }).h);
  }
  if (a.entityPhone) {
    doc.text(`Tél. ${a.entityPhone}`, M, yMeta);
    yMeta += 10;
  }
  if (a.entityEmail) {
    doc.text(a.entityEmail, M, yMeta);
    yMeta += 10;
  }

  const headerRightX = W - M;
  const yHeaderRight = y;
  setColor(INK);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text("Document", headerRightX, yHeaderRight, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(a.number || "—", headerRightX, yHeaderRight + 10, { align: "right" });
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text(refBuilt, headerRightX, yHeaderRight + 21, { align: "right" });
  doc.text(issuedDate.charAt(0).toUpperCase() + issuedDate.slice(1), headerRightX, yHeaderRight + 31, {
    align: "right",
  });

  y = Math.max(yMeta, yHeaderRight + 36) + g0;

  // ── Hero financier (padding intérieur, hiérarchie lisible) ────────────────
  ensureSpace(96);
  const heroH = L.heroH;
  const heroX = M;
  const heroW = CONTENT_W;
  const hPad = 18;
  cardShadow(doc, heroX, y, heroW, heroH, R_CARD);
  setFill(ACCENT);
  doc.rect(heroX, y, 3.5, heroH, "F");
  cardFace(doc, heroX, y, heroW, heroH, R_CARD);

  const yHero0 = y;
  const hy = yHero0 + Math.max(12, heroH * 0.14);
  let hx = heroX + hPad;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.75);
  const statusPillW = doc.getTextWidth(payStatus.toUpperCase()) + 14;
  setFill(statusBg);
  doc.roundedRect(hx, hy - 2, statusPillW, 15, 7, 7, "F");
  setColor(statusFg);
  const statusBaseline = hy + 6;
  doc.text(payStatus.toUpperCase(), hx + 7, statusBaseline);

  hx += statusPillW + 14;
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.text("STATUT DU PAIEMENT", hx, statusBaseline);

  const statusBottom = hy + 14;
  const labelY = Math.max(yHero0 + heroH * 0.34, statusBottom + 12);
  setColor(INK);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.75);
  const heroAmountLabel = !isReceipt
    ? "Montant à régler"
    : isPartial
      ? "Montant encaissé"
      : isLate
        ? "Montant encaissé"
        : "Montant encaissé";
  doc.text(heroAmountLabel.toUpperCase(), heroX + hPad, labelY);

  const periodLineYClamped = yHero0 + heroH - 13;
  const amountYClamped = Math.min(
    Math.max(labelY + 18, yHero0 + heroH * 0.5),
    periodLineYClamped - 16,
  );
  doc.setFont("helvetica", "bold");
  doc.setFontSize(heroH >= 96 ? 26 : 24);
  const heroAmount = !isReceipt
    ? formatMoneyPdf(totalDue, a.currency)
    : formatMoneyPdf(paid, a.currency);
  doc.text(heroAmount, heroX + hPad, amountYClamped);

  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(heroH >= 92 ? 9 : 8.5);
  doc.text(periodHuman, heroX + hPad, periodLineYClamped, { maxWidth: heroW * 0.52 });
  setColor(ACCENT);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.75);
  doc.text(docId, heroX + heroW - hPad, periodLineYClamped, { align: "right" });
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.25);
  const idDocY = Math.min(periodLineYClamped + 9, yHero0 + heroH - 4);
  doc.text("ID DOCUMENT", heroX + heroW - hPad, idDocY, { align: "right" });

  y += heroH + g1 + g2;

  // ── Cartes locataire & bien ─────────────────────────────────────────────
  const cardGap = L.cardGap;
  const cardW = (CONTENT_W - cardGap) / 2;
  const cardH = L.cardH;
  const cPad = L.cardPad;
  ensureSpace(cardH + g3);

  const drawTenantCard = (x0: number) => {
    cardShadow(doc, x0, y, cardW, cardH, R_CARD);
    cardFace(doc, x0, y, cardW, cardH, R_CARD);
    const avR = L.avR;
    const avX = x0 + cPad;
    const avY = y + cardH / 2 - avR / 2;
    setFill(ACCENT_SOFT);
    doc.circle(avX + avR / 2, avY + avR / 2, avR / 2, "F");
    setColor(ACCENT);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    const ini = tenantInitials(a.tenantName);
    doc.text(ini, avX + avR / 2, avY + avR / 2 + 3.5, { align: "center" });

    let tx = x0 + cPad + avR + 12;
    let ty = y + cPad + 2;
    setColor(SUBTLE);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.25);
    doc.text("LOCATAIRE", tx, ty);
    ty += 11;
    setColor(INK);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.75);
    doc.text(a.tenantName, tx, ty, { maxWidth: cardW - avR - cPad * 2 - 12, lineHeightFactor: 1.1 });
    ty +=
      Math.min(
        30,
        Math.ceil(
          doc.getTextDimensions(a.tenantName, { maxWidth: cardW - avR - cPad * 2 - 12 }).h,
        ) + 3,
      );
    setColor(SUBTLE);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.75);
    if (a.tenantPhone) {
      doc.text(`Tél.  ${a.tenantPhone}`, tx, ty);
      ty += 11;
    }
    const leaseLine = a.leaseReference?.trim() || "—";
    doc.text(`Bail  ${leaseLine}`, tx, ty);
  };

  const drawPropertyCard = (x0: number) => {
    cardShadow(doc, x0, y, cardW, cardH, R_CARD);
    cardFace(doc, x0, y, cardW, cardH, R_CARD);
    const ix = x0 + cPad;
    const iy = y + cardH / 2 - 8;
    drawBuildingIcon(doc, ix, iy, 16, ACCENT);
    let tx = x0 + cPad + 28;
    let ty = y + cPad + 2;
    setColor(SUBTLE);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.25);
    doc.text("BIEN LOUÉ", tx, ty);
    ty += 11;
    setColor(INK);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.75);
    doc.text(a.propertyName || "—", tx, ty, { maxWidth: cardW - 48, lineHeightFactor: 1.1 });
    ty += Math.min(18, Math.ceil(doc.getTextDimensions(a.propertyName || "", { maxWidth: cardW - 48 }).h) + 2);
    setColor(SUBTLE);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.75);
    const typeLabel = a.propertyType
      ? PROPERTY_TYPE_LABELS[a.propertyType] ?? a.propertyType
      : null;
    if (typeLabel) {
      doc.text(typeLabel, tx, ty);
      ty += 10;
    }
    const fullAddr = [a.propertyAddress, a.propertyCity, a.propertyCountry]
      .filter(Boolean)
      .join(", ");
    if (fullAddr) {
      setColor(INK_MUTED);
      doc.text(fullAddr, tx, ty, { maxWidth: cardW - 48, lineHeightFactor: 1.28 });
      ty += Math.ceil(doc.getTextDimensions(fullAddr, { maxWidth: cardW - 48 }).h) + 2;
    }
    const lotMeta: string[] = [];
    if (a.propertyRooms) lotMeta.push(`${a.propertyRooms} pièces`);
    if (a.propertyArea) lotMeta.push(`${a.propertyArea} m²`);
    if (a.residenceName) lotMeta.push(a.residenceName);
    if (lotMeta.length) {
      setColor(SUBTLE);
      doc.setFontSize(7.25);
      doc.text(lotMeta.join(" · "), tx, ty, { maxWidth: cardW - 48, lineHeightFactor: 1.22 });
    }
  };

  if (W >= 500) {
    drawTenantCard(M);
    drawPropertyCard(M + cardW + cardGap);
  } else {
    drawTenantCard(M);
    y += cardH + 10;
    ensureSpace(cardH + g3);
    drawPropertyCard(M);
  }
  y += cardH + g3;

  // Crédit / reste à payer
  const badgeH = L.badgeH;
  const bm = L.badgeMargin;
  if (isReceipt && hasCredit) {
    const innerW = CONTENT_W - 24;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    const mainLine = `Trop-perçu / crédit reportable : +${formatMoneyPdf(creditBalance, a.currency)}`;
    const hMain = Math.ceil(doc.getTextDimensions(mainLine, { maxWidth: innerW }).h);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.75);
    const subLine = "Ce montant pourra être imputé sur les prochaines échéances.";
    const hSub = Math.ceil(
      doc.getTextDimensions(subLine, { maxWidth: innerW, lineHeightFactor: 1.12 }).h,
    );
    const bandH = 10 + hMain + 4 + hSub + 9;
    ensureSpace(bandH + bm * 2 + 4);
    y += bm;
    const CREDIT_BAND_BG: [number, number, number] = [241, 253, 246];
    const CREDIT_BAND_BORDER: [number, number, number] = [167, 209, 182];
    setFill(CREDIT_BAND_BG);
    doc.roundedRect(M, y, CONTENT_W, bandH, 6, 6, "F");
    doc.setDrawColor(CREDIT_BAND_BORDER[0], CREDIT_BAND_BORDER[1], CREDIT_BAND_BORDER[2]);
    doc.setLineWidth(0.28);
    doc.roundedRect(M, y, CONTENT_W, bandH, 6, 6, "S");
    setDraw(BORDER);
    let tyC = y + 9;
    setColor(ACCENT);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text(mainLine, M + 12, tyC, { maxWidth: innerW });
    tyC += hMain + 3;
    setColor(SUBTLE);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.75);
    doc.text(subLine, M + 12, tyC, { maxWidth: innerW, lineHeightFactor: 1.12 });
    y += bandH + bm;
  } else if (isReceipt && remaining > 0.5) {
    ensureSpace(badgeH + bm * 2 + 4);
    y += bm;
    setFill(WARN_BG);
    doc.roundedRect(M, y, CONTENT_W, badgeH, 9, 9, "F");
    setColor(WARN);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text(`Reste à payer : ${formatMoneyPdf(remaining, a.currency)}`, M + 14, y + badgeH / 2 + 3);
    y += badgeH + bm;
  }

  const rowPadX = L.rowPadX;
  const rowH = L.rowH;
  const periodBlockH = L.periodBlockH;
  const finX = M;
  const finW = CONTENT_W;
  const finRowsH = finRowsFor(L);
  const finCardH = finCardHFor(L);

  y += g4a;

  let legalFs = L.legalFs;
  let legalLh = L.legalLh;
  let partialFs = L.partialFs;
  let aidFs = L.aidFs;
  for (let guard = 0; guard < 16; guard++) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(legalFs);
    const hLegal = Math.ceil(
      doc.getTextDimensions(legalText, { maxWidth: CONTENT_W, lineHeightFactor: legalLh }).h,
    );
    let hPart = 0;
    if (isPartial) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(partialFs);
      hPart =
        Math.ceil(
          doc.getTextDimensions(partialNote, {
            maxWidth: CONTENT_W,
            lineHeightFactor: 1.2,
          }).h,
        ) + 6;
    }
    let hAid = 0;
    if (aidActive) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(aidFs);
      hAid =
        Math.ceil(
          doc.getTextDimensions(aidMention, {
            maxWidth: CONTENT_W,
            lineHeightFactor: 1.2,
          }).h,
        ) + 3;
    }
    if (y + hLegal + hPart + g4b + finCardH + hAid <= bodyCapLegal) break;
    legalFs -= 0.28;
    legalLh = Math.max(1.08, legalLh - 0.02);
    partialFs = Math.max(5.65, partialFs - 0.22);
    aidFs = Math.max(5.65, aidFs - 0.22);
  }

  // ── Mentions légales (typo adaptative, interligne premium compact) ───────
  ensureSpace(24);
  setColor(INK);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(legalFs);
  doc.text(legalText, M, y, {
    maxWidth: CONTENT_W,
    align: "justify",
    lineHeightFactor: legalLh,
  });
  y +=
    Math.ceil(doc.getTextDimensions(legalText, { maxWidth: CONTENT_W, lineHeightFactor: legalLh }).h) + 8;

  if (isPartial) {
    setColor(WARN);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(partialFs);
    doc.text(partialNote, M, y, {
      maxWidth: CONTENT_W,
      align: "justify",
      lineHeightFactor: 1.2,
    });
    y +=
      Math.ceil(doc.getTextDimensions(partialNote, { maxWidth: CONTENT_W, lineHeightFactor: 1.2 }).h) + 6;
  }

  y += g4b;

  // ── Section financière (lignes denses, hiérarchie conservée) ───────────
  ensureSpace(finCardH + 8);
  setColor(SUBTLE);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.5);
  doc.text("DÉTAIL FINANCIER", M, y);
  y += 12;

  const finCardY0 = y;
  const finCardBottom = finCardY0 + finCardH;
  cardShadow(doc, finX, finCardY0, finW, finCardH, R_CARD);
  cardFace(doc, finX, finCardY0, finW, finCardH, R_CARD);

  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6);
  doc.text("PÉRIODE CONCERNÉE", finX + rowPadX, finCardY0 + 11);
  setColor(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(periodLabelFull, finX + rowPadX, finCardY0 + 22);
  setDraw(BORDER);
  doc.setLineWidth(0.2);
  doc.line(finX + rowPadX, finCardY0 + periodBlockH - 2, finX + finW - rowPadX, finCardY0 + periodBlockH - 2);

  y = finCardY0 + periodBlockH;

  const drawFinRow = (
    label: string,
    valueStr: string,
    opts?: {
      bold?: boolean;
      muted?: boolean;
      tone?: "subtle" | "muted";
      line?: boolean;
      fill?: [number, number, number];
      fontSize?: number;
    },
  ) => {
    if (opts?.fill) {
      setFill(opts.fill);
      doc.rect(finX + 1, y, finW - 2, rowH, "F");
    }
    if (opts?.line !== false) {
      setDraw(BORDER);
      doc.setLineWidth(0.2);
      doc.line(finX + rowPadX, y + rowH, finX + finW - rowPadX, y + rowH);
    }
    if (opts?.tone === "muted") setColor(INK_MUTED);
    else if (opts?.muted || opts?.tone === "subtle") setColor(SUBTLE);
    else setColor(INK);
    doc.setFont("helvetica", opts?.bold ? "bold" : "normal");
    const fs = opts?.fontSize ?? (opts?.bold ? 9 : 8.5);
    doc.setFontSize(fs);
    const tyB = y + rowH * 0.58;
    doc.text(label, finX + rowPadX, tyB);
    doc.text(valueStr, finX + finW - rowPadX, tyB, { align: "right" });
    y += rowH;
  };

  for (const r of rows) {
    const display = r.negative
      ? `− ${formatMoneyPdf(Math.abs(r.value), a.currency)}`
      : formatMoneyPdf(r.value, a.currency);
    drawFinRow(r.label, display, { muted: r.muted, bold: false });
  }

  y += 5;
  setDraw(BORDER);
  doc.setLineWidth(0.45);
  doc.line(finX + rowPadX * 0.5, y, finX + finW - rowPadX * 0.5, y);
  y += FIN_DETAIL_TO_TOTALS_GAP - 5;

  drawFinRow("Total dû", formatMoneyPdf(totalDue, a.currency), {
    bold: true,
    fill: [241, 245, 249],
    fontSize: 9.25,
  });

  if (isReceipt) {
    if (aidLandlord) {
      drawFinRow(
        "Aide au logement",
        `− ${formatMoneyPdf(aidEffective, a.currency)}`,
        { muted: true },
      );
    }

    const tenantPaid = Math.max(0, paid - (aidLandlord ? aidEffective : 0) - debtPaid);

    drawFinRow("Paiement locataire", formatMoneyPdf(tenantPaid, a.currency), {});

    if (debtPaid > 0) {
      drawFinRow("Paiement dette", formatMoneyPdf(debtPaid, a.currency), {});
    }

    drawFinRow("Total payé", formatMoneyPdf(paid, a.currency), {
      bold: true,
      fill: [241, 245, 249],
      fontSize: 9.25,
    });

    if (hasCredit) {
      drawFinRow(
        "Crédit reportable",
        `+${formatMoneyPdf(creditBalance, a.currency)}`,
        { tone: "muted" },
      );
    }

    if (isFullyPaid) {
      drawFinRow(hasCredit ? "Total encaissé" : "Montant net payé", formatMoneyPdf(paid, a.currency), {
        bold: true,
        fill: ACCENT_SOFT,
        line: false,
        fontSize: 10,
      });
    } else {
      drawFinRow("Reste dû", formatMoneyPdf(remaining, a.currency), {
        bold: true,
        fill: DANGER_BG,
        line: false,
        fontSize: 9.75,
      });
    }
  }

  if (aidActive) {
    y += 6;
    setColor(SUBTLE);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(aidFs);
    doc.text(aidMention, M, y, {
      maxWidth: CONTENT_W,
      align: "justify",
      lineHeightFactor: 1.2,
    });
    y += Math.ceil(
      doc.getTextDimensions(aidMention, { maxWidth: CONTENT_W, lineHeightFactor: 1.2 }).h,
    );
  }

  // ── Pied sécurité : mini-carte horizontale (pas d’addPage) ────────────────
  const fpReadable = docFingerprint.replace(/(.{4})/g, "$1 ").trim();
  const contentEndBeforeFooter = Math.max(y, finCardBottom);
  const sepY = contentEndBeforeFooter + Math.max(10, g5 * 0.42);
  setDraw(BORDER);
  doc.setLineWidth(0.35);
  doc.line(M, sepY, W - M, sepY);

  const QR_CARD_TOP = sepY + Math.max(5, g5 * 0.14);
  const QR_INSET = 8;
  const QR_DRAW = 50;
  const qxl = M + QR_INSET;
  const qyt = QR_CARD_TOP + 5;
  const tx0 = qxl + QR_DRAW + L.qrTextGap;
  const tw = Math.max(120, CONTENT_W - QR_INSET * 2 - QR_DRAW - L.qrTextGap);
  const ctrlMerged = `${issuedAtDisplay} · Contrôle ${fpReadable} · ${docId}`;
  const motifLine = "Motif reprenant les données d’identification du document émis.";
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  let tySim = qyt + 2;
  tySim += 9;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.25);
  tySim += Math.ceil(
    doc.getTextDimensions(motifLine, { maxWidth: tw, lineHeightFactor: 1.2 }).h,
  );
  tySim += 7;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.25);
  tySim += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6);
  tySim += Math.ceil(
    doc.getTextDimensions(ctrlMerged, { maxWidth: tw, lineHeightFactor: 1.15 }).h,
  );
  tySim += 4;
  const qrBlockBottom = qyt + QR_DRAW + 4;
  const qrCardH = Math.max(50, Math.max(qrBlockBottom - QR_CARD_TOP, tySim - QR_CARD_TOP + 4));

  const QR_CARD_BG: [number, number, number] = [248, 250, 252];
  setFill(QR_CARD_BG);
  doc.roundedRect(M, QR_CARD_TOP, CONTENT_W, qrCardH, 5, 5, "F");
  setDraw(BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(M, QR_CARD_TOP, CONTENT_W, qrCardH, 5, 5, "S");

  drawQrModules(doc, qrPayload, qxl, qyt, QR_DRAW);

  let tyF = qyt + 2;
  setColor(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.text("Code de contrôle du document", tx0, tyF);
  tyF += 9;
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.25);
  doc.text(motifLine, tx0, tyF, { maxWidth: tw, lineHeightFactor: 1.2 });
  tyF += Math.ceil(doc.getTextDimensions(motifLine, { maxWidth: tw, lineHeightFactor: 1.2 }).h);
  setColor(ACCENT);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.25);
  doc.text("Contenu certifié RENTLYA", tx0, tyF);
  tyF += 7;
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6);
  doc.text(ctrlMerged, tx0, tyF, { maxWidth: tw, lineHeightFactor: 1.15 });
  tyF += Math.ceil(
    doc.getTextDimensions(ctrlMerged, { maxWidth: tw, lineHeightFactor: 1.15 }).h,
  );

  const secColBottom = QR_CARD_TOP + qrCardH + 3;
  const footY = H - 29;
  const disclaimer =
    "Conservez ce document comme justificatif de paiement. En cas de litige, présentez-le avec votre contrat de bail.";
  setColor(SUBTLE);
  doc.setFont("helvetica", "italic");
  let discFs = 5.75;
  doc.setFontSize(discFs);
  let discH = Math.ceil(
    doc.getTextDimensions(disclaimer, { maxWidth: CONTENT_W, lineHeightFactor: 1.2 }).h,
  );
  let discY = secColBottom + 2;
  if (discY + discH > footY - 4) {
    discY = Math.max(M + 2, footY - discH - 4);
  }
  while (discY + discH > footY - 3 && discFs > 5.2) {
    discFs -= 0.2;
    doc.setFontSize(discFs);
    discH = Math.ceil(
      doc.getTextDimensions(disclaimer, { maxWidth: CONTENT_W, lineHeightFactor: 1.18 }).h,
    );
    discY = Math.max(M + 2, footY - discH - 4);
  }
  doc.text(disclaimer, M, discY, { maxWidth: CONTENT_W, lineHeightFactor: 1.18 });
  setColor(SUBTLE);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.text("Document généré par RENTLYA", M, footY);
  doc.text(docId, W / 2, footY, { align: "center" });
  doc.text(`Émis le ${format(parseISO(a.issuedOn), "dd/MM/yyyy", { locale: fr })}`, W - M, footY, {
    align: "right",
  });

  const securityFooterBottom = Math.max(secColBottom, discY + discH);
  const minGapAfterFinCard = sepY - finCardBottom;
  (doc as jsPDF & { __rentlyaLayoutProbe?: ReceiptPdfLayoutProbe }).__rentlyaLayoutProbe = {
    pageCount: doc.getNumberOfPages(),
    finCardBottom,
    sepY,
    securityFooterBottom,
    bottomBarY: footY,
    minGapAfterFinCard,
  };
}

export function generateReceiptPdf(a: Args): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  fillReceiptPdfDocument(doc, a);
  return doc.output("blob");
}

/** Exposé pour les tests Vitest (nombre de pages réel jsPDF). */
export function receiptPdfPageCountForTests(a: Args): number {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  fillReceiptPdfDocument(doc, a);
  return doc.getNumberOfPages();
}

/** Garde-fous de layout (une page, écarts pied / carte) — réservé aux tests. */
export function receiptPdfLayoutProbeForTests(a: Args): ReceiptPdfLayoutProbe {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  fillReceiptPdfDocument(doc, a);
  const probe = (doc as jsPDF & { __rentlyaLayoutProbe?: ReceiptPdfLayoutProbe }).__rentlyaLayoutProbe;
  if (!probe) throw new Error("receiptPdfLayoutProbe manquant");
  return probe;
}
