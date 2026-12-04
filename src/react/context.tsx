import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { AnalyticsRuntime } from "../core/analytics-consent";
import {
  getAnalyticsRuntime,
  subscribeAnalyticsRuntime,
} from "../core/analytics-runtime";
import type {
  AnalyticsConsentMode,
  ConsentState,
  ConsentStorageConfig,
  ServerConsentState,
} from "../core/config";
import {
  createConsentStore,
  fromServerConsentState,
  isBrowserPrivacySignalActive,
  parseConsentCookie,
  syncConsentToServer,
  type ConsentStore,
} from "../core/consent";
import type { PostHogConsentController } from "../core/posthog-controller";
import { DefaultConsentLink, type ConsentLinkComponent } from "./types";

const noopSubscribe = () => () => {
  // Static client hydration marker.
};

const getHydratedClient = () => true;
const getHydratedServer = () => false;
const getNullSnapshot = () => null;
const getServerRuntimeSnapshot = (): AnalyticsRuntime => "off";

export const useHydrated = (): boolean =>
  useSyncExternalStore(noopSubscribe, getHydratedClient, getHydratedServer);

const defaultStore = createConsentStore();

export interface CookieConsentContextValue {
  store: ConsentStore;
  hydrated: boolean;
  consent: ConsentState | null;
  consentRaw: string | null;
  hasSavedConsent: boolean;
  analyticsMode: AnalyticsConsentMode;
  analyticsAllowed: boolean;
  marketingAllowed: boolean;
  preferencesAllowed: boolean;
  privacySignalActive: boolean;
  bannerRequired: boolean;
  analyticsRuntime: AnalyticsRuntime;
  privacyHref: string;
  LinkComponent: ConsentLinkComponent;
  showPreferencesCategory: boolean;
  applyConsent: (state: ConsentState) => ConsentState;
  acceptAll: () => ConsentState;
  rejectAll: () => ConsentState;
  openPreferences: () => void;
}

const CookieConsentContext = createContext<CookieConsentContextValue | null>(
  null
);

export interface CookieConsentProviderProps {
  children: ReactNode;
  storageConfig?: ConsentStorageConfig;
  store?: ConsentStore;
  analyticsController?: PostHogConsentController;
  serverConsent?: ServerConsentState | null;
  /**
   * Automatically POST updates to `serverEndpoint ?? serverConsent?.endpoint`
   * for `laravel-rust-cookie-consent` compatibility.
   */
  syncToServer?: boolean;
  serverEndpoint?: string;
  serverHeaders?: Record<string, string>;
  posthogKey?: string;
  onConsentChange?: (state: ConsentState) => void | Promise<void>;
  privacyHref?: string;
  LinkComponent?: ConsentLinkComponent;
  showPreferencesCategory?: boolean;
}

export const CookieConsentProvider = ({
  children,
  storageConfig,
  store: providedStore,
  analyticsController,
  serverConsent = null,
  syncToServer = false,
  serverEndpoint,
  serverHeaders,
  posthogKey,
  onConsentChange,
  privacyHref,
  LinkComponent = DefaultConsentLink,
  showPreferencesCategory = false,
}: CookieConsentProviderProps) => {
  const store = useMemo(
    () =>
      providedStore ??
      analyticsController?.consentStore ??
      (storageConfig ? createConsentStore(storageConfig) : defaultStore),
    [providedStore, analyticsController, storageConfig]
  );

  const hydrated = useHydrated();

  const subscribeConsent = useCallback(
    (listener: () => void) => store.subscribeChange(listener),
    [store]
  );

  const getClientConsentRaw = useCallback(() => store.readRaw(), [store]);

  const consentRaw = useSyncExternalStore(
    subscribeConsent,
    getClientConsentRaw,
    getNullSnapshot
  );

  const subscribeRuntime = useCallback(
    (listener: () => void) =>
      analyticsController
        ? analyticsController.subscribeRuntime(listener)
        : subscribeAnalyticsRuntime(listener),
    [analyticsController]
  );

  const getClientRuntime = useCallback(
    () =>
      analyticsController
        ? analyticsController.getRuntime()
        : getAnalyticsRuntime(),
    [analyticsController]
  );

  const analyticsRuntime = useSyncExternalStore(
    subscribeRuntime,
    getClientRuntime,
    getServerRuntimeSnapshot
  );

  useEffect(() => {
    analyticsController?.sync();
  }, [analyticsController, consentRaw]);

  const parsedClientConsent = useMemo(
    () => parseConsentCookie(consentRaw),
    [consentRaw]
  );

  const consent = useMemo(
    () => parsedClientConsent ?? fromServerConsentState(serverConsent),
    [parsedClientConsent, serverConsent]
  );

  const hasSavedConsent = consent !== null;

  const privacySignalActive = useMemo(
    () =>
      Boolean(
        serverConsent?.gpcActive || (hydrated && isBrowserPrivacySignalActive())
      ),
    [hydrated, serverConsent?.gpcActive]
  );

  const analyticsMode = useMemo<AnalyticsConsentMode>(() => {
    if (privacySignalActive) {
      return "denied";
    }
    if (!hydrated) {
      if (!consent) {
        return "pending";
      }
      return consent.analytics ? "granted" : "denied";
    }
    return store.mode({ posthogKey, serverConsent });
  }, [consent, hydrated, posthogKey, privacySignalActive, serverConsent, store]);

  const analyticsAllowed = analyticsMode === "granted";
  const marketingAllowed = !privacySignalActive && consent?.marketing === true;
  const preferencesAllowed =
    !privacySignalActive && consent?.preferences === true;

  const bannerRequired =
    serverConsent !== null
      ? serverConsent.bannerRequired && !hasSavedConsent
      : !hasSavedConsent;

  const resolvedEndpoint = serverEndpoint ?? serverConsent?.endpoint;
  const resolvedPrivacyHref =
    privacyHref ?? serverConsent?.privacyUrl ?? "/privacy";

  const applyConsent = useCallback(
    (state: ConsentState): ConsentState => {
      const normalized: ConsentState = showPreferencesCategory
        ? {
            analytics: state.analytics,
            marketing: state.marketing,
            preferences: state.preferences ?? false,
          }
        : state;

      if (analyticsController) {
        analyticsController.applyConsent(normalized);
      } else {
        store.write(normalized, posthogKey);
      }

      if (syncToServer && resolvedEndpoint) {
        void syncConsentToServer(resolvedEndpoint, normalized, {
          headers: serverHeaders,
        }).catch(() => {
          // Non-fatal: local consent cookie is already updated.
        });
      }

      void onConsentChange?.(normalized);
      return normalized;
    },
    [
      analyticsController,
      onConsentChange,
      posthogKey,
      resolvedEndpoint,
      serverHeaders,
      showPreferencesCategory,
      store,
      syncToServer,
    ]
  );

  const acceptAll = useCallback(
    () =>
      applyConsent(
        showPreferencesCategory
          ? { analytics: true, marketing: true, preferences: true }
          : { analytics: true, marketing: true }
      ),
    [applyConsent, showPreferencesCategory]
  );

  const rejectAll = useCallback(
    () =>
      applyConsent(
        showPreferencesCategory
          ? { analytics: false, marketing: false, preferences: false }
          : { analytics: false, marketing: false }
      ),
    [applyConsent, showPreferencesCategory]
  );

  const openPreferences = useCallback(() => {
    store.openPreferences();
  }, [store]);

  const value = useMemo<CookieConsentContextValue>(
    () => ({
      store,
      hydrated,
      consent,
      consentRaw,
      hasSavedConsent,
      analyticsMode,
      analyticsAllowed,
      marketingAllowed,
      preferencesAllowed,
      privacySignalActive,
      bannerRequired,
      analyticsRuntime,
      privacyHref: resolvedPrivacyHref,
      LinkComponent,
      showPreferencesCategory,
      applyConsent,
      acceptAll,
      rejectAll,
      openPreferences,
    }),
    [
      store,
      hydrated,
      consent,
      consentRaw,
      hasSavedConsent,
      analyticsMode,
      analyticsAllowed,
      marketingAllowed,
      preferencesAllowed,
      privacySignalActive,
      bannerRequired,
      analyticsRuntime,
      resolvedPrivacyHref,
      LinkComponent,
      showPreferencesCategory,
      applyConsent,
      acceptAll,
      rejectAll,
      openPreferences,
    ]
  );

  return (
    <CookieConsentContext.Provider value={value}>
      {children}
    </CookieConsentContext.Provider>
  );
};

export const useOptionalCookieConsent = (): CookieConsentContextValue | null =>
  useContext(CookieConsentContext);

export const useCookieConsent = (): CookieConsentContextValue => {
  const ctx = useContext(CookieConsentContext);
  if (!ctx) {
    throw new Error(
      "useCookieConsent must be used inside a <CookieConsentProvider>."
    );
  }
  return ctx;
};

/**
 * Standalone `useSyncExternalStore` hook returning the parsed consent state
 * (works with or without `<CookieConsentProvider>`).
 */
export const useConsentState = (
  storeOverride?: ConsentStore
): ConsentState | null => {
  const ctx = useOptionalCookieConsent();
  const store = storeOverride ?? ctx?.store ?? defaultStore;
  const subscribe = useCallback(
    (listener: () => void) => store.subscribeChange(listener),
    [store]
  );
  const getSnapshot = useCallback(() => store.readRaw(), [store]);
  const raw = useSyncExternalStore(subscribe, getSnapshot, getNullSnapshot);
  return useMemo(() => parseConsentCookie(raw), [raw]);
};

/**
 * Standalone `useSyncExternalStore` hook returning the 3-state GDPR analytics
 * consent mode (`"pending" | "granted" | "denied"`).
 */
export const useAnalyticsConsentMode = (options?: {
  store?: ConsentStore;
  posthogKey?: string;
  serverConsent?: ServerConsentState | null;
}): AnalyticsConsentMode => {
  const ctx = useOptionalCookieConsent();
  const store = options?.store ?? ctx?.store ?? defaultStore;
  const hydrated = useHydrated();
  const subscribe = useCallback(
    (listener: () => void) => store.subscribeChange(listener),
    [store]
  );
  const getSnapshot = useCallback(() => store.readRaw(), [store]);
  const raw = useSyncExternalStore(subscribe, getSnapshot, getNullSnapshot);

  return useMemo(() => {
    if (!hydrated) {
      if (options?.serverConsent?.gpcActive) {
        return "denied";
      }
      const fromServer = fromServerConsentState(options?.serverConsent);
      if (!fromServer) {
        return "pending";
      }
      return fromServer.analytics ? "granted" : "denied";
    }
    void raw;
    return store.mode({
      posthogKey: options?.posthogKey,
      serverConsent: options?.serverConsent,
    });
  }, [hydrated, options?.posthogKey, options?.serverConsent, raw, store]);
};

/**
 * Subscribes to the active analytics runtime (`"off" | "pending" | "granted" | "denied"`).
 */
export const useAnalyticsRuntime = (
  controller?: PostHogConsentController
): AnalyticsRuntime => {
  const subscribe = useCallback(
    (listener: () => void) =>
      controller
        ? controller.subscribeRuntime(listener)
        : subscribeAnalyticsRuntime(listener),
    [controller]
  );
  const getSnapshot = useCallback(
    () => (controller ? controller.getRuntime() : getAnalyticsRuntime()),
    [controller]
  );
  return useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerRuntimeSnapshot
  );
};
