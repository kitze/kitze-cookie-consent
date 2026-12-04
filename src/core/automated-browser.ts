export interface UserAgentBrand {
  brand: string;
  version: string;
}

export interface UserAgentData {
  brands: UserAgentBrand[];
}

/** The parts of `navigator` that reveal automation; a parameter so tests need no DOM. */
export interface BrowserSignals {
  secureContext: boolean;
  userAgent: string;
  userAgentData: UserAgentData | undefined;
  webdriver: boolean;
}

const DECLARED_BOT_PATTERN = /bot|crawler|spider|headless/iu;
const DESKTOP_CHROME_MAJOR_PATTERN =
  /^(?!.*(?:Android|Mobile)).*\bChrome\/(?<major>\d+)/u;

const parseUserAgentData = (value: unknown): UserAgentData | undefined => {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const rawBrands = (value as { brands?: unknown }).brands;
  if (!Array.isArray(rawBrands)) {
    return undefined;
  }
  const brands: UserAgentBrand[] = [];
  for (const item of rawBrands) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof (item as { brand?: unknown }).brand !== "string" ||
      typeof (item as { version?: unknown }).version !== "string"
    ) {
      return undefined;
    }
    brands.push({
      brand: (item as { brand: string }).brand,
      version: (item as { version: string }).version,
    });
  }
  return { brands };
};

/**
 * Real desktop Chromium browsers (Chrome, Edge, Brave, Opera, Arc, Electron) in a
 * secure context report a "Chromium" client-hint brand whose version equals the
 * Chrome major in the user agent. Automation that rewrites the user agent keeps
 * the engine's brands (Playwright) or clears them (a raw CDP override). Mobile is
 * skipped because older Android WebViews report no brands at all.
 */
const isSpoofedUserAgent = (signals: BrowserSignals): boolean => {
  const major = DESKTOP_CHROME_MAJOR_PATTERN.exec(signals.userAgent)?.groups?.[
    "major"
  ];
  if (!major || !signals.secureContext) {
    return false;
  }
  return !signals.userAgentData?.brands.some(
    ({ brand, version }) => brand === "Chromium" && version === major
  );
};

export const isAutomatedBrowser = (signals: BrowserSignals): boolean =>
  signals.webdriver ||
  DECLARED_BOT_PATTERN.test(signals.userAgent) ||
  signals.userAgentData?.brands.some(
    ({ brand }) => brand === "HeadlessChrome"
  ) === true ||
  isSpoofedUserAgent(signals);

export const currentBrowserSignals = (): BrowserSignals => {
  if (globalThis.window === undefined || globalThis.navigator === undefined) {
    return {
      secureContext: false,
      userAgent: "",
      userAgentData: undefined,
      webdriver: false,
    };
  }
  const nav = globalThis.navigator as Navigator & {
    userAgentData?: unknown;
  };
  return {
    secureContext: Boolean(window.isSecureContext),
    userAgent: nav.userAgent ?? "",
    userAgentData:
      "userAgentData" in nav
        ? parseUserAgentData(nav.userAgentData)
        : undefined,
    webdriver: Boolean(nav.webdriver),
  };
};
