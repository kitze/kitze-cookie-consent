import { describe, expect, it } from "vitest";

import { isAutomatedBrowser, type BrowserSignals } from "../src/core";

const windowsChrome = (major: number) =>
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;

const brands = (...entries: [string, string][]) => ({
  brands: entries.map(([brand, version]) => ({ brand, version })),
});

const browser = (overrides: Partial<BrowserSignals>): BrowserSignals => ({
  secureContext: true,
  userAgent: windowsChrome(156),
  userAgentData: brands(
    ["Chromium", "156"],
    ["Google Chrome", "156"],
    ["Not?A_Brand", "99"]
  ),
  webdriver: false,
  ...overrides,
});

describe("Automated browser detection", () => {
  it("lets real desktop and mobile browsers through", () => {
    expect(isAutomatedBrowser(browser({}))).toBe(false);
    expect(
      isAutomatedBrowser(
        browser({
          userAgent: `${windowsChrome(156)} Edg/156.0.0.0`,
          userAgentData: brands(["Microsoft Edge", "156"], ["Chromium", "156"]),
        })
      )
    ).toBe(false);
    expect(
      isAutomatedBrowser(
        browser({
          userAgent:
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
          userAgentData: undefined,
        })
      )
    ).toBe(false);
    expect(
      isAutomatedBrowser(
        browser({
          userAgent:
            "Mozilla/5.0 (X11; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0",
          userAgentData: undefined,
        })
      )
    ).toBe(false);
  });

  it("skips the client-hint check where hints are legitimately missing", () => {
    expect(
      isAutomatedBrowser(
        browser({
          userAgent:
            "Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
          userAgentData: brands(),
        })
      )
    ).toBe(false);
    expect(
      isAutomatedBrowser(
        browser({ secureContext: false, userAgentData: undefined })
      )
    ).toBe(false);
  });

  it("flags declared automation and crawler user agents", () => {
    expect(isAutomatedBrowser(browser({ webdriver: true }))).toBe(true);
    expect(
      isAutomatedBrowser(
        browser({
          userAgent: windowsChrome(156).replace("Chrome", "HeadlessChrome"),
        })
      )
    ).toBe(true);
    expect(
      isAutomatedBrowser(
        browser({
          userAgent: "Googlebot/2.1 (+http://www.google.com/bot.html)",
          userAgentData: undefined,
        })
      )
    ).toBe(true);
  });

  it("flags a rewritten user agent that keeps headless brands", () => {
    expect(
      isAutomatedBrowser(
        browser({
          userAgent: windowsChrome(151),
          userAgentData: brands(["HeadlessChrome", "151"], ["Chromium", "151"]),
        })
      )
    ).toBe(true);
  });

  it("flags a user agent that disagrees with the engine version", () => {
    expect(
      isAutomatedBrowser(
        browser({
          userAgent: windowsChrome(108),
          userAgentData: brands(["Google Chrome", "151"], ["Chromium", "151"]),
        })
      )
    ).toBe(true);
  });

  it("flags a raw CDP override that clears client hints", () => {
    expect(
      isAutomatedBrowser(
        browser({ userAgent: windowsChrome(108), userAgentData: brands() })
      )
    ).toBe(true);
    expect(isAutomatedBrowser(browser({ userAgentData: undefined }))).toBe(
      true
    );
  });
});
