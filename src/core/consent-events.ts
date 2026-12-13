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

const broadcastConsentInvalidation = (eventName: string): void => {
  if (typeof BroadcastChannel === "undefined") {
    return;
  }
  try {
    const channel = new BroadcastChannel(eventName);
    channel.postMessage({ type: "change" });
    channel.close();
  } catch {
    // BroadcastChannel may be unavailable or restricted in opaque/private contexts.
  }
};

export const emitConsentChange = (
  state: ConsentState,
  eventPrefix = DEFAULT_EVENT_PREFIX
): void => {
  const eventName = getConsentChangeEventName(eventPrefix);
  if (globalThis.window !== undefined) {
    window.dispatchEvent(
      new CustomEvent<ConsentState>(eventName, {
        detail: state,
      })
    );
  }
  broadcastConsentInvalidation(eventName);
};

export const emitConsentInvalidation = (
  eventPrefix = DEFAULT_EVENT_PREFIX
): void => {
  const eventName = getConsentChangeEventName(eventPrefix);
  if (globalThis.window !== undefined) {
    window.dispatchEvent(new CustomEvent(eventName));
  }
  broadcastConsentInvalidation(eventName);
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

  const onPageShow = () => {
    listener();
  };
  window.addEventListener("pageshow", onPageShow);

  const onVisibilityChange = () => {
    if (
      globalThis.document !== undefined &&
      document.visibilityState === "visible"
    ) {
      listener();
    }
  };
  if (globalThis.document !== undefined) {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(eventName);
      channel.onmessage = () => {
        listener();
      };
    } catch {
      channel = null;
    }
  }

  return () => {
    window.removeEventListener(eventName, listener);
    window.removeEventListener("pageshow", onPageShow);
    if (globalThis.document !== undefined) {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    if (channel) {
      channel.onmessage = null;
      try {
        channel.close();
      } catch {
        // Ignore close errors.
      }
      channel = null;
    }
  };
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
