import type { AllowedPropSpec, AnalyticsPayload, AnalyticsRegistryEntry } from "./types";

export type SchemaValidationResult =
  | { readonly ok: true; readonly payload: AnalyticsPayload }
  | { readonly ok: false; readonly reason: string };

function valueMatchesType(value: unknown, spec: AllowedPropSpec["valueType"]): value is string | number | boolean {
  if (value === null) return false;
  if (spec === "string") return typeof value === "string";
  if (spec === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === "boolean";
}

/**
 * Validation légère sans Zod : clés whitelistées, types scalaires JSON uniquement.
 */
export function validatePayloadAgainstEntry(
  entry: AnalyticsRegistryEntry,
  raw: Record<string, unknown> | undefined,
): SchemaValidationResult {
  const input = raw ?? {};
  const allowed = new Map(entry.allowedProps.map((s) => [s.key, s] as const));
  const out: AnalyticsPayload = {};

  for (const key of Object.keys(input)) {
    const spec = allowed.get(key);
    if (!spec) {
      return { ok: false, reason: `analytics: propriété non autorisée "${key}" pour cet événement` };
    }
    const val = input[key];
    if (val === undefined) continue;
    if (val === null) {
      if (!spec.optional) {
        return { ok: false, reason: `analytics: "${key}" ne peut pas être null` };
      }
      out[key] = null;
      continue;
    }
    if (!valueMatchesType(val, spec.valueType)) {
      return {
        ok: false,
        reason: `analytics: type invalide pour "${key}" (attendu ${spec.valueType})`,
      };
    }
    if (spec.enumValues && spec.enumValues.length > 0) {
      if (typeof val !== "string" || !spec.enumValues.includes(val)) {
        return { ok: false, reason: `analytics: valeur non autorisée pour "${key}"` };
      }
    }
    if (spec.valueType === "number" && typeof val === "number") {
      if (spec.numberInteger && !Number.isInteger(val)) {
        return { ok: false, reason: `analytics: "${key}" doit être un entier` };
      }
      if (spec.numberMin !== undefined && val < spec.numberMin) {
        return { ok: false, reason: `analytics: "${key}" hors borne min` };
      }
      if (spec.numberMax !== undefined && val > spec.numberMax) {
        return { ok: false, reason: `analytics: "${key}" hors borne max` };
      }
    }
    out[key] = val;
  }

  for (const spec of entry.allowedProps) {
    if (spec.optional) continue;
    if (!(spec.key in out)) {
      return { ok: false, reason: `analytics: propriété requise manquante "${spec.key}"` };
    }
  }

  return { ok: true, payload: out };
}
