/**
 * Partner tracking — minimal, safe, ready to wire to analytics later.
 * For now: console.info only. No external service.
 */

import { YOUMBIA_PARTNER } from "./partnerConfig";

export interface PartnerClickEvent {
  partner: string;
  placement?: string;
  variant?: string;
}

export function trackPartnerClick(evt: PartnerClickEvent): void {
  if (!YOUMBIA_PARTNER.trackingEnabled) return;
  try {
    console.info("[partner_click]", {
      partner: evt.partner,
      placement: evt.placement,
      variant: evt.variant,
    });
  } catch {
    /* never crash on tracking */
  }
}
