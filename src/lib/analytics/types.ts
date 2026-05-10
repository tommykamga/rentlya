/**
 * Contrats runtime Sprint 9.2.0 — aucun SDK analytics ici.
 */

export const ANALYTICS_EVENT_NAMES = [
  "onboarding.started",
  "onboarding.step_completed",
  "onboarding.completed",
  "entity.created",
  "property.created",
  "tenant.created",
  "lease.created",
  "payment.recorded",
  "receipt.flow_opened",
  "receipt.pdf_generated",
  "action_center.viewed",
  "action_center.cta_clicked",
  "billing.paywall_opened",
  "billing.trial_started",
  "billing.trial_denied",
  "invite.sent",
  "invite.accepted",
] as const;

export type AnalyticsEventName = (typeof ANALYTICS_EVENT_NAMES)[number];

export type AnalyticsCategory =
  | "identity"
  | "onboarding"
  | "billing"
  | "activation"
  | "value"
  | "navigation"
  | "engagement"
  | "system";

export type AnalyticsPriority = "p0" | "p1" | "p2";

/** Version du schéma d’enveloppe côté client (incrémenter lors d’un changement breaking). */
export const ANALYTICS_ENVELOPE_SCHEMA_VERSION = 1 as const;

export type AllowedPropSpec = {
  readonly key: string;
  /** Types JSON autorisés pour privacy-first (pas d’objets imbriqués arbitraires). */
  readonly valueType: "string" | "number" | "boolean";
  readonly optional?: boolean;
  /** Si défini, la chaîne doit être une de ces valeurs (source, taxonomies, etc.). */
  readonly enumValues?: readonly string[];
  /** Pour valueType "number" : entier et bornes optionnelles. */
  readonly numberInteger?: boolean;
  readonly numberMin?: number;
  readonly numberMax?: number;
};

export type AnalyticsRegistryEntry = {
  readonly category: AnalyticsCategory;
  readonly priority: AnalyticsPriority;
  readonly allowedProps: readonly AllowedPropSpec[];
  readonly sampleEligible: boolean;
  readonly schemaVersion: number;
};

export type AnalyticsPayload = Record<string, string | number | boolean | null>;

export type AnalyticsContext = {
  readonly locale: string;
  readonly platform: string;
  readonly app_version: string;
  readonly taxonomy_version: string;
  readonly sent_at: string;
};

export type AnalyticsEnvelope = {
  readonly eventName: AnalyticsEventName;
  readonly category: AnalyticsCategory;
  readonly priority: AnalyticsPriority;
  readonly schemaVersion: number;
  readonly payload: AnalyticsPayload;
  readonly context: AnalyticsContext;
};

export type AnalyticsTrackResult =
  | { readonly ok: true; readonly mode: "noop_disabled" | "noop_provider" | "delivered" | "sampled_out" }
  | { readonly ok: false; readonly reason: string };

export interface AnalyticsProvider {
  track(envelope: AnalyticsEnvelope): void | Promise<void>;
  identify?(userId: string, traits?: AnalyticsPayload): void | Promise<void>;
  reset?(): void | Promise<void>;
}
