import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANALYTICS_REGISTRY } from "./registry";
import { noopAnalyticsProvider } from "./noopProvider";
import { setAnalyticsProvider, track } from "./track";
import type { AnalyticsEnvelope, AnalyticsProvider } from "./types";

describe("analytics track", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "false");
    setAnalyticsProvider(noopAnalyticsProvider);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    setAnalyticsProvider(noopAnalyticsProvider);
  });

  it("analytics désactivé → noop total sans appeler le provider", async () => {
    const spy: AnalyticsProvider = {
      track: vi.fn(),
    };
    setAnalyticsProvider(spy);
    const r = await track("onboarding.started", { source: "onboarding_wizard" });
    expect(r).toEqual({ ok: true, mode: "noop_disabled" });
    expect(spy.track).not.toHaveBeenCalled();
  });

  it("événements déclarés dans le registre (P0 + P1 billing)", () => {
    expect(Object.keys(ANALYTICS_REGISTRY).sort()).toEqual(
      [
        "action_center.cta_clicked",
        "action_center.viewed",
        "billing.paywall_opened",
        "billing.trial_denied",
        "billing.trial_started",
        "entity.created",
        "invite.accepted",
        "invite.sent",
        "lease.created",
        "onboarding.completed",
        "onboarding.started",
        "onboarding.step_completed",
        "payment.recorded",
        "property.created",
        "receipt.flow_opened",
        "receipt.pdf_generated",
        "tenant.created",
      ].sort(),
    );
  });

  it("payment.recorded refuse un montant exact (prop interdite)", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    const r = await track("payment.recorded", {
      payment_source: "collect_sheet",
      payment_category: "rent",
      amount: 150,
      amount_bucket: "amt_100_499",
      currency: "EUR",
      is_partial: false,
    } as Record<string, unknown>);
    expect(r.ok).toBe(false);
  });

  it("action_center.viewed refuse compteurs bruts (seulement buckets)", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    const r = await track("action_center.viewed", {
      open_count: 3,
      critical_count_bucket: "crit_0",
    } as Record<string, unknown>);
    expect(r.ok).toBe(false);
  });

  it("receipt.pdf_generated refuse batch_size brut sans bucket", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    const r = await track("receipt.pdf_generated", {
      doc_type: "receipt",
      batch_size: 3,
    } as Record<string, unknown>);
    expect(r.ok).toBe(false);
  });

  it("billing.paywall_opened refuse valuePreview libre", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    const r = await track("billing.paywall_opened", {
      feature_gate: "advanced_feature",
      valuePreview: "1 234 €",
    } as Record<string, unknown>);
    expect(r.ok).toBe(false);
  });

  it("invite.sent refuse email dans le payload", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    const r = await track("invite.sent", {
      role: "viewer",
      email: "x@y.com",
    } as Record<string, unknown>);
    expect(r.ok).toBe(false);
  });

  it("billing.trial_denied (P1) refusé si allow_p1_events=false", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    vi.stubEnv("VITE_ANALYTICS_ALLOW_P1_EVENTS", "false");
    const r = await track("billing.trial_denied", { error_bucket: "unknown" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("p1");
  });

  it("billing.trial_denied accepté si allow_p1_events=true", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    vi.stubEnv("VITE_ANALYTICS_ALLOW_P1_EVENTS", "true");
    const spy: AnalyticsProvider = { track: vi.fn() };
    setAnalyticsProvider(spy);
    const r = await track("billing.trial_denied", { error_bucket: "trial_already_used" });
    expect(r).toEqual({ ok: true, mode: "delivered" });
    expect(spy.track).toHaveBeenCalled();
  });

  it("analytics activé + payload valide entity.created → provider invoqué", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    const spy: AnalyticsProvider = {
      track: vi.fn(),
    };
    setAnalyticsProvider(spy);
    const r = await track("entity.created", {
      entity_type: "company",
      country_code: "FR",
      source: "entity_new",
    });
    expect(r).toEqual({ ok: true, mode: "delivered" });
    expect(spy.track).toHaveBeenCalledTimes(1);
    const envelope = (spy.track as ReturnType<typeof vi.fn>).mock.calls[0][0] as AnalyticsEnvelope;
    expect(envelope.eventName).toBe("entity.created");
    expect(envelope.payload).toEqual({
      entity_type: "company",
      country_code: "FR",
      source: "entity_new",
    });
    expect(typeof envelope.context.sent_at).toBe("string");
  });

  it("événement inconnu → erreur", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    const r = await track("unknown.event", {});
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toContain("inconnu");
    }
  });

  it("propriété non autorisée → erreur", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    const r = await track("onboarding.started", { wrong: "x" } as Record<string, unknown>);
    expect(r.ok).toBe(false);
  });

  it("valeur enum interdite (source) → erreur", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    const r = await track("entity.created", {
      entity_type: "individual",
      country_code: "FR",
      source: "invalid_source",
    });
    expect(r.ok).toBe(false);
  });

  it("step hors plage → erreur", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    const r = await track("onboarding.step_completed", {
      source: "onboarding_wizard",
      step: 99,
    });
    expect(r.ok).toBe(false);
  });

  it("sample rate 0 + événement sampleEligible → sampled_out sans provider", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    vi.stubEnv("VITE_ANALYTICS_SAMPLE_RATE", "0");
    const spy: AnalyticsProvider = {
      track: vi.fn(),
    };
    setAnalyticsProvider(spy);
    const r = await track("onboarding.started", { source: "onboarding_wizard" });
    expect(r).toEqual({ ok: true, mode: "sampled_out" });
    expect(spy.track).not.toHaveBeenCalled();
  });

  it("sample rate 0 + événement non sampleEligible → toujours émis", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    vi.stubEnv("VITE_ANALYTICS_SAMPLE_RATE", "0");
    const spy: AnalyticsProvider = {
      track: vi.fn(),
    };
    setAnalyticsProvider(spy);
    const r = await track("entity.created", {
      entity_type: "individual",
      country_code: "FR",
      source: "onboarding_wizard",
    });
    expect(r).toEqual({ ok: true, mode: "delivered" });
    expect(spy.track).toHaveBeenCalled();
  });
});
