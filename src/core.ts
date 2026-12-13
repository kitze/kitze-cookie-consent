export {
  DEFAULT_ANALYTICS_OPT_OUT_COOKIE,
  DEFAULT_ANALYTICS_SESSION_COOKIE,
  DEFAULT_CONSENT_COOKIE_NAME,
  DEFAULT_CONSENT_DAYS,
  DEFAULT_EVENT_PREFIX,
  DEFAULT_MARKETING_COOKIES,
  resolveConsentStorageConfig,
  type AnalyticsConsentMode,
  type ConsentState,
  type ConsentStorageConfig,
  type PostHogClientConfig,
  type PrivacyNavigator,
  type ResolvedConsentStorageConfig,
  type ServerConsentCategories,
  type ServerConsentState,
} from "./core/config";

export {
  clearAnalyticsOptOutCookie,
  clearAnalyticsStorageAndCookies,
  clearMarketingCookies,
  clearPostHogStorage,
  expireCookieEverywhere,
  getCookieString,
  isMatchingCookieDomain,
  parseCookieString,
  readCookieValue,
  readDocumentCookieSafe,
  setAnalyticsOptOutCookie,
  writeBrowserCookie,
  writeConsentCookie,
  type CookieReadResult,
} from "./core/consent-storage";

export {
  CONSENT_CHANGE_EVENT,
  OPEN_PREFERENCES_EVENT,
  emitConsentChange,
  emitConsentInvalidation,
  getConsentChangeEventName,
  getOpenPreferencesEventName,
  openPrivacyPreferences,
  subscribeConsentChange,
  subscribeOpenPreferences,
} from "./core/consent-events";

export {
  analyticsConsentMode,
  clearServerConsent,
  createConsentStore,
  formatConsentCookie,
  fromServerConsentState,
  hasAnalyticsOptOutCookie,
  isAnalyticsConsentAllowed,
  isBrowserPrivacySignalActive,
  isMarketingConsentAllowed,
  isPreferencesConsentAllowed,
  isServerPrivacySignalActive,
  parseConsentCookie,
  readConsent,
  readConsentRaw,
  syncConsentToServer,
  writeConsent,
  type ConsentCheckOptions,
  type ConsentStore,
  type HeaderLookupSource,
  type ServerConsentSyncOptions,
} from "./core/consent";

export {
  COOKIELESS_ANALYTICS,
  PERSISTENT_ANALYTICS,
  analyticsPersistence,
  transitionAnalytics,
  type AnalyticsPersistenceMode,
  type AnalyticsRuntime,
  type AnalyticsTransitionDeps,
  type ConsentAwareAnalyticsClient,
  type PostHogLikeClientInstance,
  type PostHogLikeConfig,
} from "./core/analytics-consent";

export {
  attachClientErrorListeners,
  createAnalyticsRuntimeStore,
  getAnalyticsRuntime,
  listenForClientErrors,
  setAnalyticsRuntime,
  subscribeAnalyticsRuntime,
  type AnalyticsRuntimeStore,
} from "./core/analytics-runtime";

export {
  ANALYTICS_URL_PROPERTIES,
  DEFAULT_ALLOWED_QUERY_KEYS,
  redactSensitiveText,
  sanitizeAnalyticsCaptureEvent,
  sanitizeAnalyticsUrl,
  sanitizeError,
  stripSensitiveAnalyticsProps,
  type AnalyticsCaptureEvent,
  type SanitizeAnalyticsUrlOptions,
  type SanitizeCaptureEventOptions,
} from "./core/analytics-privacy";

export {
  currentBrowserSignals,
  isAutomatedBrowser,
  type BrowserSignals,
  type UserAgentBrand,
  type UserAgentData,
} from "./core/automated-browser";

export { buildTaggedShareUrl, referringDomain } from "./core/referring-domain";

export {
  DEFAULT_QA_SOURCES,
  campaignProperties,
  type CampaignPropertiesOptions,
} from "./core/campaign";

export {
  createPostHogConsentController,
  getPostHogInitOptions,
  type AnalyticsVisitorIds,
  type PostHogClientLike,
  type PostHogConsentController,
  type PostHogConsentControllerOptions,
  type PostHogInitOptionsInput,
} from "./core/posthog-controller";
