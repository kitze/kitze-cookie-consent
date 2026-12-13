import type { AnalyticsCaptureEvent } from "./analytics-privacy";
import type { AnalyticsConsentMode } from "./config";

export const PERSISTENT_ANALYTICS = "localStorage+cookie" as const;
export const COOKIELESS_ANALYTICS = "memory" as const;

export type AnalyticsPersistenceMode =
  | typeof PERSISTENT_ANALYTICS
  | typeof COOKIELESS_ANALYTICS;

/** `"off"` = analytics client never initialized on this page. */
export type AnalyticsRuntime = "off" | AnalyticsConsentMode;

/**
 * Structural subset of `posthog-js`'s `PostHogConfig` so consumers can pass
 * `posthog-js` directly without requiring `posthog-js` as a runtime dependency.
 */
export interface PostHogLikeConfig {
  api_host?: string;
  autocapture?: boolean;
  before_send?: (
    event: AnalyticsCaptureEvent | null
  ) => AnalyticsCaptureEvent | null;
  capture_dead_clicks?: boolean;
  capture_exceptions?: boolean;
  capture_pageleave?: boolean;
  capture_pageview?: boolean | "history_change";
  disable_conversations?: boolean;
  disable_product_tours?: boolean;
  disable_session_recording?: boolean;
  disable_surveys?: boolean;
  enable_recording_console_log?: boolean;
  loaded?: (client: PostHogLikeClientInstance) => void;
  mask_all_element_attributes?: boolean;
  mask_all_text?: boolean;
  persistence?: AnalyticsPersistenceMode | string;
  person_profiles?: "identified_only" | "always" | (string & {});
  respect_dnt?: boolean;
  save_campaign_params?: boolean;
  save_referrer?: boolean;
  [key: string]: unknown;
}

export interface PostHogLikeClientInstance {
  register_once?: (properties: Record<string, unknown>) => void;
  [key: string]: unknown;
}

/** The analytics client surface consent transitions use; a seam so tests need no browser. */
export interface ConsentAwareAnalyticsClient {
  init: (config: Partial<PostHogLikeConfig>) => void;
  opt_in_capturing?: () => void;
  opt_out_capturing?: () => void;
  reset: () => void;
  set_config?: (config: Partial<PostHogLikeConfig>) => void;
}

export interface AnalyticsTransitionDeps {
  clearStorage: () => void;
  client: ConsentAwareAnalyticsClient;
  initOptions: (mode: "granted" | "pending") => Partial<PostHogLikeConfig>;
  onError?: (error: unknown, step: string) => void;
}

/**
 * Persistence per consent state. Pending uses memory only: PostHog keeps its
 * anonymous IDs in the page's JS heap, so nothing lands in cookies,
 * localStorage or sessionStorage until the visitor explicitly accepts.
 */
export const analyticsPersistence = (
  mode: "granted" | "pending"
): AnalyticsPersistenceMode =>
  mode === "granted" ? PERSISTENT_ANALYTICS : COOKIELESS_ANALYTICS;

const runIsolated = (
  step: string,
  fn: (() => void) | undefined,
  onError?: (error: unknown, step: string) => void
): boolean => {
  if (!fn) {
    return true;
  }
  try {
    fn();
    return true;
  } catch (error: unknown) {
    onError?.(error, step);
    return false;
  }
};

/**
 * Moves PostHog between consent states and returns the new runtime state.
 * - `pending`: initialize cookieless (`memory` persistence) and capture anonymously,
 *   or downgrade a previously `granted` instance back to `memory` + reset + clear storage.
 * - `granted`: initialize persistent (`localStorage+cookie`), or upgrade a cookieless/denied
 *   instance in place when the client supports the required reconfiguration methods.
 * - `denied`: opt out, drop in-memory IDs and clear every `ph_*` cookie/storage key with
 *   exception isolation so storage cleanup is always attempted.
 * A denied page never returns to `pending`: that would need PostHog's opt-in
 * marker in storage, which the visitor has not agreed to.
 */
export const transitionAnalytics = (
  current: AnalyticsRuntime,
  next: AnalyticsConsentMode,
  { clearStorage, client, initOptions, onError }: AnalyticsTransitionDeps
): AnalyticsRuntime => {
  if (next === "denied") {
    try {
      if (current === "pending" || current === "granted") {
        runIsolated(
          "opt_out_capturing",
          client.opt_out_capturing ? () => client.opt_out_capturing?.() : undefined,
          onError
        );
        // Back to memory first so reset() cannot re-persist a fresh anonymous ID.
        runIsolated(
          "set_config",
          client.set_config
            ? () => client.set_config?.({ persistence: COOKIELESS_ANALYTICS })
            : undefined,
          onError
        );
        runIsolated("reset", () => client.reset(), onError);
      }
    } finally {
      runIsolated("clearStorage", clearStorage, onError);
    }
    return current === "off" ? "off" : "denied";
  }

  if (current === "off") {
    client.init(initOptions(next));
    return next;
  }

  if (next === "pending" && current === "granted") {
    if (typeof client.set_config !== "function") {
      // Client cannot downgrade persistence in place; fall back to conservative teardown.
      try {
        runIsolated(
          "opt_out_capturing",
          client.opt_out_capturing
            ? () => client.opt_out_capturing?.()
            : undefined,
          onError
        );
        runIsolated("reset", () => client.reset(), onError);
      } finally {
        runIsolated("clearStorage", clearStorage, onError);
      }
      return "denied";
    }

    let ok = true;
    try {
      ok =
        runIsolated(
          "set_config",
          () => client.set_config?.({ persistence: COOKIELESS_ANALYTICS }),
          onError
        ) && ok;
      ok = runIsolated("reset", () => client.reset(), onError) && ok;
    } finally {
      ok = runIsolated("clearStorage", clearStorage, onError) && ok;
    }
    return ok ? "pending" : "denied";
  }

  if (next === "granted" && current !== "granted") {
    if (typeof client.set_config !== "function") {
      return current;
    }
    if (current === "denied" && typeof client.opt_in_capturing !== "function") {
      return current;
    }
    client.set_config({ persistence: PERSISTENT_ANALYTICS });
    client.opt_in_capturing?.();
    return "granted";
  }

  return current;
};
