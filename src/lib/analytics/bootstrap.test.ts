import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { noopAnalyticsProvider } from "./noopProvider";
import { getAnalyticsProvider, setAnalyticsProvider } from "./track";

describe("analytics bootstrap", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    setAnalyticsProvider(noopAnalyticsProvider);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    setAnalyticsProvider(noopAnalyticsProvider);
  });

  it("analytics désactivé → provider noop (PostHog non branché)", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "false");
    const { initAnalyticsProviderFromEnv } = await import("./bootstrap");
    await initAnalyticsProviderFromEnv();
    expect(getAnalyticsProvider()).toBe(noopAnalyticsProvider);
  });

  it("activé sans VITE_ANALYTICS_KEY → provider noop", async () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
    vi.stubEnv("VITE_ANALYTICS_KEY", "");
    const { initAnalyticsProviderFromEnv } = await import("./bootstrap");
    await initAnalyticsProviderFromEnv();
    expect(getAnalyticsProvider()).toBe(noopAnalyticsProvider);
  });
});
