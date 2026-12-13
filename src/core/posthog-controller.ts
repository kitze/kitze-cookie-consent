import {
  analyticsPersistence,
  transitionAnalytics,
  type AnalyticsRuntime,
  type PostHogLikeConfig,
} from "./analytics-consent";
import {
  sanitizeAnalyticsCaptureEvent,
  sanitizeError,
  type AnalyticsCaptureEvent,
  type SanitizeCaptureEventOptions,
} from "./analytics-privacy";
import {
  attachClientErrorListeners,
  createAnalyticsRuntimeStore,
} from "./analytics-runtime";
import {
  currentBrowserSignals,
  isAutomatedBrowser,
  type BrowserSignals,
} from "./automated-browser";
import type {
  AnalyticsConsentMode,
  ConsentState,
  ConsentStorageConfig,
  PostHogClientConfig,
  PrivacyNavigator,
  ServerConsentState,
} from "./config";
import { createConsentStore, type ConsentStore } from "./consent";
import { referringDomain } from "./referring-domain";

/**
 * Structural subset of `posthog-js` used by `createPostHogConsentController`.
 */
export interface PostHogClientLike {
  init: (apiKey: string, config?: Partial<PostHogLikeConfig>) => void;
  capture: (
    event: string,
    properties?: Record<string, unknown>,
    options?: Record<string, unknown>
  ) => void;
  captureException?: (
    error: Error,
    additionalProperties?: Record<string, unknown>
  ) => void;
  opt_in_capturing?: () => void;
  opt_out_capturing?: () => void;
  has_opted_out_capturing?: () => boolean;
  reset: () => void;
  set_config?: (config: Partial<PostHogLikeConfig>) => void;
  get_distinct_id?: () => string;
  get_property?: (propertyName: string) => unknown;
}

export interface PostHogInitOptionsInput {
  apiHost: string;
  referringDomain: string;
  mode?: "granted" | "pending";
  beforeSend?: (
    event: AnalyticsCaptureEvent | null
  ) => AnalyticsCaptureEvent | null;
  clientConfig?: Partial<PostHogClientConfig>;
  extraConfig?: Partial<PostHogLikeConfig>;
}

/**
 * Builds privacy-hardened PostHog initialization options.
 * Respects `laravel-rust-posthog`'s `PostHogClientConfig` flags when provided
 * while keeping strict defaults (`autocapture: false`, `disable_session_recording: true`,
 * `mask_all_text: true`, `respect_dnt: true`, `save_campaign_params: false`, `save_referrer: false`).
 */
export const getPostHogInitOptions = ({
  apiHost,
  referringDomain: domain,
  mode = "pending",
  beforeSend,
  clientConfig,
  extraConfig,
}: PostHogInitOptionsInput): Partial<PostHogLikeConfig> => ({
  api_host: apiHost,
  autocapture: clientConfig?.autocapture ?? false,
  ...(beforeSend ? { before_send: beforeSend } : {}),
  capture_dead_clicks: false,
  capture_exceptions: false,
  capture_pageleave: clientConfig?.capturePageleave ?? true,
  capture_pageview: clientConfig?.capturePageview ?? true,
  disable_conversations: true,
  disable_product_tours: true,
  disable_session_recording: !(clientConfig?.sessionRecording ?? false),
  disable_surveys: true,
  enable_recording_console_log: false,
  loaded: (client) => {
    client.register_once?.({ $initial_referring_domain: domain });
  },
  mask_all_element_attributes: true,
  mask_all_text: true,
  persistence: analyticsPersistence(mode),
  person_profiles: clientConfig?.personProfiles ?? "identified_only",
  respect_dnt: true,
  save_campaign_params: false,
  save_referrer: false,
  ...extraConfig,
});

export interface AnalyticsVisitorIds {
  posthogDeviceId: string;
  posthogDistinctId: string;
}

export interface PostHogConsentControllerOptions {
  /** PostHog browser client instance (e.g. `posthog` from `posthog-js`). */
  client: PostHogClientLike;
  /** PostHog project API key (`phc_...`). Falls back to `clientConfig.apiKey`. */
  apiKey?: string | null;
  /** PostHog ingest host or first-party proxy path. Falls back to `clientConfig.apiHost`. */
  apiHost?: string | null;
  /** Optional `app` property attached to custom events & exceptions. Falls back to `clientConfig.appName`. */
  appName?: string | null;
  /** Optional Inertia/JSON config from `laravel-rust-posthog`. */
  clientConfig?: PostHogClientConfig | null;
  /** Optional Inertia/JSON state from `laravel-rust-cookie-consent`. */
  serverConsent?: ServerConsentState | null;
  /** Master enable flag (default: `clientConfig?.enabled ?? true`). */
  enabled?: boolean;
  /** Suppress analytics when automated/headless browsers are detected (default: `true`). */
  suppressAutomatedBrowsers?: boolean;
  /** Forward uncaught window errors and rejections to PostHog (default: `clientConfig?.captureExceptions ?? true`). */
  captureClientErrors?: boolean;
  /** Consent storage configuration or pre-built store. */
  consentStore?: ConsentStore;
  storageConfig?: ConsentStorageConfig;
  /** Optional overrides for tests or non-browser environments. */
  getBrowserSignals?: () => BrowserSignals;
  getNavigator?: () => PrivacyNavigator | null;
  getCookieString?: () => string | undefined;
  getReferrer?: () => string;
  getHostname?: () => string;
  sanitizeOptions?: SanitizeCaptureEventOptions;
  extraInitConfig?: Partial<PostHogLikeConfig>;
  /** Optional error callback invoked when an SDK transition/teardown step throws. */
  onTransitionError?: (error: unknown, step: string) => void;
}

export interface PostHogConsentController {
  consentStore: ConsentStore;
  consentMode: () => AnalyticsConsentMode;
  isAllowed: () => boolean;
  isActive: () => boolean;
  isPersistent: () => boolean;
  getRuntime: () => AnalyticsRuntime;
  subscribeRuntime: (listener: () => void) => () => void;
  /** Updates the server consent snapshot used by subsequent `consentMode()` and `sync()` calls. */
  setServerConsent: (serverConsent: ServerConsentState | null) => void;
  getServerConsent: () => ServerConsentState | null;
  /** Reference-counted lifecycle attachment; releases global listeners when the last attachment unsubscribes. */
  attach: () => () => void;
  sync: () => AnalyticsRuntime;
  applyConsent: (state: ConsentState) => ConsentState;
  capture: (
    event: string,
    properties?: Record<string, string | number | boolean>,
    options?: Record<string, unknown>
  ) => void;
  captureError: (error: Error) => void;
  sanitizeEvent: <T extends AnalyticsCaptureEvent>(
    event: T | null,
    domain?: string,
    allowed?: boolean
  ) => T | null;
  getAnalyticsIds: () => AnalyticsVisitorIds | null;
  setAccountOptOut: (optOut: boolean) => void;
  getAccountOptOut: () => boolean;
  destroy: () => void;
}

export const createPostHogConsentController = (
  options: PostHogConsentControllerOptions
): PostHogConsentController => {
  const consentStore =
    options.consentStore ?? createConsentStore(options.storageConfig);
  const runtimeStore = createAnalyticsRuntimeStore("off");
  const apiKey = options.apiKey ?? options.clientConfig?.apiKey ?? null;
  const apiHost = options.apiHost ?? options.clientConfig?.apiHost ?? null;
  const appName = options.appName ?? options.clientConfig?.appName ?? null;
  const enabled = options.enabled ?? options.clientConfig?.enabled ?? true;
  const suppressAutomated = options.suppressAutomatedBrowsers ?? true;
  const captureErrorsEnabled =
    options.captureClientErrors ??
    options.clientConfig?.captureExceptions ??
    true;

  let accountOptOut = false;
  let errorCleanup: (() => void) | null = null;
  let currentServerConsent: ServerConsentState | null =
    options.serverConsent ?? null;
  let attachCount = 0;

  const setServerConsent = (serverConsent: ServerConsentState | null): void => {
    currentServerConsent = serverConsent;
  };

  const getServerConsent = (): ServerConsentState | null =>
    currentServerConsent;

  const detachErrorListeners = (): void => {
    if (errorCleanup) {
      errorCleanup();
      errorCleanup = null;
    }
  };

  const attach = (): (() => void) => {
    attachCount += 1;
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      attachCount = Math.max(0, attachCount - 1);
      if (attachCount === 0) {
        detachErrorListeners();
      }
    };
  };

  const resolveDomain = (): string => {
    const referrer =
      options.getReferrer?.() ??
      (globalThis.document === undefined ? "" : document.referrer);
    const hostname =
      options.getHostname?.() ??
      (globalThis.window === undefined ? "" : window.location.hostname);
    return referringDomain(referrer, hostname);
  };

  const consentMode = (): AnalyticsConsentMode => {
    if (!enabled || !apiKey || !apiHost) {
      return "denied";
    }
    return consentStore.mode({
      cookieString: options.getCookieString?.(),
      navigator: options.getNavigator ? options.getNavigator() : undefined,
      posthogKey: apiKey,
      serverConsent: currentServerConsent,
    });
  };

  const isAllowed = (): boolean => consentMode() !== "denied";

  const isActive = (): boolean =>
    runtimeStore.get() !== "off" &&
    runtimeStore.get() !== "denied" &&
    !accountOptOut &&
    isAllowed();

  const isPersistent = (): boolean =>
    runtimeStore.get() === "granted" &&
    isActive() &&
    consentMode() === "granted";

  const captureError = (error: Error): void => {
    if (!isActive() || !options.client.captureException) {
      return;
    }
    const extra = appName ? { app: appName } : undefined;
    options.client.captureException(sanitizeError(error), extra);
  };

  const sanitizeEvent = <T extends AnalyticsCaptureEvent>(
    event: T | null,
    domain = resolveDomain(),
    allowed = isAllowed() && !accountOptOut
  ): T | null =>
    sanitizeAnalyticsCaptureEvent(event, domain, allowed, {
      dropAutocapture: !(options.clientConfig?.autocapture ?? false),
      ...options.sanitizeOptions,
    });

  const sync = (): AnalyticsRuntime => {
    if (!enabled || !apiKey || !apiHost) {
      return runtimeStore.get();
    }
    if (suppressAutomated) {
      const signals = options.getBrowserSignals
        ? options.getBrowserSignals()
        : currentBrowserSignals();
      if (isAutomatedBrowser(signals)) {
        return runtimeStore.get();
      }
    }

    const mode = consentMode();
    if (mode !== "denied" && captureErrorsEnabled && !errorCleanup) {
      errorCleanup = attachClientErrorListeners(captureError);
    }

    const domain = resolveDomain();
    const next = transitionAnalytics(runtimeStore.get(), mode, {
      clearStorage: () => consentStore.clearAnalyticsStorage(),
      onError: options.onTransitionError,
      client: {
        init: (config) => {
          options.client.init(apiKey, config);
        },
        opt_in_capturing: options.client.opt_in_capturing
          ? () => options.client.opt_in_capturing?.()
          : undefined,
        opt_out_capturing: options.client.opt_out_capturing
          ? () => options.client.opt_out_capturing?.()
          : undefined,
        reset: () => options.client.reset(),
        set_config: options.client.set_config
          ? (config) => options.client.set_config?.(config)
          : undefined,
      },
      initOptions: (initMode) =>
        getPostHogInitOptions({
          apiHost,
          referringDomain: domain,
          mode: initMode,
          clientConfig: options.clientConfig ?? undefined,
          beforeSend: (event) => sanitizeEvent(event, domain),
          extraConfig: options.extraInitConfig,
        }),
    });
    runtimeStore.set(next);
    return next;
  };

  const applyConsent = (state: ConsentState): ConsentState => {
    consentStore.write(state, apiKey ?? undefined);
    sync();
    return state;
  };

  const capture = (
    event: string,
    properties: Record<string, string | number | boolean> = {},
    captureOptions?: Record<string, unknown>
  ): void => {
    if (!isActive()) {
      return;
    }
    // Cookieless (pre-consent) events stay anonymous: never attach user_id.
    const payload = isPersistent()
      ? properties
      : Object.fromEntries(
          Object.entries(properties).filter(([name]) => name !== "user_id")
        );
    const enriched = appName ? { app: appName, ...payload } : payload;
    options.client.capture(event, enriched, captureOptions);
  };

  const getAnalyticsIds = (): AnalyticsVisitorIds | null => {
    if (!isPersistent() || options.client.has_opted_out_capturing?.()) {
      return null;
    }
    const distinctId = options.client.get_distinct_id?.();
    if (!distinctId) {
      return null;
    }
    const deviceId = options.client.get_property?.("$device_id");
    return {
      posthogDeviceId:
        deviceId === undefined || deviceId === null || deviceId === ""
          ? distinctId
          : String(deviceId),
      posthogDistinctId: distinctId,
    };
  };

  const setAccountOptOut = (optOut: boolean): void => {
    accountOptOut = optOut;
    if (runtimeStore.get() !== "granted") {
      return;
    }
    if (optOut) {
      options.client.opt_out_capturing?.();
    } else if (options.client.has_opted_out_capturing?.()) {
      options.client.opt_in_capturing?.();
    }
  };

  const destroy = (): void => {
    attachCount = 0;
    detachErrorListeners();
  };

  return {
    consentStore,
    consentMode,
    isAllowed,
    isActive,
    isPersistent,
    getRuntime: () => runtimeStore.get(),
    subscribeRuntime: (listener) => runtimeStore.subscribe(listener),
    setServerConsent,
    getServerConsent,
    attach,
    sync,
    applyConsent,
    capture,
    captureError,
    sanitizeEvent,
    getAnalyticsIds,
    setAccountOptOut,
    getAccountOptOut: () => accountOptOut,
    destroy,
  };
};
