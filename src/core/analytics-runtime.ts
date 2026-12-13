import type { AnalyticsRuntime } from "./analytics-consent";

export interface AnalyticsRuntimeStore {
  get: () => AnalyticsRuntime;
  set: (next: AnalyticsRuntime) => void;
  subscribe: (listener: () => void) => () => void;
  reset: () => void;
}

export const createAnalyticsRuntimeStore = (
  initial: AnalyticsRuntime = "off"
): AnalyticsRuntimeStore => {
  let runtime: AnalyticsRuntime = initial;
  const listeners = new Set<() => void>();

  return {
    get: () => runtime,
    set: (next) => {
      if (next === runtime) {
        return;
      }
      runtime = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset: () => {
      if (runtime === initial) {
        return;
      }
      runtime = initial;
      for (const listener of listeners) {
        listener();
      }
    },
  };
};

const defaultRuntimeStore = createAnalyticsRuntimeStore("off");

export const getAnalyticsRuntime = (): AnalyticsRuntime =>
  defaultRuntimeStore.get();

export const setAnalyticsRuntime = (next: AnalyticsRuntime): void => {
  defaultRuntimeStore.set(next);
};

export const subscribeAnalyticsRuntime = (
  listener: () => void
): (() => void) => defaultRuntimeStore.subscribe(listener);

let defaultErrorCleanup: (() => void) | null = null;

/**
 * Attaches global `error` and `unhandledrejection` listeners and returns a
 * cleanup function.
 */
export const attachClientErrorListeners = (
  handleError: (error: Error) => void
): (() => void) => {
  if (globalThis.window === undefined) {
    return () => {
      // No-op during SSR.
    };
  }
  const onError = (event: ErrorEvent) => {
    if (event.error instanceof Error) {
      handleError(event.error);
    }
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    if (event.reason instanceof Error) {
      handleError(event.reason);
    }
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
};

/** Forwards uncaught errors and rejections once per page. */
export const listenForClientErrors = (
  handleError: (error: Error) => void
): (() => void) => {
  if (!defaultErrorCleanup) {
    const detach = attachClientErrorListeners(handleError);
    let disposed = false;
    const cleanup = () => {
      if (disposed) {
        return;
      }
      disposed = true;
      detach();
      if (defaultErrorCleanup === cleanup) {
        defaultErrorCleanup = null;
      }
    };
    defaultErrorCleanup = cleanup;
  }
  return defaultErrorCleanup;
};
