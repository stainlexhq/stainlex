/**
 * The header in which `GET /healthz` says how many addresses the caller's `X-Forwarded-For` had when it arrived, and never which.
 * `status doctor` reads it, since only the server sees what the proxies in front of it pass on.
 */
export const forwardedCountHeader = 'Status-Forwarded-Count';
