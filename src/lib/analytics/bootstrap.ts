import { getAnalyticsFlags } from "./flags";
import { noopAnalyticsProvider } from "./noopProvider";
import { setAnalyticsProvider } from "./track";

/** Hôte d’ingestion PostHog par défaut (EU). Utilisé si `VITE_ANALYTICS_HOST` est absent. */
export const POSTHOG_DEFAULT_API_HOST = "https://eu.i.posthog.com";

function readApiKey(): string {
  const raw = import.meta.env.VITE_ANALYTICS_KEY;
  return typeof raw === "string" ? raw.trim() : "";
}

function readApiHost(): string {
  const raw = import.meta.env.VITE_ANALYTICS_HOST;
  if (typeof raw === "string" && raw.trim().length > 0) return raw.trim().replace(/\/$/, "");
  return POSTHOG_DEFAULT_API_HOST;
}

/**
 * Initialise le provider analytics (PostHog) **uniquement** si activé + clé présente.
 * Sinon reste sur `noopAnalyticsProvider` — aucun SDK chargé, aucun `posthog.init`.
 */
export async function initAnalyticsProviderFromEnv(): Promise<void> {
  const flags = getAnalyticsFlags();
  const apiKey = readApiKey();

  if (!flags.enabled || !apiKey) {
    setAnalyticsProvider(noopAnalyticsProvider);
    return;
  }

  const { createPosthogAnalyticsProvider } = await import("./posthogProvider");
  setAnalyticsProvider(
    createPosthogAnalyticsProvider({
      apiKey,
      apiHost: readApiHost(),
      environment: flags.environment,
    }),
  );
}
