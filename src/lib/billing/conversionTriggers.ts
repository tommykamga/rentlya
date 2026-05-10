/**
 * UX RULE — SOFT CONVERSION
 * Les triggers de conversion sont basés sur le comportement réel
 * (succès, friction). Ils n'apparaissent jamais 2 fois pour le même
 * événement, et JAMAIS pour les utilisateurs PRO ou en essai.
 */
import { toast } from "sonner";
import en from "@/locales/en.json";
import fr from "@/locales/fr.json";
import { isCachedProEntitlement, openUpgrade } from "@/lib/billing/usePlan";

type Dict = Record<string, unknown>;
const DICTS: Record<"en" | "fr", Dict> = { en: en as unknown as Dict, fr: fr as unknown as Dict };

function billingLang(): "en" | "fr" {
  if (typeof window === "undefined") return "en";
  const stored = window.localStorage.getItem("rentaly.lang");
  if (stored === "en" || stored === "fr") return stored;
  const nav = window.navigator.language?.toLowerCase() ?? "";
  return nav.startsWith("fr") ? "fr" : "en";
}

function lookup(dict: Dict, key: string): string | undefined {
  const parts = key.split(".");
  let cur: unknown = dict;
  for (const p of parts) {
    if (cur && typeof cur === "object" && p in (cur as Dict)) {
      cur = (cur as Dict)[p];
    } else return undefined;
  }
  return typeof cur === "string" ? cur : undefined;
}

function bt(key: string, vars?: Record<string, string | number>): string {
  const lang = billingLang();
  let str = lookup(DICTS[lang], key) ?? lookup(DICTS.en, key) ?? key;
  if (vars) {
    str = str.replace(/\{\{(\w+)\}\}/g, (_, k) =>
      vars[k] !== undefined ? String(vars[k]) : `{{${k}}}`,
    );
  }
  return str;
}

const KEYS = {
  collectCount: "rentlya.triggers.collectCount",
  collectMilestoneShown: "rentlya.triggers.collectMilestoneShown",
  criticalShown: "rentlya.triggers.criticalShown",
} as const;

const MILESTONE = 3;

function readNumber(key: string): number {
  try {
    const v = window.localStorage.getItem(key);
    return v ? Number(v) || 0 : 0;
  } catch {
    return 0;
  }
}

function writeNumber(key: string, n: number) {
  try {
    window.localStorage.setItem(key, String(n));
  } catch {
    /* ignore */
  }
}

function readBool(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function markBool(key: string) {
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    /* ignore */
  }
}

/**
 * Called after every successful single collect.
 * After 3 collects, shows a "you save time" milestone toast (once).
 */
export function onCollectSuccess() {
  const next = readNumber(KEYS.collectCount) + 1;
  writeNumber(KEYS.collectCount, next);

  if (next >= MILESTONE && !readBool(KEYS.collectMilestoneShown)) {
    markBool(KEYS.collectMilestoneShown);
    toast.success(bt("billingTriggers.collectMilestoneTitle"), {
      description: bt("billingTriggers.collectMilestoneDescription", { count: next }),
      duration: 5000,
      action: isCachedProEntitlement()
        ? undefined
        : {
            label: bt("billingTriggers.collectMilestoneAction"),
            onClick: () => openUpgrade("advanced_feature"),
          },
    });
  }
}

/**
 * Called when a FREE user attempts a bulk action that requires PRO.
 * Opens the upgrade modal directly (more impactful than a toast).
 * No-op for PRO users.
 */
export function onBulkAttemptBlocked(ctx?: { valuePreview?: string }) {
  if (isCachedProEntitlement()) return;
  openUpgrade("advanced_feature", ctx ?? {});
}

/**
 * Called when the inbox detects at least one critical overdue item.
 * Shows a single soft suggestion to automate reminders (once per device).
 */
export function onCriticalLateDetected() {
  if (isCachedProEntitlement()) return;
  if (readBool(KEYS.criticalShown)) return;
  markBool(KEYS.criticalShown);

  toast(bt("billingTriggers.criticalLateTitle"), {
    description: bt("billingTriggers.criticalLateDescription"),
    duration: 7000,
    action: {
      label: bt("billingTriggers.criticalLateAction"),
      onClick: () => openUpgrade("advanced_feature"),
    },
  });
}

/** Test/admin helper — reset all trigger memory. */
export function resetTriggers() {
  try {
    Object.values(KEYS).forEach((k) => window.localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}
