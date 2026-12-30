import type { IMailPage, PageFields } from '@stainlex/status';

import type { IDeliveryMailAddresses } from '../interfaces/i-delivery-mail-addresses.js';

/**
 * Collects what a mail needs to know of the page. A mail is light, so the logo is the one for a light page.
 *
 * @param fields - the name, the zone, the colour and the logos of the page.
 * @param addresses - the page, and where the links of a person lead.
 * @returns the page.
 */
export function toMailPage(
  fields: Pick<PageFields, 'accentColour' | 'name' | 'timeZone' | 'logoKey' | 'darkLogoKey'>,
  { publicUrl, subscriberUrl }: IDeliveryMailAddresses,
): IMailPage {
  const { accentColour, darkLogoKey, logoKey, name, timeZone } = fields;
  const url = publicUrl.replace(/\/$/, '');
  const key = logoKey ?? darkLogoKey;
  return {
    accentColour,
    name,
    timeZone,
    url,
    subscriberUrl,
    logoUrl: key === null ? null : `${url}/${key}`,
  };
}
