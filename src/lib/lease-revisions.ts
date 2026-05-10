// Multi-revision rent helpers (DB-backed) — composes with the legacy
// hard-coded RENT_REVISION_DATE rule from rent-revision.ts so we don't
// break existing receipts / history.

import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import {
  RENT_REVISION_DATE,
  RENT_REVISION_DELTA,
  getMonthlyAmountAt as legacyMonthlyAmountAt,
} from "./rent-revision";

export type RentRevision = {
  id: string;
  lease_id: string;
  effective_date: string; // YYYY-MM-DD
  previous_rent: number;
  new_rent: number;
  previous_charges: number;
  new_charges: number;
  reason: string | null;
};

type LeaseLike = {
  id?: string;
  rent: number | string | null | undefined;
  charges?: number | string | null | undefined;
  start_date?: string | null;
};

const cache = new Map<string, RentRevision[]>();

type RentRevisionRow = Tables<"rent_revisions">;

function asRentRevisionRows(data: unknown): RentRevisionRow[] {
  return Array.isArray(data) ? (data as RentRevisionRow[]) : [];
}

export async function fetchRevisions(leaseId: string, force = false): Promise<RentRevision[]> {
  if (!force && cache.has(leaseId)) return cache.get(leaseId)!;
  const { data } = await supabase
    .from("rent_revisions")
    .select("*")
    .eq("lease_id", leaseId)
    .order("effective_date", { ascending: true });
  const rows = asRentRevisionRows(data) as unknown as RentRevision[];
  cache.set(leaseId, rows);
  return rows;
}

export function clearRevisionCache(leaseId?: string) {
  if (leaseId) cache.delete(leaseId);
  else cache.clear();
}

/**
 * Compute (rent, charges) applicable for a given period, taking DB revisions
 * AND the legacy 2026-01-01 +1000 rule into account.
 *
 * Logic:
 *  - If any DB revision exists with effective_date <= periodStart, use the
 *    most recent one as the "current" rent/charges.
 *  - Otherwise, fall back to the legacy lease.rent / lease.charges and apply
 *    the hard-coded 2026-01-01 -1000 adjustment for periods strictly before
 *    that date (matches existing receipts).
 */
export function getAmountForPeriod(
  lease: LeaseLike,
  revisions: RentRevision[],
  periodStart: Date | string,
): { rent: number; charges: number; total: number } {
  const ps =
    typeof periodStart === "string"
      ? new Date(periodStart + "T00:00:00")
      : new Date(periodStart);

  // DB revisions take priority when one applies on/before this period.
  const applicable = revisions
    .filter((r) => new Date(r.effective_date + "T00:00:00") <= ps)
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date))
    .pop();

  if (applicable) {
    const rent = Number(applicable.new_rent ?? 0);
    const charges = Number(applicable.new_charges ?? 0);
    return { rent, charges, total: rent + charges };
  }

  // Fall back to legacy rule (preserves existing receipts).
  const total = legacyMonthlyAmountAt(lease, ps);
  const charges = Number(lease.charges ?? 0);
  const rent = Math.max(0, total - charges);
  return { rent, charges, total };
}

export { RENT_REVISION_DATE, RENT_REVISION_DELTA };
