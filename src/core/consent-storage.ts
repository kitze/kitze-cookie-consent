import {
  resolveConsentStorageConfig,
  type ConsentStorageConfig,
  type ResolvedConsentStorageConfig,
} from "./config";

const normalizeRootDomain = (domain: string): string =>
  domain.trim().toLowerCase().replace(/^\.+/, "");

/**
 * Returns true when `hostname` is either the exact root domain or a subdomain
 * of `cookieDomain` (e.g. `example.com` or `app.example.com` matches `.example.com`).
 */
export const isMatchingCookieDomain = (
  hostname: string,
  cookieDomain?: string
): boolean => {
  if (!cookieDomain) {
    return false;
  }
  const normalizedHost = hostname.trim().toLowerCase();
  const root = normalizeRootDomain(cookieDomain);
  if (!normalizedHost || !root) {
    return false;
  }
  return normalizedHost === root || normalizedHost.endsWith(`.${root}`);
};

const formatDomainAttribute = (cookieDomain: string): string => {
  const root = normalizeRootDomain(cookieDomain);
  return `.${root}`;
};

export interface CookieReadResult {
  readonly available: boolean;
  readonly value: string;
}

export const readDocumentCookieSafe = (): CookieReadResult => {
  if (globalThis.document === undefined) {
    return { available: false, value: "" };
  }
  try {
    return { available: true, value: document.cookie };
  } catch {
    return { available: false, value: "" };
  }
};

export const getCookieString = (override?: string): string =>
  override ?? readDocumentCookieSafe().value;

export const parseCookieString = (
  cookieString?: string
): Record<string, string> => {
  const source = getCookieString(cookieString);
  const result = Object.create(null) as Record<string, string>;
  if (!source) {
    return result;
  }
  for (const part of source.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const separator = trimmed.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    const key = trimmed.slice(0, separator).trim();
    const val = trimmed.slice(separator + 1);
    if (key && !Object.hasOwn(result, key)) {
      result[key] = val;
    }
  }
  return result;
};

export const readCookieValue = (
  name: string,
  cookieString?: string
): string | null => {
  const source = getCookieString(cookieString);
  if (!source) {
    return null;
  }
  const prefix = `${name}=`;
  for (const part of source.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return trimmed.slice(prefix.length);
    }
  }
  return null;
};

const isSecureContextProtocol = (): boolean =>
  globalThis.window !== undefined && window.location.protocol === "https:";

const resolveDomainForCurrentHost = (
  resolved: ResolvedConsentStorageConfig
): string | undefined => {
  if (
    resolved.cookieDomain &&
    globalThis.window !== undefined &&
    isMatchingCookieDomain(window.location.hostname, resolved.cookieDomain)
  ) {
    return formatDomainAttribute(resolved.cookieDomain);
  }
  return undefined;
};

const writeDocumentCookieSafe = (cookieAssignment: string): boolean => {
  if (globalThis.document === undefined) {
    return false;
  }
  try {
    document.cookie = cookieAssignment;
    return true;
  } catch {
    return false;
  }
};

export const writeBrowserCookie = (
  name: string,
  value: string,
  options?: {
    domain?: string;
    maxAgeDays?: number;
    path?: string;
    sameSite?: "Lax" | "Strict" | "None";
    secure?: boolean;
  }
): boolean => {
  if (globalThis.document === undefined) {
    return false;
  }
  const maxAgeDays = options?.maxAgeDays ?? 365;
  const maxAgeSeconds = Math.max(0, Math.floor(maxAgeDays * 86_400));
  const expires = new Date(Date.now() + maxAgeSeconds * 1000).toUTCString();
  const segments = [
    `${name}=${encodeURIComponent(value)}`,
    `Expires=${expires}`,
    `Max-Age=${maxAgeSeconds}`,
    `Path=${options?.path ?? "/"}`,
    `SameSite=${options?.sameSite ?? "Lax"}`,
  ];
  if (options?.domain) {
    segments.push(`Domain=${options.domain}`);
  }
  if (options?.secure) {
    segments.push("Secure");
  }
  return writeDocumentCookieSafe(segments.join("; "));
};

export const expireCookieEverywhere = (
  name: string,
  config?: ConsentStorageConfig,
  alwaysClearDomain = false
): void => {
  if (globalThis.document === undefined) {
    return;
  }
  const resolved = resolveConsentStorageConfig(config);
  const secure = isSecureContextProtocol();
  const expired = "Thu, 01 Jan 1970 00:00:00 GMT";
  const baseParts = [
    `${name}=`,
    `Expires=${expired}`,
    "Max-Age=0",
    "Path=/",
    `SameSite=${resolved.sameSite}`,
  ];
  if (secure) {
    baseParts.push("Secure");
  }
  writeDocumentCookieSafe(baseParts.join("; "));

  if (
    resolved.cookieDomain &&
    (alwaysClearDomain ||
      (globalThis.window !== undefined &&
        isMatchingCookieDomain(window.location.hostname, resolved.cookieDomain)))
  ) {
    writeDocumentCookieSafe(
      [
        ...baseParts,
        `Domain=${formatDomainAttribute(resolved.cookieDomain)}`,
      ].join("; ")
    );
  }
};

export const writeConsentCookie = (
  value: string,
  config?: ConsentStorageConfig
): boolean => {
  if (globalThis.document === undefined) {
    return false;
  }
  const resolved = resolveConsentStorageConfig(config);
  const wrote = writeBrowserCookie(resolved.cookieName, value, {
    domain: resolveDomainForCurrentHost(resolved),
    maxAgeDays: resolved.maxAgeDays,
    path: "/",
    sameSite: resolved.sameSite,
    secure: isSecureContextProtocol(),
  });
  if (!wrote) {
    return false;
  }
  // Verify persistence by reading back the canonical value.
  const readBack = readCookieValue(resolved.cookieName);
  if (readBack === null) {
    return false;
  }
  try {
    return decodeURIComponent(readBack.trim()) === value;
  } catch {
    return readBack.trim() === value;
  }
};

export const setAnalyticsOptOutCookie = (
  config?: ConsentStorageConfig
): boolean => {
  if (globalThis.document === undefined) {
    return false;
  }
  const resolved = resolveConsentStorageConfig(config);
  return writeBrowserCookie(resolved.optOutCookieName, "1", {
    domain: resolveDomainForCurrentHost(resolved),
    maxAgeDays: resolved.maxAgeDays,
    path: "/",
    sameSite: resolved.sameSite,
    secure: isSecureContextProtocol(),
  });
};

export const clearAnalyticsOptOutCookie = (
  posthogKey?: string,
  config?: ConsentStorageConfig
): void => {
  if (globalThis.document === undefined) {
    return;
  }
  const resolved = resolveConsentStorageConfig(config);
  expireCookieEverywhere(resolved.optOutCookieName, resolved, true);
  if (posthogKey) {
    expireCookieEverywhere(`__ph_opt_in_out_${posthogKey}`, resolved, true);
    return;
  }
  for (const cookieName of Object.keys(parseCookieString())) {
    if (cookieName.startsWith("__ph_opt_in_out_")) {
      expireCookieEverywhere(cookieName, resolved, true);
    }
  }
};

export const clearPostHogStorage = (getStorage: () => Storage): void => {
  try {
    const storage = getStorage();
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith("ph_")) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      storage.removeItem(key);
    }
  } catch {
    // Storage may be unavailable in private browsing or restricted iframes.
  }
};

export const clearAnalyticsStorageAndCookies = (
  config?: ConsentStorageConfig
): void => {
  if (globalThis.window === undefined) {
    return;
  }
  const resolved = resolveConsentStorageConfig(config);
  expireCookieEverywhere(resolved.sessionCookieName, resolved, true);
  for (const cookieName of Object.keys(parseCookieString())) {
    if (cookieName.startsWith("ph_")) {
      expireCookieEverywhere(cookieName, resolved, true);
    }
  }
  clearPostHogStorage(() => window.localStorage);
  clearPostHogStorage(() => window.sessionStorage);
};

export const clearMarketingCookies = (config?: ConsentStorageConfig): void => {
  if (globalThis.window === undefined) {
    return;
  }
  const resolved = resolveConsentStorageConfig(config);
  for (const name of resolved.marketingCookies) {
    expireCookieEverywhere(name, resolved, true);
  }
};
