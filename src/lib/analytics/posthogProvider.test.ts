import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POSTHOG_DEFAULT_API_HOST } from "./bootstrap";
import type { AnalyticsEnvelope } from "./types";

const mockInit = vi.fn();
const mockCapture = vi.fn();
const mockRegister = vi.fn();

vi.mock("posthog-js", () => ({
  default: {
    init: (...args: unknown[]) => mockInit(...args),
    capture: (...args: unknown[]) => mockCapture(...args),
    register: (...args: unknown[]) => mockRegister(...args),
    reset: vi.fn(),
  },
}));

function minimalEnvelope(): AnalyticsEnvelope {
  return {
    eventName: "onboarding.started",
    category: "onboarding",
    priority: "p0",
    schemaVersion: 1,
    payload: { source: "onboarding_wizard" },
    context: {
      locale: "fr-FR",
      platform: "web",
      app_version: "unknown",
      taxonomy_version: "9.2.4",
      sent_at: "2026-01-01T00:00:00.000Z",
    },
  };
}

describe("posthogProvider", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("posthog.init — configuration privacy-first (non-régression)", async () => {
    const { createPosthogAnalyticsProvider } = await import("./posthogProvider");
    const provider = createPosthogAnalyticsProvider({
      apiKey: "phc_privacy",
      apiHost: POSTHOG_DEFAULT_API_HOST,
      environment: "staging",
    });

    provider.track(minimalEnvelope());

    expect(mockInit).toHaveBeenCalledTimes(1);
    expect(mockInit).toHaveBeenCalledWith(
      "phc_privacy",
      expect.objectContaining({
        api_host: POSTHOG_DEFAULT_API_HOST,
        persistence: "memory",
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        person_profiles: "never",
        enable_heatmaps: false,
        capture_heatmaps: false,
        disable_surveys: true,
      }),
    );
  });

  it("posthog.init reçoit api_host personnalisé (valeur issue de VITE_ANALYTICS_HOST côté bootstrap)", async () => {
    const customHost = "https://us.i.posthog.com";
    const { createPosthogAnalyticsProvider } = await import("./posthogProvider");
    const provider = createPosthogAnalyticsProvider({
      apiKey: "phc_custom_host",
      apiHost: customHost,
      environment: "staging",
    });

    provider.track(minimalEnvelope());

    expect(mockInit).toHaveBeenCalledWith("phc_custom_host", expect.objectContaining({ api_host: customHost }));
  });

  it("bootstrap : sans VITE_ANALYTICS_HOST → posthog.init reçoit api_host = POSTHOG_DEFAULT_API_HOST", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    vi.stubEnv("VITE_ANALYTICS_KEY", "phc_bootstrap_host");
    vi.stubEnv("VITE_ANALYTICS_HOST", "");

    const { noopAnalyticsProvider } = await import("./noopProvider");
    const { setAnalyticsProvider } = await import("./track");
    setAnalyticsProvider(noopAnalyticsProvider);

    const { initAnalyticsProviderFromEnv, POSTHOG_DEFAULT_API_HOST } = await import("./bootstrap");
    await initAnalyticsProviderFromEnv();
    const { track } = await import("./track");

    vi.clearAllMocks();
    await track("onboarding.started", { source: "onboarding_wizard" });

    expect(mockInit).toHaveBeenCalledWith(
      "phc_bootstrap_host",
      expect.objectContaining({ api_host: POSTHOG_DEFAULT_API_HOST }),
    );

    const { setAnalyticsProvider: resetProvider } = await import("./track");
    resetProvider(noopAnalyticsProvider);
  });

  it("bootstrap : VITE_ANALYTICS_HOST défini → api_host normalisé (sans slash final)", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    vi.stubEnv("VITE_ANALYTICS_KEY", "phc_bootstrap_host2");
    vi.stubEnv("VITE_ANALYTICS_HOST", "https://ingest.example.com/");

    const { noopAnalyticsProvider } = await import("./noopProvider");
    const { setAnalyticsProvider } = await import("./track");
    setAnalyticsProvider(noopAnalyticsProvider);

    const { initAnalyticsProviderFromEnv } = await import("./bootstrap");
    await initAnalyticsProviderFromEnv();
    const { track } = await import("./track");

    vi.clearAllMocks();
    await track("onboarding.started", { source: "onboarding_wizard" });

    expect(mockInit).toHaveBeenCalledWith(
      "phc_bootstrap_host2",
      expect.objectContaining({ api_host: "https://ingest.example.com" }),
    );

    const { setAnalyticsProvider: resetProvider } = await import("./track");
    resetProvider(noopAnalyticsProvider);
  });

  it("track() appelle posthog.capture avec payload + meta sans PII", async () => {
    const { createPosthogAnalyticsProvider } = await import("./posthogProvider");
    const provider = createPosthogAnalyticsProvider({
      apiKey: "phc_test",
      apiHost: "https://eu.i.posthog.com",
      environment: "staging",
    });

    const envelope: AnalyticsEnvelope = {
      eventName: "onboarding.started",
      category: "onboarding",
      priority: "p0",
      schemaVersion: 1,
      payload: { source: "onboarding_wizard" },
      context: {
        locale: "fr-FR",
        platform: "web",
        app_version: "unknown",
        taxonomy_version: "9.2.4",
        sent_at: "2026-01-01T00:00:00.000Z",
      },
    };

    provider.track(envelope);

    expect(mockInit).toHaveBeenCalledTimes(1);
    expect(mockCapture).toHaveBeenCalledWith(
      "onboarding.started",
      expect.objectContaining({
        source: "onboarding_wizard",
        analytics_category: "onboarding",
        context_locale: "fr-FR",
      }),
    );
    expect(mockRegister).toHaveBeenCalledWith(
      expect.objectContaining({
        analytics_environment: "staging",
        app: "rentlya",
      }),
    );
  });
});
