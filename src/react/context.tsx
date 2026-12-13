import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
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
const getEmptySnapshot = () => "";
const getServerRuntimeSnapshot = (): AnalyticsRuntime => "off";

export const useHydrated = (): boolean =>
  useSyncExternalStore(noopSubscribe, getHydratedClient, getHydratedServer);

const defaultStore = createConsentStore();

export const invokeConsentChangeCallback = (
  callback: ((state: ConsentState) => void | Promise<void>) | undefined,
  state: ConsentState,
  onError?: (error: unknown, state: ConsentState) => void
): void => {
  if (!callback) {
    return;
  }
  try {
    const result = callback(state);
    if (
      result !== null &&
      result !== undefined &&
      (typeof result === "object" || typeof result === "function") &&
      typeof (result as PromiseLike<void>).then === "function"
    ) {
      void Promise.resolve(result).catch((error: unknown) => {
        onError?.(error, state);
      });
    }
  } catch (error: unknown) {
    onError?.(error, state);
  }
};

const resolveServerOnlyAnalyticsMode = (
  serverConsent: ServerConsentState | null | undefined
): AnalyticsConsentMode => {
  if (serverConsent?.gpcActive) {
    return "denied";
  }
  const fromServer = fromServerConsentState(serverConsent);
  if (!fromServer) {
    return "pending";
  }
  return fromServer.analytics ? "granted" : "denied";
};

export interface CookieConsentContextValue {
  store: ConsentStore;
  hydrated: boolean;
  consent: ConsentState | null;
  consentRaw: string | null;
  hasSavedConsent: boolean;
  /** `false` when the last local consent write could not be persisted to cookies and used an in-memory fallback. */
  storagePersisted: boolean;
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
  /** Invoked when a server consent sync POST fails. */
  onServerSyncError?: (error: unknown, state: ConsentState) => void;
  /** Invoked when the latest server consent sync POST succeeds with a JSON payload. */
  onServerSyncSuccess?: (
    serverState: ServerConsentState,
    state: ConsentState
  ) => void;
  posthogKey?: string;
  onConsentChange?: (state: ConsentState) => void | Promise<void>;
  /** Invoked when `onConsentChange` throws synchronously or rejects asynchronously. */
  onConsentChangeError?: (error: unknown, state: ConsentState) => void;
  privacyHref?: string;
  LinkComponent?: ConsentLinkComponent;
  showPreferencesCategory?: boolean;
}

export const CookieConsentProvider = ({
  children,
  storageConfig,
  store: providedStore,
  analyticsController,
  serverConsent: serverConsentProp,
  syncToServer = false,
  serverEndpoint,
  serverHeaders,
  onServerSyncError,
  onServerSyncSuccess,
  posthogKey,
  onConsentChange,
  onConsentChangeError,
  privacyHref,
  LinkComponent = DefaultConsentLink,
  showPreferencesCategory = false,
}: CookieConsentProviderProps) => {
  if (
    providedStore &&
    analyticsController &&
    providedStore !== analyticsController.consentStore
  ) {
    throw new Error(
      "CookieConsentProvider received both `store` and `analyticsController` with different ConsentStore instances. Pass the same store to both or omit `store` to use `analyticsController.consentStore`."
    );
  }

  const store = useMemo(
    () =>
      providedStore ??
      analyticsController?.consentStore ??
      (storageConfig ? createConsentStore(storageConfig) : defaultStore),
    [providedStore, analyticsController, storageConfig]
  );

  const hydrated = useHydrated();

  const [acknowledgedServerConsent, setAcknowledgedServerConsent] =
    useState<ServerConsentState | null>(null);
  const lastServerConsentPropRef = useRef(serverConsentProp);
  if (lastServerConsentPropRef.current !== serverConsentProp) {
    lastServerConsentPropRef.current = serverConsentProp;
    if (acknowledgedServerConsent !== null) {
      setAcknowledgedServerConsent(null);
    }
  }

  const effectiveServerConsent: ServerConsentState | null =
    serverConsentProp !== undefined
      ? (acknowledgedServerConsent ?? serverConsentProp)
      : (acknowledgedServerConsent ??
        analyticsController?.getServerConsent() ??
        null);

  const subscribeConsent = useCallback(
    (listener: () => void) => store.subscribeChange(listener),
    [store]
  );

  const getClientStoreSnapshot = useCallback(() => {
    const raw = store.readRaw() ?? "";
    const mode = store.mode({
      posthogKey,
      serverConsent: effectiveServerConsent,
    });
    const persistedFlag = store.isPersisted() ? "1" : "0";
    return `${raw}\u0000${mode}\u0000${persistedFlag}`;
  }, [effectiveServerConsent, posthogKey, store]);

  const storeSnapshot = useSyncExternalStore(
    subscribeConsent,
    getClientStoreSnapshot,
    getEmptySnapshot
  );

  const parsedSnapshot = useMemo(() => {
    if (!hydrated || !storeSnapshot) {
      return {
        consentRaw: null as string | null,
        clientMode: null as AnalyticsConsentMode | null,
        storagePersisted: true,
      };
    }
    const [rawPart, modePart, persistedPart] = storeSnapshot.split("\u0000");
    return {
      consentRaw: rawPart ? rawPart : null,
      clientMode: (modePart as AnalyticsConsentMode | undefined) ?? null,
      storagePersisted: persistedPart !== "0",
    };
  }, [hydrated, storeSnapshot]);

  const consentRaw = parsedSnapshot.consentRaw;
  const storagePersisted = parsedSnapshot.storagePersisted;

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

  // Reference-counted attachment lifecycle so global error listeners are released on unmount
  useEffect(() => {
    if (!analyticsController) {
      return;
    }
    return analyticsController.attach();
  }, [analyticsController]);

  // Keep controller's server consent snapshot converged with provider before syncing
  useEffect(() => {
    if (!analyticsController) {
      return;
    }
    if (serverConsentProp !== undefined || acknowledgedServerConsent !== null) {
      analyticsController.setServerConsent(effectiveServerConsent);
    }
    analyticsController.sync();
  }, [
    acknowledgedServerConsent,
    analyticsController,
    effectiveServerConsent,
    serverConsentProp,
    storeSnapshot,
  ]);

  const parsedClientConsent = useMemo(
    () => parseConsentCookie(consentRaw),
    [consentRaw]
  );

  const consent = useMemo(
    () => parsedClientConsent ?? fromServerConsentState(effectiveServerConsent),
    [parsedClientConsent, effectiveServerConsent]
  );

  const hasSavedConsent = consent !== null;

  const privacySignalActive = useMemo(
    () =>
      Boolean(
        effectiveServerConsent?.gpcActive ||
          (hydrated && isBrowserPrivacySignalActive())
      ),
    [hydrated, effectiveServerConsent?.gpcActive]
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
    return (
      parsedSnapshot.clientMode ??
      store.mode({ posthogKey, serverConsent: effectiveServerConsent })
    );
  }, [
    consent,
    effectiveServerConsent,
    hydrated,
    parsedSnapshot.clientMode,
    posthogKey,
    privacySignalActive,
    store,
  ]);

  const analyticsAllowed = analyticsMode === "granted";
  const marketingAllowed = !privacySignalActive && consent?.marketing === true;
  const preferencesAllowed =
    !privacySignalActive && consent?.preferences === true;

  const bannerRequired =
    effectiveServerConsent !== null
      ? effectiveServerConsent.bannerRequired && !hasSavedConsent
      : !hasSavedConsent;

  const resolvedEndpoint = serverEndpoint ?? effectiveServerConsent?.endpoint;
  const resolvedPrivacyHref =
    privacyHref ?? effectiveServerConsent?.privacyUrl ?? "/privacy";

  // Serialized server sync queue to prevent out-of-order concurrent POST updates
  const serverSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const serverSyncSeqRef = useRef(0);
  const onServerSyncErrorRef = useRef(onServerSyncError);
  onServerSyncErrorRef.current = onServerSyncError;
  const onServerSyncSuccessRef = useRef(onServerSyncSuccess);
  onServerSyncSuccessRef.current = onServerSyncSuccess;
  const onConsentChangeErrorRef = useRef(onConsentChangeError);
  onConsentChangeErrorRef.current = onConsentChangeError;
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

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
        const seq = ++serverSyncSeqRef.current;
        const headersSnapshot = serverHeaders ? { ...serverHeaders } : undefined;
        const endpointSnapshot = resolvedEndpoint;
        serverSyncQueueRef.current = serverSyncQueueRef.current
          .catch(() => undefined)
          .then(async () => {
            const ack = await syncConsentToServer(endpointSnapshot, normalized, {
              headers: headersSnapshot,
            });
            if (seq === serverSyncSeqRef.current && ack) {
              if (isMountedRef.current) {
                setAcknowledgedServerConsent(ack);
              }
              onServerSyncSuccessRef.current?.(ack, normalized);
            }
          })
          .catch((error: unknown) => {
            if (seq === serverSyncSeqRef.current) {
              onServerSyncErrorRef.current?.(error, normalized);
            }
          });
      }

      invokeConsentChangeCallback(
        onConsentChange,
        normalized,
        (error, failedState) => {
          onConsentChangeErrorRef.current?.(error, failedState);
        }
      );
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
      storagePersisted,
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
      storagePersisted,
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
 * (inherits `<CookieConsentProvider>`'s resolved state when called without overrides).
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
  const parsed = useMemo(() => parseConsentCookie(raw), [raw]);

  if (!storeOverride && ctx) {
    return ctx.consent;
  }
  return parsed;
};

/**
 * Standalone `useSyncExternalStore` hook returning the 3-state GDPR analytics
 * consent mode (`"pending" | "granted" | "denied"`).
 * Inherits `<CookieConsentProvider>`'s resolved mode when called without overrides.
 */
export const useAnalyticsConsentMode = (options?: {
  store?: ConsentStore;
  posthogKey?: string;
  serverConsent?: ServerConsentState | null;
}): AnalyticsConsentMode => {
  const ctx = useOptionalCookieConsent();
  const hasExplicitOverrides = Boolean(
    options?.store !== undefined ||
      options?.posthogKey !== undefined ||
      options?.serverConsent !== undefined
  );

  const store = options?.store ?? ctx?.store ?? defaultStore;
  const posthogKey = options?.posthogKey;
  const serverConsent = options?.serverConsent;

  const subscribe = useCallback(
    (listener: () => void) => store.subscribeChange(listener),
    [store]
  );
  const getClientSnapshot = useCallback(
    () => store.mode({ posthogKey, serverConsent }),
    [posthogKey, serverConsent, store]
  );
  const getServerSnapshot = useCallback(
    () => resolveServerOnlyAnalyticsMode(serverConsent),
    [serverConsent]
  );

  const standaloneMode = useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot
  );

  if (!hasExplicitOverrides && ctx) {
    return ctx.analyticsMode;
  }
  return standaloneMode;
};

/**
 * Subscribes to the active analytics runtime (`"off" | "pending" | "granted" | "denied"`).
 * Inherits `<CookieConsentProvider>`'s controller runtime when called without arguments.
 */
export const useAnalyticsRuntime = (
  controller?: PostHogConsentController
): AnalyticsRuntime => {
  const ctx = useOptionalCookieConsent();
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
  const directRuntime = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerRuntimeSnapshot
  );

  if (!controller && ctx) {
    return ctx.analyticsRuntime;
  }
  return directRuntime;
};
