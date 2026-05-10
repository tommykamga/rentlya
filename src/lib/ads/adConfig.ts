// Central ads configuration. Frontend-only stub — no AdMob yet.
// Architecture is ready to be swapped for real network integration later.

import type { Plan } from "@/lib/billing/usePlan";

/** Master kill-switch. Flip to false to disable all ads everywhere. */
export const ADS_ENABLED = true;

/** Whether free users see ads. PRO users NEVER see ads, regardless. */
export const SHOW_ADS_FOR_FREE_USERS = true;

/** Known ad slot identifiers. Used to map placements to creatives later. */
export type AdPlacement =
  | "dashboard_below_kpi"
  | "dashboard_below_insights"
  | "action_center_after_actions"
  | "properties_list_bottom";

export const AD_PLACEMENTS: Record<AdPlacement, AdPlacement> = {
  dashboard_below_kpi: "dashboard_below_kpi",
  dashboard_below_insights: "dashboard_below_insights",
  action_center_after_actions: "action_center_after_actions",
  properties_list_bottom: "properties_list_bottom",
};

/**
 * Single source of truth: should we render an ad for this user?
 * - Never for PRO (or trial PRO).
 * - Never if ADS_ENABLED is false.
 * - Never if free-user ads are disabled.
 * - Never if the plan is unknown (avoid crash on bootstrap).
 */
export function shouldShowAds(userPlan: Plan | null | undefined): boolean {
  if (!ADS_ENABLED) return false;
  if (!userPlan) return false;
  if (userPlan === "pro") return false;
  if (!SHOW_ADS_FOR_FREE_USERS) return false;
  return true;
}

// ---- Mock creative pool (placeholder until real network is wired) --------
export interface AdCreative {
  id: string;
  title: string;
  description: string;
  cta: string;
  href?: string;
}

const MOCK_CREATIVES: Record<AdPlacement, AdCreative> = {
  dashboard_below_kpi: {
    id: "mock-insurance",
    title: "Assurance loyers impayés",
    description: "Protégez vos revenus locatifs en quelques minutes.",
    cta: "Découvrir",
  },
  dashboard_below_insights: {
    id: "mock-comptable",
    title: "Un comptable spécialisé LMNP",
    description: "Optimisez votre fiscalité locative en toute sérénité.",
    cta: "Découvrir",
  },
  action_center_after_actions: {
    id: "mock-diagnostic",
    title: "Diagnostics immobiliers express",
    description: "DPE, électricité, gaz — devis en moins de 24 h.",
    cta: "Découvrir",
  },
  properties_list_bottom: {
    id: "mock-travaux",
    title: "Artisans vérifiés près de chez vous",
    description: "Devis travaux locatifs, sans engagement.",
    cta: "Découvrir",
  },
};

/** Returns a creative for a placement, or null if none available. */
export function getAdCreative(placement: AdPlacement): AdCreative | null {
  return MOCK_CREATIVES[placement] ?? null;
}
