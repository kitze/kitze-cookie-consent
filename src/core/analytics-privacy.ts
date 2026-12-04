export interface AnalyticsCaptureEvent {
  event: string;
  properties: Record<string, unknown>;
  timestamp?: Date | string;
  uuid?: string;
  [key: string]: unknown;
}

export const DEFAULT_ALLOWED_QUERY_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "ref",
  "source",
] as const;

const DEFAULT_ALLOWED_QUERY_KEY_SET = new Set<string>(
  DEFAULT_ALLOWED_QUERY_KEYS
);

const SENSITIVE_PROP_KEYS =
  /password|secret|authorization|cookie|license.?key|api.?key|access.?token|refresh.?token|^body$|^headers$|^email$|^(?:\$initial_)?(?:fbclid|gclid|gbraid|wbraid|msclkid|mkt_tok|mc_eid)$/iu;

export const ANALYTICS_URL_PROPERTIES = [
  "$current_url",
  "$referrer",
  "$session_entry_url",
  "$session_entry_referrer",
  "$initial_referrer",
  "$initial_current_url",
  "referrer",
  "landing_url",
] as const;

const URL_PROPERTY_SET = new Set<string>(ANALYTICS_URL_PROPERTIES);

/**
 * Redacts common secret tokens, Authorization headers, URL credentials,
 * secret query/field assignments, and email addresses from text.
 */
export const redactSensitiveText = (text: string): string =>
  text
    .replaceAll(
      /(?:zts_|sk_|phx_|polar_oat_|ghp_|gho_)[a-zA-Z0-9_.-]+/gu,
      "[redacted]"
    )
    .replaceAll(/\b(?:Bearer|Basic)\s+[a-zA-Z0-9+/_=.-]+/giu, "[redacted]")
    .replaceAll(
      /(?<scheme>https?|postgres(?:ql)?):\/\/[^\s/@]+:[^\s/@]+@/giu,
      "$<scheme>://[redacted]@"
    )
    .replaceAll(
      /(?<field>\b(?:code|state|access_token|refresh_token|token|key|api_key|apiKey|client_secret|clientSecret|password|email)["']?\s*[:=]\s*["']?)[^&\s"']+/giu,
      "$<field>[redacted]"
    )
    .replaceAll(
      /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gu,
      "[redacted-email]"
    );

export const sanitizeError = (error: Error): Error => {
  const sanitized = new Error(redactSensitiveText(error.message));
  sanitized.name = error.name;
  if (error.stack) {
    sanitized.stack = redactSensitiveText(error.stack);
  }
  return sanitized;
};

export interface SanitizeAnalyticsUrlOptions {
  allowedQueryKeys?: ReadonlySet<string> | readonly string[];
  maxParamLength?: number;
}

export const sanitizeAnalyticsUrl = (
  value: string,
  options?: SanitizeAnalyticsUrlOptions
): string => {
  if (value === "" || value === "$direct") {
    return value;
  }
  const allowedKeys = options?.allowedQueryKeys
    ? options.allowedQueryKeys instanceof Set
      ? options.allowedQueryKeys
      : new Set(options.allowedQueryKeys)
    : DEFAULT_ALLOWED_QUERY_KEY_SET;
  const maxParamLength = options?.maxParamLength ?? 200;

  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "[redacted-url]";
    }
    url.username = "";
    url.password = "";
    url.hash = "";
    const keys = [...url.searchParams.keys()];
    for (const key of keys) {
      if (allowedKeys.has(key)) {
        const cleanVal = redactSensitiveText(
          url.searchParams.get(key) ?? ""
        ).slice(0, maxParamLength);
        url.searchParams.set(key, cleanVal);
      } else {
        url.searchParams.delete(key);
      }
    }
    return url.toString();
  } catch {
    return "[redacted-url]";
  }
};

export const stripSensitiveAnalyticsProps = (
  props: Record<string, string | number | boolean | null | undefined>,
  referringDomainValue: string,
  urlOptions?: SanitizeAnalyticsUrlOptions
): Record<string, string | number | boolean | null | undefined> => {
  const cleaned: Record<string, string | number | boolean | null | undefined> =
    {};
  for (const [key, val] of Object.entries(props)) {
    if (SENSITIVE_PROP_KEYS.test(key)) {
      continue;
    }
    if (key === "$referrer" || key === "$initial_referrer") {
      continue;
    }
    if (typeof val === "string") {
      cleaned[key] = URL_PROPERTY_SET.has(key)
        ? sanitizeAnalyticsUrl(val, urlOptions)
        : redactSensitiveText(val);
    } else {
      cleaned[key] = val;
    }
  }
  cleaned["$referring_domain"] = referringDomainValue;
  return cleaned;
};

export interface SanitizeCaptureEventOptions extends SanitizeAnalyticsUrlOptions {
  /** Drop `$autocapture` and `$dead_click` events (default: `true`). */
  dropAutocapture?: boolean;
}

export const sanitizeAnalyticsCaptureEvent = <
  T extends AnalyticsCaptureEvent,
>(
  event: T | null,
  domain: string,
  allowed: boolean,
  options?: SanitizeCaptureEventOptions
): T | null => {
  if (!event || !allowed) {
    return null;
  }
  const dropAutocapture = options?.dropAutocapture ?? true;
  if (
    dropAutocapture &&
    (event.event === "$autocapture" || event.event === "$dead_click")
  ) {
    return null;
  }
  const props = event.properties;
  for (const key of Object.keys(props)) {
    if (SENSITIVE_PROP_KEYS.test(key)) {
      delete props[key];
    }
  }
  delete props["$referrer"];
  delete props["$initial_referrer"];
  delete props["email"];
  props["$referring_domain"] = domain;

  const currentUrl = props["$current_url"];
  if (typeof currentUrl === "string") {
    props["$current_url"] = sanitizeAnalyticsUrl(currentUrl, options);
  } else if (globalThis.window !== undefined) {
    props["$current_url"] = sanitizeAnalyticsUrl(
      window.location.href,
      options
    );
  }

  for (const key of [
    "$session_entry_url",
    "$session_entry_referrer",
    "$initial_current_url",
  ]) {
    const val = props[key];
    if (typeof val === "string") {
      props[key] = sanitizeAnalyticsUrl(val, options);
    }
  }

  const message = props["$exception_message"];
  if (typeof message === "string") {
    props["$exception_message"] = redactSensitiveText(message);
  }
  return event;
};
