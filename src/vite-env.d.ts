/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ANALYTICS_ENABLED?: string;
  readonly VITE_ANALYTICS_ALLOW_P1_EVENTS?: string;
  readonly VITE_ANALYTICS_SAMPLE_RATE?: string;
  readonly VITE_ANALYTICS_ENVIRONMENT?: string;
  /** Clé projet PostHog (staging par défaut côté équipe). */
  readonly VITE_ANALYTICS_KEY?: string;
  /** API host PostHog, ex. https://eu.i.posthog.com */
  readonly VITE_ANALYTICS_HOST?: string;
  readonly VITE_APP_VERSION?: string;
}
