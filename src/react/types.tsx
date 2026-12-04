import type { ComponentType, ReactNode } from "react";

export interface ConsentLinkProps {
  href: string;
  className?: string;
  children: ReactNode;
  target?: string;
  rel?: string;
}

export type ConsentLinkComponent = ComponentType<ConsentLinkProps>;

export interface CookieConsentCopy {
  /** Accessible label for the outer `<section>`. */
  regionLabel: string;
  bannerTitle: string;
  bannerDescription: string;
  privacyPolicyLabel: string;
  readPrivacyPolicyLabel: string;
  acceptAllLabel: string;
  rejectAllLabel: string;
  customizeLabel: string;
  panelTitle: string;
  panelDescription: string;
  closeLabel: string;
  privacySignalNotice: string;
  essentialTitle: string;
  essentialDescription: string;
  essentialBadge: string;
  analyticsTitle: string;
  analyticsDescription: string;
  analyticsToggleLabel: string;
  marketingTitle: string;
  marketingDescription: string;
  marketingToggleLabel: string;
  preferencesTitle: string;
  preferencesDescription: string;
  preferencesToggleLabel: string;
  savePreferencesLabel: string;
}

export const DEFAULT_COOKIE_CONSENT_COPY: CookieConsentCopy = {
  regionLabel: "Cookie preferences",
  bannerTitle: "Your privacy choices",
  bannerDescription:
    "Essential cookies keep core features working. Until you choose, analytics stay cookieless without storage. Analytics cookies and marketing attribution need your opt-in.",
  privacyPolicyLabel: "Privacy Policy",
  readPrivacyPolicyLabel: "Read Privacy Policy",
  acceptAllLabel: "Accept all",
  rejectAllLabel: "Reject all",
  customizeLabel: "Customize",
  panelTitle: "Privacy Preferences",
  panelDescription:
    "Choose which optional cookies and storage this site may use. Without a choice, analytics stay cookieless and marketing stays off.",
  closeLabel: "Close privacy preferences",
  privacySignalNotice:
    "Do Not Track or Global Privacy Control is active in your browser. Analytics and marketing remain disabled while that signal is enabled.",
  essentialTitle: "Essential",
  essentialDescription:
    "Authentication sessions and remembering your consent choice.",
  essentialBadge: "Always on",
  analyticsTitle: "Analytics",
  analyticsDescription:
    "Privacy-first analytics to understand traffic and fix errors. No session replays, no autocapture, no plaintext emails.",
  analyticsToggleLabel: "Toggle analytics cookies",
  marketingTitle: "Marketing",
  marketingDescription:
    "Optional affiliate or campaign attribution cookies when active. Off by default.",
  marketingToggleLabel: "Toggle marketing cookies",
  preferencesTitle: "Preferences",
  preferencesDescription:
    "Remember optional interface preferences like theme or layout.",
  preferencesToggleLabel: "Toggle preference cookies",
  savePreferencesLabel: "Save preferences",
};

export interface CookieConsentClassNames {
  container?: string;
  card?: string;
  title?: string;
  description?: string;
  link?: string;
  actions?: string;
  equalButton?: string;
  customizeButton?: string;
  saveButton?: string;
  closeButton?: string;
  privacyNotice?: string;
  categoryRow?: string;
  categoryTitle?: string;
  categoryDescription?: string;
  badge?: string;
  switchTrack?: string;
  switchTrackChecked?: string;
  switchThumb?: string;
}

export const DefaultConsentLink: ConsentLinkComponent = ({
  href,
  className,
  children,
  target,
  rel,
}) => (
  <a href={href} className={className} target={target} rel={rel}>
    {children}
  </a>
);
