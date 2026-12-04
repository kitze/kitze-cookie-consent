import { fireEvent, render, screen } from "@testing-library/react";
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
