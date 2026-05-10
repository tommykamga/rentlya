import { describe, it, expect } from "vitest";
import { buildNoticeBreakdown } from "./payment-notices";
import type { LeaseInput } from "./tenant-situation";
import type { LedgerPaymentInput } from "./finance/ledgerEngine";
import type { RepaymentPlan } from "./repayment-plans";

const baseLease: LeaseInput = {
  id: "lease-1",
  tenant_id: "t1",
  property_id: "p1",
  start_date: "2026-01-01",
  end_date: null,
  rent: 1000,
  charges: 0,
  due_day: 5,
  frequency: "monthly",
  currency: "EUR",
  housing_aid_enabled: false,
  housing_aid_amount: 0,
  housing_aid_payee: "landlord",
  housing_aid_start_date: null,
  housing_aid_end_date: null,
};

describe("payment notices — ledger-only breakdown", () => {
  it("avis sans aide ni dette → net = expectedTotal (pas de déduction aide attendue)", () => {
    const r = buildNoticeBreakdown({
      lease: baseLease,
      targetMonth: new Date(2026, 6, 1), // July 2026
      currency: "EUR",
      payments: [],
      plans: [],
      allocations: [],
    });
    expect(r.breakdown.upcoming.net).toBe(1000);
    expect(r.breakdown.upcoming.aid).toBe(0);
  });

  it("avis avec aide attendue non encaissée → aid>0 mais net inchangé", () => {
    const lease = { ...baseLease, housing_aid_enabled: true, housing_aid_amount: 300, housing_aid_payee: "landlord" };
    const r = buildNoticeBreakdown({
      lease,
      targetMonth: new Date(2026, 6, 1),
      currency: "EUR",
      payments: [],
      plans: [],
      allocations: [],
    });
    expect(r.breakdown.upcoming.aid).toBe(300);
    expect(r.breakdown.upcoming.net).toBe(1000);
  });

  it("avis avec aide encaissée (cat=aid) → aid_received > 0, total_paid augmente", () => {
    const lease = { ...baseLease, housing_aid_enabled: true, housing_aid_amount: 300, housing_aid_payee: "landlord" };
    const r = buildNoticeBreakdown({
      lease,
      targetMonth: new Date(2026, 6, 1),
      currency: "EUR",
      payments: [
        { amount: 300, category: "aid", period_start: "2026-07-01", lease_id: "lease-1" },
      ] as LedgerPaymentInput[],
      plans: [],
      allocations: [],
    });
    expect(r.breakdown.upcoming.aid_received).toBe(300);
    expect(r.breakdown.upcoming.total_paid).toBe(300);
  });

  it("avis avec dette bundlée → total_due inclut expectedDebt et dette visible séparément", () => {
    const r = buildNoticeBreakdown({
      lease: baseLease,
      targetMonth: new Date(2026, 6, 1),
      currency: "EUR",
      payments: [],
      plans: [
        {
          id: "plan1",
          entity_id: "e1",
          tenant_id: "t1",
          lease_id: "lease-1",
          total_debt: 1500,
          monthly_amount: 250,
          start_date: "2026-07-01",
          end_date: null,
          include_in_rent: true,
          status: "active",
          note: null,
          created_at: "2026-07-01",
          updated_at: "2026-07-01",
        },
      ] as RepaymentPlan[],
      allocations: [],
    });
    expect(r.breakdown.upcoming.debt).toBe(250);
    expect(r.breakdown.upcoming.total_due).toBe(1250);
    expect(r.breakdown.upcoming.net).toBe(1250);
  });

  it("dette non bundlée → n'augmente jamais le dû", () => {
    const r = buildNoticeBreakdown({
      lease: baseLease,
      targetMonth: new Date(2026, 6, 1),
      currency: "EUR",
      payments: [],
      plans: [
        {
          id: "plan1",
          entity_id: "e1",
          tenant_id: "t1",
          lease_id: "lease-1",
          total_debt: 1500,
          monthly_amount: 250,
          start_date: "2026-07-01",
          end_date: null,
          include_in_rent: false,
          status: "active",
          note: null,
          created_at: "2026-07-01",
          updated_at: "2026-07-01",
        },
      ] as RepaymentPlan[],
      allocations: [],
    });
    expect(r.breakdown.upcoming.debt).toBe(0);
    expect(r.breakdown.upcoming.net).toBe(1000);
  });
});

