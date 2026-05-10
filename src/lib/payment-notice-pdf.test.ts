import { describe, it, expect, vi } from "vitest";
import { installJsPdfMock } from "./__tests__/pdf-jspdf-mock";

describe("payment-notice-pdf — doctrine ledger", () => {
  it("affiche expectedCurrent/expectedDebt/expectedTotal + aide attendue (info) + aide encaissée + déjà encaissé + reste à payer", async () => {
    vi.resetModules();
    const m = installJsPdfMock();
    const { generateNoticePdf } = await import("./payment-notice-pdf");

    generateNoticePdf({
      number: "N-001",
      entityName: "Bailleur",
      entityCity: "Paris",
      tenantName: "Jean Dupont",
      propertyName: "Appartement 1",
      periodStart: "2026-07-01",
      periodEnd: "2026-07-31",
      issuedOn: "2026-07-01",
      dueDate: "2026-07-05",
      currency: "EUR" as unknown as import("@/types/db").currency_code,
      total: 1300,
      breakdown: {
        arrears: [],
        upcoming: {
          label: "juillet 2026",
          rent: 1000,
          charges: 0,
          aid: 300,
          aid_payee: "landlord",
          net: 1250,
          // champs legacy ledger (issus de buildNoticeBreakdown) — doivent être ignorés si ledgerMonth est présent
          debt: 250,
          total_due: 1250,
          aid_received: 100,
          total_paid: 400,
          remaining: 850,
          remaining_debt: 200,
          // Sprint 4 — ledger-first (prioritaire)
          ledgerMonth: {
            expectedDebt: 300,
            expectedTotal: 1300,
            collectedTotal: 500,
            remainingTotal: 800,
            remainingDebt: 100,
            aidExpected: 350,
            aidReceived: 120,
          },
        } as unknown,
      } as unknown,
      customMessage: null,
    });

    const text = m.flattenText();
    expect(text).toContain("AVIS D'ÉCHÉANCE");
    expect(text).toContain("Dette bundlée");
    expect(text).toContain("Total dû");
    expect(text).toContain("Aide attendue (info)");
    expect(text).toContain("Aide encaissée");
    expect(text).toContain("Déjà encaissé");
    expect(text).toContain("Reste à payer");
    expect(text).toContain("Reste dette (dans le total)");

    // Montants formatés — priorité ledgerMonth
    expect(text).toContain("300,00 €"); // dette bundlée (ledgerMonth.expectedDebt)
    expect(text).toContain("1 300,00 €"); // total dû (ledgerMonth.expectedTotal)
    expect(text).toContain("350,00 €"); // aide attendue (ledgerMonth.aidExpected)
    expect(text).toContain("120,00 €"); // aide encaissée (ledgerMonth.aidReceived)
    expect(text).toContain("500,00 €"); // déjà encaissé (ledgerMonth.collectedTotal)
    expect(text).toContain("800,00 €"); // reste à payer (ledgerMonth.remainingTotal)
    expect(text).toContain("100,00 €"); // reste dette (ledgerMonth.remainingDebt)

    // TOTAL À RÉGLER (utilise args.total) — on vérifie aussi le format
    expect(text).toContain("TOTAL À RÉGLER");
    expect(text).toContain("1 300,00 €");
  });

  it("n'affiche pas d'aide attendue si aid=0 (et ne déduit jamais du dû)", async () => {
    vi.resetModules();
    const m = installJsPdfMock();
    const { generateNoticePdf } = await import("./payment-notice-pdf");

    generateNoticePdf({
      number: "N-002",
      entityName: "Bailleur",
      tenantName: "Jean Dupont",
      propertyName: "Appartement 1",
      periodStart: "2026-07-01",
      periodEnd: "2026-07-31",
      issuedOn: "2026-07-01",
      dueDate: "2026-07-05",
      currency: "EUR" as unknown as import("@/types/db").currency_code,
      total: 1000,
      breakdown: {
        arrears: [],
        upcoming: {
          label: "juillet 2026",
          rent: 1000,
          charges: 0,
          aid: 0,
          aid_payee: "landlord",
          net: 1000,
          total_due: 1000,
          // pas d'info aide encaissée ici
          total_paid: 0,
          remaining: 1000,
        } as unknown,
      } as unknown,
      customMessage: null,
    });

    const text = m.flattenText();
    expect(text).not.toContain("Aide attendue (info)");
    // et on a bien une ligne "Total dû" (dû = total_due)
    expect(text).toContain("Total dû");
  });
});

