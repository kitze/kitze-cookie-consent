import { describe, expect, it, vi } from "vitest";

import {
  analyticsConsentMode,
  createConsentStore,
  createPostHogConsentController,
  formatConsentCookie,
  getPostHogInitOptions,
  transitionAnalytics,
  type AnalyticsConsentMode,
  type AnalyticsRuntime,
  type AnalyticsTransitionDeps,
  type PostHogClientConfig,
  type PostHogClientLike,
  type PostHogLikeConfig,
} from "../src/core";

const fakeDeps = () => {
  const calls: string[] = [];
  const configs: Partial<PostHogLikeConfig>[] = [];
  const deps: AnalyticsTransitionDeps = {
    clearStorage: () => {
      calls.push("clearStorage");
    },
    client: {
      init: (config) => {
        calls.push("init");
        configs.push(config);
      },
      opt_in_capturing: () => {
        calls.push("opt_in_capturing");
      },
      opt_out_capturing: () => {
        calls.push("opt_out_capturing");
      },
      reset: () => {
        calls.push("reset");
      },
      set_config: (config) => {
        calls.push(`set_config:${String(config.persistence)}`);
      },
    },
    initOptions: (mode) =>
      getPostHogInitOptions({
        apiHost: "https://posthog.example",
        referringDomain: "$direct",
        mode,
      }),
  };
  return { calls, configs, deps };
};

const run = (from: AnalyticsRuntime, steps: AnalyticsConsentMode[]) => {
  const fake = fakeDeps();
  let state = from;
  for (const step of steps) {
    state = transitionAnalytics(state, step, fake.deps);
  }
  return { ...fake, state };
};

const cookie = (analytics: boolean) =>
  `cookie_consent=${formatConsentCookie({ analytics, marketing: false })}`;

describe("3-state GDPR analytics consent mode", () => {
  it("is pending without a choice, granted on Accept, denied on Reject", () => {
    expect(analyticsConsentMode({ cookieString: "", navigator: {} })).toBe(
      "pending"
    );
    expect(
      analyticsConsentMode({ cookieString: cookie(true), navigator: {} })
    ).toBe("granted");
    expect(
      analyticsConsentMode({ cookieString: cookie(false), navigator: {} })
    ).toBe("denied");
  });

  it("treats DNT, GPC and the opt-out cookie as denied even without a choice", () => {
    expect(
      analyticsConsentMode({ cookieString: "", navigator: { doNotTrack: "1" } })
    ).toBe("denied");
    expect(
      analyticsConsentMode({
        cookieString: cookie(true),
        navigator: { globalPrivacyControl: true },
      })
    ).toBe("denied");
    expect(
      analyticsConsentMode({
        cookieString: "analytics_opt_out=1",
        navigator: {},
      })
    ).toBe("denied");
  });
});

describe("PostHog consent transitions", () => {
  it("no decision: initializes immediately in cookieless memory mode", () => {
    const { calls, configs, state } = run("off", ["pending"]);
    expect(state).toBe("pending");
    expect(calls).toStrictEqual(["init"]);
    expect(configs[0]).toMatchObject({
      autocapture: false,
      capture_pageleave: true,
      capture_pageview: true,
      disable_session_recording: true,
      persistence: "memory",
      person_profiles: "identified_only",
    });
  });

  it("re-syncing a pending page does not re-initialize", () => {
    const { calls, state } = run("off", ["pending", "pending"]);
    expect(state).toBe("pending");
    expect(calls).toStrictEqual(["init"]);
  });

  it("Accept upgrades the cookieless instance to localStorage+cookie", () => {
    const { calls, state } = run("off", ["pending", "granted"]);
    expect(state).toBe("granted");
    expect(calls).toStrictEqual([
      "init",
      "set_config:localStorage+cookie",
      "opt_in_capturing",
    ]);
  });

  it("a returning visitor who accepted starts persistent", () => {
    const { calls, configs, state } = run("off", ["granted"]);
    expect(state).toBe("granted");
    expect(calls).toStrictEqual(["init"]);
    expect(configs[0]?.persistence).toBe("localStorage+cookie");
  });

  it("Decline opts out, drops in-memory IDs and clears ph_* storage", () => {
    const { calls, state } = run("off", ["pending", "denied"]);
    expect(state).toBe("denied");
    expect(calls).toStrictEqual([
      "init",
      "opt_out_capturing",
      "set_config:memory",
      "reset",
      "clearStorage",
    ]);
  });

  it("Decline after Accept also tears down persistent analytics", () => {
    const { calls, state } = run("off", ["granted", "denied"]);
    expect(state).toBe("denied");
    expect(calls).toContain("opt_out_capturing");
    expect(calls.at(-1)).toBe("clearStorage");
  });

  it("a declined visitor never loads PostHog", () => {
    const { calls, state } = run("off", ["denied"]);
    expect(state).toBe("off");
    expect(calls).toStrictEqual(["clearStorage"]);
  });

  it("a later Accept after Decline re-enables persistent capture", () => {
    const { calls, state } = run("off", ["pending", "denied", "granted"]);
    expect(state).toBe("granted");
    expect(calls.slice(-2)).toStrictEqual([
      "set_config:localStorage+cookie",
      "opt_in_capturing",
    ]);
  });

  it("tolerates a client without optional consent methods", () => {
    const fake = fakeDeps();
    const deps: AnalyticsTransitionDeps = {
      ...fake.deps,
      client: { init: fake.deps.client.init, reset: fake.deps.client.reset },
    };
    expect(transitionAnalytics("pending", "granted", deps)).toBe("granted");
    expect(transitionAnalytics("granted", "denied", deps)).toBe("denied");
  });
});

describe("createPostHogConsentController", () => {
  const createMockClient = () => {
    let optedOut = false;
    const client: PostHogClientLike = {
      init: vi.fn(),
      capture: vi.fn(),
      captureException: vi.fn(),
      opt_in_capturing: vi.fn(() => {
        optedOut = false;
      }),
      opt_out_capturing: vi.fn(() => {
        optedOut = true;
      }),
      has_opted_out_capturing: vi.fn(() => optedOut),
      reset: vi.fn(),
      set_config: vi.fn(),
      get_distinct_id: vi.fn(() => "dist_123"),
      get_property: vi.fn((prop: string) =>
        prop === "$device_id" ? "dev_456" : undefined
      ),
    };
    return client;
  };

  const humanBrowser = () => ({
    secureContext: true,
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
    userAgentData: undefined,
    webdriver: false,
  });

  it("runs cookieless pre-consent, strips user_id, upgrades on accept, and scrubs on deny", () => {
    const client = createMockClient();
    const consentStore = createConsentStore({ cookieName: "test_consent" });
    const controller = createPostHogConsentController({
      client,
      apiKey: "phc_test_key",
      apiHost: "/ingest",
      appName: "test-app",
      consentStore,
      getBrowserSignals: humanBrowser,
      getNavigator: () => ({}),
      getReferrer: () => "https://github.com/kitze/repo?token=secret",
      getHostname: () => "example.com",
    });

    expect(controller.sync()).toBe("pending");
    expect(controller.isActive()).toBe(true);
    expect(controller.isPersistent()).toBe(false);
    expect(controller.getAnalyticsIds()).toBeNull();

    controller.capture("cta_click", { plan: "pro", user_id: "u_99" });
    expect(client.capture).toHaveBeenCalledWith(
      "cta_click",
      { app: "test-app", plan: "pro" },
      undefined
    );

    // Explicit accept upgrades in place to persistent storage
    controller.applyConsent({ analytics: true, marketing: false });
    expect(controller.getRuntime()).toBe("granted");
    expect(controller.isPersistent()).toBe(true);
    expect(client.set_config).toHaveBeenCalledWith({
      persistence: "localStorage+cookie",
    });
    expect(controller.getAnalyticsIds()).toStrictEqual({
      posthogDeviceId: "dev_456",
      posthogDistinctId: "dist_123",
    });

    controller.capture("checkout_started", { user_id: "u_99" });
    expect(client.capture).toHaveBeenLastCalledWith(
      "checkout_started",
      { app: "test-app", user_id: "u_99" },
      undefined
    );

    // Account opt-out suspends capturing without deleting consent cookie
    controller.setAccountOptOut(true);
    expect(controller.isActive()).toBe(false);
    expect(client.opt_out_capturing).toHaveBeenCalled();
    controller.setAccountOptOut(false);
    expect(client.opt_in_capturing).toHaveBeenCalled();

    // Explicit deny tears down and scrubs ph_* storage
    window.localStorage.setItem("ph_test", "1");
    controller.applyConsent({ analytics: false, marketing: false });
    expect(controller.getRuntime()).toBe("denied");
    expect(controller.isActive()).toBe(false);
    expect(window.localStorage.getItem("ph_test")).toBeNull();
    controller.destroy();
  });

  it("suppresses initialization in automated browsers", () => {
    const client = createMockClient();
    const controller = createPostHogConsentController({
      client,
      apiKey: "phc_bot",
      apiHost: "https://us.i.posthog.com",
      getBrowserSignals: () => ({
        secureContext: true,
        userAgent: "Mozilla/5.0 HeadlessChrome/130.0.0.0",
        userAgentData: undefined,
        webdriver: true,
      }),
      getNavigator: () => ({}),
    });

    expect(controller.sync()).toBe("off");
    expect(client.init).not.toHaveBeenCalled();
    controller.destroy();
  });

  it("accepts laravel-rust-posthog PostHogClientConfig directly", () => {
    const client = createMockClient();
    const rustConfig: PostHogClientConfig = {
      enabled: true,
      apiKey: "phc_rust_key",
      apiHost: "/ingest",
      autocapture: false,
      capturePageview: false,
      capturePageleave: true,
      captureExceptions: true,
      sessionRecording: false,
      personProfiles: "identified_only",
      respectConsent: true,
      appName: "zts-rust",
    };

    const controller = createPostHogConsentController({
      client,
      clientConfig: rustConfig,
      getBrowserSignals: humanBrowser,
      getNavigator: () => ({}),
    });

    expect(controller.sync()).toBe("pending");
    expect(client.init).toHaveBeenCalledWith(
      "phc_rust_key",
      expect.objectContaining({
        api_host: "/ingest",
        capture_pageview: false,
        capture_pageleave: true,
        persistence: "memory",
      })
    );

    controller.captureError(new Error("Boom sk_secret_123"));
    expect(client.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Boom [redacted]" }),
      { app: "zts-rust" }
    );
    controller.destroy();
  });
});
