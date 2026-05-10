// Server-authoritative plan with localStorage cache only for UX hydration speed.
// Source of truth: public.user_plans table (server-side, RLS-protected).
// localStorage is NEVER trusted for actual entitlement checks — backend triggers
// (e.g., property quota) and edge functions revalidate plan status server-side.

import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type Plan = "free" | "pro";

const PLAN_CACHE_KEY = "rentlya.plan.cache";       // UX cache only
const TRIAL_END_CACHE_KEY = "rentlya.trial.endAt"; // UX cache only
const TRIAL_USED_KEY = "rentlya.trial.used";

export const TRIAL_DURATION_DAYS = 14;

// ---------- Cache helpers (UX only, never source of truth) ----------
function readPlanCache(): Plan {
  if (typeof window === "undefined") return "free";
  try {
    const v = window.localStorage.getItem(PLAN_CACHE_KEY);
    return v === "pro" ? "pro" : "free";
  } catch {
    return "free";
  }
}

function writePlanCache(plan: Plan) {
  try { window.localStorage.setItem(PLAN_CACHE_KEY, plan); } catch { /* ignore */ }
}

function readTrialEndCache(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const v = window.localStorage.getItem(TRIAL_END_CACHE_KEY);
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function writeTrialEndCache(ts: number | null) {
  try {
    if (ts === null) window.localStorage.removeItem(TRIAL_END_CACHE_KEY);
    else window.localStorage.setItem(TRIAL_END_CACHE_KEY, String(ts));
  } catch { /* ignore */ }
}

function readTrialUsed(): boolean {
  if (typeof window === "undefined") return false;
  try { return window.localStorage.getItem(TRIAL_USED_KEY) === "1"; } catch { return false; }
}

function markTrialUsed() {
  try { window.localStorage.setItem(TRIAL_USED_KEY, "1"); } catch { /* ignore */ }
}

export type StartTrialResult =
  | { ok: true; effective_plan: Plan; trial_end: string | null }
  | { ok: false; error: "NOT_AUTHENTICATED" | "TRIAL_ALREADY_USED" | "UNKNOWN_ERROR" };

// ---------- Server fetch ----------
type ServerPlanState = { plan: Plan; trialEnd: number | null };

let serverState: ServerPlanState = {
  plan: readPlanCache(),
  trialEnd: readTrialEndCache(),
};
let lastFetched = 0;
const FETCH_TTL_MS = 30_000;

async function fetchServerPlan(): Promise<ServerPlanState> {
  const { data: userRes } = await supabase.auth.getUser();
  const user = userRes?.user;
  if (!user) return { plan: "free", trialEnd: null };

  const { data, error } = await supabase
    .from("user_plans")
    .select("plan, trial_end")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !data) return { plan: "free", trialEnd: null };

  const trialEnd = data.trial_end ? new Date(data.trial_end as string).getTime() : null;
  const plan: Plan = data.plan === "pro" ? "pro" : "free";
  return { plan, trialEnd };
}

async function refreshServerPlan(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastFetched < FETCH_TTL_MS) return;
  lastFetched = now;
  try {
    const next = await fetchServerPlan();
    serverState = next;
    writePlanCache(next.plan);
    writeTrialEndCache(next.trialEnd);
    notify();
  } catch {
    /* keep cache */
  }
}

function effectivePlan(): Plan {
  if (serverState.plan === "pro") return "pro";
  if (serverState.trialEnd !== null && serverState.trialEnd > Date.now()) return "pro";
  return "free";
}

/**
 * PRO côté client, lecture synchrone du même cache UX que `usePlan`
 * (`rentlya.plan.cache`, `rentlya.trial.endAt`). À utiliser hors React
 * (ex. triggers) — aligné sur ce que `refreshServerPlan` écrit, pas sur
 * d’anciennes clés type `rentlya.plan`.
 */
export function isCachedProEntitlement(): boolean {
  if (typeof window === "undefined") return false;
  if (readPlanCache() === "pro") return true;
  const trialEnd = readTrialEndCache();
  return trialEnd !== null && trialEnd > Date.now();
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/**
 * @deprecated Plan upgrades MUST happen server-side. This is kept as a no-op
 * shim — calling it only refreshes the server state.
 */
export function setPlan(_plan: Plan) {
  // Intentionally does NOT mutate plan locally. Refresh from server instead.
  void refreshServerPlan(true);
}

/**
 * Server-authoritative trial start.
 * localStorage is only used as UX cache (e.g., for rendering before refresh).
 */
export async function startTrial(
  days: number = TRIAL_DURATION_DAYS,
): Promise<StartTrialResult> {
  const bounded = Math.max(1, Math.min(days || TRIAL_DURATION_DAYS, 30));
  try {
    const { data, error } = await supabase.rpc("start_trial", { _days: bounded });
    if (error) return { ok: false, error: "UNKNOWN_ERROR" };
    const res = data as StartTrialResult | null;
    if (!res || typeof res !== "object") return { ok: false, error: "UNKNOWN_ERROR" };

    if (res.ok !== true) {
      if (res.error === "TRIAL_ALREADY_USED") {
        markTrialUsed();
        return res;
      }
      return { ok: false, error: res.error ?? "UNKNOWN_ERROR" };
    }

    // Refresh from server (source of truth), but keep UX cache snappy.
    markTrialUsed();
    await refreshServerPlan(true);
    return res;
  } catch {
    return { ok: false, error: "UNKNOWN_ERROR" };
  }
}

export function endTrial() {
  serverState = { ...serverState, trialEnd: null };
  writeTrialEndCache(null);
  notify();
}

export type TrialStatus = {
  active: boolean;
  endAt: number | null;
  daysLeft: number;
  used: boolean;
  canStart: boolean;
};

function computeTrialStatus(): TrialStatus {
  const endAt = serverState.trialEnd;
  const active = endAt !== null && endAt > Date.now();
  const used = readTrialUsed();
  const daysLeft = active && endAt
    ? Math.max(0, Math.ceil((endAt - Date.now()) / (24 * 60 * 60 * 1000)))
    : 0;
  const canStart = !active && !used && serverState.plan !== "pro";
  return { active, endAt, daysLeft, used, canStart };
}

export function usePlan(): {
  plan: Plan;
  isPro: boolean;
  isTrial: boolean;
  trial: TrialStatus;
  startTrial: (days?: number) => Promise<StartTrialResult>;
} {
  const [, setTick] = useState(0);

  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    listeners.add(fn);
    void refreshServerPlan();
    return () => { listeners.delete(fn); };
  }, []);

  // Refresh on auth changes
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      void refreshServerPlan(true);
    });
    return () => { sub.subscription.unsubscribe(); };
  }, []);

  // Auto-downgrade tick when trial expires while page is open.
  const trialEnd = serverState.trialEnd;
  useEffect(() => {
    if (!trialEnd) return;
    const ms = trialEnd - Date.now();
    if (ms <= 0) {
      serverState = { ...serverState, trialEnd: null };
      writeTrialEndCache(null);
      notify();
      return;
    }
    const id = window.setTimeout(() => {
      serverState = { ...serverState, trialEnd: null };
      writeTrialEndCache(null);
      notify();
    }, ms + 500);
    return () => window.clearTimeout(id);
  }, [trialEnd]);

  const plan = effectivePlan();
  const trial = computeTrialStatus();
  const isTrial = plan === "pro" && serverState.plan !== "pro" && trial.active;

  return {
    plan,
    isPro: plan === "pro",
    isTrial,
    trial,
    startTrial,
  };
}

// ----- Plan limits -----
export const PLAN_LIMITS = {
  free: { maxProperties: 2 },
  pro: { maxProperties: Infinity },
} as const;

// ----- Pro-gated features -----
export type ProFeature =
  | "bulk_collect"
  | "bulk_remind"
  | "auto_reminders"
  | "exports"
  | "advanced_insights";

const FREE_BLOCKED: ReadonlySet<ProFeature> = new Set<ProFeature>([
  "bulk_collect",
  "bulk_remind",
  "auto_reminders",
  "exports",
  "advanced_insights",
]);

export function isProFeature(feature: ProFeature): boolean {
  return FREE_BLOCKED.has(feature);
}

export function canUseFeature(plan: Plan, feature: ProFeature): boolean {
  if (plan === "pro") return true;
  return !isProFeature(feature);
}

export function useFeatureGate(feature: ProFeature) {
  const { plan, isPro, isTrial, trial } = usePlan();
  const allowed = canUseFeature(plan, feature);
  return {
    plan,
    isPro,
    isTrial,
    trial,
    allowed,
    requireUpgrade: (ctx: UpgradeContext = {}) =>
      openUpgrade("advanced_feature", ctx),
  };
}

// ----- Global upgrade modal trigger -----
type UpgradeReason =
  | "properties_limit"
  | "pro_insight"
  | "advanced_feature"
  | "generic";

export interface UpgradeContext {
  valuePreview?: string;
}

const upgradeListeners = new Set<
  (reason: UpgradeReason, ctx: UpgradeContext) => void
>();

export function openUpgrade(
  reason: UpgradeReason = "generic",
  ctx: UpgradeContext = {},
) {
  upgradeListeners.forEach((l) => l(reason, ctx));
}

export function subscribeUpgrade(
  fn: (reason: UpgradeReason, ctx: UpgradeContext) => void,
) {
  upgradeListeners.add(fn);
  return () => { upgradeListeners.delete(fn); };
}

export type { UpgradeReason };
