import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";

import type {
  ConsentState,
  ConsentStorageConfig,
  ServerConsentState,
} from "../core/config";
import {
  createConsentStore,
  fromServerConsentState,
  isBrowserPrivacySignalActive,
  parseConsentCookie,
  type ConsentStore,
} from "../core/consent";
import type { PostHogConsentController } from "../core/posthog-controller";
import {
  invokeConsentChangeCallback,
  useHydrated,
  useOptionalCookieConsent,
} from "./context";
import { CookieConsentPanel } from "./cookie-consent-panel";
import {
  DEFAULT_COOKIE_CONSENT_COPY,
  DefaultConsentLink,
  type ConsentLinkComponent,
  type CookieConsentClassNames,
  type CookieConsentCopy,
} from "./types";

const standaloneDefaultStore = createConsentStore();
const getNullSnapshot = () => null;

const defaultBannerStyles = {
  container: {
    position: "fixed",
    left: "0.75rem",
    right: "0.75rem",
    bottom: "0.75rem",
    zIndex: 60,
    marginLeft: "auto",
    marginRight: "auto",
    maxWidth: "42rem",
  } satisfies CSSProperties,
  card: {
    borderRadius: "0.75rem",
    border: "1px solid var(--border, #e4e4e7)",
    backgroundColor: "var(--popover, rgba(255, 255, 255, 0.96))",
    color: "var(--popover-foreground, #09090b)",
    padding: "1.125rem",
    boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.14), 0 8px 10px -6px rgba(0, 0, 0, 0.08)",
    backdropFilter: "blur(12px)",
  } satisfies CSSProperties,
  stack: {
    display: "flex",
    flexDirection: "column",
    gap: "0.875rem",
  } satisfies CSSProperties,
  copyBlock: {
    display: "flex",
    flexDirection: "column",
    gap: "0.25rem",
  } satisfies CSSProperties,
  title: {
    margin: 0,
    fontSize: "0.875rem",
    fontWeight: 600,
    color: "var(--foreground, #09090b)",
  } satisfies CSSProperties,
  description: {
    margin: 0,
    fontSize: "0.75rem",
    lineHeight: 1.55,
    color: "var(--muted-foreground, #71717a)",
  } satisfies CSSProperties,
  link: {
    color: "var(--foreground, #09090b)",
    textDecoration: "underline",
    textUnderlineOffset: "2px",
  } satisfies CSSProperties,
  actions: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "0.5rem",
  } satisfies CSSProperties,
  equalButton: {
    display: "inline-flex",
    height: "2.25rem",
    cursor: "pointer",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "0.375rem",
    border: "1px solid var(--border, #d4d4d8)",
    backgroundColor: "var(--secondary, #f4f4f5)",
    padding: "0 0.875rem",
    fontSize: "0.75rem",
    fontWeight: 500,
    color: "var(--secondary-foreground, #18181b)",
  } satisfies CSSProperties,
  customizeButton: {
    display: "inline-flex",
    height: "2.25rem",
    cursor: "pointer",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "0.375rem",
    border: "1px solid var(--border, #e4e4e7)",
    backgroundColor: "var(--background, #ffffff)",
    padding: "0 0.875rem",
    fontSize: "0.75rem",
    fontWeight: 500,
    color: "var(--muted-foreground, #52525b)",
  } satisfies CSSProperties,
};

export interface CookieConsentBannerProps {
  /** Override the privacy policy URL (defaults to provider value or `"/privacy"`). */
  privacyHref?: string;
  /** Custom router link component (Next `Link`, Inertia `Link`, TanStack `Link`, etc.). */
  LinkComponent?: ConsentLinkComponent;
  /** Optional custom consent store when using the banner without `<CookieConsentProvider>`. */
  store?: ConsentStore;
  storageConfig?: ConsentStorageConfig;
  analyticsController?: PostHogConsentController;
  serverConsent?: ServerConsentState | null;
  posthogKey?: string;
  onConsentChange?: (state: ConsentState) => void | Promise<void>;
  /** Invoked when `onConsentChange` throws synchronously or rejects asynchronously. */
  onConsentChangeError?: (error: unknown, state: ConsentState) => void;
  /** Include the 3rd `Preferences` toggle (`laravel-rust-cookie-consent` companion). */
  showPreferencesCategory?: boolean;
  /** Custom text strings / translations. */
  copy?: Partial<CookieConsentCopy>;
  /** Custom class names per slot. */
  classNames?: CookieConsentClassNames;
  /** Disable all built-in inline fallback styles (bring your own CSS/Tailwind). */
  unstyled?: boolean;
}

export const CookieConsentBanner = ({
  privacyHref: privacyHrefProp,
  LinkComponent: LinkComponentProp,
  store: storeProp,
  storageConfig,
  analyticsController,
  serverConsent = null,
  posthogKey,
  onConsentChange,
  onConsentChangeError,
  showPreferencesCategory: showPreferencesProp,
  copy: copyOverrides,
  classNames,
  unstyled = false,
}: CookieConsentBannerProps) => {
  if (
    storeProp &&
    analyticsController &&
    storeProp !== analyticsController.consentStore
  ) {
    throw new Error(
      "CookieConsentBanner received both `store` and `analyticsController` with different ConsentStore instances. Pass the same store to both or omit `store` to use `analyticsController.consentStore`."
    );
  }

  const ctx = useOptionalCookieConsent();
  const hydrated = useHydrated();

  const store = useMemo(
    () =>
      storeProp ??
      analyticsController?.consentStore ??
      ctx?.store ??
      (storageConfig
        ? createConsentStore(storageConfig)
        : standaloneDefaultStore),
    [storeProp, analyticsController, ctx?.store, storageConfig]
  );

  const subscribeConsent = useCallback(
    (listener: () => void) => store.subscribeChange(listener),
    [store]
  );
  const getClientConsentRaw = useCallback(() => store.readRaw(), [store]);
  const rawConsent = useSyncExternalStore(
    subscribeConsent,
    getClientConsentRaw,
    getNullSnapshot
  );

  const savedConsent = useMemo(
    () =>
      (!storeProp && !analyticsController ? ctx?.consent : undefined) ??
      parseConsentCookie(rawConsent) ??
      fromServerConsentState(serverConsent),
    [analyticsController, ctx?.consent, rawConsent, serverConsent, storeProp]
  );

  const hasSavedConsent = savedConsent !== null;
  const shouldPromptInitially =
    ctx && !storeProp && !analyticsController
      ? ctx.bannerRequired
      : serverConsent !== null
        ? serverConsent.bannerRequired && !hasSavedConsent
        : !hasSavedConsent;
  const canDismiss = hasSavedConsent || !shouldPromptInitially;

  const showPreferencesCategory =
    showPreferencesProp ?? ctx?.showPreferencesCategory ?? false;
  const privacyHref =
    privacyHrefProp ?? ctx?.privacyHref ?? serverConsent?.privacyUrl ?? "/privacy";
  const LinkComponent =
    LinkComponentProp ?? ctx?.LinkComponent ?? DefaultConsentLink;

  const [customizing, setCustomizing] = useState(false);
  const [analyticsDraft, setAnalyticsDraft] = useState(false);
  const [marketingDraft, setMarketingDraft] = useState(false);
  const [preferencesDraft, setPreferencesDraft] = useState(false);

  const savedConsentRef = useRef(savedConsent);
  savedConsentRef.current = savedConsent;

  useEffect(
    () =>
      store.subscribeOpenPreferences(() => {
        const current = store.read() ?? savedConsentRef.current;
        setAnalyticsDraft(current?.analytics ?? false);
        setMarketingDraft(current?.marketing ?? false);
        setPreferencesDraft(current?.preferences ?? false);
        setCustomizing(true);
      }),
    [store]
  );

  useEffect(() => {
    if (!customizing || !canDismiss) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setCustomizing(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canDismiss, customizing]);

  const visible = hydrated && (shouldPromptInitially || customizing);
  if (!visible) {
    return null;
  }

  const privacySignalActive = Boolean(
    ctx?.privacySignalActive ||
      serverConsent?.gpcActive ||
      isBrowserPrivacySignalActive()
  );

  const copy = { ...DEFAULT_COOKIE_CONSENT_COPY, ...copyOverrides };
  const s = (
    slot: keyof CookieConsentClassNames | null,
    fallback: CSSProperties
  ): CSSProperties | undefined =>
    unstyled || (slot && classNames?.[slot]) ? undefined : fallback;

  const handleCommit = (state: ConsentState) => {
    const nextState: ConsentState = showPreferencesCategory
      ? {
          analytics: state.analytics,
          marketing: state.marketing,
          preferences: state.preferences ?? false,
        }
      : { analytics: state.analytics, marketing: state.marketing };

    if (ctx && !storeProp && !analyticsController) {
      ctx.applyConsent(nextState);
    } else if (analyticsController) {
      analyticsController.applyConsent(nextState);
    } else {
      store.write(nextState, posthogKey);
    }

    setAnalyticsDraft(nextState.analytics);
    setMarketingDraft(nextState.marketing);
    setPreferencesDraft(nextState.preferences ?? false);
    setCustomizing(false);

    invokeConsentChangeCallback(
      onConsentChange,
      nextState,
      onConsentChangeError
    );
  };

  return (
    <section
      aria-label={copy.regionLabel}
      data-kitze-consent="banner-container"
      className={classNames?.container}
      style={s("container", defaultBannerStyles.container)}
    >
      <div
        data-kitze-consent="card"
        className={classNames?.card}
        style={s("card", defaultBannerStyles.card)}
      >
        {customizing ? (
          <CookieConsentPanel
            analyticsEnabled={analyticsDraft}
            marketingEnabled={marketingDraft}
            preferencesEnabled={preferencesDraft}
            showPreferencesCategory={showPreferencesCategory}
            hasSavedConsent={hasSavedConsent}
            canDismiss={canDismiss}
            privacySignalActive={privacySignalActive}
            onToggleAnalytics={setAnalyticsDraft}
            onToggleMarketing={setMarketingDraft}
            onTogglePreferences={setPreferencesDraft}
            onCommit={handleCommit}
            onClose={() => setCustomizing(false)}
            privacyHref={privacyHref}
            LinkComponent={LinkComponent}
            copy={copy}
            classNames={classNames}
            unstyled={unstyled}
          />
        ) : (
          <div
            data-kitze-consent="banner"
            style={s(null, defaultBannerStyles.stack)}
          >
            <div style={s(null, defaultBannerStyles.copyBlock)}>
              <p
                className={classNames?.title}
                style={s("title", defaultBannerStyles.title)}
              >
                {copy.bannerTitle}
              </p>
              <p
                className={classNames?.description}
                style={s("description", defaultBannerStyles.description)}
              >
                {copy.bannerDescription}
                {privacyHref ? (
                  <>
                    {" "}
                    <LinkComponent
                      href={privacyHref}
                      className={classNames?.link}
                    >
                      <span style={s("link", defaultBannerStyles.link)}>
                        {copy.privacyPolicyLabel}
                      </span>
                    </LinkComponent>
                    .
                  </>
                ) : null}
              </p>
            </div>
            <div
              className={classNames?.actions}
              style={s("actions", defaultBannerStyles.actions)}
            >
              <button
                type="button"
                data-consent-action="accept"
                onClick={() =>
                  handleCommit({
                    analytics: true,
                    marketing: true,
                    ...(showPreferencesCategory ? { preferences: true } : {}),
                  })
                }
                className={classNames?.equalButton}
                style={s("equalButton", defaultBannerStyles.equalButton)}
              >
                {copy.acceptAllLabel}
              </button>
              <button
                type="button"
                data-consent-action="reject"
                onClick={() =>
                  handleCommit({
                    analytics: false,
                    marketing: false,
                    ...(showPreferencesCategory ? { preferences: false } : {}),
                  })
                }
                className={classNames?.equalButton}
                style={s("equalButton", defaultBannerStyles.equalButton)}
              >
                {copy.rejectAllLabel}
              </button>
              <button
                type="button"
                data-consent-action="customize"
                onClick={() => {
                  setAnalyticsDraft(savedConsent?.analytics ?? false);
                  setMarketingDraft(savedConsent?.marketing ?? false);
                  setPreferencesDraft(savedConsent?.preferences ?? false);
                  setCustomizing(true);
                }}
                className={classNames?.customizeButton}
                style={s("customizeButton", defaultBannerStyles.customizeButton)}
              >
                {copy.customizeLabel}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
