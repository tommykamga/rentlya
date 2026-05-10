import type { country_code, entity_type, lease_frequency, property_type } from "@/types/db";

/** Sources d’activation autorisées dans le registre (pas de PII). */
export const ANALYTICS_SOURCES = {
  ONBOARDING_WIZARD: "onboarding_wizard",
  ENTITY_NEW: "entity_new",
  PROPERTY_NEW: "property_new",
  TENANTS_PAGE: "tenants_page",
  LEASES_PAGE: "leases_page",
} as const;

export type AnalyticsActivationSource = (typeof ANALYTICS_SOURCES)[keyof typeof ANALYTICS_SOURCES];

export const ANALYTICS_SOURCES_ONBOARDING = [ANALYTICS_SOURCES.ONBOARDING_WIZARD] as const;

export const ANALYTICS_SOURCES_ENTITY_CREATED = [
  ANALYTICS_SOURCES.ONBOARDING_WIZARD,
  ANALYTICS_SOURCES.ENTITY_NEW,
] as const;

export const ANALYTICS_SOURCES_PROPERTY_CREATED = [
  ANALYTICS_SOURCES.ONBOARDING_WIZARD,
  ANALYTICS_SOURCES.PROPERTY_NEW,
] as const;

export const ANALYTICS_SOURCES_TENANT_CREATED = [
  ANALYTICS_SOURCES.ONBOARDING_WIZARD,
  ANALYTICS_SOURCES.TENANTS_PAGE,
] as const;

export const ANALYTICS_SOURCES_LEASE_CREATED = [
  ANALYTICS_SOURCES.ONBOARDING_WIZARD,
  ANALYTICS_SOURCES.LEASES_PAGE,
] as const;

export const ANALYTICS_ENTITY_TYPES = ["individual", "company"] as const satisfies readonly entity_type[];

export const ANALYTICS_PROPERTY_TYPES = [
  "apartment",
  "house",
  "room",
  "commercial",
] as const satisfies readonly property_type[];

export const ANALYTICS_LEASE_FREQUENCIES = ["monthly", "weekly", "nightly"] as const satisfies readonly lease_frequency[];

export const ANALYTICS_COUNTRY_CODES = ["CM", "FR", "US", "CA", "SN", "CI", "GB", "CH"] as const satisfies readonly country_code[];

export function analyticsEntityType(type: entity_type): string {
  return type;
}

export function analyticsCountryCode(code: country_code): string {
  return code;
}

export function analyticsPropertyType(type: property_type): string {
  return type;
}

export function analyticsLeaseFrequency(frequency: lease_frequency): string {
  return frequency;
}

export function analyticsHasEndDate(endDate: string | null | undefined): boolean {
  return typeof endDate === "string" && endDate.trim().length > 0;
}

export function analyticsHasPhone(phone: string | null | undefined): boolean {
  return typeof phone === "string" && phone.trim().length > 0;
}

export function analyticsHasEmail(email: string | null | undefined): boolean {
  return typeof email === "string" && email.trim().length > 0;
}
