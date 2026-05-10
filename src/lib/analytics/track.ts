import { buildAnalyticsContext } from "./context";
import { getAnalyticsFlags } from "./flags";
import { assertPriorityAllowedByFlags, assertSamplingAllowsEmit } from "./guards";
import { noopAnalyticsProvider } from "./noopProvider";
import { getRegistryEntry } from "./registry";
import { validatePayloadAgainstEntry } from "./schema";
import type { AnalyticsEnvelope, AnalyticsEventName, AnalyticsProvider, AnalyticsTrackResult } from "./types";

let activeProvider: AnalyticsProvider = noopAnalyticsProvider;

export function setAnalyticsProvider(provider: AnalyticsProvider): void {
  activeProvider = provider;
}

export function getAnalyticsProvider(): AnalyticsProvider {
  return activeProvider;
}

/**
 * Point d’entrée unique pour l’émission d’événements analytics côté client.
 * Ne pas appeler de SDK directement depuis les composants React.
 */
export async function track(
  eventName: string,
  props?: Record<string, unknown>,
): Promise<AnalyticsTrackResult> {
  const flags = getAnalyticsFlags();
  if (!flags.enabled) {
    return { ok: true, mode: "noop_disabled" };
  }

  const entry = getRegistryEntry(eventName);
  if (!entry) {
    return { ok: false, reason: `analytics: événement inconnu ou non enregistré "${eventName}"` };
  }

  const priorityCheck = assertPriorityAllowedByFlags(entry, flags);
  if (!priorityCheck.ok) {
    return { ok: false, reason: priorityCheck.reason };
  }

  const schema = validatePayloadAgainstEntry(entry, props);
  if (!schema.ok) {
    return { ok: false, reason: schema.reason };
  }

  const sampling = assertSamplingAllowsEmit(entry, flags);
  if (!sampling.ok) {
    return { ok: true, mode: "sampled_out" };
  }

  const envelope: AnalyticsEnvelope = {
    eventName: eventName as AnalyticsEventName,
    category: entry.category,
    priority: entry.priority,
    schemaVersion: entry.schemaVersion,
    payload: schema.payload,
    context: buildAnalyticsContext(),
  };

  await Promise.resolve(activeProvider.track(envelope));

  if (activeProvider === noopAnalyticsProvider) {
    return { ok: true, mode: "noop_provider" };
  }
  return { ok: true, mode: "delivered" };
}
