import { describe, it, expect } from "vitest";
import {
  generateReceiptPdf,
  receiptPdfLayoutProbeForTests,
  receiptPdfPageCountForTests,
} from "./pdf";
import type { currency_code, receipt_type } from "@/types/db";

function baseArgs(over: Partial<Parameters<typeof generateReceiptPdf>[0]>) {
  return {
    type: "receipt" as receipt_type,
    number: "RCP-TEST-001",
    entityName: "SCI Les Jardins de la Méditerranée et Associés",
    entityAddress: "12 avenue des Champs-Élysées, immeuble Le Parvis, bâtiment B",
    entityPhone: "+33 6 12 34 56 78",
    entityEmail: "contact@example.com",
    tenantName: "Marie-Claude de la Rochefoucauld-Duplessis",
    tenantPhone: "+33 7 98 76 54 32",
    leaseReference: "A1B2C3D4E5",
    propertyName: "Appartement T4 — Résidence Les Ormes phase II",
    propertyAddress: "45 rue Victor-Hugo, résidence Les Ormes, entrée C, 3e étage porte 12",
    propertyCity: "Lyon",
    propertyCountry: "FR",
    propertyType: "apartment" as const,
    propertyRooms: 4,
    propertyArea: 92,
    residenceName: "Les Ormes II",
    amount: 1850,
    rent: 1200,
    charges: 150,
    paid: 1850,
    currency: "EUR" as currency_code,
    periodStart: "2026-06-01",
    periodEnd: "2026-06-30",
    issuedOn: "2026-06-15",
    ...over,
  } as Parameters<typeof generateReceiptPdf>[0];
}

describe("generateReceiptPdf — une seule page A4", () => {
  const assertLayoutGuards = (a: Parameters<typeof generateReceiptPdf>[0]) => {
    const p = receiptPdfLayoutProbeForTests(a);
    expect(p.pageCount).toBe(1);
    expect(p.minGapAfterFinCard).toBeGreaterThan(6);
    expect(p.sepY).toBeGreaterThan(p.finCardBottom);
    expect(p.bottomBarY).toBeGreaterThanOrEqual(p.securityFooterBottom);
  };

  it("quittance payée (ledger complet)", () => {
    const a = baseArgs({
      ledgerMonth: {
        expectedCurrent: 1350,
        expectedDebt: 0,
        expectedTotal: 1350,
        collectedCurrent: 1350,
        collectedDebt: 0,
        collectedTotal: 1350,
        remainingCurrent: 0,
        remainingDebt: 0,
        remainingTotal: 0,
      },
    });
    expect(receiptPdfPageCountForTests(a)).toBe(1);
    assertLayoutGuards(a);
    expect(generateReceiptPdf(a).size).toBeGreaterThan(500);
  });

  it("quittance avec crédit (surpaiement)", () => {
    const a = baseArgs({
      ledgerMonth: {
        expectedCurrent: 1000,
        expectedDebt: 0,
        expectedTotal: 1000,
        collectedCurrent: 1200,
        collectedDebt: 0,
        collectedTotal: 1200,
        remainingCurrent: 0,
        remainingDebt: 0,
        remainingTotal: 0,
      },
    });
    expect(receiptPdfPageCountForTests(a)).toBe(1);
    assertLayoutGuards(a);
  });

  it("paiement partiel + dette + aide bailleur", () => {
    const a = baseArgs({
      ledgerMonth: {
        expectedCurrent: 900,
        expectedDebt: 200,
        expectedTotal: 1100,
        collectedCurrent: 400,
        collectedDebt: 100,
        collectedTotal: 500,
        remainingCurrent: 500,
        remainingDebt: 100,
        remainingTotal: 600,
        aidExpected: 150,
        aidReceived: 150,
      },
      housingAidPayee: "landlord" as const,
      housingAidType: "APL",
      debtPaid: 100,
    });
    expect(receiptPdfPageCountForTests(a)).toBe(1);
    assertLayoutGuards(a);
  });

  it("avis d’échéance + aide attendue", () => {
    const a = baseArgs({
      type: "notice" as receipt_type,
      ledgerMonth: undefined,
      amount: 1300,
      rent: 1100,
      charges: 200,
      paid: 0,
      housingAidExpected: 200,
      housingAidReceived: 0,
      housingAidPayee: "tenant" as const,
      housingAidType: "CAF",
    });
    expect(receiptPdfPageCountForTests(a)).toBe(1);
    assertLayoutGuards(a);
  });
});
