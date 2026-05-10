/**
 * Interface provider minimaliste — implémentations réelles (PostHog, noop, etc.).
 */

export type { AnalyticsProvider } from "./types";
export { createPosthogAnalyticsProvider } from "./posthogProvider";
export { initAnalyticsProviderFromEnv } from "./bootstrap";
