/**
 * What no request to the API may carry, whichever tool sends it, because the policy judges the method, the path and the
 * host as they are sent. The gate of `execute` and the guard of the tools for each method both keep to it.
 */

/**
 * Headers by which some servers take another method, path, host or sender than the ones that are sent. A name is compared
 * in lower case with each underscore as a hyphen, as many servers read both as the same.
 */
export const overridingHeaderPattern =
  /^(?:host|(?:x-)?forwarded.*|x-real-ip|x-(?:http-)?method(?:-override)?|http-method(?:-override)?|x-original-.*|x-rewrite-.*)$/;

/** Names in a query or a form by which some servers take another HTTP method than the one that is sent. */
export const methodFieldPattern = /^_(?:http_?)?method$/i;

/** The statuses that send a client on to another address. */
export const redirectStatuses: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
