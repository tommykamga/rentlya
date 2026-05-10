import posthog from "posthog-js";
import type { AnalyticsEnvelope, AnalyticsProvider } from "./types";

let posthogInitialized = false;

function initPosthogOnce(apiKey: string, apiHost: string, environment: string): void {
  if (posthogInitialized) return;
  posthogInitialized = true;

  posthog.init(apiKey, {
    api_host: apiHost,
    persistence: "memory",
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
    enable_heatmaps: false,
    capture_heatmaps: false,
    disable_surveys: true,
    /** Pas de profils personne / identify — événements whitelist uniquement. */
    person_profiles: "never",
    loaded: () => {},
  });

  posthog.register({
    analytics_environment: environment,
    app: "rentlya",
  });
}

function envelopeToProperties(envelope: AnalyticsEnvelope): Record<string, unknown> {
  const { payload, context, category, priority, schemaVersion } = envelope;
  return {
    ...payload,
    analytics_category: category,
    analytics_priority: priority,
    analytics_schema_version: schemaVersion,
    context_locale: context.locale,
    context_platform: context.platform,
    context_app_version: context.app_version,
    context_taxonomy_version: context.taxonomy_version,
    context_sent_at: context.sent_at,
  };
}

/**
 * Provider PostHog — **seul** fichier du projet qui importe `posthog-js`.
 * Brancher via `setAnalyticsProvider(createPosthogAnalyticsProvider(...))` (bootstrap).
 */
export function createPosthogAnalyticsProvider(config: {
  apiKey: string;
  apiHost: string;
  environment: string;
}): AnalyticsProvider {
  return {
    track(envelope: AnalyticsEnvelope): void {
      initPosthogOnce(config.apiKey, config.apiHost, config.environment);
      posthog.capture(envelope.eventName, envelopeToProperties(envelope));
    },
    reset(): void {
      if (posthogInitialized) posthog.reset();
    },
  };
}
