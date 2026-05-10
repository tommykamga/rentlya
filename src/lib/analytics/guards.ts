import type { AnalyticsFlags } from "./flags";
import { getEffectiveSampleRate, shouldEmitSampledEvent } from "./buckets";
import type { AnalyticsRegistryEntry } from "./types";

export function assertPriorityAllowedByFlags(
  entry: AnalyticsRegistryEntry,
  flags: AnalyticsFlags,
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  if (entry.priority === "p0") return { ok: true };
  if ((entry.priority === "p1" || entry.priority === "p2") && !flags.allow_p1_events) {
    return {
      ok: false,
      reason: `analytics: événement ${entry.priority} refusé (allow_p1_events=false)`,
    };
  }
  return { ok: true };
}

export function assertSamplingAllowsEmit(
  entry: AnalyticsRegistryEntry,
  flags: AnalyticsFlags,
): { readonly ok: true } | { readonly ok: false; readonly reason: "sampled_out" } {
  if (!entry.sampleEligible) return { ok: true };
  const rate = getEffectiveSampleRate(entry.priority, flags.sample_rate);
  if (shouldEmitSampledEvent(rate)) return { ok: true };
  return { ok: false, reason: "sampled_out" };
}
