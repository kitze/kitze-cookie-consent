/**
 * Referring domain only (no path, query or fragment), so attribution works
 * without leaking tokens from referrer URLs. Same-site and empty referrers are
 * PostHog's "$direct".
 */
export const referringDomain = (
  referrer: string,
  currentHost: string
): string => {
  if (!referrer) {
    return "$direct";
  }
  try {
    const { hostname } = new URL(referrer);
    const normalizedHost = hostname.toLowerCase();
    const normalizedCurrent = currentHost.trim().toLowerCase();
    return normalizedHost && normalizedHost !== normalizedCurrent
      ? normalizedHost
      : "$direct";
  } catch {
    return "$direct";
  }
};

/**
 * Builds an attribution-tagged share URL without embedding PII or tokens.
 */
export const buildTaggedShareUrl = (
  origin: string,
  pathname: string,
  ref = "share"
): string => {
  const url = new URL(pathname, origin);
  url.searchParams.set("ref", ref);
  return url.toString();
};
