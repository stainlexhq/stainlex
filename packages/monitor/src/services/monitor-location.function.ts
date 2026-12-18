import { monitorLocationPattern } from '../constants/monitor-defaults.constant.js';
import { MonitorLocationInvalidException } from '../exceptions/monitor-location-invalid.exception.js';

/**
 * Checks one location id against `monitorLocationPattern` (F48 M17, design 2 §7.3).
 *
 * @param location - the id from `--location` or `STAINLEX_MONITOR_LOCATION`.
 * @returns the same id.
 * @throws MonitorLocationInvalidException when it is outside the pattern.
 */
export function requireMonitorLocation(location: string): string {
  if (!monitorLocationPattern.test(location)) {
    throw new MonitorLocationInvalidException(location);
  }
  return location;
}
