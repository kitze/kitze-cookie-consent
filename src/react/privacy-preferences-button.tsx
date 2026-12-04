import type { ButtonHTMLAttributes, MouseEvent } from "react";

import { openPrivacyPreferences } from "../core/consent-events";
import { useOptionalCookieConsent } from "./context";

export interface PrivacyPreferencesButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Fallback text when `children` is omitted (default: `"Privacy Preferences"`). */
  label?: string;
  /** Custom event prefix when rendered outside `<CookieConsentProvider>`. */
  eventPrefix?: string;
}

export const PrivacyPreferencesButton = ({
  label = "Privacy Preferences",
  eventPrefix,
  children,
  onClick,
  type = "button",
  ...rest
}: PrivacyPreferencesButtonProps) => {
  const ctx = useOptionalCookieConsent();

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (!event.defaultPrevented) {
      if (ctx && !eventPrefix) {
        ctx.openPreferences();
      } else {
        openPrivacyPreferences(eventPrefix);
      }
    }
  };

  return (
    <button type={type} onClick={handleClick} {...rest}>
      {children ?? label}
    </button>
  );
};
