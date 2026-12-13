import { describe, expect, it, vi } from "vitest";

import {
  analyticsConsentMode,
  createConsentStore,
  createPostHogConsentController,
  formatConsentCookie,
  getPostHogInitOptions,
  listenForClientErrors,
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

  it("downgrades granted runtime back to pending by switching to memory, resetting, and clearing storage", () => {
    const { calls, state } = run("off", ["granted", "pending"]);
    expect(state).toBe("pending");
    expect(calls).toStrictEqual([
      "init",
      "set_config:memory",
      "reset",
      "clearStorage",
    ]);

    // Without set_config, downgrade falls back to conservative teardown ("denied")
    const fake = fakeDeps();
    const limitedDeps: AnalyticsTransitionDeps = {
      ...fake.deps,
      client: {
        init: fake.deps.client.init,
        opt_out_capturing: fake.deps.client.opt_out_capturing,
        reset: fake.deps.client.reset,
      },
    };
    expect(transitionAnalytics("granted", "pending", limitedDeps)).toBe(
      "denied"
    );
    expect(fake.calls).toStrictEqual([
      "opt_out_capturing",
      "reset",
      "clearStorage",
    ]);
  });

  it("distinguishes supported from unsupported transitions when optional client methods are absent", () => {
    const fake = fakeDeps();
    const minimalDeps: AnalyticsTransitionDeps = {
      ...fake.deps,
      client: { init: fake.deps.client.init, reset: fake.deps.client.reset },
    };
    // Cannot upgrade pending -> granted without set_config
    expect(transitionAnalytics("pending", "granted", minimalDeps)).toBe(
      "pending"
    );
    // Cannot re-enable denied -> granted without set_config & opt_in_capturing
    expect(transitionAnalytics("denied", "granted", minimalDeps)).toBe(
      "denied"
    );
    // Teardown to denied still resets and clears storage
    expect(transitionAnalytics("granted", "denied", minimalDeps)).toBe(
      "denied"
    );
    expect(fake.calls).toStrictEqual(["reset", "clearStorage"]);
  });

  it.each(["opt_out_capturing", "set_config", "reset"] as const)(
    "isolates SDK exceptions during teardown (%s throws) and still clears storage",
    (failingStep) => {
      const fake = fakeDeps();
      const errors: Array<{ error: unknown; step: string }> = [];
      const boom = new Error(`${failingStep} boom`);

      const deps: AnalyticsTransitionDeps = {
        ...fake.deps,
        onError: (error, step) => errors.push({ error, step }),
        client: {
          ...fake.deps.client,
          [failingStep]: () => {
            fake.calls.push(`${failingStep}:throw`);
            throw boom;
          },
        },
      };

      expect(transitionAnalytics("granted", "denied", deps)).toBe("denied");
      expect(fake.calls.at(-1)).toBe("clearStorage");
      expect(errors).toStrictEqual([{ error: boom, step: failingStep }]);
    }
  );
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

  it("reconciles controller runtime when consent cookie is removed (granted -> pending) and publishes denied when teardown throws", () => {
    const client = createMockClient();
    const store = createConsentStore({ cookieName: "expire_test_consent" });
    const controller = createPostHogConsentController({
      client,
      apiKey: "phc_expire",
      apiHost: "/ingest",
      consentStore: store,
      getBrowserSignals: humanBrowser,
      getNavigator: () => ({}),
    });

    controller.applyConsent({ analytics: true, marketing: false });
    expect(controller.getRuntime()).toBe("granted");
    expect(controller.isPersistent()).toBe(true);

    // Simulate consent cookie expiring/disappearing while app stays open
    document.cookie =
      "expire_test_consent=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; Path=/";
    expect(controller.consentMode()).toBe("pending");
    expect(controller.sync()).toBe("pending");
    expect(controller.getRuntime()).toBe("pending");
    expect(controller.isPersistent()).toBe(false);
    expect(client.set_config).toHaveBeenLastCalledWith({
      persistence: "memory",
    });
    expect(client.reset).toHaveBeenCalled();

    // Teardown exception still publishes "denied" to runtime subscribers
    const onRuntime = vi.fn();
    const unsub = controller.subscribeRuntime(onRuntime);
    const transitionErrors: string[] = [];
    const throwingClient = createMockClient();
    throwingClient.opt_out_capturing = vi.fn(() => {
      throw new Error("opt out failed");
    });
    const controller2 = createPostHogConsentController({
      client: throwingClient,
      apiKey: "phc_throw",
      apiHost: "/ingest",
      consentStore: createConsentStore({ cookieName: "throw_test_consent" }),
      getBrowserSignals: humanBrowser,
      getNavigator: () => ({}),
      onTransitionError: (_err, step) => transitionErrors.push(step),
    });
    controller2.applyConsent({ analytics: true, marketing: false });
    expect(controller2.getRuntime()).toBe("granted");
    window.localStorage.setItem("ph_must_clear", "1");

    controller2.applyConsent({ analytics: false, marketing: false });
    expect(controller2.getRuntime()).toBe("denied");
    expect(window.localStorage.getItem("ph_must_clear")).toBeNull();
    expect(transitionErrors).toEqual(["opt_out_capturing"]);

    unsub();
    controller.destroy();
    controller2.destroy();
  });

  it("prevents stale listenForClientErrors cleanup from invalidating a newer registration", () => {
    const handlerA = vi.fn();
    const handlerB = vi.fn();
    const handlerC = vi.fn();

    const cleanupA = listenForClientErrors(handlerA);
    cleanupA();

    const cleanupB = listenForClientErrors(handlerB);
    // Calling stale cleanupA again must NOT clear handlerB's registration
    cleanupA();

    // Third registration should return handlerB's active cleanup instead of adding duplicates
    const cleanupC = listenForClientErrors(handlerC);
    expect(cleanupC).toBe(cleanupB);

    const err = new Error("global boom");
    window.dispatchEvent(new ErrorEvent("error", { error: err }));
    expect(handlerA).not.toHaveBeenCalled();
    expect(handlerB).toHaveBeenCalledTimes(1);
    expect(handlerC).not.toHaveBeenCalled();

    cleanupB();
  });
});
