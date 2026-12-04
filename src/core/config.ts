export const DEFAULT_CONSENT_COOKIE_NAME = "cookie_consent";
export const DEFAULT_ANALYTICS_OPT_OUT_COOKIE = "analytics_opt_out";
export const DEFAULT_ANALYTICS_SESSION_COOKIE = "analytics_session";
export const DEFAULT_CONSENT_DAYS = 365;
export const DEFAULT_EVENT_PREFIX = "kitze:consent";

export const DEFAULT_MARKETING_COOKIES = [
  "affonso_referral",
  "_gcl_au",
  "_rdt_uuid",
  "_fbp",
  "_fbc",
] as const;

export interface ConsentState {
  analytics: boolean;
  marketing: boolean;
  preferences?: boolean;
}

/**
 * 3-state GDPR analytics consent model:
 * - `pending`: no banner choice yet → cookieless (memory-only) analytics.
 * - `granted`: explicit Accept → persistent analytics (`localStorage+cookie`).
 * - `denied`: Reject, opt-out cookie, DNT or Sec-GPC → no analytics at all.
 */
export type AnalyticsConsentMode = "denied" | "granted" | "pending";

export interface PrivacyNavigator {
  doNotTrack?: string | null | undefined;
  globalPrivacyControl?: boolean | undefined;
}

export interface ConsentStorageConfig {
  /** Cookie storing serialized consent choices (default: `"cookie_consent"`). */
  cookieName?: string;
  /** Cookie flagging explicit analytics opt-out (default: `"analytics_opt_out"`). */
  optOutCookieName?: string;
  /** Optional first-party analytics session cookie scrubbed on deny (default: `"analytics_session"`). */
  sessionCookieName?: string;
  /**
   * Optional root domain (e.g. `".example.com"` or `"example.com"`) used when
   * setting/clearing cookies across subdomains. Only applied when the active
   * hostname matches this domain.
   */
  cookieDomain?: string;
  /** Cookie lifetime in days (default: `365`). */
  maxAgeDays?: number;
  /** Cookie `SameSite` attribute (default: `"Lax"`). */
  sameSite?: "Lax" | "Strict" | "None";
  /** Marketing / attribution cookie names scrubbed when marketing consent is denied. */
  marketingCookies?: readonly string[];
  /** Prefix for window custom events (default: `"kitze:consent"`). */
  eventPrefix?: string;
}

export interface ResolvedConsentStorageConfig {
  cookieName: string;
  optOutCookieName: string;
  sessionCookieName: string;
  cookieDomain: string | undefined;
  maxAgeDays: number;
  sameSite: "Lax" | "Strict" | "None";
  marketingCookies: readonly string[];
  eventPrefix: string;
}

export const resolveConsentStorageConfig = (
  config?: ConsentStorageConfig
): ResolvedConsentStorageConfig => ({
  cookieName: config?.cookieName?.trim() || DEFAULT_CONSENT_COOKIE_NAME,
  optOutCookieName:
    config?.optOutCookieName?.trim() || DEFAULT_ANALYTICS_OPT_OUT_COOKIE,
  sessionCookieName:
    config?.sessionCookieName?.trim() || DEFAULT_ANALYTICS_SESSION_COOKIE,
  cookieDomain: config?.cookieDomain?.trim() || undefined,
  maxAgeDays:
    typeof config?.maxAgeDays === "number" &&
    Number.isFinite(config.maxAgeDays) &&
    config.maxAgeDays > 0
      ? Math.floor(config.maxAgeDays)
      : DEFAULT_CONSENT_DAYS,
  sameSite: config?.sameSite ?? "Lax",
  marketingCookies: config?.marketingCookies ?? DEFAULT_MARKETING_COOKIES,
  eventPrefix: config?.eventPrefix?.trim() || DEFAULT_EVENT_PREFIX,
});

/**
 * Per-category consent permissions matching `laravel-rust-cookie-consent`'s
 * `ConsentCategories` JSON/Inertia shape.
 */
export interface ServerConsentCategories {
  necessary: boolean;
  analytics: boolean;
  marketing: boolean;
  preferences: boolean;
}

/**
 * Resolved request-level consent state matching `laravel-rust-cookie-consent`'s
 * camelCase `ConsentState` JSON/Inertia prop.
 */
export interface ServerConsentState {
  decided: boolean;
  bannerRequired: boolean;
  gpcActive: boolean;
  policyVersion: string;
  categories: ServerConsentCategories;
  decidedAt: number | null;
  endpoint: string;
  privacyUrl: string;
  country: string | null;
}

/**
 * Safe public PostHog client config matching `laravel-rust-posthog`'s
 * camelCase `PostHogClientConfig` JSON/Inertia prop.
 */
export interface PostHogClientConfig {
  enabled: boolean;
  apiKey: string | null;
  apiHost: string | null;
  autocapture: boolean;
  capturePageview: boolean;
  capturePageleave: boolean;
  captureExceptions: boolean;
  sessionRecording: boolean;
  personProfiles: "identified_only" | "always" | (string & {});
  respectConsent: boolean;
  appName: string | null;
}
