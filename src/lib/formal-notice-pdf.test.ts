import { describe, it, expect, vi } from "vitest";
import { installJsPdfMock } from "./__tests__/pdf-jspdf-mock";

describe("formal-notice-pdf — doctrine ledger", () => {
  it("affiche la ligne 'Dont dette' si remainingDebt est fourni", async () => {
    vi.resetModules();
    const m = installJsPdfMock();
    const { generateFormalNoticePdf } = await import("./formal-notice-pdf");

    generateFormalNoticePdf({
      reference: "MD-001",
      issuedOn: "2026-07-10",
      deadlineDate: "2026-07-20",
      entityName: "Bailleur",
      entityCity: "Paris",
      tenantName: "Jean Dupont",
      propertyName: "Appartement 1",
      propertyAddress: "1 rue de la Paix",
      unpaidMonths: [
        {
          periodStart: "2026-06-01",
          due: 1000,
          paid: 200,
          remaining: 800,
          status: "late",
          aid: 0,
          paidTenant: 200,
        } as unknown,
      ],
      totalDue: 1000,
      totalPaid: 200,
      remaining: 800,
      remainingDebt: 250,
      ledgerTotals: {
        remainingDebt: 250,
        remainingTotal: 800,
      },
      currency: "EUR" as unknown as import("@/types/db").currency_code,
    });

    const text = m.flattenText();
    expect(text).toContain("MISE EN DEMEURE DE PAYER");
    expect(text).toContain("Reste dû");
    expect(text).toContain("Dont dette (dans le reste dû)");
    // Montants formatés
    expect(text).toContain("1 000,00 €"); // total dû
    expect(text).toContain("200,00 €"); // total payé
    expect(text).toContain("800,00 €"); // reste dû
    expect(text).toContain("250,00 €"); // dont dette
  });

  it("ne montre pas la ligne dette si remainingDebt absent/0", async () => {
    vi.resetModules();
    const m = installJsPdfMock();
    const { generateFormalNoticePdf } = await import("./formal-notice-pdf");

    generateFormalNoticePdf({
      reference: "MD-002",
      issuedOn: "2026-07-10",
      deadlineDate: "2026-07-20",
      entityName: "Bailleur",
      entityCity: "Paris",
      tenantName: "Jean Dupont",
      propertyName: "Appartement 1",
      propertyAddress: "1 rue de la Paix",
      unpaidMonths: [
        {
          periodStart: "2026-06-01",
          due: 1000,
          paid: 200,
          remaining: 800,
          status: "late",
          aid: 0,
          paidTenant: 200,
        } as unknown,
      ],
      totalDue: 1000,
      totalPaid: 200,
      remaining: 800,
      currency: "EUR" as unknown as import("@/types/db").currency_code,
    });

    const text = m.flattenText();
    expect(text).not.toContain("Dont dette (dans le reste dû)");
  });
});

