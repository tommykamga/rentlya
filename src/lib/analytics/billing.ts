import type { app_role } from "@/types/db";

/** Aligné sur `UpgradeReason` — ouverture paywall / upgrade modal. */
export const ANALYTICS_BILLING_FEATURE_GATES = [
  "properties_limit",
  "pro_insight",
  "advanced_feature",
  "generic",
] as const;

/** Rôles invitation / membre (pas d’email dans les props analytics). */
export const ANALYTICS_INVITE_ROLES = ["owner", "manager", "accountant", "viewer"] as const satisfies readonly app_role[];

/** Buckets d’erreur refus d’essai (P1) — pas de message libre. */
export const ANALYTICS_TRIAL_DENIED_BUCKETS = [
  "trial_already_used",
  "not_authenticated",
  "unknown",
] as const;
