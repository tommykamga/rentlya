import type { AnalyticsEnvelope, AnalyticsProvider } from "./types";

/**
 * Provider sans effet : aucune requête réseau, aucun side-effect.
 */
export const noopAnalyticsProvider: AnalyticsProvider = {
  track(_envelope: AnalyticsEnvelope): void {
    /* intentionally empty */
  },
  identify(): void {
    /* intentionally empty */
  },
  reset(): void {
    /* intentionally empty */
  },
};
