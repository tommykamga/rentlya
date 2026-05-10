// Rent revision policy.
//
// On 2026-01-01 every active lease was raised by +1000 (currency unit).
// The current value stored in `leases.rent` is the NEW rent. For any month
// strictly before 2026-01-01, the historical rent is `rent - 1000`.
//
// This module centralizes that logic so generation, UI summaries, and PDFs
// stay consistent.

export const RENT_REVISION_DATE = "2026-01-01";
export const RENT_REVISION_DELTA = 1000;

type LeaseLike = {
  rent: number | string | null | undefined;
  charges?: number | string | null | undefined;
  start_date?: string | null;
  /** Currency context — the legacy 2026-01-01 +1000 revision only applies to XAF leases. */
  currency?: string | null;
  properties?: { currency?: string | null } | null;
};

/** Minimal shape of a row from `rent_revisions` used by the resolver. */
export type RevisionLike = {
  effective_date: string; // YYYY-MM-DD
  new_rent: number | string;
  new_charges?: number | string | null;
};

/** True if this lease is in the legacy XAF revision scope. */
function isLegacyXafLease(lease: LeaseLike): boolean {
  const cur = lease.currency ?? lease.properties?.currency ?? null;
  return cur === "XAF";
}

/**
 * Pick the most recent DB revision applicable to a period (effective_date <= ps),
 * or null if none.
 */
function pickDbRevision(
  revisions: RevisionLike[] | undefined | null,
  ps: Date,
): RevisionLike | null {
  if (!revisions || revisions.length === 0) return null;
  let chosen: RevisionLike | null = null;
  for (const r of revisions) {
    if (!r?.effective_date) continue;
    const ed = new Date(r.effective_date + "T00:00:00");
    if (isNaN(ed.getTime())) continue;
    if (ed <= ps) {
      if (!chosen || r.effective_date > chosen.effective_date) chosen = r;
    }
  }
  return chosen;
}

/** Returns the monthly rent (rent only, no charges) applicable for a given period. */
export function getMonthlyRentAt(
  lease: LeaseLike,
  periodStart: Date | string,
  revisions?: RevisionLike[] | null,
): number {
  const ps =
    typeof periodStart === "string"
      ? new Date(periodStart + "T00:00:00")
      : periodStart;

  // 1) DB revisions take priority when one applies.
  const dbRev = pickDbRevision(revisions, ps);
  if (dbRev) return Number(dbRev.new_rent ?? 0);

  // 2) Legacy hard-coded 2026-01-01 +1000 XAF rule (preserves existing receipts).
  const baseRent = Number(lease.rent ?? 0);
  if (!isLegacyXafLease(lease)) return baseRent;
  const revision = new Date(RENT_REVISION_DATE + "T00:00:00");
  if (ps < revision) {
    return Math.max(0, baseRent - RENT_REVISION_DELTA);
  }
  return baseRent;
}

/** Returns the monthly charges applicable for a given period. */
export function getMonthlyChargesAt(
  lease: LeaseLike,
  periodStart: Date | string,
  revisions?: RevisionLike[] | null,
): number {
  const ps =
    typeof periodStart === "string"
      ? new Date(periodStart + "T00:00:00")
      : periodStart;
  const dbRev = pickDbRevision(revisions, ps);
  if (dbRev) return Number(dbRev.new_charges ?? 0);
  return Number(lease.charges ?? 0);
}

/** Returns rent + charges for a given period. */
export function getMonthlyAmountAt(
  lease: LeaseLike,
  periodStart: Date | string,
  revisions?: RevisionLike[] | null,
): number {
  return (
    getMonthlyRentAt(lease, periodStart, revisions) +
    getMonthlyChargesAt(lease, periodStart, revisions)
  );
}

/**
 * Sum of monthly amounts owed from `lease.start_date` (or the provided start)
 * up to and including the current month, applying the revision rule.
 */
export function totalDueForLease(
  lease: LeaseLike,
  until: Date = new Date(),
  revisions?: RevisionLike[] | null,
): number {
  if (!lease.start_date) return 0;
  const start = new Date(lease.start_date + "T00:00:00");
  if (isNaN(start.getTime())) return 0;
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const stop = new Date(until.getFullYear(), until.getMonth(), 1);
  let total = 0;
  while (cursor <= stop) {
    total += getMonthlyAmountAt(lease, cursor, revisions);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return total;
}

/** Whether a lease has been impacted by the 2026-01-01 revision (i.e. started before, XAF only). */
export function hasRevisionImpact(lease: LeaseLike): boolean {
  if (!isLegacyXafLease(lease)) return false;
  if (!lease.start_date) return false;
  return lease.start_date < RENT_REVISION_DATE;
}
