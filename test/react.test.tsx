import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  CookieConsentBanner,
  CookieConsentProvider,
  PrivacyPreferencesButton,
  createConsentStore,
  createPostHogConsentController,
  useAnalyticsConsentMode,
  useAnalyticsRuntime,
  useConsentState,
  useCookieConsent,
  type ConsentLinkComponent,
  type PostHogClientLike,
  type ServerConsentState,
} from "../src";

const StatusProbe = () => {
  const { analyticsMode, analyticsAllowed, marketingAllowed, hasSavedConsent } =
    useCookieConsent();
  const state = useConsentState();
  const standaloneMode = useAnalyticsConsentMode();
  return (
    <div data-testid="probe">
      {JSON.stringify({
        analyticsMode,
        standaloneMode,
        analyticsAllowed,
        marketingAllowed,
        hasSavedConsent,
        state,
      })}
    </div>
  );
};

describe("React cookie consent components & hooks", () => {
  it("renders equal-prominence GDPR banner, persists consent, and re-opens via PrivacyPreferencesButton", () => {
    const onConsentChange = vi.fn();
    const store = createConsentStore({
      cookieName: "react_test_consent",
      eventPrefix: "react-test:consent",
    });

    render(
      <CookieConsentProvider store={store} onConsentChange={onConsentChange}>
        <StatusProbe />
        <PrivacyPreferencesButton label="Manage cookies" />
        <CookieConsentBanner />
      </CookieConsentProvider>
    );

    const acceptBtn = screen.getByRole("button", { name: "Accept all" });
    const rejectBtn = screen.getByRole("button", { name: "Reject all" });
    expect(acceptBtn).toBeInTheDocument();
    expect(rejectBtn).toBeInTheDocument();
    expect(acceptBtn.getAttribute("data-consent-action")).toBe("accept");
    expect(rejectBtn.getAttribute("data-consent-action")).toBe("reject");
    // Equal visual weight check: both share identical default inline styles
    expect(acceptBtn.getAttribute("style")).toBe(
      rejectBtn.getAttribute("style")
    );

    expect(screen.getByTestId("probe").textContent).toContain(
      '"analyticsMode":"pending"'
    );

    fireEvent.click(acceptBtn);

    expect(onConsentChange).toHaveBeenCalledWith({
      analytics: true,
      marketing: true,
    });
    expect(screen.queryByRole("button", { name: "Accept all" })).toBeNull();
    expect(screen.getByTestId("probe").textContent).toContain(
      '"analyticsMode":"granted"'
    );

    // Re-open preferences panel via PrivacyPreferencesButton
    fireEvent.click(screen.getByRole("button", { name: "Manage cookies" }));
    expect(screen.getByText("Privacy Preferences")).toBeInTheDocument();

    const analyticsSwitch = screen.getByRole("switch", {
      name: "Toggle analytics cookies",
    });
    const marketingSwitch = screen.getByRole("switch", {
      name: "Toggle marketing cookies",
    });
    expect(analyticsSwitch).toHaveAttribute("aria-checked", "true");
    expect(marketingSwitch).toHaveAttribute("aria-checked", "true");

    // Toggle marketing off and save
    fireEvent.click(marketingSwitch);
    expect(marketingSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));

    expect(onConsentChange).toHaveBeenLastCalledWith({
      analytics: true,
      marketing: false,
    });
    expect(screen.queryByText("Privacy Preferences")).toBeNull();

    // Escape closes panel when consent was already saved
    fireEvent.click(screen.getByRole("button", { name: "Manage cookies" }));
    expect(screen.getByText("Privacy Preferences")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("Privacy Preferences")).toBeNull();
  });

  it("supports custom LinkComponent and optional 3rd preferences category", () => {
    const CustomLink: ConsentLinkComponent = ({ href, children, className }) => (
      <a href={href} data-custom-router="inertia" className={className}>
        {children}
      </a>
    );
    const onConsentChange = vi.fn();
    const store = createConsentStore({
      cookieName: "custom_link_consent",
      eventPrefix: "custom-link:consent",
    });

    render(
      <CookieConsentProvider
        store={store}
        LinkComponent={CustomLink}
        privacyHref="/legal/privacy"
        showPreferencesCategory
        onConsentChange={onConsentChange}
      >
        <CookieConsentBanner />
      </CookieConsentProvider>
    );

    const policyLink = screen.getByRole("link", { name: "Privacy Policy" });
    expect(policyLink).toHaveAttribute("href", "/legal/privacy");
    expect(policyLink).toHaveAttribute("data-custom-router", "inertia");

    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    const prefSwitch = screen.getByRole("switch", {
      name: "Toggle preference cookies",
    });
    fireEvent.click(prefSwitch);
    fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));

    expect(onConsentChange).toHaveBeenCalledWith({
      analytics: false,
      marketing: false,
      preferences: true,
    });
  });

  it("integrates live PostHog consent controller and updates runtime via useAnalyticsRuntime", () => {
    const mockClient: PostHogClientLike = {
      init: vi.fn(),
      capture: vi.fn(),
      opt_in_capturing: vi.fn(),
      opt_out_capturing: vi.fn(),
      reset: vi.fn(),
      set_config: vi.fn(),
    };
    const store = createConsentStore({
      cookieName: "ph_react_consent",
      eventPrefix: "ph-react:consent",
    });
    const controller = createPostHogConsentController({
      client: mockClient,
      apiKey: "phc_ui",
      apiHost: "/ingest",
      consentStore: store,
      getBrowserSignals: () => ({
        secureContext: true,
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_6) AppleWebKit/605.1.15 Safari/605.1.15",
        userAgentData: undefined,
        webdriver: false,
      }),
      getNavigator: () => ({}),
    });

    const RuntimeProbe = () => {
      const runtime = useAnalyticsRuntime(controller);
      return <span data-testid="runtime">{runtime}</span>;
    };

    render(
      <CookieConsentProvider analyticsController={controller}>
        <RuntimeProbe />
        <CookieConsentBanner />
      </CookieConsentProvider>
    );

    expect(screen.getByTestId("runtime").textContent).toBe("pending");
    fireEvent.click(screen.getByRole("button", { name: "Accept all" }));
    expect(screen.getByTestId("runtime").textContent).toBe("granted");
    expect(mockClient.set_config).toHaveBeenCalledWith({
      persistence: "localStorage+cookie",
    });
    controller.destroy();
  });

  it("respects laravel-rust-cookie-consent ServerConsentState and GPC notice", () => {
    const serverConsent: ServerConsentState = {
      decided: false,
      bannerRequired: true,
      gpcActive: true,
      policyVersion: "2026-01",
      categories: {
        necessary: true,
        analytics: false,
        marketing: false,
        preferences: false,
      },
      decidedAt: null,
      endpoint: "/consent",
      privacyUrl: "/privacy-policy",
      country: "DE",
    };

    render(
      <CookieConsentProvider serverConsent={serverConsent}>
        <StatusProbe />
        <CookieConsentBanner />
      </CookieConsentProvider>
    );

    expect(screen.getByTestId("probe").textContent).toContain(
      '"analyticsMode":"denied"'
    );
    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      /Global Privacy Control/i
    );
  });

  it("renders safely during SSR without hydration errors", () => {
    const html = renderToString(
      <CookieConsentProvider>
        <CookieConsentBanner />
        <PrivacyPreferencesButton />
      </CookieConsentProvider>
    );
    // Banner stays hidden on initial SSR pass until client hydrates
    expect(html).not.toContain("Your privacy choices");
    expect(html).toContain("Privacy Preferences");
  });
});

describe("Astra React integration regression tests", () => {
  const humanSignals = () => ({
    secureContext: true,
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_6) AppleWebKit/605.1.15 Safari/605.1.15",
    userAgentData: undefined,
    webdriver: false,
  });

  const makeMockClient = (): PostHogClientLike => ({
    init: vi.fn(),
    capture: vi.fn(),
    captureException: vi.fn(),
    opt_in_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    reset: vi.fn(),
    set_config: vi.fn(),
  });

  const makeServerState = (
    overrides: Partial<ServerConsentState> = {}
  ): ServerConsentState => ({
    decided: true,
    bannerRequired: false,
    gpcActive: false,
    policyVersion: "2026-01",
    categories: {
      necessary: true,
      analytics: true,
      marketing: true,
      preferences: true,
    },
    decidedAt: 1_770_000_000,
    endpoint: "/consent",
    privacyUrl: "/privacy",
    country: "DE",
    ...overrides,
  });

  it("converges provider and analyticsController when serverConsent prop updates without cookie changes", () => {
    const client = makeMockClient();
    const store = createConsentStore({
      cookieName: "srv_sync_consent",
      eventPrefix: "srv-sync:consent",
    });
    const controller = createPostHogConsentController({
      client,
      apiKey: "phc_srv",
      apiHost: "/ingest",
      consentStore: store,
      getBrowserSignals: humanSignals,
      getNavigator: () => ({}),
    });

    const Probe = () => {
      const { analyticsMode, analyticsRuntime } = useCookieConsent();
      return (
        <span data-testid="srv-probe">{`${analyticsMode}:${analyticsRuntime}`}</span>
      );
    };

    const { rerender } = render(
      <CookieConsentProvider
        analyticsController={controller}
        serverConsent={makeServerState({
          decided: true,
          categories: {
            necessary: true,
            analytics: true,
            marketing: false,
            preferences: false,
          },
        })}
      >
        <Probe />
      </CookieConsentProvider>
    );

    expect(screen.getByTestId("srv-probe").textContent).toBe("granted:granted");
    expect(controller.getRuntime()).toBe("granted");

    // Inertia-like navigation updates serverConsent to denied without touching document.cookie
    rerender(
      <CookieConsentProvider
        analyticsController={controller}
        serverConsent={makeServerState({
          decided: true,
          categories: {
            necessary: true,
            analytics: false,
            marketing: false,
            preferences: false,
          },
        })}
      >
        <Probe />
      </CookieConsentProvider>
    );

    expect(screen.getByTestId("srv-probe").textContent).toBe("denied:denied");
    expect(controller.getRuntime()).toBe("denied");
    controller.destroy();
  });

  it("serializes concurrent server consent POST updates and reports sync errors", async () => {
    const deferreds: Array<{
      body: string;
      resolve: (res: Response) => void;
    }> = [];
    const fetchOrder: string[] = [];

    const mockFetch = vi.fn<typeof fetch>((_input, init) => {
      const body = String(init?.body ?? "");
      fetchOrder.push(body);
      return new Promise<Response>((resolve) => {
        deferreds.push({ body, resolve });
      });
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = mockFetch;
    const onServerSyncError = vi.fn();
    const onServerSyncSuccess = vi.fn();

    try {
      const store = createConsentStore({
        cookieName: "serial_sync_consent",
        eventPrefix: "serial-sync:consent",
      });

      const Controls = () => {
        const { acceptAll, rejectAll } = useCookieConsent();
        return (
          <div>
            <button type="button" onClick={acceptAll}>
              AcceptNow
            </button>
            <button type="button" onClick={rejectAll}>
              RejectNow
            </button>
          </div>
        );
      };

      render(
        <CookieConsentProvider
          store={store}
          syncToServer
          serverEndpoint="/consent"
          onServerSyncError={onServerSyncError}
          onServerSyncSuccess={onServerSyncSuccess}
        >
          <Controls />
        </CookieConsentProvider>
      );

      // Submit two rapid choices before the first fetch resolves
      fireEvent.click(screen.getByText("AcceptNow"));
      fireEvent.click(screen.getByText("RejectNow"));

      // Second POST must wait until first POST finishes (serialized!)
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(fetchOrder[0]).toBe(
        JSON.stringify({ analytics: true, marketing: true, preferences: false })
      );

      // Resolve first POST -> second POST starts now
      await act(async () => {
        deferreds[0]!.resolve(
          new Response(
            JSON.stringify(
              makeServerState({
                categories: {
                  necessary: true,
                  analytics: true,
                  marketing: true,
                  preferences: false,
                },
              })
            ),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(fetchOrder[1]).toBe(
        JSON.stringify({
          analytics: false,
          marketing: false,
          preferences: false,
        })
      );

      // Resolve second POST
      await act(async () => {
        deferreds[1]!.resolve(
          new Response(
            JSON.stringify(
              makeServerState({
                categories: {
                  necessary: true,
                  analytics: false,
                  marketing: false,
                  preferences: false,
                },
              })
            ),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
        await Promise.resolve();
        await Promise.resolve();
      });

      // Only the latest acknowledged response is reported
      expect(onServerSyncSuccess).toHaveBeenCalledTimes(1);
      expect(onServerSyncSuccess.mock.calls[0]?.[1]).toStrictEqual({
        analytics: false,
        marketing: false,
      });

      // Trigger a failing sync -> onServerSyncError fires
      fireEvent.click(screen.getByText("AcceptNow"));
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        deferreds[2]!.resolve(new Response("error", { status: 500 }));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(onServerSyncError).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("throws an explicit configuration error when store and analyticsController use different ConsentStores", () => {
    const storeA = createConsentStore({
      cookieName: "split_a",
      eventPrefix: "split-a:consent",
    });
    const storeB = createConsentStore({
      cookieName: "split_b",
      eventPrefix: "split-b:consent",
    });
    const controller = createPostHogConsentController({
      client: makeMockClient(),
      apiKey: "phc_split",
      apiHost: "/ingest",
      consentStore: storeB,
      getBrowserSignals: humanSignals,
    });

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() =>
        render(
          <CookieConsentProvider
            store={storeA}
            analyticsController={controller}
          >
            <div />
          </CookieConsentProvider>
        )
      ).toThrow(/different ConsentStore instances/);

      expect(() =>
        render(
          <CookieConsentBanner
            store={storeA}
            analyticsController={controller}
          />
        )
      ).toThrow(/different ConsentStore instances/);
    } finally {
      errSpy.mockRestore();
      controller.destroy();
    }
  });

  it("inherits provider resolved consent, analyticsMode, and analyticsRuntime in standalone hooks called without arguments", () => {
    const client = makeMockClient();
    const controller = createPostHogConsentController({
      client,
      apiKey: "phc_inherit",
      apiHost: "/ingest",
      consentStore: createConsentStore({
        cookieName: "inherit_consent",
        eventPrefix: "inherit:consent",
      }),
      getBrowserSignals: humanSignals,
      getNavigator: () => ({}),
    });

    const HookProbe = () => {
      const ctx = useCookieConsent();
      const consent = useConsentState();
      const mode = useAnalyticsConsentMode();
      const runtime = useAnalyticsRuntime();
      return (
        <div data-testid="inherit-probe">
          {JSON.stringify({
            ctxConsent: ctx.consent,
            consent,
            ctxMode: ctx.analyticsMode,
            mode,
            ctxRuntime: ctx.analyticsRuntime,
            runtime,
          })}
        </div>
      );
    };

    render(
      <CookieConsentProvider
        analyticsController={controller}
        serverConsent={makeServerState()}
      >
        <HookProbe />
      </CookieConsentProvider>
    );

    const parsed = JSON.parse(
      screen.getByTestId("inherit-probe").textContent ?? "{}"
    );
    expect(parsed.consent).toStrictEqual(parsed.ctxConsent);
    expect(parsed.consent).toStrictEqual({
      analytics: true,
      marketing: true,
      preferences: true,
    });
    expect(parsed.mode).toBe("granted");
    expect(parsed.runtime).toBe("granted");
    controller.destroy();
  });

  it("preserves server-only consent values when reopening preferences via PrivacyPreferencesButton", () => {
    const onConsentChange = vi.fn();
    render(
      <CookieConsentProvider
        serverConsent={makeServerState({
          decided: true,
          categories: {
            necessary: true,
            analytics: true,
            marketing: true,
            preferences: true,
          },
        })}
        showPreferencesCategory
        onConsentChange={onConsentChange}
      >
        <PrivacyPreferencesButton label="Open Prefs" />
        <CookieConsentBanner />
      </CookieConsentProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Prefs" }));
    expect(
      screen.getByRole("switch", { name: "Toggle analytics cookies" })
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("switch", { name: "Toggle marketing cookies" })
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("switch", { name: "Toggle preference cookies" })
    ).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
    expect(onConsentChange).toHaveBeenCalledWith({
      analytics: true,
      marketing: true,
      preferences: true,
    });
  });

  it("updates provider and standalone useAnalyticsConsentMode when only the opt-out cookie changes", () => {
    const store = createConsentStore({
      cookieName: "optout_only_consent",
      optOutCookieName: "optout_only_flag",
      eventPrefix: "optout-only:consent",
    });
    store.write({ analytics: true, marketing: false });

    const Probe = () => {
      const { analyticsMode } = useCookieConsent();
      const hookMode = useAnalyticsConsentMode({ store });
      return <span data-testid="optout-probe">{`${analyticsMode}:${hookMode}`}</span>;
    };

    render(
      <CookieConsentProvider store={store}>
        <Probe />
      </CookieConsentProvider>
    );

    expect(screen.getByTestId("optout-probe").textContent).toBe(
      "granted:granted"
    );

    // Set opt-out cookie without altering cookie_consent, then notify via visibilitychange
    act(() => {
      document.cookie = "optout_only_flag=1; Path=/";
      window.dispatchEvent(new Event("pageshow"));
    });
    expect(screen.getByTestId("optout-probe").textContent).toBe(
      "denied:denied"
    );

    // Clear opt-out cookie via public store method (must emit invalidation)
    act(() => {
      store.clearOptOutCookie();
    });
    expect(screen.getByTestId("optout-probe").textContent).toBe(
      "granted:granted"
    );
  });

  it("detaches controller global error listeners when provider unmounts", () => {
    const clientA = makeMockClient();
    const clientB = makeMockClient();
    const controllerA = createPostHogConsentController({
      client: clientA,
      apiKey: "phc_a",
      apiHost: "/ingest",
      consentStore: createConsentStore({ cookieName: "unmount_a" }),
      getBrowserSignals: humanSignals,
      getNavigator: () => ({}),
    });
    const controllerB = createPostHogConsentController({
      client: clientB,
      apiKey: "phc_b",
      apiHost: "/ingest",
      consentStore: createConsentStore({ cookieName: "unmount_b" }),
      getBrowserSignals: humanSignals,
      getNavigator: () => ({}),
    });

    const first = render(
      <CookieConsentProvider analyticsController={controllerA}>
        <div />
      </CookieConsentProvider>
    );
    first.unmount();

    const second = render(
      <CookieConsentProvider analyticsController={controllerB}>
        <div />
      </CookieConsentProvider>
    );

    window.dispatchEvent(
      new ErrorEvent("error", { error: new Error("active only") })
    );
    expect(clientA.captureException).not.toHaveBeenCalled();
    expect(clientB.captureException).toHaveBeenCalledTimes(1);

    second.unmount();
  });

  it("catches sync throws and async rejections in onConsentChange without losing UI updates or causing unhandled rejections", async () => {
    const onProviderErr = vi.fn();
    const onBannerErr = vi.fn();
    const syncErr = new Error("sync callback boom");
    const asyncErr = new Error("async callback boom");

    const store = createConsentStore({
      cookieName: "cb_err_consent",
      eventPrefix: "cb-err:consent",
    });

    render(
      <CookieConsentProvider
        store={store}
        onConsentChange={() => Promise.reject(asyncErr)}
        onConsentChangeError={onProviderErr}
      >
        <CookieConsentBanner
          onConsentChange={() => {
            throw syncErr;
          }}
          onConsentChangeError={onBannerErr}
        />
      </CookieConsentProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
      await Promise.resolve();
    });

    // Panel closes, consent retained, both errors reported cleanly
    expect(screen.queryByText("Privacy Preferences")).toBeNull();
    expect(store.read()).toStrictEqual({ analytics: false, marketing: false });
    expect(onBannerErr).toHaveBeenCalledWith(syncErr, {
      analytics: false,
      marketing: false,
    });
    expect(onProviderErr).toHaveBeenCalledWith(asyncErr, {
      analytics: false,
      marketing: false,
    });
  });

  it("allows dismissing manually opened preferences when decided is false and bannerRequired is false", () => {
    const store = createConsentStore({
      cookieName: "dismiss_optional_consent",
      eventPrefix: "dismiss-optional:consent",
    });

    render(
      <CookieConsentProvider
        store={store}
        serverConsent={makeServerState({
          decided: false,
          bannerRequired: false,
        })}
      >
        <PrivacyPreferencesButton label="Preferences" />
        <CookieConsentBanner />
      </CookieConsentProvider>
    );

    // Banner is initially hidden
    expect(screen.queryByText("Your privacy choices")).toBeNull();

    // Open preferences manually -> Close button must exist and dismiss cleanly
    fireEvent.click(screen.getByRole("button", { name: "Preferences" }));
    expect(screen.getByText("Privacy Preferences")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Close privacy preferences" })
    );
    expect(screen.queryByText("Privacy Preferences")).toBeNull();
    expect(store.read()).toBeNull();

    // Escape also dismisses without saving consent
    fireEvent.click(screen.getByRole("button", { name: "Preferences" }));
    expect(screen.getByText("Privacy Preferences")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("Privacy Preferences")).toBeNull();
    expect(store.read()).toBeNull();
  });

  it("renders safely and applies decisions in memory when document.cookie is blocked", () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "cookie"
    );
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => {
        throw new DOMException("Blocked", "SecurityError");
      },
      set: () => {
        throw new DOMException("Blocked", "SecurityError");
      },
    });

    try {
      const store = createConsentStore({
        cookieName: "react_blocked_consent",
        eventPrefix: "react-blocked:consent",
      });
      const Probe = () => {
        const { analyticsMode, storagePersisted } = useCookieConsent();
        return (
          <span data-testid="blocked-probe">{`${analyticsMode}:${storagePersisted}`}</span>
        );
      };

      render(
        <CookieConsentProvider store={store}>
          <Probe />
          <CookieConsentBanner />
        </CookieConsentProvider>
      );

      expect(screen.getByTestId("blocked-probe").textContent).toBe(
        "pending:true"
      );
      fireEvent.click(screen.getByRole("button", { name: "Accept all" }));
      expect(screen.queryByRole("button", { name: "Accept all" })).toBeNull();
      expect(screen.getByTestId("blocked-probe").textContent).toBe(
        "granted:false"
      );
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(document, "cookie", originalDescriptor);
      } else {
        delete (document as unknown as { cookie?: string }).cookie;
      }
    }
  });

  it("shares React context and runtime singletons across built dist root, /core, and /react entry points", async () => {
    const rootMod = (await import(
      /* @vite-ignore */ ["..", "dist", "index.js"].join("/")
    )) as typeof import("../src");
    const coreMod = (await import(
      /* @vite-ignore */ ["..", "dist", "core.js"].join("/")
    )) as typeof import("../src/core");
    const reactMod = (await import(
      /* @vite-ignore */ ["..", "dist", "react.js"].join("/")
    )) as typeof import("../src/react");

    const MixedConsumer = () => {
      // Provider from root, hooks from /react
      const ctx = reactMod.useCookieConsent();
      const rt = reactMod.useAnalyticsRuntime();
      return (
        <span data-testid="dist-probe">{`${ctx.analyticsMode}:${rt}`}</span>
      );
    };

    const Provider = rootMod.CookieConsentProvider;
    const store = coreMod.createConsentStore({
      cookieName: "dist_test_consent",
      eventPrefix: "dist-test:consent",
    });

    render(
      <Provider store={store}>
        <MixedConsumer />
      </Provider>
    );

    expect(screen.getByTestId("dist-probe").textContent).toBe("pending:off");

    // Mutate runtime singleton via /core -> /react hook must react!
    act(() => {
      coreMod.setAnalyticsRuntime("granted");
    });
    expect(screen.getByTestId("dist-probe").textContent).toBe(
      "pending:granted"
    );

    // Reset singleton back to "off"
    act(() => {
      coreMod.setAnalyticsRuntime("off");
    });
  });
});
