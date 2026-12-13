import type { CSSProperties } from "react";

import type { ConsentState } from "../core/config";
import {
  DEFAULT_COOKIE_CONSENT_COPY,
  DefaultConsentLink,
  type ConsentLinkComponent,
  type CookieConsentClassNames,
  type CookieConsentCopy,
} from "./types";

const defaultStyles = {
  root: {
    display: "flex",
    flexDirection: "column",
    gap: "1rem",
  } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: "0.75rem",
  } satisfies CSSProperties,
  headerCopy: {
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
    lineHeight: 1.5,
    color: "var(--muted-foreground, #71717a)",
  } satisfies CSSProperties,
  closeButton: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "2rem",
    height: "2rem",
    flexShrink: 0,
    cursor: "pointer",
    borderRadius: "0.375rem",
    border: "1px solid var(--border, #e4e4e7)",
    backgroundColor: "transparent",
    color: "var(--muted-foreground, #71717a)",
  } satisfies CSSProperties,
  privacyNotice: {
    margin: 0,
    borderRadius: "0.5rem",
    border: "1px solid rgba(245, 158, 11, 0.35)",
    backgroundColor: "rgba(245, 158, 11, 0.1)",
    padding: "0.5rem 0.75rem",
    fontSize: "0.75rem",
    lineHeight: 1.45,
    color: "var(--warning-foreground, #b45309)",
  } satisfies CSSProperties,
  categoriesList: {
    display: "flex",
    flexDirection: "column",
    gap: "0.625rem",
  } satisfies CSSProperties,
  categoryRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "1rem",
    borderRadius: "0.5rem",
    border: "1px solid var(--border, #e4e4e7)",
    backgroundColor: "var(--muted, rgba(244, 244, 245, 0.6))",
    padding: "0.75rem 0.875rem",
  } satisfies CSSProperties,
  categoryCopy: {
    display: "flex",
    flexDirection: "column",
    gap: "0.125rem",
  } satisfies CSSProperties,
  categoryTitle: {
    margin: 0,
    fontSize: "0.75rem",
    fontWeight: 500,
    color: "var(--foreground, #09090b)",
  } satisfies CSSProperties,
  categoryDescription: {
    margin: 0,
    fontSize: "0.75rem",
    lineHeight: 1.4,
    color: "var(--muted-foreground, #71717a)",
  } satisfies CSSProperties,
  badge: {
    flexShrink: 0,
    borderRadius: "9999px",
    border: "1px solid var(--border, #e4e4e7)",
    backgroundColor: "var(--background, #ffffff)",
    padding: "0.125rem 0.625rem",
    fontSize: "0.6875rem",
    fontWeight: 500,
    color: "var(--muted-foreground, #71717a)",
  } satisfies CSSProperties,
  switchTrack: (checked: boolean): CSSProperties => ({
    position: "relative",
    display: "inline-flex",
    height: "1.5rem",
    width: "2.75rem",
    flexShrink: 0,
    cursor: "pointer",
    alignItems: "center",
    borderRadius: "9999px",
    border: `1px solid ${checked ? "var(--primary, #18181b)" : "var(--border, #d4d4d8)"}`,
    backgroundColor: checked
      ? "var(--primary, #18181b)"
      : "var(--muted, #e4e4e7)",
    padding: 0,
    transition: "background-color 150ms ease, border-color 150ms ease",
  }),
  switchThumb: (checked: boolean): CSSProperties => ({
    pointerEvents: "none",
    display: "block",
    height: "1rem",
    width: "1rem",
    borderRadius: "9999px",
    backgroundColor: "var(--background, #ffffff)",
    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.2)",
    transform: checked ? "translateX(1.375rem)" : "translateX(0.2rem)",
    transition: "transform 150ms ease",
  }),
  footer: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "0.5rem",
  } satisfies CSSProperties,
  actions: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "0.5rem",
  } satisfies CSSProperties,
  link: {
    fontSize: "0.75rem",
    color: "var(--muted-foreground, #71717a)",
    textDecoration: "underline",
    textUnderlineOffset: "2px",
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
  saveButton: {
    display: "inline-flex",
    height: "2.25rem",
    cursor: "pointer",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "0.375rem",
    border: "1px solid transparent",
    backgroundColor: "var(--primary, #18181b)",
    padding: "0 0.875rem",
    fontSize: "0.75rem",
    fontWeight: 500,
    color: "var(--primary-foreground, #fafafa)",
  } satisfies CSSProperties,
};

const ToggleSwitch = ({
  checked,
  onChange,
  label,
  unstyled,
  classNames,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  unstyled?: boolean;
  classNames?: CookieConsentClassNames;
}) => {
  const trackClass = checked
    ? [classNames?.switchTrack, classNames?.switchTrackChecked]
        .filter(Boolean)
        .join(" ") || undefined
    : classNames?.switchTrack;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-state={checked ? "checked" : "unchecked"}
      onClick={() => onChange(!checked)}
      className={trackClass}
      style={
        unstyled || classNames?.switchTrack
          ? undefined
          : defaultStyles.switchTrack(checked)
      }
    >
      <span
        aria-hidden="true"
        className={classNames?.switchThumb}
        style={
          unstyled || classNames?.switchThumb
            ? undefined
            : defaultStyles.switchThumb(checked)
        }
      />
    </button>
  );
};

export interface CookieConsentPanelProps {
  analyticsEnabled: boolean;
  marketingEnabled: boolean;
  preferencesEnabled?: boolean;
  showPreferencesCategory?: boolean;
  hasSavedConsent: boolean;
  /** Whether the panel can be dismissed without submitting a decision (defaults to `hasSavedConsent`). */
  canDismiss?: boolean;
  privacySignalActive: boolean;
  onToggleAnalytics: (next: boolean) => void;
  onToggleMarketing: (next: boolean) => void;
  onTogglePreferences?: (next: boolean) => void;
  onCommit: (state: ConsentState) => void;
  onClose: () => void;
  privacyHref?: string;
  LinkComponent?: ConsentLinkComponent;
  copy?: Partial<CookieConsentCopy>;
  classNames?: CookieConsentClassNames;
  unstyled?: boolean;
}

export const CookieConsentPanel = ({
  analyticsEnabled,
  marketingEnabled,
  preferencesEnabled = false,
  showPreferencesCategory = false,
  hasSavedConsent,
  canDismiss = hasSavedConsent,
  privacySignalActive,
  onToggleAnalytics,
  onToggleMarketing,
  onTogglePreferences,
  onCommit,
  onClose,
  privacyHref = "/privacy",
  LinkComponent = DefaultConsentLink,
  copy: copyOverrides,
  classNames,
  unstyled = false,
}: CookieConsentPanelProps) => {
  const copy = { ...DEFAULT_COOKIE_CONSENT_COPY, ...copyOverrides };
  const s = (
    slot: keyof CookieConsentClassNames | null,
    fallback: CSSProperties
  ): CSSProperties | undefined =>
    unstyled || (slot && classNames?.[slot]) ? undefined : fallback;

  const commitAll = (enabled: boolean) => {
    onCommit(
      showPreferencesCategory
        ? { analytics: enabled, marketing: enabled, preferences: enabled }
        : { analytics: enabled, marketing: enabled }
    );
  };

  const commitSelection = () => {
    onCommit(
      showPreferencesCategory
        ? {
            analytics: analyticsEnabled,
            marketing: marketingEnabled,
            preferences: preferencesEnabled,
          }
        : { analytics: analyticsEnabled, marketing: marketingEnabled }
    );
  };

  return (
    <div data-kitze-consent="panel" style={s(null, defaultStyles.root)}>
      <div style={s(null, defaultStyles.header)}>
        <div style={s(null, defaultStyles.headerCopy)}>
          <p className={classNames?.title} style={s("title", defaultStyles.title)}>
            {copy.panelTitle}
          </p>
          <p
            className={classNames?.description}
            style={s("description", defaultStyles.description)}
          >
            {copy.panelDescription}
          </p>
        </div>
        {canDismiss && (
          <button
            type="button"
            aria-label={copy.closeLabel}
            onClick={onClose}
            className={classNames?.closeButton}
            style={s("closeButton", defaultStyles.closeButton)}
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        )}
      </div>

      {privacySignalActive && (
        <p
          role="status"
          data-kitze-consent="privacy-notice"
          className={classNames?.privacyNotice}
          style={s("privacyNotice", defaultStyles.privacyNotice)}
        >
          {copy.privacySignalNotice}
        </p>
      )}

      <div style={s(null, defaultStyles.categoriesList)}>
        <div
          className={classNames?.categoryRow}
          style={s("categoryRow", defaultStyles.categoryRow)}
        >
          <div style={s(null, defaultStyles.categoryCopy)}>
            <p
              className={classNames?.categoryTitle}
              style={s("categoryTitle", defaultStyles.categoryTitle)}
            >
              {copy.essentialTitle}
            </p>
            <p
              className={classNames?.categoryDescription}
              style={s("categoryDescription", defaultStyles.categoryDescription)}
            >
              {copy.essentialDescription}
            </p>
          </div>
          <span
            className={classNames?.badge}
            style={s("badge", defaultStyles.badge)}
          >
            {copy.essentialBadge}
          </span>
        </div>

        <div
          className={classNames?.categoryRow}
          style={s("categoryRow", defaultStyles.categoryRow)}
        >
          <div style={s(null, defaultStyles.categoryCopy)}>
            <p
              className={classNames?.categoryTitle}
              style={s("categoryTitle", defaultStyles.categoryTitle)}
            >
              {copy.analyticsTitle}
            </p>
            <p
              className={classNames?.categoryDescription}
              style={s("categoryDescription", defaultStyles.categoryDescription)}
            >
              {copy.analyticsDescription}
            </p>
          </div>
          <ToggleSwitch
            checked={analyticsEnabled}
            onChange={onToggleAnalytics}
            label={copy.analyticsToggleLabel}
            unstyled={unstyled}
            classNames={classNames}
          />
        </div>

        <div
          className={classNames?.categoryRow}
          style={s("categoryRow", defaultStyles.categoryRow)}
        >
          <div style={s(null, defaultStyles.categoryCopy)}>
            <p
              className={classNames?.categoryTitle}
              style={s("categoryTitle", defaultStyles.categoryTitle)}
            >
              {copy.marketingTitle}
            </p>
            <p
              className={classNames?.categoryDescription}
              style={s("categoryDescription", defaultStyles.categoryDescription)}
            >
              {copy.marketingDescription}
            </p>
          </div>
          <ToggleSwitch
            checked={marketingEnabled}
            onChange={onToggleMarketing}
            label={copy.marketingToggleLabel}
            unstyled={unstyled}
            classNames={classNames}
          />
        </div>

        {showPreferencesCategory && (
          <div
            className={classNames?.categoryRow}
            style={s("categoryRow", defaultStyles.categoryRow)}
          >
            <div style={s(null, defaultStyles.categoryCopy)}>
              <p
                className={classNames?.categoryTitle}
                style={s("categoryTitle", defaultStyles.categoryTitle)}
              >
                {copy.preferencesTitle}
              </p>
              <p
                className={classNames?.categoryDescription}
                style={s(
                  "categoryDescription",
                  defaultStyles.categoryDescription
                )}
              >
                {copy.preferencesDescription}
              </p>
            </div>
            <ToggleSwitch
              checked={preferencesEnabled}
              onChange={(next) => onTogglePreferences?.(next)}
              label={copy.preferencesToggleLabel}
              unstyled={unstyled}
              classNames={classNames}
            />
          </div>
        )}
      </div>

      <div style={s(null, defaultStyles.footer)}>
        {privacyHref ? (
          <LinkComponent
            href={privacyHref}
            className={classNames?.link}
          >
            <span style={s("link", defaultStyles.link)}>
              {copy.readPrivacyPolicyLabel}
            </span>
          </LinkComponent>
        ) : (
          <span />
        )}
        <div
          className={classNames?.actions}
          style={s("actions", defaultStyles.actions)}
        >
          <button
            type="button"
            data-consent-action="reject"
            onClick={() => commitAll(false)}
            className={classNames?.equalButton}
            style={s("equalButton", defaultStyles.equalButton)}
          >
            {copy.rejectAllLabel}
          </button>
          <button
            type="button"
            data-consent-action="accept"
            onClick={() => commitAll(true)}
            className={classNames?.equalButton}
            style={s("equalButton", defaultStyles.equalButton)}
          >
            {copy.acceptAllLabel}
          </button>
          <button
            type="button"
            data-consent-action="save"
            onClick={commitSelection}
            className={classNames?.saveButton}
            style={s("saveButton", defaultStyles.saveButton)}
          >
            {copy.savePreferencesLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const CookieConsentCustomizePanel = CookieConsentPanel;
