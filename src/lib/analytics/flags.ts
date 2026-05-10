/**
 * Feature flags analytics — uniquement import.meta.env (pas de localStorage).
 * Variables Vite : préfixe VITE_ obligatoire pour exposition client.
 */

export type AnalyticsFlags = {
  readonly enabled: boolean;
  readonly allow_p1_events: boolean;
  /** Entre 0 et 1 inclus. */
  readonly sample_rate: number;
  readonly environment: string;
};

function parseBool(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw === "") return defaultValue;
  const v = raw.trim().toLowerCase();
  if (v === "1" || v === "true" || v === "yes" || v === "on") return true;
  if (v === "0" || v === "false" || v === "no" || v === "off") return false;
  return defaultValue;
}

function parseSampleRate(raw: string | undefined): number {
  if (raw === undefined || raw === "") return 1;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

/**
 * Lecture figée à l’appel — en pratique appeler une fois au boot si besoin de cache.
 */
export function getAnalyticsFlags(): AnalyticsFlags {
  const env = import.meta.env;

  return {
    // Privacy-first : désactivé par défaut tant que VITE_ANALYTICS_ENABLED n’est pas explicitement true.
    enabled: parseBool(env.VITE_ANALYTICS_ENABLED, false),
    allow_p1_events: parseBool(env.VITE_ANALYTICS_ALLOW_P1_EVENTS, false),
    sample_rate: parseSampleRate(env.VITE_ANALYTICS_SAMPLE_RATE),
    environment:
      typeof env.VITE_ANALYTICS_ENVIRONMENT === "string" && env.VITE_ANALYTICS_ENVIRONMENT.length > 0
        ? env.VITE_ANALYTICS_ENVIRONMENT
        : typeof env.MODE === "string"
          ? env.MODE
          : "unknown",
  };
}
