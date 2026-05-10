import type { AnalyticsContext } from "./types";

/** Version du registre / taxonomie d’événements (alignée sur les livraisons sprint). */
export const ANALYTICS_TAXONOMY_VERSION = "9.2.4";

function detectPlatform(): string {
  if (typeof navigator === "undefined") return "ssr";
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua)) return "ios_web";
  if (/Android/i.test(ua)) return "android_web";
  return "web";
}

function detectLocale(): string {
  if (typeof navigator === "undefined") return "und";
  const lang = navigator.language;
  return typeof lang === "string" && lang.length > 0 ? lang : "und";
}

function detectAppVersion(): string {
  const v = import.meta.env.VITE_APP_VERSION;
  return typeof v === "string" && v.length > 0 ? v : "unknown";
}

/**
 * Contexte enrichi automatiquement — aucune donnée personnelle ajoutée ici.
 */
export function buildAnalyticsContext(): AnalyticsContext {
  const sentAt =
    typeof Date !== "undefined" && typeof Date.prototype.toISOString === "function"
      ? new Date().toISOString()
      : "";

  return {
    locale: detectLocale(),
    platform: detectPlatform(),
    app_version: detectAppVersion(),
    taxonomy_version: ANALYTICS_TAXONOMY_VERSION,
    sent_at: sentAt,
  };
}
