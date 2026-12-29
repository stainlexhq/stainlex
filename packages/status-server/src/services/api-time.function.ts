/**
 * Writes a time for the API.
 *
 * @param atMs - the moment, in milliseconds since 1970.
 * @returns ISO 8601 with milliseconds, in UTC, such as `2013-05-07T03:00:00.007Z`, the form of the times in the [REST API
 *   reference](https://developer.statuspage.io/) (retrieved 2026-12-29).
 */
export function toApiTime(atMs: number): string {
  return new Date(atMs).toISOString();
}
