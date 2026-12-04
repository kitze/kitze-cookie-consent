import { DEFAULT_EVENT_PREFIX, type ConsentState } from "./config";

export const getConsentChangeEventName = (
  eventPrefix = DEFAULT_EVENT_PREFIX
): string => `${eventPrefix}:change`;

export const getOpenPreferencesEventName = (
  eventPrefix = DEFAULT_EVENT_PREFIX
): string => `${eventPrefix}:open-preferences`;

export const CONSENT_CHANGE_EVENT = getConsentChangeEventName();
export const OPEN_PREFERENCES_EVENT = getOpenPreferencesEventName();

const noop = () => {
  // No-op unsubscribe during SSR.
};

export const emitConsentChange = (
  state: ConsentState,
  eventPrefix = DEFAULT_EVENT_PREFIX
): void => {
  if (globalThis.window !== undefined) {
    window.dispatchEvent(
      new CustomEvent<ConsentState>(getConsentChangeEventName(eventPrefix), {
        detail: state,
      })
    );
  }
};

export const openPrivacyPreferences = (
  eventPrefix = DEFAULT_EVENT_PREFIX
): void => {
  if (globalThis.window !== undefined) {
    window.dispatchEvent(
      new CustomEvent(getOpenPreferencesEventName(eventPrefix))
    );
  }
};

export const subscribeConsentChange = (
  listener: () => void,
  eventPrefix = DEFAULT_EVENT_PREFIX
): (() => void) => {
  if (globalThis.window === undefined) {
    return noop;
  }
  const eventName = getConsentChangeEventName(eventPrefix);
  window.addEventListener(eventName, listener);
  return () => window.removeEventListener(eventName, listener);
};

export const subscribeOpenPreferences = (
  listener: () => void,
  eventPrefix = DEFAULT_EVENT_PREFIX
): (() => void) => {
  if (globalThis.window === undefined) {
    return noop;
  }
  const eventName = getOpenPreferencesEventName(eventPrefix);
  window.addEventListener(eventName, listener);
  return () => window.removeEventListener(eventName, listener);
};
