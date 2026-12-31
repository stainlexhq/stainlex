import { railsTimeZones } from '../constants/rails-time-zones.constant.js';

/**
 * Finds the time zone that Statuspage means (F50, design part 3 §13).
 *
 * @param name - the page's `time_zone`: an IANA name, or one of Ruby on Rails such as `Eastern Time (US & Canada)`; `null`
 *   when the service does not give it.
 * @returns the IANA name; `null` when nobody knows it.
 */
export function resolveImportZone(name: string | null): string | null {
  if (name === null) return null;
  const zoneId = railsTimeZones.get(name) ?? name;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zoneId });
    return zoneId;
  } catch {
    return null;
  }
}
