import {
  resolveConsentStorageConfig,
  type AnalyticsConsentMode,
  type ConsentState,
  type ConsentStorageConfig,
  type PrivacyNavigator,
  type ServerConsentState,
} from "./config";
import {
  emitConsentChange,
  emitConsentInvalidation,
  openPrivacyPreferences,
  subscribeConsentChange,
  subscribeOpenPreferences,
} from "./consent-events";
import {
  clearAnalyticsOptOutCookie,
  clearAnalyticsStorageAndCookies,
  clearMarketingCookies,
  getCookieString,
  readCookieValue,
  setAnalyticsOptOutCookie,
  writeConsentCookie,
} from "./consent-storage";

const CONSENT_VALUE_PATTERN =
  /^v1:a=(?<analytics>[01]):m=(?<marketing>[01])(?::p=(?<preferences>[01]))?$/u;
const PH_OPT_OUT_COOKIE_PATTERN = /^__ph_opt_in_out_[^=]+=0$/u;

export const formatConsentCookie = (state: ConsentState): string => {
  const base = `v1:a=${state.analytics ? 1 : 0}:m=${state.marketing ? 1 : 0}`;
  if (state.preferences !== undefined) {
    return `${base}:p=${state.preferences ? 1 : 0}`;
  }
  return base;
};

export const parseConsentCookie = (
  raw: string | null | undefined
): ConsentState | null => {
  if (!raw) {
    return null;
  }
  let decoded = raw.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    return null;
  }
  const match = CONSENT_VALUE_PATTERN.exec(decoded);
  if (!match?.groups) {
    return null;
  }
  const state: ConsentState = {
    analytics: match.groups["analytics"] === "1",
    marketing: match.groups["marketing"] === "1",
  };
  if (match.groups["preferences"] !== undefined) {
    state.preferences = match.groups["preferences"] === "1";
  }
  return state;
};

export const readConsent = (
  cookieString?: string,
  config?: ConsentStorageConfig
): ConsentState | null => {
  const resolved = resolveConsentStorageConfig(config);
  return parseConsentCookie(readCookieValue(resolved.cookieName, cookieString));
};

export const readConsentRaw = (
  cookieString?: string,
  config?: ConsentStorageConfig
): string | null => {
  const parsed = readConsent(cookieString, config);
  return parsed ? formatConsentCookie(parsed) : null;
};

const currentPrivacyNavigator = (): PrivacyNavigator | null => {
  if (globalThis.navigator === undefined) {
    return null;
  }
  const nav = globalThis.navigator;
  // globalPrivacyControl is a standard browser extension property on Navigator.
  const gpc = (nav as Navigator & { globalPrivacyControl?: boolean })
    .globalPrivacyControl;
  return { doNotTrack: nav.doNotTrack, globalPrivacyControl: gpc };
};

/**
 * Returns `true` when the browser signals Do Not Track (`doNotTrack === "1"`)
 * or Global Privacy Control (`globalPrivacyControl === true`).
 */
export const isBrowserPrivacySignalActive = (
  nav?: PrivacyNavigator | null
): boolean => {
  const target = nav === undefined ? currentPrivacyNavigator() : nav;
  return Boolean(
    target &&
      (target.doNotTrack === "1" || target.globalPrivacyControl === true)
  );
};

export type HeaderLookupSource =
  | Headers
  | Record<string, string | string[] | undefined>;

const readHeader = (
  headers: HeaderLookupSource,
  name: string
): string | undefined => {
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      if (Array.isArray(value)) {
        return value[0];
      }
      return value;
    }
  }
  return undefined;
};

/**
 * Server-side / SSR helper checking incoming HTTP `Sec-GPC: 1` or `DNT: 1` headers.
 */
export const isServerPrivacySignalActive = (
  headers: HeaderLookupSource | null | undefined,
  options?: { honorDnt?: boolean; honorGpc?: boolean }
): boolean => {
  if (!headers) {
    return false;
  }
  const honorGpc = options?.honorGpc ?? true;
  const honorDnt = options?.honorDnt ?? true;
  if (honorGpc && readHeader(headers, "sec-gpc")?.trim() === "1") {
    return true;
  }
  if (honorDnt && readHeader(headers, "dnt")?.trim() === "1") {
    return true;
  }
  return false;
};

export const hasAnalyticsOptOutCookie = (
  cookieString?: string,
  posthogKey?: string,
  config?: ConsentStorageConfig
): boolean => {
  const resolved = resolveConsentStorageConfig(config);
  const source = getCookieString(cookieString);
  for (const part of source.split(";")) {
    const trimmed = part.trim();
    if (trimmed === `${resolved.optOutCookieName}=1`) {
      return true;
    }
    if (posthogKey && trimmed === `__ph_opt_in_out_${posthogKey}=0`) {
      return true;
    }
    if (!posthogKey && PH_OPT_OUT_COOKIE_PATTERN.test(trimmed)) {
      return true;
    }
  }
  return false;
};

export interface ConsentCheckOptions {
  cookieString?: string;
  navigator?: PrivacyNavigator | null;
  posthogKey?: string;
  config?: ConsentStorageConfig;
  serverConsent?: ServerConsentState | null;
}

/**
 * Converts a `laravel-rust-cookie-consent` `ServerConsentState` into a
 * client `ConsentState` when the server has recorded an explicit decision.
 */
export const fromServerConsentState = (
  serverConsent: ServerConsentState | null | undefined
): ConsentState | null => {
  if (!serverConsent || !serverConsent.decided) {
    return null;
  }
  return {
    analytics: serverConsent.categories.analytics,
    marketing: serverConsent.categories.marketing,
    preferences: serverConsent.categories.preferences,
  };
};

export const analyticsConsentMode = (
  options?: ConsentCheckOptions
): AnalyticsConsentMode => {
  if (
    isBrowserPrivacySignalActive(options?.navigator) ||
    options?.serverConsent?.gpcActive === true ||
    hasAnalyticsOptOutCookie(
      options?.cookieString,
      options?.posthogKey,
      options?.config
    )
  ) {
    return "denied";
  }
  const consent =
    readConsent(options?.cookieString, options?.config) ??
    fromServerConsentState(options?.serverConsent);
  if (!consent) {
    return "pending";
  }
  return consent.analytics ? "granted" : "denied";
};

export const isAnalyticsConsentAllowed = (
  options?: ConsentCheckOptions
): boolean => analyticsConsentMode(options) === "granted";

export const isMarketingConsentAllowed = (
  options?: Omit<ConsentCheckOptions, "posthogKey">
): boolean => {
  if (
    isBrowserPrivacySignalActive(options?.navigator) ||
    options?.serverConsent?.gpcActive === true
  ) {
    return false;
  }
  const consent =
    readConsent(options?.cookieString, options?.config) ??
    fromServerConsentState(options?.serverConsent);
  return consent?.marketing === true;
};

export const isPreferencesConsentAllowed = (
  options?: Omit<ConsentCheckOptions, "posthogKey">
): boolean => {
  if (
    isBrowserPrivacySignalActive(options?.navigator) ||
    options?.serverConsent?.gpcActive === true
  ) {
    return false;
  }
  const consent =
    readConsent(options?.cookieString, options?.config) ??
    fromServerConsentState(options?.serverConsent);
  return consent?.preferences === true;
};

export const writeConsent = (
  state: ConsentState,
  config?: ConsentStorageConfig,
  posthogKey?: string
): ConsentState => {
  const resolved = resolveConsentStorageConfig(config);
  writeConsentCookie(formatConsentCookie(state), resolved);
  if (state.analytics) {
    clearAnalyticsOptOutCookie(posthogKey, resolved);
  } else {
    setAnalyticsOptOutCookie(resolved);
    clearAnalyticsStorageAndCookies(resolved);
  }
  if (!state.marketing) {
    clearMarketingCookies(resolved);
  }
  emitConsentChange(state, resolved.eventPrefix);
  return state;
};

export interface ServerConsentSyncOptions {
  fetch?: typeof globalThis.fetch;
  headers?: Record<string, string>;
  credentials?: RequestCredentials;
  preset?: "accept_all" | "reject_all";
}

/**
 * Syncs a visitor's consent choice to a `laravel-rust-cookie-consent` endpoint
 * (`POST /consent`).
 */
export const syncConsentToServer = async (
  endpoint: string,
  state: ConsentState,
  options?: ServerConsentSyncOptions
): Promise<ServerConsentState | null> => {
  const fetchImpl = options?.fetch ?? globalThis.fetch;
  if (!fetchImpl) {
    return null;
  }
  const body = options?.preset
    ? { preset: options.preset }
    : {
        analytics: state.analytics,
        marketing: state.marketing,
        preferences: state.preferences ?? false,
      };
  const response = await fetchImpl(endpoint, {
    method: "POST",
    credentials: options?.credentials ?? "same-origin",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...options?.headers,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Consent sync failed with HTTP ${response.status}`);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return (await response.json()) as ServerConsentState;
  }
  return null;
};

/**
 * Clears server-side consent via `laravel-rust-cookie-consent` (`DELETE /consent`).
 */
export const clearServerConsent = async (
  endpoint: string,
  options?: Omit<ServerConsentSyncOptions, "preset">
): Promise<boolean> => {
  const fetchImpl = options?.fetch ?? globalThis.fetch;
  if (!fetchImpl) {
    return false;
  }
  const response = await fetchImpl(endpoint, {
    method: "DELETE",
    credentials: options?.credentials ?? "same-origin",
    headers: {
      Accept: "application/json",
      ...options?.headers,
    },
  });
  if (!response.ok) {
    throw new Error(`Consent reset failed with HTTP ${response.status}`);
  }
  return true;
};

export interface ConsentStore {
  readonly config: ReturnType<typeof resolveConsentStorageConfig>;
  read: (cookieString?: string) => ConsentState | null;
  readRaw: (cookieString?: string) => string | null;
  write: (state: ConsentState, posthogKey?: string) => ConsentState;
  /** Returns `false` when the last write could not be persisted to cookies and fell back to in-memory storage. */
  isPersisted: () => boolean;
  mode: (options?: Omit<ConsentCheckOptions, "config">) => AnalyticsConsentMode;
  isAnalyticsAllowed: (
    options?: Omit<ConsentCheckOptions, "config">
  ) => boolean;
  isMarketingAllowed: (
    options?: Omit<ConsentCheckOptions, "config" | "posthogKey">
  ) => boolean;
  isPreferencesAllowed: (
    options?: Omit<ConsentCheckOptions, "config" | "posthogKey">
  ) => boolean;
  openPreferences: () => void;
  subscribeChange: (listener: () => void) => () => void;
  subscribeOpenPreferences: (listener: () => void) => () => void;
  clearAnalyticsStorage: () => void;
  clearMarketingCookies: () => void;
  clearOptOutCookie: (posthogKey?: string) => void;
}

export const createConsentStore = (
  config?: ConsentStorageConfig
): ConsentStore => {
  const resolved = resolveConsentStorageConfig(config);
  let memoryConsent: ConsentState | null = null;
  let memoryOptOut: boolean | null = null;
  let persisted = true;

  const readEffective = (cookieString?: string): ConsentState | null => {
    if (cookieString !== undefined) {
      return readConsent(cookieString, resolved);
    }
    if (!persisted && memoryConsent !== null) {
      return { ...memoryConsent };
    }
    return readConsent(undefined, resolved);
  };

  const readEffectiveRaw = (cookieString?: string): string | null => {
    const parsed = readEffective(cookieString);
    return parsed ? formatConsentCookie(parsed) : null;
  };

  const resolveMode = (
    options?: Omit<ConsentCheckOptions, "config">
  ): AnalyticsConsentMode => {
    if (options?.cookieString !== undefined) {
      return analyticsConsentMode({ ...options, config: resolved });
    }
    if (
      isBrowserPrivacySignalActive(options?.navigator) ||
      options?.serverConsent?.gpcActive === true
    ) {
      return "denied";
    }
    if (
      (!persisted && memoryOptOut === true) ||
      (persisted &&
        hasAnalyticsOptOutCookie(undefined, options?.posthogKey, resolved))
    ) {
      return "denied";
    }
    const consent =
      readEffective(undefined) ??
      fromServerConsentState(options?.serverConsent);
    if (!consent) {
      return "pending";
    }
    return consent.analytics ? "granted" : "denied";
  };

  return {
    config: resolved,
    read: readEffective,
    readRaw: readEffectiveRaw,
    write: (state, posthogKey) => {
      const didPersist = writeConsentCookie(
        formatConsentCookie(state),
        resolved
      );
      if (didPersist) {
        memoryConsent = null;
        memoryOptOut = null;
        persisted = true;
      } else {
        memoryConsent = { ...state };
        memoryOptOut = !state.analytics;
        persisted = false;
      }
      if (state.analytics) {
        clearAnalyticsOptOutCookie(posthogKey, resolved);
      } else {
        setAnalyticsOptOutCookie(resolved);
        clearAnalyticsStorageAndCookies(resolved);
      }
      if (!state.marketing) {
        clearMarketingCookies(resolved);
      }
      emitConsentChange(state, resolved.eventPrefix);
      return state;
    },
    isPersisted: () => persisted,
    mode: resolveMode,
    isAnalyticsAllowed: (options) => resolveMode(options) === "granted",
    isMarketingAllowed: (options) => {
      if (options?.cookieString !== undefined) {
        return isMarketingConsentAllowed({ ...options, config: resolved });
      }
      if (
        isBrowserPrivacySignalActive(options?.navigator) ||
        options?.serverConsent?.gpcActive === true
      ) {
        return false;
      }
      const consent =
        readEffective(undefined) ??
        fromServerConsentState(options?.serverConsent);
      return consent?.marketing === true;
    },
    isPreferencesAllowed: (options) => {
      if (options?.cookieString !== undefined) {
        return isPreferencesConsentAllowed({ ...options, config: resolved });
      }
      if (
        isBrowserPrivacySignalActive(options?.navigator) ||
        options?.serverConsent?.gpcActive === true
      ) {
        return false;
      }
      const consent =
        readEffective(undefined) ??
        fromServerConsentState(options?.serverConsent);
      return consent?.preferences === true;
    },
    openPreferences: () => openPrivacyPreferences(resolved.eventPrefix),
    subscribeChange: (listener) =>
      subscribeConsentChange(listener, resolved.eventPrefix),
    subscribeOpenPreferences: (listener) =>
      subscribeOpenPreferences(listener, resolved.eventPrefix),
    clearAnalyticsStorage: () => clearAnalyticsStorageAndCookies(resolved),
    clearMarketingCookies: () => clearMarketingCookies(resolved),
    clearOptOutCookie: (posthogKey) => {
      if (!persisted && memoryOptOut === true) {
        memoryOptOut = false;
      }
      clearAnalyticsOptOutCookie(posthogKey, resolved);
      emitConsentInvalidation(resolved.eventPrefix);
    },
  };
};
