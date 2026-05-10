/**
 * YOUMBIA partner integration — config + visibility helper.
 *
 * UX RULE — PARTENAIRE, PAS PUB:
 * YOUMBIA est présenté comme un partenaire utile à la gestion locative
 * (équipement, services, valorisation des biens), jamais comme une publicité
 * intrusive. Toujours discret, jamais bloquant, jamais dans un parcours
 * critique (paiement, quittance, PDF, document officiel).
 */

import type { Plan } from "@/lib/billing/usePlan";

export const YOUMBIA_PARTNER = {
  enabled: true,
  partnerName: "YOUMBIA",
  partnerLabel: "Partenaire",
  url: "https://www.youmbia.com",
  trackingEnabled: true,
} as const;

export type PartnerPlacement =
  | "dashboard"
  | "action_center"
  | "property_performance"
  | "empty_state";

const ALLOWED_PLACEMENTS: ReadonlySet<PartnerPlacement> = new Set([
  "dashboard",
  "action_center",
  "property_performance",
  "empty_state",
]);

/** Contexts that explicitly forbid any partner card. */
export type PartnerCriticalContext =
  | "payment"
  | "receipt"
  | "pdf"
  | "official_document";

export interface ShouldShowYoumbiaParams {
  placement: PartnerPlacement;
  /** Optional — partner cards are NOT pubs, PRO users may still see them. */
  userPlan?: Plan | null;
  /** Optional — explicit critical context disables the card. */
  context?: PartnerCriticalContext | null;
}

/**
 * Single source of truth: should YOUMBIA partner card render here?
 * - Disabled if global flag off
 * - Disabled if placement not allowed
 * - Disabled if explicit critical context (payment / receipt / PDF / doc)
 * - PRO users are NOT excluded (it's a useful partner, not an ad)
 */
export function shouldShowYoumbiaPartnerCard(
  params: ShouldShowYoumbiaParams,
): boolean {
  if (!YOUMBIA_PARTNER.enabled) return false;
  if (!params || !params.placement) return false;
  if (!ALLOWED_PLACEMENTS.has(params.placement)) return false;
  if (params.context) return false;
  // userPlan intentionally not used to gate visibility.
  return true;
}
