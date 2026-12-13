import { describe, expect, it, vi } from "vitest";

import {
  analyticsConsentMode,
  clearAnalyticsOptOutCookie,
  clearServerConsent,
  createConsentStore,
  formatConsentCookie,
  fromServerConsentState,
  getPostHogInitOptions,
  hasAnalyticsOptOutCookie,
  isAnalyticsConsentAllowed,
  isBrowserPrivacySignalActive,
  isMarketingConsentAllowed,
  isMatchingCookieDomain,
  isPreferencesConsentAllowed,
  isServerPrivacySignalActive,
  parseConsentCookie,
  parseCookieString,
  redactSensitiveText,
  resolveConsentStorageConfig,
  sanitizeAnalyticsCaptureEvent,
  sanitizeAnalyticsUrl,
  sanitizeError,
  stripSensitiveAnalyticsProps,
  syncConsentToServer,
  writeConsent,
  writeConsentCookie,
  type ServerConsentState,
} from "../src/core";

describe("GDPR consent cookie & privacy signal enforcement", () => {
  it("defaults analytics, marketing, and preferences OFF when cookie is absent or invalid", () => {
    expect(parseConsentCookie("")).toBeNull();
    expect(parseConsentCookie(null)).toBeNull();
    expect(parseConsentCookie(undefined)).toBeNull();
    expect(parseConsentCookie("invalid")).toBeNull();
    expect(parseConsentCookie("%E0%A4%A")).toBeNull();
    expect(isAnalyticsConsentAllowed({ cookieString: "", navigator: {} })).toBe(
      false
    );
    expect(isMarketingConsentAllowed({ cookieString: "", navigator: {} })).toBe(
      false
    );
    expect(
      isPreferencesConsentAllowed({ cookieString: "", navigator: {} })
    ).toBe(false);
  });

  it("formats and parses both 2-category and 3-category consent cookies", () => {
    expect(formatConsentCookie({ analytics: true, marketing: false })).toBe(
      "v1:a=1:m=0"
    );
    expect(parseConsentCookie("v1:a=1:m=0")).toStrictEqual({
      analytics: true,
      marketing: false,
    });
    expect(
      parseConsentCookie(encodeURIComponent("v1:a=0:m=1"))
    ).toStrictEqual({
      analytics: false,
      marketing: true,
    });
    expect(
      formatConsentCookie({
        analytics: true,
        marketing: false,
        preferences: true,
      })
    ).toBe("v1:a=1:m=0:p=1");
    expect(parseConsentCookie("v1:a=1:m=0:p=1")).toStrictEqual({
      analytics: true,
      marketing: false,
      preferences: true,
    });
  });

  it("enforces consent, DNT, GPC, and opt-out cookies", () => {
    const cookie = `cookie_consent=${formatConsentCookie({ analytics: true, marketing: true, preferences: true })}`;
    expect(
      isAnalyticsConsentAllowed({ cookieString: cookie, navigator: {} })
    ).toBe(true);
    expect(
      isMarketingConsentAllowed({ cookieString: cookie, navigator: {} })
    ).toBe(true);
    expect(
      isPreferencesConsentAllowed({ cookieString: cookie, navigator: {} })
    ).toBe(true);
    expect(
      isAnalyticsConsentAllowed({
        cookieString: cookie,
        navigator: { doNotTrack: "1" },
      })
    ).toBe(false);
    expect(
      isMarketingConsentAllowed({
        cookieString: cookie,
        navigator: { globalPrivacyControl: true },
      })
    ).toBe(false);
    expect(
      isPreferencesConsentAllowed({
        cookieString: cookie,
        navigator: { globalPrivacyControl: true },
      })
    ).toBe(false);
    expect(
      isAnalyticsConsentAllowed({
        cookieString: `${cookie}; analytics_opt_out=1`,
        navigator: {},
      })
    ).toBe(false);
    expect(
      hasAnalyticsOptOutCookie("__ph_opt_in_out_phc_test=0", "phc_test")
    ).toBe(true);
    expect(hasAnalyticsOptOutCookie("__ph_opt_in_out_anykey=0")).toBe(true);
    expect(hasAnalyticsOptOutCookie("__ph_opt_in_out_anykey=1")).toBe(false);
  });

  it("detects browser DNT/GPC and HTTP Sec-GPC/DNT headers", () => {
    expect(isBrowserPrivacySignalActive({ doNotTrack: "1" })).toBe(true);
    expect(isBrowserPrivacySignalActive({ globalPrivacyControl: true })).toBe(
      true
    );
    expect(
      isBrowserPrivacySignalActive({
        doNotTrack: "0",
        globalPrivacyControl: false,
      })
    ).toBe(false);
    expect(isBrowserPrivacySignalActive(null)).toBe(false);

    expect(isServerPrivacySignalActive(new Headers({ "Sec-GPC": "1" }))).toBe(
      true
    );
    expect(isServerPrivacySignalActive({ DNT: "1" })).toBe(true);
    expect(
      isServerPrivacySignalActive({ "sec-gpc": ["1"] }, { honorDnt: false })
    ).toBe(true);
    expect(
      isServerPrivacySignalActive({ DNT: "1" }, { honorDnt: false })
    ).toBe(false);
    expect(isServerPrivacySignalActive({})).toBe(false);
  });

  it("writes consent cookies and scrubs ph_* and marketing storage on deny", () => {
    document.cookie = "ph_project_posthog=abc; Path=/";
    document.cookie = "analytics_session=sess1; Path=/";
    document.cookie = "affonso_referral=ref1; Path=/";
    document.cookie = "_fbp=fb1; Path=/";
    window.localStorage.setItem("ph_project_posthog", "secret");
    window.localStorage.setItem("keep_me", "yes");
    window.sessionStorage.setItem("ph_session", "secret");
    window.sessionStorage.setItem("keep_session", "yes");

    const listener = vi.fn();
    const store = createConsentStore();
    const unsub = store.subscribeChange(listener);

    writeConsent({ analytics: false, marketing: false });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.read()).toStrictEqual({ analytics: false, marketing: false });
    expect(document.cookie).toContain("analytics_opt_out=1");
    expect(document.cookie).not.toContain("ph_project_posthog=");
    expect(document.cookie).not.toContain("analytics_session=");
    expect(document.cookie).not.toContain("affonso_referral=");
    expect(document.cookie).not.toContain("_fbp=");
    expect(window.localStorage.getItem("ph_project_posthog")).toBeNull();
    expect(window.localStorage.getItem("keep_me")).toBe("yes");
    expect(window.sessionStorage.getItem("ph_session")).toBeNull();
    expect(window.sessionStorage.getItem("keep_session")).toBe("yes");

    // Re-accepting clears opt-out cookies
    document.cookie = "__ph_opt_in_out_phc_abc=0; Path=/";
    writeConsent({ analytics: true, marketing: true }, undefined, "phc_abc");
    expect(document.cookie).not.toContain("analytics_opt_out=1");
    expect(document.cookie).not.toContain("__ph_opt_in_out_phc_abc=0");
    expect(store.mode({ navigator: {} })).toBe("granted");

    unsub();
  });

  it("matches cookie root domains and subdomains safely", () => {
    expect(isMatchingCookieDomain("gifs.so", ".gifs.so")).toBe(true);
    expect(isMatchingCookieDomain("www.gifs.so", "gifs.so")).toBe(true);
    expect(isMatchingCookieDomain("api.gifs.so", ".gifs.so")).toBe(true);
    expect(isMatchingCookieDomain("notgifs.so", ".gifs.so")).toBe(false);
    expect(isMatchingCookieDomain("localhost", ".gifs.so")).toBe(false);
    expect(isMatchingCookieDomain("gifs.so", undefined)).toBe(false);
  });

  it("interoperates with laravel-rust-cookie-consent ServerConsentState and endpoints", async () => {
    const serverState: ServerConsentState = {
      decided: true,
      bannerRequired: false,
      gpcActive: false,
      policyVersion: "2026-01",
      categories: {
        necessary: true,
        analytics: true,
        marketing: false,
        preferences: true,
      },
      decidedAt: 1_770_000_000,
      endpoint: "/consent",
      privacyUrl: "/privacy",
      country: "DE",
    };

    expect(fromServerConsentState(serverState)).toStrictEqual({
      analytics: true,
      marketing: false,
      preferences: true,
    });
    expect(
      analyticsConsentMode({
        cookieString: "",
        navigator: {},
        serverConsent: serverState,
      })
    ).toBe("granted");
    expect(
      analyticsConsentMode({
        cookieString: "",
        navigator: {},
        serverConsent: { ...serverState, gpcActive: true },
      })
    ).toBe("denied");

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify(serverState), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    const synced = await syncConsentToServer(
      "/consent",
      { analytics: true, marketing: false, preferences: true },
      { fetch: mockFetch, headers: { "X-CSRF-TOKEN": "tok" } }
    );
    expect(synced?.policyVersion).toBe("2026-01");
    expect(mockFetch).toHaveBeenCalledWith(
      "/consent",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          analytics: true,
          marketing: false,
          preferences: true,
        }),
      })
    );

    const deleteFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ cleared: true })));
    expect(await clearServerConsent("/consent", { fetch: deleteFetch })).toBe(
      true
    );
  });
});

describe("Privacy-hardened PostHog config & event sanitization", () => {
  it("uses privacy-hardened PostHog init options and strips non-UTM URL params", () => {
    const opts = getPostHogInitOptions({
      apiHost: "https://posthog.server.kitze.io",
      referringDomain: "x.com",
    });
    expect(opts.autocapture).toBe(false);
    expect(opts.capture_dead_clicks).toBe(false);
    expect(opts.disable_session_recording).toBe(true);
    expect(opts.enable_recording_console_log).toBe(false);
    expect(opts.mask_all_text).toBe(true);
    expect(opts.mask_all_element_attributes).toBe(true);
    expect(opts.save_campaign_params).toBe(false);
    expect(opts.save_referrer).toBe(false);
    expect(opts.respect_dnt).toBe(true);
    expect(opts.persistence).toBe("memory");

    expect(
      sanitizeAnalyticsUrl(
        "https://user:pass@example.com/g/123?utm_source=x&fbclid=secret&token=abc#frag"
      )
    ).toBe("https://example.com/g/123?utm_source=x");
    expect(sanitizeAnalyticsUrl("javascript:alert(1)")).toBe("[redacted-url]");
    expect(sanitizeAnalyticsUrl("$direct")).toBe("$direct");
  });

  it("sanitizes capture events, drops autocapture, and redacts sensitive fields", () => {
    const droppedWhenDenied = sanitizeAnalyticsCaptureEvent(
      {
        event: "$pageview",
        properties: { $current_url: "https://example.com/?token=123" },
        timestamp: new Date(),
        uuid: "u-1",
      },
      "$direct",
      false
    );
    expect(droppedWhenDenied).toBeNull();

    const droppedAutocapture = sanitizeAnalyticsCaptureEvent(
      {
        event: "$autocapture",
        properties: {},
      },
      "$direct",
      true
    );
    expect(droppedAutocapture).toBeNull();

    const kept = sanitizeAnalyticsCaptureEvent(
      {
        event: "$pageview",
        properties: {
          $current_url: "https://example.com/?utm_medium=social&secret=xyz",
          $referrer: "https://mail.example.com/reset?token=leak",
          email: "leak@example.com",
          fbclid: "fb-secret",
          $exception_message:
            "Failed with sk_live_12345 for alice@example.com",
        } as Record<string, unknown>,
        timestamp: new Date(),
        uuid: "u-2",
      },
      "mail.example.com",
      true
    );
    expect(kept?.properties["$current_url"]).toBe(
      "https://example.com/?utm_medium=social"
    );
    expect(kept?.properties["$referring_domain"]).toBe("mail.example.com");
    expect("email" in (kept?.properties ?? {})).toBe(false);
    expect("fbclid" in (kept?.properties ?? {})).toBe(false);
    expect("$referrer" in (kept?.properties ?? {})).toBe(false);
    expect(kept?.properties["$exception_message"]).toBe(
      "Failed with [redacted] for [redacted-email]"
    );
  });

  it("strips sensitive props and redacts tokens/emails in errors", () => {
    const cleaned = stripSensitiveAnalyticsProps(
      {
        api_key: "sk_secret",
        $referrer: "https://secret.com/path",
        landing_url: "https://example.com/p?ref=hn&code=123",
        note: "Bearer eyJabc.def and user@example.com",
        count: 42,
      },
      "news.ycombinator.com"
    );
    expect(cleaned).toStrictEqual({
      landing_url: "https://example.com/p?ref=hn",
      note: "[redacted] and [redacted-email]",
      count: 42,
      $referring_domain: "news.ycombinator.com",
    });

    expect(
      redactSensitiveText(
        "postgres://admin:supersecret@db.internal:5432/app token=abc123"
      )
    ).toBe("postgres://[redacted]@db.internal:5432/app token=[redacted]");

    const err = new Error("Auth failed: ghp_secret123 for bob@test.io");
    const sanitized = sanitizeError(err);
    expect(sanitized.message).toBe(
      "Auth failed: [redacted] for [redacted-email]"
    );
  });
});

describe("Astra storage, config, parser, and cross-tab regression tests", () => {
  it("preserves Object.prototype property names in parseCookieString and keeps first-occurrence semantics", () => {
    const parsed = parseCookieString(
      "constructor=one; toString=two; dup=first; dup=second"
    );
    expect(parsed["constructor"]).toBe("one");
    expect(parsed["toString"]).toBe("two");
    expect(parsed["dup"]).toBe("first");
  });

  it("preserves fractional maxAgeDays idempotently and computes 43200s for 0.5 days", () => {
    const first = resolveConsentStorageConfig({ maxAgeDays: 0.5 });
    const second = resolveConsentStorageConfig(first);
    expect(first.maxAgeDays).toBe(0.5);
    expect(second.maxAgeDays).toBe(0.5);

    const assignments: string[] = [];
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "cookie"
    );
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => "",
      set: (val: string) => {
        assignments.push(val);
      },
    });
    try {
      writeConsentCookie("v1:a=1:m=0", { maxAgeDays: 0.5 });
      const store = createConsentStore({ maxAgeDays: 0.5 });
      store.write({ analytics: true, marketing: false });
      expect(assignments[0]).toContain("Max-Age=43200");
      expect(assignments[1]).toContain("Max-Age=43200");
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(document, "cookie", originalDescriptor);
      } else {
        delete (document as unknown as { cookie?: string }).cookie;
      }
    }
  });

  it("restricts clearAnalyticsOptOutCookie to the requested project key when provided", () => {
    document.cookie = "__ph_opt_in_out_phc_proj_a=0; Path=/";
    document.cookie = "__ph_opt_in_out_phc_proj_b=0; Path=/";

    clearAnalyticsOptOutCookie("phc_proj_a");
    expect(document.cookie).not.toContain("__ph_opt_in_out_phc_proj_a=0");
    expect(document.cookie).toContain("__ph_opt_in_out_phc_proj_b=0");

    // Calling without a project key clears all remaining project markers
    clearAnalyticsOptOutCookie();
    expect(document.cookie).not.toContain("__ph_opt_in_out_phc_proj_b=0");
  });

  it("handles throwing cookie getter, throwing setter, and silently-ignored setter via per-store in-memory fallback", () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "cookie"
    );

    try {
      // 1. Throwing getter + throwing setter
      Object.defineProperty(document, "cookie", {
        configurable: true,
        get: () => {
          throw new DOMException("Access denied", "SecurityError");
        },
        set: () => {
          throw new DOMException("Access denied", "SecurityError");
        },
      });

      const storeThrowing = createConsentStore({ cookieName: "blocked_a" });
      expect(storeThrowing.read()).toBeNull();
      expect(storeThrowing.readRaw()).toBeNull();

      storeThrowing.write({ analytics: true, marketing: false });
      expect(storeThrowing.isPersisted()).toBe(false);
      expect(storeThrowing.read()).toStrictEqual({
        analytics: true,
        marketing: false,
      });
      expect(storeThrowing.mode({ navigator: {} })).toBe("granted");

      // 2. Silently ignored setter (returns empty string on readback)
      Object.defineProperty(document, "cookie", {
        configurable: true,
        get: () => "",
        set: () => {
          // Silently dropped by restricted browsing context
        },
      });

      const storeSilent = createConsentStore({ cookieName: "blocked_b" });
      storeSilent.write({ analytics: false, marketing: false });
      expect(storeSilent.isPersisted()).toBe(false);
      expect(storeSilent.read()).toStrictEqual({
        analytics: false,
        marketing: false,
      });
      expect(storeSilent.mode({ navigator: {} })).toBe("denied");
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(document, "cookie", originalDescriptor);
      } else {
        delete (document as unknown as { cookie?: string }).cookie;
      }
    }
  });

  it("notifies consent subscribers on cross-tab BroadcastChannel, pageshow, and visibilitychange events", () => {
    const store = createConsentStore({
      cookieName: "xtab_consent",
      eventPrefix: "xtab:consent",
    });
    const listener = vi.fn();
    const unsub = store.subscribeChange(listener);

    // pageshow triggers re-check
    window.dispatchEvent(new Event("pageshow"));
    expect(listener).toHaveBeenCalledTimes(1);

    // visibilitychange to visible triggers re-check
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(listener).toHaveBeenCalledTimes(2);

    // BroadcastChannel from another tab triggers re-check if available
    if (typeof BroadcastChannel !== "undefined") {
      const otherTabChannel = new BroadcastChannel("xtab:consent:change");
      otherTabChannel.postMessage({ type: "change" });
      otherTabChannel.close();
    }

    unsub();
  });
});
