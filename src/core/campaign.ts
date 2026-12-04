const CORE_CAMPAIGN_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
] as const;

const EXTENDED_CAMPAIGN_KEYS = [
  ...CORE_CAMPAIGN_KEYS,
  "utm_content",
  "utm_term",
  "ref",
] as const;

export const DEFAULT_QA_SOURCES = ["gh-verify"] as const;

export interface CampaignPropertiesOptions {
  /** Include `utm_content`, `utm_term`, and `ref` in addition to core UTM keys (default: `false`). */
  includeExtended?: boolean;
  /** Maximum value length per parameter (default: `100`). */
  maxLength?: number;
  /** `utm_source` values flagged with `is_test: true` (default: `["gh-verify"]`). */
  qaSources?: readonly string[];
}

/**
 * Extracts safe campaign attribution tags from a query string.
 * Designed for setups where PostHog's built-in campaign capture is disabled so
 * arbitrary query strings (tokens, emails, click IDs) never enter analytics.
 */
export const campaignProperties = (
  search: string,
  options?: CampaignPropertiesOptions
): Record<string, string | boolean> => {
  const params = new URLSearchParams(search);
  const maxLength = options?.maxLength ?? 100;
  const keys = options?.includeExtended
    ? EXTENDED_CAMPAIGN_KEYS
    : CORE_CAMPAIGN_KEYS;
  const qaSources = new Set(options?.qaSources ?? DEFAULT_QA_SOURCES);

  const properties: Record<string, string | boolean> = {};
  for (const key of keys) {
    const value = params.get(key)?.trim().slice(0, maxLength);
    if (value) {
      properties[key] = value;
    }
  }
  const source = params.get("utm_source")?.trim();
  if (source && qaSources.has(source)) {
    properties["is_test"] = true;
  }
  return properties;
};
