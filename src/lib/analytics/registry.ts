import type { AnalyticsEventName, AnalyticsRegistryEntry } from "./types";
import {
  ANALYTICS_AMOUNT_BUCKETS,
  ANALYTICS_BATCH_SIZE_BUCKETS,
  ANALYTICS_CRITICAL_COUNT_BUCKETS,
  ANALYTICS_OPEN_COUNT_BUCKETS,
} from "./buckets";
import {
  ANALYTICS_COUNTRY_CODES,
  ANALYTICS_ENTITY_TYPES,
  ANALYTICS_LEASE_FREQUENCIES,
  ANALYTICS_PROPERTY_TYPES,
  ANALYTICS_SOURCES_ENTITY_CREATED,
  ANALYTICS_SOURCES_LEASE_CREATED,
  ANALYTICS_SOURCES_ONBOARDING,
  ANALYTICS_SOURCES_PROPERTY_CREATED,
  ANALYTICS_SOURCES_TENANT_CREATED,
} from "./mappings";
import {
  ANALYTICS_BILLING_FEATURE_GATES,
  ANALYTICS_INVITE_ROLES,
  ANALYTICS_TRIAL_DENIED_BUCKETS,
} from "./billing";
import {
  ANALYTICS_ACTION_CENTER_ACTION_TYPES,
  ANALYTICS_ACTION_CENTER_CTA_KINDS,
  ANALYTICS_ACTION_CENTER_SEVERITIES,
  ANALYTICS_PAYMENT_CATEGORIES,
  ANALYTICS_PAYMENT_CURRENCIES,
  ANALYTICS_PAYMENT_SOURCES,
  ANALYTICS_RECEIPT_DOC_TYPES,
  ANALYTICS_RECEIPT_FLOW_SURFACES,
} from "./value";

/**
 * Registre P0 activation (9.2.1) — propriétés strictement whitelistées, aucune PII.
 */
export const ANALYTICS_REGISTRY: Record<AnalyticsEventName, AnalyticsRegistryEntry> = {
  "onboarding.started": {
    category: "onboarding",
    priority: "p0",
    allowedProps: [
      {
        key: "source",
        valueType: "string",
        enumValues: [...ANALYTICS_SOURCES_ONBOARDING],
      },
    ],
    sampleEligible: true,
    schemaVersion: 1,
  },
  "onboarding.step_completed": {
    category: "onboarding",
    priority: "p0",
    allowedProps: [
      {
        key: "source",
        valueType: "string",
        enumValues: [...ANALYTICS_SOURCES_ONBOARDING],
      },
      { key: "step", valueType: "number", numberInteger: true, numberMin: 1, numberMax: 4 },
      { key: "skipped", valueType: "boolean", optional: true },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "onboarding.completed": {
    category: "onboarding",
    priority: "p0",
    allowedProps: [
      {
        key: "source",
        valueType: "string",
        enumValues: [...ANALYTICS_SOURCES_ONBOARDING],
      },
      { key: "had_property", valueType: "boolean", optional: true },
      { key: "had_tenant", valueType: "boolean", optional: true },
      { key: "had_lease", valueType: "boolean", optional: true },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "entity.created": {
    category: "activation",
    priority: "p0",
    allowedProps: [
      {
        key: "entity_type",
        valueType: "string",
        enumValues: [...ANALYTICS_ENTITY_TYPES],
      },
      {
        key: "country_code",
        valueType: "string",
        enumValues: [...ANALYTICS_COUNTRY_CODES],
      },
      {
        key: "source",
        valueType: "string",
        enumValues: [...ANALYTICS_SOURCES_ENTITY_CREATED],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "property.created": {
    category: "activation",
    priority: "p0",
    allowedProps: [
      {
        key: "property_type",
        valueType: "string",
        enumValues: [...ANALYTICS_PROPERTY_TYPES],
      },
      {
        key: "country_code",
        valueType: "string",
        enumValues: [...ANALYTICS_COUNTRY_CODES],
      },
      {
        key: "source",
        valueType: "string",
        enumValues: [...ANALYTICS_SOURCES_PROPERTY_CREATED],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "tenant.created": {
    category: "activation",
    priority: "p0",
    allowedProps: [
      {
        key: "country_code",
        valueType: "string",
        enumValues: [...ANALYTICS_COUNTRY_CODES],
      },
      {
        key: "source",
        valueType: "string",
        enumValues: [...ANALYTICS_SOURCES_TENANT_CREATED],
      },
      { key: "has_phone", valueType: "boolean" },
      { key: "has_email", valueType: "boolean" },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "lease.created": {
    category: "activation",
    priority: "p0",
    allowedProps: [
      {
        key: "lease_frequency",
        valueType: "string",
        enumValues: [...ANALYTICS_LEASE_FREQUENCIES],
      },
      { key: "has_end_date", valueType: "boolean" },
      {
        key: "source",
        valueType: "string",
        enumValues: [...ANALYTICS_SOURCES_LEASE_CREATED],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "payment.recorded": {
    category: "value",
    priority: "p0",
    allowedProps: [
      {
        key: "payment_source",
        valueType: "string",
        enumValues: [...ANALYTICS_PAYMENT_SOURCES],
      },
      {
        key: "payment_category",
        valueType: "string",
        enumValues: [...ANALYTICS_PAYMENT_CATEGORIES],
      },
      {
        key: "amount_bucket",
        valueType: "string",
        enumValues: [...ANALYTICS_AMOUNT_BUCKETS],
      },
      {
        key: "currency",
        valueType: "string",
        enumValues: [...ANALYTICS_PAYMENT_CURRENCIES],
      },
      { key: "is_partial", valueType: "boolean" },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "receipt.flow_opened": {
    category: "value",
    priority: "p0",
    allowedProps: [
      {
        key: "surface",
        valueType: "string",
        enumValues: [...ANALYTICS_RECEIPT_FLOW_SURFACES],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "receipt.pdf_generated": {
    category: "value",
    priority: "p0",
    allowedProps: [
      {
        key: "doc_type",
        valueType: "string",
        enumValues: [...ANALYTICS_RECEIPT_DOC_TYPES],
      },
      {
        key: "batch_size_bucket",
        valueType: "string",
        enumValues: [...ANALYTICS_BATCH_SIZE_BUCKETS],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "action_center.viewed": {
    category: "value",
    priority: "p0",
    allowedProps: [
      {
        key: "open_count_bucket",
        valueType: "string",
        enumValues: [...ANALYTICS_OPEN_COUNT_BUCKETS],
      },
      {
        key: "critical_count_bucket",
        valueType: "string",
        enumValues: [...ANALYTICS_CRITICAL_COUNT_BUCKETS],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "action_center.cta_clicked": {
    category: "value",
    priority: "p0",
    allowedProps: [
      {
        key: "cta_kind",
        valueType: "string",
        enumValues: [...ANALYTICS_ACTION_CENTER_CTA_KINDS],
      },
      {
        key: "action_type",
        valueType: "string",
        enumValues: [...ANALYTICS_ACTION_CENTER_ACTION_TYPES],
      },
      {
        key: "severity",
        valueType: "string",
        enumValues: [...ANALYTICS_ACTION_CENTER_SEVERITIES],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "billing.paywall_opened": {
    category: "billing",
    priority: "p0",
    allowedProps: [
      {
        key: "feature_gate",
        valueType: "string",
        enumValues: [...ANALYTICS_BILLING_FEATURE_GATES],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "billing.trial_started": {
    category: "billing",
    priority: "p0",
    allowedProps: [
      {
        key: "trial_duration_days",
        valueType: "number",
        numberInteger: true,
        numberMin: 1,
        numberMax: 30,
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "billing.trial_denied": {
    category: "billing",
    priority: "p1",
    allowedProps: [
      {
        key: "error_bucket",
        valueType: "string",
        enumValues: [...ANALYTICS_TRIAL_DENIED_BUCKETS],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "invite.sent": {
    category: "engagement",
    priority: "p0",
    allowedProps: [
      {
        key: "role",
        valueType: "string",
        enumValues: [...ANALYTICS_INVITE_ROLES],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
  "invite.accepted": {
    category: "engagement",
    priority: "p0",
    allowedProps: [
      {
        key: "role",
        valueType: "string",
        enumValues: [...ANALYTICS_INVITE_ROLES],
      },
    ],
    sampleEligible: false,
    schemaVersion: 1,
  },
};

export function getRegistryEntry(eventName: string): AnalyticsRegistryEntry | undefined {
  return ANALYTICS_REGISTRY[eventName as AnalyticsEventName];
}
