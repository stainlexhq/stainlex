/** @returns an instant as `2026-12-29 03:12 UTC`, for a message to a team that may sit in several time zones. */
export function formatMoment(atMs: number): string {
  return `${new Date(atMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
