import { describe, it, expect } from "vitest";
import type { LedgerLeaseInput, LedgerPaymentInput } from "./finance/ledgerEngine";
import { buildFormalNoticeFromLedger } from "./formal-notice";

describe("buildFormalNoticeFromLedger (Sprint 5.1)", () => {
  it("totalDue, totalPaid et remaining ne portent que sur les mois retenus dans unpaidMonths", () => {
    const lease: LedgerLeaseInput = {
      id: "l1",
      tenant_id: "t1",
      start_date: "2026-01-01",
      end_date: null,
      rent: 400,
      charges: 100,
      due_day: 5,
      frequency: "monthly",
      housing_aid_enabled: false,
    };
    const today = new Date("2026-03-20");
    const payments: LedgerPaymentInput[] = [
      {
        amount: 500,
        category: "rent",
        period_start: "2026-01-01",
        paid_on: "2026-01-04",
        lease_id: "l1",
      },
    ];
    const r = buildFormalNoticeFromLedger({
      lease,
      payments,
      today,
    });
    expect(r.unpaidMonths.length).toBeGreaterThanOrEqual(1);
    expect(r.totalDue).toBe(r.unpaidMonths.reduce((s, m) => s + m.due, 0));
    expect(r.totalPaid).toBe(r.unpaidMonths.reduce((s, m) => s + m.paid, 0));
    expect(r.remaining).toBe(r.unpaidMonths.reduce((s, m) => s + m.remaining, 0));
    expect(r.remaining).toBeCloseTo(r.remainingCurrent + r.remainingDebt, 5);
  });
});
