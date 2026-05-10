/**
 * Taxonomies P0 « valeur » (9.2.2) — aucune PII, aucun identifiant métier.
 */

import type { ActionSeverity, ActionType } from "@/lib/action-center";
import type { currency_code, payment_category } from "@/types/db";

export const ANALYTICS_PAYMENT_SOURCES = [
  "collect_sheet",
  "action_center_bulk",
  "tenant_receipt_panel",
  "finances_income",
] as const;

export const ANALYTICS_PAYMENT_CATEGORIES = [
  "rent",
  "deposit",
  "fees",
  "seasonal",
  "other",
] as const satisfies readonly payment_category[];

export const ANALYTICS_PAYMENT_CURRENCIES = [
  "XAF",
  "XOF",
  "EUR",
  "USD",
  "CAD",
  "GBP",
  "CHF",
] as const satisfies readonly currency_code[];

/** Surfaces du flux quittance (ouverture explicite par l’utilisateur). */
export const ANALYTICS_RECEIPT_FLOW_SURFACES = [
  "receipts_bulk_generate_sheet",
  "bulk_receipts_send_confirm",
] as const;

/** Types de document PDF généré (alignés produit, sans contenu). */
export const ANALYTICS_RECEIPT_DOC_TYPES = ["receipt", "notice", "partial", "mixed"] as const;

const ACTION_TYPES_FOR_CTA: readonly (ActionType | "none")[] = [
  "overdue_rent",
  "lease_ending",
  "no_payment_month",
  "low_profitability",
  "receipt_to_prepare",
  "none",
];

export const ANALYTICS_ACTION_CENTER_ACTION_TYPES = ACTION_TYPES_FOR_CTA;

const SEVERITIES: readonly ActionSeverity[] = ["critical", "warning", "todo"];

export const ANALYTICS_ACTION_CENTER_SEVERITIES = SEVERITIES;

export const ANALYTICS_ACTION_CENTER_CTA_KINDS = [
  "primary_collect",
  "primary_cta_hint",
  "secondary_cta_hint",
  "view_property",
  "view_tenant",
  "mark_done",
  "dismiss",
  "reopen",
  "summary_critical",
  "summary_todo",
  "summary_done",
  "filter_all",
  "filter_critical",
  "filter_todo",
  "filter_done",
  "bulk_collect_confirmed",
  "bulk_remind",
] as const;
